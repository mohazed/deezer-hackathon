"""Generate the Foulée coach / artist / friend voice lines (English, CONTRACT.md Revision 2).

Outputs:
  ../web/public/audio/voice/<id>.mp3     mono 44.1 kHz mp3, trimmed, ~-16 LUFS
  ../web/public/voice.json               {"voice": ..., "lines": [...]}
  ../web/public/audio/voice/compare/<variant>/<id>.mp3 + ../web/public/voice-compare.html  (--compare)

Usage (from foulee-demo/voice):
  .venv/bin/python generate.py                         # default variant (cb-0.75), all lines
  .venv/bin/python generate.py --variant cb-0.9        # regenerate everything with another variant
  .venv/bin/python generate.py --compare cb-0.6,cb-0.9,kyutai-happy   # sample lines + compare page
  .venv/bin/python generate.py --only welcome,steady   # regenerate some lines (same variant)
  .venv/bin/python generate.py --post-only             # redo post-processing + json from raw wavs
  .venv/bin/python generate.py --validate
  .venv/bin/python generate.py --list-variants

Engines: chatterbox (runs in .venv-cb via chatterbox_runner.py), kyutai (moshi-mlx via
kyutai_runner.py in .venv), say (macOS fallback).
"""

from __future__ import annotations

import argparse
import html
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
WEB_PUBLIC = HERE.parent / "web" / "public"
OUT_DIR = WEB_PUBLIC / "audio" / "voice"
COMPARE_DIR = OUT_DIR / "compare"
COMPARE_HTML = WEB_PUBLIC / "voice-compare.html"
VOICE_JSON = WEB_PUBLIC / "voice.json"
RAW_ROOT = Path(os.environ.get("FOULEE_RAW_DIR", HERE / "raw"))
REFS = HERE / "refs"
CB_PYTHON = HERE / ".venv-cb" / "bin" / "python"
KY_PYTHON = HERE / ".venv" / "bin" / "python"

COUNTDOWN_MAX = 0.7      # contract: countdown clips must be <= 0.7 s
COUNTDOWN_TARGET = 0.62  # if longer, speed up slightly to reach this
TARGET_LUFS = -16.0

# id, role, text  (CONTRACT.md Revision 2)
LINES: list[tuple[str, str, str]] = [
    ("welcome", "coach", "Let's go! I'm locking the beat to your steps."),
    ("countdown_3", "countdown", "Three!"),
    ("countdown_2", "countdown", "Two!"),
    ("countdown_1", "countdown", "One!"),
    ("countdown_go", "countdown", "Go!"),
    ("sprint_end", "coach", "Yeah! That's what I'm talking about. Now breathe."),
    ("recup_start", "coach", "Recovery time. Breathe in, shake out those shoulders."),
    ("recup_end", "coach", "Alright, let's get back in it!"),
    ("steady", "coach", "Hold that pace, you're locked in."),
    ("rhythm_warning", "coach", "You're losing your rhythm... imma slow the beat if you don't bring it back."),
    ("back_on_beat", "coach", "There it is! Back on the beat."),
    ("slowing_beat", "coach", "Aight, I'm slowing the beat."),
    ("speeding_beat", "coach", "Oh, you want it faster? Speeding it up!"),
    ("pace_up", "coach", "Oh, you want it faster? Speeding it up!"),
    ("pace_down", "coach", "Aight, I'm slowing the beat."),
    ("artist_km5", "artist", "Five K! I'm running with you, don't stop now!"),
    ("friend_cheer", "friend", "Let's gooo! We're so proud of you!"),
]
ALIASES = {"pace_up": "speeding_beat", "pace_down": "slowing_beat"}  # same audio, copied
REQUIRED_IDS = [l[0] for l in LINES]
ROLE_OF = {l[0]: l[1] for l in LINES}
TEXT_OF = {l[0]: l[2] for l in LINES}
ROLES = {"coach", "countdown", "artist", "friend"}
SAMPLE_IDS = ["welcome", "rhythm_warning", "slowing_beat", "speeding_beat"]
COUNTDOWN_IDS = ["countdown_3", "countdown_2", "countdown_1", "countdown_go"]
COUNTDOWN_ALL_TEXT = "Three! Two! One! Go!"
MAX_DUR = {"slowing_beat": 2.0, "speeding_beat": 2.0}  # played over a transition

# Text actually sent to the TTS (spelling that reads better), keyed by line id.
TTS_TEXT = {
    "slowing_beat": "Aight, I'm slowing the beat.",
    "friend_cheer": "Let's gooo! We're so proud of you!",
}

# Reference voices. All from kyutai/tts-voices expresso/ (Expresso dataset, CC-BY-NC 4.0).
# Expresso: ex01 / ex03 male, ex02 / ex04 female; channel1 = first speaker in the file name.
REF_FILES = {
    "coach": "expresso/ex03-ex01_happy_001_channel1_334s.wav",    # ex03, happy (male)
    "artist": "expresso/ex01-ex02_fast_001_channel1_104s.wav",    # ex01, fast (male)
    "friend": "expresso/ex04-ex02_happy_001_channel1_118s.wav",   # ex04, happy (female)
}
REF_FILES["countdown"] = REF_FILES["coach"]

# Per-line delivery tweaks for Chatterbox (added to the variant's settings).
CB_DELTA = {
    "rhythm_warning": {"exaggeration": -0.1, "cfg_weight": +0.1},  # teasing, a touch slower
    "slowing_beat": {"cfg_weight": -0.1},                           # quick, fits a transition
    "speeding_beat": {"cfg_weight": -0.1, "exaggeration": +0.05},
    "artist_km5": {"exaggeration": +0.05},
    "friend_cheer": {"exaggeration": +0.05},
}

VARIANTS: dict[str, dict] = {
    "cb-0.6": {"engine": "chatterbox", "exaggeration": 0.6, "cfg_weight": 0.5, "temperature": 0.8,
               "label": "Chatterbox, exaggeration 0.6, cfg_weight 0.5 (expressive, natural pace)"},
    "cb-0.75": {"engine": "chatterbox", "exaggeration": 0.75, "cfg_weight": 0.4, "temperature": 0.8,
                "label": "Chatterbox, exaggeration 0.75, cfg_weight 0.4 (default)"},
    "cb-0.9": {"engine": "chatterbox", "exaggeration": 0.9, "cfg_weight": 0.3, "temperature": 0.8,
               "label": "Chatterbox, exaggeration 0.9, cfg_weight 0.3 (most hyped, faster)"},
    "kyutai-happy": {"engine": "kyutai", "temp": 0.6,
                     "label": "Kyutai TTS 1.6B, expresso 'happy' voice (dep 8-bit / main 4-bit)"},
    "say": {"engine": "say", "label": "macOS say (Reed / Rocko / Samantha), robotic fallback"},
    "gradium": {"engine": "gradium",
                "label": "Gradium API (William / Anthony / Amanda), needs GRADIUM_API_KEY"},
}
DEFAULT_VARIANT = "cb-0.75"
VOICE_FIELD = {"chatterbox": "chatterbox", "kyutai": "kyutai-tts", "say": "macos-say", "gradium": "gradium"}

SAY_VOICES = {"coach": "Reed (English (US))", "countdown": "Reed (English (US))",
              "artist": "Rocko (English (US))", "friend": "Samantha (English (US))"}


def run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, check=True, **kw)


def raw_dir(variant: str) -> Path:
    d = RAW_ROOT / variant
    d.mkdir(parents=True, exist_ok=True)
    return d


def tts_ids(ids: list[str]) -> list[str]:
    """Ids that need TTS (aliases are copied, not generated)."""
    out = []
    for i in ids:
        i = ALIASES.get(i, i)
        if i not in out:
            out.append(i)
    return out


def ensure_refs() -> None:
    from urllib.request import urlretrieve
    REFS.mkdir(exist_ok=True)
    for rel in set(REF_FILES.values()):
        p = REFS / Path(rel).name
        if not p.exists():
            print("download ref", rel, flush=True)
            urlretrieve(f"https://huggingface.co/kyutai/tts-voices/resolve/main/{rel}", p)


# ---------------------------------------------------------------- generation

def gen_chatterbox(variant: str, ids: list[str], force: bool) -> None:
    v = VARIANTS[variant]
    rd = raw_dir(variant)
    ensure_refs()
    jobs = []
    todo = [(i, TTS_TEXT.get(i, TEXT_OF[i])) for i in ids]
    if any(c in ids for c in COUNTDOWN_IDS):
        todo.append(("countdown_all", COUNTDOWN_ALL_TEXT))
    for n, (lid, text) in enumerate(todo):
        role = "countdown" if lid == "countdown_all" else ROLE_OF[lid]
        d = CB_DELTA.get(lid, {})
        jobs.append({
            "id": lid, "text": text, "ref": str(REFS / Path(REF_FILES[role]).name),
            "exaggeration": round(min(max(v["exaggeration"] + d.get("exaggeration", 0), 0.25), 1.2), 3),
            "cfg_weight": round(min(max(v["cfg_weight"] + d.get("cfg_weight", 0), 0.0), 1.0), 3),
            "temperature": v["temperature"], "seed": 1000 + n, "out": str(rd / f"{lid}.wav"),
        })
    # group by reference so conditionals are computed once per voice
    jobs.sort(key=lambda j: j["ref"])
    jf = rd / "jobs.json"
    jf.write_text(json.dumps(jobs, indent=1))
    env = dict(os.environ, FOULEE_FORCE="1" if force else "0")
    print(f"+ chatterbox {variant}: {[j['id'] for j in jobs]}", flush=True)
    run([str(CB_PYTHON), "-u", str(HERE / "chatterbox_runner.py"), str(jf)], env=env)


def gen_kyutai(variant: str, ids: list[str], force: bool, chunk: int = 4, timeout: int = 300) -> None:
    """Kyutai TTS in small batches, one process per batch (memory creeps up on 8 GB)."""
    v = VARIANTS[variant]
    rd = raw_dir(variant)
    reqs = [{"turns": [TTS_TEXT.get(i, TEXT_OF[i])], "voices": [REF_FILES[ROLE_OF[i]]], "id": i}
            for i in ids]
    if any(c in ids for c in COUNTDOWN_IDS):
        reqs.append({"turns": [COUNTDOWN_ALL_TEXT], "voices": [REF_FILES["countdown"]],
                     "id": "countdown_all"})
    if not force:
        reqs = [r for r in reqs if not (rd / f"{r['id']}.wav").exists()]

    def _run(batch: list[dict]) -> bool:
        jsonl = rd / "requests.jsonl"
        jsonl.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in batch))
        cmd = [str(KY_PYTHON), "-u", str(HERE / "kyutai_runner.py"), "--only-wav",
               "--out-folder", str(rd), "--temp", str(v.get("temp", 0.6)), "--quantize", "4", str(jsonl)]
        print("+ kyutai batch:", [r["id"] for r in batch], flush=True)
        try:
            run(cmd, timeout=timeout)
            return True
        except subprocess.TimeoutExpired:
            print("  batch timed out", flush=True)
            return False

    for i in range(0, len(reqs), chunk):
        batch = reqs[i:i + chunk]
        if not _run(batch):
            for r in batch:
                if not (rd / f"{r['id']}.wav").exists() and not _run([r]):
                    raise RuntimeError(f"Kyutai TTS timed out on {r['id']}")


def gen_say(variant: str, ids: list[str], force: bool) -> None:
    rd = raw_dir(variant)
    for lid in ids:
        out = rd / f"{lid}.wav"
        if out.exists() and not force:
            continue
        aiff = rd / f"{lid}.aiff"
        run(["say", "-v", SAY_VOICES[ROLE_OF[lid]], "-r", "200", "-o", str(aiff), TEXT_OF[lid]])
        run(["ffmpeg", "-y", "-v", "error", "-i", str(aiff), str(out)])
        aiff.unlink()


def gen_gradium(variant: str, ids: list[str], force: bool) -> None:
    from generate_gradium import gen_gradium as _g
    _g(variant, ids, force)


GENERATORS = {"chatterbox": gen_chatterbox, "kyutai": gen_kyutai, "say": gen_say,
              "gradium": gen_gradium}


# ---------------------------------------------------------------- post-processing

def read_pcm(path: Path, sr: int = 44100):
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(sr),
                          "-f", "f32le", "-"], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()


def write_pcm(path: Path, x, sr: int = 44100) -> None:
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(sr), "-ac", "1",
                    "-i", "-", str(path)], input=x.astype("float32").tobytes(), check=True)


def frame_db(x, hop: int):
    import numpy as np
    n = len(x) // hop
    return np.array([20 * np.log10(np.sqrt(np.mean(x[i * hop:(i + 1) * hop] ** 2)) + 1e-9)
                     for i in range(n)])


MAX_GAP = 0.22  # internal pauses longer than this are shortened (non-countdown lines)


def shorten_pauses(src: Path, dst: Path, max_gap: float = MAX_GAP) -> None:
    """Cap internal pauses (frames 40 dB under the loudest) at `max_gap` seconds."""
    import numpy as np
    sr = 44100
    x = read_pcm(src, sr)
    hop = sr // 100
    db = frame_db(x, hop)
    n = len(db)
    quiet = db < db.max() - 40
    keep = np.ones(len(x), dtype=bool)
    lim = int(max_gap * 100)
    i = 0
    while i < n:
        if quiet[i]:
            j = i
            while j < n and quiet[j]:
                j += 1
            if i > 0 and j < n and j - i > lim:  # internal gap only
                keep[(i + lim // 2) * hop:(j - lim // 2) * hop] = False
            i = j
        else:
            i += 1
    write_pcm(dst, x[keep], sr)


def split_countdown(rd: Path) -> bool:
    """Split <rd>/countdown_all.wav into the four countdown words (<rd>/<id>.split.wav).

    10 ms RMS frames, threshold 30 dB under the loudest frame, gaps < 90 ms merged,
    blips < 60 ms dropped. Accepted only if exactly 4 words of <= 0.66 s are found.
    """
    src = rd / "countdown_all.wav"
    if not src.exists():
        return False
    sr = 44100
    x = read_pcm(src, sr)
    hop = sr // 100
    db = frame_db(x, hop)
    n = len(db)
    on = db > db.max() - 30
    regions, start = [], None
    for i, v in enumerate(on):
        if v and start is None:
            start = i
        if not v and start is not None:
            regions.append([start, i]); start = None
    if start is not None:
        regions.append([start, n])
    merged = []
    for r in regions:
        if merged and r[0] - merged[-1][1] < 9:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    words = [r for r in merged if r[1] - r[0] >= 6]
    lens = [(r[1] - r[0]) / 100 for r in words]
    print(f"  countdown_all: {len(words)} words, lengths {lens}")
    if len(words) != 4 or max(lens) > COUNTDOWN_TARGET + 0.04:
        print("  countdown_all: split rejected, using per-word clips")
        return False
    for lid, (a, b) in zip(COUNTDOWN_IDS, words):
        a = max(a * hop - int(0.02 * sr), 0)
        b = min(b * hop + int(0.05 * sr), len(x))
        write_pcm(rd / f"{lid}.split.wav", x[a:b], sr)
    return True


def crop_first_word(src: Path, dst: Path) -> float:
    """Keep only the first spoken word of a countdown clip (drops tails / repeats).

    Same framing as split_countdown: 10 ms frames, 30 dB under the peak, gaps < 90 ms merged.
    Returns the kept duration in seconds.
    """
    sr = 44100
    x = read_pcm(src, sr)
    hop = sr // 100
    db = frame_db(x, hop)
    on = db > db.max() - 30
    regions, start = [], None
    for i, v in enumerate(on):
        if v and start is None:
            start = i
        if not v and start is not None:
            regions.append([start, i]); start = None
    if start is not None:
        regions.append([start, len(on)])
    merged = []
    for r in regions:
        if merged and r[0] - merged[-1][1] < 9:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    words = [r for r in merged if r[1] - r[0] >= 6] or merged
    a, b = words[0]
    a = max(a * hop - int(0.02 * sr), 0)
    b = min(b * hop + int(0.06 * sr), len(x))
    write_pcm(dst, x[a:b], sr)
    return (b - a) / sr


def probe_duration(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                          "-of", "default=nw=1:nk=1", str(path)],
                         check=True, capture_output=True, text=True).stdout.strip()
    return float(out)


def measure_lufs(path: Path) -> float | None:
    p = subprocess.run(["ffmpeg", "-v", "info", "-nostats", "-i", str(path),
                        "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True)
    m = re.findall(r"I:\s+(-?[\d.]+|-inf) LUFS", p.stderr)
    if not m or m[-1] == "-inf":
        return None
    v = float(m[-1])
    return v if v > -70 else None


def measure_rms_db(path: Path) -> float:
    p = subprocess.run(["ffmpeg", "-v", "info", "-nostats", "-i", str(path),
                        "-af", "astats=measure_overall=RMS_level:measure_perchannel=none",
                        "-f", "null", "-"], capture_output=True, text=True)
    m = re.findall(r"RMS level dB:\s+(-?[\d.]+)", p.stderr)
    return float(m[-1]) if m else -30.0


TRIM = ("silenceremove=start_periods=1:start_duration=0:start_threshold=-42dB:start_silence=0.03,"
        "areverse,"
        "silenceremove=start_periods=1:start_duration=0:start_threshold=-42dB:start_silence=0.06,"
        "areverse")


def postprocess(lid: str, src: Path, dst: Path) -> Path:
    role = ROLE_OF[lid]
    if not src.exists():
        raise FileNotFoundError(src)
    tmp = src.with_suffix(".trim.wav")
    run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-ac", "1", "-ar", "44100",
         "-af", f"highpass=f=70,{TRIM}", str(tmp)])
    tmp2 = src.with_suffix(".gaps.wav")
    if role != "countdown":
        shorten_pauses(tmp, tmp2)
        tmp2.replace(tmp)
    elif not src.name.endswith(".split.wav"):
        crop_first_word(tmp, tmp2)
        tmp2.replace(tmp)
    dur = probe_duration(tmp)
    tempo = 1.0
    if role == "countdown" and dur > COUNTDOWN_TARGET + 0.04:
        tempo = min(dur / COUNTDOWN_TARGET, 1.5)
    if lid in MAX_DUR and dur > MAX_DUR[lid] - 0.05:
        tempo = min(dur / (MAX_DUR[lid] - 0.08), 1.3)
    lufs = measure_lufs(tmp)
    if lufs is None:  # very short clip: approximate LUFS from RMS
        lufs = measure_rms_db(tmp) - 0.5
    gain = max(min(TARGET_LUFS - lufs, 30.0), -30.0)
    fade_out_start = max(dur / tempo - 0.03, 0)
    af = [f"atempo={tempo:.4f}"] if tempo != 1.0 else []
    af += [f"volume={gain:.2f}dB", "alimiter=limit=0.89:level=false",
           "afade=t=in:d=0.005", f"afade=t=out:st={fade_out_start:.3f}:d=0.03"]
    dst.parent.mkdir(parents=True, exist_ok=True)
    run(["ffmpeg", "-y", "-v", "error", "-i", str(tmp), "-af", ",".join(af),
         "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "128k", str(dst)])
    tmp.unlink()
    print(f"  {lid:15s} {src.name:24s} raw={probe_duration(src):5.2f}s trimmed={dur:5.2f}s "
          f"tempo={tempo:.2f} lufs_in={lufs:6.1f} gain={gain:+5.1f}dB -> {probe_duration(dst):.3f}s")
    return dst


def postprocess_variant(variant: str, ids: list[str], out_dir: Path, no_split: bool) -> None:
    rd = raw_dir(variant)
    use_split = (not no_split and VARIANTS[variant]["engine"] != "say"
                 and any(c in ids for c in COUNTDOWN_IDS) and split_countdown(rd))
    for lid in tts_ids(ids):
        src = rd / f"{lid}.split.wav" if (use_split and lid in COUNTDOWN_IDS) else rd / f"{lid}.wav"
        postprocess(lid, src, out_dir / f"{lid}.mp3")
    for alias, target in ALIASES.items():
        if out_dir == OUT_DIR and (alias in ids or target in ids):
            shutil.copyfile(out_dir / f"{target}.mp3", out_dir / f"{alias}.mp3")


def write_json(variant: str) -> None:
    lines = []
    for lid, role, text in LINES:
        dst = OUT_DIR / f"{lid}.mp3"
        lines.append({"id": lid, "role": role, "text": text, "file": f"audio/voice/{lid}.mp3",
                      "duration": round(probe_duration(dst), 3)})
    data = {"voice": VOICE_FIELD[VARIANTS[variant]["engine"]], "variant": variant, "lines": lines}
    VOICE_JSON.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(f"wrote {VOICE_JSON} (variant {variant})")


# ---------------------------------------------------------------- compare page

def write_compare_page() -> None:
    variants = [v for v in VARIANTS if (COMPARE_DIR / v).is_dir()]
    current = None
    if VOICE_JSON.exists():
        current = json.loads(VOICE_JSON.read_text()).get("variant")
    rows = []
    for lid in SAMPLE_IDS:
        cells = []
        for v in variants:
            f = COMPARE_DIR / v / f"{lid}.mp3"
            if f.exists():
                src = f"audio/voice/compare/{v}/{lid}.mp3"
                cells.append(f'<td><button onclick="play(\'{src}\', this)">&#9654; play</button>'
                             f' <span class="d">{probe_duration(f):.2f}s</span></td>')
            else:
                cells.append("<td>-</td>")
        rows.append(f"<tr><th>{lid}<div class='t'>{html.escape(TEXT_OF[lid])}</div></th>{''.join(cells)}</tr>")
    head = "".join(f"<th>{v}{' (in app now)' if v == current else ''}<div class='t'>"
                   f"{html.escape(VARIANTS[v]['label'])}</div></th>" for v in variants)
    full = []
    if VOICE_JSON.exists():
        for l in json.loads(VOICE_JSON.read_text())["lines"]:
            full.append(f'<li><button onclick="play(\'{l["file"]}\', this)">&#9654;</button> '
                        f'<b>{l["id"]}</b> ({l["role"]}, {l["duration"]:.2f}s) {html.escape(l["text"])}</li>')
    page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Foulée voice compare</title>
<style>
:root {{ --bg:#fff; --fg:#111; --muted:#666; --line:#ddd; --accent:#e4572e; }}
@media (prefers-color-scheme: dark) {{ :root {{ --bg:#111; --fg:#eee; --muted:#999; --line:#333; }} }}
body {{ background:var(--bg); color:var(--fg); font:15px/1.4 system-ui, sans-serif; margin:0; padding:16px; }}
table {{ border-collapse:collapse; width:100%; }} .wrap {{ overflow-x:auto; }}
th, td {{ border:1px solid var(--line); padding:8px; text-align:left; vertical-align:top; }}
.t {{ font-weight:normal; color:var(--muted); font-size:13px; }} .d {{ color:var(--muted); font-size:12px; }}
button {{ font:inherit; padding:4px 10px; cursor:pointer; border:1px solid var(--line); border-radius:6px;
  background:transparent; color:inherit; }} button.on {{ border-color:var(--accent); color:var(--accent); }}
li {{ margin:4px 0; list-style:none; }} ul {{ padding:0; }} code {{ font-size:13px; }}
</style></head><body>
<h1>Foulée coach voice: pick a variant</h1>
<p>Same 4 sample lines per variant. To use one in the app, run
<code>cd foulee-demo/voice &amp;&amp; .venv/bin/python generate.py --variant &lt;name&gt;</code>.
Artist and friend use other voices.</p>
<div class="wrap"><table><tr><th>line</th>{head}</tr>{''.join(rows)}</table></div>
<h2>Full set in the app now ({current or '?'})</h2>
<ul>{''.join(full)}</ul>
<p class="t">Reference voices: Expresso dataset (CC-BY-NC 4.0) via kyutai/tts-voices. Chatterbox output carries
Resemble AI's inaudible Perth watermark.</p>
<script>
let cur = null, curBtn = null;
function play(src, btn) {{
  if (cur) {{ cur.pause(); if (curBtn) curBtn.classList.remove('on'); }}
  cur = new Audio(src + '?t=' + Date.now()); curBtn = btn; btn.classList.add('on');
  cur.onended = () => btn.classList.remove('on'); cur.play();
}}
</script></body></html>
"""
    COMPARE_HTML.write_text(page)
    print(f"wrote {COMPARE_HTML}")


# ---------------------------------------------------------------- validation

def validate() -> bool:
    ok = True
    data = json.loads(VOICE_JSON.read_text())
    if not data.get("voice"):
        print("FAIL voice field"); ok = False
    by_id = {l["id"]: l for l in data.get("lines", [])}
    for rid in REQUIRED_IDS:
        if rid not in by_id:
            print("FAIL missing id", rid); ok = False
    for l in data["lines"]:
        keys = {"id", "role", "text", "file", "duration"}
        if set(l) != keys:
            print("FAIL keys", l["id"], set(l) ^ keys); ok = False
        if l["role"] not in ROLES:
            print("FAIL role", l["id"], l["role"]); ok = False
        f = WEB_PUBLIC / l["file"]
        if not f.exists():
            print("FAIL file missing", f); ok = False; continue
        p = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                            "stream=codec_name,sample_rate,channels:format=duration",
                            "-of", "json", str(f)], capture_output=True, text=True)
        if p.returncode != 0:
            print("FAIL ffprobe", f, p.stderr); ok = False; continue
        info = json.loads(p.stdout)
        st = info["streams"][0]
        d = float(info["format"]["duration"])
        if st["codec_name"] != "mp3" or st["sample_rate"] != "44100" or st["channels"] != 1:
            print("FAIL format", l["id"], st); ok = False
        if abs(d - l["duration"]) > 0.01:
            print("FAIL duration mismatch", l["id"], d, l["duration"]); ok = False
        if l["role"] == "countdown" and d > COUNTDOWN_MAX:
            print(f"FAIL countdown too long {l['id']} {d:.3f}s"); ok = False
        if l["id"] in MAX_DUR and d > MAX_DUR[l["id"]]:
            print(f"FAIL too long {l['id']} {d:.3f}s"); ok = False
        print(f"  ok {l['id']:15s} {l['role']:9s} {d:6.3f}s  {l['text']}")
    print("VALID" if ok else "INVALID")
    return ok


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--variant", default=DEFAULT_VARIANT, choices=list(VARIANTS))
    ap.add_argument("--compare", help="comma-separated variants: generate SAMPLE_IDS + voice-compare.html")
    ap.add_argument("--only", help="comma-separated line ids to (re)generate")
    ap.add_argument("--force", action="store_true", help="re-run TTS even if raw wavs exist")
    ap.add_argument("--post-only", action="store_true")
    ap.add_argument("--no-split", action="store_true", help="per-word countdown clips, no split")
    ap.add_argument("--validate", action="store_true")
    ap.add_argument("--list-variants", action="store_true")
    args = ap.parse_args()

    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg not found")
    if args.list_variants:
        for k, v in VARIANTS.items():
            print(f"{k:14s} {v['label']}")
        return
    if args.validate:
        sys.exit(0 if validate() else 1)

    if args.compare:
        failed = []
        for variant in args.compare.split(","):
            try:
                if not args.post_only:
                    GENERATORS[VARIANTS[variant]["engine"]](variant, SAMPLE_IDS, args.force)
                print(f"post-processing {variant}")
                postprocess_variant(variant, SAMPLE_IDS, COMPARE_DIR / variant, True)
            except Exception as e:  # keep going with other variants
                print(f"!! variant {variant} failed: {e}", flush=True)
                failed.append(variant)
        write_compare_page()
        sys.exit(1 if failed else 0)

    ids = args.only.split(",") if args.only else REQUIRED_IDS
    variant = args.variant
    if VOICE_JSON.exists() and args.only:
        prev = json.loads(VOICE_JSON.read_text()).get("variant")
        if prev and prev != variant:
            print(f"warning: voice.json is variant {prev}, regenerating {ids} with {variant}")
    gen_ids = tts_ids(ids)
    if not args.post_only:
        GENERATORS[VARIANTS[variant]["engine"]](variant, gen_ids, args.force)
    print(f"post-processing {variant}")
    postprocess_variant(variant, ids, OUT_DIR, args.no_split)
    write_json(variant)
    write_compare_page()
    sys.exit(0 if validate() else 1)


if __name__ == "__main__":
    main()
