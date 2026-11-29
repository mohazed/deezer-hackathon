import { describe, expect, it } from 'vitest';
import { RECENT_COUNT, isMatched, matchRatio, pickTrack, seededRandom, stepsOf, targetBpmForPace, tempoError, trackCadence, trackKey, trackMatches } from './selection';
import type { Track } from './types';

let nextId = 1;
function tr(bpm: number, extra: Partial<Track> = {}): Track {
  const id = nextId++;
  return {
    id,
    title: `T${bpm} #${id}`,
    artist: 'A',
    cover: '',
    file: '',
    duration: 30,
    bpm,
    beats: [],
    downbeats: [],
    hookStart: 12,
    energy: 0.5,
    calm: false,
    ...extra,
  };
}

describe('tempo helpers', () => {
  it('target bpm is half the pace', () => {
    expect(targetBpmForPace(172)).toBe(86);
  });
  it('matchRatio and isMatched', () => {
    expect(matchRatio(172, 86)).toBeCloseTo(1);
    expect(isMatched(172, 86)).toBe(true);
    expect(isMatched(172, 89)).toBe(true); // 178 vs 172 = 3.5 %
    expect(isMatched(172, 90)).toBe(false); // 180 vs 172 = 4.65 %
    expect(tempoError(90, 86)).toBeCloseTo(4 / 86);
  });
});

describe('pickTrack', () => {
  const catalog = [
    tr(72, { calm: true, energy: 0.1 }),
    tr(74, { energy: 0.6 }),
    tr(78),
    tr(84, { energy: 0.4 }),
    tr(86, { energy: 0.5 }),
    tr(87, { energy: 0.9 }),
    tr(85, { energy: 0.3 }),
    tr(93),
    tr(98),
  ];
  const byBpm = (b: number) => catalog.find((t) => t.bpm === b)!;

  it('returns null on empty catalog', () => {
    expect(pickTrack([], { targetPace: 172, mode: 'run' })).toBeNull();
  });

  it('picks within ±4 % and closest tempo', () => {
    const t = pickTrack(catalog, { targetPace: 172, mode: 'run' })!;
    expect(Math.abs(t.bpm - 86) / 86).toBeLessThanOrEqual(0.04);
    expect(t.bpm).toBe(86);
  });

  it('avoids recently played tracks', () => {
    const t = pickTrack(catalog, { targetPace: 172, mode: 'run', recent: [byBpm(86).id] })!;
    expect(t.id).not.toBe(byBpm(86).id);
    expect([85, 87]).toContain(t.bpm);
  });

  it('only remembers the last RECENT_COUNT', () => {
    const filler = Array.from({ length: RECENT_COUNT }, (_, i) => -1 - i); // ids not in the catalog
    const recent = [byBpm(86).id, ...filler];
    const t = pickTrack(catalog, { targetPace: 172, mode: 'run', recent })!;
    expect(t.bpm).toBe(86); // 86 fell out of the recent window → allowed again
  });

  it('honours excludeId', () => {
    const t = pickTrack(catalog, { targetPace: 172, mode: 'run', excludeId: byBpm(86).id })!;
    expect(t.id).not.toBe(byBpm(86).id);
  });

  it('falls back to closest tempo when nothing is in range', () => {
    const t = pickTrack(catalog, { targetPace: 220, mode: 'run' })!;
    expect(t.bpm).toBe(98);
  });

  it('recup prefers calm tracks near 70–75', () => {
    const t = pickTrack(catalog, { targetPace: 145, mode: 'recup' })!;
    expect(t.calm).toBe(true);
    expect(t.bpm).toBe(72);
  });

  it('sprint prefers highest energy at or slightly above target', () => {
    const t = pickTrack(catalog, { targetPace: 172, mode: 'sprint' })!;
    expect(t.bpm).toBe(87);
    expect(t.energy).toBe(0.9);
  });

  it('sprint penalises tracks below target', () => {
    const cat = [tr(84, { energy: 0.8 }), tr(87, { energy: 0.7 })];
    expect(pickTrack(cat, { targetPace: 172, mode: 'sprint' })!.bpm).toBe(87);
  });

  it('single-track catalog still returns that track even if excluded', () => {
    const only = [tr(80)];
    expect(pickTrack(only, { targetPace: 160, mode: 'run', excludeId: only[0].id })).toBe(only[0]);
  });

  it('full-time tracks (stepsPerBeat 1) match pace = bpm', () => {
    const cat = [tr(86, { energy: 0.5 }), tr(172, { stepsPerBeat: 1, energy: 0.6 }), tr(120, { stepsPerBeat: 1 })];
    // both 86×2 and 172×1 are perfect for 172 spm; the half-time 86 has the lower id → tie-break, so exclude it
    const t = pickTrack(cat, { targetPace: 172, mode: 'run', excludeId: cat[0].id })!;
    expect(t.bpm).toBe(172);
    // a 120 BPM full-time track is 120 spm, never treated as 240
    expect(pickTrack(cat, { targetPace: 124, mode: 'run' })!.bpm).toBe(120);
  });

  it('half-time 120 BPM-ish track is not picked for 120 spm when stepsPerBeat = 2', () => {
    const cat = [tr(120), tr(61)];
    expect(pickTrack(cat, { targetPace: 122, mode: 'run' })!.bpm).toBe(61);
  });
});

describe('stepsPerBeat helpers', () => {
  it('defaults to 2', () => {
    expect(stepsOf({})).toBe(2);
    expect(stepsOf({ stepsPerBeat: 1 })).toBe(1);
    expect(stepsOf(null)).toBe(2);
  });
  it('cadence and matching use stepsPerBeat', () => {
    expect(trackCadence({ bpm: 86 })).toBe(172);
    expect(trackCadence({ bpm: 172, stepsPerBeat: 1 })).toBe(172);
    expect(trackMatches(172, { bpm: 170, stepsPerBeat: 1 })).toBe(true);
    expect(trackMatches(172, { bpm: 170, stepsPerBeat: 2 })).toBe(false);
    expect(matchRatio(172, 172, 1)).toBeCloseTo(1);
    expect(targetBpmForPace(172, 1)).toBe(172);
  });
});

describe('pickOpener', () => {
  it('varies the opening track instead of always the closest one', async () => {
    const { pickOpener } = await import('./selection');
    const pool = [tr(85), tr(85.5), tr(86), tr(84.5), tr(86.5)];
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) seen.add(pickOpener(pool, { targetPace: 170, mode: 'run' }, [], rand)!.id);
    expect(seen.size).toBeGreaterThan(2);
  });

  it('skips recent openers while other tracks fit', async () => {
    const { pickOpener } = await import('./selection');
    const a = tr(85);
    const b = tr(85.5);
    const c = tr(86);
    for (let i = 0; i < 20; i++) expect(pickOpener([a, b, c], { targetPace: 170, mode: 'run' }, [a.id, b.id])!.id).toBe(c.id);
  });

  it('favours hand-picked tracks', async () => {
    const { pickOpener } = await import('./selection');
    const pick = tr(85, { priority: 2 });
    const pool = [pick, tr(85), tr(85), tr(85)];
    let n = 0;
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 600; i++) if (pickOpener(pool, { targetPace: 170, mode: 'run' }, [], rand)!.id === pick.id) n++;
    expect(n / 600).toBeGreaterThan(0.38); // 3/6 expected vs 1/4 without priority
  });
});

describe('session: no repeats and shuffle', () => {
  // 8 tracks that all fit 172 spm (85–87 BPM half-time) + two far off
  const fits = [85, 85.5, 86, 86, 86.5, 87, 85.8, 86.2].map((b) => tr(b));
  const far = [tr(70), tr(100)];
  const cat = [...fits, ...far];

  /** play a session of n picks the way the engine does (excludeId = current, played grows) */
  function session(rand: (() => number) | undefined, n: number): number[] {
    const played: number[] = [];
    let cur: number | null = null;
    for (let i = 0; i < n; i++) {
      const t: Track = pickTrack(cat, { targetPace: 172, mode: 'run', excludeId: cur, recent: played, played, rand })!;
      played.push(t.id);
      cur = t.id;
    }
    return played;
  }

  it('plays the fitting tracks first, never twice, then the off-tempo ones before any repeat', () => {
    const order = session(seededRandom(1), cat.length);
    expect(new Set(order).size).toBe(cat.length); // the whole pool, no repeat
    const fitIds = fits.map((t) => t.id);
    for (const id of order.slice(0, fits.length)) expect(fitIds).toContain(id); // best BPM matches first
  });

  it('deterministic picks (no rng) also never repeat', () => {
    const order = session(undefined, cat.length);
    expect(new Set(order).size).toBe(cat.length);
  });

  it('only once EVERY track in the pool was played, the least recently played fitting one comes back', () => {
    const order = session(seededRandom(3), cat.length + 2);
    expect(order[cat.length]).toBe(order[0]);
    expect(order[cat.length + 1]).toBe(order[1]);
  });

  it('an unplayed track slightly off beats a repeat', () => {
    const a = tr(86);
    const b = tr(89); // 178 spm, 3.5 % off
    expect(pickTrack([a, b], { targetPace: 172, mode: 'run', played: [a.id] })!.id).toBe(b.id);
  });

  it('a far-off unplayed track (outside ±8 %) still beats a fitting repeat', () => {
    const a = tr(86);
    const b = tr(100); // 200 spm, 16 % off
    expect(pickTrack([a, b], { targetPace: 172, mode: 'run', played: [a.id] })!.id).toBe(b.id);
  });

  it('among unplayed tracks outside the band, the closest BPM wins (random only among near-equal ones)', () => {
    const a = tr(86);
    const near = tr(95); // 190 spm, 10 % off
    const nearToo = tr(95.2);
    const far = tr(110); // 220 spm
    const slow = tr(70); // 140 spm, 19 % off
    for (let seed = 1; seed <= 30; seed++) {
      const t = pickTrack([a, near, nearToo, far, slow], { targetPace: 172, mode: 'run', played: [a.id], rand: seededRandom(seed) })!;
      expect([near.id, nearToo.id]).toContain(t.id);
    }
  });

  it('half/double time counts: a 172 BPM full-time track matches 172 spm as well as an 86 BPM half-time one', () => {
    const a = tr(86);
    const full = tr(172, { stepsPerBeat: 1 });
    const off = tr(92);
    expect(pickTrack([a, full, off], { targetPace: 172, mode: 'run', played: [a.id] })!.id).toBe(full.id);
  });

  it('the same song under another id counts as played (title + artist, normalized)', () => {
    const a = tr(86, { title: 'Lose Yourself', artist: 'Eminem' });
    const dup = tr(86, { title: 'Lose Yourself (Soundtrack Version) - Remastered', artist: 'EMINEM, Dr. Dre' });
    const other = tr(92, { title: 'Till I Collapse', artist: 'Eminem' });
    expect(trackKey(a)).toBe(trackKey(dup));
    expect(trackKey(a)).not.toBe(trackKey(other));
    // dup fits 172 spm perfectly, other is 7 % off: the duplicate is still never picked
    for (let seed = 1; seed <= 10; seed++) {
      expect(pickTrack([a, dup, other], { targetPace: 172, mode: 'run', played: [a.id], rand: seededRandom(seed) })!.id).toBe(other.id);
    }
    // even when the played track left the pool: playedKeys carries its identity
    expect(pickTrack([dup, other], { targetPace: 172, mode: 'run', played: [a.id], playedKeys: [trackKey(a)] })!.id).toBe(other.id);
  });

  it('trackKey ignores accents, case, punctuation and featurings', () => {
    expect(trackKey({ title: 'Déjà Vu (feat. X)', artist: 'Beyoncé feat. Jay-Z' })).toBe(trackKey({ title: 'deja vu', artist: 'Beyonce' }));
    expect(trackKey({ title: 'Song ft. Someone', artist: 'A & B' })).toBe(trackKey({ title: 'Song', artist: 'A' }));
  });

  it('shuffle: different seeds give different orders, the same seed the same order', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) orders.add(session(seededRandom(seed), 5).join(','));
    expect(orders.size).toBeGreaterThan(4);
    expect(session(seededRandom(42), 6)).toEqual(session(seededRandom(42), 6));
  });

  it('shuffle stays inside the BPM band: a clearly worse match is never drawn while better ones fit', () => {
    const good = [tr(86), tr(86.1), tr(85.9)];
    const meh = tr(89); // 3.5 % off: within tolerance but outside the shuffle band of the 86s
    const rand = seededRandom(9);
    for (let i = 0; i < 200; i++) {
      expect(pickTrack([...good, meh], { targetPace: 172, mode: 'run', rand })!.id).not.toBe(meh.id);
    }
  });
});
