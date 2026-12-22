import asyncio
import hashlib
import json
import os
import shutil
import stat
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import db, media


@asynccontextmanager
async def lifespan(app):
    from .lifecycle import storage_lock

    with storage_lock():
        db.init()
        for start in app.state.startup_tasks:
            start()
        try:
            yield
        finally:
            for stop in app.state.shutdown_tasks:
                stop()


app = FastAPI(title="Reels Studio AI", lifespan=lifespan, docs_url=None, redoc_url=None)
app.state.startup_tasks = []
app.state.shutdown_tasks = []
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.middleware("http")
async def local_access(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin and urlsplit(origin).netloc != request.headers.get("host"):
        return JSONResponse({"detail": "Dozvoljen je samo lokalni interfejs."}, 403)
    if (
        request.method not in {"GET", "HEAD", "OPTIONS"}
        and request.headers.get("x-studio-token") != db.TOKEN
    ):
        return JSONResponse(
            {"detail": "Osvježite stranicu da obnovite lokalnu sesiju."}, 403
        )
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.exception_handler(ValueError)
async def bad_value(request, exc):
    return JSONResponse({"detail": str(exc)}, 400)


@app.exception_handler(LookupError)
async def missing(request, exc):
    return JSONResponse({"detail": str(exc)}, 404)


@app.get("/api/health")
def health():
    return {"application": "reels-studio-ai", "storage": str(db.ROOT)}


@app.get("/api/session")
def session():
    return JSONResponse({"token": db.TOKEN}, headers={"Cache-Control": "no-store"})


class ProjectName(BaseModel):
    name: str = Field(min_length=1, max_length=150)


@app.post("/api/projects", status_code=201)
def create(payload: ProjectName):
    name = payload.name.strip()
    if not name:
        raise ValueError("Unesite naziv projekta.")
    pid = db.uid()
    with db.tx(True) as conn:
        conn.execute(
            "INSERT INTO projects(id,name,created) VALUES(?,?,?)",
            (pid, name, time.time()),
        )
        return db.project(pid, conn)


@app.get("/api/projects")
def projects():
    with db.tx() as conn:
        items = []
        for row in conn.execute("SELECT id FROM projects ORDER BY created DESC"):
            pid = row[0]
            p = db.project(pid, conn)
            p["suggestions"] = conn.execute(
                "SELECT count(*) FROM entries WHERE project=? AND kind='suggestion'",
                (pid,),
            ).fetchone()[0]
            job = conn.execute(
                "SELECT status,args FROM jobs WHERE project=? AND kind='transcribe' ORDER BY created DESC LIMIT 1",
                (pid,),
            ).fetchone()
            p.update(
                status=job[0] if job else None,
                model=json.loads(job[1]).get("profile") if job else None,
            )
            items.append(p)
        return items


@app.get("/api/projects/{pid}")
def detail(pid: str):
    with db.tx() as conn:
        p = db.project(pid, conn)
        if p["media"]:
            p["missing"] = not (db.folder(pid) / p["media"]["file"]).is_file()
        for kind in [
            "clip",
            "suggestion",
            "revision",
            "preset",
            "asset",
            "transcript",
            "comparison",
            "export",
            "preferences",
        ]:
            p[kind] = db.entries(pid, kind, conn)
        return p


@app.delete("/api/projects/{pid}")
def delete(pid: str):
    with db.tx(True) as conn:
        db.project(pid, conn)
        if conn.execute(
            "SELECT 1 FROM jobs WHERE project=? AND status IN ('queued','running')",
            (pid,),
        ).fetchone():
            raise HTTPException(409, "Prvo prekinite aktivne poslove.")
        conn.execute("DELETE FROM projects WHERE id=?", (pid,))
    from . import stream

    stream.close(pid)
    folder = db.folder(pid)
    if not remove_folder(folder, attempts=8):
        # Windows keeps a file that is still streamed or scanned locked for a moment.
        # The project is already gone, so finish removing its files in the background.
        threading.Thread(
            target=remove_folder, args=(folder, 120, 1.0), daemon=True
        ).start()
    return {"deleted": True}


def _writable(func, path, _):
    os.chmod(path, stat.S_IWRITE)
    func(path)


def remove_folder(folder, attempts=1, pause=0.25):
    for attempt in range(attempts):
        if not folder.exists():
            return True
        try:
            shutil.rmtree(folder, onerror=_writable)
        except OSError:
            if attempt + 1 < attempts:
                time.sleep(pause)
    return not folder.exists()


def purge_orphans():
    """Removes project folders whose project no longer exists, e.g. after an interrupted delete."""
    base = db.ROOT / "projects"
    if not base.is_dir():
        return
    with db.tx() as conn:
        known = {row[0] for row in conn.execute("SELECT id FROM projects")}
    for folder in base.iterdir():
        try:
            pid = db.key(folder.name)
        except ValueError:
            continue
        if pid == folder.name and pid not in known and folder.is_dir() and not folder.is_symlink():
            remove_folder(folder)


app.state.startup_tasks.append(purge_orphans)


@app.put("/api/projects/{pid}/media")
async def upload(pid: str, name: str, request: Request):
    ext = Path(name).suffix.lower()
    if ext not in media.EXTENSIONS:
        raise ValueError("Nepodržan format snimka.")
    with db.tx() as conn:
        if db.project(pid, conn)["media"]:
            raise HTTPException(409, "Projekat već ima originalni snimak.")
    base = db.folder(pid)
    base.mkdir(parents=True, exist_ok=True)
    path = base / (db.uid() + ext)
    thumb = path.with_suffix(".jpg")
    digest = hashlib.sha256()
    try:
        with path.open("xb") as dest:
            async for chunk in request.stream():
                if chunk:
                    await asyncio.to_thread(digest.update, chunk)
                    await asyncio.to_thread(dest.write, chunk)
        meta = await asyncio.to_thread(media.probe, path)
        await asyncio.to_thread(media.thumbnail, path, thumb, meta)
        meta.update(file=path.name, thumb=thumb.name, name=Path(name).name, sha256=digest.hexdigest())
        with db.tx(True) as conn:
            if (
                conn.execute(
                    "UPDATE projects SET media=? WHERE id=? AND media IS NULL",
                    (db.pack(meta), pid),
                ).rowcount
                != 1
            ):
                raise HTTPException(409, "Projekat je u međuvremenu izmijenjen.")
        return meta
    except BaseException:
        path.unlink(missing_ok=True)
        thumb.unlink(missing_ok=True)
        raise


@app.get("/api/projects/{pid}/source")
def source(pid: str, thumbnail: bool = False):
    with db.tx() as conn:
        meta = db.project(pid, conn)["media"]
    if not meta:
        raise LookupError("Učitajte snimak.")
    return FileResponse(db.folder(pid) / meta["thumb" if thumbnail else "file"])


def mount_web():
    dist = Path(__file__).resolve().parents[2] / "web" / "dist"
    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True), name="studio")
