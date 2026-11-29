"""Validate web/public/catalog.json and render click tracks for listening checks.

Writes checks/<id>_click.mp3: the preview with a click on every beat
(high, louder click on downbeats, extra burst at hookStart).
Usage: .venv/bin/python validate.py [--no-clicks]
"""
import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
WEB = HERE.parent / "web" / "public"
CHECKS = HERE / "checks"
RANGES = [(70, 75), (76, 80), (81, 85), (86, 90), (91, 95), (96, 100)]
KEYS = {"id", "title", "artist", "cover", "file", "duration", "bpm", "stepsPerBeat", "beats", "downbeats", "hookStart", "energy", "calm",
        "genre", "era", "moods"}
GENRES = {"rap-us", "rap-fr", "rnb", "pop", "electro", "rock"}
ERAS = {"90s", "2000s", "2010s", "2020s"}
MOODS = {"motivation", "energie", "detente", "focus", "fun"}


def check_track(t):
    errs = []
    if set(t) != KEYS:
        errs.append(f"keys mismatch: {set(t) ^ KEYS}")
    f = WEB / t["file"]
    if not f.exists() or f.stat().st_size < 50_000:
        errs.append(f"missing file {f}")
    b = np.array(t["beats"])
    d = np.array(t["downbeats"])
    if not np.all(np.diff(b) > 0):
        errs.append("beats not strictly increasing")
    if not np.all(np.diff(d) > 0):
        errs.append("downbeats not strictly increasing")
    if b.min() < 0 or b.max() > t["duration"]:
        errs.append("beat outside clip")
    ioi = np.diff(b)
    for name, v in (("median", np.median(ioi)), ("mean", ioi.mean())):
        bpm_i = 60 / v
        if abs(bpm_i - t["bpm"]) / t["bpm"] > 0.02:
            errs.append(f"bpm {t['bpm']} vs {name} interval bpm {bpm_i:.2f}")
    if not set(np.round(d, 3)).issubset(set(np.round(b, 3))):
        errs.append("downbeat not in beats")
    if len(d) < 8:
        errs.append(f"only {len(d)} downbeats")
    if t["hookStart"] not in t["downbeats"]:
        errs.append("hookStart not a downbeat")
    bar = 240 / t["bpm"]
    if not (3.0 <= t["hookStart"] <= t["duration"] - 4 * bar + 0.05):
        errs.append(f"hookStart {t['hookStart']} outside [3, duration-4 bars]")
    if not 0 <= t["energy"] <= 1:
        errs.append("energy out of 0-1")
    spb = t.get("stepsPerBeat")
    if spb == 2 and not 69.5 <= t["bpm"] <= 100.5:
        errs.append("half-time track (stepsPerBeat 2) bpm out of 70-100")
    elif spb == 1 and not 119.5 <= t["bpm"] <= 200.5:
        errs.append("full-time track (stepsPerBeat 1) bpm out of 120-200")
    elif spb not in (1, 2):
        errs.append(f"bad stepsPerBeat {spb}")
    if not 120 <= t["bpm"] * (spb or 0) <= 201:
        errs.append(f"pace bpm*stepsPerBeat = {t['bpm'] * (spb or 0):.0f} outside the 120-200 spm slider")
    if t.get("genre") not in GENRES:
        errs.append(f"bad genre {t.get('genre')}")
    if t.get("era") not in ERAS:
        errs.append(f"bad era {t.get('era')}")
    moods = t.get("moods")
    if not isinstance(moods, list) or not moods or not set(moods) <= MOODS:
        errs.append(f"bad moods {moods}")
    if t["calm"] and (spb != 2 or t["bpm"] > 82.05):
        errs.append("calm track must be half-time at <= 82 BPM")
    return errs


def click_track(t):
    y, sr = librosa.load(WEB / t["file"], sr=44100, mono=True)
    beats = [x for x in t["beats"] if x not in set(t["downbeats"])]
    c = librosa.clicks(times=beats, sr=sr, click_freq=1500, click_duration=0.04, length=len(y)) * 0.35
    c += librosa.clicks(times=t["downbeats"], sr=sr, click_freq=3000, click_duration=0.06, length=len(y)) * 0.8
    c += librosa.clicks(times=[t["hookStart"]], sr=sr, click_freq=800, click_duration=0.25, length=len(y)) * 0.8
    mix = 0.7 * y + c
    mix /= max(1.0, np.abs(mix).max())
    CHECKS.mkdir(exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
        sf.write(tmp.name, mix, sr)
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", tmp.name, "-b:a", "128k", str(CHECKS / f"{t['id']}_click.mp3")],
            check=True,
        )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-clicks", action="store_true")
    args = ap.parse_args()
    cat = json.loads((WEB / "catalog.json").read_text())
    tracks = cat["tracks"]
    problems = 0
    ids = [t["id"] for t in tracks]
    if len(set(ids)) != len(ids):
        print("duplicate ids"); problems += 1
    for t in tracks:
        errs = check_track(t)
        status = "OK " if not errs else "ERR"
        print(f"{status} {t['bpm']:5.1f} x{t['stepsPerBeat']} {t['artist']} - {t['title']}" + ("".join(f"\n     {e}" for e in errs)))
        problems += len(errs)
        if not args.no_clicks:
            click_track(t)
    for lo, hi in RANGES:
        n = sum(1 for t in tracks if t["stepsPerBeat"] == 2 and lo <= round(t["bpm"]) <= hi)
        if n < 2:
            print(f"WARN range {lo}-{hi} has only {n} tracks")
    n_full = sum(1 for t in tracks if t["stepsPerBeat"] == 1)
    print(f"full-time tracks (1 step/beat): {n_full}")
    from collections import Counter
    print("genres:", dict(Counter(t["genre"] for t in tracks)), "eras:", dict(Counter(t["era"] for t in tracks)))
    n_calm = sum(t["calm"] for t in tracks)
    print(f"{len(tracks)} tracks, {n_calm} calm, {problems} problems")
    on_disk = {int(p.stem) for p in (WEB / "audio" / "tracks").glob("*.mp3")}
    if on_disk != set(ids):
        print("WARN audio/tracks differs from catalog:", on_disk ^ set(ids))
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
