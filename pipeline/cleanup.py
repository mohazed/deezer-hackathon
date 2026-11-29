"""Delete cached previews of tracks that were not selected (keeps analysis json files)."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"

keep = set(json.loads((CACHE / "selected.json").read_text()))
removed = 0
for p in (CACHE / "previews").glob("*.mp3"):
    if int(p.stem) not in keep:
        p.unlink()
        removed += 1
print(f"removed {removed} previews, kept {len(keep)}")
