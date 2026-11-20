from io import BytesIO
from PIL import Image
from studio import graphics


def test_edit_reopen_overlay(client, project):
    clip = client.post(
        project + "/clips", json={"start": 1, "end": 5, "title": "Isječak"}
    ).json()
    clip.update(start=1.5, end=4.5, x=0.8, zoom=1.25, width=270, height=480)
    clip["layers"] = [
        dict(
            id="r",
            type="rect",
            x=0.2,
            y=0.2,
            w=0.3,
            h=0.3,
            color="#ff0000",
            start=0,
            end=1,
        )
    ]
    r = client.put(project + "/clips/" + clip["id"], json=clip)
    assert r.is_success, r.text
    loaded = client.get(project).json()["clip"][0]
    assert (loaded["x"], loaded["start"], loaded["end"]) == (0.8, 1.5, 4.5)
    for t, alpha in [(0, 255), (2, 0)]:
        r = client.post(project + "/overlay", json={"clip": loaded, "time": t})
        assert r.is_success, r.text
        assert Image.open(BytesIO(r.content)).getpixel((70, 130))[3] == alpha
    assert graphics.geometry(1920, 1080, 1080, 1920, "crop", 1, 1, 0.5)[2] < -2000
    assert graphics.geometry(1920, 1080, 1080, 1920, "color", 1, 0.5, 0.5)[3] > 0
    bad = {**clip, "end": 90}
    assert client.put(project + "/clips/" + clip["id"], json=bad).status_code == 400
