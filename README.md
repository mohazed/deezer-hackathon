# Cadence: your music follows your stride

Deezer hackathon project (codename Foulée) by Mohamed Zouad, Victor Lemaitre, Yanis Allal and Amine Rouibi. Cadence is a running and workout companion: it reads your step cadence and plays the Deezer track whose BPM matches it, while a voice coach talks you through the session.

## Demo video
[![Watch the Cadence demo](https://img.youtube.com/vi/pF5WpsRrRr8/maxresdefault.jpg)](https://youtu.be/pF5WpsRrRr8)

[Watch on YouTube](https://youtu.be/pF5WpsRrRr8)

## What it does
- **Run**: set a goal (distance, time or pace) and the engine picks and blends tracks at your cadence. It supports sprint and recovery intervals, a live BPM chip, and a summary with the cadence curve and the artist that pushed you.
- **Gym and Hyrox**: guided sets and rests with a countdown, voice cues and music between sets.
- **Cadence from the phone**: on a phone the accelerometer measures your steps (a rolling average over about 4 s, so one missed step does not change the music). On a laptop a pace slider simulates the runner.
- **Playlist**: pick genres and eras, search in plain language, or import tracks from Deezer. Your likes and skips tune the next sessions.
- **Coaches**: 11 voiced coaches in French or English, including Éric and Tibo (Gradium voice clones), Marine, a drill sergeant, a match commentator, a granny and a philosophy teacher. You can also write your own coach or run with no coach (countdown beeps only).
- **Full tracks**: with a Deezer Premium account connected, the Deezer SDK plays the full song instead of the 30 s preview.

## Run it
```sh
python3 pipeline/get_previews.py   # downloads the 30 s Deezer previews (not in git)
cd web
npm install
npm run dev          # laptop: http://localhost:5173, pace from the slider
npm run dev:phone    # phone: HTTPS on the Wi-Fi, pace from the accelerometer
npm run dev:deezer   # Deezer login and full tracks: http://localhost:3000 only
```

**On a phone:** connect it to the same Wi-Fi as the computer and open the `https://` Network URL that `dev:phone` prints. Accept the self-signed certificate warning; HTTPS is required because phones only expose motion sensors to secure pages.

**Optional keys:** put these in a `.env` file at the repo root (it is git-ignored). The app runs without them, using the pre-generated coach audio.
- `GRADIUM_API_KEY`: live text-to-speech for custom coaches.
- `ANTHROPIC_API_KEY`: plain-language music search and custom coach lines.
- `DEEZER_CLIENT_ID` and `DEEZER_APP_ID`: Deezer login and full tracks (see `NEXT_STEPS.md`).

**Checks:**
```sh
cd web
npx tsc -b && npx vitest run
```

## Folders
- `web/`: Vite + React + TypeScript app. It holds the Web Audio engine (`src/engine`), the gym mode (`src/gym`), the cadence sensor (`src/sensor`), the screens (`src/ui`) and the dev API handlers (`server/`).
- `pipeline/`: fetches tracks from Deezer and runs beat_this to build `catalog.json`.
- `voice/`: generates the coach lines. `coaches/clones/` holds the Gradium clone sources; the generated `voice.json` and mp3s are committed under `web/public/audio/coaches/`.
- `design/`: screen mockups.
- `CONTRACT.md`: shared specification between the lanes.
- `NEXT_STEPS.md`: pre-demo checklist and what is left to do (in French).

## Team
- Mohamed Zouad, M2 IASD
- Victor Lemaitre, M2 IASD
- Yanis Allal, M2 MVA
- Amine Rouibi, M2 IASD

## Credits
Coach voices: Gradium text-to-speech for every coach; Éric and Tibo are cloned from real voices. `voice/` can also generate lines with Chatterbox (MIT) and reference voices from the Expresso dataset (CC-BY-NC 4.0, non-commercial). Music: Deezer API previews and the Deezer SDK.
