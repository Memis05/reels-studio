def test_library(client, project, movie):
    pid = project.rsplit("/", 1)[1]
    folder = client.post("/api/folders", json={"name": " Klijent A "}).json()
    assert folder["name"] == "Klijent A"
    assert client.patch(f"/api/folders/{folder['id']}", json={"name": "B"}).json()["name"] == "B"
    moved = client.patch(project, json={"folder": folder["id"], "move": True}).json()
    assert moved["folder"] == folder["id"]
    assert client.patch(project, json={"name": "Novo ime"}).json()["folder"] == folder["id"]
    assert client.patch(project, json={"folder": "nema", "move": True}).status_code == 404
    assert client.post(project + "/opened").is_success
    assert client.get(project).json()["opened"] > 0
    copy = client.post(project + "/duplicate").json()
    assert copy["name"] == "Novo ime (kopija)" and copy["folder"] == folder["id"]
    assert copy["opened"] is None and copy["media"] == client.get(project).json()["media"]
    assert client.get(f"/api/projects/{copy['id']}/source").content == movie.read_bytes()
    assert client.delete(f"/api/folders/{folder['id']}").is_success
    assert client.get(project).json()["folder"] is None
    assert client.delete(f"/api/projects/{copy['id']}").is_success
    assert client.get(project + "/source").is_success
