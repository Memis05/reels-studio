"""Prepare a browser-compatible proxy on demand, retaining the original for export."""

import subprocess
import tempfile
from pathlib import Path
from fastapi import APIRouter
from fastapi.responses import FileResponse
from . import db, media
from .jobs import enqueue, log

router = APIRouter()


@router.post("/api/projects/{pid}/playback")
def schedule(pid: str):
    with db.tx(True) as conn:
        p = db.project(pid, conn)
        if not p["media"]:
            raise ValueError("Učitajte snimak.")
        if db.entries(pid, "proxy", conn):
            return {"ready": True}
        row = conn.execute(
            "SELECT id FROM jobs WHERE project=? AND kind='proxy' AND status IN ('running','queued')",
            (pid,),
        ).fetchone()
        return {"id": row[0] if row else enqueue(conn, pid, "proxy", {})}


@router.get("/api/projects/{pid}/playback")
def get(pid: str):
    with db.tx() as conn:
        proxy = db.entries(pid, "proxy", conn)
    if not proxy:
        raise LookupError("Kompatibilna kopija još nije pripremljena.")
    return FileResponse(db.folder(pid) / proxy[-1]["file"])


def perform(jid, pid, kind, args):
    with db.tx() as conn:
        m = db.project(pid, conn)["media"]
    folder = db.folder(pid)
    with tempfile.TemporaryDirectory() as temp:
        dest = Path(temp) / "playback.mp4"
        cmd = ["ffmpeg", "-v", "error", "-nostdin", "-i", str(folder / m["file"])]
        if m["video"]:
            cmd += [
                "-map",
                "0:v:0",
                "-vf",
                "scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1",
                "-c:v",
                "libx264",
                "-threads",
                "4",
                "-preset",
                "veryfast",
                "-crf",
                "24",
                "-pix_fmt",
                "yuv420p",
            ]
        else:
            cmd += ["-vn"]
        cmd += [
            "-map",
            "0:a:0?",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-movflags",
            "+faststart",
            "-progress",
            "pipe:1",
            str(dest),
        ]
        with (Path(temp) / "error.txt").open("wb") as errors:
            proc = subprocess.Popen(
                cmd, stdout=subprocess.PIPE, stderr=errors, text=True
            )
            for line in proc.stdout:
                if line.startswith("out_time_us="):
                    try:
                        log(
                            jid,
                            "Priprema kompatibilne kopije",
                            min(0.99, int(line.split("=")[1]) / 1e6 / m["duration"]),
                        )
                    except ValueError:
                        pass
            if proc.wait():
                raise ValueError(
                    (Path(temp) / "error.txt").read_text("utf-8", errors="replace")[
                        -900:
                    ]
                )
        meta = media.probe(dest)
        if abs(meta["duration"] - m["duration"]) > 1:
            raise ValueError("Trajanje kopije ne odgovara izvoru.")
        file = jid + ".mp4"
        dest.replace(folder / file)
    return [("proxy", {"id": "playback", "file": file})]
