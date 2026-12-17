from studio import db, media
from test_speech import wait


def test_audio_and_browser_copy(client, tmp_path):
    wav = tmp_path / "audio.wav"
    media.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=480",
            "-t",
            "2",
            wav,
        ]
    )
    pid = client.post("/api/projects", json={"name": "Audio"}).json()["id"]
    url = "/api/projects/" + pid
    with wav.open("rb") as f:
        response = client.put(url + "/media?name=audio.wav", content=f)
    assert response.is_success, response.text
    assert response.json()["video"] is None
    assert client.get(url + "/source?thumbnail=true").content
    jid = client.post(url + "/playback").json()["id"]
    row = wait(client, jid, pid)
    assert row["status"] == "done", row
    assert (
        client.get(url + "/playback", headers={"Range": "bytes=0-100"}).status_code
        == 206
    )
    clip = client.post(url + "/clips", json={"end": 1.5}).json()
    clip.update(width=180, height=320)
    assert client.put(url + "/clips/" + clip["id"], json=clip).is_success
    jid = client.post(
        url + "/render", json={"ids": [clip["id"]], "confirm": True}
    ).json()["jobs"][0]
    row = wait(client, jid, pid)
    assert row["status"] == "done", row


def test_word_assets_and_invalidations(client, project):
    pid = project.split("/")[-1]
    segments = [
        dict(
            id=1,
            start=1,
            end=3,
            text="Čuvaj govor.",
            words=[
                dict(start=1, end=2, word="Čuvaj"),
                dict(start=2, end=3, word="govor."),
            ],
        )
    ]
    result = client.put(project + "/subtitles", json={"segments": segments})
    assert result.is_success, result.text
    files = db.folder(pid) / "subtitles" / result.json()["revision"]
    assert all(
        (files / name).is_file()
        for name in ["captions.srt", "captions.vtt", "segments.json", "words.json"]
    )
    c = client.post(project + "/clips", json={"end": 4}).json()
    c.update(width=270, height=480)
    c["captions"].update(mode="modern", size=32, opacity=1)
    one = client.post(project + "/overlay", json={"clip": c, "time": 1.4})
    two = client.post(project + "/overlay", json={"clip": c, "time": 2.4})
    assert one.is_success and two.is_success and one.content != two.content
    with db.tx(True) as conn:
        db.put(conn, pid, "suggestion", {"id": "test"})
    segments[0]["text"] = "Izmjena."
    segments[0]["words"] = []
    client.put(project + "/subtitles", json={"segments": segments}).raise_for_status()
    # Suggestions are time ranges and survive caption edits (the list only grows or is curated).
    assert client.get(project).json()["suggestion"] == [{"id": "test"}]
