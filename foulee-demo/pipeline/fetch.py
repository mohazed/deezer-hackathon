"""Fetch US hip-hop/rap candidates from the public Deezer API and download their 30 s previews.

Sources: exact artist+title searches for famous tracks (SEEDS, tag "seed"/"seed2") plus a few
US rap playlists (tag "us"). Known non-US artists are dropped.
Output: cache/candidates.json + cache/previews/<id>.mp3
Usage:  .venv/bin/python fetch.py [--max 260]
        .venv/bin/python fetch.py --enrich-only   # refresh bpm/rank of cache/candidates.json
"""
import argparse
import json
import re
import threading
import time
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"
PREVIEWS = CACHE / "previews"
API = "https://api.deezer.com"

# Must-have / requested classics (tag "seed"), then extra famous tracks to fill ranges (tag "seed2").
SEEDS = [
    ("Drake", "NOKIA"),
    ("Eminem", "Lose Yourself"), ("Eminem", "Without Me"), ("Eminem", "The Real Slim Shady"),
    ("50 Cent", "In Da Club"),
    ("Dr. Dre", "Still D.R.E."), ("Dr. Dre", "Nuthin' but a 'G' Thang"),
    ("2Pac", "California Love"),
    ("The Notorious B.I.G.", "Juicy"), ("The Notorious B.I.G.", "Hypnotize"),
    ("The Notorious B.I.G.", "Mo Money Mo Problems"),
    ("Coolio", "Gangsta's Paradise"),
    ("Wu-Tang Clan", "C.R.E.A.M."),
    ("Outkast", "Ms. Jackson"), ("Outkast", "ATLiens"),
    ("Jay-Z", "Empire State of Mind"), ("Jay-Z", "99 Problems"),
    ("Kanye West", "Gold Digger"), ("Kanye West", "Stronger"), ("Kanye West", "POWER"),
    ("Kendrick Lamar", "HUMBLE."), ("Kendrick Lamar", "Money Trees"), ("Kendrick Lamar", "Alright"),
    ("Drake", "God's Plan"), ("Drake", "Hotline Bling"), ("Drake", "Started From the Bottom"),
    ("Travis Scott", "SICKO MODE"),
    ("Fugees", "Ready or Not"),
    ("6lack", "Ex Calling"),
    ("Ja Rule", "Wonderful"),
]
SEEDS2 = [
    ("Eminem", "Mockingbird"), ("21 Savage", "Rap Saved Me"), ("Post Malone", "Candy Paint"),
    ("Dr. Dre", "The Watcher"), ("D Smoke", "Gaspar Yanga"),
    ("Warren G", "Regulate"), ("Snoop Dogg", "Gin and Juice"), ("Snoop Dogg", "Drop It Like It's Hot"),
    ("Nas", "N.Y. State of Mind"), ("Mobb Deep", "Shook Ones, Pt. II"),
    ("The Notorious B.I.G.", "Big Poppa"), ("Lil Wayne", "Lollipop"),
    ("Post Malone", "rockstar"), ("Future", "Mask Off"), ("Lil Uzi Vert", "XO Tour Llif3"),
    ("Migos", "Bad and Boujee"), ("Drake", "Laugh Now Cry Later"), ("Travis Scott", "goosebumps"),
    ("Kendrick Lamar", "Swimming Pools"), ("J. Cole", "No Role Modelz"), ("A$AP Rocky", "F**kin' Problems"),
    ("Nelly", "Hot In Herre"), ("Missy Elliott", "Get Ur Freak On"), ("Mase", "Feel So Good"),
    ("DMX", "X Gon' Give It To Ya"), ("Kendrick Lamar", "DNA."), ("Kanye West", "Flashing Lights"),
    ("Drake", "Passionfruit"), ("Mac Miller", "Self Care"), ("Juice WRLD", "Lucid Dreams"),
]

# (query, tracks per playlist, playlists to take) -- US rap only
PLAYLIST_QUERIES = [
    ("rap us", 40, 2),
    ("hip hop classics", 40, 1),
    ("old school hip hop", 30, 1),
    ("rap 90s", 40, 1),
    ("west coast rap", 30, 1),
    ("chill rap", 30, 1),
]

# artists seen in the US playlists who are not American rappers (or not rap)
NON_US_ARTISTS = {
    "stormzy", "dave", "central cee", "aya nakamura", "theodora", "tlc", "usher", "otaku", "mood.",
    "a girl and a cat", "[bsd.u]", "lofi waiter", "idealism", "potsu", "altair blake", "sleepy tom",
    "monty datta", "hocus pocus", "kalash", "ninho", "jul", "sdm", "kaaris", "pnl", "booba", "niska",
    "tiakola", "sch", "la fouine", "tovaritch", "shay", "keblack", "le crime", "baby neelou", "rémy",
    "damso", "vacra", "sadek", "shierro", "kina", "drake & future feat. young thug" ,
}


class Throttle:
    """At most `rate` requests per second across threads."""

    def __init__(self, rate=8.0):
        self.min_dt = 1.0 / rate
        self.lock = threading.Lock()
        self.last = 0.0

    def wait(self):
        with self.lock:
            now = time.monotonic()
            dt = self.last + self.min_dt - now
            if dt > 0:
                time.sleep(dt)
            self.last = time.monotonic()


throttle = Throttle(8.0)
session = requests.Session()
session.headers["User-Agent"] = "foulee-demo/0.1"


def get(url, **params):
    for attempt in range(4):
        throttle.wait()
        try:
            r = session.get(url, params=params, timeout=15)
            r.raise_for_status()
            data = r.json()
            if isinstance(data, dict) and "error" in data:
                time.sleep(1.5 * (attempt + 1))  # quota error -> back off
                continue
            return data
        except Exception as e:  # noqa: BLE001
            print("  retry", url, e)
            time.sleep(1.0 * (attempt + 1))
    return None


def norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower().replace("&", "and"))


BAD_VERSION = re.compile(r"\b(remix|live|instrumental|karaoke|acapella|a cappella|sped up|slowed|cover|tribute)\b", re.I)


def find_seed(artist, title):
    res = get(f"{API}/search", q=f'artist:"{artist}" track:"{title}"', limit=25)
    data = (res or {}).get("data", [])
    if not data:  # the advanced syntax sometimes returns nothing; fall back to a plain query
        data = (get(f"{API}/search", q=f"{artist} {title}", limit=25) or {}).get("data", [])
    hits = []
    for t in data:
        if not t.get("preview") or BAD_VERSION.search(t["title"]) or BAD_VERSION.search(t.get("album", {}).get("title", "")):
            continue
        if norm(artist) not in norm(t["artist"]["name"]):
            continue
        tt = norm(t.get("title_short") or t["title"])
        if not tt.startswith(norm(title)[: max(4, len(norm(title)) - 2)]):
            continue
        hits.append(t)
    if not hits:
        return None
    exact = [t for t in hits if norm(t.get("title_short") or t["title"]) == norm(title)]
    return max(exact or hits, key=lambda t: t.get("rank", 0))


def add(cands, t, tag):
    if not t or not t.get("preview") or not t.get("readable", True):
        return False
    if t["artist"]["name"].lower() in NON_US_ARTISTS:
        return False
    tid = t["id"]
    key = (norm(t["artist"]["name"]), norm(t.get("title_short") or t["title"]))
    if tid in cands or any((norm(c["artist"]), norm(c["title"])) == key for c in cands.values()):
        return False
    cands[tid] = {
        "id": tid,
        "title": t.get("title_short") or t["title"],
        "artist": t["artist"]["name"],
        "cover": (t.get("album") or {}).get("cover_medium", ""),
        "preview": t["preview"],
        "tag": tag,
    }
    return True


def collect(max_n):
    cands = {}
    missing = []
    for tag, seeds in (("seed", SEEDS), ("seed2", SEEDS2)):
        for artist, title in seeds:
            t = find_seed(artist, title)
            if t is None:
                missing.append(f"{artist} - {title}")
                print("  NOT FOUND:", artist, "-", title)
            else:
                add(cands, t, tag)
    print("seeds:", len(cands))
    for q, ntracks, nplay in PLAYLIST_QUERIES:
        res = get(f"{API}/search/playlist", q=q, limit=nplay)
        for pl in (res or {}).get("data", [])[:nplay]:
            tr = get(f"{API}/playlist/{pl['id']}/tracks", limit=ntracks)
            n = sum(add(cands, t, "us") for t in (tr or {}).get("data", []))
            print(f"  {q!r} -> {pl['title']!r}: +{n}")
    (CACHE / "missing_seeds.json").write_text(json.dumps(missing, indent=1))
    return list(cands.values())[:max_n]


def enrich_bpm(cands):
    for i, c in enumerate(cands):
        d = get(f"{API}/track/{c['id']}")
        c["deezer_bpm"] = float((d or {}).get("bpm") or 0)
        c["rank"] = int((d or {}).get("rank") or 0)
        if d and d.get("preview"):
            c["preview"] = d["preview"]  # fresh URL
        if i % 25 == 0:
            print(f"  bpm {i}/{len(cands)}")


def download(cands):
    PREVIEWS.mkdir(parents=True, exist_ok=True)
    ok = []
    for c in cands:
        p = PREVIEWS / f"{c['id']}.mp3"
        if not (p.exists() and p.stat().st_size > 50_000):
            throttle.wait()
            try:
                r = session.get(c["preview"], timeout=30)
                r.raise_for_status()
                p.write_bytes(r.content)
            except Exception as e:  # noqa: BLE001
                print("  download failed", c["id"], e)
                continue
        ok.append(c)
    return ok


def plausible(b, tag):
    # skip playlist tracks whose (known) Deezer bpm can't be 70-100 (half-time) or 120-200 (full-time)
    return tag.startswith("seed") or b == 0 or 67 <= b <= 103 or 117 <= b <= 206


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int, default=260)
    ap.add_argument("--enrich-only", action="store_true")
    args = ap.parse_args()
    CACHE.mkdir(exist_ok=True)
    if args.enrich_only:
        cands = json.loads((CACHE / "candidates.json").read_text())
        enrich_bpm(cands)
        (CACHE / "candidates.json").write_text(json.dumps(cands, ensure_ascii=False, indent=1))
        return
    cands = collect(args.max)
    print("candidates:", len(cands))
    enrich_bpm(cands)
    n0 = len(cands)
    cands = [c for c in cands if plausible(c["deezer_bpm"], c["tag"])]
    print(f"bpm prefilter: {n0} -> {len(cands)}")
    cands = download(cands)
    (CACHE / "candidates.json").write_text(json.dumps(cands, ensure_ascii=False, indent=1))
    print("downloaded:", len(cands))


if __name__ == "__main__":
    main()
