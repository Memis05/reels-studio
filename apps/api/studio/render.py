import os
import sys
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Literal

from fastapi import APIRouter
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from . import db, media, graphics, subtitles, settings
from .editor import Clip, check, bumper
from .jobs import log, enqueue

router = APIRouter()


class Batch(BaseModel):
    ids: list[str] = Field(min_length=1)
    preview: bool = False
    quality: Literal["preview", "standard", "high", "optimized"] | None = None
    confirm: bool = False


@router.post("/api/projects/{pid}/render")
def schedule(pid: str, body: Batch):
    if not body.confirm:
        raise ValueError("Potvrdite renderovanje odabranih isječaka.")
    # Freeze the preference for the whole batch, including retries.
    selected = settings.get_settings()
    encoder = selected["encoder"]
    automatic = selected["encoder_mode"] == "auto"
    quality = body.quality or ("optimized" if encoder == "amf" and not body.preview else "standard")
    if encoder == "cpu" and quality == "optimized":
        if selected["encoder_mode"] == "cpu":
            raise ValueError("Optimizovani profil zahtijeva AMD AMF.")
        quality = "high"
    with db.tx(True) as conn:
        clips = {v["id"]: v for v in db.entries(pid, "clip", conn)}
        ids = list(dict.fromkeys(body.ids))
        if any(i not in clips for i in ids):
            raise ValueError("Isječak nije dostupan.")
        rows = subtitles.active(pid, conn)["segments"]
        ids_out = []
        for cid in ids:
            c = check(Clip(**clips[cid]), pid, conn)
            snapshot = [
                s for s in rows if s["end"] > c["start"] and s["start"] < c["end"]
            ]
            ids_out.append(
                enqueue(
                    conn,
                    pid,
                    "preview" if body.preview else "render",
                    {"clip": c, "rows": snapshot, "quality": quality, "encoder": encoder,
                     "automatic": automatic},
                )
            )
        return {"jobs": ids_out}


def make_track(work, pid, c, rows, assets, length, report):
    if not any(layer["visible"] for layer in c["layers"]) and not (rows and c["captions"]["visible"]):
        return None
    marks = {0.0, length}
    for l in c["layers"]:
        if l["visible"]:
            marks.add(l["start"])
            if l["end"] is not None:
                marks.add(l["end"])
    if c["captions"]["visible"]:
        for s in rows:
            timed = (
                [s, *subtitles.timed_words(s)]
                if c["captions"]["mode"] == "modern"
                else [s]
            )
            for v in timed:
                marks.update((v["start"] - c["start"], v["end"] - c["start"]))
    marks = sorted(set(round(max(0, min(length, t)), 6) for t in marks))
    files = ["ffconcat version 1.0"]
    last = ""
    state = None
    layer_image = None
    static = ""
    for i, (start, end) in enumerate(zip(marks, marks[1:])):
        t = (start + end) / 2
        # Keep only the current composite. Static logos and gradients need not
        # be decoded and scaled again at every karaoke word boundary.
        visible = tuple(l["id"] for l in c["layers"] if l["visible"] and
                        l["start"] <= t and (l["end"] is None or t < l["end"]))
        if visible != state:
            if layer_image is not None:
                layer_image.close()
            layer_image = graphics.layers_image(pid, c, assets, t) if visible else None
            state = visible
            static = ""
        caption = graphics.caption_at(rows, t + c["start"], c["captions"]) if c["captions"]["visible"] else None
        if not caption and static:
            last = static
        else:
            last = f"overlay-{i}.png"
            frame = graphics.caption_image(pid, c, assets, caption, layer_image)
            frame.save(work / last, compress_level=1)
            if frame is not layer_image:
                frame.close()
            if not caption:
                static = last
        files.extend(
            [f"file '{last}'", "option framerate 1000", f"duration {end - start:.6f}"]
        )
        if i % 20 == 0:
            report("Priprema grafike", 0.15 * i / max(1, len(marks) - 1))
    if layer_image is not None:
        layer_image.close()
    files.extend([f"file '{last}'", "option framerate 1000"])
    track = work / "track.ffconcat"
    track.write_text("\n".join(files) + "\n", encoding="ascii")
    return track


def filters(meta, c):
    W, H = c["width"], c["height"]
    sw, sh = meta["width"] or W, meta["height"] or H
    w, h, x, y = graphics.geometry(sw, sh, W, H, c["mode"], c["zoom"], c["x"], c["y"])
    if c["mode"] == "crop":
        # Crop before scaling to keep very wide sources within FFmpeg frame limits.
        cw, ch = (
            min(sw, max(2, round(W / w * sw / 2) * 2)),
            min(sh, max(2, round(H / h * sh / 2) * 2)),
        )
        cx = max(0, min(sw - cw, round(-x / w * sw)))
        cy = max(0, min(sh - ch, round(-y / h * sh)))
        base = f"[0:v]crop={cw}:{ch}:{cx}:{cy},scale={W}:{H}:flags=lanczos+accurate_rnd,setsar=1[base]"
    elif c["mode"] == "color":
        base = f"[0:v]scale={w}:{h}:flags=lanczos+accurate_rnd,setsar=1,pad={W}:{H}:{x}:{y}:color=0x{c['background'][1:]}[base]"
    else:
        base = (
            f"[0:v]split=2[background][front];[background]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma={max(3, W * 0.027):.2f},setsar=1[blur];"
            f"[front]scale={w}:{h}:flags=lanczos+accurate_rnd,setsar=1[fit];[blur][fit]overlay={x}:{y}[base]"
        )
    return base


def join_segments(command, graph, sound, index, pid, clip, assets, fps, length):
    """Join decoded frames and PCM before the only video/audio encode."""
    width, height = clip["width"], clip["height"]
    labels = []
    offset = total = 0.0
    for part in ("intro", "main", "outro"):
        if part == "main":
            video, audio, duration = "composite", sound, length
        else:
            if not clip.get(part):
                continue
            path = bumper(pid, clip[part], assets)
            info = media.probe(path)
            duration = info["duration"]
            command.extend(["-threads", "2", "-i", str(path)])
            graph += (
                f";[{index}:v:0]scale={width}:{height}:flags=lanczos+accurate_rnd:"
                f"force_original_aspect_ratio=decrease:force_divisible_by=2,"
                f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black,"
                f"setsar=1,setpts=PTS-STARTPTS,fps={fps},format=yuv420p[{part}]"
            )
            video, audio = part, f"{index}:a:0" if info["audio"] else None
            index += 1
        frames = max(1, round(duration * fps))
        seconds = frames / fps
        if part == "intro":
            offset = seconds
        total += seconds
        graph += (
            f";[{video}]tpad=stop_mode=clone:stop_duration={seconds},"
            f"trim=end_frame={frames},setpts=PTS-STARTPTS[v{part}]"
        )
        source = f"[{audio}]aresample=48000,aformat=channel_layouts=stereo" if audio else "anullsrc=r=48000:cl=stereo"
        graph += f";{source},apad,atrim=duration={seconds},asetpts=PTS-STARTPTS[a{part}]"
        labels.append(f"[v{part}][a{part}]")
    graph += ";" + "".join(labels) + f"concat=n={len(labels)}:v=1:a=1[joined][sound];[joined]fps={fps}[out]"
    return graph, offset, total


def video_options(encoder: settings.Encoder, quality: str):
    if encoder == "amf":
        # The RX 5700 XT driver changes levels with planar input. Feed NV12
        # explicitly. Both paths still produce 8-bit 4:2:0 H.264.
        if quality == "optimized":
            return [
                "-c:v", "h264_amf", "-quality", "quality", "-pix_fmt", "nv12",
                "-rc", "vbr_peak", "-b:v", "5586k", "-maxrate", "12500k",
                "-bufsize", "10000k", "-vbaq", "0", "-g", "250",
            ]
        qp = {"preview": 22, "standard": 16, "high": 12}[quality]
        return [
            "-c:v", "h264_amf", "-quality", "quality", "-rc", "cqp",
            "-qp_i", str(qp - 2), "-qp_p", str(qp), "-qp_b", str(qp),
            "-vbaq", "0", "-pix_fmt", "nv12",
        ]
    if encoder != "cpu":
        raise ValueError("Nepoznat video enkoder.")
    crf, preset = {
        "preview": ("23", "veryfast"),
        "standard": ("17", "veryfast"),
        "high": ("14", "fast"),
    }[quality]
    return [
        "-c:v", "libx264", "-preset", preset, "-crf", crf, "-threads", "4",
        "-x264-params", "rc-lookahead=12:aq-mode=3" if quality == "high" else "rc-lookahead=10",
        "-pix_fmt", "yuv420p",
    ]


def perform(jid, pid, kind, args):
    c, rows = args["clip"], args["rows"]
    base = db.folder(pid)
    with db.tx() as conn:
        meta = db.project(pid, conn)["media"]
        assets = {v["id"]: v for v in db.entries(pid, "asset", conn)}
    length = (
        min(c["end"] - c["start"], 5) if kind == "preview" else c["end"] - c["start"]
    )
    output = base / "exports"
    output.mkdir(exist_ok=True)
    fps = c["fps"] or meta["fps"] or 30
    width, height = c["width"], c["height"]
    begin = time.monotonic()
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        track = make_track(
            work, pid, c, rows, assets, length, lambda msg, p: log(jid, msg, p)
        )
        command = [
            "ffmpeg",
            "-hide_banner",
            "-nostdin",
            "-loglevel",
            "error",
            "-y",
            "-filter_complex_threads",
            "2",
        ]
        original = str(base / meta["file"])
        if meta["video"]:
            command += ["-ss", str(c["start"]), "-threads", "3", "-i", original]
            video_meta = meta
            if not meta["audio"]:
                command += ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]
            sound = "0:a:0" if meta["audio"] else "1:a:0"
            track_index = 1 if meta["audio"] else 2
        else:
            command += [
                "-f",
                "lavfi",
                "-i",
                f"color=c=0x{c['background'][1:]}:s={width}x{height}:r={fps}",
                "-ss",
                str(c["start"]),
                "-i",
                original,
            ]
            video_meta = {**meta, "width": width, "height": height}
            sound = "1:a:0"
            track_index = 2
        graph = filters(video_meta, c) + f";[base]fps={fps},setpts=PTS-STARTPTS,format=yuv420p"
        if track:
            command += ["-f", "concat", "-safe", "0", "-threads", "1", "-i", str(track)]
            matrix = ":out_color_matrix=bt709" if meta.get("color_space") == "bt709" else ""
            graph += (
                f"[b];[{track_index}:v]scale=iw:ih:flags=accurate_rnd+bilinear{matrix},"
                "format=yuva420p,setpts=PTS-STARTPTS[ol];[b][ol]overlay=format=yuv420:alpha=straight"
            )
        offset, total = 0, length
        if kind == "render" and (c.get("intro") or c.get("outro")):
            graph, offset, total = join_segments(
                command, graph + "[composite]", sound, track_index + int(bool(track)),
                pid, c, assets, fps, length,
            )
            sound = "[sound]"
        else:
            graph += "[out]"
        encoder = args.get("encoder", "cpu")
        quality = args["quality"]
        while True:
            options = video_options(encoder, quality)
            if "-b:v" in options:
                label = "AMD AMF · VBR " + options[options.index("-b:v") + 1]
            elif encoder == "amf":
                label = "AMD AMF · QP " + options[options.index("-qp_p") + 1]
            else:
                label = "CPU x264 · CRF " + options[options.index("-crf") + 1]
            log(jid, f"H.264 · {width}×{height} · {fps:.3f} fps · {label} · jedan prolaz")
            attempt = command + [
                "-filter_complex",
                graph,
                "-map",
                "[out]",
                "-map",
                sound,
                *([] if sound == "[sound]" else ["-af", "apad"]),
                "-t",
                str(total),
                *options,
                "-c:a",
                "aac",
                "-b:a",
                "256k" if quality in ("optimized", "high") else "192k",
                "-movflags",
                "+faststart",
                "-progress",
                "pipe:1",
                str(work / "result.mp4"),
            ]
            with (work / "error.txt").open("wb") as errors:
                process = subprocess.Popen(
                    attempt,
                    stdout=subprocess.PIPE,
                    stderr=errors,
                    text=True,
                    encoding="ascii",
                    errors="replace",
                )
                for line in process.stdout:
                    if line.startswith("out_time_us="):
                        try:
                            progress = min(
                                0.99, 0.15 + 0.84 * int(line.split("=")[1]) / 1e6 / total
                            )
                        except ValueError:
                            continue
                        log(jid, "FFmpeg " + str(round(progress * 100)) + "%", progress)
                code = process.wait()
            if not code:
                break
            if encoder == "amf" and args.get("automatic"):
                log(jid, "AMD AMF nije uspio. Automatski prelazak na CPU x264.")
                encoder = "cpu"
                if quality == "optimized":
                    quality = "high"
                continue
            detail = (work / "error.txt").read_text("utf-8", errors="replace")[-1400:]
            if encoder == "amf":
                raise ValueError(
                    "AMD AMF izvoz nije uspio. U Postavke → Sistem odaberite CPU "
                    "i pokrenite novi izvoz. " + detail
                )
            raise ValueError(detail)
        meta_out = media.probe(work / "result.mp4")
        if (
            meta_out["width"] != width
            or meta_out["height"] != height
            or not meta_out["audio"]
            or abs(meta_out["duration"] - total) > max(0.2, 1 / fps + 0.04)
        ):
            raise ValueError("FFprobe provjera izlaznog snimka nije uspjela.")
        (work / "result.srt").write_text(
            subtitles.serialize(
                shift(subtitles.relative(rows, c["start"], c["start"] + length), offset),
                "srt",
            ),
            "utf-8",
        )
        for ext in ["srt", "mp4"]:
            (work / ("result." + ext)).replace(output / (jid + "." + ext))
    return [
        (
            "export",
            dict(
                id=jid,
                clip=c["id"],
                title=c["title"],
                kind=kind,
                quality=quality,
                encoder=encoder,
                file=jid + ".mp4",
                path=str(output / (jid + ".mp4")),
                elapsed=time.monotonic() - begin,
                meta=meta_out,
                social=c.get("social") or {},
            ),
        )
    ]


def shift(rows, offset):
    if not offset:
        return rows
    return [
        {
            **s,
            "start": s["start"] + offset,
            "end": s["end"] + offset,
            "words": [
                {**w, "start": w["start"] + offset, "end": w["end"] + offset}
                for w in s.get("words", [])
            ],
        }
        for s in rows
    ]


def artifact(pid, eid):
    with db.tx() as conn:
        item = next(
            (v for v in db.entries(pid, "export", conn) if v["id"] == eid), None
        )
    if not item:
        raise LookupError("Export nije pronađen.")
    return db.folder(pid) / "exports" / item["file"]


@router.get("/api/projects/{pid}/exports/{eid}")
def get_export(pid: str, eid: str, srt: bool = False, download: bool = False):
    path = artifact(pid, eid)
    if srt:
        path = path.with_suffix(".srt")
    return FileResponse(
        path,
        filename=path.name if download else None,
        media_type="text/plain; charset=utf-8" if srt else "video/mp4",
    )


@router.post("/api/projects/{pid}/exports/{eid}/folder")
def reveal(pid: str, eid: str):
    path = artifact(pid, eid)
    if sys.platform == "darwin":
        subprocess.run(["/usr/bin/open", "-R", str(path)], check=True, timeout=10)
    else:
        os.startfile(str(path.parent))
    return {"opened": True}
