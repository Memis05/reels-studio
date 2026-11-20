import jsonschema
import pytest
from studio import analysis as a


def test_schema_grounding_dedupe():
    rows = [dict(id=i, start=i, end=i + 1, text="Tačan citat.") for i in range(610)]
    chunks = list(a.chunks(rows, 60))
    assert len(chunks) > 1 and set(x["id"] for x in chunks[0]) & set(
        x["id"] for x in chunks[1]
    )
    c = dict.fromkeys(a.TEXT_FIELDS, "Tačan citat.")
    c.update(
        start=2,
        end=5,
        relevance_score=90,
        source_segment_ids=[2, 3, 4],
        keywords=[],
        hashtags=[],
    )
    jsonschema.validate({"candidates": [c]}, a.SCHEMA)
    with pytest.raises(jsonschema.ValidationError):
        jsonschema.validate({"candidates": [{"id": "x"}]}, a.SCHEMA)
    valid = a.normalize(c, rows, 610, 2, 6)
    assert valid["duration"] == 3
    multiline = a.normalize(
        {**c, "quote": "Tačan citat.\nTačan citat."}, rows, 610, 2, 6
    )
    assert multiline["quote"] == "Tačan citat. Tačan citat."
    for changes in [
        dict(end=5000),
        dict(source_segment_ids=[2, 4]),
        dict(quote="izmišljeno"),
        dict(source_segment_ids=[9999]),
    ]:
        assert a.normalize({**c, **changes}, rows, 610, 2, 6) is None
    assert len(a.rank([valid, valid])) == 1


def test_consent(client, project):
    assert (
        client.post(project + "/analysis", json={"consent": False}).status_code == 400
    )
    assert client.get("/api/codex").json()["installed"] in [True, False]
