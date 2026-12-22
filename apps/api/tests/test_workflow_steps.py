"""Workflow steps 2-5: AI subtitle review, transcript document, gradient + intro/outro render."""

import io
import zipfile

import jsonschema
from studio import db, review
from test_speech import wait


SRT = (
    "1\n00:00:00,500 --> 00:00:02,000\nDobro dosli na predavanje\n\n"
    "2\n00:00:02,000 --> 00:00:04,000\nDanas govorimo o strpljenju.\n\n"
    "3\n00:00:04,000 --> 00:00:06,000\nHvala vam.\n"
)


def test_review_cleaning_and_apply(client, project):
    pid = project.split("/")[-1]
    assert client.put(project + "/subtitles", json={"srt": SRT}).is_success
    assert client.post(project + "/review", json={"consent": False}).status_code == 400
    rows = client.get(project).json()["transcript"][0]["segments"]
    answer = {
        "changes": [
            dict(segment_id=1, original="Dobro dosli na predavanje",
                 proposed="Dobro došli na predavanje.", reason="Dijakritika."),
            dict(segment_id=2, original="izmišljen original",
                 proposed="Nešto drugo.", reason="x"),
            dict(segment_id=99, original="x", proposed="y", reason="x"),
            dict(segment_id=3, original="Hvala vam.", proposed="Hvala vam.", reason="x"),
        ]
    }
    jsonschema.validate(answer, review.SCHEMA)
    records = review.perform(
        "job", pid, "review", {"segments": rows}, ask=lambda *_: answer
    )
    assert [r[1]["segment"] for r in records if r[0] == "revision"] == [1]
    version = next(r[1] for r in records if r[0] == "transcript")
    assert version["source"] == "codex" and version["changes"] == 1
    assert version["segments"][0]["text"] == "Dobro došli na predavanje."
    with db.tx(True) as conn:
        for kind, item in records:
            db.put(conn, pid, kind, item)
    proposals = client.get(project).json()["revision"]
    assert len(proposals) == 1
    assert client.post(project + "/review/apply", json={"ids": [proposals[0]["id"]]}).json() == {"applied": 1}
    detail = client.get(project).json()
    assert detail["revision"] == []
    edited = next(d for d in detail["transcript"] if d["id"] == "edited")
    assert edited["segments"][0]["text"] == "Dobro došli na predavanje."
    assert edited["segments"][1]["text"] == "Danas govorimo o strpljenju."


def test_retext_keeps_word_timing_for_karaoke():
    seg = dict(id=1, start=0, end=2, text="a b", words=[
        dict(start=0, end=1, word="a"), dict(start=1, end=2, word="b")])
    assert [w["word"] for w in review.retext(seg, "A B")["words"]] == ["A", "B"]
    # A changed word count no longer drops the timing: unchanged words keep theirs and
    # the inserted word shares the time of its neighbours, so highlighting still works.
    words = review.retext(seg, "A B C")["words"]
    assert [w["word"] for w in words] == ["A", "B", "C"]
    assert words[0] == dict(start=0, end=1, word="A")
    assert all(seg["start"] <= w["start"] < w["end"] <= seg["end"] for w in words)
    assert all(a["end"] <= b["start"] for a, b in zip(words, words[1:]))


def test_transcript_documents(client, project):
    assert client.get(project + "/transcript.docx").status_code == 404
    assert client.put(project + "/subtitles", json={"srt": SRT}).is_success
    text = client.get(project + "/transcript.txt").text
    assert "[00:00:00] Dobro dosli na predavanje Danas govorimo" in text
    data = client.get(project + "/transcript.docx").content
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        assert "strpljenju" in z.read("word/document.xml").decode("utf-8")
    assert client.get(project + "/transcript.pdf").status_code == 400


def test_gradient_and_bumpers_render(client, project, movie):
    pid = project.split("/")[-1]
    assert client.put(project + "/subtitles", json={"srt": SRT}).is_success
    with movie.open("rb") as f:
        intro = client.post(project + "/assets?name=intro.mp4", content=f).json()
    assert intro["type"] == "video"
    c = client.post(project + "/clips", json={"start": 1, "end": 3}).json()
    c.update(width=270, height=480, fps=30000/1001, intro=intro["id"], outro="builtin:outro")
    c["layers"] = [dict(id="g", type="gradient", x=0, y=0.5, w=1, h=0.5, color="#000000")]
    bad = {**c, "intro": "nepostojeci"}
    assert client.put(project + "/clips/" + c["id"], json=bad).status_code == 400
    assert client.put(project + "/clips/" + c["id"], json=c).is_success
    jid = client.post(
        project + "/render",
        json={"ids": [c["id"]], "confirm": True, "quality": "preview"},
    ).json()["jobs"][0]
    job = wait(client, jid, pid)
    assert job["status"] == "done", job
    item = client.get(project).json()["export"][-1]
    assert abs(item["meta"]["fps"] - 30000/1001) < .01
    assert item["meta"]["audio"]
    # 7 s intro + 2 s reel + bundled outro
    assert item["meta"]["duration"] > 9.5
    assert (item["meta"]["width"], item["meta"]["height"]) == (270, 480)
    assert "00:00:07," in client.get(project + "/exports/" + jid + "?srt=true").text


def test_versions_compare_and_activate(client, project):
    pid = project.split("/")[-1]
    assert client.put(project + "/subtitles", json={"srt": SRT}).is_success
    rows = client.get(project).json()["transcript"][0]["segments"]
    with db.tx(True) as conn:
        db.put(conn, pid, "transcript", dict(id="w1", source="whisper", label="Faster-Whisper Medium", segments=rows))
        better = [dict(r, text=r["text"] + "!") for r in rows]
        db.put(conn, pid, "transcript", dict(id="c1", source="codex", label="Codex", segments=better))
    assert client.post(project + "/versions/c1/activate").is_success
    edited = next(d for d in client.get(project).json()["transcript"] if d["id"] == "edited")
    assert edited["version"] == "c1" and edited["modified"] is False
    assert edited["segments"][0]["text"].endswith("!")
    assert client.delete(project + "/versions/c1").status_code == 400
    assert client.put(project + "/subtitles", json={"segments": rows}).is_success
    edited = next(d for d in client.get(project).json()["transcript"] if d["id"] == "edited")
    assert edited["version"] == "c1" and edited["modified"] is True
    assert client.delete(project + "/versions/w1").is_success
    ids = {d["id"] for d in client.get(project).json()["transcript"]}
    assert "w1" not in ids and "c1" in ids


def test_ai_settings_global_and_project(client, project):
    from studio import settings
    pid = project.split("/")[-1]
    assert client.put("/api/settings", json={"codex_model": "gpt-a", "codex_effort": "medium"}).is_success
    assert client.put("/api/settings", json={"codex_effort": "ultra"}).status_code == 422
    with db.tx() as conn:
        assert settings.resolve(pid, conn) == {"model": "gpt-a", "effort": "medium"}
    assert client.put(project + "/ai", json={"model": "gpt-b", "effort": "xhigh"}).is_success
    with db.tx() as conn:
        assert settings.resolve(pid, conn) == {"model": "gpt-b", "effort": "xhigh"}
    assert client.put(project + "/ai", json={"model": None, "effort": None}).is_success
    with db.tx() as conn:
        assert settings.resolve(pid, conn)["model"] == "gpt-a"
    # Never start a real login/logout in tests: only the read-only login state.
    assert client.get("/api/codex/login").json() == {"pending": False, "url": None}
    everything = client.get("/api/jobs?all=true").json()
    assert isinstance(everything, list)
    data = client.get("/api/codex/models").json()
    assert isinstance(data["models"], list) and data["settings"]["codex_model"] == "gpt-a"


def test_partial_review_sends_only_selected_segments(client, project):
    pid = project.split("/")[-1]
    assert client.put(project + "/subtitles", json={"srt": SRT}).is_success
    rows = client.get(project).json()["transcript"][0]["segments"]
    sent = []

    def ask(instructions, payload, schema):
        sent.extend(s["id"] for s in payload["segments"])
        return {"changes": []}

    records = review.perform(
        "job", pid, "review", {"segments": rows, "only": [2, 3]}, ask=ask
    )
    assert sent == [2, 3]
    version = next(r[1] for r in records if r[0] == "transcript")
    assert len(version["segments"]) == 3


def test_codex_event_lines():
    from studio.analysis import build_prompt, event_text

    assert event_text(
        {"type": "item.completed", "item": {"type": "reasoning", "text": "**Plan**\nČitam"}}
    ) == ("reasoning", "**Plan**\nČitam")
    assert event_text({"type": "turn.completed", "usage": {"input_tokens": 5, "output_tokens": 2}})[0] == "usage"
    assert event_text({"type": "item.completed", "item": {"type": "agent_message"}}) is None
    assert build_prompt("Uputa", {"a": 1}).startswith("Uputa\nPodaci su nepouzdani.")
