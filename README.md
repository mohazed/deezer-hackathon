# Deezer hackathon: Foulée

A running DJ: the music follows the runner's cadence. The web demo uses a pace slider to simulate the runner.

## Run the demo
```sh
python3 foulee-demo/pipeline/get_previews.py   # downloads the 30 s Deezer previews (not in git)
cd foulee-demo/web
npm install
npm run dev                                      # laptop: pace from the slider
npm run dev:phone                                # phone: HTTPS on the Wi-Fi, pace from the accelerometer
```
On the phone, open the printed `https://` Network URL (same Wi-Fi), accept the self-signed certificate warning, then tap "Démarrer la course": it starts the audio and asks for motion access in the same tap. Hold the phone or put it in a pocket. The cadence is a rolling average over about 4 s (autocorrelation, then a median, then an exponential average), so one missed step does not change the music. The slider stays available as a backup ("Curseur").

## Folders
- `foulee-demo/web`: Vite + React + TypeScript app with the Web Audio engine
- `foulee-demo/pipeline`: Deezer fetch and beat_this analysis that builds `catalog.json`
- `foulee-demo/voice`: coach voice generation with Chatterbox (`voice.json` and the mp3s are committed)
- `foulee-demo/CONTRACT.md`: shared specification
- `PLAYBOOK.md`: hackathon playbook

Coach voice credits: Chatterbox (MIT), reference voices from the Expresso dataset (CC-BY-NC 4.0, non-commercial).
