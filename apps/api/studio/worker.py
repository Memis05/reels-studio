import json
import os
import tempfile
import sys
import time

from . import db, workdir


def execute(jid):
    with db.tx() as conn:
        row = conn.execute(
            "SELECT * FROM jobs WHERE id=? AND status='running'", (jid,)
        ).fetchone()
        if not row:
            return
        pid, kind, args = row["project"], row["kind"], json.loads(row["args"])
    try:
        workspace = workdir.prepare(jid)
        tempfile.tempdir = str(workspace)
        for name in ("TEMP", "TMP", "TMPDIR"):
            os.environ[name] = str(workspace)
        if kind in {"transcribe", "compare", "download"}:
            from .speech import perform
        elif kind == "proxy":
            from .playback import perform
        elif kind == "analysis":
            from .analysis import perform
        elif kind == "review":
            from .review import perform
        elif kind in {"preview", "render"}:
            from .render import perform
        else:
            raise ValueError("Nepoznat tip posla.")
        records = perform(jid, pid, kind, args)
        with db.tx(True) as conn:
            if not conn.execute(
                "UPDATE jobs SET status='done',progress=1,ended=? WHERE id=? AND status='running'",
                (time.time(), jid),
            ).rowcount:
                return
            from . import subtitles

            if kind == "analysis":
                if subtitles.active(pid, conn).get("revision") != args.get("revision"):
                    raise ValueError(
                        "Titlovi su promijenjeni tokom analize. Pokrenite novu analizu."
                    )
                # New suggestions are added to the existing list (same range = same id).
            if kind == "review":
                # The improved version is always kept; proposals only make sense
                # against the exact text they were computed from.
                if subtitles.active(pid, conn).get("revision") != args.get("revision"):
                    records = [r for r in records if r[0] != "revision"]
                conn.execute(
                    "DELETE FROM entries WHERE project=? AND kind='revision'", (pid,)
                )
            if kind == "transcribe":
                if subtitles.active(pid, conn).get("revision") != args.get(
                    "base_revision"
                ):
                    records = [r for r in records if r[1]["id"] != "edited"]
                    conn.execute(
                        "UPDATE jobs SET log=log || ? WHERE id=?",
                        (
                            "\nUređeni titlovi su promijenjeni tokom rada. Novi AI rezultat sačuvan je zasebno.",
                            jid,
                        ),
                    )
            for category, item in records:
                db.put(conn, pid, category, item)
    except Exception as exc:
        with db.tx(True) as conn:
            conn.execute(
                "UPDATE jobs SET status='error',ended=?,log=log || ? WHERE id=? AND status='running'",
                (time.time(), "\n" + str(exc)[:1800], jid),
            )


def supervise(pipe):
    import psutil

    # A raw pipe avoids a buffered reader lock at interpreter shutdown.
    if not os.read(pipe, 1):
        for child in reversed(psutil.Process().children(recursive=True)):
            try:
                child.kill()
            except psutil.NoSuchProcess:
                pass
        os._exit(1)


if __name__ == "__main__":
    import threading

    if sys.stdin.buffer.readline() == b"go\n":
        pipe = os.dup(0)
        with open(os.devnull, "rb") as null:
            os.dup2(null.fileno(), 0)
        threading.Thread(target=supervise, args=(pipe,), daemon=True).start()
        execute(sys.argv[1])
