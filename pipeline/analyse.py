"""Beat/downbeat analysis of the cached previews with beat_this, plus hook + energy features.

Input:  cache/candidates.json, cache/previews/<id>.mp3
Output: cache/analysis.json  (one entry per candidate, `ok` + `reason`)
Usage:  .venv/bin/python analyse.py [--device cpu|mps]
Tempo: 135-205 raw BPM is halved to 70-100 (stepsPerBeat 2); 120-135 stays full-time (stepsPerBeat 1);
60-69.5 raw (beat_this on half tempo) is doubled to 120-139 full-time.
"""
import argparse
import json
import time
import warnings
from pathlib import Path

import librosa
import numpy as np

warnings.filterwarnings("ignore")

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"
SR = 22050
HOP = 512

BPM_MIN, BPM_MAX = 69.5, 100.5        # half-time: 2 steps per beat
FT_MIN, FT_MAX = 119.5, 200.5          # full-time: 1 step per beat (only tempos that can't be halved into 70-100)
MAX_IOI_DEV = 0.10      # every beat interval within ±10 % of the median
MAX_CV = 0.045          # std/median of beat intervals
MIN_DOWNBEATS = 8
MIN_PHASE_AGREE = 0.6   # fraction of beat_this downbeats that agree with the chosen bar phase


def kick_envelope(y):
    S = np.abs(librosa.stft(y, n_fft=2048, hop_length=HOP))
    freqs = librosa.fft_frequencies(sr=SR, n_fft=2048)
    low = S[freqs < 150].sum(axis=0)
    env = np.maximum(0, np.diff(low, prepend=low[0]))
    return env / (env.max() + 1e-9)


def sample_env(env, times, win=0.035):
    out = []
    for t in times:
        a = max(0, librosa.time_to_frames(t - win, sr=SR, hop_length=HOP))
        b = librosa.time_to_frames(t + win, sr=SR, hop_length=HOP) + 1
        out.append(env[a:b].max() if b > a and a < len(env) else 0.0)
    return np.array(out)


def snap_indices(beats, downbeats, tol=0.07):
    idx = []
    for d in downbeats:
        i = int(np.argmin(np.abs(beats - d)))
        if abs(beats[i] - d) <= tol:
            idx.append(i)
    return np.array(sorted(set(idx)), dtype=int)


def trim_edges(beats, max_trim=3):
    """Drop up to `max_trim` beats at each end whose interval is off (fade-in/out misdetections)."""
    for _ in range(max_trim):
        if len(beats) < 10:
            break
        med = np.median(np.diff(beats))
        if abs((beats[1] - beats[0]) / med - 1) > MAX_IOI_DEV:
            beats = beats[1:]
        if abs((beats[-1] - beats[-2]) / med - 1) > MAX_IOI_DEV:
            beats = beats[:-1]
    return beats


def refine(beats, half=4):
    """Sub-frame beat times: local linear fit over +-`half` beats (beat_this is quantised to 20 ms)."""
    n = len(beats)
    out = np.empty(n)
    idx = np.arange(n)
    for i in range(n):
        a, b = max(0, i - half), min(n, i + half + 1)
        k, c = np.polyfit(idx[a:b], beats[a:b], 1)
        out[i] = k * i + c
    return out


def analyse_one(raw, path):
    y, _ = librosa.load(path, sr=SR, mono=True)
    duration = len(y) / SR
    beats = np.asarray(raw["beats"], dtype=float)
    downbeats = np.asarray(raw["downbeats"], dtype=float)
    res = {"duration": round(duration, 3), "raw_beats": len(beats)}
    if len(beats) < 16:
        return {**res, "ok": False, "reason": "too few beats"}

    raw_bpm = 60.0 / np.median(np.diff(beats))
    res["raw_bpm"] = round(float(raw_bpm), 2)
    db_idx = snap_indices(beats, downbeats)
    env = kick_envelope(y)

    halved = False
    if 135 <= raw_bpm <= 205:
        # double time: keep every other beat, on the parity most downbeats sit on
        if len(db_idx):
            p = int(np.bincount(db_idx % 2, minlength=2).argmax())
        else:
            k = sample_env(env, beats)
            p = int(k[1::2].mean() > k[0::2].mean())
        beats = beats[p::2]
        db_idx = (db_idx[db_idx % 2 == p] - p) // 2
        halved = True
    res["halved"] = halved
    doubled = False
    if 59.75 <= raw_bpm < BPM_MIN:
        # beat_this locked onto half tempo of a ~120-139 BPM track: add the in-between beats (full-time)
        mids = (beats[:-1] + beats[1:]) / 2
        fast = np.empty(len(beats) + len(mids))
        fast[0::2], fast[1::2] = beats, mids
        beats, db_idx = fast, db_idx * 2
        doubled = True
    res["doubled"] = doubled
    beats_before = beats
    beats = trim_edges(beats)
    if len(beats) != len(beats_before):  # re-index downbeats on the trimmed grid
        off = int(np.argmin(np.abs(beats_before - beats[0])))
        db_idx = db_idx[(db_idx >= off) & (db_idx < off + len(beats))] - off
    res["trimmed"] = int(len(beats_before) - len(beats))

    ioi = np.diff(beats)
    med = float(np.median(ioi))
    bpm = 60.0 / med
    res["bpm"] = round(bpm, 2)
    if BPM_MIN <= bpm <= BPM_MAX:
        res["stepsPerBeat"] = 2
    elif FT_MIN <= bpm <= FT_MAX and not halved:
        res["stepsPerBeat"] = 1  # e.g. 120-135 BPM: keep every beat, pace = bpm
    else:
        return {**res, "ok": False, "reason": f"bpm {bpm:.1f} out of range"}
    dev = np.abs(ioi / med - 1)
    cv = float(np.std(ioi) / med)
    res["cv"] = round(cv, 4)
    res["max_dev"] = round(float(dev.max()), 3)
    if dev.max() > MAX_IOI_DEV or cv > MAX_CV:
        return {**res, "ok": False, "reason": f"unstable beats cv={cv:.3f} maxdev={dev.max():.2f}"}

    # bar phase (4/4): vote with beat_this downbeats; tie-break with kick energy
    votes = np.bincount(db_idx % 4, minlength=4).astype(float)
    k = sample_env(env, beats)
    kick_by_phase = np.array([k[ph::4].mean() if len(k[ph::4]) else 0 for ph in range(4)])
    if votes.sum() == 0:
        phase = int(kick_by_phase.argmax())
        agree = 0.0
    else:
        top = np.sort(votes)[::-1]
        if top[0] >= 1.5 * top[1]:
            phase = int(votes.argmax())
        else:  # two phases competing (e.g. half-bar downbeats after halving)
            cand = [ph for ph in range(4) if votes[ph] >= top[0] / 1.5]
            phase = max(cand, key=lambda ph: kick_by_phase[ph])
        agree = float(votes[phase] / votes.sum())
    res["phase_agree"] = round(agree, 2)
    if votes.sum() and agree < MIN_PHASE_AGREE and not halved:
        return {**res, "ok": False, "reason": f"downbeat phase unclear ({agree:.2f})"}

    beats = refine(beats)
    # the local fit can push an edge beat slightly outside the clip: drop it, keep the bar phase
    n_lead = int(np.sum(beats < 0.0))
    beats = beats[(beats >= 0.0) & (beats < duration - 0.01)]
    phase = (phase - n_lead) % 4
    k_slope = np.polyfit(np.arange(len(beats)), beats, 1)[0]
    bpm = 60.0 / k_slope  # regression tempo; agrees with the median interval to well under 2 %
    res["bpm_median"] = res["bpm"]
    res["bpm"] = round(bpm, 2)
    lo, hi = (BPM_MIN, BPM_MAX) if res["stepsPerBeat"] == 2 else (FT_MIN, FT_MAX)
    if not lo <= bpm <= hi:
        return {**res, "ok": False, "reason": f"refined bpm {bpm:.2f} out of range"}
    med = float(k_slope)
    down_idx = np.arange(phase, len(beats), 4)
    downs = beats[down_idx]
    res["n_downbeats"] = int(len(downs))
    if len(downs) < MIN_DOWNBEATS:
        return {**res, "ok": False, "reason": f"only {len(downs)} downbeats"}

    # RMS features
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=HOP)[0]
    rms_t = librosa.frames_to_time(np.arange(len(rms)), sr=SR, hop_length=HOP)
    bar = 4 * med
    best, hook = -1.0, None
    for i, d in enumerate(downs):
        end = downs[i + 4] if i + 4 < len(downs) else d + 4 * bar
        if d < 3.0 or end > duration:
            continue
        m = rms[(rms_t >= d) & (rms_t < end)].mean()
        if m > best:
            best, hook = float(m), float(d)
    if hook is None:
        return {**res, "ok": False, "reason": "no hook window"}

    # loudness of the music, ignoring the preview fade-in/out
    core = rms[(rms_t > 1.5) & (rms_t < duration - 1.5)]
    res.update(
        ok=True,
        reason="",
        beats=[round(float(b), 3) for b in beats],
        downbeats=[round(float(d), 3) for d in downs],
        hookStart=round(hook, 3),
        hook_rms=round(best, 5),
        mean_rms=round(float(core.mean()), 5),
        onset_rate=round(float(len(librosa.onset.onset_detect(y=y, sr=SR)) / duration), 3),
    )
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--device", default="cpu")
    ap.add_argument("--checkpoint", default="final0")
    args = ap.parse_args()
    from beat_this.inference import Audio2Beats

    a2b = Audio2Beats(checkpoint_path=args.checkpoint, device=args.device, dbn=False)
    cands = json.loads((CACHE / "candidates.json").read_text())
    raw_path = CACHE / "raw_beats.json"  # beat_this output cache (the slow part)
    raws = json.loads(raw_path.read_text()) if raw_path.exists() else {}
    out_path = CACHE / "analysis.json"
    done = {}
    t0 = time.time()
    for i, c in enumerate(cands):
        key = str(c["id"])
        p = CACHE / "previews" / f"{c['id']}.mp3"
        if not p.exists():
            continue
        try:
            if key not in raws:
                y, _ = librosa.load(str(p), sr=SR, mono=True)
                b, d = a2b(y, SR)
                raws[key] = {"beats": [float(x) for x in b], "downbeats": [float(x) for x in d]}
                if i % 10 == 0:
                    raw_path.write_text(json.dumps(raws))
            r = analyse_one(raws[key], str(p))
        except Exception as e:  # noqa: BLE001
            r = {"ok": False, "reason": f"error: {e}"}
        done[key] = {**c, **r}
        tag = f"{r.get('bpm', '?')} bpm" if r.get("ok") else r.get("reason")
        print(f"[{i + 1}/{len(cands)}] {c['artist']} - {c['title']}: {tag}", flush=True)
    raw_path.write_text(json.dumps(raws))
    out_path.write_text(json.dumps(done, ensure_ascii=False))
    ok = sum(1 for v in done.values() if v.get("ok"))
    print(f"done in {time.time() - t0:.0f}s: {ok}/{len(done)} usable")


if __name__ == "__main__":
    main()
