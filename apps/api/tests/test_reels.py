"""Reels workflow: accumulated suggestions, shared library, caption patterns, longer clips."""

import io

from PIL import Image

from studio import db, graphics, subtitles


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
    assert {"builtin:outro", "builtin:logo", "builtin:gradient"} <= {i["id"] for i in items}
    assert abs(next(i for i in items if i["id"] == "builtin:outro")["duration"] - 4) < 0.05
    for name in ("logo", "gradient"):
        response = client.get("/api/catalog/builtin:" + name + "/thumbnail")
        assert response.status_code == 200
        with Image.open(io.BytesIO(response.content)) as image:
            image.load()
            assert image.mode == "RGBA" and image.size == (1080, 1920)
            assert image.getpixel((540, 0))[3] == 0
            if name == "gradient":
                assert image.getpixel((540, 1919))[3] > 200
            else:
                assert image.getpixel((152, 168))[3] == 255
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


def test_ai_edited_captions_keep_word_by_word_timing():
    words = [
        dict(start=0.0, end=0.5, word=" ovo"), dict(start=0.6, end=0.9, word=" je"),
        dict(start=1.2, end=1.8, word=" test"), dict(start=2.0, end=2.9, word=" riječi"),
    ]
    seg = dict(id=1, start=0, end=3, text="ovo je test riječi", words=words)
    out = subtitles.retime(seg, "Ovo je, zapravo, test riječi.")
    assert [w["word"] for w in out] == ["Ovo", "je,", "zapravo,", "test", "riječi."]
    # Words that were in the audio keep their exact timing.
    assert [(w["start"], w["end"]) for w in out if w["word"] != "zapravo,"] == [
        (0.0, 0.5), (0.6, 0.9), (1.2, 1.8), (2.0, 2.9)]
    assert 0.9 <= out[2]["start"] < out[2]["end"] <= 1.2
    # Captions without word timing (SRT, older AI edits) get estimated timing, so the
    # active word still moves with the audio in preview and render.
    plain = dict(id=2, start=10, end=12, text="jedan dva tri", words=[])
    style = dict(mode="modern", group=3)
    assert graphics.caption_at([plain], 10.1, style) == ("jedan dva tri", 0)
    assert graphics.caption_at([plain], 11.9, style) == ("jedan dva tri", 2)
    # A pause between words keeps the last spoken word highlighted instead of blanking.
    assert graphics.caption_at([seg], 1.0, style)[1] == 1


def test_layer_order_decides_what_is_in_front(client, project):
    """The stack in the Layeri panel is the render order: the last layer is drawn on top,
    and a gradient under a transparent logo stays visible."""
    clip = client.post(project + "/clips", json={"end": 2}).json()
    clip.update(width=200, height=200)
    clip["captions"]["visible"] = False
    full = dict(x=0, y=0, w=1, h=1, start=0, end=None, visible=True)
    red = dict(full, id="red", type="rect", color="#ff0000")
    grad = dict(full, id="grad", type="gradient", color="#0000ff")

    def pixel(layers, xy=(100, 190)):
        clip["layers"] = layers
        r = client.post(project + "/overlay", json={"clip": clip, "time": 0.5})
        assert r.is_success, r.text
        return Image.open(io.BytesIO(r.content)).convert("RGBA").getpixel(xy)

    # Gradient on top of the red rectangle: the bottom edge is blue.
    on_top = pixel([red, grad])
    assert on_top[2] > 200 and on_top[0] < 60
    # Moved behind: the opaque rectangle covers it.
    behind = pixel([grad, red])
    assert behind[0] > 200 and behind[2] < 60
    # Transparent top of the gradient lets the red rectangle through.
    assert pixel([red, grad], (100, 2))[0] > 200
    # A hidden layer is not rendered.
    assert pixel([red, dict(grad, visible=False)])[0] > 200


def test_legacy_builtin_copy_is_preserved(client, project):
    pid = project.split("/")[-1]
    url = project + "/catalog/builtin:logo"
    old = client.post(url).json()
    old.pop("catalogRevision")
    original = db.folder(pid) / old["file"]
    original.write_bytes(png("#00ff00"))
    before = original.read_bytes()
    with db.tx(True) as conn:
        db.put(conn, pid, "asset", old)
    current = client.post(url).json()
    assert current["id"] != old["id"]
    assert client.post(url).json()["id"] == current["id"]
    assert original.read_bytes() == before
    assert (db.folder(pid) / current["file"]).read_bytes() != before


def test_render_studio_library(client, project):
    from test_speech import wait
    from studio import media

    def attach(name):
        response = client.post(project + "/catalog/builtin:" + name)
        response.raise_for_status()
        return response.json()["id"]

    pid = project.split("/")[-1]
    text = "1\n00:00:00,000 --> 00:00:01,000\nŽuti čaj i šećer\n"
    client.put(project + "/subtitles", json={"srt": text}).raise_for_status()
    clip = client.post(project + "/clips", json={"end": 1}).json()
    clip.update(width=540, height=960, fps=30, outro=attach("outro"))
    clip["captions"].update(font="Blinker", size=42)
    clip["layers"] = [
        dict(id=name, type="image", asset=attach(name), x=0, y=0, w=1, h=1)
        for name in ("gradient", "logo")
    ]
    client.put(project + "/clips/" + clip["id"], json=clip).raise_for_status()
    batch = client.post(project + "/render", json={"ids": [clip["id"]], "confirm": True})
    job = wait(client, batch.json()["jobs"][0], pid)
    assert job["status"] == "done", job
    item = client.get(project).json()["export"][-1]
    assert abs(item["meta"]["duration"] - 5) < 0.1
    assert item["meta"]["audio"]
    media.run(["ffmpeg", "-v", "error", "-xerror", "-i", item["path"], "-f", "null", "-"])
