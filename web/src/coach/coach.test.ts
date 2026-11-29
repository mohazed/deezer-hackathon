import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Coach } from '../session/types';

const coachesData = import.meta.glob('/public/coaches.json', { eager: true, import: 'default' }) as Record<string, Coach[]>;
const voiceDocs = import.meta.glob('/public/audio/coaches/*/voice.json', { eager: true, import: 'default' }) as Record<
  string,
  { lines: { id: string; role: string; file: string; duration: number }[] }
>;

const RUN_IDS = ['welcome', 'countdown_3', 'countdown_2', 'countdown_1', 'countdown_go', 'sprint_end', 'recup_start',
  'recup_end', 'steady', 'rhythm_warning', 'back_on_beat', 'slowing_beat', 'speeding_beat', 'pace_up', 'pace_down',
  'artist_km5', 'friend_cheer'];
const GYM_IDS = ['gym_countdown', 'gym_set_start', 'gym_set_end', 'gym_rest_start', 'gym_rest_nudge_1',
  'gym_rest_nudge_2', 'gym_rest_nudge_3', 'gym_rest_10s', 'gym_exercise_done', 'gym_session_done', 'gym_pause',
  'gym_resume'];
const CADENCE_IDS = ['run_target_cadence', ...Array.from({ length: 10 }, (_, i) => `run_target_cadence_${150 + i * 5}`)];

async function freshModule() {
  vi.resetModules();
  return import('./index');
}

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fn = vi.fn((url: string, init?: RequestInit) => Promise.resolve(handler(url, init)));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const COACHES: Coach[] = [
  { id: 'hype-us', name: 'Hype', tagline: '', lang: 'en', prompt: 'hype prompt', voiceUrl: '/audio/coaches/hype-us/voice.json' },
  { id: 'zen', name: 'Zen', tagline: '', lang: 'fr', prompt: 'Calme et doux.', voiceUrl: '/audio/coaches/zen/voice.json' },
];

afterEach(() => vi.unstubAllGlobals());

describe('coach data (public/coaches.json + voice.json files)', () => {
  const coaches = Object.values(coachesData)[0];
  it('features eric/tibo/Marine first and drops pote-quartier', () => {
    expect(coaches.map((c) => c.id)).toEqual([
      'eric', 'tibo', 'grande-soeur', 'hype-us', 'sergent', 'commentateur',
      'zen', 'rappeur-egotrip', 'mamie', 'prof-philo', 'speaker-salle',
    ]);
    expect(coaches.find((c) => c.id === 'grande-soeur')?.name).toBe('Marine');
    const en = coaches.filter((c) => c.lang === 'en').map((c) => c.id).sort();
    expect(en).toEqual(['commentateur', 'hype-us', 'rappeur-egotrip', 'sergent', 'speaker-salle']);
    for (const c of coaches) expect(c.voiceUrl).toBe(`/audio/coaches/${c.id}/voice.json`);
  });
  it('every coach voice.json has every contract line id, short countdowns', () => {
    for (const c of coaches) {
      const doc = voiceDocs[`/public${c.voiceUrl}`];
      expect(doc, c.id).toBeTruthy();
      const ids = new Set(doc.lines.map((l) => l.id));
      for (const id of [...RUN_IDS, ...GYM_IDS, ...CADENCE_IDS]) expect(ids.has(id), `${c.id}:${id}`).toBe(true);
      for (const l of doc.lines) {
        expect(l.duration, `${c.id}:${l.id}`).toBeGreaterThan(0);
        if (l.role === 'countdown') expect(l.duration, `${c.id}:${l.id}`).toBeLessThanOrEqual(0.7);
      }
    }
  });
});

describe('cadenceLineId', () => {
  it('rounds to the nearest 5 within 150..195', async () => {
    const { cadenceLineId } = await freshModule();
    expect(cadenceLineId(171)).toBe('run_target_cadence_170');
    expect(cadenceLineId(173)).toBe('run_target_cadence_175');
    expect(cadenceLineId(120)).toBe('run_target_cadence_150');
    expect(cadenceLineId(230)).toBe('run_target_cadence_195');
    expect(cadenceLineId(null)).toBe('run_target_cadence');
    expect(cadenceLineId(170, ['run_target_cadence'])).toBe('run_target_cadence');
  });
});

describe('prepareCoach', () => {
  it('returns the preset when the prompt is unchanged, without calling the server', async () => {
    const fetchFn = stubFetch((url) => (url === '/coaches.json' ? json(COACHES) : json({}, 500)));
    const { prepareCoach } = await freshModule();
    expect(await prepareCoach('zen')).toEqual({ voiceUrl: '/audio/coaches/zen/voice.json', generated: false });
    expect(await prepareCoach('zen', '  calme et   DOUX. ')).toEqual({ voiceUrl: '/audio/coaches/zen/voice.json', generated: false });
    expect(fetchFn.mock.calls.some(([u]) => u === '/api/coach-lines')).toBe(false);
  });

  it('uses the generated voice when the server answers 200', async () => {
    const fetchFn = stubFetch((url) =>
      url === '/coaches.json' ? json(COACHES) : json({ voiceUrl: '/audio/coaches/custom-abc/voice.json' }));
    const { prepareCoach } = await freshModule();
    expect(await prepareCoach('zen', 'Un moine shaolin')).toEqual({ voiceUrl: '/audio/coaches/custom-abc/voice.json', generated: true });
    const call = fetchFn.mock.calls.find(([u]) => u === '/api/coach-lines')!;
    expect(JSON.parse(String(call[1]!.body))).toEqual({ coachId: 'zen', prompt: 'Un moine shaolin' });
  });

  it('falls back to the preset on 501 or network error', async () => {
    stubFetch((url) => (url === '/coaches.json' ? json(COACHES) : json({ error: 'no keys' }, 501)));
    let m = await freshModule();
    expect(await m.prepareCoach('zen', 'autre chose')).toEqual({ voiceUrl: '/audio/coaches/zen/voice.json', generated: false, notApplied: 'offline' });
    stubFetch((url) => {
      if (url === '/coaches.json') return json(COACHES);
      throw new Error('offline');
    });
    m = await freshModule();
    expect(await m.prepareCoach('nope', 'x')).toEqual({ voiceUrl: '/audio/coaches/hype-us/voice.json', generated: false, notApplied: 'offline' });
  });

  it('closestCoach picks the preset that matches a custom prompt offline', async () => {
    const { closestCoach } = await freshModule();
    const cs: Coach[] = [
      ...COACHES,
      { id: 'sergent', name: 'Le sergent', tagline: 'Instructeur militaire.', lang: 'en', prompt: 'military drill instructor, shout orders', voiceUrl: '' },
    ];
    expect(closestCoach(cs, 'Quelqu\'un de calme et doux').id).toBe('zen');
    expect(closestCoach(cs, 'An ex marine drill sergeant who shouts').id).toBe('sergent');
    expect(closestCoach(cs, 'zzz').id).toBe('hype-us');
  });

  it('coachLinesAvailable is false when the server answers 501', async () => {
    stubFetch(() => json({ error: 'no keys' }, 501));
    const m = await freshModule();
    expect(await m.coachLinesAvailable()).toBe(false);
  });

  it('loadCoaches falls back when coaches.json is missing', async () => {
    stubFetch(() => json({}, 404));
    const { loadCoaches, DEFAULT_COACH_ID } = await freshModule();
    const list = await loadCoaches();
    expect(list[0].id).toBe(DEFAULT_COACH_ID);
  });
});
