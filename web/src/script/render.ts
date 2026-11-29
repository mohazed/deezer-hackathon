// Renders a session script with Gradium through the dev server (POST /api/tts), 2 requests at a time,
// in script order (most urgent lines first). Each line is handed over as soon as it is decoded, so the
// session can start right away and the personalised lines replace the generic ones as they arrive.
// Offline / no key: nothing is rendered and the preset lines stay.
import type { ScriptLine } from './content';

export interface RenderedLine extends ScriptLine {
  buffer: AudioBuffer;
}

let probe: Promise<boolean> | null = null;
/** True when the dev server can render with Gradium (cached for the page). */
export function ttsAvailable(): Promise<boolean> {
  probe ??= fetch('/api/tts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ probe: true }),
  })
    .then((r) => (r.ok ? r.json() : { available: false }))
    .then((j: { available?: boolean }) => !!j.available)
    .catch(() => false);
  return probe;
}

export async function renderScript(
  lines: ScriptLine[],
  coachId: string,
  onLine: (l: RenderedLine) => void,
  opts: { concurrency?: number; signal?: AbortSignal } = {},
): Promise<number> {
  if (!lines.length || !(await ttsAvailable())) return 0;
  let dec: BaseAudioContext;
  try {
    dec = new OfflineAudioContext(1, 1, 48000);
  } catch {
    return 0;
  }
  const queue = lines.filter((l) => l.text.trim());
  const retried = new Set<string>();
  let done = 0;
  let failures = 0;
  const worker = async () => {
    while (queue.length && !opts.signal?.aborted && failures < 12) {
      const l = queue.shift()!;
      try {
        const r = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ coachId, text: l.text }),
          signal: opts.signal,
        });
        if (!r.ok) throw new Error(String(r.status));
        const buffer = await dec.decodeAudioData(await r.arrayBuffer());
        if (opts.signal?.aborted) return;
        done++;
        onLine({ ...l, buffer });
      } catch {
        if (opts.signal?.aborted) return;
        failures++;
        // one more try at the end of the queue (Gradium can refuse a burst)
        if (!retried.has(l.key)) {
          retried.add(l.key);
          queue.push(l);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 2 }, worker));
  return done;
}
