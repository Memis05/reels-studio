import time
import pytest
from fastapi.testclient import TestClient
from studio import db, jobs
from studio.main import app


def test_restart_recovery():
    with TestClient(app, base_url="http://127.0.0.1") as c:
        p = c.post(
            "/api/projects",
            headers={"x-studio-token": db.TOKEN},
            json={"name": "Oporavak"},
        ).json()
    with db.tx(True) as conn:
        jid = jobs.enqueue(conn, p["id"], "compare", {})
        conn.execute("UPDATE jobs SET status='running' WHERE id=?", (jid,))
    with TestClient(app, base_url="http://127.0.0.1") as c:
        row = c.get("/api/jobs", params={"pid": p["id"]}).json()[0]
        assert row["status"] == "cancelled" and "Restart" in row["log"]


def test_running_cancellation(client, project):
    pid = project.split("/")[-1]
    with db.tx(True) as conn:
        jid = jobs.enqueue(conn, pid, "unknown", {})
    for _ in range(100):
        row = client.get("/api/jobs", params={"pid": pid}).json()[0]
        if row["status"] == "running":
            break
        time.sleep(0.02)
    else:
        pytest.fail("Radnik nije ušao u running")
    assert client.post("/api/jobs/" + jid + "/cancel").is_success
    time.sleep(0.5)
    assert (
        client.get("/api/jobs", params={"pid": pid}).json()[0]["status"] == "cancelled"
    )
