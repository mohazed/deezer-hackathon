"""Revision 3: fetch non-rap styles (R&B, pop, electro, rock, calm) and merge them into cache/candidates.json.

Each STYLE_SEEDS entry (tags.py) is searched on Deezer, its 30 s preview downloaded to cache/previews/,
and the candidate is appended with tag "style" + genre/era/moods. Existing candidates are kept.
Usage: .venv/bin/python fetch_styles.py
Then:  analyse.py -> select_tracks.py -> validate.py
"""
import json

from fetch import CACHE, download, enrich_bpm, find_seed
from tags import STYLE_SEEDS


def main():
    path = CACHE / "candidates.json"
    old = json.loads(path.read_text()) if path.exists() else []
    cands = {c["id"]: c for c in old}
    new = {}
    missing = []
    for artist, title, genre, era, moods in STYLE_SEEDS:
        t = find_seed(artist, title)
        if t is None:
            missing.append(f"{artist} - {title}")
            print("  NOT FOUND:", artist, "-", title)
            continue
        if t["id"] in cands:
            cands[t["id"]].update(genre=genre, era=era, moods=moods)
            continue
        new[t["id"]] = {
            "id": t["id"],
            "title": t.get("title_short") or t["title"],
            "artist": t["artist"]["name"],
            "cover": (t.get("album") or {}).get("cover_medium", ""),
            "preview": t["preview"],
            "tag": "style",
            "genre": genre,
            "era": era,
            "moods": moods,
        }
    lst = list(new.values())
    print("style candidates:", len(lst))
    enrich_bpm(lst)
    lst = download(lst)
    for c in lst:
        cands[c["id"]] = c
    path.write_text(json.dumps(list(cands.values()), ensure_ascii=False, indent=1))
    (CACHE / "missing_styles.json").write_text(json.dumps(missing, indent=1))
    print(f"downloaded {len(lst)}, missing {len(missing)}, total candidates {len(cands)}")


if __name__ == "__main__":
    main()
