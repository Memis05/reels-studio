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
DEFAULTS = {"codex_model": None, "codex_effort": "high"}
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
    return load()


@router.put("/api/settings")
def put_settings(body: Global):
    with _lock:
        data = {**load(), **body.model_dump()}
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
