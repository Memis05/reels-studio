"""Standalone adapter process. Its interpreter can have an isolated ML environment."""
import json
import os
import sys
from pathlib import Path

def infer(cfg):
    engine,model,source=cfg["engine"],cfg["model"],cfg["source"]
    device=cfg["device"]
    cuda=False
    if engine=="faster":
        import ctranslate2
        cuda=ctranslate2.get_cuda_device_count()>0
    else:
        import torch
        cuda=torch.cuda.is_available()
    if device=="auto": device="cuda" if cuda else "cpu"
    if device=="cuda" and not cuda: raise ValueError("CUDA nije dostupna. Odaberite CPU.")
    lang=cfg["language"] if cfg["language"]!="auto" else None
    compute="float16" if device=="cuda" else "int8"
    warnings=[]
    if engine=="faster":
        from faster_whisper import WhisperModel
        adapter=WhisperModel(model,device=device,compute_type=compute,local_files_only=True)
        stream,info=adapter.transcribe(source,language=lang,word_timestamps=True,vad_filter=cfg["vad"],initial_prompt=cfg["prompt"] or None,beam_size=cfg["beam"])
        rows=[]
        for s in stream:
            rows.append(dict(start=s.start,end=s.end,text=s.text,words=[dict(start=w.start,end=w.end,word=w.word) for w in s.words or [] if w.end>w.start]))
        lang=info.language
    elif engine=="original":
        import whisper
        adapter=whisper.load_model(model,device=device)
        output=adapter.transcribe(source,language=lang,word_timestamps=True,fp16=device=="cuda",initial_prompt=cfg["prompt"] or None,beam_size=cfg["beam"],verbose=None)
        rows=output["segments"]
        lang=output["language"]
    else:
        import whisperx
        adapter=whisperx.load_model(model,device=device,language=lang,compute_type=compute,local_files_only=True,
                                    vad_method="pyannote",asr_options={"beam_size":cfg["beam"],"initial_prompt":cfg["prompt"] or None})
        audio=whisperx.load_audio(source)
        output=adapter.transcribe(audio,batch_size=4 if device=="cuda" else 1,language=lang)
        lang=output["language"]
        rows=output["segments"]
        align_path=Path(cfg["align_dir"])/lang
        if align_path.is_dir():
            try:
                aligner,meta=whisperx.load_align_model(language_code=lang,device=device,model_name=str(align_path))
                rows=whisperx.align(rows,aligner,meta,audio,device)["segments"]
            except Exception:
                warnings.append("Poravnanje nije uspjelo. Sačuvana su osnovna vremena.")
        else:
            warnings.append("Lokalni aligner za "+lang+" nije instaliran. Sačuvana su osnovna vremena.")
    segments=[]
    for i,row in enumerate(rows):
        if not row["text"].strip() or row["end"]<=row["start"]: continue
        words=[{k:w[k] for k in ("word","start","end")} for w in row.get("words",[]) if "start" in w and "end" in w and w["end"]>w["start"]]
        segments.append(dict(id=i+1,start=row["start"],end=row["end"],text=row["text"].strip(),words=words))
    return dict(segments=segments,device=device,language=lang,warnings=warnings)

if __name__=="__main__":
    def offline(event, args):
        if event == "socket.connect": raise RuntimeError("Inference zahtijeva lokalno instalirane resurse.")
    sys.addaudithook(offline)
    cfg=json.loads(Path(sys.argv[1]).read_text("utf-8"))
    Path(sys.argv[2]).write_text(json.dumps(infer(cfg),ensure_ascii=False),"utf-8")

