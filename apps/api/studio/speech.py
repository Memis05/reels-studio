import difflib
import json
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from functools import lru_cache
from pathlib import Path
from typing import Literal

import psutil
from fastapi import APIRouter
from pydantic import BaseModel, Field
from . import db, media, subtitles
from .jobs import enqueue, log

router = APIRouter()
PROFILES = {
    "medium": ("Faster-Whisper Medium", "faster", "medium"),
    "large": ("Faster-Whisper Large-v3", "faster", "large-v3"),
    "whisperx": ("WhisperX Large-v3", "whisperx", "large-v3"),
    "original": ("OpenAI Whisper Large-v3", "original", "large-v3"),
}
PACKAGE = {"faster": "faster_whisper", "whisperx": "whisperx", "original": "whisper"}
REPO = Path(__file__).resolve().parents[3]
MODELS = db.ROOT / "models"
LIBRARY = Path(os.environ.get("REELS_MODEL_LIBRARY", MODELS)).resolve()


def interpreter(engine):
    custom = os.environ.get("REELS_PYTHON_" + engine.upper())
    local = REPO / ".workers" / engine / "Scripts" / "python.exe"
    return custom or str(local if local.exists() else sys.executable)


@lru_cache(maxsize=12)
def package_ready(python, module, mtime):
    try:
        return (
            subprocess.run(
                [python, "-c", "import " + module],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=90,
            ).returncode
            == 0
        )
    except (OSError, subprocess.TimeoutExpired):
        return False


def model_file(profile):
    _, engine, size = PROFILES[profile]
    if engine == "original":
        for file in [
            MODELS / "original" / (size + ".pt"),
            LIBRARY / "original" / (size + ".pt"),
            Path.home() / ".cache" / "whisper" / (size + ".pt"),
        ]:
            if file.is_file():
                return file
        return None
    hub = Path(
        os.environ.get(
            "HF_HUB_CACHE",
            Path(os.environ.get("HF_HOME", Path.home() / ".cache" / "huggingface"))
            / "hub",
        )
    )
    cache = hub / ("models--Systran--faster-whisper-" + size) / "snapshots"
    for folder in [
        MODELS / profile,
        LIBRARY / profile,
        *(cache.glob("*") if cache.is_dir() else []),
    ]:
        if all(
            (folder / file).is_file()
            for file in ["model.bin", "config.json", "tokenizer.json"]
        ):
            return folder
    return None


def profile_info(profile):
    name, engine, size = PROFILES[profile]
    python = interpreter(engine)
    check = Path(python).parent.parent / "Lib" / "site-packages"
    ready = package_ready(
        python, PACKAGE[engine], check.stat().st_mtime if check.exists() else 0
    )
    model = model_file(profile)
    used = (
        0
        if not model
        else model.stat().st_size
        if model.is_file()
        else sum(f.stat().st_size for f in model.rglob("*") if f.is_file())
    )
    return dict(
        id=profile,
        name=name,
        engine=engine,
        available=bool(ready and model),
        installed=ready,
        downloaded=bool(model),
        managed=bool(model and model.is_relative_to(MODELS)),
        bytes=used,
        estimated_gb=(1.5 if size == "medium" else 3.1),
        reason=""
        if ready and model
        else (
            "Instalirajte engine " + engine + " pomoću scripts/install-engine.ps1."
            if not ready
            else "Preuzmite težine modela."
        ),
    )


def windows_adapters():
    if os.name != "nt":
        return []
    import win32api
    names = []
    for index in range(32):
        try:
            adapter = win32api.EnumDisplayDevices(None, index)
        except win32api.error:
            break
        if adapter.DeviceID.startswith("PCI") and adapter.DeviceString not in names:
            names.append(adapter.DeviceString)
    return names


_probe_lock = threading.Lock()


def display_adapters():
    try:
        return windows_adapters()
    except (ImportError, OSError):
        return []


@lru_cache(maxsize=1)
def _probe_amf():
    from .render import video_options
    if not any("amd" in name.lower() or "radeon" in name.lower() for name in display_adapters()):
        return False
    try:
        probe_encoder(video_options("amf", "optimized"))
        return True
    except (ValueError, OSError, subprocess.TimeoutExpired):
        return False


def amf_available():
    # Settings and diagnostics may arrive together on first launch.
    with _probe_lock:
        return _probe_amf()


def probe_encoder(options):
    media.run(["ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i",
               "testsrc2=s=640x360:r=25", "-frames:v", "4", "-an",
               *options, "-f", "null", "-"], 15)


@router.get("/api/system/gpu")
@lru_cache(maxsize=1)
def gpu_diagnostics():
    # Run only on the system settings page. Encoder listings alone say
    # nothing about driver support. Exercise real frames without media files.
    adapters = display_adapters()
    detected = " ".join(adapters).lower()
    checks = {}
    if "amd" in detected or "radeon" in detected:
        checks["h264_amf"] = amf_available()
    for vendor, encoder in (("nvidia", "h264_nvenc"), ("intel", "h264_qsv")):
        if vendor not in detected:
            continue
        try:
            probe_encoder(["-c:v", encoder])
            checks[encoder] = True
        except (ValueError, OSError, subprocess.TimeoutExpired):
            checks[encoder] = False
    try:
        cuda = int(media.run([interpreter("faster"), "-c",
            "import ctranslate2;print(ctranslate2.get_cuda_device_count())"], 15).strip())
    except (ValueError, OSError, subprocess.TimeoutExpired):
        cuda = None
    return dict(adapters=adapters, encoders=checks, cuda=cuda)


@router.get("/api/system")
def system():
    gpu = None
    if shutil.which("nvidia-smi"):
        try:
            gpu = (
                media.run(
                    [
                        "nvidia-smi",
                        "--query-gpu=name,memory.total,driver_version",
                        "--format=csv,noheader",
                    ],
                    10,
                )
                .decode()
                .strip()
            )
        except (ValueError, OSError, subprocess.TimeoutExpired):
            pass
    return dict(
        aligners=[p.name for p in (MODELS / "alignment").glob("*") if p.is_dir()],
        diarization=(MODELS / "diarization" / "config.yaml").is_file(),
        cpu=platform.processor() or platform.machine(),
        arch=platform.machine(),
        disk=shutil.disk_usage(db.ROOT).free,
        ram=psutil.virtual_memory().available,
        gpu=gpu,
        ffmpeg=shutil.which("ffmpeg"),
        ffprobe=shutil.which("ffprobe"),
        storage=str(db.ROOT),
        profiles=[profile_info(k) for k in PROFILES],
    )


class SpeechOptions(BaseModel):
    profile: Literal["medium", "large", "whisperx", "original"] = "medium"
    language: Literal["bs", "hr", "sr", "en", "auto"] = "bs"
    device: Literal["auto", "cpu", "cuda"] = "auto"
    vad: bool = True
    diarize: bool = False
    beam: int = Field(default=5, ge=1, le=20)
    prompt: str = Field(default="", max_length=2000)
    start: subtitles.Time = 0
    duration: float = Field(default=60, gt=0, le=600, allow_inf_nan=False)
    reference: str = Field(default="", max_length=16000)
    # Transcribe only [range_start, range_end); 0/0 = whole recording.
    range_start: float = Field(default=0, ge=0, allow_inf_nan=False)
    range_end: float = Field(default=0, ge=0, allow_inf_nan=False)


@router.put("/api/projects/{pid}/speech")
def preference(pid: str, opt: SpeechOptions):
    with db.tx(True) as conn:
        db.project(pid, conn)
        db.put(conn, pid, "preferences", {"id": "speech", **opt.model_dump()})
    return opt


@router.post("/api/projects/{pid}/speech/{operation}")
def schedule(pid: str, operation: Literal["transcribe", "compare"], opt: SpeechOptions):
    profiles = (
        [p for p in PROFILES if profile_info(p)["available"]]
        if operation == "compare"
        else [opt.profile]
    )
    if not profiles or not profile_info(profiles[0])["available"]:
        raise ValueError("Nema dostupnog modela za ovaj izbor. Otvorite Postavke.")
    with db.tx(True) as conn:
        meta = db.project(pid, conn)["media"]
        if not meta or not meta["audio"]:
            raise ValueError("Snimak mora sadržavati zvuk.")
        if opt.range_end and not opt.range_start < opt.range_end <= meta["duration"] + 0.01:
            raise ValueError("Raspon za titlovanje nije ispravan.")
        if operation == "compare" and opt.start >= meta["duration"]:
            raise ValueError("Početak je izvan snimka.")
        base_revision = subtitles.active(pid, conn).get("revision")
        for row in conn.execute("SELECT id,args FROM jobs WHERE project=? AND kind=? AND status IN ('queued','running')", (pid, operation)):
            args = json.loads(row["args"])
            if all(args.get(key) == value for key, value in opt.model_dump().items()) and args.get("base_revision") == base_revision:
                return {"id":row["id"]}
        return {
            "id": enqueue(
                conn,
                pid,
                operation,
                {
                    **opt.model_dump(),
                    "profiles": profiles,
                    "base_revision": base_revision,
                },
            )
        }


@router.post("/api/models/{profile}/download")
def download(profile: str, confirm: bool = False):
    if profile not in PROFILES or not confirm:
        raise ValueError("Potvrdite preuzimanje odabranog modela.")
    info = profile_info(profile)
    if not info["installed"] or info["downloaded"]:
        raise ValueError(info["reason"] or "Model je već dostupan.")
    if shutil.disk_usage(db.ROOT).free < info["estimated_gb"] * 1.2e9:
        raise ValueError("Nema dovoljno slobodnog prostora za model.")
    with db.tx(True) as conn:
        for row in conn.execute("SELECT id,args FROM jobs WHERE kind='download' AND status IN ('queued','running')"):
            if json.loads(row["args"])["profile"] == profile:
                return {"id": row["id"]}
        return {"id": enqueue(conn, None, "download", {"profile": profile})}


@router.delete("/api/models/{profile}")
def remove(profile: str):
    if profile not in PROFILES:
        raise LookupError("Nepoznat model.")
    with db.tx(True) as conn:
        if conn.execute(
            "SELECT 1 FROM jobs WHERE status IN ('queued','running') AND kind IN ('compare','transcribe','download')"
        ).fetchone():
            raise ValueError("Sačekajte završetak aktivnih AI poslova.")
        path = model_file(profile)
        if not path or not path.is_relative_to(MODELS):
            raise ValueError("Model se nalazi izvan direktorija kojim studio upravlja.")
        if path.is_file():
            path.unlink()
        else:
            shutil.rmtree(path)
    return {"deleted": True}


def distance(reference, actual):
    previous = list(range(len(actual) + 1))
    for i, a in enumerate(reference, 1):
        current = [i]
        for j, b in enumerate(actual, 1):
            current.append(
                min(previous[j] + 1, current[-1] + 1, previous[j - 1] + (a != b))
            )
        previous = current
    return previous[-1] / max(1, len(reference))


def measure(reference, text):
    a = " ".join(reference.lower().split())
    b = " ".join(text.lower().split())
    return dict(wer=distance(a.split(), b.split()), cer=distance(a, b)) if a else {}


def inference_rss(process):
    # A Windows virtual environment may launch the real interpreter as a child.
    total = 0
    for member in [process, *process.children(recursive=True)]:
        try:
            total += member.memory_info().rss
        except psutil.NoSuchProcess:
            continue
    return total


def receive_model(jid, command, folder, expected):
    deadline = time.monotonic() + 14400
    with subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL, env={**os.environ,"HF_HUB_DISABLE_TELEMETRY":"1"}) as proc:
        while proc.poll() is None:
            if time.monotonic() > deadline:
                proc.kill()
                raise ValueError("Preuzimanje je isteklo. Pokušajte ponovo.")
            try:
                total = sum(p.stat().st_size for p in folder.rglob("*") if p.is_file())
                log(jid, f"Preuzeto {total//10**6} MB · provjera integriteta prije instalacije", min(0.99,total/expected))
            except FileNotFoundError:
                pass
            time.sleep(1)
        if proc.returncode:
            raise ValueError("Preuzimanje ili provjera modela nije uspjela. Provjerite internet i prostor pa ponovite.")


def perform(jid, pid, kind, args):
    profile = args["profile"]
    _, engine, size = PROFILES[profile]
    if kind == "download":
        MODELS.mkdir(parents=True, exist_ok=True)
        if model_file(profile):
            return []
        if engine == "original":
            dest = MODELS / "original"
            dest.mkdir(exist_ok=True)
            code = "import sys,whisper; whisper._download(whisper._MODELS['large-v3'],sys.argv[1],False)"
            with tempfile.TemporaryDirectory() as temp:
                receive_model(jid, [interpreter(engine), "-c", code, temp], Path(temp), 3.1e9)
                (Path(temp) / "large-v3.pt").replace(dest / "large-v3.pt")
        else:
            with tempfile.TemporaryDirectory() as temp:
                dest = Path(temp) / "snapshot"
                receive_model(jid,
                    [
                        interpreter(engine),
                        str(Path(__file__).with_name("verified_model.py")),
                        "Systran/faster-whisper-" + size,
                        str(dest),
                    ],
                    dest,
                    1.5e9 if profile=="medium" else 3.1e9,
                )
                dest.replace(MODELS / profile)
        return []
    with db.tx() as conn:
        meta = db.project(pid, conn)["media"]
    ranged = kind == "transcribe" and args.get("range_end", 0) > args.get("range_start", 0)
    start = args["start"] if kind == "compare" else args["range_start"] if ranged else 0
    duration = (
        min(args["duration"], meta["duration"] - start)
        if kind == "compare"
        else min(args["range_end"], meta["duration"]) - start
        if ranged
        else meta["duration"]
    )
    if kind == "transcribe":
        log(jid, f"[step] Priprema zvuka {subtitles.stamp(start)[:8]} – {subtitles.stamp(start + duration)[:8]}")
    results = []
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        media.audio_slice(
            db.folder(pid) / meta["file"], work / "audio.wav", start, duration
        )
        for i, profile in enumerate(args["profiles"]):
            log(
                jid,
                "[step] Učitavam model: " + PROFILES[profile][0],
                i / len(args["profiles"]) if kind == "compare" else None,
            )
            engine = PROFILES[profile][1]
            progress_file = work / ("progress-" + profile + ".txt")
            cfg = {
                **args,
                "progress_file": str(progress_file),
                "engine": engine,
                "model": str(model_file(profile)),
                "source": str(work / "audio.wav"),
                "align_dir": str(MODELS / "alignment"),
                "diarization_dir": str(MODELS / "diarization"),
            }
            cfgpath = work / "config.json"
            cfgpath.write_text(db.pack(cfg), "utf-8")
            out = work / "result.json"
            begin = time.monotonic()
            with (work / "error.log").open("wb") as errors:
                proc = subprocess.Popen(
                    [
                        interpreter(engine),
                        str(Path(__file__).with_name("inference.py")),
                        str(cfgpath),
                        str(out),
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=errors,
                    stdin=subprocess.DEVNULL,
                    env={
                        **os.environ,
                        "HF_HUB_OFFLINE": "1",
                        "TRANSFORMERS_OFFLINE": "1",
                        "HF_HUB_DISABLE_TELEMETRY": "1",
                        "PYANNOTE_METRICS_ENABLED": "0",
                        "OTEL_SDK_DISABLED": "true",
                        "DO_NOT_TRACK": "1",
                        "MPLCONFIGDIR": str(work / "mpl"),
                    },
                )
                peak = 0
                previous_progress = 0.0
                while proc.poll() is None:
                    try:
                        peak = max(peak, inference_rss(psutil.Process(proc.pid)))
                    except psutil.NoSuchProcess:
                        pass
                    if progress_file.exists():
                        try:
                            progress = float(progress_file.read_text("ascii"))
                        except (ValueError, PermissionError):
                            progress = previous_progress
                        if progress > previous_progress:
                            previous_progress = progress
                            log(
                                jid,
                                f"[progress] Obrađeno {round(progress * 100)}% zvuka",
                                (i + progress) / len(args["profiles"]),
                            )
                    time.sleep(0.2)
            if proc.returncode:
                msg = (
                    (work / "error.log")
                    .read_text("utf-8", errors="replace")
                    .strip()
                    .splitlines()
                )
                message = msg[-1][:500] if msg else "Engine je prekinut."
                if kind == "transcribe":
                    raise ValueError(message)
                results.append(dict(profile=profile, error=message))
                continue
            output = json.loads(out.read_text("utf-8"))
            rows = subtitles.relative(output["segments"], 0, duration)
            for s in rows:
                s["start"] += start
                s["end"] += start
                for w in s["words"]:
                    w["start"] += start
                    w["end"] += start
            output.update(
                segments=subtitles.validate(rows, meta["duration"]),
                profile=profile,
                elapsed=time.monotonic() - begin,
                peak_bytes=peak,
            )
            if kind == "transcribe" and ranged:
                with db.tx() as conn:
                    kept = [
                        s
                        for s in subtitles.active(pid, conn)["segments"]
                        if s["end"] <= start or s["start"] >= start + duration
                    ]
                merged = sorted(kept + output["segments"], key=lambda s: s["start"])
                output["segments"] = [{**s, "id": i + 1} for i, s in enumerate(merged)]
                log(jid, f"[step] Novih titlova u rasponu: {len(merged) - len(kept)}")
            if kind == "transcribe":
                doc = {
                    **output,
                    "id": jid,
                    "source": "whisper",
                    "label": PROFILES[profile][0],
                    "created": time.time(),
                    "revision": subtitles.artifacts(pid, output["segments"]),
                }
                return [
                    ("transcript", doc),
                    (
                        "transcript",
                        {
                            "id": "edited",
                            "version": jid,
                            "modified": False,
                            "segments": doc["segments"],
                            "revision": doc["revision"],
                        },
                    ),
                ]
            text = " ".join(s["text"] for s in rows)
            results.append({**output, "text": text, **measure(args["reference"], text)})
    first = next((r["text"] for r in results if "text" in r), None)
    if first is None:
        raise ValueError(" · ".join(r["profile"] + ": " + r["error"] for r in results))
    for r in results:
        if "text" in r:
            r["diff"] = " ".join(difflib.ndiff(first.split(), r["text"].split()))
    return [
        ("comparison", dict(id=jid, start=start, duration=duration, results=results))
    ]
