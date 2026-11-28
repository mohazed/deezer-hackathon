// POST /api/tts (dev middleware, see vite.config.ts): {coachId, text} -> audio/wav rendered by Gradium
// with that coach's voice and settings (voice/coaches/lines.json). Used to pre-render the session script
// (coach + DJ lines that name the tracks, exercises and sets) right before a session starts.
// The key stays server-side (GRADIUM_API_KEY, read from the repo-root .env by vite.config.ts).
// Renders are cached on disk in voice/raw/live/ (git-ignored), so a replayed session costs nothing.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = 'https://api.gradium.ai/api/speech/tts';
const MODEL = 'default';

type Coach = { id: string; gradiumVoiceId?: string; gradium?: { temp?: number; padding_bonus?: number } };
export type TtsResult = { status: number; headers: Record<string, string>; body: Uint8Array | string };

function root(): string {
  const cands: string[] = [];
  try {
    cands.push(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'));
  } catch {
    /* bundled */
  }
  cands.push(resolve(process.cwd(), '..'), process.cwd());
  return cands.find((c) => existsSync(join(c, 'voice', 'coaches', 'lines.json'))) ?? cands[0];
}

let coaches: Map<string, Coach> | null = null;
function coachConfig(id: string): Coach | undefined {
  if (!coaches) {
    const data = JSON.parse(readFileSync(join(root(), 'voice', 'coaches', 'lines.json'), 'utf8')) as { coaches: Coach[] };
    coaches = new Map(data.coaches.map((c) => [c.id, c]));
  }
  return coaches.get(id) ?? coaches.get(id.replace(/^custom-.*$/, 'hype-us'));
}

const err = (status: number, error: string): TtsResult => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ error }),
});

const inflight = new Map<string, Promise<TtsResult>>();

// Gradium answers 400 when too many requests run at once: never more than 2 in flight, the rest queue.
const MAX_PARALLEL = 2;
let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

export default async function handle(body: { coachId?: string; text?: string; probe?: boolean }): Promise<TtsResult> {
  const key = process.env.GRADIUM_API_KEY;
  if (body?.probe) return { status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ available: !!key }) };
  if (!key) return err(501, 'GRADIUM_API_KEY not set');
  const text = String(body?.text ?? '').trim().slice(0, 400);
  const coach = coachConfig(String(body?.coachId ?? 'hype-us'));
  if (!text || !coach?.gradiumVoiceId) return err(400, 'coachId and text are required');
  const cfg = { temp: coach.gradium?.temp ?? 0.8, padding_bonus: coach.gradium?.padding_bonus ?? 0 };
  const hash = createHash('sha1').update(JSON.stringify([coach.gradiumVoiceId, MODEL, cfg, text])).digest('hex').slice(0, 16);
  const dir = join(root(), 'voice', 'raw', 'live', coach.id);
  const file = join(dir, `${hash}.wav`);
  const ok = (bytes: Uint8Array): TtsResult => ({
    status: 200,
    headers: { 'content-type': 'audio/wav', 'cache-control': 'public, max-age=31536000, immutable' },
    body: bytes,
  });
  if (existsSync(file)) return ok(new Uint8Array(readFileSync(file)));
  const pending = inflight.get(file);
  if (pending) return pending;
  const job = slot(async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const r = await fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'x-api-key': key, 'content-type': 'application/json' },
          body: JSON.stringify({ text, voice_id: coach.gradiumVoiceId, model_name: MODEL, output_format: 'wav', only_audio: true, json_config: cfg }),
          signal: AbortSignal.timeout(30000),
        });
        if (r.ok) {
          const bytes = new Uint8Array(await r.arrayBuffer());
          mkdirSync(dir, { recursive: true });
          writeFileSync(file, bytes);
          return ok(bytes);
        }
        if (![400, 429, 500, 502, 503, 504].includes(r.status)) return err(502, `gradium ${r.status}`);
      } catch {
        /* network: retry */
      }
      await new Promise((res) => setTimeout(res, 600 * 2 ** attempt));
    }
    return err(502, 'gradium unavailable');
  }).finally(() => inflight.delete(file));
  inflight.set(file, job);
  return job;
}
