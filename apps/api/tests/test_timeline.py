from io import BytesIO

from PIL import Image


def test_waveform_filmstrip_and_font(client, project):
    wave = client.get(project + "/waveform")
    assert wave.status_code == 200, wave.text
    peaks = wave.json()["peaks"]
    assert len(peaks) == 1200 and max(peaks) == 1 and min(peaks) >= 0
    assert client.get(project + "/waveform").json()["peaks"] == peaks  # cached

    strip = client.get(project + "/filmstrip")
    assert strip.status_code == 200
    with Image.open(BytesIO(strip.content)) as im:
        # 240 small frames so the timeline can tile them instead of stretching a few.
        assert im.height == 54 and im.width >= 240 * 40

    font = client.get("/api/fonts/blinker")
    assert font.status_code == 200 and len(font.content) > 10000


def test_studio_clip_with_word_karaoke_overlay(client, project):
    words = [
        {"start": 0.0, "end": 0.5, "word": " Dobro"},
        {"start": 0.5, "end": 1.0, "word": " došli"},
    ]
    assert client.put(
        project + "/subtitles",
        json={
            "segments": [
                {"id": 1, "start": 0, "end": 1, "text": "Dobro došli", "words": words}
            ]
        },
    ).is_success
    c = client.post(
        project + "/clips", json={"title": "Caption Studio", "end": 7}
    ).json()
    c.update(
        width=320,
        height=180,
        social={"studio": True},
        captions={
            **c["captions"],
            "font": "Blinker",
            "mode": "modern",
            "group": 3,
            "opacity": 0,
        },
    )
    assert client.put(project + "/clips/" + c["id"], json=c).is_success
    stored = next(v for v in client.get(project).json()["clip"] if v["id"] == c["id"])
    assert stored["social"] == {"studio": True}
    png = client.post(project + "/overlay", json={"clip": stored, "time": 0.7})
    with Image.open(BytesIO(png.content)) as im:
        assert im.getchannel("A").getbbox() is not None
