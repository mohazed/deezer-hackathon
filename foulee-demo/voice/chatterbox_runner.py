"""Chatterbox TTS batch runner (run with .venv-cb/bin/python).

Usage: chatterbox_runner.py jobs.json
jobs.json = [{"id", "text", "ref", "exaggeration", "cfg_weight", "temperature", "seed", "out"}, ...]
Loads ResembleAI/chatterbox once and writes one 24 kHz wav per job.
Skips jobs whose output already exists unless FOULEE_FORCE=1.
"""
import json
import os
import sys
import time

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

import torch  # noqa: E402
import torchaudio  # noqa: E402
from chatterbox.tts import ChatterboxTTS  # noqa: E402


def main() -> None:
    jobs = json.load(open(sys.argv[1]))
    force = os.environ.get("FOULEE_FORCE") == "1"
    jobs = [j for j in jobs if force or not os.path.exists(j["out"])]
    if not jobs:
        print("nothing to do", flush=True)
        return
    # CPU by default: on an 8 GB M2, MPS ballooned to ~10 GB and took ~180 s per line
    # (swapping), CPU takes ~50 s per line. Set FOULEE_CB_DEVICE=mps to try anyway.
    device = os.environ.get("FOULEE_CB_DEVICE", "cpu")
    t0 = time.time()
    model = ChatterboxTTS.from_pretrained(device=device)
    print(f"loaded chatterbox on {device} in {time.time() - t0:.1f}s", flush=True)
    current_ref = None
    for j in jobs:
        t1 = time.time()
        if j["ref"] != current_ref:
            model.prepare_conditionals(j["ref"], exaggeration=j["exaggeration"])
            current_ref = j["ref"]
        torch.manual_seed(j.get("seed", 1234))
        wav = model.generate(j["text"], exaggeration=j["exaggeration"], cfg_weight=j["cfg_weight"],
                             temperature=j.get("temperature", 0.8))
        os.makedirs(os.path.dirname(j["out"]), exist_ok=True)
        torchaudio.save(j["out"], wav, model.sr)
        print(f"saved {j['id']} ({wav.shape[-1] / model.sr:.2f}s audio, {time.time() - t1:.1f}s) -> {j['out']}",
              flush=True)
        if device == "mps":
            torch.mps.empty_cache()


if __name__ == "__main__":
    main()
