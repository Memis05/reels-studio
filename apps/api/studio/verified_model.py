"""Run with the selected engine interpreter. Only publish complete pinned snapshots."""

import hashlib
import sys
from pathlib import Path


def verify(path, expected):
    size = path.stat().st_size
    digest = (
        hashlib.sha256()
        if len(expected) == 64
        else hashlib.sha1(f"blob {size}\0".encode())
    )
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != expected:
        raise ValueError("Neispravan kontrolni zbir modela.")


if __name__ == "__main__":
    from huggingface_hub import HfApi, hf_hub_download

    repo, dest = sys.argv[1:]
    meta = HfApi(token=False).model_info(repo, files_metadata=True)
    files = {item.rfilename: item for item in meta.siblings}
    vocab = "vocabulary.json" if "vocabulary.json" in files else "vocabulary.txt"
    extras = ["preprocessor_config.json"] if "preprocessor_config.json" in files else []
    for name in ("config.json", "tokenizer.json", vocab, *extras, "model.bin"):
        item = files[name]
        path = hf_hub_download(
            repo, name, revision=meta.sha, local_dir=dest, token=False
        )
        verify(Path(path), item.lfs.sha256 if item.lfs else item.blob_id)
