import { describe, expect, it, vi } from 'vitest';
import { createDeezerHandler, TtlCache } from '../../server/deezer';
import { deezerToTrack, parseDeezerRef } from './client';

function res(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  const isBytes = body instanceof Uint8Array;
  return new Response(isBytes ? (body as BodyInit) : JSON.stringify(body), { status, headers });
}

describe('parseDeezerRef', () => {
  it('reads ids and every URL shape', () => {
    expect(parseDeezerRef('908622995')).toEqual({ kind: 'playlist', id: 908622995 });
    expect(parseDeezerRef('https://www.deezer.com/fr/playlist/1677006641?utm_source=x')).toEqual({ kind: 'playlist', id: 1677006641 });
    expect(parseDeezerRef('deezer.com/en/album/302127')).toEqual({ kind: 'album', id: 302127 });
    expect(parseDeezerRef('https://www.deezer.com/artist/246791')).toEqual({ kind: 'artist', id: 246791 });
    expect(parseDeezerRef('https://link.deezer.com/s/30wA1')).toEqual({ kind: 'shortlink', url: 'https://link.deezer.com/s/30wA1' });
    expect(parseDeezerRef('bonjour')).toBeNull();
  });

  it('maps a Deezer track to an unanalysed Foulée track served by the proxy', () => {
    const t = deezerToTrack({
      id: 3135553,
      title: 'One More Time (Radio Edit)',
      title_short: 'One More Time',
      duration: 320,
      release_date: '2001-03-12',
      artist: { id: 27, name: 'Daft Punk' },
      album: { id: 302127, title: 'Discovery', cover_medium: 'c250.jpg' },
    });
    expect(t).toMatchObject({ id: 3135553, title: 'One More Time', artist: 'Daft Punk', cover: 'c250.jpg', file: 'api/deezer/preview/3135553', era: '2000s', beats: [], source: 'deezer', artistId: 27 });
  });
});

describe('TtlCache', () => {
  it('expires and evicts least recently used', () => {
    let now = 0;
    const c = new TtlCache<number>(100, 2, () => now);
    c.set('a', 1);
    c.set('b', 2);
    c.get('a');
    c.set('c', 3); // evicts b
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe(1);
    now = 200;
    expect(c.get('a')).toBeUndefined();
  });
});

describe('deezer proxy handler', () => {
  it('ignores other routes, proxies search with cache', async () => {
    const f = vi.fn(async () => res({ data: [{ id: 1 }], total: 1 }));
    const h = createDeezerHandler({ fetch: f as unknown as typeof fetch });
    expect(await h({ url: '/api/music' })).toBeNull();
    const a = await h({ url: '/api/deezer/search?q=drake&limit=5', method: 'GET' });
    const b = await h({ url: '/api/deezer/search?q=drake&limit=5', method: 'GET' });
    expect(a!.status).toBe(200);
    expect(JSON.parse(a!.body as string).data).toEqual([{ id: 1 }]);
    expect(b!.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]).toContain('https://api.deezer.com/search?q=drake&limit=5');
    expect((await h({ url: '/api/deezer/search' }))!.status).toBe(400);
  });

  it('maps Deezer errors (800 → 404)', async () => {
    const f = vi.fn(async () => res({ error: { type: 'DataException', message: 'no data', code: 800 } }));
    const h = createDeezerHandler({ fetch: f as unknown as typeof fetch });
    const r = await h({ url: '/api/deezer/track/1' });
    expect(r!.status).toBe(404);
  });

  it('preview: resolves a fresh signed URL, serves bytes with CORS + Range, caches bytes', async () => {
    const mp3 = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const f = vi.fn(async (url: string) => (url.startsWith('https://api.deezer.com/track/') ? res({ id: 42, preview: 'https://cdnt-preview.dzcdn.net/x.mp3?hdnea=sig' }) : res(mp3)));
    const h = createDeezerHandler({ fetch: f as unknown as typeof fetch });
    const full = await h({ url: '/api/deezer/preview/42' });
    expect(full!.status).toBe(200);
    expect(full!.headers['access-control-allow-origin']).toBe('*');
    expect(full!.headers['content-type']).toBe('audio/mpeg');
    expect(Array.from(full!.body as Uint8Array)).toEqual(Array.from(mp3));
    const part = await h({ url: '/api/deezer/preview/42', headers: { range: 'bytes=2-4' } });
    expect(part!.status).toBe(206);
    expect(part!.headers['content-range']).toBe('bytes 2-4/10');
    expect(Array.from(part!.body as Uint8Array)).toEqual([3, 4, 5]);
    expect(f).toHaveBeenCalledTimes(2); // track + bytes once, then cached
  });

  it('preview: re-resolves once on an expired signature, falls back to the local file when Deezer is down', async () => {
    let calls = 0;
    const f = vi.fn(async (url: string) => {
      if (url.includes('api.deezer.com')) return res({ id: 7, preview: `https://cdn/x.mp3?v=${++calls}` });
      return url.endsWith('v=1') ? res('', 403) : res(new Uint8Array([9]));
    });
    const h = createDeezerHandler({ fetch: f as unknown as typeof fetch });
    const r = await h({ url: '/api/deezer/preview/7' });
    expect(r!.status).toBe(200);
    expect(calls).toBe(2);

    const down = createDeezerHandler({
      fetch: (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
      readLocalPreview: async (id) => (id === 8 ? new Uint8Array([8, 8]) : null),
    });
    expect((await down({ url: '/api/deezer/preview/8' }))!.status).toBe(200);
    expect((await down({ url: '/api/deezer/preview/9' }))!.status).toBe(502);
  });

  it('playlist merges info + tracks', async () => {
    const f = vi.fn(async (url: string) =>
      url.includes('/tracks') ? res({ data: [{ id: 1 }, { id: 2 }] }) : res({ title: 'Run', picture_medium: 'p', creator: { name: 'me' }, nb_tracks: 2 }),
    );
    const h = createDeezerHandler({ fetch: f as unknown as typeof fetch });
    const r = JSON.parse((await h({ url: '/api/deezer/playlist/55?limit=10' }))!.body as string);
    expect(r).toMatchObject({ id: 55, title: 'Run', picture: 'p', creator: 'me', nb_tracks: 2 });
    expect(r.tracks).toHaveLength(2);
  });
});
