import pytest
from studio import media


@pytest.mark.parametrize(
    "ext,codec",
    [
        ("mp3", "libmp3lame"),
        ("m4a", "aac"),
        ("wav", "pcm_s16le"),
        ("webm", "libopus"),
        ("mkv", "aac"),
        ("mov", "aac"),
        ("mp4", "aac"),
    ],
)
def test_supported_container(client, tmp_path, ext, codec):
    file = tmp_path / ("kratki." + ext)
    media.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440",
            "-t",
            "0.5",
            "-c:a",
            codec,
            file,
        ]
    )
    pid = client.post("/api/projects", json={"name": "Format " + ext}).json()["id"]
    with file.open("rb") as f:
        r = client.put("/api/projects/" + pid + "/media?name=" + file.name, content=f)
    assert r.is_success, r.text
    assert r.json()["audio"] and r.json()["duration"] > 0
