"""Keep one scheduler per storage directory and bind worker lifetime to the API on Windows."""

import os
from contextlib import contextmanager
from . import db


@contextmanager
def storage_lock():
    with (db.ROOT / "studio.lock").open("a+b") as lock:
        if lock.tell() == 0:
            lock.write(b"0")
            lock.flush()
        lock.seek(0)
        try:
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise RuntimeError(
                "Drugi Reels Studio proces koristi ovaj storage."
            ) from exc
        yield


@contextmanager
def worker_group(proc):
    if os.name != "nt":
        yield
        return
    import win32api
    import win32con
    import win32job

    job = win32job.CreateJobObject(None, "ReelsStudio-" + db.uid())
    try:
        info = win32job.QueryInformationJobObject(
            job, win32job.JobObjectExtendedLimitInformation
        )
        info["BasicLimitInformation"]["LimitFlags"] |= (
            win32job.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        )
        win32job.SetInformationJobObject(
            job, win32job.JobObjectExtendedLimitInformation, info
        )
        import psutil

        def assign(pid):
            access = (
                win32con.PROCESS_SET_QUOTA
                | win32con.PROCESS_TERMINATE
                | win32con.PROCESS_QUERY_INFORMATION
            )
            handle = win32api.OpenProcess(access, False, pid)
            try:
                if not win32job.IsProcessInJob(handle, job):
                    try:
                        win32job.AssignProcessToJobObject(job, handle)
                    except win32api.error as exc:
                        # Some process supervisors forbid nested jobs. The worker
                        # also watches our pipe and dispatch kills its tree.
                        if exc.winerror != 5 or not win32job.IsProcessInJob(handle, None):
                            raise
            finally:
                handle.Close()

        assign(proc.pid)
        # The Windows venv launcher can start its real interpreter before assignment.
        for child in psutil.Process(proc.pid).children(recursive=True):
            assign(child.pid)
        yield
    finally:
        job.Close()
