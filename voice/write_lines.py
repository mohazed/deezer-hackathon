"""Write a coach's line bank from a custom personality prompt with Claude (needs ANTHROPIC_API_KEY).

Stdlib only (the web dev server spawns it with plain python3), so it calls the Messages API over HTTP.

Usage (from the repo root):
  ANTHROPIC_API_KEY=... python3 voice/write_lines.py --coach zen --prompt "Un coach zen qui parle comme un moine" \
      --out voice/raw/coaches/custom/my-zen.json
  ... --render --out-id custom-abc123    # also render it with build_coaches.py (Gradium if key, else macOS say)

Output: one coach object, same shape as an entry of voice/coaches/lines.json
(id, name, lang, prompt, lines{...} with every line id, cadence lines expanded).
Prints the voiceUrl as the last stdout line when --render is given.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import build_coaches as bc  # noqa: E402

API_URL = "https://api.anthropic.com/v1/messages"
MODEL = "claude-sonnet-5-5"

GUIDE = {
    "welcome": "start of a run; the music is now synced to the runner's steps",
    "countdown_3": "ONE word: three (said on a beat, must be very short)",
    "countdown_2": "ONE word: two", "countdown_1": "ONE word: one", "countdown_go": "ONE word: go",
    "sprint_end": "right after a sprint: praise, then tell them to breathe",
    "recup_start": "recovery starts: breathe, relax shoulders",
    "recup_end": "recovery over, back to normal pace",
    "steady": "runner holds a good steady pace",
    "rhythm_warning": "runner is losing the rhythm; warn that you will slow the music if they don't get back",
    "back_on_beat": "runner is back on the beat",
    "slowing_beat": "you are slowing the music down (short, < 2 s)",
    "speeding_beat": "runner wants faster, you speed the music up (short, < 2 s)",
    "gym_countdown": "gym session starts in ten seconds, get in position",
    "gym_set_start": "a set starts now", "gym_set_end": "the set is finished",
    "gym_rest_start": "rest starts: breathe, drink",
    "gym_rest_nudge_1": "during rest: remotivation line", "gym_rest_nudge_2": "during rest: another remotivation line",
    "gym_rest_nudge_3": "during rest: a third remotivation line",
    "gym_rest_10s": "ten seconds of rest left, get ready",
    "gym_exercise_done": "an exercise (all its sets) is done, next one",
    "gym_session_done": "whole gym session complete, congratulate",
    "gym_pause": "user paused the session", "gym_resume": "user resumed the session",
    "run_target_cadence": "the run goal is set; stay on the beat to reach it",
    "cadenceTemplate": "announces the target cadence; MUST contain the literal placeholder {n} (a number of steps per minute)",
}


def build_request(coach_id: str, prompt: str, lang: str) -> dict:
    language = "French" if lang == "fr" else "English"
    system = (
        "You write voice lines for a running and gym coach app (Foulée). The lines are spoken by a TTS voice "
        "over music, so they must be short (max ~12 words, under 4 seconds spoken), punchy, natural to say out loud, "
        "with no emojis, no stage directions, no quotes. Reply with ONE JSON object only, no prose."
    )
    user = (
        f"Coach personality (written by the user, follow it closely):\n{prompt}\n\n"
        f"Write every line in {language}. Return a JSON object with exactly these keys:\n"
        + "\n".join(f"- {k}: {v}" for k, v in GUIDE.items())
    )
    return {
        "model": MODEL,
        "max_tokens": 4000,
        "output_config": {"effort": "low"},
        "fallbacks": "default",
        "system": system,
        "messages": [{"role": "user", "content": user}],
    }


def call_claude(req: dict, api_key: str) -> str:
    data = json.dumps(req).encode()
    r = urllib.request.Request(API_URL, data=data, method="POST", headers={
        "x-api-key": api_key,
        "anthropic-version": "2023-06-01",
        "anthropic-beta": "server-side-fallback-2026-07-01",
        "content-type": "application/json",
    })
    try:
        with urllib.request.urlopen(r, timeout=120) as resp:
            msg = json.loads(resp.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Claude API {e.code}: {e.read().decode()[:500]}") from e
    if msg.get("stop_reason") == "refusal":
        raise RuntimeError(f"Claude refused: {msg.get('stop_details')}")
    return "".join(b.get("text", "") for b in msg.get("content", []) if b.get("type") == "text")


def parse_lines(text: str) -> dict:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("no JSON object in Claude's reply")
    raw = json.loads(m.group(0))
    lines = {k: str(v).strip() for k, v in raw.items() if k in GUIDE and str(v).strip()}
    tpl = lines.get("cadenceTemplate", "")
    if "{n}" not in tpl:
        lines.pop("cadenceTemplate", None)
    return lines


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--coach", required=True, help="preset id to start from (voice, language, missing lines)")
    ap.add_argument("--prompt", help="custom personality prompt")
    ap.add_argument("--prompt-file", help="read the prompt from a file (utf-8)")
    ap.add_argument("--out", required=True, help="where to write the coach json")
    ap.add_argument("--render", action="store_true", help="render with build_coaches.py afterwards")
    ap.add_argument("--out-id", help="output folder id for --render (default custom-<coach>)")
    a = ap.parse_args()
    prompt = Path(a.prompt_file).read_text(encoding="utf-8") if a.prompt_file else (a.prompt or "")
    if not prompt.strip():
        sys.exit("empty prompt")
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        sys.exit("ANTHROPIC_API_KEY not set")
    presets = {c["id"]: c for c in bc.load_coaches()}
    base = presets.get(a.coach) or presets[bc.load_coaches()[0]["id"]]
    lines = parse_lines(call_claude(build_request(base["id"], prompt, base["lang"]), key))
    # Anything Claude skipped falls back to the preset line, so the bank is always complete.
    merged = {**{k: v for k, v in base["lines"].items() if not k.startswith("run_target_cadence_")}, **lines}
    if "cadenceTemplate" not in merged:
        merged = {**base["lines"], **lines}
    coach = {"id": base["id"], "name": base["name"], "lang": base["lang"], "prompt": prompt,
             "lines": bc.expand_lines(merged)}
    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(coach, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {out}", flush=True)
    if a.render:
        out_id = a.out_id or f"custom-{base['id']}"
        subprocess.run([sys.executable, str(HERE / "build_coaches.py"), "--lines", str(out),
                        "--coach-id", base["id"], "--out-id", out_id], check=True)
        print(f"/audio/coaches/{out_id}/voice.json")


if __name__ == "__main__":
    main()
