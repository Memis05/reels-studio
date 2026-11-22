"""Step 2 and 3 of the workflow: AI subtitle review and the full transcript document.

The review sends only timed subtitle text through the user's own Codex CLI login
(ChatGPT subscription usage), never an API key. Proposed changes are stored as
`revision` entries and applied only when the user accepts them.
"""

import hashlib
import io
import zipfile
from xml.sax.saxutils import escape

from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field

import time

from . import db, settings, subtitles
from .jobs import enqueue, log

router = APIRouter()

CHANGE = {
    "type": "object",
    "properties": {
        "segment_id": {"type": "integer"},
        "original": {"type": "string"},
        "proposed": {"type": "string"},
        "reason": {"type": "string"},
    },
    "required": ["segment_id", "original", "proposed", "reason"],
    "additionalProperties": False,
}
SCHEMA = {
    "type": "object",
    "properties": {"changes": {"type": "array", "items": CHANGE}},
    "required": ["changes"],
    "additionalProperties": False,
}
INSTRUCTIONS = (
    "Ti si lektor titlova na bosanskom jeziku. Pregledaj priložene titlove nastale automatskom "
    "transkripcijom predavanja. Predloži ispravke samo tamo gdje postoji stvarna greška: pogrešno "
    "prepoznata riječ, pravopis, interpunkcija, velika slova, imena, termini, ponovljene riječi. "
    "Ne prepričavaj, ne skraćuj i ne mijenjaj stil govornika. Zadrži smisao i redoslijed riječi. "
    "original mora biti tačan postojeći tekst segmenta, proposed cijeli novi tekst segmenta, a "
    "reason kratko objašnjenje na bosanskom. Ako segment nema greške, izostavi ga."
)
# A 60-minute lecture SRT is ~25-35k tokens: one call covers it. Split only beyond this.
BATCH = 3000


class Consent(BaseModel):
    consent: bool = False
    # Optional one-off override; otherwise project -> global settings decide.
    model: str | None = Field(default=None, max_length=120)
    effort: settings.Effort | None = None
    # Only these segment ids are sent (e.g. a selected range); None = all.
    ids: list[int] | None = Field(default=None, max_length=20000)


@router.post("/api/projects/{pid}/review")
def schedule(pid: str, body: Consent):
    from .analysis import service

    if not body.consent:
        raise ValueError("Potvrdite slanje teksta titlova na Codex reviziju.")
    if not service.status()["logged_in"]:
        raise ValueError("Potrebna je ChatGPT prijava putem codex login.")
    with db.tx(True) as conn:
        doc = subtitles.active(pid, conn)
        if not doc["segments"]:
            raise ValueError("Prvo generišite ili uvezite titlove.")
        if body.ids is not None and not set(body.ids) & {s["id"] for s in doc["segments"]}:
            raise ValueError("U odabranom rasponu nema titlova.")
        ai = settings.resolve(pid, conn)
        return {
            "id": enqueue(
                conn,
                pid,
                "review",
                {
                    "revision": doc.get("revision"),
                    "base": doc.get("version"),
                    "model": body.model or ai["model"],
                    "effort": body.effort or ai["effort"],
                    "segments": doc["segments"],
                    "only": body.ids,
                },
            )
        }


def payload(group):
    """JSON payload sent to Codex for review (documented in docs/ai-prompts.md)."""
    return {"segments": [{k: s[k] for k in ("id", "text")} for s in group]}


def clean(changes, rows):
    """Keep only proposals that point at an existing segment, quote it exactly and differ."""
    lookup = {s["id"]: s for s in rows}
    result = {}
    for c in changes:
        s = lookup.get(c["segment_id"])
        proposed = " ".join(c["proposed"].split())
        if (
            not s
            or " ".join(c["original"].split()) != " ".join(s["text"].split())
            or not proposed
            or proposed == " ".join(s["text"].split())
            or len(proposed) > max(40, len(s["text"]) * 2)
        ):
            continue
        key = hashlib.sha256(db.pack([s["id"], s["text"], proposed]).encode()).hexdigest()[:24]
        result[s["id"]] = {
            "id": key,
            "segment": s["id"],
            "start": s["start"],
            "end": s["end"],
            "original": s["text"],
            "proposed": proposed,
            "reason": c["reason"].strip(),
        }
    return list(result.values())


def perform(jid, pid, kind, args, ask=None):
    ask_timeout = ask is None
    if ask is None:
        from .analysis import service

        ask = service.ask
    rows = args["segments"]
    only = set(args["only"]) if args.get("only") is not None else None
    sent = [s for s in rows if only is None or s["id"] in only]
    found = []
    batches = [sent[i : i + BATCH] for i in range(0, len(sent), BATCH)]
    log(jid, f"[step] Šaljem {len(sent)} od {len(rows)} titlova na reviziju")
    for i, group in enumerate(batches):
        log(jid, f"[step] Revizija dijela {i + 1}/{len(batches)}", i / max(1, len(batches)))
        answer = ask(
            INSTRUCTIONS,
            payload(group),
            SCHEMA,
            **(
                {
                    "timeout": 1800,
                    "model": args.get("model"),
                    "effort": args.get("effort"),
                    "on_event": lambda k, t: log(jid, f"[{k}] {t}"),
                }
                if ask_timeout
                else {}
            ),
        )
        found.extend(clean(answer["changes"], group))
        log(jid, f"[step] Pronađeno {len(found)} prijedloga do sada")
    changes = {v["segment"]: v["proposed"] for v in found}
    segments = [retext(s, changes[s["id"]]) if s["id"] in changes else s for s in rows]
    model = args.get("model") or "zadani model"
    effort = args.get("effort") or "zadano"
    version = {
        "id": jid,
        "source": "codex",
        "profile": "codex",
        "label": "Codex · " + model + " · " + effort,
        "model": args.get("model"),
        "effort": args.get("effort"),
        "base": args.get("base"),
        "changes": len(found),
        "created": time.time(),
        "segments": segments,
    }
    return [("revision", {**v, "version": jid}) for v in found] + [("transcript", version)]


def retext(segment, text):
    """Replace segment text; keep word timings when the word count is unchanged."""
    tokens = text.split()
    words = segment.get("words") or []
    if words and len(words) == len(tokens):
        words = [{**w, "word": t} for w, t in zip(words, tokens)]
    else:
        words = []
    return {**segment, "text": text, "words": words}


class Choice(BaseModel):
    ids: list[str] = Field(min_length=1)


@router.post("/api/projects/{pid}/review/apply")
def apply(pid: str, body: Choice):
    with db.tx(True) as conn:
        meta = db.project(pid, conn)["media"]
        doc = subtitles.active(pid, conn)
        proposals = {v["id"]: v for v in db.entries(pid, "revision", conn)}
        rows = {s["id"]: s for s in doc["segments"]}
        applied = 0
        for i in dict.fromkeys(body.ids):
            v = proposals.get(i)
            if not v:
                continue
            s = rows.get(v["segment"])
            if s and s["text"] == v["original"]:
                rows[s["id"]] = retext(s, v["proposed"])
                applied += 1
            conn.execute(
                "DELETE FROM entries WHERE project=? AND kind='revision' AND id=?",
                (pid, i),
            )
        segments = subtitles.validate(list(rows.values()), meta["duration"])
        new = {
            **({"version": doc["version"]} if "version" in doc else {}),
            "id": "edited",
            "modified": True,
            "segments": segments,
            "revision": subtitles.artifacts(pid, segments),
        }
        if new["revision"] != doc.get("revision"):
            conn.execute(
                "DELETE FROM entries WHERE project=? AND kind='suggestion'", (pid,)
            )
        db.put(conn, pid, "transcript", new)
        return {"applied": applied}


@router.post("/api/projects/{pid}/versions/{vid}/activate")
def activate(pid: str, vid: str):
    """Continue the workflow (highlights, reels) with this transcript version."""
    if vid == "edited":
        raise ValueError("Odaberite sačuvanu verziju.")
    with db.tx(True) as conn:
        meta = db.project(pid, conn)["media"]
        item = next(
            (v for v in db.entries(pid, "transcript", conn) if v["id"] == vid), None
        )
        if not item:
            raise LookupError("Verzija nije pronađena.")
        segments = subtitles.validate(item["segments"], meta["duration"])
        doc = {
            "id": "edited",
            "version": vid,
            "modified": False,
            "segments": segments,
            "revision": subtitles.artifacts(pid, segments),
        }
        if subtitles.active(pid, conn).get("revision") != doc["revision"]:
            conn.execute(
                "DELETE FROM entries WHERE project=? AND kind IN ('suggestion','revision')",
                (pid,),
            )
        db.put(conn, pid, "transcript", doc)
        return {"version": vid}


@router.delete("/api/projects/{pid}/versions/{vid}")
def remove_version(pid: str, vid: str):
    with db.tx(True) as conn:
        if vid == "edited" or subtitles.active(pid, conn).get("version") == vid:
            raise ValueError("Aktivna verzija se ne može obrisati.")
        conn.execute(
            "DELETE FROM entries WHERE project=? AND kind='transcript' AND id=?",
            (pid, vid),
        )
        conn.execute(
            "DELETE FROM entries WHERE project=? AND kind='revision' AND json_extract(body,'$.version')=?",
            (pid, vid),
        )
    return {"deleted": True}


@router.delete("/api/projects/{pid}/review/{rid}")
def reject(pid: str, rid: str):
    with db.tx(True) as conn:
        conn.execute(
            "DELETE FROM entries WHERE project=? AND kind='revision' AND id=?",
            (pid, rid),
        )
    return {"rejected": True}


@router.delete("/api/projects/{pid}/review")
def reject_all(pid: str):
    with db.tx(True) as conn:
        conn.execute(
            "DELETE FROM entries WHERE project=? AND kind='revision'", (pid,)
        )
    return {"rejected": True}


def paragraphs(rows, span=60.0):
    """Group subtitles into readable paragraphs of about `span` seconds."""
    result, current, begin = [], [], None
    for s in rows:
        if begin is None:
            begin = s["start"]
        current.append(" ".join(s["text"].split()))
        if s["end"] - begin >= span and current[-1][-1:] in ".?!":
            result.append((begin, " ".join(current)))
            current, begin = [], None
    if current:
        result.append((begin, " ".join(current)))
    return result


def docx(title, parts):
    def run(text, bold=False, size=None):
        props = ("<w:b/>" if bold else "") + (f'<w:sz w:val="{size}"/>' if size else "")
        return f'<w:r><w:rPr>{props}</w:rPr><w:t xml:space="preserve">{escape(text)}</w:t></w:r>'

    body = [f"<w:p>{run(title, True, 36)}</w:p>"]
    for start, text in parts:
        body.append(f'<w:p>{run("[" + subtitles.stamp(start)[:8] + "]", True)}</w:p>')
        body.append(f"<w:p>{run(text)}</w:p>")
    document = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>" + "".join(body) + "</w:body></w:document>"
    )
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        )
        z.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        )
        z.writestr("word/document.xml", document)
    return out.getvalue()


@router.get("/api/projects/{pid}/transcript.{fmt}")
def transcript(pid: str, fmt: str):
    if fmt not in {"docx", "txt"}:
        raise ValueError("Nepodržan format transkripta.")
    with db.tx() as conn:
        name = db.project(pid, conn)["name"]
        rows = subtitles.active(pid, conn)["segments"]
    if not rows:
        raise LookupError("Transkript još ne postoji.")
    parts = paragraphs(rows)
    if fmt == "txt":
        data = (
            name + "\n\n"
            + "\n\n".join(f"[{subtitles.stamp(a)[:8]}] {t}" for a, t in parts)
            + "\n"
        ).encode("utf-8")
        media_type = "text/plain; charset=utf-8"
    else:
        data = docx(name, parts)
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return Response(
        data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="transkript.{fmt}"'},
    )
