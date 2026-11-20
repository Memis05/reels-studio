import shutil
from . import db


def path(jid):
    return db.ROOT / ".work" / db.key(jid)


def prepare(jid):
    folder = path(jid)
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def cleanup(jid):
    folder = path(jid)
    if folder.exists():
        if folder.resolve().parent != (db.ROOT / ".work").resolve():
            raise ValueError("Neispravan radni direktorij.")
        shutil.rmtree(folder)
