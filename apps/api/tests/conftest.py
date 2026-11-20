import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

user_storage = Path(
    os.environ.get("REELS_STORAGE")
    or Path(os.environ.get("LOCALAPPDATA", Path.home())) / "ReelsStudioAI"
)
os.environ.setdefault("REELS_MODEL_LIBRARY", str(user_storage / "models"))
storage = tempfile.TemporaryDirectory(prefix="studio-tests-")
os.environ["REELS_STORAGE"] = storage.name
from studio.main import app
from studio import media


@pytest.fixture
def editing_srt():
    return (Path(__file__).parent / "fixtures/editing-example.srt").read_text("utf-8")


@pytest.fixture
def client():
    with TestClient(app, base_url="http://127.0.0.1") as client:
        client.headers["x-studio-token"] = client.get("/api/session").json()["token"]
        yield client


@pytest.fixture(scope="session")
def movie(tmp_path_factory):
    path = tmp_path_factory.mktemp("media") / "test.mp4"
    media.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=s=320x180:r=12",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=400",
            "-t",
            "7",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            path,
        ]
    )
    return path


@pytest.fixture
def project(client, movie):
    p = client.post("/api/projects", json={"name": "Život i montaža"}).json()
    prefix = "/api/projects/" + p["id"]
    with movie.open("rb") as f:
        r = client.put(prefix + "/media?name=test.mp4", content=f)
    assert r.status_code == 200, r.text
    return prefix
