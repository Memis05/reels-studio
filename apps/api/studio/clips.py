from fastapi import APIRouter
from pydantic import BaseModel, Field
from . import db

router = APIRouter()


def new_clip(title, start, end):
    return {
        "id": db.uid(),
        "title": title,
        "start": start,
        "end": end,
        "width": 1080,
        "height": 1920,
        "mode": "crop",
        "x": 0.5,
        "y": 0.5,
        "zoom": 1,
        "background": "#15171d",
        "layers": [],
        "captions": {
            "visible": True,
            "x": 0.08,
            "y": 0.76,
            "w": 0.84,
            "size": 58,
            "font": "Arial",
            "color": "#ffffff",
            "background": "#000000",
            "opacity": 0.55,
            "outline": 2,
            "shadow": 2,
            "align": "center",
            "mode": "classic",
            "group": 4,
            "lines": 2,
        },
        "fps": 0,
    }


class Selection(BaseModel):
    ids: list[str] = Field(min_length=1)


@router.post("/api/projects/{pid}/clips/select")
def select(pid: str, body: Selection):
    with db.tx(True) as conn:
        choices = {s["id"]: s for s in db.entries(pid, "suggestion", conn)}
        ids = list(dict.fromkeys(body.ids))
        if any(i not in choices for i in ids):
            raise ValueError("Prijedlog više nije dostupan.")
        clips = []
        for i in ids:
            s = choices[i]
            clip = {**new_clip(s["title"], s["start"], s["end"]), "social": s}
            db.put(conn, pid, "clip", clip)
            clips.append(clip)
        return clips
