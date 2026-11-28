// Full tracks through the Deezer Web SDK (Premium account connected with OAuth, see server/deezerAuth.ts).
// Adapted from the Unaite × Deezer sample (public/app.js). The run/gym engines keep choosing tracks from
// the analysed previews; when this is ready they mute their preview audio and this player plays the
// full song with the same Deezer id. Without a connection, the SDK or the localhost:3000 origin, the app
// falls back to the previews.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type FullTrackStatus =
  | 'checking'
  | 'wrong-origin' // not opened at http://localhost:3000 (OAuth callback is registered there)
  | 'not-configured' // DEEZER_CLIENT_ID missing in .env
  | 'logged-out'
  | 'no-sdk' // @deezer/sdk-player not installed (npm run sdk:install with the staff JFrog token)
  | 'ready' // connected, SDK available: full tracks on next session start
  | 'error';

interface DzSession {
  authenticated: boolean;
  origin: boolean;
  configured: boolean;
  sdkAvailable: boolean;
  appId: string;
  csrf?: string;
}

let session: DzSession | null = null;
let status: FullTrackStatus = 'checking';
const listeners = new Set<(s: FullTrackStatus) => void>();
const originalFetch: typeof fetch = typeof window !== 'undefined' ? window.fetch.bind(window) : fetch;

function setStatus(s: FullTrackStatus) {
  status = s;
  for (const l of listeners) l(s);
}

export function getFullTrackStatus(): FullTrackStatus {
  return status;
}

export function onFullTrackStatus(fn: (s: FullTrackStatus) => void): () => void {
  listeners.add(fn);
  fn(status);
  return () => listeners.delete(fn);
}

/** Read the server session (cheap; call on app start and after the OAuth redirect). */
export async function refreshDeezerSession(): Promise<FullTrackStatus> {
  try {
    const r = await originalFetch('/dz/session', { credentials: 'same-origin' });
    if (!r.ok) throw new Error('session');
    session = (await r.json()) as DzSession;
    if (!session.origin) setStatus('wrong-origin');
    else if (!session.configured) setStatus('not-configured');
    else if (!session.authenticated) setStatus('logged-out');
    else if (!session.sdkAvailable || !session.appId) setStatus('no-sdk');
    else setStatus('ready');
  } catch {
    setStatus(location.host === 'localhost:3000' ? 'error' : 'wrong-origin');
  }
  return status;
}

/** Go to Deezer's own login page (the user types their credentials there, never in this app). */
export function loginWithDeezer(): void {
  if (!session?.csrf) return;
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = '/dz/login';
  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = 'csrf';
  input.value = session.csrf;
  form.append(input);
  document.body.append(form);
  form.submit();
}

export async function logoutDeezer(): Promise<void> {
  try {
    player?.pause?.();
    await post('/dz/logout');
  } catch {
    /* ignore */
  }
  player = null;
  await refreshDeezerSession();
}

async function post(path: string, payload: unknown = {}) {
  const r = await originalFetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session?.csrf ?? '' },
    body: JSON.stringify(payload),
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'request_failed');
  return data;
}

async function gql(query: string, variables: Record<string, unknown> = {}) {
  const res = await post('/dz/pipe', { query, variables });
  if (res.errors?.length || !res.data) throw new Error('graphql_failed');
  return res.data;
}

// The SDK calls the fixed Pipe URL and the signed-MP3 CDN: relay exactly those two through the dev server.
let relayInstalled = false;
function installRelay() {
  if (relayInstalled) return;
  relayInstalled = true;
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === 'https://pipe.deezer.com/api') {
      const body = (init?.body as string | undefined) ?? (input instanceof Request ? await input.clone().text() : '{}');
      const parsed = JSON.parse(body);
      return originalFetch('/dz/pipe', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session?.csrf ?? '' },
        body: JSON.stringify({ query: parsed.query, variables: parsed.variables || {} }),
      });
    }
    if (url.startsWith('https://cdnt-stream.dzcdn.net/media/')) {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : {}));
      return originalFetch('/dz/media', {
        method: 'POST',
        credentials: 'same-origin',
        signal: init?.signal || (input instanceof Request ? input.signal : undefined),
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session?.csrf ?? '' },
        body: JSON.stringify({ url, range: headers.get('Range') || '' }),
      });
    }
    return originalFetch(input, init);
  };
}

let sdkLoading: Promise<void> | null = null;
function loadSdk(): Promise<void> {
  sdkLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/dz/sdk-player.js';
    s.onload = () => resolve();
    s.onerror = () => {
      sdkLoading = null;
      reject(new Error('sdk_missing'));
    };
    document.head.append(s);
  });
  return sdkLoading;
}

let player: any = null;
let playerState = '';
let position = 0;
let pendingSeek = 0;
/** Debug: current SDK state (dev console: __cadenceDeezer()). */
(globalThis as any).__cadenceDeezer = () => ({ playerState, position, currentId });
let playerLoading: Promise<any> | null = null;
let volume = 1;

async function ensurePlayer(): Promise<any> {
  if (player) return player;
  if (playerLoading) return playerLoading;
  playerLoading = (async () => {
    if (status !== 'ready' || !session) throw new Error('not_ready');
    installRelay();
    await loadSdk();
    const w = window as any;
    const perms = await gql('query Access { permissions { access { hasLimitedPermissions } } }');
    if (perms.permissions?.access?.hasLimitedPermissions !== false) throw new Error('premium_required');
    const instance = new w.DeezerPlayer();
    instance.subscribeOnPlayerError?.(() => console.warn('[cadence] Deezer SDK playback error'));
    instance.subscribeOnPlaybackStateChanged?.((st: { playerState?: unknown }) => {
      playerState = String(st?.playerState ?? '');
      // seek only once the track actually plays (the SDK refuses before)
      if (playerState === 'Playing' && pendingSeek > 0) {
        const at = pendingSeek;
        pendingSeek = 0;
        try {
          instance.seek?.(at);
        } catch {
          /* not seekable yet: start from the top */
        }
      }
    });
    instance.subscribeOnPlaybackProgress?.((pr: { position?: number }) => {
      position = pr?.position ?? 0;
      // queue switched while already playing: no state change, so seek from the first progress tick
      if (pendingSeek > 0 && playerState === 'Playing' && position < 5) {
        const at = pendingSeek;
        pendingSeek = 0;
        try {
          instance.seek?.(at);
        } catch {
          /* start from the top */
        }
      }
    });
    await instance.init({
      app: { id: session.appId, name: 'Cadence', version: '1.0.0' },
      debug: false,
      userProvider: async () => {
        const d = await gql(
          'query PlayerUser { me { user { id } } tokens { mediaServiceLicenseToken { token expirationDate } liveToken { token expirationDate } recToken { token expirationDate } } }',
        );
        return { id: d.me.user.id, licenseToken: d.tokens.mediaServiceLicenseToken, liveToken: d.tokens.liveToken, authToken: d.tokens.recToken };
      },
      getToken: async () => (await post('/dz/token')).access_token,
      trackMediaRequestProvider: async (trackId: string) => {
        const d = await gql(
          'query TrackMedia($trackId: String!) { track(trackId: $trackId) { media { id gain version token { payload expiresAt } } } }',
          { trackId },
        );
        const m = d.track?.media;
        if (!m?.token?.payload) throw new Error('playback_failed');
        return {
          externalUrl: '',
          gain: m.gain || undefined,
          mediaId: m.id,
          mediaVersion: m.version || '0',
          trackToken: { expirationDateSec: new Date(m.token.expiresAt).getTime(), value: m.token.payload },
        };
      },
      adsMediaProvider: { fetchAds: async () => { throw new Error('no_ads'); } },
      adsMediaRenderer: { playAds: () => instance.pause() },
      defaultAudioQuality: w.DeezerAudioQualities.MP3_128,
    });
    instance.setVolume?.(volume);
    player = instance;
    return instance;
  })().finally(() => {
    playerLoading = null;
  });
  return playerLoading;
}

/** Prepare the SDK player early (from a user gesture) so the first track starts without delay. */
export async function prepareFullTracks(): Promise<boolean> {
  try {
    await ensurePlayer();
    return true;
  } catch (e) {
    console.warn('[cadence] full tracks unavailable:', (e as Error).message);
    return false;
  }
}

let currentId: number | null = null;

/**
 * Play the full song for this Deezer track id, starting at `offsetSec` (the preview's position in the
 * song is unknown, so callers pass a musical offset such as ~25 % in, or 0).
 */
export async function playFullTrack(trackId: number, offsetSec = 0): Promise<boolean> {
  try {
    const p = await ensurePlayer();
    if (currentId === trackId) {
      p.play?.();
      return true;
    }
    const w = window as any;
    currentId = trackId;
    const id = String(trackId);
    p.queueList.setQueue([
      w.Playable.withDefault(new w.PlayableIdentifier(w.PlayableType.TRACK, id), new w.StreamContext(id, w.PlayableType.TRACK.name), w.ListenType.MOD),
    ]);
    pendingSeek = offsetSec;
    p.play();
    return true;
  } catch (e) {
    console.warn('[cadence] full track failed:', (e as Error).message);
    return false;
  }
}

export function pauseFullTrack(): void {
  player?.pause?.();
}

export function resumeFullTrack(): void {
  player?.play?.();
}

export function stopFullTrack(): void {
  player?.pause?.();
  currentId = null;
}

/** 0..1, e.g. lowered while the coach speaks. */
export function setFullTrackVolume(v: number): void {
  volume = Math.max(0, Math.min(1, v));
  player?.setVolume?.(volume);
}
