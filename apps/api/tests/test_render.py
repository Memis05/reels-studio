import hashlib
import json
from io import BytesIO
from PIL import Image
from studio import db, media
from test_speech import wait


def test_batch_preview_final(client, project, movie):
    prefix = project
    pid = prefix.split("/")[-1]
    before = hashlib.sha256(movie.read_bytes()).digest()
    logo = Image.new("RGBA", (36, 36), (0, 240, 60, 255))
    png = BytesIO()
    logo.save(png, format="PNG")
    asset = client.post(prefix + "/assets?name=logo.png", content=png.getvalue()).json()
    assert asset["type"] == "image"
    assert client.put(
        prefix + "/subtitles",
        json={"srt": "1\n00:00:01,000 --> 00:00:03,000\nŽuti titl\n"},
    ).is_success
    c = client.post(prefix + "/clips", json={"start": 0.5, "end": 6.5}).json()
    c.update(width=270, height=480, x=0.93, zoom=1.2)
    c["captions"].update(color="#ffff00", size=30)
    c["layers"] = [
        dict(
            id="logo", type="image", asset=asset["id"], x=0.05, y=0.04, w=0.18, h=0.10
        ),
        dict(
            id="txt",
            type="text",
            text="Montaža",
            x=0.1,
            y=0.2,
            w=0.8,
            h=0.14,
            size=28,
            color="#00ffff",
        ),
        dict(id="r", type="rect", x=0.1, y=0.5, w=0.1, h=0.1, color="#ff0055"),
    ]
    assert client.put(prefix + "/clips/" + c["id"], json=c).is_success
    assert client.post(prefix + "/render", json={"ids": [c["id"]]}).status_code == 400
    for preview in [True, False]:
        response = client.post(
            prefix + "/render",
            json={
                "ids": [c["id"]],
                "preview": preview,
                "confirm": True,
                "quality": "preview",
            },
        )
        assert response.is_success, response.text
        jid = response.json()["jobs"][0]
        job = wait(client, jid, pid)
        assert job["status"] == "done", job
        item = client.get(prefix).json()["export"][-1]
        path = db.folder(pid) / "exports" / item["file"]
        streams = json.loads(
            media.run(["ffprobe", "-v", "error", "-show_streams", "-of", "json", path])
        )["streams"]
        assert streams[0]["codec_name"] == "h264" and streams[0]["pix_fmt"] == "yuv420p"
        assert streams[1]["codec_name"] == "aac" and (
            streams[0]["width"],
            streams[0]["height"],
        ) == (270, 480)
        assert abs(item["meta"]["duration"] - (5 if preview else 6)) < 0.1
        assert (
            "00:00:00,500 --> 00:00:02,500"
            in client.get(prefix + "/exports/" + jid + "?srt=true").text
        )
        frame = Image.open(
            BytesIO(
                media.run(
                    [
                        "ffmpeg",
                        "-v",
                        "error",
                        "-ss",
                        "1",
                        "-i",
                        path,
                        "-frames:v",
                        "1",
                        "-f",
                        "image2pipe",
                        "-c:v",
                        "png",
                        "-",
                    ]
                )
            )
        ).convert("RGB")
        r, g, b = frame.getpixel((36, 45))
        assert g > 180 and r < 70 and b < 110
        assert (
            sum(
                1
                for r, g, b in (
                    frame.getpixel((x, y)) for y in range(350, 465) for x in range(270)
                )
                if r > 205 and g > 205 and b < 70
            )
            > 25
        )
        assert (
            sum(
                1
                for r, g, b in (
                    frame.getpixel((x, y))
                    for y in range(95, 148)
                    for x in range(25, 250)
                )
                if r < 70 and g > 200 and b > 200
            )
            > 20
        )
    assert before == hashlib.sha256(client.get(prefix + "/source").content).digest()


def test_fit_modes_and_presets(client, project):
    pid = project.split("/")[-1]
    a, b = [client.post(project + "/clips", json={"end": 1.3}).json() for _ in range(2)]
    a.update(width=180, height=320, background="#aa1155", mode="color")
    preset = client.post(
        project + "/presets", json={"name": "Studio", "clip": a}
    ).json()
    assert client.post(
        project + "/presets/" + preset["id"] + "/apply",
        json={"ids": [a["id"], b["id"]]},
    ).is_success
    b.update(width=180, height=320, mode="blur")
    assert client.put(project + "/clips/" + b["id"], json=b).is_success
    ids = client.post(
        project + "/render",
        json={"ids": [a["id"], b["id"]], "quality": "preview", "confirm": True},
    ).json()["jobs"]
    assert len(ids) == 2
    for jid in ids:
        assert wait(client, jid, pid)["status"] == "done"
    assert len(client.get(project).json()["export"]) == 2


def test_layer_cache_preserves_caption_gaps_and_timed_end(tmp_path, client, project, monkeypatch):
    from studio import graphics, render
    clip = client.post(project + "/clips", json={"start": 0, "end": 3}).json()
    clip.update(width=270, height=480)
    clip["layers"] = [dict(id="box", type="rect", x=0, y=0, w=1, h=.2,
                           color="#00ff00", start=0, end=2)]
    client.put(project + "/clips/" + clip["id"], json=clip).raise_for_status()
    clip = client.get(project).json()["clip"][0]
    clip["captions"].update(visible=True, mode="classic")
    rows = [dict(start=.4, end=.8, text="TEST"), dict(start=1.3, end=1.7, text="ABC")]
    original = graphics.layers_image
    calls = []
    def capture(*args):
        calls.append(args[-1])
        return original(*args)
    monkeypatch.setattr(graphics, "layers_image", capture)
    track = render.make_track(tmp_path, project.split("/")[-1], clip, rows, {}, 3, lambda *_: None)
    assert len(calls) == 1
    files = [line.split("'")[1] for line in track.read_text().splitlines() if line.startswith("file ")]
    assert files[0] == files[2] == files[4] != files[5]
    with Image.open(tmp_path / files[0]) as base, Image.open(tmp_path / files[1]) as text:
        assert base.getpixel((20,20))[1] > 220
        assert base.getbbox()[3] <= 96 < text.getbbox()[3]
    with Image.open(tmp_path / files[5]) as empty:
        assert empty.getbbox() is None


def test_encoder_preference_and_batch_snapshot(client, project, monkeypatch, tmp_path):
    from studio import render, settings, speech
    monkeypatch.setattr(settings, "FILE", tmp_path / "settings.json")
    monkeypatch.setattr(speech, "amf_available", lambda: False)
    url = "/api/settings/encoder"
    assert client.get("/api/settings").json()["encoder"] == "cpu"
    assert client.put(url, json={"encoder": "custom"}).status_code == 422
    assert client.put(url, json={"encoder": "amf"}).status_code == 400
    assert settings.load()["encoder"] == "auto"
    monkeypatch.setattr(speech, "amf_available", lambda: True)
    assert settings.get_settings()["encoder"] == "amf"
    assert settings.get_settings()["encoder_mode"] == "auto"
    assert client.put(url, json={"encoder": "amf"}).is_success
    client.put("/api/settings", json={"codex_effort": "medium"}).raise_for_status()
    assert settings.load()["encoder"] == "amf"
    captured = []
    def capture(conn, pid, kind, args):
        captured.append(args)
        return db.uid()
    monkeypatch.setattr(render, "enqueue", capture)
    ids = [client.post(project + "/clips", json={"end": 1}).json()["id"] for _ in range(2)]
    default = {"ids": ids, "confirm": True}
    client.post(project + "/render", json=default).raise_for_status()
    assert [job["quality"] for job in captured] == ["optimized"] * 2
    captured.clear()
    body = {**default, "quality": "high"}
    client.post(project + "/render", json=body).raise_for_status()
    monkeypatch.setattr(speech, "amf_available", lambda: False)
    assert settings.get_settings()["encoder"] == "cpu"
    assert settings.get_settings()["encoder_mode"] == "amf"
    assert client.put(url, json={"encoder": "cpu"}).is_success
    monkeypatch.setattr(speech, "amf_available", lambda: True)
    assert settings.get_settings()["encoder"] == "cpu"
    assert settings.load()["codex_effort"] == "medium"
    client.post(project + "/render", json=body).raise_for_status()
    assert [job["quality"] for job in captured] == ["high"] * 4
    assert client.post(project + "/render", json={**default, "quality": "optimized"}).status_code == 400
    assert [job["encoder"] for job in captured] == ["amf", "amf", "cpu", "cpu"]


def test_amf_encoder_profiles():
    from studio.render import video_options
    assert video_options("amf", "optimized") == [
        "-c:v", "h264_amf", "-quality", "quality", "-pix_fmt", "nv12",
        "-rc", "vbr_peak", "-b:v", "5586k", "-maxrate", "12500k",
        "-bufsize", "10000k", "-vbaq", "0", "-g", "250",
    ]
    for profile, qp in (("high", 12), ("standard", 16), ("preview", 22)):
        opts = video_options("amf", profile)
        assert "h264_amf" in opts and "-crf" not in opts and "libx264" not in opts
        assert opts[opts.index("-pix_fmt")+1] == "nv12"
        assert int(opts[opts.index("-qp_p")+1]) == qp
        assert int(opts[opts.index("-qp_i")+1]) == qp-2


def test_automatic_probe_and_cpu_batch(client, project, monkeypatch, tmp_path):
    from studio import render, settings, speech
    monkeypatch.setattr(settings, "FILE", tmp_path / "settings.json")
    probes = []
    def unavailable(options):
        probes.append(options)
        raise ValueError("driver rejected AMF")
    monkeypatch.setattr(speech, "probe_encoder", unavailable)
    monkeypatch.setattr(speech, "windows_adapters", lambda: ["Intel Graphics"])
    speech._probe_amf.cache_clear()
    try:
        assert settings.get_settings()["encoder"] == "cpu"
        assert not probes
        speech._probe_amf.cache_clear()
        monkeypatch.setattr(speech, "windows_adapters", lambda: ["AMD Radeon"])
        assert settings.get_settings()["encoder"] == "cpu"
        captured = []
        def capture(conn, pid, kind, args):
            captured.append(args)
            return db.uid()
        monkeypatch.setattr(render, "enqueue", capture)
        ids = [client.post(project + "/clips", json={"end": 1}).json()["id"]]
        client.post(project + "/render", json={"ids": ids, "confirm": True}).raise_for_status()
        assert captured[0]["encoder"] == "cpu" and captured[0]["quality"] == "standard"
        assert probes == [render.video_options("amf", "optimized")]
        speech._probe_amf.cache_clear()
        monkeypatch.setattr(speech, "probe_encoder", lambda options: None)
        client.post(project + "/render", json={"ids": ids, "confirm": True}).raise_for_status()
        assert captured[1]["encoder"] == "amf" and captured[1]["quality"] == "optimized"
        assert captured[1]["automatic"]
    finally:
        speech._probe_amf.cache_clear()


def test_automatic_runtime_fallback(client, project, monkeypatch):
    from studio import render
    clip = client.post(project + "/clips", json={"end": 1}).json()
    clip.update(width=270, height=480)
    args = dict(clip=clip, rows=[], encoder="amf", automatic=True, quality="optimized")
    popen = render.subprocess.Popen
    attempted = []
    def fail_amf(command, *a, **kw):
        if "h264_amf" in command:
            attempted.append("amf")
            command = ["missing_amf" if x == "h264_amf" else x for x in command]
        elif "libx264" in command:
            attempted.append("cpu")
        return popen(command, *a, **kw)
    monkeypatch.setattr(render.subprocess, "Popen", fail_amf)
    monkeypatch.setattr(render, "log", lambda *args: None)
    item = render.perform(db.uid(), project.split("/")[-1], "render", args)[0][1]
    assert attempted == ["amf", "cpu"]
    assert item["encoder"] == "cpu" and item["quality"] == "high"
    assert item["meta"]["audio"]
