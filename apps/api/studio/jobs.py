"""A durable FIFO. Each worker is a disposable process; commit results and status together."""

import asyncio
import json
import logging
import subprocess
import sys
import threading
import time

import psutil
from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from . import db, workdir
from .lifecycle import worker_group

router = APIRouter()
stop_event = threading.Event()
thread = None


def enqueue(conn, pid, kind, args):
    jid = db.uid()
    conn.execute(
        "INSERT INTO jobs(id,project,kind,args,status,created) VALUES(?,?,?,?,?,?)",
        (jid, pid, kind, db.pack(args), "queued", time.time()),
    )
    return jid


def log(jid, message, progress=None):
    with db.tx(True) as conn:
        conn.execute(
            "UPDATE jobs SET log=substr(log || ?, -40000), progress=COALESCE(?,progress) WHERE id=? AND status='running'",
            ("\n" + str(message)[:4000], progress, jid),
        )


def kill_tree(proc):
    try:
        parent = psutil.Process(proc.pid)
        children = parent.children(recursive=True)
        parent.kill()
        for child in reversed(children):
            try:
                child.kill()
            except psutil.NoSuchProcess:
                pass
        proc.wait(10)
    except psutil.NoSuchProcess:
        pass


def dispatch():
    while not stop_event.is_set():
        with db.tx(True) as conn:
            row = conn.execute(
                "SELECT id FROM jobs WHERE status='queued' ORDER BY created LIMIT 1"
            ).fetchone()
            if row:
                jid = row[0]
                conn.execute(
                    "UPDATE jobs SET status='running', started=? WHERE id=?",
                    (time.time(), jid),
                )
        if not row:
            stop_event.wait(0.25)
            continue
        proc = None
        try:
            proc = subprocess.Popen(
                [sys.executable, "-m", "studio.worker", jid],
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            with worker_group(proc):
                proc.stdin.write(b"go\n")
                proc.stdin.flush()
                while proc.poll() is None:
                    with db.tx() as conn:
                        current = conn.execute(
                            "SELECT status FROM jobs WHERE id=?", (jid,)
                        ).fetchone()
                    if stop_event.is_set() or not current or current[0] == "cancelled":
                        kill_tree(proc)
                        break
                    time.sleep(0.15)
        except Exception as exc:
            if proc and proc.poll() is None:
                kill_tree(proc)
            log(jid, "Pokretanje radnika nije uspjelo: " + str(exc))
        finally:
            if proc and proc.stdin:
                proc.stdin.close()
            with db.tx(True) as conn:
                conn.execute(
                    "UPDATE jobs SET status=?,ended=?,log=log || ? WHERE id=? AND status='running'",
                    (
                        "cancelled" if stop_event.is_set() else "error",
                        time.time(),
                        "\nRadnik je prekinut.",
                        jid,
                    ),
                )

            clean_job(jid)


def clean_job(jid):
    # Windows may retain the decoder's file handles briefly after termination.
    # Retry the idempotent cleanup before falling back to next startup.
    for delay in (0, 0.05, 0.15, 0.35, 0.75, 1.5):
        if delay:
            time.sleep(delay)
        try:
            _remove_job_files(jid)
            return
        except OSError as exc:
            if delay == 1.5:
                logging.getLogger(__name__).warning(
                    "Temporary files for job %s could not be removed (%s)", jid, exc.errno
                )


def _remove_job_files(jid):
    workdir.cleanup(jid)
    with db.tx() as conn:
        row = conn.execute(
            "SELECT project,kind,status FROM jobs WHERE id=?", (jid,)
        ).fetchone()
    if row and row["project"] and row["status"] in {"error", "cancelled"}:
        base = db.folder(row["project"])
        if row["kind"] in {"preview", "render"}:
            for ext in ("mp4", "srt"):
                (base / "exports" / (db.key(jid) + "." + ext)).unlink(
                    missing_ok=True
                )
        if row["kind"] == "proxy":
            (base / (db.key(jid) + ".mp4")).unlink(missing_ok=True)


def start():
    from .maintenance import manage
    manage("limit")
    global thread
    with db.tx(True) as conn:
        conn.execute(
            "UPDATE jobs SET status='cancelled',ended=?,log=log || ? WHERE status IN ('running','queued')",
            (time.time(), "\nRestart servisa. Možete ponoviti posao."),
        )
        interrupted = [
            r[0]
            for r in conn.execute(
                "SELECT id FROM jobs WHERE status IN ('cancelled','error')"
            )
        ]
    for jid in interrupted:
        clean_job(jid)
    stop_event.clear()
    thread = threading.Thread(target=dispatch, daemon=True)
    thread.start()


def stop():
    stop_event.set()
    if thread:
        thread.join(15)


def list_jobs(pid, everything=False):
    """Jobs of one project, global jobs (pid None), or every job with its project name."""
    with db.tx() as conn:
        if everything:
            rows = conn.execute(
                "SELECT j.id,j.kind,j.status,j.started,j.ended,j.created,j.progress,j.log,p.name AS project_name "
                "FROM jobs j LEFT JOIN projects p ON p.id=j.project ORDER BY j.created DESC LIMIT 200"
            )
        else:
            rows = conn.execute(
                "SELECT id,kind,status,started,ended,created,progress,log FROM jobs WHERE project IS ? ORDER BY created DESC",
                (pid,),
            )
        return [dict(r) for r in rows]


@router.get("/api/jobs")
def jobs(pid: str | None = None, all: bool = False):
    return list_jobs(pid, all)


@router.get("/api/events")
async def events(request: Request, pid: str | None = None, all: bool = False):
    async def changes():
        last = None
        while not await request.is_disconnected():
            value = db.pack(await asyncio.to_thread(list_jobs, pid, all))
            if value != last:
                yield "data: " + value + "\n\n"
                last = value
            await asyncio.sleep(0.6)

    return StreamingResponse(
        changes(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"}
    )


@router.post("/api/jobs/{jid}/cancel")
def cancel(jid: str):
    with db.tx(True) as conn:
        if not conn.execute(
            "UPDATE jobs SET status='cancelled',ended=? WHERE id=? AND status IN ('queued','running')",
            (time.time(), jid),
        ).rowcount:
            raise ValueError("Posao više nije aktivan.")
    return {"id": jid}


@router.post("/api/jobs/{jid}/retry")
def retry(jid: str, consent: bool = False):
    with db.tx(True) as conn:
        row = conn.execute(
            "SELECT * FROM jobs WHERE id=? AND status IN ('error','cancelled')", (jid,)
        ).fetchone()
        if not row:
            raise ValueError("Posao nije dostupan za ponavljanje.")
        if row["kind"] in {"analysis", "review"} and not consent:
            raise ValueError("Za novo slanje potreban je pristanak.")
        return {
            "id": enqueue(conn, row["project"], row["kind"], json.loads(row["args"]))
        }
