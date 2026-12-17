import json
import hashlib
import tempfile
from pathlib import Path
import re
from typing import Annotated
from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field, FiniteFloat
from . import db

router = APIRouter()
Time = Annotated[FiniteFloat, Field(ge=0)]


class Word(BaseModel):
    start: Time
    end: Time
    word: str


class Segment(BaseModel):
    id: int
    start: Time
    end: Time
    text: str = Field(min_length=1, max_length=40000)
    words: list[Word] = []
    speaker: str | None = None


def validate(segments, duration):
    result = []
    ids = set()
    for row in segments:
        s = Segment.model_validate(row).model_dump()
        if (
            s["id"] in ids
            or not s["text"].strip()
            or not 0 <= s["start"] < s["end"] <= duration + 0.001
        ):
            raise ValueError("Provjerite tekst, identifikatore i granice titlova.")
        if any(
            not s["start"] - 0.001 <= w["start"] < w["end"] <= s["end"] + 0.001
            for w in s["words"]
        ):
            raise ValueError("Vrijeme riječi je izvan segmenta.")
        ids.add(s["id"])
        result.append(s)
    return sorted(result, key=lambda s: (s["start"], s["id"]))


def _norm(token):
    return re.sub(r"[^\w]", "", token.casefold())


def _spread(tokens, start, end):
    """Give tokens consecutive times inside [start, end], proportional to their length."""
    weights = [len(t) + 1 for t in tokens]
    total, at, out = sum(weights), start, []
    for t, w in zip(tokens, weights):
        stop = at + (end - start) * w / total
        out.append({"start": round(at, 3), "end": round(stop, 3), "word": t})
        at = stop
    if out:
        out[-1]["end"] = round(end, 3)
    return out


def estimate_words(segment):
    """Approximate word timings for a caption that has none (SRT import, old edits)."""
    return _spread(segment["text"].split(), segment["start"], segment["end"])


def timed_words(segment):
    return segment.get("words") or estimate_words(segment)


def retime(segment, text):
    """New text for a segment: unchanged words keep their audio timing, new or
    changed words are spread over the time between their timed neighbours."""
    from difflib import SequenceMatcher

    tokens = text.split()
    old = segment.get("words") or []
    if not tokens:
        return []
    if not old:
        return _spread(tokens, segment["start"], segment["end"])
    timed = [None] * len(tokens)
    for a, b, size in SequenceMatcher(
        None, [_norm(w["word"]) for w in old], [_norm(t) for t in tokens], autojunk=False
    ).get_matching_blocks():
        for k in range(size):
            timed[b + k] = (old[a + k]["start"], old[a + k]["end"])
    out, j, n = [], 0, len(tokens)
    while j < n:
        if timed[j]:
            out.append({"start": timed[j][0], "end": timed[j][1], "word": tokens[j]})
            j += 1
            continue
        k = j
        while k < n and timed[k] is None:
            k += 1
        run = tokens[j:k]
        lo = out[-1]["end"] if out else segment["start"]
        hi = timed[k][0] if k < n else segment["end"]
        if hi - lo < 0.08 * len(run):
            # Inserted words with no time of their own share it with their neighbours.
            if out:
                prev = out.pop()
                run, lo = [prev["word"], *run], prev["start"]
            if k < n:
                run, hi = [*run, tokens[k]], timed[k][1]
                k += 1
        out.extend(_spread(run, lo, max(hi, lo)))
        j = k
    for w in out:
        w["start"] = round(min(max(w["start"], segment["start"]), segment["end"]), 3)
        w["end"] = round(min(max(w["end"], w["start"]), segment["end"]), 3)
    return out


def stamp(seconds, sep=","):
    ms = round(seconds * 1000)
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02}{sep}{ms:03}"


def seconds(token):
    match = re.fullmatch(r"(\d{2,}):([0-5]\d):([0-5]\d)[,.](\d{3})", token.strip())
    if not match:
        raise ValueError("Neispravna vremenska oznaka: " + token)
    h, m, s, ms = map(int, match.groups())
    return h * 3600 + m * 60 + s + ms / 1000


def parse(text):
    rows = []
    for block in re.split(
        r"\n[ \t]*\n", text.lstrip("\ufeff").replace("\r\n", "\n").strip()
    ):
        lines = block.splitlines()
        if lines and lines[0].strip().isdigit():
            lines = lines[1:]
        if len(lines) < 2 or "-->" not in lines[0]:
            raise ValueError("Neispravan SRT blok.")
        begin, end = lines[0].split("-->", 1)
        rows.append(
            dict(
                id=len(rows) + 1,
                start=seconds(begin),
                end=seconds(end),
                text="\n".join(lines[1:]).strip(),
            )
        )
    return rows


def serialize(rows, fmt):
    if fmt == "json":
        return db.pack(rows)
    if fmt == "words":
        return db.pack([w for s in rows for w in s.get("words", [])])
    sep = "." if fmt == "vtt" else ","
    return ("WEBVTT\n\n" if fmt == "vtt" else "") + "".join(
        f"{i}\n{stamp(s['start'], sep)} --> {stamp(s['end'], sep)}\n{s['text']}\n\n"
        for i, s in enumerate(rows, 1)
    )


def relative(rows, start, end):
    def trim(s):
        return {
            **s,
            "start": round(max(start, s["start"]) - start, 6),
            "end": round(min(end, s["end"]) - start, 6),
        }

    return [
        {
            **trim(s),
            "words": [
                trim(w)
                for w in s.get("words", [])
                if w["end"] > start and w["start"] < end
            ],
        }
        for s in rows
        if s["end"] > start and s["start"] < end
    ]


def active(pid, conn):
    row = conn.execute(
        "SELECT body FROM entries WHERE project=? AND kind='transcript' AND id='edited'",
        (pid,),
    ).fetchone()
    return json.loads(row[0]) if row else {"segments": []}


def signature(rows):
    return hashlib.sha256(db.pack(rows).encode("utf-8")).hexdigest()


def artifacts(pid, rows):
    revision = signature(rows)
    base = db.folder(pid) / "subtitles"
    base.mkdir(parents=True, exist_ok=True)
    dest = base / revision
    if not dest.exists():
        with tempfile.TemporaryDirectory(dir=base) as temp:
            staging = Path(temp) / "files"
            staging.mkdir()
            for fmt, filename in [
                ("srt", "captions.srt"),
                ("vtt", "captions.vtt"),
                ("json", "segments.json"),
                ("words", "words.json"),
            ]:
                if fmt != "words" or any(s.get("words") for s in rows):
                    (staging / filename).write_text(
                        serialize(rows, fmt), encoding="utf-8"
                    )
            try:
                staging.rename(dest)
            except FileExistsError:
                pass
    return revision


class SubtitleEdit(BaseModel):
    srt: str | None = None
    segments: list[Segment] | None = None


@router.put("/api/projects/{pid}/subtitles")
def save(pid: str, payload: SubtitleEdit):
    with db.tx(True) as conn:
        meta = db.project(pid, conn)["media"]
        if not meta:
            raise ValueError("Prvo učitajte snimak.")
        rows = validate(
            parse(payload.srt)
            if payload.srt is not None
            else [s.model_dump() for s in payload.segments or []],
            meta["duration"],
        )
        previous = active(pid, conn)
        doc = {"id": "edited", "segments": rows, "revision": artifacts(pid, rows)}
        if previous.get("version"):
            doc.update(
                version=previous["version"],
                modified=previous.get("modified", False)
                or previous.get("revision") != doc["revision"],
            )
        # Highlight suggestions are time ranges; they stay valid across caption edits.
        db.put(conn, pid, "transcript", doc)
        return doc


@router.get("/api/projects/{pid}/subtitles/{fmt}")
def download(pid: str, fmt: str, version: str = "edited"):
    if fmt not in {"srt", "vtt", "json", "words"}:
        raise ValueError("Nepodržan format.")
    with db.tx() as conn:
        doc = next(
            (v for v in db.entries(pid, "transcript", conn) if v["id"] == version), None
        )
    if not doc:
        raise LookupError("Transkript nije pronađen.")
    return Response(
        serialize(doc["segments"], fmt),
        media_type="text/plain; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="titlovi.'
            + ("json" if fmt == "words" else fmt)
            + '"'
        },
    )
