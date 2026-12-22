"""CPU-decoded preview for video that the GPU or browser cannot show correctly.

FFmpeg decodes in software, like VLC, and encodes short H.264 segments ahead of
the playhead. The browser plays them as HLS, so playback starts at once and
seeking does not wait for a full copy. Export always reads the original.
"""

import asyncio
import math
import shutil
import subprocess
import threading
import time

import psutil
from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, Response

from . import db, media
from .lifecycle import worker_group

router = APIRouter()
SEGMENT = 4
ORIGIN = 10  # avoids negative timestamps, which FFmpeg would shift differently per run
AHEAD = 10  # segments encoded past the last request before FFmpeg is paused
BEHIND = 15  # segments kept behind the last request
SESSIONS = 3  # the editor, a reel and a gallery preview can be open together
IDLE = 300
lock = threading.Lock()
sessions = []


def base():
    return db.ROOT / ".work" / "stream"


def source(pid):
    with db.tx() as conn:
        meta = db.project(pid, conn)["media"]
    if not meta or not meta["video"]:
        raise LookupError("Projekat nema video snimak.")
    return db.folder(pid) / meta["file"], meta


def count(meta):
    return max(1, math.ceil(meta["duration"] / SEGMENT - 0.01))


def command(path, folder, first):
    start = first * SEGMENT
    return [
        "ffmpeg", "-v", "error", "-nostdin", "-hwaccel", "none",
        "-ss", str(start), "-i", str(path),
        "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn",
        # Preview only: 4K sources are reduced so that the CPU stays ahead.
        "-vf", "scale='trunc(iw*min(1,1920/max(iw,ih))/2)*2':'trunc(ih*min(1,1920/max(iw,ih))/2)*2',setsar=1",
        "-c:v", "libx264", "-preset", "superfast", "-crf", "20", "-pix_fmt", "yuv420p",
        # No B-frames: segment timestamps then start exactly on the source time.
        "-bf", "0", "-sc_threshold", "0",
        "-force_key_frames", f"expr:gte(t,n_forced*{SEGMENT})",
        # The browser anchors a stream at its earliest packet. Leave room for the AAC
        # priming frame, so that this is the first picture and not silence before it.
        "-af", "aresample=48000,atrim=start_sample=1024",
        "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-ar", "48000",
        "-output_ts_offset", str(start + ORIGIN), "-muxdelay", "0", "-muxpreload", "0",
        "-f", "hls", "-hls_time", str(SEGMENT), "-hls_list_size", "0",
        "-hls_flags", "temp_file", "-start_number", str(first),
        "-hls_segment_filename", str(folder / "%d.ts"), str(folder / "list.m3u8"),
    ]


class Session:
    def __init__(self, pid, path, first):
        self.pid, self.first, self.head, self.wanted = pid, first, first, first
        self.waiting = []  # parts requested but not written yet
        self.used = time.monotonic()
        self.closed = threading.Event()
        self.folder = base() / db.uid()
        self.folder.mkdir(parents=True)
        self.errors = (self.folder / "error.txt").open("wb")
        try:
            self.proc = subprocess.Popen(
                command(path, self.folder, first),
                stdout=subprocess.DEVNULL,
                stderr=self.errors,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except BaseException:
            self.errors.close()
            shutil.rmtree(self.folder, ignore_errors=True)
            raise
        self.thread = threading.Thread(target=self.watch, daemon=True)
        self.thread.start()

    def file(self, n):
        return self.folder / f"{n}.ts"

    def covers(self, n):
        """True if the segment exists or FFmpeg will reach it shortly."""
        if self.closed.is_set() or n < self.first:
            return False
        return self.file(n).is_file() or (
            self.proc.poll() is None and self.head <= n <= self.head + 2
        )

    def watch(self):
        paused = False
        try:
            with worker_group(self.proc):
                process = psutil.Process(self.proc.pid)
                while not self.closed.wait(0.05):
                    if time.monotonic() - self.used > IDLE:
                        break
                    while self.file(self.head).is_file():
                        self.head += 1
                    for old in range(max(self.first, self.wanted - BEHIND - 5), self.wanted - BEHIND):
                        try:
                            self.file(old).unlink(missing_ok=True)
                        except OSError:
                            pass  # Still being sent; removed with the folder.
                    if self.proc.poll() is None:
                        full = self.head > max([self.wanted, *self.waiting]) + AHEAD
                        if full != paused:
                            process.suspend() if full else process.resume()
                            paused = full
        except psutil.NoSuchProcess:
            self.closed.wait(IDLE)
        finally:
            self.closed.set()
            if self.proc.poll() is None:
                self.proc.kill()
            self.proc.wait()
            self.errors.close()
            for _ in range(20):
                shutil.rmtree(self.folder, ignore_errors=True)
                if not self.folder.exists():
                    break
                time.sleep(0.25)

    def close(self):
        self.closed.set()


def acquire(pid, path, n):
    with lock:
        sessions[:] = [s for s in sessions if not s.closed.is_set()]
        found = next((s for s in sessions if s.pid == pid and s.covers(n)), None)
        if not found:
            for old in sorted(sessions, key=lambda s: s.used)[: len(sessions) - SESSIONS + 1]:
                old.close()
                sessions.remove(old)
            found = Session(pid, path, n)
            sessions.append(found)
        found.wanted, found.used = n, time.monotonic()
        return found


def close(pid=None):
    """Stop FFmpeg so that a project's files are no longer open."""
    with lock:
        ended = [s for s in sessions if pid is None or s.pid == pid]
        for s in ended:
            s.close()
            sessions.remove(s)
    for s in ended:
        s.thread.join(5)


def clean():
    shutil.rmtree(base(), ignore_errors=True)


@router.get("/api/projects/{pid}/playback/index.m3u8")
def playlist(pid: str):
    _, meta = source(pid)
    total = count(meta)
    lines = [
        "#EXTM3U", "#EXT-X-VERSION:3", f"#EXT-X-TARGETDURATION:{SEGMENT + 1}",
        "#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-PLAYLIST-TYPE:VOD",
    ]
    for n in range(total):
        length = SEGMENT if n < total - 1 else meta["duration"] - n * SEGMENT
        lines += [f"#EXTINF:{length:.6f},", f"{n}.ts"]
    return Response(
        "\n".join(lines + ["#EXT-X-ENDLIST", ""]),
        media_type="application/vnd.apple.mpegurl",
        headers={"Cache-Control": "no-store"},
    )


@router.get("/api/projects/{pid}/playback/{n}.ts")
async def segment(pid: str, n: int, request: Request):
    path, meta = await asyncio.to_thread(source, pid)
    if not 0 <= n < count(meta):
        raise LookupError("Dio snimka ne postoji.")
    s = await asyncio.to_thread(acquire, pid, path, n)
    deadline = time.monotonic() + 45
    # Waiting on the event loop lets a seek or shutdown abandon the request at once.
    s.waiting.append(n)
    try:
        while time.monotonic() < deadline and not s.closed.is_set():
            ended = s.proc.poll() is not None
            if s.file(n).is_file():
                return FileResponse(
                    s.file(n), media_type="video/mp2t", headers={"Cache-Control": "no-store"}
                )
            if ended or await request.is_disconnected():
                break
            await asyncio.sleep(0.03)
    finally:
        s.waiting.remove(n)
    raise LookupError("Pregled s CPU dekodiranjem nije dostupan.")


@router.get("/api/projects/{pid}/playback/frame")
def frame(pid: str, time: float):
    """Small software-decoded frame, the reference for checking the GPU decoder."""
    path, meta = source(pid)
    at = max(0.0, min(time, meta["duration"])) if math.isfinite(time) else 0.0
    # The browser shows the frame that began at or before this time. FFmpeg returns
    # the first one after the seek point, so seek just past the previous frame.
    if meta["fps"]:
        at = max(0.0, at - 0.98 / meta["fps"])
    data = media.run(
        [
            "ffmpeg", "-v", "error", "-hwaccel", "none", "-ss", str(at), "-i", path,
            "-map", "0:v:0", "-frames:v", "1", "-vf", "scale=320:180:flags=area",
            "-c:v", "png", "-f", "image2pipe", "-",
        ],
        timeout=20,
    )
    if not data:
        raise LookupError("Kadar nije dostupan.")
    return Response(data, media_type="image/png", headers={"Cache-Control": "no-store"})
