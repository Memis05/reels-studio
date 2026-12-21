"""Timeline helpers for the caption studio: cached audio peaks and a video filmstrip."""

import array
import json
import subprocess
import tempfile
from pathlib import Path

from fastapi import APIRouter
from fastapi.responses import FileResponse
from PIL import Image

from . import db, media

router = APIRouter()
BUCKETS = 1200
FRAMES = 240


def _meta(pid):
    with db.tx() as conn:
        meta = db.project(pid, conn)["media"]
    if not meta:
        raise LookupError("Učitajte snimak.")
    return meta


def peaks(path, buckets=BUCKETS, rate=1000):
    """Return normalised absolute peaks (0..1) for evenly sized buckets."""
    raw = subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-nostdin",
            "-i",
            str(path),
            "-vn",
            "-ac",
            "1",
            "-ar",
            str(rate),
            "-f",
            "s16le",
            "-",
        ],
        check=False,
        capture_output=True,
        stdin=subprocess.DEVNULL,
        timeout=3600,
    )
    if raw.returncode:
        raise ValueError(raw.stderr.decode("utf-8", "replace")[-600:])
    samples = array.array("h")
    samples.frombytes(raw.stdout[: len(raw.stdout) // 2 * 2])
    if not samples:
        return [0.0] * buckets
    step = max(1, len(samples) / buckets)
    out = []
    for i in range(buckets):
        part = samples[int(i * step) : max(int(i * step) + 1, int((i + 1) * step))]
        out.append(max(max(part), -min(part)) if part else 0)
    top = max(out) or 1
    return [round(v / top, 3) for v in out]


@router.get("/api/projects/{pid}/waveform")
def waveform(pid: str):
    meta = _meta(pid)
    cache = db.folder(pid) / (Path(meta["file"]).stem + ".peaks.json")
    if not cache.exists():
        values = peaks(db.folder(pid) / meta["file"])
        temp = cache.with_suffix("." + db.uid())
        temp.write_text(json.dumps(values), "utf-8")
        temp.replace(cache)
        return {"duration":meta["duration"],"peaks":values}
    return {"duration": meta["duration"], "peaks": json.loads(cache.read_text("utf-8"))}


def filmstrip(path, dest, duration, frames=FRAMES, height=54):
    # One decode for short media. Retain sparse seeks for long recordings.
    if 0 < duration <= 90:
        try:
            media.run(["ffmpeg","-v","error","-nostdin","-y","-i",path,
                       "-vf",f"fps={frames}/{duration},scale=-2:{height},tile={frames}x1",
                       "-frames:v","1","-q:v","3",dest])
            if dest.exists() and dest.stat().st_size:
                return
        except ValueError:
            dest.unlink(missing_ok=True)
    tiles = []
    with tempfile.TemporaryDirectory() as temp:
        for i in range(frames):
            t = duration * (i + 0.5) / frames
            frame = Path(temp) / f"{i}.jpg"
            try:
                media.run(
                    [
                        "ffmpeg",
                        "-v",
                        "error",
                        "-y",
                        "-ss",
                        f"{t:.3f}",
                        "-i",
                        path,
                        "-vf",
                        f"scale=-2:{height}",
                        "-frames:v",
                        "1",
                        frame,
                    ]
                )
                with Image.open(frame) as im:
                    tiles.append(im.convert("RGB"))
            except (ValueError, OSError):
                continue
    if not tiles:
        raise ValueError("Filmstrip nije moguće napraviti.")
    w = tiles[0].width
    strip = Image.new("RGB", (w * frames, height), "#111318")
    for i in range(frames):
        strip.paste(tiles[min(i, len(tiles) - 1)].resize((w, height)), (i * w, 0))
    strip.save(dest, quality=82)


@router.get("/api/fonts/blinker")
def blinker():
    from .graphics import fontfile

    return FileResponse(fontfile({"font": "Blinker"}, None, {}), media_type="font/ttf")


@router.get("/api/projects/{pid}/filmstrip")
def get_filmstrip(pid: str):
    meta = _meta(pid)
    if not meta["video"]:
        raise LookupError("Snimak nema video.")
    dest = db.folder(pid) / (Path(meta["file"]).stem + f".strip{FRAMES}.jpg")
    if not dest.exists():
        tmp = dest.with_suffix("." + db.uid() + ".jpg")
        try:
            filmstrip(db.folder(pid) / meta["file"], tmp, meta["duration"])
            tmp.replace(dest)
        finally:
            tmp.unlink(missing_ok=True)
    return FileResponse(dest, media_type="image/jpeg")
