# Deezer hackathon: Foulée

A running DJ: the music follows the runner's cadence. The web demo uses a pace slider to simulate the runner.

## Run the demo
```sh
python3 foulee-demo/pipeline/get_previews.py   # downloads the 30 s Deezer previews (not in git)
cd foulee-demo/web
npm install
npm run dev -- --host 0.0.0.0                   # open the printed Network URL on your phone (same Wi-Fi)
```

## Folders
- `foulee-demo/web`: Vite + React + TypeScript app with the Web Audio engine
- `foulee-demo/pipeline`: Deezer fetch and beat_this analysis that builds `catalog.json`
- `foulee-demo/voice`: coach voice generation with Chatterbox (`voice.json` and the mp3s are committed)
- `foulee-demo/CONTRACT.md`: shared specification
- `PLAYBOOK.md`: hackathon playbook

Coach voice credits: Chatterbox (MIT), reference voices from the Expresso dataset (CC-BY-NC 4.0, non-commercial).
