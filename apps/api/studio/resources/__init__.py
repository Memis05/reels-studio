"""Local assets shipped with the API, independent of the working directory."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUTRO = ROOT / "outro.mp4"
BLINKER = ROOT / "fonts" / "Blinker-Bold.ttf"
# New imports use the current artwork. Existing project files remain untouched.
REVISION = "studio-1"
