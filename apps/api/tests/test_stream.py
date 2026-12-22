"""CPU preview stream: timing, seeking, bounded FFmpeg processes and cleanup."""

import json

import pytest

from studio import db, media, stream


@pytest.fixture(scope="module")
def hevc(tmp_path_factory):
    path = tmp_path_factory.mktemp("hevc") / "hevc.mp4"
    media.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30",
         "-f", "lavfi", "-i", "sine=frequency=400", "-t", "61",
         "-c:v", "libx265", "-preset", "ultrafast", "-x265-params", "log-level=0",
         "-tag:v", "hvc1", "-c:a", "aac", path]
    )
    return path


@pytest.fixture
def hevc_project(client, hevc):
    prefix = "/api/projects/" + client.post("/api/projects", json={"name": "HEVC"}).json()["id"]
    with hevc.open("rb") as f:
        response = client.put(prefix + "/media?name=hevc.mp4", content=f)
    assert response.is_success and response.json()["video"] == "hevc"
    return prefix


def test_segments_follow_source_time(client, hevc_project, tmp_path):
    playlist = client.get(hevc_project + "/playback/index.m3u8")
    assert playlist.headers["content-type"].startswith("application/vnd.apple.mpegurl")
    assert playlist.text.count("#EXTINF") == 16 and "#EXT-X-ENDLIST" in playlist.text
    offsets = []
    # 0 and 1 share one FFmpeg; 9 is a forward seek; 15 is the short last part.
    for n in (0, 1, 9, 15):
        response = client.get(f"{hevc_project}/playback/{n}.ts")
        assert response.is_success, response.text
        path = tmp_path / f"{n}.ts"
        path.write_bytes(response.content)
        info = json.loads(media.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=codec_name:packet=pts_time,flags", "-of", "json", path]))
        assert info["streams"][0]["codec_name"] == "h264"
        assert "K" in info["packets"][0]["flags"]
        offsets.append(float(info["packets"][0]["pts_time"]) - n * stream.SEGMENT)
    assert max(offsets) - min(offsets) < 0.002, offsets
    assert client.get(hevc_project + "/playback/16.ts").status_code == 404
    assert client.get(hevc_project + "/playback/frame?time=30").content.startswith(b"\x89PNG")


def test_processes_are_bounded_and_deleted_with_project(client, hevc_project):
    pid = hevc_project.split("/")[-1]
    for n in (0, 4, 8, 12, 14):
        assert client.get(f"{hevc_project}/playback/{n}.ts").is_success
    active = list(stream.sessions)
    assert 0 < len(active) <= stream.SESSIONS
    assert client.delete(hevc_project).is_success
    assert not stream.sessions and not db.folder(pid).exists()
    assert all(s.proc.poll() is not None and not s.folder.exists() for s in active)


def test_encoder_waits_for_the_viewer(client, hevc_project, monkeypatch):
    import time

    monkeypatch.setattr(stream, "AHEAD", 1)
    assert client.get(hevc_project + "/playback/0.ts").is_success
    session = stream.sessions[-1]
    time.sleep(2)
    before = session.head
    time.sleep(1)
    assert session.head == before < 15
    # A paused encoder continues as soon as the next part is requested.
    for n in range(1, before + 2):
        assert client.get(f"{hevc_project}/playback/{n}.ts").is_success
    assert stream.sessions[-1] is session


def test_seek_back_does_not_stall_a_waiting_request(client, hevc_project, monkeypatch):
    import time
    from concurrent.futures import ThreadPoolExecutor

    monkeypatch.setattr(stream, "AHEAD", 1)
    assert client.get(hevc_project + "/playback/0.ts").is_success
    time.sleep(1.5)  # The encoder is now paused.
    session = stream.sessions[-1]
    n = session.head + 2
    with ThreadPoolExecutor() as pool:
        start = time.monotonic()
        later = pool.submit(client.get, f"{hevc_project}/playback/{n}.ts")
        while not session.waiting and not later.done():
            time.sleep(0.005)
        assert client.get(hevc_project + "/playback/0.ts").is_success
        assert later.result(20).is_success
    assert time.monotonic() - start < 15
    assert not session.waiting


def test_audio_has_no_video_stream(client):
    prefix = "/api/projects/" + client.post("/api/projects", json={"name": "Prazan"}).json()["id"]
    assert client.get(prefix + "/playback/index.m3u8").status_code == 404
