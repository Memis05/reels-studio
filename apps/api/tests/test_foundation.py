import hashlib
from studio import media


def test_roundtrip(client, project, movie):
    detail = client.get(project).json()
    assert detail["media"]["width"] == 320 and detail["media"]["duration"] >= 7
    assert (
        hashlib.sha256(client.get(project + "/source").content).digest()
        == hashlib.sha256(movie.read_bytes()).digest()
    )
    assert (
        client.get(project + "/source", headers={"Range": "bytes=3-7"}).content
        == movie.read_bytes()[3:8]
    )
    assert (
        client.get(project + "/source?thumbnail=true").headers["content-type"]
        == "image/jpeg"
    )
    assert client.get("/api/projects").json()[0]["name"] == "Život i montaža"
    assert client.put(project + "/media?name=x.mp4", content=b"no").status_code == 409
    assert client.delete(project).is_success and client.get(project).status_code == 404


def test_hour_import(client, tmp_path):
    path = tmp_path / "sat.mp4"
    media.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=navy:s=160x90:r=1",
            "-t",
            "3600",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            path,
        ]
    )
    pid = client.post("/api/projects", json={"name": "Jednosatni test"}).json()["id"]
    with path.open("rb") as f:
        response = client.put(f"/api/projects/{pid}/media?name=sat.mp4", content=f)
    assert response.json()["duration"] == 3600


def test_access(client):
    assert (
        client.post(
            "/api/projects",
            json={"name": "x"},
            headers={"origin": "https://elsewhere.example"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/projects", json={"name": "x"}, headers={"x-studio-token": "invalid"}
        ).status_code
        == 403
    )
