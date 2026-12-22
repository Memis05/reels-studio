import hashlib
import pytest
from studio import db, jobs, verified_model


def test_library_delete_while_decoding(client, movie, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from studio import catalog

    item = client.post("/api/catalog?name=intro.mp4&kind=intro", content=movie.read_bytes()).json()
    iid = item["id"]
    source = catalog.find(iid)[1]
    decoding, deleting = Event(), Event()
    run = catalog.media.run

    def decode(args):
        decoding.set()
        assert deleting.wait(5)
        return run(args)

    def delete():
        deleting.set()
        return catalog.remove(iid)

    monkeypatch.setattr(catalog.media, "run", decode)
    with ThreadPoolExecutor(2) as pool:
        frame = pool.submit(catalog.thumbnail, iid)
        assert decoding.wait(5)
        removed = pool.submit(delete)
        assert removed.result(timeout=20)["deleted"]
        assert frame.result().body.startswith(bytes.fromhex("ffd8"))
    assert not source.exists()
    assert not (catalog.folder() / (iid + ".jpg")).exists()


def test_cache_relink(client, project, movie):
    pid = project.split("/")[-1]
    meta = client.get(project).json()["media"]
    file = db.folder(pid) / meta["file"]
    client.get(project + "/waveform").raise_for_status()
    data = client.get("/api/cache").json()
    assert data["usage"]["audio"] > 0
    with db.tx(True) as conn:
        jid = jobs.enqueue(conn, pid, "transcribe", {})
        conn.execute("UPDATE jobs SET status='running' WHERE id=?", (jid,))
    assert client.get("/api/desktop/busy").json()["busy"]
    client.post("/api/cache/audio").raise_for_status()
    assert file.with_suffix(".peaks.json").exists()
    assert client.delete("/api/models/medium").status_code == 400
    client.post("/api/jobs/" + jid + "/cancel").raise_for_status()
    assert client.post("/api/cache/audio").json()["freed"] > 0
    assert client.post("/api/cache/limit?limit=0").status_code == 400
    assert client.post("/api/cache/limit?limit=10").json()["limit"] == 10
    assert file.read_bytes() == movie.read_bytes()
    assert client.put(project + "/relink", content=b"bad").status_code == 400
    file.unlink()
    assert client.get(project).json()["missing"]
    assert client.put(project + "/relink", content=b"bad").status_code == 400
    client.put(project + "/relink", content=movie.read_bytes()).raise_for_status()
    assert not client.get(project).json()["missing"]
    assert file.read_bytes() == movie.read_bytes()


def test_integrity(tmp_path):
    path = tmp_path / "model.bin"
    path.write_bytes(b"fixture")
    expected = hashlib.sha256(path.read_bytes()).hexdigest()
    verified_model.verify(path, expected)
    path.write_bytes(b"corrupt")
    with pytest.raises(ValueError, match="kontrolni"):
        verified_model.verify(path, expected)


@pytest.mark.parametrize("fault", ["missing_encoder", "denied", "disk_full"])
def test_export_failure_cleanup_and_retry(client, project, movie, monkeypatch, fault):
    """Inject faults only inside this test process. Retry through the real scheduler."""
    import errno
    import os
    import tempfile
    from pathlib import Path
    from studio import media, worker, workdir
    from test_speech import wait

    pid = project.split("/")[-1]
    base = db.folder(pid)
    original = base / client.get(project).json()["media"]["file"]
    clip = client.post(project + "/clips", json={"start": 0, "end": 2}).json()
    clip.update(width=270, height=480)
    args = {"clip": clip, "rows": [], "quality": "preview"}
    with db.tx(True) as conn:
        jid = jobs.enqueue(conn, pid, "render", args)
        conn.execute("UPDATE jobs SET status='running' WHERE id=?", (jid,))
    exports = base / "exports"
    replace = Path.replace
    with monkeypatch.context() as patch:
        # execute normally runs in its own process and changes its temp directory.
        patch.setattr(tempfile, "tempdir", tempfile.tempdir)
        for name in ("TEMP", "TMP", "TMPDIR"):
            patch.setenv(name, os.environ.get(name, ""))
        if fault == "missing_encoder":
            patch.setenv("PATH", str(workdir.path(jid)))
        else:
            def fail_publish(src, dst):
                if dst == exports / (jid + ".mp4"):
                    assert (exports / (jid + ".srt")).exists()
                    code = errno.ENOSPC if fault == "disk_full" else errno.EACCES
                    raise OSError(code, fault)
                return replace(src, dst)

            patch.setattr(Path, "replace", fail_publish)
        worker.execute(jid)
    row = jobs.list_jobs(pid)[0]
    assert row["id"] == jid and row["status"] == "error", row
    if fault == "missing_encoder":
        assert "WinError 2]" in row["log"] or "Errno 2]" in row["log"], row
    else:
        assert fault in row["log"], row
        assert (exports / (jid + ".srt")).exists()
    jobs.clean_job(jid)
    assert not workdir.path(jid).exists()
    assert not list(exports.iterdir())
    assert not client.get(project).json()["export"]
    retry = client.post("/api/jobs/" + jid + "/retry").json()["id"]
    assert wait(client, retry, pid)["status"] == "done"
    assert len(client.get(project).json()["export"]) == 1
    assert media.probe(exports / (retry + ".mp4"))["video"] == "h264"
    assert original.read_bytes() == movie.read_bytes()


def test_cleanup_retries_temporary_decoder_lock(client, monkeypatch):
    from studio import workdir
    jid = db.uid()
    folder = workdir.prepare(jid)
    (folder / "partial.mp4").write_bytes(b"partial")
    cleanup = workdir.cleanup
    calls = []
    def locked(key):
        calls.append(key)
        if len(calls) < 3:
            raise PermissionError("decoder still closing")
        cleanup(key)
    monkeypatch.setattr(workdir, "cleanup", locked)
    jobs.clean_job(jid)
    assert calls == [jid] * 3
    assert not folder.exists()
