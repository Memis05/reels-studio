"""Global app settings (Codex model + reasoning effort) with per-project overrides.

The model catalogue comes from the user's own Codex CLI (`codex debug models`), so it
lists exactly the models available on their ChatGPT subscription.
"""

import json
import subprocess
import threading
import time
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import db

router = APIRouter()
FILE = db.ROOT / "settings.json"
EFFORTS = ("minimal", "low", "medium", "high", "xhigh", "max")
Effort = Literal["minimal", "low", "medium", "high", "xhigh", "max"]
Encoder = Literal["cpu", "amf"]
DEFAULTS = {"encoder": "auto", "codex_model": None, "codex_effort": "high"}
_lock = threading.Lock()
_cache = {"at": 0.0, "models": None}


def load():
    try:
        return {**DEFAULTS, **json.loads(FILE.read_text("utf-8"))}
    except (OSError, ValueError):
        return dict(DEFAULTS)


class Global(BaseModel):
    codex_model: str | None = Field(default=None, max_length=120)
    codex_effort: Effort = "high"


@router.get("/api/settings")
def get_settings():
    return resolved_settings(load())


def resolved_settings(data):
    from .speech import amf_available

    mode = data["encoder"]
    encoder = "amf" if mode in ("auto", "amf") and amf_available() else "cpu"
    return {**data, "encoder_mode": mode, "encoder": encoder}


@router.put("/api/settings")
def put_settings(body: Global):
    return resolved_settings(save_patch(body.model_dump()))


class EncoderChoice(BaseModel):
    encoder: Encoder | Literal["auto"]


@router.put("/api/settings/encoder")
def put_encoder(body: EncoderChoice):
    if body.encoder == "amf":
        require_amf()
    return resolved_settings(save_patch(body.model_dump()))


def require_amf():
    from .speech import amf_available
    if not amf_available():
        raise ValueError("AMD AMF nije dostupan. Provjerite drajver ili odaberite CPU u Postavke → Sistem.")


def save_patch(patch):
    with _lock:
        data = {**load(), **patch}
        tmp = FILE.with_suffix(".tmp")
        tmp.write_text(db.pack(data), "utf-8")
        tmp.replace(FILE)
    return data


def catalogue(refresh=False):
    from .analysis import executable

    with _lock:
        if not refresh and _cache["models"] is not None and time.time() - _cache["at"] < 600:
            return _cache["models"]
    exe = executable()
    models = []
    if exe:
        try:
            out = subprocess.run(
                [exe, "debug", "models"], capture_output=True, timeout=30
            )
            raw = json.loads(out.stdout.decode("utf-8", "replace")) if out.returncode == 0 else {}
            for m in raw.get("models", []):
                if m.get("visibility") != "list":
                    continue
                models.append(
                    dict(
                        id=m["slug"],
                        name=m.get("display_name") or m["slug"],
                        description=m.get("description") or "",
                        default_effort=m.get("default_reasoning_level"),
                        efforts=[
                            l["effort"]
                            for l in m.get("supported_reasoning_levels", [])
                            if l.get("effort") in EFFORTS
                        ],
                    )
                )
        except (OSError, ValueError, subprocess.TimeoutExpired):
            models = []
    with _lock:
        _cache.update(at=time.time(), models=models)
    return models


@router.get("/api/codex/models")
def models(refresh: bool = False):
    return {"models": catalogue(refresh), "settings": load()}


_login = {"proc": None, "url": None, "started": 0.0}


def _read_login(proc):
    import re

    for line in proc.stdout:
        found = re.search(r"https://\S+", line)
        if found and not _login["url"]:
            _login["url"] = found.group(0)


@router.post("/api/codex/login")
def login():
    """Start the official `codex login` (ChatGPT sign-in in the browser)."""
    from .analysis import executable

    exe = executable()
    if not exe:
        raise ValueError("Codex CLI nije instaliran.")
    proc = _login["proc"]
    if proc and proc.poll() is None:
        return {"pending": True, "url": _login["url"]}
    proc = subprocess.Popen(
        [exe, "login"],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    _login.update(proc=proc, url=None, started=time.time())
    threading.Thread(target=_read_login, args=(proc,), daemon=True).start()
    for _ in range(30):
        if _login["url"] or proc.poll() is not None:
            break
        time.sleep(0.1)
    return {"pending": proc.poll() is None, "url": _login["url"]}


@router.get("/api/codex/login")
def login_state():
    proc = _login["proc"]
    pending = bool(proc and proc.poll() is None)
    if pending and time.time() - _login["started"] > 600:
        proc.kill()
        pending = False
    return {"pending": pending, "url": _login["url"] if pending else None}


@router.post("/api/codex/logout")
def logout():
    from .analysis import executable

    exe = executable()
    if not exe:
        raise ValueError("Codex CLI nije instaliran.")
    subprocess.run([exe, "logout"], capture_output=True, timeout=30)
    with _lock:
        _cache.update(at=0.0, models=None)
    return {"logged_out": True}


class ProjectAI(BaseModel):
    model: str | None = Field(default=None, max_length=120)
    effort: Effort | None = None


@router.put("/api/projects/{pid}/ai")
def put_project(pid: str, body: ProjectAI):
    with db.tx(True) as conn:
        db.project(pid, conn)
        item = {"id": "ai", **body.model_dump()}
        db.put(conn, pid, "preferences", item)
        return item


def resolve(pid, conn):
    """Model and effort for a Codex call: project override first, then global settings."""
    glob = load()
    own = next(
        (v for v in db.entries(pid, "preferences", conn) if v["id"] == "ai"), {}
    )
    return {
        "model": own.get("model") or glob["codex_model"],
        "effort": own.get("effort") or glob["codex_effort"],
    }
