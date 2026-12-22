"""Build only from a dedicated local Python install and the project's runtime environments."""

import hashlib
import json
import os
import platform
import shutil
import sys
from importlib import metadata
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1]
out = root / "output" / "desktop"
stage = out / "runtime"
windows = sys.platform == "win32"
base = Path(sys.base_prefix)
python = stage / "python"
if sys.platform not in ("win32", "darwin"):
    raise SystemExit("Native Windows or macOS host required")
if stage.exists():
    if stage.resolve() != stage:
        raise SystemExit("Unsafe staging location")
    shutil.rmtree(stage)
out.mkdir(parents=True, exist_ok=True)
ignore = shutil.ignore_patterns(
    "__pycache__",
    "*.pyc",
    "*.whl",
    "site-packages",
    "idlelib",
    "test",
    "tests",
    "ensurepip",
    "tkinter",
    "turtledemo",
    "venv",
    "config-*.darwin",
)


def copy(src, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if src.is_dir():
        shutil.copytree(src, dest, ignore=ignore, dirs_exist_ok=True)
    else:
        shutil.copy2(src, dest)


if windows:
    for item in [
        "python.exe",
        "Lib",
        "DLLs",
        "LICENSE.txt",
        *[p.name for p in base.glob("*.dll")],
    ]:
        copy(base / item, python / item)
    lib = Path("Lib/site-packages")
else:
    # Use a relocatable, target-native python-build-standalone distribution.
    base = Path(os.environ["REELS_STANDALONE_PYTHON"]).resolve()
    lib = Path(
        f"lib/python{sys.version_info.major}.{sys.version_info.minor}/site-packages"
    )
    copy(base, python)

notices = []
for env in (".venv", ".workers/faster"):
    packages = root / env / lib
    if not packages.is_dir():
        raise SystemExit("Missing " + str(packages))
    for dist in metadata.distributions(path=[str(packages)]):
        name = dist.metadata["Name"]
        if name.lower() in ("pip", "pytest", "ruff", "pygments", "pluggy", "iniconfig"):
            continue
        notices.append(
            dict(
                name=name,
                version=dist.version,
                license=dist.metadata.get("License-Expression")
                or dist.metadata.get("License")
                or "See package metadata",
                source=f"https://pypi.org/project/{name}/{dist.version}/",
            )
        )
        for f in dist.files or []:
            if (
                ".." in f.parts
                or f.is_absolute()
                or "__pycache__" in f.parts
                or f.suffix in (".pyc", ".whl")
            ):
                continue
            src = packages / f
            if src.is_file():
                copy(src, python / lib / f)

studio = Path("apps/api/studio")
copy(root / studio, stage / studio)
for name in ("logo.png", "gradient.png", "outro.mp4", "fonts/Blinker-Bold.ttf", "fonts/OFL.txt"):
    if not (stage / studio / "resources" / name).is_file():
        raise SystemExit(f"Missing studio resource: {name}")
for exe in ("ffmpeg", "ffprobe"):
    binary = Path(shutil.which(exe))
    copy(binary, stage / "bin" / binary.name)
    notices.append(
        dict(name=exe, sha256=hashlib.sha256(binary.read_bytes()).hexdigest())
    )
fonts = root / "apps/web/node_modules/@fontsource/outfit"
copy(root / "LICENSE", stage / "Reels-Studio-AI-LICENSE.txt")
copy(fonts / "LICENSE", stage / "Outfit-LICENSE.txt")
lock = json.loads((root / "apps/web/package-lock.json").read_text("utf8"))
for path, data in lock["packages"].items():
    if not path or data.get("dev"):
        continue
    notices.append(
        dict(
            name=path,
            version=data["version"],
            license=data.get("license"),
            source=data.get("resolved"),
        )
    )
    for f in (root / "apps/web" / path).glob("LICENSE*"):
        if f.is_file():
            copy(f, stage / "notices" / path.replace("node_modules/", "") / f.name)
(stage / "dependencies.json").write_text(json.dumps(notices, indent=2), encoding="utf8")
icon = Image.new("RGBA", (1024, 1024))
d = ImageDraw.Draw(icon)
d.rounded_rectangle((32, 32, 992, 992), 220, "#181b25")
d.rounded_rectangle((200, 230, 824, 794), 100, "#8da6ff")
d.polygon([(435, 355), (435, 669), (690, 512)], fill="#181b25")
for ext in ("png", "ico", "icns"):
    icon.save(
        out / ("icon." + ext), sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)]
    )
print(platform.machine(), stage)
