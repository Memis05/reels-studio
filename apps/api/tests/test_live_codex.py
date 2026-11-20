"""Opt in only for this fixed, non-private script. No user's project or media is sent."""

import os
import pytest
from studio import analysis
from test_speech import wait


def test_live_codex(client, project):
    if os.environ.get("REELS_TEST_CODEX_CONSENT") != "send-fixed-editing-example":
        pytest.skip("Slanje testnog teksta Codexu nije odobreno za ovaj test.")
    if not analysis.service.status()["logged_in"]:
        pytest.skip("Codex CLI nema ChatGPT prijavu.")
    script = (
        "1\n00:00:00,000 --> 00:00:02,000\nKako provjeriti montažu prije objave?\n\n"
        "2\n00:00:02,000 --> 00:00:04,000\nPrvo renderuj kratki pregled i poslušaj zvuk.\n\n"
        "3\n00:00:04,000 --> 00:00:07,000\nZatim provjeri čitljivost titlova i sačuvaj finalni video.\n"
    )
    assert client.put(project + "/subtitles", json={"srt": script}).is_success
    response = client.post(
        project + "/analysis", json={"consent": True, "minimum": 3, "maximum": 7}
    )
    assert response.is_success, response.text
    row = wait(client, response.json()["id"], project.split("/")[-1], timeout=1250)
    assert row["status"] == "done", row
    choices = client.get(project).json()["suggestion"]
    spoken = " ".join(s["text"] for s in analysis.subtitles.parse(script))
    assert choices and all(
        v["title"]
        and 0 <= v["start"] < v["end"] <= 7
        and v["quote"] in spoken
        and v["source_segment_ids"]
        for v in choices
    )
