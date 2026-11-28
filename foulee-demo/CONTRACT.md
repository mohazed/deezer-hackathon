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
