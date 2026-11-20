import time
from studio import db, jobs, speech, subtitles


def test_srt(client, project):
    srt = "1\r\n00:00:00,200 --> 00:00:03,980\r\nČuvaj č, ć, đ, š, ž.\r\n"
    r = client.put(project + "/subtitles", json={"srt": srt})
    assert r.is_success, r.text
    rows = r.json()["segments"]
    rows[0]["text"] = "Ispravljeni sadržaj."
    assert client.put(project + "/subtitles", json={"segments": rows}).is_success
    assert "Ispravljeni sadržaj." in client.get(project + "/subtitles/srt").text
    assert "00:00:00.200" in client.get(project + "/subtitles/vtt").text
    assert subtitles.relative(rows, 1, 4)[0]["end"] == 2.98
    assert subtitles.seconds(subtitles.stamp(3600.123)) == 3600.123
    assert (
        client.put(project + "/subtitles", json={"srt": "neispravno"}).status_code
        == 400
    )


def test_options(client, project):
    for key in speech.PROFILES:
        assert client.put(
            project + "/speech", json={"language": "bs", "profile": key}
        ).is_success
        opt = client.get(project).json()["preferences"][0]
        assert (opt["language"], opt["profile"]) == ("bs", key)
    assert speech.measure("dobar dan", "dobar san")["wer"] == 0.5
    assert speech.measure("", "bez reference") == {}


def wait(client, jid, pid, timeout=75):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        row = next(
            r
            for r in client.get("/api/jobs", params={"pid": pid}).json()
            if r["id"] == jid
        )
        if row["status"] not in ("queued", "running"):
            return row
        time.sleep(0.1)
    raise AssertionError("Posao nije završio")


def test_job_failure_cancel_retry(client, project):
    pid = project.split("/")[-1]
    with db.tx(True) as c:
        a = jobs.enqueue(c, pid, "unknown", {})
        b = jobs.enqueue(c, pid, "unknown", {})
    assert client.post("/api/jobs/" + b + "/cancel").is_success
    assert wait(client, b, pid)["status"] == "cancelled"
    assert wait(client, a, pid)["status"] == "error"
    retry = client.post("/api/jobs/" + b + "/retry").json()["id"]
    assert wait(client, retry, pid)["status"] == "error"


def test_real_installed_models(client, tmp_path):
    import subprocess
    from pathlib import Path
    import pytest

    available = [
        key for key in speech.PROFILES if speech.profile_info(key)["available"]
    ]
    if not available:
        pytest.skip("Nema profila sa instaliranim engineom i lokalnim težinama.")
    wav = tmp_path / "speech.wav"
    script = Path(__file__).resolve().parents[3] / "scripts/test-voice.ps1"
    subprocess.run(
        ["powershell.exe", "-NoProfile", "-File", str(script), "-Output", str(wav)],
        check=True,
        timeout=30,
    )
    p = client.post("/api/projects", json={"name": "Stvarni govor"}).json()["id"]
    project = "/api/projects/" + p
    with wav.open("rb") as f:
        assert client.put(project + "/media?name=speech.wav", content=f).is_success
    for operation in ["compare", "transcribe"]:
        r = client.post(
            project + "/speech/" + operation,
            json={
                "profile": available[0],
                "device": "cpu",
                "language": "en",
                "duration": 20,
            },
        )
        assert r.is_success, r.text
        row = wait(client, r.json()["id"], p, timeout=1200)
        assert row["status"] == "done", row
    result = client.get(project + "/subtitles/srt")
    assert result.is_success and "-->" in result.text
    assert any(
        word in result.text.lower()
        for word in ["video", "project", "subtitles", "sound"]
    )
    comparisons = client.get(project).json()["comparison"][-1]["results"]
    assert len(comparisons) == len(available) and all(
        r.get("segments") and r.get("device") for r in comparisons
    )
    for item in comparisons:
        print(
            f"ASR {item['profile']} · {item['device']} · {item['elapsed']:.1f} s · {item['peak_bytes'] / 2**20:.1f} MiB"
        )
    print(result.text.strip())
