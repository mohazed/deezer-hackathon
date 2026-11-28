# voice/ — Foulée coach lines (English, CONTRACT.md Revision 2)

Generates the hype-coach, artist and friend voice lines for the web engine.

Outputs:
- `../web/public/audio/voice/<id>.mp3`: mono 44.1 kHz 128k mp3, trimmed, about -16 LUFS, peaks limited
- `../web/public/voice.json`: `{ "voice": "chatterbox" | "kyutai-tts" | "gradium" | "macos-say", "variant": "<name>", "lines": [{id, role, text, file, duration}] }`
- `../web/public/voice-compare.html` and `../web/public/audio/voice/compare/<variant>/*.mp3`: a page for listening to the variants side by side (dev server: `/voice-compare.html`)

## Pick a variant

1. Open `http://localhost:<vite port>/voice-compare.html` and listen to the 4 sample lines (welcome, rhythm_warning, slowing_beat, speeding_beat) for each variant.
2. Regenerate the whole set with the one you like:
   ```bash
   cd foulee-demo/voice
   .venv/bin/python generate.py --variant cb-0.9      # or cb-0.6, cb-0.75, kyutai-happy, say, gradium
   ```
   This takes about 15 minutes for Chatterbox on CPU and 4 minutes for Kyutai. Raw wavs are cached per variant in `raw/<variant>/`, so add `--force` to re-run TTS.

| variant | engine / settings |
|---|---|
| `cb-0.6` | Chatterbox, exaggeration 0.6, cfg_weight 0.5: expressive, natural pace |
| `cb-0.75` | Chatterbox, exaggeration 0.75, cfg_weight 0.4: **default, currently in the app** |
| `cb-0.9` | Chatterbox, exaggeration 0.9, cfg_weight 0.3: most hyped, fastest |
| `kyutai-happy` | Kyutai TTS 1.6B (moshi-mlx, depformer 8-bit, main transformer 4-bit) with expresso "happy" voices |
| `say` | macOS `say` (Reed, Rocko, Samantha): robotic, last resort |
| `gradium` | Gradium API, needs `GRADIUM_API_KEY` (see below) |

Lower Chatterbox `cfg_weight` means faster, punchier delivery. Higher `exaggeration` means more emotion. Per-line tweaks live in `CB_DELTA`: `rhythm_warning` gets a little less exaggeration and more cfg for a teasing, slightly slower read, and `slowing_beat` and `speeding_beat` get less cfg so they are quick.

Other commands:
```bash
.venv/bin/python generate.py --compare cb-0.6,cb-0.9,kyutai-happy   # sample lines + rebuild compare page
.venv/bin/python generate.py --only welcome,steady                  # regenerate some lines (default variant)
.venv/bin/python generate.py --post-only                            # redo ffmpeg + json from the raw wavs
.venv/bin/python generate.py --validate
.venv/bin/python generate.py --list-variants
```

## Setup

Two venvs, because Chatterbox (torch) and moshi-mlx don't share dependencies:
```bash
uv venv --python 3.12 .venv     && uv pip install --python .venv/bin/python moshi-mlx
uv venv --python 3.12 .venv-cb  && uv pip install --python .venv-cb/bin/python chatterbox-tts "setuptools<81"
```
`setuptools<81` provides `pkg_resources`, which Chatterbox's Perth watermarker needs. Model downloads go to the Hugging Face cache: `ResembleAI/chatterbox` (about 3.2 GB) and `kyutai/tts-1.6b-en_fr` (about 3.8 GB). Reference clips are downloaded into `refs/`. You also need `ffmpeg` and `ffprobe`.

### 8 GB Mac notes
- **Chatterbox** (`chatterbox_runner.py`) runs on **CPU** by default, at about 50 s per line. On MPS the process grew to about 10 GB and took about 180 s per line because of swapping. Set `FOULEE_CB_DEVICE=mps` to try MPS anyway.
- **Kyutai** (`kyutai_runner.py`) uses mixed quantization: the depformer at 8 bits, the main transformer at 4 bits (env `FOULEE_DEP_BITS` and `FOULEE_MAIN_BITS`). With 4 bits everywhere the audio is broken, and with 8 bits everywhere the machine swaps. It also caps the MLX buffer cache and starts a fresh process every 4 lines.

## Voices and licences

| role | reference clip (`kyutai/tts-voices`, `expresso/`) | speaker |
|---|---|---|
| coach and countdown | `ex03-ex01_happy_001_channel1_334s.wav` | Expresso ex03 (male), "happy" style |
| artist | `ex01-ex02_fast_001_channel1_104s.wav` | Expresso ex01 (male), "fast" style |
| friend | `ex04-ex02_happy_001_channel1_118s.wav` | Expresso ex04 (female), "happy" style |

- **Expresso dataset** (Meta AI, Nguyen et al. 2023), distributed through kyutai/tts-voices: **CC-BY-NC 4.0**. Non-commercial use only, and it must be credited, e.g. "Voices: Expresso dataset (CC-BY-NC 4.0)". That's fine for this demo, but replace the voices before any commercial use.
- **Chatterbox** (Resemble AI): MIT licence. Every output carries Resemble's inaudible Perth watermark.
- **Kyutai TTS 1.6B**: CC-BY 4.0 weights.
- The genders above are inferred from pitch, since I could not listen to the clips. Check them on the compare page.

## Lines

Texts live in `LINES` in `generate.py`. `TTS_TEXT` can override the spelling sent to the TTS. `pace_up` and `pace_down` are aliases: copies of `speeding_beat` and `slowing_beat`.

The countdown is generated once as `"Three! Two! One! Go!"` and split on the pauses (`split_countdown()`), because single words tend to come out with a long tail. If the split doesn't find exactly 4 words of 0.66 s or less, the per-word clips are used instead, sped up with `atempo` (up to 1.5x) if needed. All countdown clips stay at or under 0.7 s.

## Post-processing (`postprocess()`)
1. Convert to mono 44.1 kHz, high-pass at 70 Hz, and trim silence at the start and end (-42 dB).
2. On every line except the countdown, shorten internal pauses to 0.22 s.
3. Speed up `slowing_beat` and `speeding_beat` if they are longer than 2 s (`MAX_DUR`, up to 1.3x).
4. Measure loudness with `ebur128` (estimated from RMS for very short clips), apply gain to reach -16 LUFS, run a limiter at 0.89, and add a 5 ms fade-in and a 30 ms fade-out.
5. Encode with libmp3lame at 128k. Durations in `voice.json` come from `ffprobe` on the final mp3.

## Gradium (optional, not tested: no key)

`generate_gradium.py` implements the documented REST endpoint `POST https://api.gradium.ai/api/speech/tts` (`x-api-key` header; body `text`, `voice_id`, `output_format`, `only_audio`, `json_config`).

What the official docs say about expressiveness, as of Nov 2026:
- **No emotion or exaggeration parameter.** `json_config` only has `temp` (0–1.4, more varied delivery), `padding_bonus` (-2 to 4, negative is faster), and `rewrite_rules`.
- **Expressiveness comes from the voice you pick.** The library includes energetic English voices, e.g. *William* (en-AU), which the docs describe as sounding "like an energetic high school coach", *Anthony* (en-AU, "MC-style energy") and *Amanda* (en-GB, "joyful and hip"). Those are the defaults in `generate_gradium.py`, with `temp 0.9` and `padding_bonus -0.5`. Most US-accent voices in the list are described as warm or calm.
- **Voice Design** (`POST /voice-generator/generate`) creates a voice from a text description of up to 500 characters (e.g. "hype American running coach, loud, excited"). You audition the candidates, then convert one into a `voice_id`. That is probably the best way to get a US hype coach on Gradium.
- **Custom voices** can be cloned from a short audio sample.
- A beta model can be selected with `model_name: "gradium-tts-beta-202611"`.

To try it: `GRADIUM_API_KEY=... .venv/bin/python generate.py --compare gradium`, then `--variant gradium`.

---
# Coaches (CONTRACT.md Revision 3)

10 preset coaches, each = a voice + a personality prompt. Everything here works offline.

| id | name | lang | offline voice | `say` fallback (voice, rate) | gradiumVoiceId (flagship library) |
|---|---|---|---|---|---|
| hype-us | Hype coach US | en | Chatterbox (expresso ex03 happy) | Rocko, 205 | William `VeVmpxxbyJiWrGNG` |
| grande-soeur | La grande sœur | fr | Kyutai `unmute-prod-website/developpeuse-3` | Flo (French (France)), 195 | Ninon `qtPlUYAZ4EJDuWMm` |
| sergent | Le sergent | en | Kyutai `expresso/ex03 angry` | Ralph, 215 | Russell `_6Aslh2DxfmnRLmP` |
| pote-quartier | Le pote du quartier | fr | Kyutai `unmute-prod-website/fabieng` | Thomas, 205 | Baptiste `rqqeErpASHVQXHDd` |
| commentateur | Le commentateur | en | Kyutai `expresso/ex01 fast` | Daniel (English (UK)), 215 | Damon `KUpE0JVhjiIzp1Fk` |
| zen | Le zen | fr | Kyutai `cml-tts/fr/5476` (calm, female) | Sandy (French (France)), 160 | Clémence `m8gFF1h4OyN25fRO` |
| rappeur-egotrip | Le rappeur egotrip | en | Kyutai `expresso/ex03 sarcastic` | Reed (English (US)), 210 | Anthony `2V3TjbyQGPlkY6ON` |
| mamie | La mamie | fr | Kyutai `cml-tts/fr/12205` (lower female) | Grandma (French (France)), 175 | Armelle `pkd14k7C5fDFWB7y` (no elderly flagship voice: use Voice Design for a real grandma) |
| prof-philo | Le prof de philo | fr | Kyutai `cml-tts/fr/4193` (deep male) | Jacques, 180 | Lucien `LIv4NaG8ay4Mhqtd` |
| speaker-salle | Le speaker de salle | en | Kyutai `expresso/ex01 projected` | Fred, 185 | Harvey `yk2FCQroF3f6O5Zg` |

Gradium ids come from the flagship list at docs.gradium.ai/guides/voices/flagship-voices (28 Nov 2026), one distinct
voice per coach. They are untested (no key on this machine). Kyutai voices are picked by pitch only (nobody listened yet).
Render the Kyutai lines with `python3 voice/build_coaches.py --kyutai` (~10 s per line, ~6 min per coach on an 8 GB Mac);
any line Kyutai has not rendered falls back to `say` for that coach.

Files:
- `coaches/lines.json`: **source of truth**: name, tagline, prompt, voices, and every line text per coach
  (Revision 2 run ids, gym ids, `run_target_cadence` + `cadenceTemplate` expanded to `run_target_cadence_150..195`).
- `build_coaches.py`: renders it to `web/public/audio/coaches/<id>/<lineId>.mp3` (mono, 64 kbps, trimmed,
  loudness-matched, countdown ≤ 0.66 s) + `<id>/voice.json`, and writes `web/public/coaches.json`.
  `pace_up`/`pace_down` are copies of `speeding_beat`/`slowing_beat`. `artist_km5`/`friend_cheer` point to the shared
  artist/friend clips in `audio/voice/` (same for every coach). Raw TTS output is cached in `raw/coaches/<engine>/`
  keyed by a hash of voice + text, so editing one line only re-renders that line.
- `write_lines.py`: Claude (`claude-sonnet-5-5`) writes a full line bank from a custom prompt (needs `ANTHROPIC_API_KEY`).
- `../web/server/coachLines.ts`: `POST /api/coach-lines` handler; spawns `write_lines.py --render` into
  `audio/coaches/custom-<hash>/`. Returns 501 without `ANTHROPIC_API_KEY`. `{probe: true}` returns `{available}` so the entry screen can say, before Go, that an edited or custom prompt will not be applied offline; a custom prompt then borrows the closest preset (`closestCoach` in `web/src/coach/index.ts`) and the session shows that coach's name, not "Mon coach".

Commands (from `foulee-demo/`, plain `python3`, needs ffmpeg):
```bash
python3 voice/build_coaches.py                     # all coaches, best engine available
python3 voice/build_coaches.py --only zen,mamie
python3 voice/build_coaches.py --validate
python3 voice/build_coaches.py --chatterbox --only hype-us   # render hype-us's new lines with Chatterbox (~1 min/line)
```

## Re-render every coach with Gradium (once the key arrives)
1. Replace the `REPLACE_*` `gradiumVoiceId` values in `coaches/lines.json` with real voice ids (French voices for the
   `fr` coaches; pick them in the Gradium voice library or create them with Voice Design from the coach prompt).
   Coaches still on `REPLACE_*` keep their `say` voice in auto mode.
2. One command:
   ```bash
   GRADIUM_API_KEY=... python3 voice/build_coaches.py --engine gradium --force
   ```
   (`--engine gradium` also replaces hype-us's Chatterbox lines; drop it to keep them: auto mode uses Gradium only
   for coaches with a real voice id.) Then `--validate`, and reload the app.
