// Deezer account connection (OAuth Authorization Code + PKCE) and SDK relays, dev server only.
// Adapted from the Unaite × Deezer sample (src/app.ts, src/media.ts). The callback is registered on
// http://localhost:3000/callback, so this only works when the app is opened at exactly that origin
// (`npm run dev:deezer`). Tokens stay in an in-memory server session (HttpOnly cookie); the browser
// only gets a short-lived access token for the SDK. The user types their password on Deezer's own page.
//
// Routes: GET /dz/session · POST /dz/login (form) · GET /callback · POST /dz/logout · POST /dz/token ·
//         POST /dz/refresh · POST /dz/pipe · POST /dz/media · GET /dz/sdk-player.js
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';

const ORIGIN = 'http://localhost:3000';
const HOST = 'localhost:3000';
const TOKEN_URL = 'https://oauth.deezer.com/token';
const PIPE_URL = 'https://pipe.deezer.com/api';
const COOKIE = 'cadence_dz';
const TTL = 12 * 60 * 60 * 1000;

type Json = Record<string, unknown>;
type Reply = { status: number; data: Json };
type Session = {
  csrf: string;
  deadline: number;
  valid: boolean;
  generation: number;
  pending?: { state: string; verifier: string; expires: number };
  tokens?: { access: string; refresh?: string; expires: number };
  refreshing?: Promise<void>;
};

class HttpError extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}

const random = () => randomBytes(32).toString('base64url');
const equal = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// Fixed destinations only: redirects cannot forward bearer tokens to another host.
async function upstream(url: string, body: Json, token?: string): Promise<Reply> {
  if (url !== TOKEN_URL && url !== PIPE_URL) throw new Error('invalid_upstream');
  const r = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  if (text.length > 2 * 1024 * 1024) throw new Error('upstream_too_large');
  const data = JSON.parse(text);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid_upstream');
  return { status: r.status, data };
}

/** Signed MP3s on the official CDN only (the CDN does not always send CORS headers for localhost). */
export function validMedia(url: unknown, range: unknown = ''): url is string {
  if (typeof url !== 'string' || url.length > 8192 || typeof range !== 'string') return false;
  if (range && !/^bytes=\d{1,12}-\d{0,12}$/.test(range)) return false;
  if (range) {
    const [a, b] = range.slice(6).split('-');
    if (b && Number(b) < Number(a)) return false;
  }
  try {
    const u = new URL(url);
    return (
      u.origin === 'https://cdnt-stream.dzcdn.net' &&
      !u.username &&
      !u.password &&
      !u.hash &&
      /^\/media\/[A-Za-z0-9/_-]+\.mp3$/.test(u.pathname) &&
      u.searchParams.getAll('hdnea').length === 1 &&
      Boolean(u.searchParams.get('hdnea')) &&
      [...u.searchParams.keys()].every((k) => k === 'hdnea')
    );
  } catch {
    return false;
  }
}

async function fetchMedia(url: string, range = '') {
  if (!validMedia(url, range)) throw new HttpError(400, 'invalid_media');
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30_000), headers: range ? { Range: range } : {} });
  if (![200, 206].includes(r.status)) throw new Error('media_failed');
  const type = r.headers.get('content-type')?.split(';')[0] || '';
  if (!['audio/mpeg', 'audio/mp3', 'application/octet-stream'].includes(type)) throw new Error('media_failed');
  const body = Buffer.from(await r.arrayBuffer());
  if (body.length > 32 * 1024 * 1024) throw new Error('media_too_large');
  const headers: Record<string, string> = { 'content-type': type };
  const cr = r.headers.get('content-range');
  if (cr && /^bytes \d+-\d+\/\d+$/.test(cr)) headers['content-range'] = cr;
  return { status: r.status, body, headers };
}

export const DZ_PATHS = ['/dz/session', '/dz/login', '/callback', '/dz/logout', '/dz/token', '/dz/refresh', '/dz/pipe', '/dz/media', '/dz/sdk-player.js'];

/** Connect middleware. `root` = the web/ folder (to find node_modules/@deezer/sdk-player). */
export function createDeezerAuth(opts: { root: string; clientId?: string; appId?: string; now?: () => number }) {
  const sessions = new Map<string, Session>();
  const now = opts.now ?? Date.now;
  const clientId = opts.clientId ?? '';
  const sdkFile = join(opts.root, 'node_modules/@deezer/sdk-player/build/umd/index.js');
  const configured = Boolean(clientId);

  function accept(s: Session, reply: Reply) {
    const d = reply.data as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown };
    if (reply.status !== 200 || typeof d.access_token !== 'string' || !d.access_token || !(Number(d.expires_in) > 0)) {
      delete s.tokens;
      throw new HttpError(401, 'login_required');
    }
    s.tokens = {
      access: d.access_token,
      refresh: typeof d.refresh_token === 'string' ? d.refresh_token : s.tokens?.refresh,
      expires: now() + Number(d.expires_in) * 1000,
    };
  }

  async function access(s: Session, force = false): Promise<string> {
    if (!s.valid || s.deadline < now() || !s.tokens) throw new HttpError(401, 'login_required');
    if (force || s.tokens.expires <= now() + 30_000) {
      if (!s.refreshing) {
        const gen = s.generation;
        s.refreshing = (async () => {
          try {
            if (!s.tokens?.refresh) throw new Error('missing_refresh');
            const r = await upstream(TOKEN_URL, { grant_type: 'refresh_token', client_id: clientId, refresh_token: s.tokens.refresh });
            if (!s.valid || s.generation !== gen || s.deadline < now()) throw new Error('stale_session');
            accept(s, r);
          } catch {
            if (s.generation === gen) delete s.tokens;
            throw new HttpError(401, 'refresh_failed');
          }
        })().finally(() => {
          delete s.refreshing;
        });
      }
      await s.refreshing;
    }
    if (!s.valid || s.deadline < now() || !s.tokens) throw new HttpError(401, 'login_required');
    return s.tokens.access;
  }

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = (req.url ?? '').split('?')[0];
    if (!DZ_PATHS.includes(path)) return next();
    res.setHeader('Cache-Control', 'no-store');
    const send = (status: number, data: unknown) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(data));
    };
    const redirect = (location: string) => {
      res.statusCode = 303;
      res.setHeader('Location', location);
      res.end();
    };
    const setCookie = (id: string, age = 43200) =>
      res.setHeader('Set-Cookie', `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}`);
    try {
      const onDeezerOrigin = req.headers.host === HOST;
      for (const [k, s] of sessions) if (s.deadline < now()) (s.valid = false), sessions.delete(k);
      const cookies = (req.headers.cookie || '').split(';').map((x) => x.trim()).filter((x) => x.startsWith(COOKIE + '='));
      let id = cookies.length === 1 ? cookies[0].slice(COOKIE.length + 1) : '';
      let session = sessions.get(id);

      if (req.method === 'GET') {
        if (path === '/dz/session') {
          // Other origins (phone over Wi-Fi, 5173…) still get an answer so the UI can explain why.
          if (!onDeezerOrigin) return send(200, { authenticated: false, origin: false, configured, sdkAvailable: existsSync(sdkFile), appId: '' });
          if (!session) {
            if (sessions.size >= 100) throw new HttpError(503, 'session_limit');
            id = random();
            session = { csrf: random(), deadline: now() + TTL, valid: true, generation: 0 };
            sessions.set(id, session);
            setCookie(id);
          }
          return send(200, {
            authenticated: Boolean(session.tokens),
            origin: true,
            csrf: session.csrf,
            appId: opts.appId || '',
            sdkAvailable: existsSync(sdkFile),
            configured,
            expiresAt: session.tokens?.expires || null,
          });
        }
        if (!onDeezerOrigin) throw new HttpError(403, 'forbidden');
        if (path === '/callback') {
          res.setHeader('Referrer-Policy', 'no-referrer');
          const url = new URL(req.url || '/', ORIGIN);
          const pending = session?.pending;
          if (
            !session ||
            !pending ||
            pending.expires < now() ||
            url.searchParams.getAll('state').length !== 1 ||
            !equal(url.searchParams.get('state') || '', pending.state) ||
            url.searchParams.getAll('code').length !== 1
          )
            throw new HttpError(400, 'invalid_callback');
          const code = url.searchParams.get('code')!;
          if (!code || code.length > 4096) throw new HttpError(400, 'invalid_callback');
          const gen = session.generation;
          delete session.pending; // consume before the async exchange
          const reply = await upstream(TOKEN_URL, {
            grant_type: 'authorization_code',
            client_id: clientId,
            code,
            code_verifier: pending.verifier,
            redirect_uri: ORIGIN + '/callback',
          });
          if (!session.valid || sessions.get(id) !== session || session.generation !== gen || session.deadline < now())
            throw new HttpError(400, 'invalid_callback');
          accept(session, reply);
          sessions.delete(id);
          id = random();
          session.csrf = random();
          sessions.set(id, session);
          setCookie(id);
          return redirect('/?deezer=connected');
        }
        if (path === '/dz/sdk-player.js') {
          if (!existsSync(sdkFile)) return send(404, { error: 'sdk_missing' });
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          return res.end(readFileSync(sdkFile));
        }
        return send(405, { error: 'method_not_allowed' });
      }

      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
      if (!onDeezerOrigin || req.headers.origin !== ORIGIN || !session) throw new HttpError(403, 'forbidden');
      if (Number(req.headers['content-length']) > 65536) throw new HttpError(413, 'body_too_large');
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        size += (c as Buffer).length;
        if (size > 65536) throw new HttpError(413, 'body_too_large');
        chunks.push(c as Buffer);
      }
      const content = Buffer.concat(chunks).toString();
      const type = req.headers['content-type'] || '';
      let body: Json;
      try {
        if (type.startsWith('application/json')) body = content ? JSON.parse(content) : {};
        else if (type.startsWith('application/x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(content));
        else throw new HttpError(415, 'unsupported_content_type');
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, 'invalid_json');
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'invalid_json');
      const csrf = req.headers['x-csrf-token'] || body.csrf;
      if (typeof csrf !== 'string' || !equal(csrf, session.csrf)) throw new HttpError(403, 'forbidden');

      if (path === '/dz/login') {
        if (!configured) throw new HttpError(503, 'configure_client_id');
        const verifier = randomBytes(48).toString('base64url');
        const state = random();
        session.generation++;
        session.pending = { verifier, state, expires: now() + 600_000 };
        delete session.tokens;
        return redirect(
          'https://oauth.deezer.com/authorize?' +
            new URLSearchParams({
              client_id: clientId,
              response_type: 'code',
              scope: 'all',
              redirect_uri: ORIGIN + '/callback',
              state,
              code_challenge: createHash('sha256').update(verifier).digest('base64url'),
              code_challenge_method: 'S256',
            }),
        );
      }
      if (path === '/dz/logout') {
        session.valid = false;
        session.generation++;
        delete session.tokens;
        delete session.pending;
        sessions.delete(id);
        setCookie('', 0);
        return send(200, { loggedOut: true });
      }
      const token = await access(session, path === '/dz/refresh');
      if (path === '/dz/media') {
        if (!validMedia(body.url, body.range ?? '')) throw new HttpError(400, 'invalid_media');
        const media = await fetchMedia(body.url as string, (body.range as string) || '');
        if (!session.valid) throw new HttpError(401, 'login_required');
        res.statusCode = media.status;
        for (const [k, v] of Object.entries(media.headers)) res.setHeader(k, v);
        return res.end(media.body);
      }
      if (path === '/dz/token') return send(200, { access_token: token });
      if (path === '/dz/refresh') return send(200, { refreshed: true });
      // /dz/pipe
      const vars = body.variables;
      if (typeof body.query !== 'string' || !body.query.trim() || (vars !== undefined && (!vars || typeof vars !== 'object' || Array.isArray(vars))))
        throw new HttpError(400, 'invalid_query');
      const reply = await upstream(PIPE_URL, { query: body.query, ...(vars ? { variables: vars } : {}) }, token);
      if (reply.status !== 200) throw new HttpError(502, 'upstream_failed');
      return send(200, reply.data);
    } catch (error) {
      // never echo codes, tokens, upstream bodies or signed media URLs
      return send(error instanceof HttpError ? error.status : 502, { error: error instanceof HttpError ? error.message : 'upstream_failed' });
    }
  };
}
