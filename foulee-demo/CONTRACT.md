# Foulée demo — shared contract

Every agent working in this folder follows this file. Do not change a schema or API here without telling the coordinator.

## What we build (3-hour demo, runs locally, never deployed publicly)
A web app that simulates a running DJ. No real running: a **pace slider** (120–200 steps/min) stands in for the runner.
- Music tempo follows pace. Hip-hop at half time: track BPM × 2 ≈ pace (70–100 BPM tracks ↔ 140–200 spm).
- Track changes are cut on a downbeat with a 1-bar crossfade. **Never time-stretch or alter tracks.**
- Steady pace: when a 30 s preview has < 2 bars left, crossfade to another track at the same tempo.
- Pace change: wait 1.5 s for it to settle; if |bpm×2 − pace| / pace > 4 %, change track on next downbeat.
- **Sprint**: coach says "trois / deux / un / go" on four consecutive beats; the next track's hook starts exactly on "go".
- **Récupération**: pace eases to ~140 spm, coach line, crossfade to the calmest track near 70–75 BPM. "Reprendre" restores the previous pace.
- **Artist cheer**: artist voice line on the next downbeat; music ducks under every voice line.

## Folder layout
```
foulee-demo/
  CONTRACT.md            this file
  pipeline/              Python: Deezer fetch + preview download + beat_this analysis   (owner: content agent)
    .venv/               its own venv (uv)
  voice/                 Python: coach line generation                                  (owner: voice agent)
    .venv/               its own venv (uv)
  web/                   Vite + React + TS
    public/catalog.json  written by pipeline
    public/voice.json    written by voice
    public/audio/tracks/<deezerId>.mp3
    public/audio/voice/<lineId>.mp3
    src/engine/          Web Audio engine + types + mock data                           (owner: engine agent)
    src/ui/              visual components and styles                                   (owner: design session)
    src/App.tsx          engine agent makes a plain working version; design session restyles it later
```
Only touch your own folder. Disk is tight (~16 GB free, 8 GB RAM, Apple M2): no downloads over 4 GB, clean caches you don't need.

## `web/public/catalog.json`
```json
{
  "generatedAt": "ISO date",
  "tracks": [
    {
      "id": 1109731,
      "title": "Lose Yourself",
      "artist": "Eminem",
      "cover": "https://e-cdns-images.dzcdn.net/images/cover/.../250x250-000000-80-0-0.jpg",
      "file": "audio/tracks/1109731.mp3",
      "duration": 30.0,
      "bpm": 86.1,
      "beats": [0.41, 1.11],
      "downbeats": [0.41, 3.21],
      "hookStart": 12.3,
      "energy": 0.72,
      "calm": false
    }
  ]
}
```
- times in seconds from the start of the mp3; `hookStart` is a downbeat time.
- `energy` 0–1 (mean RMS, normalised across the catalog); `calm: true` for the lowest-energy tracks usable in Récupération.
- Target ≈ 16 tracks, at least 2 per BPM range: 70–75, 76–80, 81–85, 86–90, 91–95, 96–100.

## `web/public/voice.json`
```json
{ "voice": "kyutai-tts | gradium | macos-say", "lines": [
  { "id": "countdown_3", "role": "countdown", "text": "Trois !", "file": "audio/voice/countdown_3.mp3", "duration": 0.6 }
]}
```
Required line ids (French): `welcome`, `countdown_3`, `countdown_2`, `countdown_1`, `countdown_go`, `sprint_end`, `recup_start`, `recup_end`, `pace_up`, `pace_down`, `steady`, `artist_km5`, `friend_cheer`.
Roles: `coach`, `countdown`, `artist`, `friend`. Countdown clips must be short (≤ 0.7 s) so each fits on one beat.

## Engine API (`web/src/engine/index.ts`)
```ts
export type Mode = 'run' | 'recup' | 'sprint';
export interface Track { id: number; title: string; artist: string; cover: string; file: string;
  duration: number; bpm: number; beats: number[]; downbeats: number[]; hookStart: number; energy: number; calm: boolean; }
export interface VoiceLine { id: string; role: 'coach'|'countdown'|'artist'|'friend'; text: string; file: string; duration: number; }
export interface EngineEvent { t: number; type: 'start'|'track_change'|'pace_change'|'sprint'|'recup_on'|'recup_off'|'voice'|'artist_cheer'|'stop'; label: string; }
export interface EngineState {
  playing: boolean; pace: number; mode: Mode;
  current: Track | null; next: Track | null;
  trackBpm: number | null;            // current track bpm
  matchRatio: number | null;          // pace / (bpm*2), 1.0 = perfect
  positionSec: number;                // position in current track
  voice: VoiceLine | null;            // line currently speaking
  ducking: boolean;
  events: EngineEvent[];              // newest last, keep last 50
}
export interface Engine {
  start(): Promise<void>;             // call from a user gesture
  stop(): void;
  setPace(spm: number): void;
  setRecup(on: boolean): void;
  sprint(): void;
  artistCheer(): void;
  friendCheer(): void;
  getState(): EngineState;
  subscribe(fn: (s: EngineState) => void): () => void;
  onBeat(fn: (b: { index: number; isDownbeat: boolean }) => void): () => void;   // fires on the audible beat
  onStep(fn: () => void): () => void;  // simulated footstep at `pace`, phase-locked to beats when matched
}
export function loadEngine(): Promise<Engine>;   // fetches catalog.json + voice.json, decodes audio
export const mockState: EngineState;             // for UI work without audio
```

---
## Revision 2 (user feedback, 28 Nov) — overrides anything above that conflicts

**Content:** American hip-hop/rap only (no French rap, no lo-fi instrumentals). Must include "NOKIA" by Drake plus big rap classics. Calm tracks = the lowest-energy US rap tracks at ≤ 82 BPM.
Tracks may be **half-time (70–100 BPM, 2 steps per beat)** or **full-time (120–200 BPM, 1 step per beat)**. New catalog field: `"stepsPerBeat": 1 | 2` (pace = bpm × stepsPerBeat).

**Language:** the coach now speaks **English** (US rap). Voice lines (ids → text, adjust delivery not meaning):
- `welcome` "Let's go! I'm locking the beat to your steps."
- `countdown_3` "Three!" · `countdown_2` "Two!" · `countdown_1` "One!" · `countdown_go` "Go!" (each ≤ 0.7 s)
- `sprint_end` "Yeah! That's what I'm talking about. Now breathe."
- `recup_start` "Recovery time. Breathe in, shake out those shoulders."
- `recup_end` "Alright, let's get back in it!"
- `steady` "Hold that pace, you're locked in."
- `rhythm_warning` "You're losing your rhythm... imma slow the beat if you don't bring it back."
- `back_on_beat` "There it is! Back on the beat."
- `slowing_beat` "Aight, I'm slowing the beat."
- `speeding_beat` "Oh, you want it faster? Speeding it up!"
- `pace_up` / `pace_down`: keep as aliases of `speeding_beat` / `slowing_beat`
- `artist_km5` (artist) "Five K! I'm running with you, don't stop now!"
- `friend_cheer` (friend) "Let's gooo! We're so proud of you!"
The coach must sound human and energetic (hype running coach), not flat.

**Engine behaviour changes:**
- Duck music much lower under any voice line (≈ 0.12 gain, i.e. about −18 dB).
- Pace drops > 4 % below the track (sustained 1.5 s): say `rhythm_warning` once, start a grace period (~2 bars after the line ends). Back within ±4 % → `back_on_beat`, no change. Still slow at the end → **walkman transition** to a slower track while the coach says `slowing_beat`.
- Pace rises > 4 % above the track (sustained 1.5 s): **walkman transition** to a faster track while the coach says `speeding_beat` (no warning).
- **Walkman transition** (user request, the one exception to "never alter tracks"): in the middle of the transition the outgoing music skips like a cassette walkman — short stutters/repeats, wow-and-flutter pitch wobble, a tape slow-down (when slowing) or tape speed-up (when speeding), plus a mechanical click/hiss layer — for ~1.5–2 s, then the new track lands on its downbeat. Récupération and Sprint keep their own transitions (no walkman FX).
- New state fields: `rhythmWarning: boolean` (true during the grace period), `stepsPerBeat: 1 | 2` (current track), `transition: 'none' | 'crossfade' | 'walkman' | 'hook'`.

---
## Revision 3 (plan v3, 28 Nov) — entry screen, coaches, gym mode, run goal. Overrides anything above that conflicts.

Plan: https://claude.ai/artifact/BT5iVRdm5yNHypn1hrZDuC . Shared types: `web/src/session/types.ts` (coordinator-owned, read it).
No Gradium key and no LLM key on this machine: everything must work **offline** with fallbacks; Gradium / Claude are used only when `GRADIUM_API_KEY` / `ANTHROPIC_API_KEY` are set.

### Lanes and file ownership (never edit another lane's files)
| Lane | Owns |
|---|---|
| 1 · Home + entry | `web/src/App.tsx`, `web/src/ui/**` (incl. `Lecteur.tsx`, `hooks.ts`, `foulee.css`), `web/src/ui/home/**` |
| 2 · Coach | `voice/**`, `web/src/coach/**`, `web/public/coaches.json`, `web/public/audio/coaches/**`, `web/server/coachLines.ts` |
| 3 · Gym | `web/src/gym/**` |
| 4 · Music + Run | `pipeline/**`, `web/src/engine/**`, `web/src/playlist/**`, `web/public/catalog.json`, `web/public/audio/tracks/**`, `web/vite.config.ts`, `web/server/musicPrompt.ts` |

### Interfaces between lanes
- **Lane 4 → all** (`web/src/playlist/index.ts`):
  `loadCatalog(): Promise<Track[]>` · `buildPlaylist(prefs: MusicPrefs, catalog: Track[]): Promise<Track[]>` (≥ 8 tracks, always non-empty: fall back to the full catalog) · `parseMusicPrompt(text: string): Promise<MusicPrefs>` (calls `POST /api/music` when it answers 200, else a local keyword parser) · `MUSIC_OPTIONS = { genres, eras, moods }` (labels for the toggle buttons) · `calibrateStride(samples: {cadence: number; speedMps: number}[]): number` (m/step) · `targetCadenceFor(goal: RunGoal, strideM: number): number` (spm) · `simulatedCalibration(): {cadence, speedMps}[]` (demo data).
  `Track` gains optional `genre?: string; era?: string; moods?: string[]`.
- **Lane 4 engine**: `loadEngine(opts?: { trackIds?: number[]; voiceUrl?: string; targetCadence?: number | null }): Promise<Engine>` — no longer a singleton when opts are given (keep the no-arg call working). `Engine.setTargetCadence(spm: number | null)`: when set, pick tracks matching the target cadence instead of the live pace; the existing rhythm_warning / slowing logic fires when pace drops below the target. `EngineState.targetCadence: number | null`. Run-goal voice line ids it may play: `run_target_cadence` (generic) and `run_target_cadence_<n>` for n = 150,155,…,195 (play the nearest that exists).
- **Lane 2 → all** (`web/src/coach/index.ts`): `loadCoaches(): Promise<Coach[]>` (reads `/coaches.json`, 10 coaches from the plan) · `DEFAULT_COACH_ID = 'hype-us'` · `prepareCoach(coachId: string, customPrompt?: string): Promise<{ voiceUrl: string; generated: boolean }>` (calls `POST /api/coach-lines` when available; else returns the preset's pre-rendered voiceUrl). Each coach's `voice.json` lives at `/audio/coaches/<id>/voice.json`, same schema as `public/voice.json`, with **all** Revision 2 line ids plus gym ids: `gym_countdown` (10 s intro), `gym_set_start`, `gym_set_end`, `gym_rest_start`, `gym_rest_nudge_1..3`, `gym_rest_10s`, `gym_exercise_done`, `gym_session_done`, `gym_pause`, `gym_resume`, and the `run_target_cadence*` ids above.
  Server handler: `web/server/coachLines.ts` exports `default async function handle(body: {coachId: string; prompt: string}): Promise<{status: number; json: unknown}>` (501 when no keys).
- **Lane 4 vite.config.ts** registers a dev middleware: `POST /api/music` → `web/server/musicPrompt.ts` (same handler signature, body `{text}`), `POST /api/coach-lines` → `web/server/coachLines.ts`. Also serve on `--host` for phone tests.
- **Lane 3 → lane 1** (`web/src/gym/index.ts`): `export function GymSetup(props: { value: GymProgram; onChange(p: GymProgram): void })` and `export function GymSession(props: { config: SessionConfig; tracks: Track[]; voiceUrl: string; onExit(): void })`. Own Web Audio player (do not import the run engine), beeps synthesised with OscillatorNode, earbud Play/Pause via the Media Session API.
- **Lane 1** owns navigation (plain React state, no router lib): Home (static fake Deezer) → Foulée tile → Entry (music chatbot + toggles, coach picker with editable prompt, mode Run/Gym, run goal or gym setup) → Run (`Lecteur`, engine created with `loadEngine({ trackIds, voiceUrl, targetCadence })`, calibration in the first 3 min simulated) or Gym (`GymSession`) → Summary.
- Coaches language: hype-us, rappeur-egotrip, sergent, commentateur, speaker-salle speak **English**; grande-soeur, pote-quartier, zen, mamie, prof-philo speak **French**.

---
## Revision 4 (integration, 28 Nov) — APIs added by the v3 lanes. Additive; overrides nothing above.

### Engine (`web/src/engine`, all optional on the interface so mocks keep compiling)
- `engine.pause?()` suspends the AudioContext; `start()` resumes the same track at the same position (scheduled actions kept); `stop()` works from paused. `EngineState.paused?: boolean`.
- `EngineState.countdown?: '3'|'2'|'1'|'GO'|null`: sprint glyph, set when each count is **heard** (`outputLatency` compensated), held until the next one. Countdown clips never overlap: coach clips on consecutive beats → every 2 beats → shared clips → every 4 beats → beeps (`chooseCountdown`, `planCountdown` in `timing.ts`). Sprint is disabled while counting.
- `await engine.setTracks?.(tracks)` replaces the pool `pick()` draws from; `await engine.addTracks?.(tracks)` adds to it (ids already loaded are skipped). Both decode first, keep the playing track, and stop the catalog.json poller from overwriting the pool. Tracks go through `sanitizeTrack` (beats synthesised from bpm if missing, `file` may be an absolute URL or `api/deezer/preview/<id>`).
- With a run goal, the walkman aims at `targetCadence`; when the playing track already matches, the music holds and the warning repeats after `TUNING.TARGET_REWARN` (20 s).

### Deezer + playlists (`web/src/playlist/index.ts`, `web/src/deezer/**`, `web/server/deezer.ts`)
- Dev proxy (Vite only, no key): `GET /api/deezer/search?q=&limit=`, `/track/:id`, `/playlist/:id?limit=`, `/album/:id`, `/artist/:id/top`, `/artist/:id/related`, `/chart`, `/resolve?url=`, `/preview/:id` (mp3, CORS `*`, Range, fresh signed URL, falls back to `public/audio/tracks/<id>.mp3`).
- `importDeezerPlaylist(ref, { limit?, concurrency?, onProgress?(p: ImportProgress), onTrack?, signal?, engine? }) → { title, cover, tracks, failed, noPreview }`; `ref` = playlist/album/artist/track URL (any locale), short link, or bare playlist id. `startImport(ref, opts)` = same as a `useSyncExternalStore` job.
- `searchDeezer(q, { limit?, analyse?: true })` → engine-ready tracks (without `analyse`, `beats: []` = not playable). `deezerChart(limit)`.
- Beats for Deezer tracks are estimated in the browser (`deezer/beats.ts`, cached in localStorage `foulee.analysis.v2`); `FouleeTrack.analysed: 'beat_this' | 'browser'`, `beatConfidence`, `origin`.
- `adaptiveNext({ mode: 'run'|'recup'|'sprint'|'gym_set'|'gym_rest', cadence?, targetCadence?, pool, currentId?, recentIds?, prefs?, elapsedSec? }, { maxAnalyse?, enough? }) → { label, candidates[{track, score, reasons}], gap, added, … }`: finds a cadence gap in the pool and fills it from Deezer. Push `added` with `engine.addTracks`.
- Taste: `recordLike(t)`, `recordSkip(t)`, `getTaste()`, `topArtists()`, … stored in localStorage **`foulee.taste.v1`** (lane B owns this key). The Summary's own vote list lives in **`foulee.votes.v1`** (`stats/adapters.ts`) and forwards each vote to `recordLike/recordSkip`.

### Wiring done by the integrator
- Entry music sheet → `DeezerImport` → `stats/adapters.ts` (`importDeezer`, `searchTracks`, `parsePlaylistRef`) → lane B. Imported tracks go first in `Session.tracks`; the session's playlist name is the imported playlist's title.
- `RunScreen` calls `engine.addTracks(session.tracks)` once the engine is up (catalog.json-only engines would otherwise drop Deezer tracks), and `adaptiveNext` when the goal cadence is set and on every sprint / récup; the label shows as a "Playlist adaptative" pill under the calibration card, `added` tracks go to `engine.addTracks` and into the summary.
- Run timer counts only once the real engine plays (`mockState.playing` is true while loading).

### Gym (`web/src/gym`, `web/src/session/types.ts`)
- `ExercisePlan { id, name, sets, reps?, loadKg?, durationSec?, distanceLabel?, restAfterSetSec, restAfterExerciseSec, notes?, kind?: 'lift'|'station'|'run', surprise? }`; `GymProgram` gains `plan?`, `name?`, `templateId?`. `resolvePlan(program)` builds a plan from the legacy fields when `plan` is missing; `estimateDurationSec(plan)`.
- Templates (`TEMPLATES`): Push, Pull, Legs, Full body débutant, Hyrox standard (8 × 1 km + station, official order), Hyrox simulation courte, Ma séance. Saved programs in localStorage `foulee.gym.programs.v1`.
- `GymSession.onExit(stats?: GymStats)` with `{ durationSec, setsDone, exercisesDone, tracksPlayed, perExercise[{name, sets, reps, loadKg}], completed }` → `GymScreen` → `normalizeGymStats` → Summary. `primeGymAudio()` is called inside the "Lancer la séance" tap in gym mode.
- Entry gym row shows the program name and the estimated minutes.
