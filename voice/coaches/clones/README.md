# Voice clones (Gradium)

Source samples: `../eric.mp3`, `../tibo.mp3` → clean WAV here → Gradium `POST /voices/`.

| coach | voice_id | sample |
|---|---|---|
| eric | `6CmH3jlDRJN1tZwV` | eric.wav (~40 s) |
| tibo | `114WUXOBbqgs1OjL` | tibo.wav (~13 s) |

Re-clone:
```bash
# from the repo root, with GRADIUM_API_KEY set
curl -sS -X POST https://api.gradium.ai/api/voices/ \
  -H "x-api-key: $GRADIUM_API_KEY" \
  -F audio_file=@voice/coaches/clones/eric.wav -F name=eric -F language=fr -F enhance=true
```
