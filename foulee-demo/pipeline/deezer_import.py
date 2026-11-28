"""Bake a real Deezer playlist (or album / artist top) into web/public/catalog.json with beat_this beats.

The web app can import a playlist live (browser tempo estimate, `analysed: 'browser'`); this script is the
offline, accurate path for filming: beat_this + the same checks as analyse.py, then the tracks are
APPENDED to the catalog (existing tracks untouched, same schema, validate.py passes).

Usage:
  .venv/bin/python deezer_import.py https://www.deezer.com/fr/playlist/1677006641 [--limit 30] [--dry-run]
  .venv/bin/python deezer_import.py 1677006641                 # bare id = playlist
  .venv/bin/python deezer_import.py https://www.deezer.com/album/302127
  .venv/bin/python deezer_import.py https://www.deezer.com/artist/246791 --limit 10
  .venv/bin/python deezer_import.py --reapply                  # re-append cache/imported.json after select_tracks.py
Options: --genre rap-us --era 2010s --moods energie,fun  force tags (else seed tags / Deezer genre / heuristics)
         --device cpu|mps, --keep-rejected (print why each rejected track failed)
Writes:  web/public/audio/tracks/<id>.mp3, web/public/catalog.json (append), cache/imported.json (for --reapply),
         cache/catalog.before_import.json (backup of the catalog before the last import)
"""
import argparse
import json
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path

from analyse import SR, analyse_one
from fetch import API, BAD_VERSION, CACHE, PREVIEWS, get, session, throttle
from tags import seed_tags

HERE = Path(__file__).resolve().parent
WEB = HERE.parent / "web" / "public"
TRACKS_DIR = WEB / "audio" / "tracks"
CATALOG = WEB / "catalog.json"
IMPORTED = CACHE / "imported.json"
GENRES = {"rap-us", "rap-fr", "rnb", "pop", "electro", "rock"}
MOODS = {"motivation", "energie", "detente", "focus", "fun"}
# Deezer genre ids -> Foulée genre
DEEZER_GENRE = {116: "rap-us", 165: "rnb", 132: "pop", 106: "electro", 113: "electro", 152: "rock", 85: "rock", 464: "rock"}
# energy normalisation of the existing catalog (select_tracks.py: min-max of mean_rms); fallback if unknown
RMS_LO, RMS_HI = 0.11006, 0.37938
CALM_MAX_BPM = 82.0
# titles we do not want read aloud by the coach/DJ on stage
PROFANE = re.compile(r"fuck|f\*+k|\w\*+\w|n\*gg|nigg|bitch|pussy|\bsex|shit|motherf", re.I)


def parse_ref(s):
    s = s.strip()
    if re.fullmatch(r"\d{3,}", s):
        return "playlist", int(s)
    m = re.search(r"(playlist|album|artist|track)s?/(\d+)", s, re.I)
    if m:
        return m.group(1).lower(), int(m.group(2))
    if re.match(r"(https?://)?(link\.deezer\.com|deezer\.page\.link)/", s, re.I):
        url = s if s.startswith("http") else "https://" + s
        r = session.get(url, allow_redirects=True, timeout=15)
        m = re.search(r"(playlist|album|artist|track)s?/(\d+)", r.url)
        if m:
            return m.group(1).lower(), int(m.group(2))
    sys.exit(f"not a Deezer playlist/album/artist link: {s}")


def fetch_list(kind, ref_id, limit):
    if kind == "playlist":
        info = get(f"{API}/playlist/{ref_id}") or {}
        data = (get(f"{API}/playlist/{ref_id}/tracks", limit=min(400, limit * 3)) or {}).get("data", [])
        return info.get("title", f"playlist {ref_id}"), data
    if kind == "album":
        info = get(f"{API}/album/{ref_id}") or {}
        album = {k: info.get(k) for k in ("id", "title", "cover_medium", "release_date")}
        album["genre_id"] = info.get("genre_id")
        return info.get("title", f"album {ref_id}"), [{**t, "album": {**album, **t.get("album", {})}} for t in info.get("tracks", {}).get("data", [])]
    if kind == "artist":
        data = (get(f"{API}/artist/{ref_id}/top", limit=min(50, limit * 2)) or {}).get("data", [])
        return (f"Top {data[0]['artist']['name']}" if data else f"artist {ref_id}"), data
    t = get(f"{API}/track/{ref_id}")
    return (t or {}).get("title", ""), [t] if t else []


def track_details(t):
    """Fresh track (signed preview URL, release date, album genre)."""
    full = get(f"{API}/track/{t['id']}") or t
    album = full.get("album") or {}
    genre_id = album.get("genre_id")
    if genre_id is None and album.get("id"):
        genre_id = (get(f"{API}/album/{album['id']}") or {}).get("genre_id")
    full["_genre_id"] = genre_id
    return full


def download(t):
    PREVIEWS.mkdir(parents=True, exist_ok=True)
    p = PREVIEWS / f"{t['id']}.mp3"
    if p.exists() and p.stat().st_size > 50_000:
        return p
    throttle.wait()
    r = session.get(t["preview"], timeout=30)
    r.raise_for_status()
    p.write_bytes(r.content)
    return p


def era_of(date):
    y = int((date or "0")[:4] or 0)
    if not y:
        return "2010s"
    return "90s" if y < 2000 else "2000s" if y < 2010 else "2010s" if y < 2020 else "2020s"


def rms_range():
    """lo/hi mean_rms of the current catalog tracks (from analysis.json), for comparable energy values."""
    try:
        a = json.loads((CACHE / "analysis.json").read_text())
        cat = json.loads(CATALOG.read_text())["tracks"]
        v = [a[str(t["id"])]["mean_rms"] for t in cat if str(t["id"]) in a and "mean_rms" in a[str(t["id"])]]
        if len(v) >= 5:
            return min(v), max(v)
    except Exception:  # noqa: BLE001
        pass
    return RMS_LO, RMS_HI


def tags_for(t, res, energy, args):
    seed = seed_tags(t["artist"]["name"], t["title"])
    genre = args.genre or (seed[0] if seed else DEEZER_GENRE.get(t.get("_genre_id") or -1, "rap-us"))
    era = args.era or (seed[1] if seed else era_of(t.get("release_date") or t.get("album", {}).get("release_date")))
    if args.moods:
        moods = args.moods
    elif seed:
        moods = list(seed[2])
    else:
        pace = res["bpm"] * res["stepsPerBeat"]
        moods = ["detente"] if energy < 0.3 else ["energie"] if energy > 0.7 or pace >= 175 else ["motivation"]
        if energy >= 0.5 and pace < 175:
            moods.append("fun")
    return genre, era, moods


def to_entry(t, res, lo, hi, args):
    energy = round(min(1.0, max(0.0, (res["mean_rms"] - lo) / (hi - lo + 1e-9))), 3)
    genre, era, moods = tags_for(t, res, energy, args)
    calm = res["stepsPerBeat"] == 2 and res["bpm"] <= CALM_MAX_BPM and energy < 0.3 and (genre in ("rap-us", "rap-fr") or "detente" in moods)
    return {
        "id": t["id"],
        "title": t.get("title_short") or t["title"],
        "artist": t["artist"]["name"],
        "cover": (t.get("album") or {}).get("cover_medium", ""),
        "file": f"audio/tracks/{t['id']}.mp3",
        "duration": round(res["duration"], 3),
        "bpm": round(res["bpm"], 1),
        "stepsPerBeat": res["stepsPerBeat"],
        "beats": res["beats"],
        "downbeats": res["downbeats"],
        "hookStart": res["hookStart"],
        "energy": energy,
        "calm": bool(calm),
        "genre": genre,
        "era": era,
        "moods": moods,
    }


def append_to_catalog(entries, dry):
    cat = json.loads(CATALOG.read_text())
    have = {t["id"] for t in cat["tracks"]}
    new = [e for e in entries if e["id"] not in have]
    if dry or not new:
        return new
    shutil.copyfile(CATALOG, CACHE / "catalog.before_import.json")
    TRACKS_DIR.mkdir(parents=True, exist_ok=True)
    for e in new:
        shutil.copyfile(PREVIEWS / f"{e['id']}.mp3", TRACKS_DIR / f"{e['id']}.mp3")
    cat["tracks"].extend(new)
    cat["generatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    CATALOG.write_text(json.dumps(cat, ensure_ascii=False, indent=1))
    return new


def remember(entries, source):
    old = json.loads(IMPORTED.read_text()) if IMPORTED.exists() else []
    ids = {e["entry"]["id"] for e in old}
    old.extend({"source": source, "entry": e} for e in entries if e["id"] not in ids)
    IMPORTED.write_text(json.dumps(old, ensure_ascii=False))


def reapply(dry):
    if not IMPORTED.exists():
        sys.exit("nothing in cache/imported.json")
    entries = [x["entry"] for x in json.loads(IMPORTED.read_text())]
    entries = [e for e in entries if (PREVIEWS / f"{e['id']}.mp3").exists()]
    new = append_to_catalog(entries, dry)
    print(f"re-appended {len(new)} imported tracks")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("ref", nargs="?", help="Deezer playlist/album/artist URL or playlist id")
    ap.add_argument("--limit", type=int, default=30, help="max tracks analysed")
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--checkpoint", default="final0")
    ap.add_argument("--genre", choices=sorted(GENRES))
    ap.add_argument("--era", choices=["90s", "2000s", "2010s", "2020s"])
    ap.add_argument("--moods", type=lambda s: [m for m in s.split(",") if m in MOODS])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--reapply", action="store_true")
    ap.add_argument("--keep-rejected", action="store_true")
    args = ap.parse_args()
    if args.reapply:
        return reapply(args.dry_run)
    if not args.ref:
        ap.error("ref required (or --reapply)")

    kind, ref_id = parse_ref(args.ref)
    title, data = fetch_list(kind, ref_id, args.limit)
    print(f"{kind} {ref_id}: {title} ({len(data)} tracks)")
    seen, todo = set(), []
    for t in data:
        if not t or t["id"] in seen or not t.get("readable", True) or not t.get("preview"):
            continue
        if BAD_VERSION.search(t.get("title", "")) or PROFANE.search(t.get("title", "")):
            continue
        seen.add(t["id"])
        todo.append(t)
    todo = todo[: args.limit]

    import librosa
    from beat_this.inference import Audio2Beats

    a2b = Audio2Beats(checkpoint_path=args.checkpoint, device=args.device, dbn=False)
    raw_path = CACHE / "raw_beats.json"
    raws = json.loads(raw_path.read_text()) if raw_path.exists() else {}
    lo, hi = rms_range()
    entries, rejected = [], []
    for i, t in enumerate(todo):
        name = f"{t['artist']['name']} - {t['title']}"
        try:
            t = track_details(t)
            p = download(t)
            key = str(t["id"])
            if key not in raws:
                y, _ = librosa.load(str(p), sr=SR, mono=True)
                b, d = a2b(y, SR)
                raws[key] = {"beats": [float(x) for x in b], "downbeats": [float(x) for x in d]}
            res = analyse_one(raws[key], str(p))
        except Exception as e:  # noqa: BLE001
            res = {"ok": False, "reason": f"error: {e}"}
        if res.get("ok"):
            e = to_entry(t, res, lo, hi, args)
            entries.append(e)
            print(f"[{i + 1}/{len(todo)}] OK  {e['bpm']:5.1f} x{e['stepsPerBeat']} e={e['energy']:.2f} {e['genre']:>7} {name}")
        else:
            rejected.append((name, res.get("reason")))
            print(f"[{i + 1}/{len(todo)}] --  {name}: {res.get('reason')}")
    raw_path.write_text(json.dumps(raws))
    new = append_to_catalog(entries, args.dry_run)
    if not args.dry_run:
        remember(entries, f"{kind}/{ref_id}")
    print(f"{len(entries)}/{len(todo)} usable, {len(new)} {'would be ' if args.dry_run else ''}appended to catalog.json")
    if args.keep_rejected and rejected:
        print("rejected:", *[f"  {n}: {r}" for n, r in rejected], sep="\n")
    if new and not args.dry_run:
        print("next: .venv/bin/python validate.py --no-clicks   (or without --no-clicks to listen to the click tracks)")


if __name__ == "__main__":
    main()
