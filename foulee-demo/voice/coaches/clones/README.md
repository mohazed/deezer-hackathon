# Voice clones (Gradium)

Source samples: `../tibo.mp3` → clean WAV here → Gradium `POST /voices/`.

| coach | voice_id | sample |
|---|---|---|
| tibo | `114WUXOBbqgs1OjL` | tibo.wav (~13 s) |

Re-clone:
```bash
# from foulee-demo/, with GRADIUM_API_KEY set
curl -sS -X POST https://api.gradium.ai/api/voices/ \
  -H "x-api-key: $GRADIUM_API_KEY" \
  -F audio_file=@voice/coaches/clones/tibo.wav -F name=tibo -F language=fr -F enhance=true
```
