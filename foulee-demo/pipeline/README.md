# Foulée content pipeline (Revision 2: US rap only)

Builds `web/public/catalog.json` and `web/public/audio/tracks/<id>.mp3` (30 s Deezer previews of
American hip-hop/rap, analysed with beat_this). Local demo only, never deployed.

Tracks are either **half-time** (70–100 BPM, `stepsPerBeat: 2`) or **full-time** (120–200 BPM,
`stepsPerBeat: 1`); pace in steps/min = `bpm × stepsPerBeat`.

## Setup (once)
```sh
cd foulee-demo/pipeline
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python requests numpy librosa soundfile torch torchaudio \
  https://github.com/CPJKU/beat_this/archive/main.zip
```
`ffmpeg` must be on PATH (click tracks). The beat_this `final0` checkpoint (~80 MB) downloads to
`~/.cache/torch/hub/checkpoints/` on first run.

## Run
```sh
.venv/bin/python fetch.py               # Deezer API -> cache/candidates.json + cache/previews/*.mp3
.venv/bin/python analyse.py             # beat_this -> cache/raw_beats.json (cached) + cache/analysis.json
.venv/bin/python select_tracks.py       # picks 22 (--n), copies mp3s, deletes stale ones, writes catalog.json
.venv/bin/python validate.py            # asserts + checks/<id>_click.mp3 (exit 1 on any problem)
.venv/bin/python cleanup.py             # deletes cached previews that were not selected
```
- Sources (`fetch.py`): exact artist+title searches for famous tracks (`SEEDS` = requested list
  incl. Drake "NOKIA", `SEEDS2` = extra classics), plus a few US rap playlists. Seeds not found on
  Deezer are written to `cache/missing_seeds.json`. Known non-US artists are dropped (`NON_US_ARTISTS`).
- Swap a track: `select_tracks.py --exclude 12345,67890`, then `validate.py`. Needs the candidate
  previews: if `cleanup.py` already ran, re-run `fetch.py` first (preview URLs expire, so fetch
  always downloads right away; beat_this results stay cached, so `analyse.py` is then ~20 s).
- Selection (`select_tracks.py`): must-haves (`MUST_HAVE`, NOKIA) first, then ≥ 2 per range
  (70–75, 76–80, 81–85, 86–90, 91–95, 96–100, full-time), scarcest range first, ranked by fame
  (Deezer rank + bonus for requested seeds) minus penalties for unsteady beats, unclear downbeats,
  halved tracks and tempos on a range edge; then up to 4 quiet tracks ≤ 82 BPM (rank ≥ 300k);
  then extras. Max 3 tracks per artist. Playlist tracks only count if the artist is in
  `US_RAP_ARTISTS`; titles with slurs/swearing are skipped (`EXCLUDE_TITLES`).

## What the analysis does
- beat_this (`final0`, CPU, no DBN) gives beats + downbeats; tempo from the median beat interval.
- 135–205 raw BPM → halved to 70–100 (keep every other beat, on the downbeats' parity), `stepsPerBeat 2`.
- 120–135 raw BPM → kept as is (full-time), `stepsPerBeat 1`.
- 60–69.5 raw BPM (beat_this locked onto half tempo, e.g. goosebumps, Hotline Bling) → in-between
  beats added → 120–139 full-time, `stepsPerBeat 1`.
- Anything else (e.g. 100–119 BPM) is rejected.
- Drop up to 3 off-grid beats at each end (preview fade-in/out), then reject tracks where any beat
  interval is > 10 % off the median or CV > 4.5 %.
- beat_this times are quantised to 20 ms, so beats are refined by a local linear fit (±4 beats) and
  `bpm` = 60 / regression slope (agrees with the median interval to < 2 %).
- Downbeats: a regular 4/4 grid (every 4th beat) whose phase is voted by beat_this downbeats
  (ties, e.g. after halving, broken by low-frequency kick energy). Need ≥ 8 downbeats.
- `hookStart`: downbeat starting the loudest 4-bar RMS window, within [3 s, duration − 4 bars].
- `energy`: mean RMS (ignoring 1.5 s at each end) min–max normalised over the final set;
  `calm`: the 4 lowest-energy half-time tracks with bpm ≤ 82.

## Validation
`validate.py` checks schema keys (incl. `stepsPerBeat`), files exist, beats/downbeats strictly
increasing and inside the clip, bpm within 2 % of median and mean beat interval, bpm range matches
`stepsPerBeat`, `bpm × stepsPerBeat` within the 120–200 spm slider, downbeats ⊂ beats, ≥ 8
downbeats, `hookStart` is a downbeat in [3 s, duration − 4 bars], calm tracks half-time ≤ 82 BPM,
≥ 2 tracks per half-time range, audio folder == catalog.

`checks/<id>_click.mp3`: high click on downbeats, softer click on other beats, low long beep at
`hookStart`. If clicks drift or the high click is not on the "one", exclude the track and re-select.

Times are seconds from the start of the mp3 as decoded by libsndfile/mpg123 (encoder delay
removed, like browsers do), so they line up with `decodeAudioData` in the web app.

## Revision 3: more styles + tags
```sh
.venv/bin/python fetch_styles.py     # tags.STYLE_SEEDS (R&B, pop, electro, rock, calm) -> merged into cache/candidates.json
.venv/bin/python analyse.py          # beat_this on the new previews (old ones cached)
.venv/bin/python select_tracks.py    # the 22 US-rap tracks + tags.STYLE_PICKS (28), tags on every track
.venv/bin/python validate.py
```
- Every track now has `genre` ('rap-us','rnb','pop','electro','rock'), `era` ('90s','2000s','2010s','2020s')
  and `moods` (subset of 'motivation','energie','detente','focus','fun'). Old tracks: `tags.EXISTING_TAGS`.
- 50 tracks: 22 rap-us, 10 rnb, 10 pop, 3 electro, 5 rock; 11 full-time. Mariah Carey "All I Want for
  Christmas Is You" (62710442, gym gag) and "We Belong Together" (2511970, calm).
- `calm`: 6 lowest-energy half-time tracks ≤ 82 BPM that are US rap or tagged `detente`.
- `select_tracks.py --no-styles` rebuilds the Revision 2 rap-only catalog. Rev 2 catalog backup: `cache/catalog.rev2.json`.
