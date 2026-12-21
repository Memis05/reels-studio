import asyncio
import hashlib
import json
import os
import threading
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Request
from . import db, media

router = APIRouter()
lock = threading.Lock()
limit_file = db.ROOT / "cache-limit.json"


@router.get("/api/desktop/busy")
def busy():
    with db.tx() as conn:
        return {
            "busy": bool(
                conn.execute(
                    "SELECT 1 FROM jobs WHERE status IN ('running','queued') LIMIT 1"
                ).fetchone()
            )
        }


def cache_files(conn):
    for row in conn.execute("SELECT id,media FROM projects WHERE media IS NOT NULL"):
        pid = row["id"]
        folder = db.folder(pid)
        stem = Path(json.loads(row["media"])["file"]).stem
        if folder.resolve() != folder or Path(stem).name != stem:
            continue
        for cat, suffix in [("audio", ".peaks.json"), ("video", ".strip240.jpg")]:
            path = folder / (stem + suffix)
            if path.is_file() and not path.is_symlink():
                yield path.stat().st_mtime, pid, cat, path


def manage(category=None, limit=None):
    with lock, db.tx(category is not None) as conn:
        if limit is not None:
            if not 1 <= limit <= 102400:
                raise ValueError("Unesite 1–102400 MiB.")
            tmp = limit_file.with_suffix(".tmp")
            tmp.write_text(str(limit), "ascii")
            tmp.replace(limit_file)
        try:
            maximum = int(limit_file.read_text("ascii")) if limit_file.exists() else 512
        except ValueError:
            maximum = 512
        active = {
            r[0]
            for r in conn.execute(
                "SELECT project FROM jobs WHERE status IN ('running','queued')"
            )
        }
        files = sorted(cache_files(conn))
        total = sum(p.stat().st_size for _, _, _, p in files)
        usage = {"audio": 0, "video": 0}
        freed = 0
        for _, pid, cat, path in files:
            size = path.stat().st_size
            if pid not in active and (
                cat == category
                or (category == "limit" and total - freed > maximum * 2**20)
            ):
                try:
                    path.unlink()
                    freed += size
                    continue
                except PermissionError:
                    if category != "limit":
                        raise ValueError(
                            "Datoteka je u upotrebi ili je disk samo za čitanje."
                        )
            usage[cat] += size
        return dict(
            usage=usage, freed=freed, limit=maximum, location=str(db.ROOT / "projects")
        )


@router.get("/api/cache")
def usage():
    return manage()


@router.post("/api/cache/{category}")
def clear(category: Literal["audio", "video", "limit"], limit: int | None = None):
    return manage(category, limit)


@router.put("/api/projects/{pid}/relink")
async def relink(pid: str, request: Request):
    with db.tx() as conn:
        old = db.project(pid, conn)["media"]
    if not old:
        raise ValueError("Projekat nema original.")
    folder = db.folder(pid)
    dest = folder / old["file"]
    if dest.exists() or dest.resolve().parent != folder:
        raise ValueError("Original postoji ili je putanja neispravna.")
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / (db.uid() + dest.suffix)
    digest = hashlib.sha256()
    try:
        with tmp.open("xb") as out:
            async for chunk in request.stream():
                await asyncio.to_thread(digest.update, chunk)
                await asyncio.to_thread(out.write, chunk)
        if old.get("sha256") and old["sha256"] != digest.hexdigest():
            raise ValueError("Kontrolni zbir ne odgovara originalu.")
        new = await asyncio.to_thread(media.probe, tmp)
        if any(
            old[k] != new[k]
            for k in ("duration", "width", "height", "bytes", "video", "audio")
        ):
            raise ValueError("Snimak ne odgovara izvorniku.")
        with db.tx(True) as conn:
            if db.project(pid, conn)["media"] != old:
                raise ValueError("Projekat je izmijenjen.")
            os.link(tmp, dest)
        thumb = folder / old["thumb"]
        if not thumb.exists():
            await asyncio.to_thread(media.thumbnail, dest, thumb, old)
        return {"restored": True}
    finally:
        tmp.unlink(missing_ok=True)
