"""Pick the final catalog from cache/analysis.json and write the web catalog.

Revision 2: ~22 US-rap tracks (ranges, must-haves). Revision 3: + the hand-picked style tracks
(tags.STYLE_PICKS: R&B, pop, electro, rock, calm) and genre/era/moods tags on every track.

Output: ../web/public/catalog.json + ../web/public/audio/tracks/<id>.mp3 (stale mp3s deleted)
Usage:  .venv/bin/python select_tracks.py [--n 22] [--exclude id,id]
"""
import argparse
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

from tags import EXISTING_TAGS, STYLE_PICKS, seed_tags

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"
WEB = HERE.parent / "web" / "public"
TRACKS_DIR = WEB / "audio" / "tracks"

FULL = "full-time"
RANGES = [(70, 75), (76, 80), (81, 85), (86, 90), (91, 95), (96, 100), FULL]
# extras beyond 2 per range: typical running cadence first
EXTRA_PRIORITY = [(86, 90), (81, 85), (91, 95), (76, 80), (96, 100), (70, 75), FULL]
MUST_HAVE = [("drake", "nokia")]
MAX_PER_ARTIST = 3
N_CALM = 6
CALM_MAX_BPM = 82.0

# Playlist tracks (tag "us") are only used when the artist is a known US rapper.
US_RAP_ARTISTS = {
    "21 savage", "2pac", "50 cent", "6lack", "a tribe called quest", "big daddy kane", "big l",
    "busta rhymes", "cypress hill", "dmx", "dababy", "dr. dre", "drake", "dram", "epmd", "eminem",
    "geto boys", "group home", "ice cube", "j. cole", "jid", "jim jones", "lil skies", "m.o.p.",
    "method man", "mobb deep", "nas", "nelly", "outkast", "raekwon", "rakim", "run-dmc", "russ",
    "snoop dogg", "tha dogg pound", "the beatnuts", "the roots", "wiz khalifa", "wu-tang clan", "yg",
    "d smoke", "ms. lauryn hill", "kendrick lamar", "jay-z", "jay z", "kanye west", "travis scott",
    "the notorious b.i.g.", "post malone", "future", "migos", "lil wayne", "ja rule", "fugees",
}
# not stage-friendly titles for a live demo (substring, lowercase)
EXCLUDE_TITLES = ["nigga", "n*gga", "fucking", "bitch"]


def bucket(t):
    if t.get("stepsPerBeat") == 1:
        return FULL
    b = round(t["bpm"])
    for r in RANGES[:-1]:
        if r[0] <= b <= r[1]:
            return r
    return None


def label(r):
    return "120+ (1 step/beat)" if r == FULL else f"{r[0]}-{r[1]}"


def score(t):
    """Higher is better: fame first (Deezer rank 0..1e6 + seed bonus), then beat quality."""
    s = min(t.get("rank", 0), 1_000_000) / 1_000_000
    s += {"seed": 0.5, "seed2": 0.15}.get(t["tag"], 0)
    s -= 8 * max(0.0, t["cv"] - 0.012)            # unsteady grid
    s -= 0.1 * (1 - t.get("phase_agree", 1))      # unclear downbeats
    s -= 0.05 if t.get("halved") else 0           # bar phase partly guessed
    r = bucket(t)
    if r not in (None, FULL) and min(t["bpm"] - (r[0] - 0.5), (r[1] + 0.5) - t["bpm"]) < 0.6:
        s -= 0.15                                 # tempo on a range edge
    return s


def eligible(t, exclude):
    if not t.get("ok") or bucket(t) is None or t["id"] in exclude:
        return False
    if any(x in t["title"].lower() for x in EXCLUDE_TITLES):
        return False
    return t["tag"].startswith("seed") or t["artist"].lower() in US_RAP_ARTISTS


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=22)
    ap.add_argument("--exclude", default="", help="comma-separated Deezer ids to skip")
    ap.add_argument("--no-styles", action="store_true", help="Revision 2 catalog only (US rap)")
    args = ap.parse_args()
    exclude = {int(x) for x in args.exclude.split(",") if x.strip()}

    data = json.loads((CACHE / "analysis.json").read_text())
    pool = sorted([t for t in data.values() if eligible(t, exclude)], key=score, reverse=True)
    chosen = []

    def free(t):
        return t not in chosen and sum(c["artist"].lower() == t["artist"].lower() for c in chosen) < MAX_PER_ARTIST

    def in_range(r):
        return [c for c in chosen if bucket(c) == r]

    # 1. must-haves
    for artist, title in MUST_HAVE:
        hit = next((t for t in pool if t["artist"].lower() == artist and t["title"].lower() == title), None)
        if hit:
            chosen.append(hit)
        else:
            reason = next((v.get("reason") for v in data.values() if v["artist"].lower() == artist and v["title"].lower() == title), "not fetched")
            print(f"WARNING: must-have {artist} - {title} unusable: {reason}")

    # 2. at least 2 per range, scarcest range first
    def fill(r, k):
        for t in pool:
            if len(in_range(r)) >= k:
                break
            if bucket(t) == r and free(t):
                chosen.append(t)

    for r in sorted(RANGES, key=lambda r: sum(bucket(t) == r for t in pool)):
        fill(r, 2)

    # 3. calm: make sure there are quiet tracks at <= 82 BPM (famous enough: rank >= 300k)
    quiet = sorted([t for t in pool if t["bpm"] <= CALM_MAX_BPM and t.get("stepsPerBeat") == 2 and t.get("rank", 0) >= 300_000],
                   key=lambda t: t["mean_rms"])
    for t in quiet[:N_CALM]:
        if len(chosen) < args.n and free(t):
            chosen.append(t)

    # 4. extras up to n
    level = 3
    while len(chosen) < args.n and level < 8:
        for r in EXTRA_PRIORITY:
            if len(chosen) < args.n:
                fill(r, level)
        level += 1

    # 5. Revision 3: style tracks (not counted in --n)
    if not args.no_styles:
        styles = [t for t in data.values() if t.get("tag") == "style" and t.get("ok") and t["id"] not in exclude]
        for artist, title in STYLE_PICKS:
            hit = next((t for t in styles if seed_tags(t["artist"], t["title"]) == seed_tags(artist, title)
                        and artist.lower() in t["artist"].lower() and t not in chosen), None)
            if hit:
                chosen.append(hit)
            else:
                print(f"WARNING: style pick {artist} - {title} unusable/not fetched")

    # tags on every track
    for t in chosen:
        tags = EXISTING_TAGS.get(t["id"])
        if tags is None and t.get("genre"):
            tags = (t["genre"], t["era"], t["moods"])
        if tags is None:
            tags = seed_tags(t["artist"], t["title"]) or ("rap-us", "2010s", ["energie"])
            print(f"NOTE: default tags for {t['artist']} - {t['title']}: {tags}")
        t["genre"], t["era"], t["moods"] = tags[0], tags[1], list(tags[2])

    # energy normalised across the final set; calm = lowest energy at bpm <= 82 (half-time)
    lo = min(t["mean_rms"] for t in chosen)
    hi = max(t["mean_rms"] for t in chosen)
    for t in chosen:
        t["energy"] = round((t["mean_rms"] - lo) / (hi - lo + 1e-9), 3)
    # calm candidates: half-time <= 82 BPM, US rap or tagged 'detente' (no Mariah Christmas in récup)
    slow = [t for t in chosen if t["bpm"] <= CALM_MAX_BPM and t["stepsPerBeat"] == 2
            and (t["genre"] == "rap-us" or "detente" in t["moods"])]
    calm_ids = {t["id"] for t in sorted(slow, key=lambda t: t["energy"])[:N_CALM]}

    chosen.sort(key=lambda t: t["bpm"] * t["stepsPerBeat"])
    ids = {t["id"] for t in chosen}
    TRACKS_DIR.mkdir(parents=True, exist_ok=True)
    for old in TRACKS_DIR.glob("*.mp3"):
        if int(old.stem) not in ids:
            old.unlink()
    tracks = []
    for t in chosen:
        shutil.copyfile(CACHE / "previews" / f"{t['id']}.mp3", TRACKS_DIR / f"{t['id']}.mp3")
        tracks.append(
            {
                "id": t["id"],
                "title": t["title"],
                "artist": t["artist"],
                "cover": t["cover"],
                "file": f"audio/tracks/{t['id']}.mp3",
                "duration": round(t["duration"], 3),
                "bpm": round(t["bpm"], 1),
                "stepsPerBeat": t["stepsPerBeat"],
                "beats": t["beats"],
                "downbeats": t["downbeats"],
                "hookStart": t["hookStart"],
                "energy": t["energy"],
                "calm": t["id"] in calm_ids,
                "genre": t["genre"],
                "era": t["era"],
                "moods": t["moods"],
            }
        )
    catalog = {"generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "tracks": tracks}
    (WEB / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=1))
    (CACHE / "selected.json").write_text(json.dumps(sorted(ids)))

    print(f"{'bpm':>6} {'spb':>3} {'calm':>5} {'energy':>6} {'hook':>6} {'rank':>7} {'tag':>5} {'genre':>7} {'era':>5}  artist - title")
    for t, c in zip(tracks, chosen):
        print(f"{t['bpm']:6.1f} {t['stepsPerBeat']:3d} {str(t['calm']):>5} {t['energy']:6.3f} {t['hookStart']:6.2f} "
              f"{c.get('rank', 0):7d} {c['tag']:>5} {t['genre']:>7} {t['era']:>5}  {t['artist']} - {t['title']}")
    for r in RANGES:
        print(f"range {label(r)}: {len(in_range(r))} selected / {sum(bucket(t) == r for t in pool)} usable")


if __name__ == "__main__":
    main()
