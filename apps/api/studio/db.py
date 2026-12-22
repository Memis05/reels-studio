import json
import os
import secrets
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import create_engine, event
from sqlalchemy.engine import URL
from sqlalchemy.pool import NullPool

ROOT = Path(
    os.environ.get("REELS_STORAGE")
    or Path(os.environ.get("LOCALAPPDATA", Path.home())) / "ReelsStudioAI"
).resolve()
ROOT.mkdir(parents=True, exist_ok=True)
engine = create_engine(
    URL.create("sqlite", database=str(ROOT / "studio.sqlite3")), poolclass=NullPool
)
TOKEN = secrets.token_urlsafe(32)


@event.listens_for(engine, "connect")
def configure(conn, _):
    import sqlite3

    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA busy_timeout=15000")


@contextmanager
def tx(write=False):
    conn = engine.raw_connection()
    try:
        conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield conn
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()


def init():
    import sqlite3
    from alembic.config import Config
    from alembic import command
    from alembic.script import ScriptDirectory

    cfg = Config()
    cfg.set_main_option("script_location", str(Path(__file__).parent / "migrations"))
    with engine.connect() as conn:
        if conn.dialect.has_table(conn, "projects"):
            head = ScriptDirectory.from_config(cfg).get_current_head()
            current = conn.exec_driver_sql("SELECT version_num FROM alembic_version").scalar()
            if current != head:
                copy = ROOT / ("backup-" + uid() + ".sqlite3")
                backup = sqlite3.connect(copy)
                try:
                    conn.connection.driver_connection.backup(backup)
                finally:
                    backup.close()
            conn.commit()
        conn.exec_driver_sql("PRAGMA journal_mode=WAL")
        conn.commit()
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")


def uid():
    return str(uuid4())


def pack(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False)


def key(value):
    try:
        return str(UUID(value))
    except (TypeError, ValueError):
        raise ValueError("Neispravan identifikator.")


def folder(project):
    return ROOT / "projects" / key(project)


def project(pid, conn):
    row = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    if not row:
        raise LookupError("Projekat nije pronađen.")
    return {**dict(row), "media": json.loads(row["media"]) if row["media"] else None}


def entries(pid, kind, conn):
    return [
        json.loads(r[0])
        for r in conn.execute(
            "SELECT body FROM entries WHERE project=? AND kind=? ORDER BY created,id",
            (pid, kind),
        )
    ]


def put(conn, pid, kind, item):
    conn.execute(
        "INSERT INTO entries(project,kind,id,body,created) VALUES(?,?,?,?,?) ON CONFLICT(project,kind,id) DO UPDATE SET body=excluded.body",
        (pid, kind, item["id"], pack(item), time.time()),
    )
