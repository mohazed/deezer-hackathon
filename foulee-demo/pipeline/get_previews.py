"""Download the 30 s Deezer previews listed in web/public/catalog.json.

The previews are not in git (copyrighted audio). Run this once after cloning:
    python3 foulee-demo/pipeline/get_previews.py
Standard library only. The beat data in catalog.json was computed on these exact previews.
"""
import json
import pathlib
import urllib.request

WEB = pathlib.Path(__file__).resolve().parent.parent / "web" / "public"
catalog = json.loads((WEB / "catalog.json").read_text())

for t in catalog["tracks"]:
    out = WEB / t["file"]
    if out.exists() and out.stat().st_size > 0:
        print(f"ok    {t['artist']} - {t['title']}")
        continue
    out.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(f"https://api.deezer.com/track/{t['id']}") as r:
        preview = json.load(r).get("preview")
    if not preview:
        print(f"MISS  {t['artist']} - {t['title']} (no preview)")
        continue
    with urllib.request.urlopen(preview) as r:
        out.write_bytes(r.read())
    print(f"got   {t['artist']} - {t['title']}")
