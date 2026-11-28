"""Gradium TTS engine for generate.py (variant "gradium"). Needs GRADIUM_API_KEY.

Not used for the demo: no key was available, so this has never been run against
the real API. Based on the official docs:
  https://docs.gradium.ai/api-reference/endpoint/tts-post   POST https://api.gradium.ai/api/speech/tts
  https://docs.gradium.ai/guides/voice-settings             json_config: temp (0-1.4), padding_bonus (-2..4, negative = faster)
  https://docs.gradium.ai/guides/voices/voice-design        voices designed from a text description

Usage (from foulee-demo/voice):
  GRADIUM_API_KEY=... .venv/bin/python generate.py --variant gradium
  GRADIUM_API_KEY=... .venv/bin/python generate.py --compare gradium
"""

from __future__ import annotations

import json
import os
import urllib.request

ENDPOINT = "https://api.gradium.ai/api/speech/tts"

# English library voices listed in the Gradium docs (descriptions quoted from the voice list).
GRADIUM_VOICES = {
    "coach": "40QrMVgAxFiUnP9f",      # Micah (en-US): buoyant, high energy, cuts through music (= hype-us coach)
    "countdown": "40QrMVgAxFiUnP9f",
    "artist": "2V3TjbyQGPlkY6ON",     # Anthony (en-AU): "cartoonish MC-style energy"
    "friend": "ZZb4X9ueHSdRlv9q",     # Amanda (en-GB): "joyful and hip ... brings energy"
}
JSON_CONFIG = {"temp": 0.9, "padding_bonus": -0.5}  # a bit livelier and faster than default


MODEL_NAME = "default"  # Gradium production TTS model (48 kHz)


def load_env() -> None:
    """Read GRADIUM_API_KEY (and friends) from the repo-root .env when not already in the environment."""
    from pathlib import Path
    for p in (Path(__file__).resolve().parents[2] / ".env", Path(__file__).resolve().parents[1] / ".env"):
        if p.exists():
            for line in p.read_text().splitlines():
                k, sep, v = line.strip().partition("=")
                if sep and not k.startswith("#"):
                    os.environ.setdefault(k.strip(), v.strip().strip("'\""))


def tts(text: str, voice_id: str, api_key: str, json_config: dict | None = None) -> bytes:
    import time
    import urllib.error
    body = json.dumps({"text": text, "voice_id": voice_id, "model_name": MODEL_NAME, "output_format": "wav",
                       "only_audio": True, "json_config": json_config or JSON_CONFIG}).encode()
    for attempt in range(4):
        req = urllib.request.Request(ENDPOINT, data=body, method="POST", headers={
            "x-api-key": api_key, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.read()
        except urllib.error.HTTPError as e:
            if e.code not in (400, 429, 500, 502, 503, 504) or attempt == 3:
                raise RuntimeError(f"gradium HTTP {e.code}: {e.read()[:300].decode(errors='replace')}") from None
        except urllib.error.URLError:
            if attempt == 3:
                raise
        time.sleep(2 ** attempt)
    raise RuntimeError("unreachable")


def gen_gradium(variant: str, ids: list[str], force: bool) -> None:
    import generate as g
    api_key = os.environ.get("GRADIUM_API_KEY")
    if not api_key:
        raise RuntimeError("Set GRADIUM_API_KEY in the environment.")
    rd = g.raw_dir(variant)
    todo = [(i, g.TTS_TEXT.get(i, g.TEXT_OF[i]), g.ROLE_OF[i]) for i in ids]
    if any(c in ids for c in g.COUNTDOWN_IDS):
        todo.append(("countdown_all", g.COUNTDOWN_ALL_TEXT, "countdown"))
    for lid, text, role in todo:
        out = rd / f"{lid}.wav"
        if out.exists() and not force:
            continue
        print("gradium tts", lid, flush=True)
        out.write_bytes(tts(text, GRADIUM_VOICES[role], api_key))
