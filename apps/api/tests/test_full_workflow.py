"""Real voice -> ASR -> edited SRT -> consented Codex -> selected clip -> finished MP4."""

import os
import subprocess
from io import BytesIO
from pathlib import Path
import pytest
from PIL import Image
from studio import analysis, media, speech
from test_speech import wait


def make_voice(tmp_path, fixed_edit):
    script = Path(__file__).resolve().parents[3] / "scripts/test-voice.ps1"
    synth = ["powershell.exe", "-NoProfile", "-File", str(script)]
    wav = tmp_path / "voice.wav"
    if not fixed_edit:
        subprocess.run([*synth, "-Output", str(wav)], check=True, timeout=30)
        return wav

    # Match each spoken English sentence to its reviewed Bosnian subtitle interval.
    inputs, filters = [], []
    for i, (line, length) in enumerate(
        [("review", 2), ("preview", 2), ("captions", 3)]
    ):
        part = tmp_path / f"{line}.wav"
        subprocess.run(
            [*synth, "-Line", line, "-Output", str(part)], check=True, timeout=30
        )
        inputs.extend(["-i", part])
        ratio = media.probe(part)["duration"] / (length - 0.1)
        filters.append(
            f"[{i}:a]atempo={ratio},apad,atrim=duration={length},asetpts=PTS-STARTPTS[a{i}]"
        )
    filters.append("[a0][a1][a2]concat=n=3:v=0:a=1[out]")
    media.run(
        [
            "ffmpeg",
            "-v",
            "error",
            *inputs,
            "-filter_complex",
            ";".join(filters),
            "-map",
            "[out]",
            wav,
        ]
    )
    return wav


def test_full_workflow(client, tmp_path, editing_srt):
    fixed_edit = (
        os.environ.get("REELS_TEST_CODEX_CONSENT") == "send-fixed-editing-example"
    )
    if (
        not fixed_edit
        and os.environ.get("REELS_TEST_FULL_CONSENT") != "send-transcribed-test-voice"
    ):
        pytest.skip(
            "Puni test zahtijeva odobrenje slanja transkripta fiksnog Windows testnog glasa."
        )
    profiles = [key for key in speech.PROFILES if speech.profile_info(key)["available"]]
    if not profiles:
        pytest.skip("Za puni test potreban je lokalni Whisper model.")
    if not analysis.service.status()["logged_in"]:
        pytest.skip("Potrebna je ChatGPT prijava.")
    wav = make_voice(tmp_path, fixed_edit)
    movie = tmp_path / "voice.mp4"
    media.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=s=320x180:r=12",
            "-i",
            wav,
            "-shortest",
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            movie,
        ]
    )
    pid = client.post("/api/projects", json={"name": "Puni lokalni workflow"}).json()[
        "id"
    ]
    base = "/api/projects/" + pid
    with movie.open("rb") as f:
        client.put(base + "/media?name=voice.mp4", content=f).raise_for_status()

    def finish(jid):
        job = wait(client, jid, pid, timeout=1500)
        assert job["status"] == "done", job["log"]

    result = client.post(
        base + "/speech/transcribe",
        json={"profile": profiles[0], "language": "en", "device": "cpu"},
    )
    result.raise_for_status()
    finish(result.json()["id"])
    parsed = analysis.subtitles.parse(
        client.get(base + "/subtitles/srt").raise_for_status().text
    )
    assert parsed and any(
        w in " ".join(s["text"] for s in parsed).lower()
        for w in ["project", "video", "sound"]
    )
    if fixed_edit:
        client.put(base + "/subtitles", json={"srt": editing_srt}).raise_for_status()
        outgoing = client.get(base + "/subtitles/srt").raise_for_status().text
        assert outgoing.strip() == editing_srt.strip()
    else:
        parsed[0]["text"] = parsed[0]["text"].strip().rstrip(".") + "."
        client.put(base + "/subtitles", json={"segments": parsed}).raise_for_status()
    outcome = client.post(
        base + "/analysis", json={"minimum": 1, "maximum": 60, "consent": True}
    )
    outcome.raise_for_status()
    finish(outcome.json()["id"])
    choices = client.get(base).json()["suggestion"]
    assert choices and all(s["title"] and s["start"] < s["end"] for s in choices)
    clip = (
        client.post(base + "/clips/select", json={"ids": [choices[0]["id"]]})
        .raise_for_status()
        .json()[0]
    )
    logo = BytesIO()
    Image.new("RGBA", (30, 30), (25, 150, 25, 200)).save(logo, format="PNG")
    asset = (
        client.post(base + "/assets?name=test.png", content=logo.getvalue())
        .raise_for_status()
        .json()
    )
    clip.update(
        width=1080,
        height=1920,
        x=0.8,
        layers=[
            dict(id="logo", type="image", asset=asset["id"], w=0.15, h=0.15),
            dict(id="title", type="text", text=clip["title"], y=0.28),
        ],
    )
    clip["captions"]["visible"] = True
    client.put(base + "/clips/" + clip["id"], json=clip).raise_for_status()
    for preview in (True, False):
        job = (
            client.post(
                base + "/render",
                json={"ids": [clip["id"]], "preview": preview, "confirm": True},
            )
            .raise_for_status()
            .json()["jobs"][0]
        )
        finish(job)
        output = next(s for s in client.get(base).json()["export"] if s["id"] == job)
        m = output["meta"]
        assert (m["width"], m["height"], m["video"], m["audio"]) == (
            1080,
            1920,
            "h264",
            "aac",
        )
        expected = clip["end"] - clip["start"]
        assert abs(m["duration"] - (min(5, expected) if preview else expected)) < 0.2
        print(
            f"{output['kind']} · {m['width']}×{m['height']} · {m['duration']:.3f} s · {clip['title']}"
        )
