from studio import db


def test_select_suggestions(client, project):
    pid = project.split("/")[-1]
    with db.tx(True) as conn:
        for i in range(2):
            db.put(
                conn,
                pid,
                "suggestion",
                {"id": str(i), "title": "Test", "start": i, "end": i + 2},
            )
    assert len(client.get(project).json()["suggestion"]) == 2
    r = client.post(project + "/clips/select", json={"ids": ["0", "1"]})
    assert r.is_success and len(r.json()) == 2
    assert len(client.get(project).json()["clip"]) == 2
