import io
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, FiniteFloat
from PIL import Image, ImageOps, ImageFont, UnidentifiedImageError
from . import db
from .clips import new_clip
from .subtitles import Time

router = APIRouter()
Unit = Annotated[FiniteFloat, Field(ge=0, le=1)]
Size = Annotated[FiniteFloat, Field(gt=0, le=1)]
Color = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]
Font = Annotated[str, Field(min_length=1, max_length=64)]


class Style(BaseModel):
    x: Unit = 0.08
    y: Unit = 0.12
    w: Size = 0.84
    size: int = Field(default=54, ge=8, le=400)
    font: Font = "Arial"
    color: Color = "#ffffff"
    background: Color = "#000000"
    outline: int = Field(default=0, ge=0, le=18)
    shadow: int = Field(default=0, ge=0, le=32)
    align: Literal["left", "center", "right"] = "center"
    bold: bool = True
    visible: bool = True
    uppercase: bool = False
    outlineColor: Color = "#111111"
    shadowColor: Color = "#000000"


class Captions(Style):
    y: Unit = 0.76
    opacity: Unit = 0.55
    mode: Literal["classic", "modern"] = "classic"
    group: int = Field(default=4, ge=1, le=16)
    lines: int = Field(default=2, ge=1, le=5)
    highlight: Color = "#ffda6b"
    # How the active word of a karaoke group stands out.
    effect: Literal["color", "box", "underline", "scale"] = "color"
    activeText: Color = "#111111"


class Layer(Style):
    id: str = Field(min_length=1, max_length=70)
    type: Literal["text", "title", "lower", "image", "rect", "gradient"]
    h: Size = 0.13
    opacity: Unit = 1
    bgOpacity: Unit = 0
    rotation: float = Field(default=0, ge=-180, le=180, allow_inf_nan=False)
    start: Time = 0
    end: Time | None = None
    text: str = Field(default="", max_length=4000)
    asset: str | None = None


class Clip(BaseModel):
    id: str
    title: str = Field(min_length=1, max_length=180)
    start: Time
    end: Time
    width: int = Field(default=1080, ge=64, le=4096, multiple_of=2)
    height: int = Field(default=1920, ge=64, le=4096, multiple_of=2)
    mode: Literal["crop", "blur", "color"] = "crop"
    x: Unit = 0.5
    y: Unit = 0.5
    zoom: float = Field(default=1, ge=1, le=4, allow_inf_nan=False)
    background: Color = "#15171d"
    layers: list[Layer] = Field(default_factory=list, max_length=80)
    captions: Captions = Field(default_factory=Captions)
    fps: float = Field(default=0, ge=0, le=120, allow_inf_nan=False)
    social: dict | None = None
    intro: str | None = Field(default=None, max_length=70)
    outro: str | None = Field(default=None, max_length=70)


BUILTIN_OUTRO = "builtin:outro"


def bumper(pid, value, assets):
    """Path of an intro/outro clip: a project video asset or the bundled ReelsPipeline outro."""
    if value == BUILTIN_OUTRO:
        return Path(__file__).resolve().parents[3] / "ReelsPipeline" / "helpers" / "outro.mp4"
    return db.folder(pid) / assets[value]["file"]


def check(clip, pid, conn):
    media = db.project(pid, conn)["media"]
    if not media or not 0 <= clip.start < clip.end <= media["duration"] + 0.0001:
        raise ValueError("Granice isječka moraju biti unutar snimka.")
    if len(set(l.id for l in clip.layers)) != len(clip.layers):
        raise ValueError("Ponovljen identifikator layera.")
    assets = {a["id"]: a for a in db.entries(pid, "asset", conn)}
    for style in [*clip.layers, clip.captions]:
        if (
            style.font not in {"Arial", "Georgia", "Blinker"}
            and assets.get(style.font, {}).get("type") != "font"
        ):
            raise ValueError("Nepoznat font.")
    for layer in clip.layers:
        if layer.type == "image" and assets.get(layer.asset, {}).get("type") != "image":
            raise ValueError("Odaberite sliku iz biblioteke.")
        if layer.end is not None and layer.end <= layer.start:
            raise ValueError("Kraj layera mora biti poslije početka.")
    for value in (clip.intro, clip.outro):
        if value and value != BUILTIN_OUTRO and assets.get(value, {}).get("type") != "video":
            raise ValueError("Intro i outro moraju biti video resursi projekta.")
    return clip.model_dump()


class Create(BaseModel):
    title: str = Field(default="Novi isječak", min_length=1, max_length=180)
    start: Time = 0
    end: Time


@router.post("/api/projects/{pid}/clips")
def create(pid: str, body: Create):
    with db.tx(True) as conn:
        clip = check(Clip(**new_clip(body.title, body.start, body.end)), pid, conn)
        db.put(conn, pid, "clip", clip)
        return clip


@router.put("/api/projects/{pid}/clips/{cid}")
def save(pid: str, cid: str, clip: Clip):
    with db.tx(True) as conn:
        if cid != clip.id or not any(
            v["id"] == cid for v in db.entries(pid, "clip", conn)
        ):
            raise LookupError("Isječak nije pronađen.")
        value = check(clip, pid, conn)
        db.put(conn, pid, "clip", value)
        return value


@router.post("/api/projects/{pid}/assets")
async def upload_asset(pid: str, name: str, request: Request):
    with db.tx() as conn:
        db.project(pid, conn)
    item = await receive(db.folder(pid), name, request)
    with db.tx(True) as conn:
        db.put(conn, pid, "asset", item)
    return item


async def receive(base, name, request):
    """Validate and store an uploaded image, font or video; returns the asset record."""
    ext = Path(name).suffix.lower()
    if ext in VIDEO:
        return await upload_video(base, name, ext, request)
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > 24 * 1024 * 1024:
            raise ValueError("Najveća veličina resursa je 24 MB.")
        data.extend(chunk)
    aid = db.uid()
    base.mkdir(parents=True, exist_ok=True)
    if ext in {".ttf", ".otf"}:
        try:
            ImageFont.truetype(io.BytesIO(data), 32)
        except OSError:
            raise ValueError("Neispravan font.")
        file = aid + ext
        (base / file).write_bytes(data)
        kind = "font"
    else:
        try:
            with Image.open(io.BytesIO(data), formats=["PNG", "JPEG"]) as im:
                if im.width * im.height > 32000000:
                    raise ValueError("Slika je prevelika.")
                file = aid + ".png"
                ImageOps.exif_transpose(im).convert("RGBA").save(base / file)
        except (UnidentifiedImageError, OSError, Image.DecompressionBombError):
            raise ValueError("Odaberite valjanu PNG ili JPG sliku.")
        kind = "image"
    return dict(id=aid, file=file, type=kind, name=Path(name).name)


VIDEO = {".mp4", ".mov", ".webm", ".mkv"}


async def upload_video(base, name, ext, request):
    """Intro/outro clips stream to disk (up to 400 MB) and must contain a video stream."""
    import asyncio
    from . import media

    aid = db.uid()
    base.mkdir(parents=True, exist_ok=True)
    path = base / (aid + ext)
    size = 0
    try:
        with path.open("xb") as dest:
            async for chunk in request.stream():
                size += len(chunk)
                if size > 400 * 1024 * 1024:
                    raise ValueError("Najveća veličina intro/outro snimka je 400 MB.")
                await asyncio.to_thread(dest.write, chunk)
        meta = await asyncio.to_thread(media.probe, path)
        if not meta.get("video"):
            raise ValueError("Intro/outro mora sadržavati video.")
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return dict(
        id=aid, file=path.name, type="video", name=Path(name).name,
        duration=meta["duration"],
    )


@router.get("/api/projects/{pid}/assets/{aid}")
def asset(pid: str, aid: str):
    with db.tx() as conn:
        item = next((v for v in db.entries(pid, "asset", conn) if v["id"] == aid), None)
    if not item:
        raise LookupError("Resurs nije pronađen.")
    return FileResponse(db.folder(pid) / item["file"])


STYLE_KEYS = "width height mode x y zoom background layers captions fps".split()


class Preset(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    clip: Clip


@router.post("/api/projects/{pid}/presets")
def preset(pid: str, body: Preset):
    with db.tx(True) as conn:
        clip = check(body.clip, pid, conn)
        value = dict(
            id=db.uid(), name=body.name, style={k: clip[k] for k in STYLE_KEYS}
        )
        db.put(conn, pid, "preset", value)
        return value


class Apply(BaseModel):
    ids: list[str] = Field(min_length=1)


@router.post("/api/projects/{pid}/presets/{tid}/apply")
def apply(pid: str, tid: str, body: Apply):
    with db.tx(True) as conn:
        styles = {v["id"]: v["style"] for v in db.entries(pid, "preset", conn)}
        clips = {v["id"]: v for v in db.entries(pid, "clip", conn)}
        if tid not in styles or any(i not in clips for i in body.ids):
            raise ValueError("Nepoznat predložak ili isječak.")
        for cid in body.ids:
            db.put(
                conn,
                pid,
                "clip",
                check(Clip(**{**clips[cid], **styles[tid]}), pid, conn),
            )
    return {"updated": len(body.ids)}
