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
    "coach": "VeVmpxxbyJiWrGNG",      # William (en-AU): "sounds like an energetic high school coach"
    "countdown": "VeVmpxxbyJiWrGNG",
    "artist": "2V3TjbyQGPlkY6ON",     # Anthony (en-AU): "cartoonish MC-style energy"
    "friend": "ZZb4X9ueHSdRlv9q",     # Amanda (en-GB): "joyful and hip ... brings energy"
}
JSON_CONFIG = {"temp": 0.9, "padding_bonus": -0.5}  # a bit livelier and faster than default


def tts(text: str, voice_id: str, api_key: str) -> bytes:
    body = json.dumps({"text": text, "voice_id": voice_id, "output_format": "wav",
                       "only_audio": True, "json_config": JSON_CONFIG}).encode()
    req = urllib.request.Request(ENDPOINT, data=body, method="POST", headers={
        "x-api-key": api_key, "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()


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
