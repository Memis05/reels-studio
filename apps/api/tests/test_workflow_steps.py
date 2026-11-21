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
    assert [r[1]["segment"] for r in records] == [1]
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


def test_retext_keeps_word_timing_when_count_matches():
    seg = dict(id=1, start=0, end=2, text="a b", words=[
        dict(start=0, end=1, word="a"), dict(start=1, end=2, word="b")])
    assert [w["word"] for w in review.retext(seg, "A B")["words"]] == ["A", "B"]
    assert review.retext(seg, "A B C")["words"] == []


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
    c.update(width=270, height=480, intro=intro["id"], outro="builtin:outro")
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
    # 7 s intro + 2 s reel + bundled outro
    assert item["meta"]["duration"] > 9.5
    assert (item["meta"]["width"], item["meta"]["height"]) == (270, 480)
    assert "00:00:07," in client.get(project + "/exports/" + jid + "?srt=true").text
