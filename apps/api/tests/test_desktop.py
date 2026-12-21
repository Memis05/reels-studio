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
