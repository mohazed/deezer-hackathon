// Deezer public API proxy for the dev server (lane B). Registered in vite.config.ts under GET /api/deezer/*.
// No key needed (api.deezer.com is public). Web-standard types only (fetch, URL, Uint8Array) so it can be
// unit-tested from src/ without Node typings; file access is injected by vite.config.ts.
//
// Routes (all GET):
//   /api/deezer/search?q=&limit=        → { data: DeezerTrack[] }
//   /api/deezer/track/:id               → DeezerTrack (fresh signed preview URL)
//   /api/deezer/playlist/:id?limit=     → { id, title, picture, creator, tracks: DeezerTrack[] }
//   /api/deezer/album/:id               → { id, title, cover, tracks: DeezerTrack[] }
//   /api/deezer/artist/:id/top?limit=   → { data: DeezerTrack[] }
//   /api/deezer/artist/:id/related      → { data: DeezerArtist[] }
//   /api/deezer/chart?limit=            → { data: DeezerTrack[] }
//   /api/deezer/resolve?url=            → { url } (follows a link.deezer.com / deezer.page.link short link)
//   /api/deezer/preview/:id             → audio/mpeg bytes of the 30 s preview (Range supported, CORS *)

export interface DeezerRequest {
  /** Full request URL path + query, e.g. "/api/deezer/track/3135553?x=1". */
  url: string;
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
}

export interface DeezerResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array | string;
}

export interface DeezerHandlerOptions {
  /** Local fallback for previews (e.g. public/audio/tracks/<id>.mp3) when Deezer is unreachable. */
  readLocalPreview?: (id: number) => Promise<Uint8Array | null>;
  fetch?: typeof fetch;
  now?: () => number;
}

const API = 'https://api.deezer.com';
const META_TTL_MS = 10 * 60_000;
/** Signed preview URLs expire ~15 min after issue: re-resolve after 5 min. */
const PREVIEW_URL_TTL_MS = 5 * 60_000;
const PREVIEW_BYTES_TTL_MS = 60 * 60_000;
const MAX_META = 500;
const MAX_PREVIEWS = 60;
const SHORT_LINK_HOSTS = ['link.deezer.com', 'deezer.page.link', 'www.deezer.com', 'deezer.com'];

interface Entry<T> {
  at: number;
  value: T;
}

/** Tiny TTL + LRU map (insertion order = recency). */
export class TtlCache<T> {
  private map = new Map<string, Entry<T>>();
  private ttlMs: number;
  private max: number;
  private now: () => number;
  constructor(ttlMs: number, max: number, now: () => number = Date.now) {
    this.ttlMs = ttlMs;
    this.max = max;
    this.now = now;
  }
  get(key: string): T | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (this.now() - e.at > this.ttlMs) {
      this.map.delete(key);
      return undefined;
    }
    this.map.delete(key);
    this.map.set(key, e);
    return e.value;
  }
  set(key: string, value: T): void {
    this.map.delete(key);
    this.map.set(key, { at: this.now(), value });
    while (this.map.size > this.max) {
      const first = this.map.keys().next().value;
      if (first === undefined) break;
      this.map.delete(first);
    }
  }
  clear(): void {
    this.map.clear();
  }
  get size(): number {
    return this.map.size;
  }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'Range, Content-Type',
  'access-control-expose-headers': 'Content-Length, Content-Range, Accept-Ranges',
};

function json(status: number, value: unknown, maxAge = 60): DeezerResponse {
  return {
    status,
    headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${status === 200 ? maxAge : 0}` },
    body: JSON.stringify(value),
  };
}

function header(req: DeezerRequest, name: string): string | undefined {
  const h = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  return Array.isArray(h) ? h[0] : h;
}

function clampLimit(v: string | null, def: number, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : def;
}

type Json = Record<string, unknown>;

/** Handler factory: one instance (and cache) per dev server. */
export function createDeezerHandler(opts: DeezerHandlerOptions = {}) {
  const now = opts.now ?? Date.now;
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const meta = new TtlCache<Json>(META_TTL_MS, MAX_META, now);
  const previewUrls = new TtlCache<string>(PREVIEW_URL_TTL_MS, MAX_META, now);
  const previews = new TtlCache<Uint8Array>(PREVIEW_BYTES_TTL_MS, MAX_PREVIEWS, now);
  const inflight = new Map<string, Promise<Json>>();

  async function api(path: string, ttl = true): Promise<Json> {
    const key = path;
    if (ttl) {
      const hit = meta.get(key);
      if (hit) return hit;
    }
    const pending = inflight.get(key);
    if (pending) return pending;
    const p = (async () => {
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const r = await doFetch(API + path, { headers: { accept: 'application/json' } });
          if (!r.ok) throw new Error(`deezer ${r.status}`);
          const j = (await r.json()) as Json;
          const err = j && (j.error as { code?: number; message?: string } | undefined);
          if (err) {
            // code 4 = quota: back off and retry; anything else (800 = not found) is final
            if (err.code === 4) {
              lastErr = new Error('deezer quota');
              await new Promise((res) => setTimeout(res, 400 * (attempt + 1)));
              continue;
            }
            const e = new Error(err.message ?? 'deezer error') as Error & { status?: number };
            e.status = err.code === 800 ? 404 : 502;
            throw e;
          }
          meta.set(key, j);
          return j;
        } catch (e) {
          if ((e as { status?: number }).status) throw e;
          lastErr = e;
        }
      }
      throw lastErr ?? new Error('deezer unreachable');
    })().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }

  async function freshTrack(id: number): Promise<Json> {
    // never trust a cached preview URL older than PREVIEW_URL_TTL_MS
    const cachedUrl = previewUrls.get(String(id));
    const t = await api(`/track/${id}`, Boolean(cachedUrl));
    if (typeof t.preview === 'string' && t.preview) previewUrls.set(String(id), t.preview);
    return t;
  }

  async function preview(id: number, req: DeezerRequest): Promise<DeezerResponse> {
    let bytes = previews.get(String(id)) ?? null;
    if (!bytes) {
      try {
        const t = await freshTrack(id);
        const url = typeof t.preview === 'string' ? t.preview : '';
        if (!url) throw new Error('no preview');
        let r = await doFetch(url);
        if (r.status === 403 || r.status === 410) {
          // signature expired between resolve and download: resolve again once
          const t2 = await api(`/track/${id}`, false);
          if (typeof t2.preview === 'string' && t2.preview) r = await doFetch(t2.preview);
        }
        if (!r.ok) throw new Error(`preview ${r.status}`);
        bytes = new Uint8Array(await r.arrayBuffer());
        previews.set(String(id), bytes);
      } catch (e) {
        bytes = opts.readLocalPreview ? await opts.readLocalPreview(id).catch(() => null) : null;
        if (!bytes) return json((e as { status?: number }).status ?? 502, { error: `preview ${id}: ${String((e as Error).message ?? e)}` });
      }
    }
    const base = {
      ...CORS,
      'content-type': 'audio/mpeg',
      'accept-ranges': 'bytes',
      'cache-control': 'public, max-age=3600',
    };
    const range = header(req, 'range');
    const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
    if (m && (m[1] || m[2])) {
      const size = bytes.length;
      let start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      let end = m[1] && m[2] ? Number(m[2]) : size - 1;
      end = Math.min(end, size - 1);
      if (start > end || start >= size) {
        return { status: 416, headers: { ...base, 'content-range': `bytes */${size}` }, body: '' };
      }
      start = Math.max(0, start);
      const slice = bytes.subarray(start, end + 1);
      return {
        status: 206,
        headers: { ...base, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(slice.length) },
        body: slice,
      };
    }
    return { status: 200, headers: { ...base, 'content-length': String(bytes.length) }, body: bytes };
  }

  async function resolveShortLink(raw: string): Promise<DeezerResponse> {
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      return json(400, { error: 'bad url' });
    }
    if (!SHORT_LINK_HOSTS.includes(u.hostname)) return json(400, { error: 'not a deezer link' });
    let current = u.toString();
    for (let hop = 0; hop < 5; hop++) {
      const host = new URL(current).hostname;
      if (!host.endsWith('deezer.com') && host !== 'deezer.page.link') break;
      if (/\/(playlist|album|artist|track)\/\d+/.test(current)) break;
      const r = await doFetch(current, { redirect: 'manual' });
      const loc = r.headers.get('location');
      if (!loc) break;
      current = new URL(loc, current).toString();
    }
    return json(200, { url: current }, 3600);
  }

  /** Returns null when the path is not a /api/deezer route. */
  return async function handle(req: DeezerRequest): Promise<DeezerResponse | null> {
    const u = new URL(req.url, 'http://localhost');
    const path = u.pathname.replace(/\/+$/, '');
    if (!path.startsWith('/api/deezer')) return null;
    if (req.method === 'OPTIONS') return { status: 204, headers: { ...CORS, 'access-control-allow-methods': 'GET, OPTIONS' }, body: '' };
    if (req.method && req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: 'GET only' });
    const q = u.searchParams;
    const seg = path.slice('/api/deezer'.length).split('/').filter(Boolean);
    const id = Number(seg[1]);
    const needId = () => Number.isSafeInteger(id) && id > 0;
    try {
      switch (seg[0]) {
        case 'search': {
          const term = (q.get('q') ?? '').trim().slice(0, 200);
          if (!term) return json(400, { error: 'missing q' });
          const limit = clampLimit(q.get('limit'), 25, 100);
          const j = await api(`/search?q=${encodeURIComponent(term)}&limit=${limit}`);
          return json(200, { data: (j.data as unknown[]) ?? [], total: j.total ?? 0 });
        }
        case 'track':
          if (!needId()) return json(400, { error: 'bad id' });
          return json(200, await freshTrack(id), 0);
        case 'playlist': {
          if (!needId()) return json(400, { error: 'bad id' });
          const limit = clampLimit(q.get('limit'), 100, 400);
          const [info, tracks] = await Promise.all([api(`/playlist/${id}`), api(`/playlist/${id}/tracks?limit=${limit}`)]);
          return json(200, {
            id,
            title: info.title ?? '',
            picture: info.picture_medium ?? info.picture ?? '',
            creator: (info.creator as Json | undefined)?.name ?? '',
            nb_tracks: info.nb_tracks ?? 0,
            tracks: (tracks.data as unknown[]) ?? [],
          });
        }
        case 'album': {
          if (!needId()) return json(400, { error: 'bad id' });
          const info = await api(`/album/${id}`);
          const album = { id, title: info.title, cover: info.cover_medium, cover_medium: info.cover_medium, release_date: info.release_date };
          const raw = ((info.tracks as Json | undefined)?.data as Json[] | undefined) ?? [];
          return json(200, {
            id,
            title: info.title ?? '',
            cover: info.cover_medium ?? '',
            release_date: info.release_date ?? '',
            genres: ((info.genres as Json | undefined)?.data as unknown[]) ?? [],
            tracks: raw.map((t) => ({ ...t, album: { ...album, ...((t.album as Json) ?? {}) } })),
          });
        }
        case 'artist': {
          if (!needId()) return json(400, { error: 'bad id' });
          if (seg[2] === 'top') {
            const limit = clampLimit(q.get('limit'), 10, 50);
            const j = await api(`/artist/${id}/top?limit=${limit}`);
            return json(200, { data: (j.data as unknown[]) ?? [] });
          }
          if (seg[2] === 'related') {
            const limit = clampLimit(q.get('limit'), 10, 50);
            const j = await api(`/artist/${id}/related?limit=${limit}`);
            return json(200, { data: (j.data as unknown[]) ?? [] });
          }
          return json(200, await api(`/artist/${id}`));
        }
        case 'chart': {
          const limit = clampLimit(q.get('limit'), 25, 100);
          const j = await api(`/chart/0/tracks?limit=${limit}`);
          return json(200, { data: (j.data as unknown[]) ?? [] });
        }
        case 'resolve':
          return await resolveShortLink(q.get('url') ?? '');
        case 'preview':
          if (!needId()) return json(400, { error: 'bad id' });
          return await preview(id, req);
        default:
          return json(404, { error: 'unknown deezer route' });
      }
    } catch (e) {
      const status = (e as { status?: number }).status ?? 502;
      return json(status, { error: String((e as Error).message ?? e) });
    }
  };
}

let shared: ReturnType<typeof createDeezerHandler> | null = null;

/** Default export used by vite.config.ts (one cache per server process). */
export default function handleDeezer(req: DeezerRequest, opts?: DeezerHandlerOptions): Promise<DeezerResponse | null> {
  if (!shared) shared = createDeezerHandler(opts);
  return shared(req);
}
