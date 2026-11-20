"""Project library: folders, rename, move, duplicate and recently opened."""

import shutil
import time
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from . import db

router = APIRouter()


class FolderName(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class ProjectPatch(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=150)
    folder: Optional[str] = None
    move: bool = False


def clean(name):
    name = name.strip()
    if not name:
        raise ValueError("Unesite naziv.")
    return name


def folder_row(fid, conn):
    row = conn.execute("SELECT * FROM folders WHERE id=?", (fid,)).fetchone()
    if not row:
        raise LookupError("Folder nije pronađen.")
    return dict(row)


@router.get("/api/folders")
def folders():
    with db.tx() as conn:
        return [
            dict(r) for r in conn.execute("SELECT * FROM folders ORDER BY created")
        ]


@router.post("/api/folders", status_code=201)
def create_folder(payload: FolderName):
    fid = db.uid()
    with db.tx(True) as conn:
        conn.execute(
            "INSERT INTO folders(id,name,created) VALUES(?,?,?)",
            (fid, clean(payload.name), time.time()),
        )
        return folder_row(fid, conn)


@router.patch("/api/folders/{fid}")
def rename_folder(fid: str, payload: FolderName):
    with db.tx(True) as conn:
        folder_row(fid, conn)
        conn.execute(
            "UPDATE folders SET name=? WHERE id=?", (clean(payload.name), fid)
        )
        return folder_row(fid, conn)


@router.delete("/api/folders/{fid}")
def delete_folder(fid: str):
    """Deletes only the folder; its projects return to the library root."""
    with db.tx(True) as conn:
        folder_row(fid, conn)
        conn.execute("UPDATE projects SET folder=NULL WHERE folder=?", (fid,))
        conn.execute("DELETE FROM folders WHERE id=?", (fid,))
    return {"deleted": True}


@router.patch("/api/projects/{pid}")
def update_project(pid: str, payload: ProjectPatch):
    with db.tx(True) as conn:
        db.project(pid, conn)
        if payload.name is not None:
            conn.execute(
                "UPDATE projects SET name=? WHERE id=?", (clean(payload.name), pid)
            )
        if payload.move:
            if payload.folder is not None:
                folder_row(payload.folder, conn)
            conn.execute(
                "UPDATE projects SET folder=? WHERE id=?", (payload.folder, pid)
            )
        return db.project(pid, conn)


@router.post("/api/projects/{pid}/opened")
def opened(pid: str):
    with db.tx(True) as conn:
        db.project(pid, conn)
        conn.execute("UPDATE projects SET opened=? WHERE id=?", (time.time(), pid))
    return {"opened": True}


@router.post("/api/projects/{pid}/duplicate", status_code=201)
def duplicate(pid: str):
    """Copies the project folder (media, assets, caches) and editable entries; exports and jobs stay with the original."""
    new = db.uid()
    with db.tx() as conn:
        src = db.project(pid, conn)
    target = db.folder(new)
    if db.folder(pid).exists():
        shutil.copytree(
            db.folder(pid), target, ignore=shutil.ignore_patterns("exports")
        )
    try:
        with db.tx(True) as conn:
            if conn.execute(
                "SELECT 1 FROM jobs WHERE project=? AND status IN ('queued','running')",
                (pid,),
            ).fetchone():
                raise HTTPException(409, "Sačekajte da se aktivni poslovi završe.")
            now = time.time()
            conn.execute(
                "INSERT INTO projects(id,name,created,media,folder,opened) SELECT ?,substr(name || ' (kopija)',1,150),?,media,folder,NULL FROM projects WHERE id=?",
                (new, now, pid),
            )
            conn.execute(
                "INSERT INTO entries(project,kind,id,body,created) SELECT ?,kind,id,body,created FROM entries WHERE project=? AND kind!='export'",
                (new, pid),
            )
            return db.project(new, conn)
    except BaseException:
        shutil.rmtree(target, ignore_errors=True)
        raise
