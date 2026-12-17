"""Reels workflow: accumulated suggestions, shared library, caption patterns, longer clips."""

import io

from PIL import Image

from studio import db


def png(color, size=(40, 20)):
    data = io.BytesIO()
    Image.new("RGBA", size, color).save(data, format="PNG")
    return data.getvalue()


def test_suggestions_are_kept_and_curated(client, project):
    pid = project.split("/")[-1]
    with db.tx(True) as conn:
        for i in range(3):
            db.put(conn, pid, "suggestion", dict(id=f"s{i}", title="T", start=i, end=i + 2))
    rows = [dict(id=1, start=0, end=2, text="Prvi titl.", words=[])]
    client.put(project + "/subtitles", json={"segments": rows}).raise_for_status()
    rows[0]["text"] = "Izmijenjen titl."
    client.put(project + "/subtitles", json={"segments": rows}).raise_for_status()
    assert [s["id"] for s in client.get(project).json()["suggestion"]] == ["s0", "s1", "s2"]
    assert client.delete(project + "/suggestions/s1").is_success
    assert [s["id"] for s in client.get(project).json()["suggestion"]] == ["s0", "s2"]
    # A reel can later be extended beyond the suggested range, but not past the media.
    clip = client.post(project + "/clips/select", json={"ids": ["s0"]}).json()[0]
    assert (clip["start"], clip["end"]) == (0, 2)
    clip["end"] = 6.5
    assert client.put(project + "/clips/" + clip["id"], json=clip).json()["end"] == 6.5
    clip["end"] = 60
    assert client.put(project + "/clips/" + clip["id"], json=clip).status_code == 400


def test_shared_library(client, project, movie):
    items = client.get("/api/catalog").json()
    assert {"builtin:outro", "builtin:logo"} <= {i["id"] for i in items}
    assert next(i for i in items if i["id"] == "builtin:outro")["duration"] > 0
    bad = client.post("/api/catalog?name=a.png&kind=intro", content=png("#ff0000"))
    assert bad.status_code == 400
    overlay = client.post("/api/catalog?name=znak.png&kind=overlay", content=png("#00ff00"))
    assert overlay.status_code == 201, overlay.text
    with movie.open("rb") as f:
        intro = client.post("/api/catalog?name=intro.mp4&kind=intro", content=f.read()).json()
    assert intro["kind"] == "intro" and intro["duration"] > 6
    assert client.get(f"/api/catalog/{intro['id']}/thumbnail").content[:2] == b"\xff\xd8"
    # Using an item copies it into the project once.
    a = client.post(project + "/catalog/" + intro["id"]).json()
    assert client.post(project + "/catalog/" + intro["id"]).json()["id"] == a["id"]
    image = client.post(project + "/catalog/" + overlay.json()["id"]).json()
    logo = client.post(project + "/catalog/builtin:logo").json()
    assert image["type"] == logo["type"] == "image"
    clip = client.post(project + "/clips", json={"end": 3}).json()
    clip.update(intro=a["id"], outro="builtin:outro")
    clip["layers"] = [
        dict(id="o", type="image", asset=image["id"], x=0, y=0, w=0.5, h=0.2)
    ]
    assert client.put(project + "/clips/" + clip["id"], json=clip).is_success
    assert client.delete("/api/catalog/builtin:logo").status_code == 400
    assert client.delete("/api/catalog/" + intro["id"]).is_success
    assert intro["id"] not in {i["id"] for i in client.get("/api/catalog").json()}
    # The project keeps its own copy after the library item is gone.
    assert client.get(project + "/assets/" + a["id"]).is_success


def test_caption_patterns(client, project):
    rows = [
        dict(
            id=1, start=0, end=2, text="jedan dva",
            words=[dict(start=0, end=1, word="jedan"), dict(start=1, end=2, word="dva")],
        )
    ]
    client.put(project + "/subtitles", json={"segments": rows}).raise_for_status()
    clip = client.post(project + "/clips", json={"end": 2}).json()
    clip.update(width=320, height=320)
    base = dict(mode="modern", group=2, size=40, opacity=0, outline=0, shadow=0,
                y=0.3, x=0.05, w=0.9, highlight="#00ff00", color="#ffffff")

    def frame(**style):
        clip["captions"].update(base, **style)
        r = client.post(project + "/overlay", json={"clip": clip, "time": 0.5})
        assert r.is_success, r.text
        return Image.open(io.BytesIO(r.content)).convert("RGBA")

    def greens(im):
        return sum(1 for p in im.get_flattened_data() if p[1] > 200 and p[0] < 60 and p[3] > 200)

    color, box, line = frame(effect="color"), frame(effect="box"), frame(effect="underline")
    # The box pattern fills a pill behind the word, much more than coloured glyphs alone.
    assert greens(box) > greens(color) * 2 > 0
    assert greens(line) > 0
    upper = frame(effect="color", uppercase=True)
    assert upper.tobytes() != color.tobytes()
    scaled = frame(effect="scale")
    assert greens(scaled) > greens(color)
