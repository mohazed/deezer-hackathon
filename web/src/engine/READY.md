# Engine READY (Revision 2)

The engine implements the CONTRACT.md Engine API plus the Revision 2 changes. The engine agent owns only `src/engine/`; `App.tsx` and `src/ui/` belong to the design session.

## How to use
```ts
import { loadEngine, mockState, TUNING, trackCadence, stepsOf, type Engine, type EngineState } from './engine';
const engine = await loadEngine();          // singleton (StrictMode-safe)
await engine.start();                        // call from a click (AudioContext)
engine.subscribe(s => ...); engine.getState();
engine.onBeat(({ index, isDownbeat }) => ...); engine.onStep(() => ...);
```
State is immutable: each change produces a new object. `positionSec` updates at about 10 Hz. `mockState` has every field.

## New state fields (Revision 2)
| field | type | meaning |
|---|---|---|
| `rhythmWarning` | `boolean` | true from the `rhythm_warning` line until the runner is back on the beat or the walkman starts |
| `stepsPerBeat` | `1 \| 2` | steps per beat of the current track: 2 = half-time (pace = bpm × 2), 1 = full-time (pace = bpm). 2 when nothing is playing |
| `transition` | `'none' \| 'crossfade' \| 'walkman' \| 'hook'` | the transition in progress, from the moment it is planned until the new track has landed and its fade is done. `hook` = sprint |

`matchRatio` is now `pace / (bpm × stepsPerBeat)`. For a readout use `trackCadence(track)` or `trackBpm × stepsPerBeat`; do not hard-code "×2".
Event labels are in English from now on (e.g. "Losing rhythm — warning", "Back on the beat", "Walkman ↓ slowing to 78 BPM", "Track: NOKIA — 70 BPM", "Sprint!", "Recovery"). Event `type`s are unchanged: rhythm and walkman events use `pace_change`.

## Behaviour
- **Run mode, rhythm state machine** (`rhythm.ts`, unit-tested):
  - Pace more than 4 % below the track for 1.5 s: `rhythm_warning` plays once and `rhythmWarning` becomes true. Grace lasts until the line ends plus 2 bars.
  - Back within ±4 % during grace: `back_on_beat` plays and the warning clears. No track change.
  - Still slow when grace ends: walkman transition to a slower matching track while `slowing_beat` plays.
  - Pace more than 4 % above the track for 1.5 s: walkman transition to a faster track while `speeding_beat` plays. No warning.
  - If no better track exists, the engine logs "No slower/faster track available" and waits 8 s before retrying.
- **Walkman transition** (`walkman.ts`): over 1.8 s ending on the new track's downbeat, the outgoing music does:
  - 3 stutters (the same 120 ms grain repeated, with dropouts);
  - wow and flutter (playbackRate LFOs: ±4.5 % at 5.5 Hz and ±1.2 % at 14 Hz);
  - then a tape slow-down to rate 0.5 with a closing low-pass (slowing), or a speed-up to 1.9 followed by a reversed "rewind" chirp (speeding);
  - plus a synthesized mechanical layer: button clacks at both ends, motor whir, tape hiss.

  The new track then starts on its own downbeat at normal speed. The coach line plays over the effect and ducks the music. The FX sit on their own bus that is not ducked, so they stay audible under the voice. Everything is synthesized; there are no asset files.
- **Ducking**: music drops to 0.12 (about −18 dB) under every voice line: 40 ms attack, 300 ms release.
- **Steady** transitions keep the current track's cadence. Récup and Sprint keep their old transitions (crossfade and hook). In récup, the slider still uses the debounced crossfade.
- **Voice**: missing ids never crash. Lookup order: the real line, then the alias's real line (`pace_up` ↔ `speeding_beat`, `pace_down` ↔ `slowing_beat`), then English `speechSynthesis` (countdown lines become beeps).
- **Catalog**: `stepsPerBeat` defaults to 2 if missing. The dev loops (`?dev`) include one full-time 172 BPM track.

## Verified
- `tsc -b` is clean and `npm run build` succeeds.
- vitest: 46 tests in `selection`, `timing`, `rhythm`, `walkman`.
- In the browser on :5175, with both `?dev` and the real 22-track catalog:
  - warning, then back on beat with no change;
  - warning, then walkman slow (D on an outgoing downbeat, incoming at its first downbeat);
  - speeding, then walkman fast with no warning;
  - steady transition to a full-time 172 BPM track;
  - sprint (hook), récup in and out (crossfade, no rhythm false alarm during the pace ease);
  - duck gain measured at 0.12;
  - no console errors.

## TUNING (`engine.ts`, exported)
| constant | value | note |
|---|---|---|
| `DUCK_LEVEL` / `DUCK_ATTACK` / `DUCK_RELEASE` | 0.12 / 0.04 / 0.3 | |
| `RHYTHM_SUSTAIN` | 5 s | how long a drift must last |
| `RHYTHM_SETTLE_SEC` / `RHYTHM_SETTLE_SPM` | 3 s / 3 spm | a track change waits until the pace stopped moving |
| `TRACK_MIN_HOLD` | 10 s | no tempo change during the first 10 s of any track |
| `RHYTHM_GRACE_BARS` | 2 | grace after the warning line ends |
| `RHYTHM_RETRY` | 8 s | wait after "no better track" |
| `WALKMAN_DURATION` | 1.8 s | effect length, ends on the downbeat |
| `WALKMAN_STUTTERS` / `WALKMAN_GRAIN` / `WALKMAN_GRAIN_GAP` | 3 / 0.12 s / 0.015 s | |
| `WALKMAN_WOBBLE_SHARE` | 0.45 | share of post-stutter time spent wobbling before the ramp |
| `WALKMAN_WOW_HZ` / `WALKMAN_WOW_DEPTH` | 5.5 / 0.045 | |
| `WALKMAN_FLUTTER_HZ` / `WALKMAN_FLUTTER_DEPTH` | 14 / 0.012 | |
| `WALKMAN_SLOW_RATE` / `WALKMAN_FAST_RATE` | 0.5 / 1.9 | final tape speed |
| `WALKMAN_CHIRP` | 0.35 s | rewind chirp (speeding) |
| `WALKMAN_FX_LEVEL` / `WALKMAN_MECH_LEVEL` | 0.7 / 0.5 | |
| `WALKMAN_LAND_FADE` | 0.02 s | new track fade-in |
| `XFADE_SEC` / `XFADE_BARS_TEMPO_CHANGE` | 5 s / 0.5 bar | same-pace blend (ends with the outgoing track) / tempo-change blend |
| `SPRINT_FADE_IN` / `SPRINT_FADE_OUT_BARS` | 0.03 s / 0.5 | |
| `LOOKAHEAD` / `TICK_MS` / `MIN_LEAD` | 0.15 s / 25 ms / 0.3 s | scheduler |
| `PACE_DEBOUNCE` | 1.5 s | récup slider only |
| `SPRINT_BEATS` | 16 | |
| `RECUP_PACE`, `RECUP_TARGET_PACE`, `PACE_EASE_SEC` | 140, 145 spm, 3 s | |
Selection weights are in `selection.ts` (`scoreTrack`, all in cadence; tolerance 4 %, récup 10 %, recent = 4).

## Files
- `types.ts`: contract types
- `selection.ts`: cadence-based track choice
- `rhythm.ts`: warning/grace state machine
- `walkman.ts`: cassette FX
- `timing.ts`: beat grid and sprint math
- `engine.ts`: engine and `loadEngine`
- `assets.ts`: loading, fallbacks, aliases
- `devCatalog.ts`, `mock.ts`
- Tests: `*.test.ts`. Run `npm test`.

URL flags: `?dev` forces the dev loops, `?novoice` forces the voice fallback. Debug handle: `window.__foulee`.

## Known issues
- Walkman and crossfade parameters were chosen by reasoning, not by ear. Tune `WALKMAN_*` and `XFADE_*` on real speakers.
- While `voice.json` still holds the old French lines, the new ids (`rhythm_warning`, `back_on_beat`) are spoken by English speechSynthesis. That timing is approximate and its duck length is estimated. `slowing_beat`/`speeding_beat` reuse the French `pace_down`/`pace_up` mp3s until new audio exists. The engine keeps polling `voice.json` every 10 s and swaps in new lines automatically.
- `onBeat` keeps firing on the outgoing grid during the 1.8 s walkman FX, even though the audio is stuttering.
- A walkman transition that starts in the last ~2 bars of a preview can leave a gap before the new track lands.
- Pressing Sprint in the last ~2 bars of a preview can leave a short silence before "go". `sprint_end` can come up to 1 bar late.

## Revision 3
```ts
const engine = await loadEngine({ trackIds: config.playlist, voiceUrl: coach.voiceUrl, targetCadence: null });
engine.setTargetCadence(174);   // after calibration; null = follow the pace again
engine.dispose?.();             // when leaving the run screen
```
- `loadEngine(opts)` makes a fresh engine (decodes only `trackIds`; unknown ids → whole catalog) and disposes the
  previous opts-engine. `loadEngine()` without args is still the shared singleton.
- `voiceUrl`: coach voice.json. Line `file`s are resolved from the public root, then next to the voice.json.
  Missing voice.json → default `voice.json`. Speech fallback is French when voice.json has `"lang": "fr"`.
- `state.targetCadence`: when set, start / predictNext / resume pick tracks at the target instead of the pace;
  `setTargetCadence` while running crossfades to a target track (if the current one is > 4 % off) and plays the nearest
  `run_target_cadence_<n>` (else `run_target_cadence`, only real audio). Rhythm logic is unchanged and compares the pace
  with the playing track (≈ target): pace > 4 % below → `rhythm_warning` → `slowing_beat` walkman; pace > 4 % above →
  `speeding_beat` walkman. So keep the pace slider near the target after calling it.
- Tracks carry optional `genre`, `era`, `moods`.
