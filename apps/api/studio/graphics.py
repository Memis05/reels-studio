"""Rasterize type once for both browser preview and FFmpeg. All dimensions use output pixels."""

import io
import math
import os
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps
from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel
from . import db
from .editor import Clip, check
from .subtitles import Time, active, timed_words


router = APIRouter()


def fontfile(style, pid, assets):
    name = style["font"]
    fonts = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"
    if name == "Blinker":
        return Path(__file__).resolve().parents[3] / "CaptionForge" / "Blinker-Bold.ttf"
    if name in {"Arial", "Georgia"}:
        if sys.platform == "darwin":
            return Path("/System/Library/Fonts/Supplemental") / (name + (" Bold" if style["bold"] else "") + ".ttf")
        regular, bold = (
            ("arial.ttf", "arialbd.ttf")
            if name == "Arial"
            else ("georgia.ttf", "georgiab.ttf")
        )
        return fonts / (bold if style["bold"] else regular)
    return db.folder(pid) / assets[name]["file"]


def geometry(sw, sh, width, height, mode, zoom, x, y):
    factor = (
        max(width / sw, height / sh) * zoom
        if mode == "crop"
        else min(width / sw, height / sh)
    )
    w = max(2, round(sw * factor / 2) * 2)
    h = max(2, round(sh * factor / 2) * 2)
    return (
        w,
        h,
        round((width - w) * (x if mode == "crop" else 0.5)),
        round((height - h) * (y if mode == "crop" else 0.5)),
    )


def caption_at(rows, t, style):
    s = next((s for s in rows if s["start"] <= t < s["end"]), None)
    if not s:
        return None
    if style["mode"] == "modern":
        words = timed_words(s)
        # Between words (pauses) the last spoken word stays highlighted.
        pos = max((i for i, w in enumerate(words) if w["start"] <= t), default=0)
        begin = pos // style["group"] * style["group"]
        group = words[begin : begin + style["group"]]
        return (" ".join(w["word"].strip() for w in group), pos - begin)
    return (s["text"], None)


SCALE = 1.18  # size of the active word with the "scale" caption effect


def text_tile(size, style, text, fontpath, highlight=None, limit=None):
    width, height = size
    if style.get("uppercase"):
        text = text.upper()
    tile = Image.new("RGBA", size)
    draw = ImageDraw.Draw(tile)
    pad = max(2, round(width * 0.018))
    fontsize = style["size"]
    font = ImageFont.truetype(str(fontpath), fontsize)

    def wrap(font):
        lines = []
        line = []
        for token in text.replace("\n", " \n ").split(" "):
            if token == "\n":
                if line:
                    lines.append(line)
                    line = []
                continue
            if not token:
                continue
            if (
                line
                and draw.textlength(" ".join(line + [token]), font=font)
                > width - 2 * pad
            ):
                lines.append(line)
                line = []
            line.append(token)
        if line:
            lines.append(line)
        return lines

    while True:
        lines = wrap(font)
        lh = math.ceil(fontsize * 1.22)
        if fontsize <= 8 or (
            (not limit or len(lines) <= limit)
            and len(lines) * lh <= height - 2 * pad
            and all(
                draw.textlength(" ".join(line), font=font) <= width - 2 * pad
                for line in lines
            )
        ):
            break
        fontsize = max(8, int(fontsize * 0.9))
        font = ImageFont.truetype(str(fontpath), fontsize)
    background = style.get("bgOpacity", style.get("opacity", 0))
    if background:
        draw.rounded_rectangle(
            (0, 0, width - 1, min(height - 1, len(lines) * lh + 2 * pad)),
            radius=pad,
            fill=style["background"] + f"{round(background * 255):02x}",
        )
    effect = style.get("effect", "color")
    accent = style.get("highlight", "#ffda6b")
    big = (
        ImageFont.truetype(str(fontpath), max(8, round(fontsize * SCALE)))
        if effect == "scale" and highlight is not None
        else font
    )
    ascent = font.getmetrics()[0]
    space = draw.textlength(" ", font=font)
    index = 0
    for i, line in enumerate(lines):
        fonts = [big if index + j == highlight else font for j in range(len(line))]
        widths = [draw.textlength(t, font=f) for t, f in zip(line, fonts)]
        line_width = sum(widths) + space * (len(line) - 1)
        x = {
            "left": pad,
            "center": (width - line_width) / 2,
            "right": width - line_width - pad,
        }[style["align"]]
        base = pad + i * lh + ascent
        for token, f, w in zip(line, fonts, widths):
            active = index == highlight
            fill = style["color"]
            if active and effect in ("color", "scale"):
                fill = accent
            if active and effect == "box":
                # Rounded pill behind the active word, like modern short-form captions.
                bx, by = fontsize * 0.14, fontsize * 0.06
                draw.rounded_rectangle(
                    (x - bx, base - ascent - by, x + w + bx, base + fontsize * 0.22 + by),
                    radius=round(fontsize * 0.18),
                    fill=accent,
                )
                fill = style.get("activeText", "#111111")
            shadow = style["shadow"]
            if shadow and not (active and effect == "box"):
                draw.text(
                    (x + shadow, base + shadow),
                    token,
                    font=f,
                    fill=style.get("shadowColor", "#000000"),
                    anchor="ls",
                )
            draw.text(
                (x, base),
                token,
                font=f,
                anchor="ls",
                fill=fill,
                stroke_width=0 if active and effect == "box" else style["outline"],
                stroke_fill=style.get("outlineColor", "#111111"),
            )
            if active and effect == "underline":
                thick = max(2, round(fontsize * 0.09))
                top = base + max(2, round(fontsize * 0.1))
                draw.rounded_rectangle(
                    (x, top, x + w, top + thick), radius=thick // 2, fill=accent
                )
            x += w + space
            index += 1
    return tile


def layers_image(pid, clip, assets, t):
    W, H = clip["width"], clip["height"]
    result = Image.new("RGBA", (W, H))
    for l in clip["layers"]:
        if (
            not l["visible"]
            or t < l["start"]
            or (l["end"] is not None and t >= l["end"])
        ):
            continue
        size = (max(1, round(l["w"] * W)), max(1, round(l["h"] * H)))
        if l["type"] == "rect":
            tile = Image.new("RGBA", size, l["color"])
        elif l["type"] == "gradient":
            # Transparent at the top edge, full layer colour at the bottom; rotate to change direction.
            tile = Image.new("RGBA", size, l["color"])
            tile.putalpha(Image.linear_gradient("L").resize(size, Image.Resampling.BILINEAR))
        elif l["type"] == "image":
            with Image.open(db.folder(pid) / assets[l["asset"]]["file"]) as im:
                im = ImageOps.contain(im, size, Image.Resampling.LANCZOS)
                tile = Image.new("RGBA", size)
                tile.alpha_composite(
                    im, ((size[0] - im.width) // 2, (size[1] - im.height) // 2)
                )
        else:
            tile = text_tile(size, l, l["text"], fontfile(l, pid, assets))
        if l["opacity"] < 1:
            tile.putalpha(tile.getchannel("A").point(lambda a: round(a * l["opacity"])))
        x, y = round(l["x"] * W), round(l["y"] * H)
        if l["rotation"]:
            tile = tile.rotate(-l["rotation"], Image.Resampling.BICUBIC, expand=True)
            x -= (tile.width - size[0]) // 2
            y -= (tile.height - size[1]) // 2
        result.alpha_composite(tile, (x, y))
    return result


def overlay(pid, clip, rows, assets, t):
    layers = layers_image(pid, clip, assets, t)
    cap = clip["captions"]
    current = caption_at(rows, t + clip["start"], cap) if cap["visible"] else None
    return caption_image(pid, clip, assets, current, layers, copy=False)


def caption_image(pid, clip, assets, current, layers, copy=True):
    W, H = clip["width"], clip["height"]
    cap = clip["captions"]
    result = layers if layers is not None else Image.new("RGBA", (W, H))
    if current:
        if copy and layers is not None:
            result = layers.copy()
        size = (
            max(1, round(cap["w"] * W)),
            max(20, round(cap["size"] * 1.5 * (cap["lines"] + 1))),
        )
        tile = text_tile(
            size, cap, current[0], fontfile(cap, pid, assets), current[1], cap["lines"]
        )
        result.alpha_composite(tile, (round(cap["x"] * W), round(cap["y"] * H)))
    return result


class OverlayPreview(BaseModel):
    clip: Clip
    time: Time = 0


@router.post("/api/projects/{pid}/overlay")
def preview(pid: str, body: OverlayPreview):
    with db.tx() as conn:
        clip = check(body.clip, pid, conn)
        rows = active(pid, conn)["segments"]
        assets = {x["id"]: x for x in db.entries(pid, "asset", conn)}
    img = overlay(pid, clip, rows, assets, body.time)
    img.thumbnail((640, 720), Image.Resampling.LANCZOS)
    data = io.BytesIO()
    img.save(data, format="PNG")
    return Response(data.getvalue(), media_type="image/png")
