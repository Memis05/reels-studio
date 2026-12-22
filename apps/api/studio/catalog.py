"""Shared asset library: intros, outros, overlay images and fonts reusable in every project.

Items are copied into a project's assets when used, so renders and duplicated projects stay
self-contained. The bundled studio assets are always offered as read-only items.
"""

import json
import shutil
import tempfile
import threading
import time
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, Response

from . import db, media, resources
from .editor import receive

router = APIRouter()
BUILTINS = {
    "builtin:outro": dict(kind="outro", type="video", name="Hvala na gledanju", file=resources.OUTRO.name),
    "builtin:logo": dict(kind="overlay", type="image", name="Logo", file="logo.png"),
    "builtin:gradient": dict(kind="overlay", type="image", name="Gradijent (ponoćni)", file="gradient.png"),
}
Kind = Literal["intro", "outro", "overlay", "font"]
TYPES = {"intro": "video", "outro": "video", "overlay": "image", "font": "font"}
_durations: dict[str, float] = {}
# A fast delete can otherwise unlink the input while FFmpeg is still reading it.
# Fixed stripes avoid retaining locks for every historical asset.
_thumbnail_locks = [threading.Lock() for _ in range(32)]


def folder():
    path = db.ROOT / "catalog"
    path.mkdir(parents=True, exist_ok=True)
    return path


def builtin(iid):
    item = BUILTINS[iid]
    path = resources.ROOT / item["file"]
    out = {**item, "id": iid, "builtin": True, "created": 0}
    if item["type"] == "video":
        if iid not in _durations:
            _durations[iid] = media.probe(path)["duration"]
        out["duration"] = _durations[iid]
    return out, path


def find(iid):
    if iid in BUILTINS:
        return builtin(iid)
    with db.tx() as conn:
        row = conn.execute("SELECT body FROM catalog WHERE id=?", (iid,)).fetchone()
    if not row:
        raise LookupError("Stavka biblioteke nije pronađena.")
    item = json.loads(row[0])
    return item, folder() / item["file"]


@router.get("/api/catalog")
def items():
    out = []
    for iid in BUILTINS:
        if (resources.ROOT / BUILTINS[iid]["file"]).is_file():
            out.append(builtin(iid)[0])
    with db.tx() as conn:
        out += [
            json.loads(r[0])
            for r in conn.execute("SELECT body FROM catalog ORDER BY created DESC")
        ]
    return out


@router.post("/api/catalog", status_code=201)
async def upload(name: str, kind: Kind, request: Request):
    item = await receive(folder(), name, request)
    if item["type"] != TYPES[kind]:
        (folder() / item["file"]).unlink(missing_ok=True)
        raise ValueError(
            {
                "video": "Intro i outro moraju biti video (MP4, MOV, WEBM ili MKV).",
                "image": "Overlay mora biti PNG ili JPG slika.",
                "font": "Font mora biti TTF ili OTF.",
            }[TYPES[kind]]
        )
    item.update(kind=kind, builtin=False, created=time.time())
    with db.tx(True) as conn:
        conn.execute(
            "INSERT INTO catalog(id,kind,name,body,created) VALUES(?,?,?,?,?)",
            (item["id"], kind, item["name"], db.pack(item), item["created"]),
        )
    return item


@router.delete("/api/catalog/{iid}")
def remove(iid: str):
    with _thumbnail_locks[hash(iid) % len(_thumbnail_locks)]:
        return _remove(iid)


def _remove(iid: str):
    if iid in BUILTINS:
        raise ValueError("Ugrađene stavke se ne mogu obrisati.")
    item, path = find(iid)
    with db.tx(True) as conn:
        conn.execute("DELETE FROM catalog WHERE id=?", (iid,))
    path.unlink(missing_ok=True)
    (folder() / (iid + ".jpg")).unlink(missing_ok=True)
    return {"deleted": True}


@router.get("/api/catalog/{iid}/file")
def file(iid: str):
    return FileResponse(find(iid)[1])


@router.get("/api/catalog/{iid}/thumbnail")
def thumbnail(iid: str):
    with _thumbnail_locks[hash(iid) % len(_thumbnail_locks)]:
        return _thumbnail(iid)


def _thumbnail(iid: str):
    item, path = find(iid)
    if item["type"] != "video":
        return FileResponse(path)
    suffix = "-" + resources.REVISION if iid in BUILTINS else ""
    dest = folder() / (iid.replace(":", "-") + suffix + ".jpg")
    if not dest.exists():
        with tempfile.TemporaryDirectory(dir=folder()) as temp:
            frame = Path(temp) / "frame.jpg"
            at = min(0.5, max(0, item.get("duration", 1) / 2))
            media.run(
                ["ffmpeg", "-v", "error", "-ss", str(at), "-i", path,
                 "-vf", "scale=320:-2", "-frames:v", "1", frame]
            )
            frame.replace(dest)
    # Only the small, scaled frame is buffered. A FileResponse opens it later,
    # after the lock is released and the library item may have been deleted.
    return Response(dest.read_bytes(), media_type="image/jpeg")


@router.post("/api/projects/{pid}/catalog/{iid}")
def use(pid: str, iid: str):
    """Copy a library item into the project's assets (once) and return the project asset."""
    item, path = find(iid)
    revision = resources.REVISION if iid in BUILTINS else None
    with db.tx() as conn:
        db.project(pid, conn)
        existing = next(
            (a for a in db.entries(pid, "asset", conn) if a.get("catalog") == iid
             and a.get("catalogRevision") == revision), None
        )
    if existing and (db.folder(pid) / existing["file"]).is_file():
        return existing
    aid = db.uid()
    base = db.folder(pid)
    base.mkdir(parents=True, exist_ok=True)
    target = aid + Path(path).suffix.lower()
    shutil.copyfile(path, base / target)
    asset = dict(id=aid, file=target, type=item["type"], name=item["name"], catalog=iid)
    if revision:
        asset["catalogRevision"] = revision
    if item["type"] == "video":
        asset["duration"] = item.get("duration") or media.probe(base / target)["duration"]
    with db.tx(True) as conn:
        db.put(conn, pid, "asset", asset)
    return asset
