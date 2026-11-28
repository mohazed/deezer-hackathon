"""Run moshi_mlx.run_tts with settings that fit an 8 GB Apple Silicon Mac.

- Caps the MLX buffer cache so the freed bf16 weights are released after
  quantization (otherwise ~5 GB stays resident and the machine swaps).
- Mixed quantization: run_tts quantizes the depformer first, then each main
  transformer layer, all with `--quantize` bits. 4-bit everywhere fits in memory
  but ruins the audio (noise / clipping), 8-bit everywhere does not fit next to
  other apps. Env FOULEE_DEP_BITS / FOULEE_MAIN_BITS choose bits per part
  (default: depformer 8, main transformer 4).
"""
import os
import sys

import mlx.core as mx
import mlx.nn as nn

mx.set_cache_limit(256 * 1024 * 1024)

import moshi_mlx.run_tts as rt  # noqa: E402

DEP_BITS = int(os.environ.get("FOULEE_DEP_BITS", "8"))
MAIN_BITS = int(os.environ.get("FOULEE_MAIN_BITS", "4"))
_orig_quantize = nn.quantize
_calls = {"n": 0}


def _quantize(module, *args, bits=None, **kw):
    bits = DEP_BITS if _calls["n"] == 0 else MAIN_BITS
    _calls["n"] += 1
    out = _orig_quantize(module, *args, bits=bits, **kw)
    mx.eval(module.parameters())
    mx.clear_cache()
    return out


rt.nn.quantize = _quantize  # run_tts does `import mlx.nn as nn`

if __name__ == "__main__":
    sys.argv[0] = "moshi-tts"
    rt.main()
