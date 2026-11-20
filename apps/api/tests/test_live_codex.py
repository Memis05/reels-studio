"""Opt in only for this fixed, non-private script. No user's project or media is sent."""

import os
import pytest
from studio import analysis
from test_speech import wait


def test_live_codex(client, project, editing_srt):
    if os.environ.get("REELS_TEST_CODEX_CONSENT") != "send-fixed-editing-example":
        pytest.skip("Slanje testnog teksta Codexu nije odobreno za ovaj test.")
    if not analysis.service.status()["logged_in"]:
        pytest.skip("Codex CLI nema ChatGPT prijavu.")
    assert client.put(project + "/subtitles", json={"srt": editing_srt}).is_success
    response = client.post(
        project + "/analysis", json={"consent": True, "minimum": 3, "maximum": 7}
    )
    assert response.is_success, response.text
    row = wait(client, response.json()["id"], project.split("/")[-1], timeout=1250)
    assert row["status"] == "done", row["log"]
    choices = client.get(project).json()["suggestion"]
    spoken = " ".join(s["text"] for s in analysis.subtitles.parse(editing_srt))
    assert choices and all(
        v["title"]
        and 0 <= v["start"] < v["end"] <= 7
        and v["quote"] in spoken
        and v["source_segment_ids"]
        for v in choices
    )
    for choice in choices:
        print(f"Codex [{choice['start']:.3f}–{choice['end']:.3f} s] {choice['title']}")
