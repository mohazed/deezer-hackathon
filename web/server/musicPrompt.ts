// POST /api/music (dev middleware, see vite.config.ts): free text → MusicPrefs with Claude.
// Only when ANTHROPIC_API_KEY is set; otherwise 501 and the web app uses its local keyword parser.
// Raw fetch on purpose: no extra dependency for an optional, key-gated path of a local demo.

const GENRES = ['rap-us', 'rap-fr', 'rnb', 'pop', 'electro', 'rock'];
const ERAS = ['90s', '2000s', '2010s', '2020s'];
const MOODS = ['motivation', 'energie', 'detente', 'focus', 'fun'];

const SYSTEM = `You map a runner's music request (French or English) to tags for a running playlist.
Allowed genres: ${GENRES.join(', ')} ("hip-hop"/"rap"/"rap US" = rap-us, "rap français"/"rap FR"/French rappers = rap-fr, "R&B"/"soul" = rnb).
Allowed eras: ${ERAS.join(', ')} ("années 2000" = 2000s, "récent" = 2020s, "old school" = 90s).
Allowed moods: ${MOODS.join(', ')} (calme/chill/récup = detente, qui motive = motivation, qui envoie = energie, danser/fête = fun, concentration = focus).
Only include tags the request implies; leave a list empty when it says nothing about it.`;

const SCHEMA = {
  type: 'object',
  properties: {
    genres: { type: 'array', items: { type: 'string', enum: GENRES } },
    eras: { type: 'array', items: { type: 'string', enum: ERAS } },
    moods: { type: 'array', items: { type: 'string', enum: MOODS } },
  },
  required: ['genres', 'eras', 'moods'],
  additionalProperties: false,
};

export default async function handle(body: { text?: string }): Promise<{ status: number; json: unknown }> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { status: 501, json: { error: 'no ANTHROPIC_API_KEY: use the local parser' } };
  const text = String(body?.text ?? '').slice(0, 500);
  if (!text.trim()) return { status: 400, json: { error: 'empty text' } };
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-sonnet-5-5',
        max_tokens: 1024,
        system: SYSTEM,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
        messages: [{ role: 'user', content: text }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return { status: 502, json: { error: `anthropic ${r.status}` } };
    const msg = (await r.json()) as { stop_reason?: string; content?: { type: string; text?: string }[] };
    if (msg.stop_reason === 'refusal') return { status: 502, json: { error: 'refusal' } };
    const out = msg.content?.find((b) => b.type === 'text')?.text;
    if (!out) return { status: 502, json: { error: 'no text' } };
    const p = JSON.parse(out) as { genres?: string[]; eras?: string[]; moods?: string[] };
    return {
      status: 200,
      json: {
        prompt: text,
        genres: (p.genres ?? []).filter((g) => GENRES.includes(g)),
        eras: (p.eras ?? []).filter((e) => ERAS.includes(e)),
        moods: (p.moods ?? []).filter((m) => MOODS.includes(m)),
      },
    };
  } catch (e) {
    return { status: 502, json: { error: String(e) } };
  }
}
