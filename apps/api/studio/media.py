import json
import math
import subprocess
from fractions import Fraction
from pathlib import Path

SAFE_PROTOCOLS = "file,pipe"
EXTENSIONS = {".mp3", ".wav", ".m4a", ".mp4", ".mov", ".mkv", ".webm"}


def run(args, timeout=120):
    result = subprocess.run(
        [str(a) for a in args],
        capture_output=True,
        timeout=timeout,
        stdin=subprocess.DEVNULL,
    )
    if result.returncode:
        raise ValueError(
            result.stderr.decode("utf-8", "replace")[-1200:]
            or "Obrada medija nije uspjela."
        )
    return result.stdout


def probe(path):
    info = json.loads(
        run(
            [
                "ffprobe",
                "-v",
                "error",
                "-protocol_whitelist",
                SAFE_PROTOCOLS,
                "-format_whitelist",
                "mov,matroska,webm,mp3,wav",
                "-show_streams",
                "-show_format",
                "-of",
                "json",
                path,
            ]
        )
    )
    streams = info["streams"]
    video = next(
        (
            s
            for s in streams
            if s["codec_type"] == "video"
            and not s.get("disposition", {}).get("attached_pic")
        ),
        {},
    )
    audio = next((s for s in streams if s["codec_type"] == "audio"), {})
    duration = float(info["format"].get("duration", 0))
    if not math.isfinite(duration) or duration <= 0 or not (video or audio):
        raise ValueError("Snimak nema čitljiv audio ili video tok.")
    rotation = next(
        (
            int(s.get("rotation", 0))
            for s in video.get("side_data_list", [])
            if "rotation" in s
        ),
        0,
    )
    w, h = video.get("width", 0), video.get("height", 0)
    if rotation % 180:
        w, h = h, w
    fps = video.get("avg_frame_rate", "0/1")
    return dict(
        duration=duration,
        width=w,
        height=h,
        fps=float(Fraction(fps)) if fps not in ("0/0", "N/A") else 0,
        video=video.get("codec_name"),
        color_space=video.get("color_space"),
        audio=audio.get("codec_name"),
        bytes=Path(path).stat().st_size,
    )


def thumbnail(path, dest, meta):
    if meta["video"]:
        return run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-y",
                "-ss",
                str(min(1, meta["duration"] / 3)),
                "-i",
                path,
                "-vf",
                "scale=480:-2",
                "-frames:v",
                "1",
                dest,
            ]
        )
    return run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-i",
            path,
            "-t",
            "10",
            "-filter_complex",
            "atrim=duration=10,showwavespic=s=480x220:colors=0xf36e87",
            "-frames:v",
            "1",
            dest,
        ]
    )


def audio_slice(path, dest, start, duration):
    run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-ss",
            str(start),
            "-i",
            path,
            "-t",
            str(duration),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            dest,
        ],
        timeout=3600,
    )
