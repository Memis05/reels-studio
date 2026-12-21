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
from . import db, media, graphics, subtitles
from .editor import Clip, check, bumper
from .jobs import log, enqueue

router = APIRouter()


class Batch(BaseModel):
    ids: list[str] = Field(min_length=1)
    preview: bool = False
    quality: Literal["preview", "standard", "high"] = "standard"
    confirm: bool = False


@router.post("/api/projects/{pid}/render")
def schedule(pid: str, body: Batch):
    if not body.confirm:
        raise ValueError("Potvrdite renderovanje odabranih isječaka.")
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
                    {"clip": c, "rows": snapshot, "quality": body.quality},
                )
            )
        return {"jobs": ids_out}


def make_track(work, pid, c, rows, assets, length, report):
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
    for i, (start, end) in enumerate(zip(marks, marks[1:])):
        frame = graphics.overlay(pid, c, rows, assets, (start + end) / 2)
        last = f"overlay-{i}.png"
        frame.save(work / last, compress_level=1)
        files.extend(
            [f"file '{last}'", "option framerate 1000", f"duration {end - start:.6f}"]
        )
        if i % 20 == 0:
            report("Priprema grafike", 0.15 * i / max(1, len(marks) - 1))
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
        base = f"[0:v]crop={cw}:{ch}:{cx}:{cy},scale={W}:{H},setsar=1[base]"
    elif c["mode"] == "color":
        base = f"[0:v]scale={w}:{h},setsar=1,pad={W}:{H}:{x}:{y}:color=0x{c['background'][1:]}[base]"
    else:
        base = (
            f"[0:v]split=2[background][front];[background]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma={max(3, W * 0.027):.2f},setsar=1[blur];"
            f"[front]scale={w}:{h},setsar=1[fit];[blur][fit]overlay={x}:{y}[base]"
        )
    return base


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
            command += ["-ss", str(c["start"]), "-i", original]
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
        graph = (
            filters(video_meta, c)
            + f";[base]fps={fps},setpts=PTS-STARTPTS[b];[{track_index}:v]format=rgba,setpts=PTS-STARTPTS[ol];[b][ol]overlay=0:0:format=auto,format=yuv420p[out]"
        )
        crf, preset = {
            "preview": ("27", "ultrafast"),
            "standard": ("20", "veryfast"),
            "high": ("16", "medium"),
        }[args["quality"]]
        command += [
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(track),
            "-filter_complex",
            graph,
            "-map",
            "[out]",
            "-map",
            sound,
            "-af",
            "apad",
            "-t",
            str(length),
            "-c:v",
            "libx264",
            "-preset",
            preset,
            "-crf",
            crf,
            "-threads",
            "4",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            "-progress",
            "pipe:1",
            str(work / "result.mp4"),
        ]
        with (work / "error.txt").open("wb") as errors:
            process = subprocess.Popen(
                command,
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
                            0.99, 0.15 + 0.84 * int(line.split("=")[1]) / 1e6 / length
                        )
                    except ValueError:
                        continue
                    log(jid, "FFmpeg " + str(round(progress * 100)) + "%", progress)
            code = process.wait()
        if code:
            raise ValueError(
                (work / "error.txt").read_text("utf-8", errors="replace")[-1400:]
            )
        meta_out = media.probe(work / "result.mp4")
        if (
            meta_out["width"] != width
            or meta_out["height"] != height
            or not meta_out["audio"]
            or abs(meta_out["duration"] - length) > max(0.2, 1 / fps + 0.04)
        ):
            raise ValueError("FFprobe provjera izlaznog snimka nije uspjela.")
        if kind == "render" and (c.get("intro") or c.get("outro")):
            log(jid, "Spajanje intro/outro dijelova", 0.99)
            offset = attach_bumpers(work, pid, c, assets, fps)
            meta_out = media.probe(work / "result.mp4")
        else:
            offset = 0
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
                quality=args["quality"],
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


def attach_bumpers(work, pid, c, assets, fps):
    """Concatenate intro + rendered reel + outro, normalised to the reel's size, fps and audio.

    Returns the intro duration so the sidecar SRT stays in sync.
    """
    W, H = c["width"], c["height"]
    parts = [
        bumper(pid, c["intro"], assets) if c.get("intro") else None,
        work / "result.mp4",
        bumper(pid, c["outro"], assets) if c.get("outro") else None,
    ]
    parts = [p for p in parts if p]
    command = ["ffmpeg", "-hide_banner", "-nostdin", "-loglevel", "error", "-y"]
    chains, labels = [], []
    inputs = 0
    for i, part in enumerate(parts):
        info = media.probe(part)
        command += ["-i", str(part)]
        video_index = audio_index = inputs
        inputs += 1
        if not info["audio"]:
            command += ["-f", "lavfi", "-t", str(info["duration"]), "-i", "anullsrc=r=48000:cl=stereo"]
            audio_index = inputs
            inputs += 1
        chains.append(
            f"[{video_index}:v:0]scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps={fps},format=yuv420p[v{i}]"
        )
        chains.append(f"[{audio_index}:a:0]aresample=48000,aformat=channel_layouts=stereo[a{i}]")
        labels.append(f"[v{i}][a{i}]")
    graph = ";".join(chains) + ";" + "".join(labels) + f"concat=n={len(parts)}:v=1:a=1[v][a]"
    command += [
        "-filter_complex", graph, "-map", "[v]", "-map", "[a]",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
        "-c:a", "aac", "-b:a", "160k", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(work / "joined.mp4"),
    ]
    media.run(command, timeout=3600)
    (work / "joined.mp4").replace(work / "result.mp4")
    return media.probe(parts[0])["duration"] if c.get("intro") else 0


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
