"""Render the 10 Foulée coaches (CONTRACT.md Revision 3) to web/public/audio/coaches/<id>/.

Source of truth: voice/coaches/lines.json (coach metadata + every line text).
Outputs:
  web/public/audio/coaches/<id>/<lineId>.mp3   mono 44.1 kHz 64 kbps, trimmed, loudness-matched
  web/public/audio/coaches/<id>/voice.json     same schema as web/public/voice.json
  web/public/coaches.json                      Coach[] (web/src/session/types.ts)

Engines, per coach:
  gradium   default: Gradium hosted TTS (model "default", per-coach voice + temp/padding_bonus from
            lines.json "gradium"), used whenever GRADIUM_API_KEY is set (env or repo-root .env)
  chatterbox  opt-in only (--engine chatterbox), hype-us only: reuses the Chatterbox lines in web/public/audio/voice and
              voice/raw/coaches/chatterbox/hype-us/*.wav (made by --chatterbox)
  kyutai    opt-in only (--engine kyutai): Kyutai TTS 1.6B en_fr (local, moshi-mlx in voice/.venv), one reference voice per coach
            ("kyutai" in lines.json); used for every line already rendered by --kyutai
  say       macOS `say`, one voice + rate per coach (offline fallback when there is no Gradium key)

Usage (stdlib only, any python3 >= 3.9; needs ffmpeg + ffprobe):
  python3 voice/build_coaches.py                    # all coaches with Gradium (key read from ../.env)
  python3 voice/build_coaches.py --only zen,mamie   # some coaches
  python3 voice/build_coaches.py --engine say       # force the offline fallback
  GRADIUM_API_KEY=... python3 voice/build_coaches.py --engine gradium   # everything through Gradium
  python3 voice/build_coaches.py --chatterbox       # render missing hype-us lines with Chatterbox (~50 s/line)
  python3 voice/build_coaches.py --kyutai           # render missing lines with Kyutai first (~10 s/line), then build
  python3 voice/build_coaches.py --coaches-json-only
  python3 voice/build_coaches.py --validate
  python3 voice/build_coaches.py --lines path.json --out-id custom-abc --coach-id zen   # custom coach
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PUBLIC = ROOT / "web" / "public"
LINES_JSON = HERE / "coaches" / "lines.json"
RAW = HERE / "raw" / "coaches"
SHARED_VOICE_JSON = PUBLIC / "voice.json"

RUN_IDS = ["welcome", "countdown_3", "countdown_2", "countdown_1", "countdown_go", "sprint_end",
           "recup_start", "recup_end", "steady", "rhythm_warning", "back_on_beat", "slowing_beat",
           "speeding_beat"]
ALIASES = {"pace_up": "speeding_beat", "pace_down": "slowing_beat"}
SHARED_IDS = ["artist_km5", "friend_cheer"]  # artist / friend voices, same for every coach
GYM_IDS = ["gym_countdown", "gym_set_start", "gym_set_end", "gym_rest_start", "gym_rest_nudge_1",
           "gym_rest_nudge_2", "gym_rest_nudge_3", "gym_rest_10s", "gym_exercise_done",
           "gym_session_done", "gym_pause", "gym_resume"]
CADENCES = list(range(150, 200, 5))
CADENCE_IDS = ["run_target_cadence"] + [f"run_target_cadence_{n}" for n in CADENCES]
SPOKEN_IDS = RUN_IDS + GYM_IDS + CADENCE_IDS               # rendered per coach
ALL_IDS = SPOKEN_IDS + list(ALIASES) + SHARED_IDS          # present in every voice.json
COUNTDOWN_IDS = {"countdown_3", "countdown_2", "countdown_1", "countdown_go"}
COUNTDOWN_MAX = 0.66   # contract: <= 0.7 s, keep a margin
TARGET_RMS_DB = -19.0  # mean volume after normalisation (speech ~ -16 LUFS)
BITRATE = "64k"

TRIM = ("silenceremove=start_periods=1:start_duration=0:start_threshold=-40dB:start_silence=0.02,"
        "areverse,"
        "silenceremove=start_periods=1:start_duration=0:start_threshold=-40dB:start_silence=0.05,"
        "areverse")


def role_of(lid: str) -> str:
    if lid in COUNTDOWN_IDS:
        return "countdown"
    if lid == "artist_km5":
        return "artist"
    if lid == "friend_cheer":
        return "friend"
    return "coach"


def expand_lines(lines: dict, strict: bool = True) -> dict:
    """Expand cadenceTemplate into run_target_cadence_<n>; keeps explicit ids if present."""
    out = {k: v for k, v in lines.items() if k != "cadenceTemplate"}
    tpl = lines.get("cadenceTemplate")
    for n in CADENCES:
        key = f"run_target_cadence_{n}"
        if key not in out:
            if not tpl:
                if not strict:
                    continue
                raise ValueError(f"missing {key} and no cadenceTemplate")
            out[key] = tpl.replace("{n}", str(n))
    return out


def load_coaches(path: Path = LINES_JSON, strict: bool = True) -> list[dict]:
    data = json.loads(path.read_text())
    coaches = data["coaches"] if isinstance(data, dict) and "coaches" in data else [data]
    for c in coaches:
        c["lines"] = expand_lines(c["lines"], strict)
    return coaches


def missing_ids(coach: dict) -> list[str]:
    return [i for i in SPOKEN_IDS if not str(coach["lines"].get(i, "")).strip()]


def run(cmd: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, check=True, capture_output=True, text=True)


def probe_duration(p: Path) -> float:
    r = run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)])
    return round(float(r.stdout.strip()), 3)


def mean_volume_db(p: Path) -> float:
    r = subprocess.run(["ffmpeg", "-v", "info", "-nostats", "-i", str(p), "-af", "volumedetect",
                        "-f", "null", "-"], capture_output=True, text=True)
    for line in r.stderr.splitlines():
        if "mean_volume:" in line:
            return float(line.split("mean_volume:")[1].split("dB")[0])
    return -25.0


def atempo_chain(t: float) -> list[str]:
    f = []
    while t > 2.0:
        f.append("atempo=2.0")
        t /= 2.0
    if abs(t - 1.0) > 1e-3:
        f.append(f"atempo={t:.4f}")
    return f


def postprocess(lid: str, src: Path, dst: Path) -> float:
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td) / "trim.wav"
        run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-ac", "1", "-ar", "44100",
             "-af", f"highpass=f=70,{TRIM}", str(tmp)])
        dur = probe_duration(tmp)
        af: list[str] = []
        if lid in COUNTDOWN_IDS and dur > COUNTDOWN_MAX:
            af += atempo_chain(min(dur / (COUNTDOWN_MAX - 0.02), 2.5))
        gain = max(min(TARGET_RMS_DB - mean_volume_db(tmp), 24.0), -24.0)
        out_dur = dur
        if af:
            out_dur = dur / min(dur / (COUNTDOWN_MAX - 0.02), 2.5)
        af += [f"volume={gain:.2f}dB", "alimiter=limit=0.89:level=false",
               "afade=t=in:d=0.005", f"afade=t=out:st={max(out_dur - 0.03, 0):.3f}:d=0.03"]
        dst.parent.mkdir(parents=True, exist_ok=True)
        run(["ffmpeg", "-y", "-v", "error", "-i", str(tmp), "-af", ",".join(af), "-ac", "1",
             "-ar", "44100", "-c:a", "libmp3lame", "-b:a", BITRATE, str(dst)])
    return probe_duration(dst)


def cache_path(engine: str, coach_id: str, lid: str, key: str, ext: str) -> Path:
    h = hashlib.sha1(key.encode()).hexdigest()[:10]
    return RAW / engine / coach_id / f"{lid}.{h}.{ext}"


def render_say(coach: dict, lid: str, text: str, force: bool) -> Path:
    voice, rate = coach["say"]["voice"], int(coach["say"]["rate"])
    if lid in COUNTDOWN_IDS:
        rate = max(rate, 230)
    out = cache_path("say", coach["id"], lid, f"{voice}|{rate}|{text}", "aiff")
    if force or not out.exists():
        out.parent.mkdir(parents=True, exist_ok=True)
        run(["say", "-v", voice, "-r", str(rate), "-o", str(out), text])
    return out


def gradium_ready(coach: dict) -> bool:
    vid = coach.get("gradiumVoiceId") or ""
    return bool(os.environ.get("GRADIUM_API_KEY")) and bool(vid) and not vid.startswith("REPLACE")


def render_gradium(coach: dict, lid: str, text: str, force: bool) -> Path:
    sys.path.insert(0, str(HERE))
    import generate_gradium as gg  # noqa: PLC0415
    vid = coach["gradiumVoiceId"]
    cfg = dict(coach.get("gradium") or {"temp": 0.8, "padding_bonus": 0.0})
    if lid in COUNTDOWN_IDS:  # countdown words must stay short (<= 0.66 s)
        cfg["padding_bonus"] = -1.8
    out = cache_path("gradium", coach["id"], lid, f"{vid}|{gg.MODEL_NAME}|{json.dumps(cfg, sort_keys=True)}|{text}", "wav")
    if force or not out.exists():
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(gg.tts(text, vid, os.environ["GRADIUM_API_KEY"], cfg))
    return out


def chatterbox_raw(lid: str, text: str) -> Path:
    return cache_path("chatterbox", "hype-us", lid, text, "wav")


KY_PYTHON = HERE / ".venv" / "bin" / "python"


def kyutai_raw(coach: dict, lid: str, text: str) -> Path | None:
    k = coach.get("kyutai")
    if not k:
        return None
    return cache_path("kyutai", coach["id"], lid, f"{k['voice']}|{k.get('temp', 0.7)}|{text}", "wav")


def run_kyutai(coaches: list[dict], force: bool, chunk: int = 8, timeout: int = 900) -> None:
    """Render every missing Kyutai line, one moshi-mlx process per `chunk` lines of one coach (8 GB Mac)."""
    if not KY_PYTHON.exists():
        print("kyutai: voice/.venv missing, skipping", flush=True)
        return
    for c in coaches:
        k = c.get("kyutai")
        if not k:
            continue
        jobs = []
        for lid in SPOKEN_IDS:
            out = kyutai_raw(c, lid, c["lines"][lid])
            if out and (force or not out.exists()):
                jobs.append((lid, c["lines"][lid], out))
        if not jobs:
            print(f"kyutai {c['id']}: nothing to do", flush=True)
            continue
        print(f"kyutai {c['id']}: {len(jobs)} lines, ~{len(jobs) * 11 // 60 + 1} min", flush=True)
        work = RAW / "kyutai" / "_work" / c["id"]
        work.mkdir(parents=True, exist_ok=True)
        for i in range(0, len(jobs), chunk):
            batch = jobs[i:i + chunk]
            jsonl = work / "requests.jsonl"
            jsonl.write_text("".join(json.dumps({"turns": [t], "voices": [k["voice"]], "id": lid},
                                                ensure_ascii=False) + "\n" for lid, t, _ in batch))
            cmd = [str(KY_PYTHON), "-u", str(HERE / "kyutai_runner.py"), "--only-wav", "--out-folder", str(work),
                   "--temp", str(k.get("temp", 0.7)), "--quantize", "4", str(jsonl)]
            try:
                subprocess.run(cmd, cwd=HERE, timeout=timeout, capture_output=True, text=True)
            except subprocess.TimeoutExpired:
                print(f"  kyutai {c['id']}: batch timed out", flush=True)
            for lid, _, out in batch:
                w = work / f"{lid}.wav"
                if w.exists() and w.stat().st_size > 2000:
                    out.parent.mkdir(parents=True, exist_ok=True)
                    shutil.move(str(w), out)
                    print(f"  kyutai {c['id']:16s} {lid}", flush=True)
                else:
                    print(f"  kyutai {c['id']:16s} {lid} FAILED (say fallback)", flush=True)


def shared_lines() -> dict[str, dict]:
    try:
        data = json.loads(SHARED_VOICE_JSON.read_text())
        return {ln["id"]: ln for ln in data.get("lines", [])}
    except FileNotFoundError:
        return {}


def build_coach(coach: dict, engine: str, force: bool, out_id: str | None = None) -> dict:
    cid = out_id or coach["id"]
    out_dir = PUBLIC / "audio" / "coaches" / cid
    out_dir.mkdir(parents=True, exist_ok=True)
    miss = missing_ids(coach)
    if miss:
        raise ValueError(f"{coach['id']}: missing lines {miss}")
    shared = shared_lines()
    use = engine
    if engine == "auto":
        # Gradium (hosted, best quality) whenever a key is available; macOS `say` only as offline fallback.
        # Local models (Chatterbox, Kyutai) are opt-in only: --engine chatterbox / kyutai.
        use = "gradium" if gradium_ready(coach) else "say"
    if use == "gradium" and not gradium_ready(coach):
        print(f"WARNING {coach['id']}: gradium needs GRADIUM_API_KEY and a real gradiumVoiceId, using say", flush=True)
        use = "say"
    entries: list[dict] = []
    engines_used: set[str] = set()
    for lid in SPOKEN_IDS:
        text = coach["lines"][lid]
        dst = out_dir / f"{lid}.mp3"
        file = f"audio/coaches/{cid}/{lid}.mp3"
        src: Path | None = None
        eng = use
        if use == "chatterbox":
            prev = shared.get(lid)
            cb = chatterbox_raw(lid, text)
            if prev and prev.get("text") == text and (PUBLIC / prev["file"]).exists():
                shutil.copyfile(PUBLIC / prev["file"], dst)
                entries.append({"id": lid, "role": role_of(lid), "text": text, "file": file,
                                "duration": probe_duration(dst)})
                engines_used.add("chatterbox")
                continue
            if cb.exists():
                src = cb
            else:
                eng = "say"
        if use == "kyutai":
            ky = kyutai_raw(coach, lid, text)
            if ky and ky.exists():
                src = ky
            else:
                eng = "say"
        if src is None:
            src = render_gradium(coach, lid, text, force) if eng == "gradium" else render_say(coach, lid, text, force)
        engines_used.add(eng)
        dur = postprocess(lid, src, dst)
        entries.append({"id": lid, "role": role_of(lid), "text": text, "file": file, "duration": dur})
        print(f"  {cid:16s} {lid:24s} {eng:10s} {dur:5.2f}s", flush=True)
    by_id = {e["id"]: e for e in entries}
    for alias, target in ALIASES.items():
        shutil.copyfile(out_dir / f"{target}.mp3", out_dir / f"{alias}.mp3")
        entries.append({**by_id[target], "id": alias, "file": f"audio/coaches/{cid}/{alias}.mp3"})
    for sid in SHARED_IDS:
        if sid in shared:
            s = shared[sid]
            entries.append({"id": sid, "role": role_of(sid), "text": s["text"], "file": s["file"],
                            "duration": s["duration"]})
    voice = "+".join(sorted(engines_used))
    doc = {"voice": voice, "variant": f"coach-{coach['id']}", "coach": cid, "lang": coach["lang"],
           "lines": entries}
    (out_dir / "voice.json").write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n")
    print(f"{cid}: {len(entries)} lines ({voice}) -> {out_dir / 'voice.json'}", flush=True)
    return doc


def coach_public(c: dict) -> dict:
    out = {k: c[k] for k in ("id", "name", "tagline", "lang", "prompt")}
    if c.get("gradiumVoiceId"):
        out["gradiumVoiceId"] = c["gradiumVoiceId"]
    out["voiceUrl"] = f"/audio/coaches/{c['id']}/voice.json"
    return out


def write_coaches_json(coaches: list[dict]) -> None:
    p = PUBLIC / "coaches.json"
    p.write_text(json.dumps([coach_public(c) for c in coaches], indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {p}")


def run_chatterbox(coach: dict) -> None:
    """Render hype-us lines that are not in web/public/audio/voice with Chatterbox (CPU, ~50 s/line)."""
    cb_python = HERE / ".venv-cb" / "bin" / "python"
    ref = HERE / "refs" / "ex03-ex01_happy_001_channel1_334s.wav"
    shared = shared_lines()
    jobs = []
    for i, lid in enumerate(SPOKEN_IDS):
        text = coach["lines"][lid]
        prev = shared.get(lid)
        if prev and prev.get("text") == text:
            continue
        out = chatterbox_raw(lid, text)
        if out.exists():
            continue
        out.parent.mkdir(parents=True, exist_ok=True)
        jobs.append({"id": lid, "text": text, "ref": str(ref), "exaggeration": 0.75, "cfg_weight": 0.4,
                     "temperature": 0.8, "seed": 2000 + i, "out": str(out)})
    if not jobs:
        print("chatterbox: nothing to do")
        return
    jf = RAW / "chatterbox" / "hype-us" / "jobs.json"
    jf.write_text(json.dumps(jobs, indent=2))
    print(f"chatterbox: {len(jobs)} lines, ~{len(jobs) * 50 // 60} min", flush=True)
    subprocess.run([str(cb_python), str(HERE / "chatterbox_runner.py"), str(jf)], check=True)


def validate(ids: list[str] | None = None) -> bool:
    ok = True
    try:
        coaches = json.loads((PUBLIC / "coaches.json").read_text())
    except FileNotFoundError:
        print("missing coaches.json")
        return False
    for c in coaches:
        if ids and c["id"] not in ids:
            continue
        vj = PUBLIC / c["voiceUrl"].lstrip("/")
        if not vj.exists():
            print(f"{c['id']}: missing {vj}")
            ok = False
            continue
        lines = {ln["id"]: ln for ln in json.loads(vj.read_text())["lines"]}
        for lid in ALL_IDS:
            ln = lines.get(lid)
            if not ln:
                print(f"{c['id']}: missing line {lid}")
                ok = False
            elif not (PUBLIC / ln["file"]).exists():
                print(f"{c['id']}: missing file {ln['file']}")
                ok = False
            elif lid in COUNTDOWN_IDS and ln["duration"] > 0.7:
                print(f"{c['id']}: {lid} too long ({ln['duration']}s)")
                ok = False
    print("valid" if ok else "INVALID")
    return ok


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="comma-separated coach ids")
    ap.add_argument("--engine", default="auto", choices=["auto", "say", "gradium", "chatterbox", "kyutai"])
    ap.add_argument("--kyutai", action="store_true", help="render missing lines with Kyutai TTS first (~10 s/line)")
    ap.add_argument("--force", action="store_true", help="re-run TTS even if cached")
    ap.add_argument("--chatterbox", action="store_true", help="render missing hype-us lines with Chatterbox first")
    ap.add_argument("--coaches-json-only", action="store_true")
    ap.add_argument("--validate", action="store_true")
    ap.add_argument("--lines", help="alternative lines json (one coach object, e.g. from write_lines.py)")
    ap.add_argument("--out-id", help="output folder id (custom coaches), default = coach id")
    ap.add_argument("--coach-id", help="with --lines: preset to borrow voice/say/gradium settings from")
    a = ap.parse_args()
    sys.path.insert(0, str(HERE))
    import generate_gradium  # noqa: PLC0415
    generate_gradium.load_env()  # GRADIUM_API_KEY from the repo-root .env (git-ignored)
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            sys.exit(f"{tool} not found")
    if a.validate:
        sys.exit(0 if validate(a.only.split(",") if a.only else None) else 1)
    presets = load_coaches()
    if a.lines:
        custom = load_coaches(Path(a.lines), strict=False)[0]
        base = next((c for c in presets if c["id"] == (a.coach_id or custom.get("id"))), presets[0])
        merged = {**base, **{k: v for k, v in custom.items() if v}}
        merged["lines"] = {**base["lines"], **custom["lines"]}
        engine = a.engine if a.engine != "chatterbox" else "say"
        if engine == "auto":
            engine = "gradium" if gradium_ready(merged) else "say"
        build_coach(merged, engine, a.force, out_id=a.out_id or f"custom-{merged['id']}")
        return
    write_coaches_json(presets)
    if a.coaches_json_only:
        return
    only = set(a.only.split(",")) if a.only else None
    if a.chatterbox:
        run_chatterbox(next(c for c in presets if c["id"] == "hype-us"))
    if a.kyutai:
        run_kyutai([c for c in presets if not only or c["id"] in only], a.force)
    for c in presets:
        if only and c["id"] not in only:
            continue
        eng = a.engine
        if eng == "chatterbox" and c["id"] != "hype-us":
            eng = "say"
        if eng == "kyutai" and not c.get("kyutai"):
            eng = "say"
        build_coach(c, eng, a.force)
    validate(list(only) if only else None)


if __name__ == "__main__":
    main()
