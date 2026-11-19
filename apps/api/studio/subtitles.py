import json
import re
from typing import Annotated
from fastapi import APIRouter
from fastapi.responses import Response
from pydantic import BaseModel, Field, FiniteFloat
from . import db

router=APIRouter()
Time=Annotated[FiniteFloat,Field(ge=0)]
class Word(BaseModel):
    start:Time
    end:Time
    word:str

class Segment(BaseModel):
    id:int
    start:Time
    end:Time
    text:str=Field(min_length=1,max_length=40000)
    words:list[Word]=[]
    speaker:str|None=None

def validate(segments, duration):
    result=[]
    ids=set()
    for row in segments:
        s=Segment.model_validate(row).model_dump()
        if s["id"] in ids or not s["text"].strip() or not 0<=s["start"]<s["end"]<=duration+.001:
            raise ValueError("Provjerite tekst, identifikatore i granice titlova.")
        if any(not s["start"]-.001<=w["start"]<w["end"]<=s["end"]+.001 for w in s["words"]):
            raise ValueError("Vrijeme riječi je izvan segmenta.")
        ids.add(s["id"])
        result.append(s)
    return sorted(result,key=lambda s:(s["start"],s["id"]))

def stamp(seconds,sep=","):
    ms=round(seconds*1000)
    h,ms=divmod(ms,3600000)
    m,ms=divmod(ms,60000)
    s,ms=divmod(ms,1000)
    return f"{h:02}:{m:02}:{s:02}{sep}{ms:03}"

def seconds(token):
    match=re.fullmatch(r"(\d{2,}):([0-5]\d):([0-5]\d)[,.](\d{3})",token.strip())
    if not match: raise ValueError("Neispravna vremenska oznaka: "+token)
    h,m,s,ms=map(int,match.groups())
    return h*3600+m*60+s+ms/1000

def parse(text):
    rows=[]
    for block in re.split(r"\n[ \t]*\n",text.lstrip("\ufeff").replace("\r\n","\n").strip()):
        lines=block.splitlines()
        if lines and lines[0].strip().isdigit(): lines=lines[1:]
        if len(lines)<2 or "-->" not in lines[0]: raise ValueError("Neispravan SRT blok.")
        begin,end=lines[0].split("-->",1)
        rows.append(dict(id=len(rows)+1,start=seconds(begin),end=seconds(end),text="\n".join(lines[1:]).strip()))
    return rows

def serialize(rows,fmt):
    if fmt=="json": return db.pack(rows)
    if fmt=="words": return db.pack([w for s in rows for w in s.get("words",[])])
    sep="." if fmt=="vtt" else ","
    return ("WEBVTT\n\n" if fmt=="vtt" else "")+"".join(f"{i}\n{stamp(s['start'],sep)} --> {stamp(s['end'],sep)}\n{s['text']}\n\n" for i,s in enumerate(rows,1))

def relative(rows,start,end):
    def trim(s):
        return {**s,"start":round(max(start,s["start"])-start,6),"end":round(min(end,s["end"])-start,6)}
    return [{**trim(s),"words":[trim(w) for w in s.get("words",[]) if w["end"]>start and w["start"]<end]} for s in rows if s["end"]>start and s["start"]<end]

def active(pid,conn):
    versions=db.entries(pid,"transcript",conn)
    return next((v for v in versions if v["id"]=="edited"),{"segments":[]})

class SubtitleEdit(BaseModel):
    srt:str|None=None
    segments:list[Segment]|None=None

@router.put("/api/projects/{pid}/subtitles")
def save(pid:str, payload:SubtitleEdit):
    with db.tx(True) as conn:
        meta=db.project(pid,conn)["media"]
        if not meta: raise ValueError("Prvo učitajte snimak.")
        rows=validate(parse(payload.srt) if payload.srt is not None else [s.model_dump() for s in payload.segments or []],meta["duration"])
        doc={"id":"edited","segments":rows}
        db.put(conn,pid,"transcript",doc)
        return doc

@router.get("/api/projects/{pid}/subtitles/{fmt}")
def download(pid:str,fmt:str,version:str="edited"):
    if fmt not in {"srt","vtt","json","words"}: raise ValueError("Nepodržan format.")
    with db.tx() as conn:
        doc=next((v for v in db.entries(pid,"transcript",conn) if v["id"]==version),None)
    if not doc: raise LookupError("Transkript nije pronađen.")
    return Response(serialize(doc["segments"],fmt),media_type="text/plain; charset=utf-8",headers={"Content-Disposition":'attachment; filename="titlovi.'+("json" if fmt=="words" else fmt)+'"'})

