"""Standalone adapter process. Its interpreter can have an isolated ML environment."""

import json
import sys
from pathlib import Path


def infer(cfg, cache):
    engine, model, source = cfg["engine"], cfg["model"], cfg["source"]
    device = cfg["device"]
    cuda = False
    if engine == "faster":
        import ctranslate2

        cuda = ctranslate2.get_cuda_device_count() > 0
    else:
        import torch

        cuda = torch.cuda.is_available()
    if device == "auto":
        device = "cuda" if cuda else "cpu"
    if device == "cuda" and not cuda:
        raise ValueError("CUDA nije dostupna. Odaberite CPU.")
    lang = cfg["language"] if cfg["language"] != "auto" else None
    compute = "float16" if device == "cuda" else "int8"
    warnings = []
    if engine == "faster":
        from faster_whisper import WhisperModel

        if "adapter" not in cache:
            cache["adapter"] = WhisperModel(
                model, device=device, compute_type=compute, local_files_only=True
            )
        adapter = cache["adapter"]
        stream, info = adapter.transcribe(
            source,
            language=lang,
            word_timestamps=True,
            vad_filter=cfg["vad"],
            initial_prompt=cfg["prompt"] or None,
            beam_size=cfg["beam"],
        )
        rows = []
        for s in stream:
            rows.append(
                dict(
                    start=s.start,
                    end=s.end,
                    text=s.text,
                    words=[
                        dict(start=w.start, end=w.end, word=w.word)
                        for w in s.words or []
                        if w.end > w.start
                    ],
                )
            )
        lang = info.language
    elif engine == "original":
        import whisper

        if "adapter" not in cache:
            cache["adapter"] = whisper.load_model(model, device=device)
        adapter = cache["adapter"]
        output = adapter.transcribe(
            source,
            language=lang,
            word_timestamps=True,
            fp16=device == "cuda",
            initial_prompt=cfg["prompt"] or None,
            beam_size=cfg["beam"],
            verbose=None,
        )
        rows = output["segments"]
        lang = output["language"]
    else:
        import whisperx

        if "adapter" not in cache:
            cache["adapter"] = whisperx.load_model(
                model,
                device=device,
                language=lang,
                compute_type=compute,
                local_files_only=True,
                vad_method="pyannote",
                asr_options={
                    "beam_size": cfg["beam"],
                    "initial_prompt": cfg["prompt"] or None,
                },
            )
        adapter = cache["adapter"]
        audio = whisperx.load_audio(source)
        output = adapter.transcribe(
            audio, batch_size=4 if device == "cuda" else 1, language=lang
        )
        lang = output["language"]
        rows = output["segments"]
        align_path = Path(cfg["align_dir"]) / lang
        from whisperx.alignment import (
            DEFAULT_ALIGN_MODELS_TORCH,
            DEFAULT_ALIGN_MODELS_HF,
        )

        if (
            align_path.is_dir()
            or lang in DEFAULT_ALIGN_MODELS_TORCH
            or lang in DEFAULT_ALIGN_MODELS_HF
        ):
            try:
                aligner, meta = whisperx.load_align_model(
                    language_code=lang,
                    device=device,
                    model_name=str(align_path) if align_path.is_dir() else None,
                    model_cache_only=True,
                )
                rows = whisperx.align(rows, aligner, meta, audio, device)["segments"]
            except Exception:
                warnings.append("Poravnanje nije uspjelo. Sačuvana su osnovna vremena.")
        else:
            warnings.append(
                "Lokalni aligner za "
                + lang
                + " nije instaliran. Sačuvana su osnovna vremena."
            )
        if cfg.get("diarize"):
            pipeline_path = Path(cfg["diarization_dir"]) / "config.yaml"
            if pipeline_path.exists():
                try:
                    from whisperx.diarize import (
                        DiarizationPipeline,
                        assign_word_speakers,
                    )

                    diarizer = DiarizationPipeline(
                        model_name=str(pipeline_path), device=device
                    )
                    diarization = diarizer(audio)
                    rows = assign_word_speakers(diarization, {"segments": rows})[
                        "segments"
                    ]
                except Exception:
                    warnings.append("Lokalno razlikovanje govornika nije uspjelo.")
            else:
                warnings.append("Lokalni diarizacijski model nije instaliran.")
    segments = []
    for i, row in enumerate(rows):
        if not row["text"].strip() or row["end"] <= row["start"]:
            continue
        words = [
            {k: w[k] for k in ("word", "start", "end")}
            for w in row.get("words", [])
            if "start" in w and "end" in w and w["end"] > w["start"]
        ]
        segments.append(
            dict(
                id=i + 1,
                start=row["start"],
                end=row["end"],
                text=row["text"].strip(),
                words=words,
                speaker=row.get("speaker"),
            )
        )
    return dict(segments=segments, device=device, language=lang, warnings=warnings)


def transcribe_file(cfg):
    import wave
    import numpy as np

    cache = {}
    output = {"segments": [], "warnings": []}
    progress = Path(cfg["progress_file"])
    with wave.open(cfg["source"], "rb") as recording:
        rate = recording.getframerate()
        total = recording.getnframes()
        if recording.getnchannels() != 1 or recording.getsampwidth() != 2:
            raise ValueError("Potreban je mono PCM16.")
        while recording.tell() < total:
            begin = recording.tell()
            count = min(total - begin, rate * 300)
            if begin + count < total:
                # Choose the quietest 100 ms in the final five seconds of the window.
                recording.setpos(begin + count - rate * 5)
                pcm = np.frombuffer(recording.readframes(rate * 5), dtype="<i2").astype(
                    np.float32
                )
                block = rate // 10
                energy = np.square(
                    pcm[: (len(pcm) // block) * block].reshape(-1, block)
                ).mean(axis=1)
                count = count - rate * 5 + int(np.argmin(energy)) * block + block // 2
                recording.setpos(begin)
            chunk = progress.parent / "part.wav"
            with wave.open(str(chunk), "wb") as target:
                target.setparams((1, 2, rate, 0, "NONE", "not compressed"))
                target.writeframes(recording.readframes(count))
            try:
                result = infer({**cfg, "source": str(chunk)}, cache)
            except RuntimeError as exc:
                if cfg["device"] != "auto" or not any(
                    k in str(exc).lower()
                    for k in ("cuda", "cudnn", "cublas", "gpu", "out of memory")
                ):
                    raise
                import gc

                cache.clear()
                gc.collect()
                cfg["device"] = "cpu"
                output["warnings"].append(
                    "GPU obrada nije dostupna. Obrada je nastavljena na CPU-u."
                )
                result = infer({**cfg, "source": str(chunk)}, cache)
            for s in result["segments"]:
                a, b = max(0, s["start"]), min(count / rate, s["end"])
                if a >= b:
                    continue
                s["words"] = [
                    {
                        **w,
                        "start": max(a, w["start"]) + begin / rate,
                        "end": min(b, w["end"]) + begin / rate,
                    }
                    for w in s["words"]
                    if max(a, w["start"]) < min(b, w["end"])
                ]
                s.update(
                    id=len(output["segments"]) + 1,
                    start=begin / rate + a,
                    end=begin / rate + b,
                )
                output["segments"].append(s)
            output.update(device=result["device"], language=result["language"])
            output["warnings"] = list(
                dict.fromkeys(output["warnings"] + result["warnings"])
            )
            if cfg["language"] == "auto" and result["segments"]:
                cfg["language"] = result["language"]
            progress.write_text(str(recording.tell() / total), "ascii")
    return output


if __name__ == "__main__":

    def offline(event, args):
        if event == "socket.connect":
            raise RuntimeError("Inference zahtijeva lokalno instalirane resurse.")

    sys.addaudithook(offline)
    cfg = json.loads(Path(sys.argv[1]).read_text("utf-8"))
    Path(sys.argv[2]).write_text(
        json.dumps(transcribe_file(cfg), ensure_ascii=False), "utf-8"
    )
