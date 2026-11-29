// Gym audio: two <audio> music decks through Web Audio (crossfade + ducking), coach voice, Garmin-style beeps.
// Music goes through real HTMLAudioElements so iOS Safari routes the earbud buttons (Media Session) to the page.
import type { Track } from '../engine/types';
import { chooseLoop, targetLength, type TrackLoop } from '../engine/extend';
import { pickNext, restTracks, setTracks, startOffset } from './music';
import { primeGymAudio, releaseGymAudio } from './unlock';
import { previousAction, rewindHistory } from '../engine/previous';
import type { GymVoice } from './voice';
import { LinePicker } from '../script/variety';

const BASE = import.meta.env.BASE_URL ?? '/';
const SET_GAIN = 1.0;
const REST_GAIN = 0.2;
const DUCK_GAIN = 0.12;
const FADE_SEC = 0.5;

export type MusicMode = 'set' | 'rest' | 'pause' | 'stop';

interface Deck {
  el: HTMLAudioElement;
  gain: GainNode;
  track: Track | null;
  unlocked: boolean;
  /** extended mix: phrase replayed by jumping back one loop length (keeps the beat phase) */
  loop?: TrackLoop | null;
  loopsLeft?: number;
}

function url(file: string): string {
  if (/^(https?:|blob:|data:|\/)/.test(file)) return file;
  return BASE + file;
}

export class GymAudio {
  ctx: AudioContext;
  private master: GainNode;
  private musicBus: GainNode;
  private duck: GainNode;
  private decks: Deck[] = [];
  private active = 0;
  private mode: MusicMode = 'stop';
  private setPool: Track[];
  private restPool: Track[];
  private setCursor = 0;
  private restCursor = 0;
  private byId = new Map<number, Track>();
  private timer: number | null = null;
  private speaking = 0;
  private unlocked = false;
  private deckMode: 'set' | 'rest' | null = null;
  onTrack: ((t: Track | null) => void) | null = null;
  /** Music mode changes (set / rest / pause / stop), for the Deezer SDK bridge. */
  onMusic: ((mode: MusicMode) => void) | null = null;
  /** Voice ducking on/off, for the Deezer SDK bridge. */
  onDuck: ((on: boolean) => void) | null = null;
  /** 0 while the full song plays through the Deezer SDK (preview muted, voices unchanged). */
  private mute!: GainNode;
  /** Full songs through the SDK: one song per set (the muted preview loops silently, no chaining). */
  private full = false;
  onVoice: ((text: string | null) => void) | null = null;

  private voice: GymVoice;
  /** Session-script lines (coach + DJ naming the exercise, set and track), see src/script. */
  private script = new Map<string, { text: string; buffer: AudioBuffer }>();
  /** Audio time when the last queued line ends (lines never overlap: the DJ tag follows the coach). */
  private voiceEnd = 0;

  constructor(tracks: Track[], voice: GymVoice) {
    this.voice = voice;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.duck = this.ctx.createGain();
    this.duck.connect(this.master);
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = 0;
    this.mute = this.ctx.createGain();
    this.musicBus.connect(this.mute);
    this.mute.connect(this.duck);
    for (let i = 0; i < 2; i++) {
      const el = new Audio();
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      el.setAttribute('playsinline', '');
      const src = this.ctx.createMediaElementSource(el);
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.musicBus);
      const deck: Deck = { el, gain, track: null, unlocked: false };
      el.addEventListener('ended', () => {
        if (this.decks[this.active] === deck && el.ended) this.watch();
      });
      this.decks.push(deck);
    }
    tracks.forEach((t) => this.byId.set(t.id, t));
    this.setPool = setTracks(tracks);
    this.restPool = restTracks(tracks);
    // Start the rest playlist somewhere random so two sessions don't sound identical.
    this.setCursor = 0;
    this.restCursor = Math.floor(Math.random() * Math.max(1, this.restPool.length));
  }

  /** Swap in the coach voice once it has loaded (the player exists from mount so the first tap can unlock it). */
  setVoice(voice: GymVoice): void {
    this.voice = voice;
  }

  /** Extra tracks that can be forced by id (e.g. the surprise track) without joining the pools. */
  addTracks(extra: Track[]): void {
    extra.forEach((t) => this.byId.set(t.id, t));
  }

  /** Must run inside a user gesture (first Go tap). Unlocks the AudioContext and both <audio> decks. */
  unlock(): void {
    primeGymAudio();
    void this.ctx.resume();
    // Retry each deck on gestures until it has played. Browsers can permit one deck and block the other.
    const first = this.restPool[0] ?? this.setPool[0];
    for (const d of this.decks) {
      if (d.unlocked) continue;
      if (!d.el.src && first) d.el.src = url(first.file);
      void d.el.play().then(
        () => {
          d.unlocked = true;
          if (d.track == null) d.el.pause();
        },
        () => {},
      );
    }
    if (this.unlocked) return;
    this.unlocked = true;
    // A short silent buffer also unlocks Web Audio output on old iOS.
    const b = this.ctx.createBuffer(1, 1, 22050);
    const s = this.ctx.createBufferSource();
    s.buffer = b;
    s.connect(this.ctx.destination);
    s.start();
    this.timer = window.setInterval(() => this.watch(), 150);
  }

  /**
   * Starts the quiet rest music before Go so the OS treats the page as "now playing" and routes the earbud
   * Play button to it. Works without a gesture where the browser allows it (sticky activation from the entry
   * screen tap); returns false when playback is still blocked (iOS: needs one tap on the screen).
   */
  async prime(): Promise<boolean> {
    this.unlock();
    if (this.mode !== 'rest' && this.mode !== 'set') this.setMusic('rest');
    const el = this.decks[this.active].el;
    for (let i = 0; i < 15; i++) {
      if (!el.paused && this.ctx.state === 'running') return true;
      await new Promise((r) => window.setTimeout(r, 100));
    }
    return !el.paused && this.ctx.state === 'running';
  }

  get currentTrack(): Track | null {
    return this.decks[this.active].track;
  }

  /** The element the OS sees as "now playing" (for Media Session metadata). */
  get playing(): boolean {
    return this.mode === 'set' || this.mode === 'rest';
  }

  /** Silence the previews (the Deezer SDK plays the full song of the same track instead). */
  setMusicMuted(on: boolean): void {
    this.full = on;
    this.mute.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  setMusic(mode: MusicMode, trackId?: number): void {
    this.mode = mode;
    this.onMusic?.(mode);
    const now = this.ctx.currentTime;
    if (mode === 'pause' || mode === 'stop') {
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setTargetAtTime(0, now, 0.12);
      window.setTimeout(() => {
        if (this.mode === 'pause' || this.mode === 'stop') this.decks.forEach((d) => d.el.pause());
      }, 700);
      if (mode === 'stop') this.decks[this.active].track = null;
      return;
    }
    const target = mode === 'set' ? SET_GAIN : REST_GAIN;
    const forced = trackId != null ? this.byId.get(trackId) : undefined;
    const cur = this.decks[this.active];
    const keep = mode === 'rest' && forced == null && cur.track != null && this.deckMode === 'rest';
    if (keep) {
      if (cur.el.paused) void cur.el.play().catch(() => {});
    } else {
      const next = forced ?? this.pick(mode, cur.track?.id);
      if (next) this.crossfadeTo(next, mode);
    }
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(this.musicBus.gain.value, now);
    this.musicBus.gain.linearRampToValueAtTime(target, now + FADE_SEC);
  }

  skipTrack(): void {
    if (this.mode !== 'set' && this.mode !== 'rest') return;
    const id = this.currentTrack?.id;
    let next = this.pick(this.mode, id);
    if (next?.id === id) {
      next = this.pick(this.mode === 'set' ? 'rest' : 'set', id);
    }
    if (next && next.id !== id) this.crossfadeTo(next, this.mode);
  }

  /** Ids played, oldest first (the last one is on air), and when it started: for "previous". */
  private history: number[] = [];
  private startedAt = 0;

  /** Deezer "previous": restart the current track past 3 s, else crossfade back to the one before. */
  previousTrack(): void {
    if (this.mode !== 'set' && this.mode !== 'rest') return;
    const d = this.decks[this.active];
    const cur = d.track;
    if (!cur) return;
    const action = previousAction(this.ctx.currentTime - this.startedAt, this.history, cur.id);
    const prev = action.kind === 'previous' ? this.byId.get(action.id) : undefined;
    if (action.kind === 'previous' && prev) {
      this.history = rewindHistory(this.history, cur.id, prev.id);
      this.crossfadeTo(prev, this.mode);
      return;
    }
    try {
      d.el.currentTime = startOffset(cur, this.mode);
    } catch {
      /* not seekable */
    }
    d.loopsLeft = d.loop?.repeats ?? 0;
    this.startedAt = this.ctx.currentTime;
  }

  /** 0..1 through the session (sets done / total), for track lengths. */
  private progress: number | null = null;
  setProgress(p: number | null): void {
    this.progress = p == null ? null : Math.max(0, Math.min(1, p));
  }

  private pick(mode: 'set' | 'rest', avoidId?: number): Track | null {
    if (mode === 'set') {
      const r = pickNext(this.setPool, this.setCursor, avoidId);
      this.setCursor = r.cursor;
      return r.track;
    }
    const r = pickNext(this.restPool, this.restCursor, avoidId);
    this.restCursor = r.cursor;
    return r.track;
  }

  private crossfadeTo(track: Track, mode: 'set' | 'rest'): void {
    const now = this.ctx.currentTime;
    const out = this.decks[this.active];
    this.active = 1 - this.active;
    const inc = this.decks[this.active];
    inc.track = track;
    // loops: a banger plays longer during a set and near the end, rest tracks stay medium, with jitter
    const target = targetLength(track, { phase: mode === 'set' ? 'effort' : 'recup', progress: this.progress, rand: Math.random });
    // full songs: keep this track for the whole set / rest (the silent preview just keeps looping)
    inc.loop = this.full ? chooseLoop(track, track.duration, 900, 60) : chooseLoop(track, track.duration, target);
    inc.loopsLeft = inc.loop?.repeats ?? 0;
    this.deckMode = mode;
    const start = startOffset(track, mode);
    const src = url(track.file);
    if (!inc.el.src.endsWith(src)) inc.el.src = src;
    const seek = () => {
      try {
        inc.el.currentTime = start;
      } catch {
        /* not seekable yet */
      }
    };
    if (inc.el.readyState >= 1) seek();
    else inc.el.addEventListener('loadedmetadata', seek, { once: true });
    void inc.el.play().then(
      () => { inc.unlocked = true; },
      () => {},
    );
    inc.gain.gain.cancelScheduledValues(now);
    inc.gain.gain.setValueAtTime(0, now);
    inc.gain.gain.linearRampToValueAtTime(1, now + FADE_SEC);
    out.gain.gain.cancelScheduledValues(now);
    out.gain.gain.setValueAtTime(out.gain.gain.value, now);
    out.gain.gain.linearRampToValueAtTime(0, now + FADE_SEC);
    const outEl = out.el;
    window.setTimeout(() => {
      if (this.decks[this.active].el !== outEl) outEl.pause();
    }, FADE_SEC * 1000 + 100);
    out.track = null;
    this.history.push(track.id);
    if (this.history.length > 20) this.history.shift();
    this.startedAt = now;
    this.onTrack?.(track);
  }

  /** Previews are 30 s: replay the track's phrase (extended mix), then chain the next track of the same mode. */
  private watch(): void {
    if (this.mode !== 'set' && this.mode !== 'rest') return;
    const d = this.decks[this.active];
    if (!d.track) return;
    const lp = d.loop;
    const t = d.el.currentTime;
    if (lp && (d.loopsLeft ?? 0) > 0 && t >= lp.end - 0.3 && t < lp.end + 0.3) {
      // jump back exactly one phrase: same position in the bar, so the music keeps its groove
      d.el.currentTime = t - (lp.end - lp.start);
      d.loopsLeft = (d.loopsLeft ?? 1) - 1;
      return;
    }
    const dur = Number.isFinite(d.el.duration) ? d.el.duration : d.track.duration;
    if (d.el.ended || (dur > 0 && d.el.currentTime > dur - FADE_SEC - 0.2)) {
      const next = this.pick(this.mode, d.track.id);
      if (next) this.crossfadeTo(next, this.mode);
    }
  }

  /**
   * Sports-watch chime (not ducked). Tick: soft rounded sine "pip" with a glassy overtone.
   * Start (long): two-note rising chime (E6 -> B6) that rings out.
   */
  beep(long: boolean): void {
    const t = this.ctx.currentTime + 0.01;
    if (long) {
      this.chime(1318.5, t, 0.5, 0.22);
      this.chime(1975.5, t + 0.11, 0.7, 0.2);
    } else {
      this.chime(1318.5, t, 0.16, 0.18);
    }
  }

  /** One bell-like note: sine + quiet octave, fast attack, exponential ring-out, slight pitch settle. */
  private chime(freq: number, t: number, ring: number, peak: number): void {
    const out = this.ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(peak, t + 0.006);
    out.gain.exponentialRampToValueAtTime(0.0001, t + ring);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5200;
    out.connect(lp).connect(this.master);
    for (const [mult, level] of [[1, 1], [2, 0.18], [3.01, 0.05]] as const) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq * mult * 1.012, t);
      o.frequency.exponentialRampToValueAtTime(freq * mult, t + 0.03);
      g.gain.value = level;
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + ring + 0.05);
    }
  }

  private setDuck(on: boolean): void {
    this.onDuck?.(on);
    const now = this.ctx.currentTime;
    this.duck.gain.cancelScheduledValues(now);
    this.duck.gain.setTargetAtTime(on ? DUCK_GAIN : 1, now, on ? 0.05 : 0.25);
  }

  addScript(lines: { key: string; text: string; buffer: AudioBuffer }[]): void {
    for (const l of lines) this.script.set(l.key, { text: l.text, buffer: l.buffer });
  }

  /** Random choice among script variants `<id>~<n>` (never one of the last few). */
  private picker = new LinePicker();

  /** The script line for `key`, or one of its `<key>~<n>` variants. */
  private scriptLine(key: string): { text: string; buffer: AudioBuffer } | undefined {
    const hit = this.script.get(key);
    if (hit) return hit;
    const vs: { text: string; buffer: AudioBuffer }[] = [];
    for (let i = 0; i < 32; i++) {
      const v = this.script.get(`${key}~${i}`);
      if (v) vs.push(v);
    }
    return vs.length ? this.picker.pick(key, vs) : undefined;
  }

  hasScript(key: string): boolean {
    return this.script.has(key) || [...this.script.keys()].some((k) => k.startsWith(`${key}~`));
  }

  /** First rendered script line among `keys`, else the coach's line `id`. */
  sayFirst(keys: string[], id: string | null): void {
    const k = keys.find((x) => this.hasScript(x));
    if (k) this.say(k);
    else if (id) this.say(id);
  }

  /** Coach line by id; music ducks under it. Missing lines fall back to speechSynthesis. */
  say(id: string): void {
    const sc = this.scriptLine(id);
    const line = sc ? { id, text: sc.text, buffer: sc.buffer, lang: this.voice.lang } : this.voice.get(id);
    if (!line) return;
    this.speaking++;
    this.setDuck(true);
    const at = Math.max(this.ctx.currentTime, this.voiceEnd);
    const delayMs = (at - this.ctx.currentTime) * 1000;
    if (line.buffer) this.voiceEnd = at + line.buffer.duration + 0.15;
    if (delayMs > 30) window.setTimeout(() => this.onVoice?.(line.text), delayMs);
    else this.onVoice?.(line.text);
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      this.speaking = Math.max(0, this.speaking - 1);
      if (this.speaking === 0) {
        this.setDuck(false);
        this.onVoice?.(null);
      }
    };
    if (line.buffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = line.buffer;
      src.connect(this.master);
      src.onended = done;
      src.start(at);
      return;
    }
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(line.text);
      u.lang = line.lang === 'en' ? 'en-US' : 'fr-FR';
      u.rate = 1.05;
      u.onend = done;
      u.onerror = done;
      window.setTimeout(done, 8000); // safety: never stay ducked
      speechSynthesis.speak(u);
    } else {
      globalThis.setTimeout(done, 1500);
    }
  }

  dispose(): void {
    this.mode = 'stop';
    if (this.timer != null) window.clearInterval(this.timer);
    this.decks.forEach((d) => {
      d.el.pause();
      d.el.removeAttribute('src');
      d.el.load();
    });
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    releaseGymAudio();
    void this.ctx.close().catch(() => {});
  }
}
