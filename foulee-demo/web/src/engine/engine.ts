// Foulée Web Audio engine: beat-aligned transitions, sprint countdown, récup,
// rhythm-loss warning + walkman transitions, voice ducking.
import {
  fallbackVoice,
  loadCatalog,
  loadRealCatalog,
  loadVoice,
  VOICE_ALIASES,
  type DecodedTrack,
  type DecodedVoice,
} from './assets';
import { resetRhythm, stepRhythm, type RhythmPhase } from './rhythm';
import { normalizeTarget, targetLineId } from './target';
import { matchRatio, pickTrack, stepsOf, tempoError, trackCadence, trackMatches } from './selection';
import {
  barDuration,
  beatPeriod,
  equalPowerCurve,
  extendGrid,
  halfBeatTimes,
  incomingOffset,
  markDownbeats,
  planCountdown,
  smoothstep,
  type GridBeat,
} from './timing';
import type { Engine, EngineEvent, EngineState, Mode, Track, TransitionKind, VoiceLine } from './types';
import { planWalkman, scheduleWalkman, type WalkmanConfig, type WalkmanDir } from './walkman';

// ---------------------------------------------------------------- constants to tune
export const TUNING = {
  /** scheduler timer period (ms) */
  TICK_MS: 25,
  /** audio actions are committed this far ahead (s) */
  LOOKAHEAD: 0.15,
  /** a transition downbeat must be at least this far ahead (s) */
  MIN_LEAD: 0.3,
  /** crossfade length in bars of the outgoing track, same tempo (steady) */
  XFADE_BARS_SAME_TEMPO: 1,
  /** crossfade length in bars when the tempo changes (half a bar = less beat clash) */
  XFADE_BARS_TEMPO_CHANGE: 0.5,
  /** sprint: incoming hook fades in this fast (s) so "go" lands hard */
  SPRINT_FADE_IN: 0.03,
  /** sprint: outgoing fades out over this many bars */
  SPRINT_FADE_OUT_BARS: 0.5,
  /** music bus level while a voice line plays (0.12 ≈ −18 dB) */
  DUCK_LEVEL: 0.12,
  DUCK_ATTACK: 0.04,
  DUCK_RELEASE: 0.3,
  /** récup only: wait for the pace slider to settle before re-picking (s) */
  PACE_DEBOUNCE: 1.5,
  /** rhythm loss: a > 4 % drift must last this long (s) */
  RHYTHM_SUSTAIN: 1.5,
  /** rhythm loss: grace period after the warning line ends, in bars */
  RHYTHM_GRACE_BARS: 2,
  /** after a failed walkman (no better track), wait before trying again (s) */
  RHYTHM_RETRY: 8,
  /** steady: when fewer than N bars remain in the preview, move on */
  STEADY_BARS_LEFT: 2,
  /** sprint lasts this many beats of the sprint track */
  SPRINT_BEATS: 16,
  RECUP_PACE: 140,
  /** récup target cadence (72.5 BPM half-time) */
  RECUP_TARGET_PACE: 145,
  PACE_EASE_SEC: 3,
  DEFAULT_PACE: 172,
  MASTER_LEVEL: 0.9,

  // ---- walkman transition
  /** length of the cassette effect, ending on the new track's downbeat (s) */
  WALKMAN_DURATION: 1.8,
  WALKMAN_STUTTERS: 3,
  WALKMAN_GRAIN: 0.12,
  WALKMAN_GRAIN_GAP: 0.015,
  WALKMAN_WOBBLE_SHARE: 0.45,
  WALKMAN_WOW_HZ: 5.5,
  WALKMAN_WOW_DEPTH: 0.045,
  WALKMAN_FLUTTER_HZ: 14,
  WALKMAN_FLUTTER_DEPTH: 0.012,
  WALKMAN_SLOW_RATE: 0.5,
  WALKMAN_FAST_RATE: 1.9,
  WALKMAN_CHIRP: 0.35,
  /** tape layer level (on its own bus: NOT ducked, so it stays audible under the coach) */
  WALKMAN_FX_LEVEL: 0.7,
  WALKMAN_MECH_LEVEL: 0.5,
  /** the new track's fade-in when it lands (s) */
  WALKMAN_LAND_FADE: 0.02,
};

function walkmanConfig(): WalkmanConfig {
  const T = TUNING;
  return {
    STUTTERS: T.WALKMAN_STUTTERS,
    GRAIN: T.WALKMAN_GRAIN,
    GRAIN_GAP: T.WALKMAN_GRAIN_GAP,
    WOBBLE_SHARE: T.WALKMAN_WOBBLE_SHARE,
    WOW_HZ: T.WALKMAN_WOW_HZ,
    WOW_DEPTH: T.WALKMAN_WOW_DEPTH,
    FLUTTER_HZ: T.WALKMAN_FLUTTER_HZ,
    FLUTTER_DEPTH: T.WALKMAN_FLUTTER_DEPTH,
    SLOW_RATE: T.WALKMAN_SLOW_RATE,
    FAST_RATE: T.WALKMAN_FAST_RATE,
    CHIRP: T.WALKMAN_CHIRP,
    FX_LEVEL: T.WALKMAN_FX_LEVEL,
    MECH_LEVEL: T.WALKMAN_MECH_LEVEL,
  };
}

const MAX_EVENTS = 50;

// ---------------------------------------------------------------- internals
interface LoadedTrack {
  track: Track;
  buffer: AudioBuffer;
  isDown: boolean[];
  /** last playable track time (s) */
  playEnd: number;
}

/** One playback of a track: track time 0 ↔ context time t0. */
interface Inst {
  lt: LoadedTrack;
  t0: number;
  source: AudioBufferSourceNode | null;
  gain: GainNode | null;
}

/** Which instance is audible (primary) between two context times. */
interface Segment {
  inst: Inst;
  from: number;
  to: number;
}

interface Action {
  at: number;
  /** audio actions run LOOKAHEAD early; state actions run on time */
  audio: boolean;
  fn: () => void;
  tag?: string;
}

type TxReason = 'steady' | 'pace' | 'sprint' | 'recup' | 'resume' | 'walkman';

interface PlannedTx {
  incoming: Inst;
  outgoing: Inst;
  D: number;
  offset: number;
  fadeIn: number;
  fadeOut: number;
  reason: TxReason;
  kind: TransitionKind;
  prevTo: number;
  /** when audio must be committed (D, or the walkman FX start) */
  commitAt: number;
  walkman?: { dir: WalkmanDir; start: number };
  token: number;
}

const wall = () => performance.now() / 1000;

function prepTrack(d: DecodedTrack): LoadedTrack {
  return {
    track: d.track,
    buffer: d.buffer,
    isDown: markDownbeats(d.track),
    playEnd: Math.min(d.track.duration || d.buffer.duration, d.buffer.duration) - 0.02,
  };
}

const fmtBpm = (b: number) => Math.round(b);

export class FouleeEngine implements Engine {
  private catalog: LoadedTrack[];
  private voices: Map<string, DecodedVoice>;
  private catalogSource: 'catalog' | 'dev';
  private voiceSource: 'voice' | 'fallback' | 'partial';
  private catalogListed: number;

  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private fxBus!: GainNode;
  private voiceBus!: GainNode;

  private timeline: Segment[] = [];
  private actions: Action[] = [];
  private pending: PlannedTx | null = null;
  private currentInst: Inst | null = null;
  private recent: number[] = [];
  private txToken = 0;

  private state: EngineState;
  private listeners = new Set<(s: EngineState) => void>();
  private beatListeners = new Set<(b: { index: number; isDownbeat: boolean }) => void>();
  private stepListeners = new Set<() => void>();

  private rhythm: RhythmPhase = resetRhythm();
  private rhythmHoldUntil = 0;
  private paceDirty = false;
  private lastPaceChangeAt = 0;
  private ease: { from: number; to: number; start: number; dur: number } | null = null;
  private savedPace: number | null = null;
  private duckEnd = 0;
  private startedAt = 0;

  private timer: ReturnType<typeof setInterval> | null = null;
  private raf = 0;
  private lastAud: number | null = null;
  private beatIndex = 0;
  private nextFreeStep: number | null = null;
  private lastStep = 0;
  private lastEmit = 0;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private refreshing = false;

  private voiceSources = new Set<AudioBufferSourceNode>();
  /** Revision 3: only these catalog ids (null = all), this coach's voice.json */
  private trackIds: number[] | null = null;
  private voiceUrl = 'voice.json';
  private voiceLang: string | undefined;
  private voiceBusyUntil = 0;

  constructor(
    tracks: DecodedTrack[],
    catalogSource: 'catalog' | 'dev',
    catalogListed: number,
    voices: Map<string, DecodedVoice>,
    voiceSource: 'voice' | 'fallback' | 'partial',
    opts: LoadEngineOptions = {},
  ) {
    this.catalog = tracks.map(prepTrack);
    this.trackIds = opts.trackIds?.length ? [...opts.trackIds] : null;
    this.voiceUrl = opts.voiceUrl || 'voice.json';
    this.voiceLang = opts.voiceLang;
    this.catalogSource = catalogSource;
    this.catalogListed = catalogListed;
    this.voices = voices;
    this.voiceSource = voiceSource;
    this.state = {
      playing: false,
      pace: TUNING.DEFAULT_PACE,
      mode: 'run',
      current: null,
      next: null,
      trackBpm: null,
      matchRatio: null,
      positionSec: 0,
      voice: null,
      ducking: false,
      events: [],
      rhythmWarning: false,
      stepsPerBeat: 2,
      transition: 'none',
      targetCadence: normalizeTarget(opts.targetCadence),
    };
    this.state.next = this.predictNext()?.track ?? null;
    this.timer = setInterval(() => this.tick(), TUNING.TICK_MS);
    if (this.needsRefresh()) this.refreshTimer = setInterval(() => void this.refreshAssets(), 10000);
  }

  /** Debug info (not part of the contract). */
  get info() {
    return {
      catalogSource: this.catalogSource,
      voiceSource: this.voiceSource,
      tracks: this.catalog.length,
      listed: this.catalogListed,
      rhythm: this.rhythm.kind,
    };
  }

  /** Tear down timers and audio (not part of the contract; handy for HMR/tests). */
  dispose() {
    this.stop();
    if (this.timer) clearInterval(this.timer);
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.timer = this.refreshTimer = null;
    void this.ctx?.close();
    this.ctx = null;
  }

  // ------------------------------------------------------------ public API
  async start(): Promise<void> {
    if (this.state.playing) return;
    // iPhone: play even when the ring/silent switch is on (Safari 17+).
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = 'playback';
    if (!this.ctx) this.buildGraph();
    const ctx = this.ctx!;
    if (ctx.state !== 'running') await ctx.resume();
    if (this.catalog.length === 0) throw new Error('empty catalog');

    this.actions = [];
    this.timeline = [];
    this.pending = null;
    this.duckEnd = 0;
    this.voiceBusyUntil = 0;
    this.rhythm = resetRhythm();
    this.musicBus.gain.cancelScheduledValues(0);
    this.musicBus.gain.setValueAtTime(1, ctx.currentTime);

    const lt = this.pick(this.state.mode === 'recup' ? TUNING.RECUP_TARGET_PACE : this.runTarget(), this.state.mode === 'recup' ? 'recup' : 'run', null);
    const when = ctx.currentTime + 0.1;
    const offset = incomingOffset(lt.track, false);
    const inst = this.makeInst(lt, when - offset);
    this.startSource(inst, when, offset);
    this.fade(inst.gain!.gain, 0, 1, when, 0.05, 'in');
    this.timeline = [{ inst, from: when, to: inst.t0 + lt.playEnd }];
    this.currentInst = inst;
    this.startedAt = when;
    this.lastAud = null;
    this.nextFreeStep = null;

    this.state = { ...this.state, playing: true, positionSec: offset, rhythmWarning: false, transition: 'none' };
    if (this.state.mode === 'sprint') this.state.mode = 'run';
    this.pushEvent('start', `Start — ${this.state.pace} spm`);
    this.landTrack(inst);
    this.paceDirty = false;

    // welcome on the second downbeat
    const downs = this.gridBeats(when + 1, when + 12).filter((b) => b.isDownbeat);
    if (downs[0]) this.playVoice('welcome', downs[0].time);
    const tc = this.state.targetCadence;
    const tLine = tc != null ? this.targetLine(tc) : null;
    if (tLine && downs[1]) this.playVoice(tLine, downs[1].time);

    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    if (!this.state.playing) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    for (const seg of this.timeline) {
      const g = seg.inst.gain;
      if (g) {
        this.holdAt(g.gain, now);
        g.gain.linearRampToValueAtTime(0, now + 0.15);
      }
      try {
        seg.inst.source?.stop(now + 0.2);
      } catch {
        /* already stopped */
      }
    }
    // silence any walkman FX in flight
    this.holdAt(this.fxBus.gain, now);
    this.fxBus.gain.linearRampToValueAtTime(0, now + 0.05);
    this.fxBus.gain.setValueAtTime(1, now + 2.5);
    for (const s of this.voiceSources) {
      try {
        s.stop(now + 0.05);
      } catch {
        /* noop */
      }
    }
    this.voiceSources.clear();
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.timeline = [];
    this.actions = [];
    this.pending = null;
    this.currentInst = null;
    this.ease = null;
    this.rhythm = resetRhythm();
    cancelAnimationFrame(this.raf);
    this.state = {
      ...this.state,
      playing: false,
      mode: this.state.mode === 'sprint' ? 'run' : this.state.mode,
      voice: null,
      ducking: false,
      current: null,
      trackBpm: null,
      matchRatio: null,
      positionSec: 0,
      rhythmWarning: false,
      transition: 'none',
    };
    this.state.next = this.predictNext()?.track ?? null;
    this.pushEvent('stop', 'Stop');
    this.emit();
  }

  setPace(spm: number): void {
    const pace = Math.round(Math.min(220, Math.max(100, spm)));
    this.ease = null; // the user grabbed the slider
    this.applyPace(pace, true);
  }

  /**
   * Run goal: pick tracks at `spm` instead of the live pace (null = follow the pace again).
   * Announces the nearest `run_target_cadence_<n>` line when the coach has one.
   */
  setTargetCadence(spm: number | null): void {
    const t = normalizeTarget(spm);
    if (t === this.state.targetCadence) return;
    this.state = { ...this.state, targetCadence: t };
    this.pushEvent('pace_change', t != null ? `Target cadence ${t} spm` : 'Target cadence off');
    if (!this.state.playing) {
      this.state = { ...this.state, next: this.predictNext()?.track ?? null };
    } else if (t != null && this.state.mode === 'run') {
      const D = this.nextDownbeatTime();
      const line = this.targetLine(t);
      if (line && D !== null) this.playVoice(line, D);
      const cur = this.lastInst()?.lt.track;
      if (cur && !trackMatches(t, cur)) {
        const lt = this.pick(t, 'run', cur.id);
        if (tempoError(trackCadence(lt.track), t) < tempoError(trackCadence(cur), t) - 1e-9) {
          this.clearRhythm();
          this.planTransition(lt, 'pace');
          this.pushEvent('pace_change', `Target → ${fmtBpm(lt.track.bpm)} BPM`);
        }
      }
    }
    this.emit();
  }

  /** Cadence the run mode selects for: the run-goal target when set, else the live pace. */
  private runTarget(): number {
    return this.state.targetCadence ?? this.state.pace;
  }

  /** Nearest run_target_cadence line with real audio (no speech fallback for these). */
  private targetLine(spm: number): string | null {
    return targetLineId(spm, (id) => !!this.voices.get(id)?.buffer);
  }

  setRecup(on: boolean): void {
    if (on && this.state.mode !== 'recup') {
      this.cancelSprint();
      this.clearRhythm();
      this.savedPace = this.state.pace;
      this.state = { ...this.state, mode: 'recup' };
      this.easePace(TUNING.RECUP_PACE);
      this.paceDirty = false;
      this.pushEvent('recup_on', 'Recovery');
      if (this.state.playing) {
        const D = this.nextDownbeatTime();
        if (D !== null) this.playVoice('recup_start', D);
        const lt = this.pick(TUNING.RECUP_TARGET_PACE, 'recup', this.lastInst()?.lt.track.id ?? null);
        this.planTransition(lt, 'recup');
      }
      this.emit();
    } else if (!on && this.state.mode === 'recup') {
      const back = this.savedPace ?? TUNING.DEFAULT_PACE;
      this.savedPace = null;
      this.state = { ...this.state, mode: 'run' };
      this.easePace(back);
      this.paceDirty = false;
      this.clearRhythm();
      this.pushEvent('recup_off', `Resume — ${back} spm`);
      if (this.state.playing) {
        const D = this.nextDownbeatTime();
        if (D !== null) this.playVoice('recup_end', D);
        const lt = this.pick(this.state.targetCadence ?? back, 'run', this.lastInst()?.lt.track.id ?? null);
        this.planTransition(lt, 'resume');
      }
      this.emit();
    }
  }

  sprint(): void {
    if (!this.state.playing || this.state.mode === 'sprint') return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    if (this.state.mode === 'recup') {
      // sprinting ends the recovery; keep the slider where it is
      this.ease = null;
      this.savedPace = null;
      this.pushEvent('recup_off', 'Recovery over');
    }
    this.cancelPending();
    this.clearRhythm();

    let beats = this.gridBeats(now, now + 20);
    let plan = planCountdown(beats, now, TUNING.MIN_LEAD);
    if (!plan) {
      const ref = this.lastInst()?.lt.track;
      const period = ref ? beatPeriod(ref) : 60 / (this.state.pace / 2);
      if (!beats.length) beats = [{ time: now + TUNING.MIN_LEAD, isDownbeat: true }];
      beats = extendGrid(beats, period, now + 20);
      plan = planCountdown(beats, now, TUNING.MIN_LEAD);
    }
    if (!plan) return;

    const lt = this.pick(this.state.pace, 'sprint', this.lastInst()?.lt.track.id ?? null);
    this.planTransition(lt, 'sprint', plan.go);

    this.playVoice('countdown_3', plan.counts[0], 'sprint');
    this.playVoice('countdown_2', plan.counts[1], 'sprint');
    this.playVoice('countdown_1', plan.counts[2], 'sprint');
    this.playVoice('countdown_go', plan.go, 'sprint');

    this.state = { ...this.state, mode: 'sprint' };
    this.pushEvent('sprint', 'Sprint!');
    this.emit();

    const end = plan.go + TUNING.SPRINT_BEATS * beatPeriod(lt.track);
    this.actions.push({
      at: end,
      audio: false,
      tag: 'sprint',
      fn: () => {
        if (this.state.mode !== 'sprint') return;
        this.state = { ...this.state, mode: 'run' };
        this.pushEvent('sprint', 'Sprint over');
        const D = this.nextDownbeatTime();
        if (D !== null) this.playVoice('sprint_end', D);
        this.clearRhythm();
        this.emit();
      },
    });
  }

  artistCheer(): void {
    this.cheer('artist_km5', 'artist_cheer', 'Artist message');
  }

  friendCheer(): void {
    this.cheer('friend_cheer', 'voice', 'Friend message');
  }

  getState(): EngineState {
    return this.state;
  }

  subscribe(fn: (s: EngineState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onBeat(fn: (b: { index: number; isDownbeat: boolean }) => void): () => void {
    this.beatListeners.add(fn);
    return () => this.beatListeners.delete(fn);
  }

  onStep(fn: () => void): () => void {
    this.stepListeners.add(fn);
    return () => this.stepListeners.delete(fn);
  }

  // ------------------------------------------------------------ graph
  private buildGraph() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = TUNING.MASTER_LEVEL;
    this.master.connect(ctx.destination);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 8;
    comp.ratio.value = 3;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    comp.connect(this.master);

    // tracks → musicBus (ducked) → compressor
    this.musicBus = ctx.createGain();
    this.musicBus.connect(comp);
    // walkman FX → fxBus (not ducked) → compressor
    this.fxBus = ctx.createGain();
    this.fxBus.connect(comp);
    // voice → master (separate)
    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = 1;
    this.voiceBus.connect(this.master);
  }

  private makeInst(lt: LoadedTrack, t0: number): Inst {
    return { lt, t0, source: null, gain: null };
  }

  private startSource(inst: Inst, when: number, offset: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = inst.lt.buffer;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(g);
    g.connect(this.musicBus);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    src.start(when, Math.max(0, offset));
    inst.source = src;
    inst.gain = g;
  }

  /** cancelAndHoldAtTime where available, otherwise a best-effort hold. */
  private holdAt(p: AudioParam, t: number) {
    const anyP = p as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam };
    if (typeof anyP.cancelAndHoldAtTime === 'function') {
      anyP.cancelAndHoldAtTime(t);
    } else {
      const v = p.value;
      p.cancelScheduledValues(t);
      p.setValueAtTime(v, t);
    }
  }

  /** Equal-power fade as a piecewise-linear ramp (robust to overlapping automation). */
  private fade(p: AudioParam, from: number, to: number, start: number, dur: number, dir: 'in' | 'out') {
    this.holdAt(p, start);
    if (dur <= 0.005) {
      p.linearRampToValueAtTime(to, start + 0.005);
      return;
    }
    const n = 16;
    const curve = equalPowerCurve(n, dir);
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    p.setValueAtTime(dir === 'in' ? lo : hi, start);
    for (let i = 1; i <= n; i++) p.linearRampToValueAtTime(lo + (hi - lo) * curve[i], start + (dur * i) / n);
  }

  // ------------------------------------------------------------ timeline / grid
  private lastInst(): Inst | null {
    return this.timeline.length ? this.timeline[this.timeline.length - 1].inst : null;
  }

  /** Audible beats between two context times, across all segments. */
  private gridBeats(from: number, to: number): GridBeat[] {
    const out: GridBeat[] = [];
    const eps = 1e-6;
    for (const seg of this.timeline) {
      const lo = Math.max(seg.from, from);
      const hi = Math.min(seg.to, to, seg.inst.t0 + seg.inst.lt.playEnd);
      if (hi <= lo) continue;
      const { beats } = seg.inst.lt.track;
      const isDown = seg.inst.lt.isDown;
      for (let j = 0; j < beats.length; j++) {
        const c = seg.inst.t0 + beats[j];
        if (c >= lo - eps && c < hi - eps) out.push({ time: c, isDownbeat: isDown[j] });
      }
    }
    out.sort((a, b) => a.time - b.time);
    return out;
  }

  private nextDownbeatTime(minLead = TUNING.MIN_LEAD): number | null {
    if (!this.ctx) return null;
    const t = this.ctx.currentTime + minLead;
    const b = this.gridBeats(t, t + 20).find((x) => x.isDownbeat);
    return b ? b.time : null;
  }

  private nextBeatTime(minLead = TUNING.MIN_LEAD): number {
    const t = this.ctx!.currentTime + minLead;
    return this.gridBeats(t, t + 5)[0]?.time ?? t;
  }

  // ------------------------------------------------------------ selection
  /** `targetPace` is a cadence (steps/min). */
  private pick(targetPace: number, mode: Mode, excludeId: number | null): LoadedTrack {
    const t = pickTrack(
      this.catalog.map((l) => l.track),
      { targetPace, mode, recent: this.recent, excludeId },
    );
    return this.catalog.find((l) => l.track === t) ?? this.catalog[0];
  }

  private predictNext(): LoadedTrack | null {
    if (!this.catalog.length) return null;
    const mode = this.state.mode;
    const target = mode === 'recup' ? TUNING.RECUP_TARGET_PACE : this.runTarget();
    const exclude = this.lastInst()?.lt.track.id ?? null;
    return this.pick(target, mode === 'sprint' ? 'run' : mode, exclude);
  }

  // ------------------------------------------------------------ transitions
  /**
   * Plan a transition to `lt` on the next downbeat of whatever is playing at
   * that time (or exactly at `atTime`, which must be a downbeat). Audio is
   * committed LOOKAHEAD seconds before; until then the plan can be replaced.
   * A walkman transition reserves WALKMAN_DURATION before the downbeat for the FX.
   */
  private planTransition(lt: LoadedTrack, reason: TxReason, atTime?: number, dir?: WalkmanDir): PlannedTx | null {
    const ctx = this.ctx;
    if (!ctx || !this.timeline.length) return null;
    this.cancelPending();
    const now = ctx.currentTime;
    const last = this.timeline[this.timeline.length - 1];
    const outgoing = last.inst;
    const isWalkman = reason === 'walkman';
    const fxLen = isWalkman ? TUNING.WALKMAN_DURATION : 0;
    const minT = Math.max(now + TUNING.MIN_LEAD + fxLen, last.from + 0.05 + fxLen);

    let D = atTime;
    if (D === undefined) {
      const b = this.gridBeats(minT, minT + 20).find((x) => x.isDownbeat);
      D = b ? b.time : minT;
    }
    if (D < now + 0.02) D = now + 0.02;

    const useHook = reason === 'sprint';
    const offset = incomingOffset(lt.track, useHook);
    const bar = barDuration(outgoing.lt.track);
    let fadeIn: number;
    let fadeOut: number;
    if (useHook) {
      fadeIn = TUNING.SPRINT_FADE_IN;
      fadeOut = TUNING.SPRINT_FADE_OUT_BARS * bar;
    } else if (isWalkman) {
      fadeIn = TUNING.WALKMAN_LAND_FADE;
      fadeOut = 0.012;
    } else {
      const sameTempo = tempoError(trackCadence(lt.track), trackCadence(outgoing.lt.track)) <= 0.04;
      fadeIn = fadeOut = (sameTempo ? TUNING.XFADE_BARS_SAME_TEMPO : TUNING.XFADE_BARS_TEMPO_CHANGE) * bar;
    }
    const outEnd = outgoing.t0 + outgoing.lt.playEnd;
    if (!isWalkman) fadeOut = Math.max(0.02, Math.min(fadeOut, outEnd - D));

    const kind: TransitionKind = useHook ? 'hook' : isWalkman ? 'walkman' : 'crossfade';
    const fxStart = Math.max(now + 0.05, D - fxLen);
    const incoming = this.makeInst(lt, D - offset);
    const tx: PlannedTx = {
      incoming,
      outgoing,
      D,
      offset,
      fadeIn,
      fadeOut,
      reason,
      kind,
      prevTo: last.to,
      commitAt: isWalkman ? fxStart : D,
      walkman: isWalkman ? { dir: dir ?? 'slow', start: fxStart } : undefined,
      token: ++this.txToken,
    };
    last.to = D;
    this.timeline.push({ inst: incoming, from: D, to: incoming.t0 + lt.playEnd });
    this.pending = tx;
    this.state = { ...this.state, next: lt.track, transition: kind };
    if (tx.commitAt - now <= TUNING.LOOKAHEAD) this.commit(tx);
    this.emit();
    return tx;
  }

  private cancelPending() {
    const p = this.pending;
    if (!p) return;
    const idx = this.timeline.findIndex((s) => s.inst === p.incoming);
    if (idx > 0) {
      this.timeline.splice(idx, 1);
      this.timeline[idx - 1].to = p.prevTo;
    }
    this.pending = null;
    if (this.state.transition !== 'none') this.state = { ...this.state, transition: 'none' };
    if (p.kind === 'walkman' && this.rhythm.kind === 'transition') this.rhythm = resetRhythm();
  }

  private commit(tx: PlannedTx) {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const out = tx.outgoing;

    if (tx.walkman) {
      const s = Math.max(tx.walkman.start, now);
      if (out.gain && out.source) {
        this.holdAt(out.gain.gain, s);
        out.gain.gain.linearRampToValueAtTime(0, s + 0.012);
        try {
          out.source.stop(s + 0.03);
        } catch {
          /* noop */
        }
      }
      const cfg = walkmanConfig();
      const plan = planWalkman(s, tx.D, s - out.t0, tx.walkman.dir, cfg, out.lt.buffer.duration);
      try {
        scheduleWalkman(ctx, this.fxBus, out.lt.buffer, plan, tx.walkman.dir, cfg);
      } catch (e) {
        console.error('[foulee] walkman fx failed', e);
      }
    }

    const when = Math.max(tx.D, now);
    const off = tx.offset + (when - tx.D);
    this.startSource(tx.incoming, when, off);
    this.fade(tx.incoming.gain!.gain, 0, 1, when, tx.fadeIn, 'in');
    if (!tx.walkman && out.gain && out.source) {
      this.fade(out.gain.gain, 0, 1, when, tx.fadeOut, 'out');
      try {
        out.source.stop(when + tx.fadeOut + 0.05);
      } catch {
        /* noop */
      }
    }
    this.pending = null;
    this.actions.push({ at: tx.D, audio: false, fn: () => this.landTrack(tx.incoming, tx) });
    this.actions.push({
      at: tx.D + Math.max(tx.fadeIn, tx.walkman ? 0 : tx.fadeOut),
      audio: false,
      fn: () => {
        if (this.txToken === tx.token && this.state.transition !== 'none') {
          this.state = { ...this.state, transition: 'none' };
          this.emit();
        }
      },
    });
  }

  /** The incoming track becomes "current" (state, recent list, event). */
  private landTrack(inst: Inst, tx?: PlannedTx) {
    this.currentInst = inst;
    const t = inst.lt.track;
    this.recent.push(t.id);
    if (this.recent.length > 8) this.recent.shift();
    const now = this.ctx?.currentTime ?? 0;
    this.timeline = this.timeline.filter((s) => s.to > now - 1);
    if (this.rhythm.kind === 'transition' || tx?.kind === 'walkman') this.rhythm = resetRhythm();
    const spb = stepsOf(t);
    this.state = {
      ...this.state,
      current: t,
      trackBpm: t.bpm,
      stepsPerBeat: spb,
      matchRatio: matchRatio(this.state.pace, t.bpm, spb),
    };
    this.state.next = this.pending?.incoming.lt.track ?? this.predictNext()?.track ?? null;
    this.pushEvent('track_change', `Track: ${t.title} — ${fmtBpm(t.bpm)} BPM${spb === 1 ? ' (full-time)' : ''}`);
    this.emit();
  }

  // ------------------------------------------------------------ voice
  /** Line for an id: real audio, else its alias's real audio, else speech/beep fallback. */
  private lineFor(id: string): DecodedVoice {
    const v = this.voices.get(id);
    if (v?.buffer) return v;
    const alias = VOICE_ALIASES[id] ? this.voices.get(VOICE_ALIASES[id]) : undefined;
    if (alias?.buffer) return alias;
    return v ?? fallbackVoice(id);
  }

  private voiceDuration(id: string): number {
    const v = this.lineFor(id);
    return v.buffer ? v.buffer.duration : v.line.duration;
  }

  /** Schedule a line at `at` (pushed later if another line is still talking). Returns the actual start. */
  private playVoice(id: string, at: number, tag?: string): { line: VoiceLine; at: number; dur: number } | null {
    if (!this.ctx) return null;
    const v = this.lineFor(id);
    const line = v.line;
    const dur = v.buffer ? v.buffer.duration : line.duration;
    // don't talk over another line: push non-countdown lines to the next beat after it
    if (line.role !== 'countdown' && at < this.voiceBusyUntil) {
      const b = this.gridBeats(this.voiceBusyUntil + 0.1, this.voiceBusyUntil + 10)[0];
      at = b ? b.time : this.voiceBusyUntil + 0.1;
    }
    this.voiceBusyUntil = Math.max(this.voiceBusyUntil, at + dur);
    if (v.buffer) {
      const buffer = v.buffer;
      this.actions.push({
        at,
        audio: true,
        tag,
        fn: () => {
          const ctx = this.ctx!;
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.connect(this.voiceBus);
          const when = Math.max(at, ctx.currentTime);
          src.start(when);
          this.voiceSources.add(src);
          src.onended = () => {
            this.voiceSources.delete(src);
            src.disconnect();
          };
          this.duck(when, when + dur);
        },
      });
    } else {
      this.actions.push({
        at: at - 0.05,
        audio: false,
        tag,
        fn: () => {
          const now = this.ctx!.currentTime;
          this.speak(line.text);
          this.duck(now, now + dur);
        },
      });
    }
    this.actions.push({
      at,
      audio: false,
      tag,
      fn: () => {
        this.state = { ...this.state, voice: line, ducking: true };
        const who = line.role === 'artist' ? 'Artist' : line.role === 'friend' ? 'Friend' : 'Coach';
        if (line.role !== 'countdown') this.pushEvent('voice', `${who}: “${line.text}”`);
        this.emit();
      },
    });
    this.actions.push({
      at: at + dur,
      audio: false,
      tag,
      fn: () => {
        const now = this.ctx?.currentTime ?? 0;
        const stillDucked = now < this.duckEnd - 0.02;
        this.state = {
          ...this.state,
          voice: this.state.voice === line ? null : this.state.voice,
          ducking: stillDucked,
        };
        this.emit();
      },
    });
    return { line, at, dur };
  }

  private speak(text: string) {
    if (typeof speechSynthesis === 'undefined') return;
    const u = new SpeechSynthesisUtterance(text);
    const fr = this.voiceLang?.startsWith('fr');
    u.lang = fr ? 'fr-FR' : 'en-US';
    const voices = speechSynthesis.getVoices();
    const en = voices.find((v) => v.lang === u.lang) ?? voices.find((v) => v.lang.startsWith(fr ? 'fr' : 'en'));
    if (en) u.voice = en;
    u.rate = 1.1;
    speechSynthesis.speak(u);
  }

  /** Duck the music bus between start and end (fast attack, DUCK_RELEASE release). */
  private duck(start: number, end: number) {
    const ctx = this.ctx!;
    const g = this.musicBus.gain;
    const now = ctx.currentTime;
    const { DUCK_LEVEL, DUCK_ATTACK, DUCK_RELEASE } = TUNING;
    if (this.duckEnd > now && start <= this.duckEnd + DUCK_RELEASE + 0.1) {
      // overlapping / back-to-back lines: just extend the current duck
      const s = Math.max(now, Math.min(start, this.duckEnd));
      this.holdAt(g, s);
      g.linearRampToValueAtTime(DUCK_LEVEL, s + 0.01);
    } else {
      const s = Math.max(now, start - DUCK_ATTACK);
      this.holdAt(g, s);
      g.linearRampToValueAtTime(DUCK_LEVEL, Math.max(start, s + 0.01));
    }
    this.duckEnd = Math.max(this.duckEnd, end);
    g.setValueAtTime(DUCK_LEVEL, this.duckEnd);
    g.linearRampToValueAtTime(1, this.duckEnd + DUCK_RELEASE);
  }

  private cheer(lineId: string, type: EngineEvent['type'], label: string) {
    if (!this.state.playing) return;
    const D = this.nextDownbeatTime() ?? this.ctx!.currentTime + TUNING.MIN_LEAD;
    this.pushEvent(type, label);
    this.playVoice(lineId, D);
    this.emit();
  }

  private cancelSprint() {
    if (this.state.mode !== 'sprint') return;
    this.actions = this.actions.filter((a) => a.tag !== 'sprint');
    this.state = { ...this.state, mode: 'run' };
  }

  // ------------------------------------------------------------ pace & rhythm
  private applyPace(pace: number, fromUser: boolean) {
    if (pace === this.state.pace && !fromUser) return;
    const cur = this.currentInst?.lt.track;
    this.state = { ...this.state, pace, matchRatio: cur ? matchRatio(pace, cur.bpm, stepsOf(cur)) : null };
    if (fromUser) {
      this.paceDirty = true; // only used in récup (run mode uses the rhythm state machine)
      this.lastPaceChangeAt = wall();
    }
    if (!this.state.playing) this.state.next = this.predictNext()?.track ?? null;
    this.emit();
  }

  private easePace(to: number) {
    this.ease = { from: this.state.pace, to, start: wall(), dur: TUNING.PACE_EASE_SEC };
  }

  private clearRhythm() {
    this.rhythm = resetRhythm();
    if (this.state.rhythmWarning) this.state = { ...this.state, rhythmWarning: false };
  }

  /** Récup mode: user moved the slider → crossfade to a better track after a debounce. */
  private evaluateRecupPace() {
    this.paceDirty = false;
    const pace = this.state.pace;
    const ref = this.lastInst();
    if (!ref || !this.state.playing) return;
    if (trackMatches(pace, ref.lt.track, 0.06)) return;
    const lt = this.pick(pace, 'recup', ref.lt.track.id);
    if (tempoError(trackCadence(lt.track), pace) >= tempoError(trackCadence(ref.lt.track), pace) - 1e-9) return;
    this.pushEvent('pace_change', `Pace ${pace} spm → ${fmtBpm(lt.track.bpm)} BPM`);
    this.planTransition(lt, 'pace');
    this.emit();
  }

  /** Run mode: warning / back on beat / walkman transitions. */
  private stepRhythmMachine(now: number) {
    const cur = this.currentInst;
    const eligible =
      this.state.mode === 'run' &&
      !this.ease &&
      !!cur &&
      this.lastInst() === cur &&
      !this.pending &&
      now >= this.rhythmHoldUntil;
    if (!eligible || !cur) {
      if (this.rhythm.kind === 'drifting') this.rhythm = resetRhythm();
      return;
    }
    const track = cur.lt.track;
    const bar = barDuration(track);
    const graceSec = TUNING.MIN_LEAD + beatPeriod(track) + this.voiceDuration('rhythm_warning') + TUNING.RHYTHM_GRACE_BARS * bar;
    const r = stepRhythm(
      this.rhythm,
      { now, pace: this.state.pace, cadence: trackCadence(track), graceSec },
      { tolerance: 0.04, sustain: TUNING.RHYTHM_SUSTAIN },
    );
    this.rhythm = r.phase;
    switch (r.action) {
      case 'warn': {
        const played = this.playVoice('rhythm_warning', this.nextBeatTime());
        if (played) this.rhythm = { kind: 'warning', until: played.at + played.dur + TUNING.RHYTHM_GRACE_BARS * bar };
        this.state = { ...this.state, rhythmWarning: true };
        this.pushEvent('pace_change', 'Losing rhythm — warning');
        this.emit();
        break;
      }
      case 'back_on_beat':
        this.playVoice('back_on_beat', this.nextBeatTime());
        this.state = { ...this.state, rhythmWarning: false };
        this.pushEvent('pace_change', 'Back on the beat');
        this.emit();
        break;
      case 'clear':
        this.state = { ...this.state, rhythmWarning: false };
        this.emit();
        break;
      case 'walkman_slow':
      case 'walkman_fast': {
        const dir: WalkmanDir = r.action === 'walkman_slow' ? 'slow' : 'fast';
        this.state = { ...this.state, rhythmWarning: false };
        if (!this.startWalkman(dir)) {
          this.rhythm = resetRhythm();
          this.rhythmHoldUntil = now + TUNING.RHYTHM_RETRY;
          this.pushEvent('pace_change', dir === 'slow' ? 'No slower track available' : 'No faster track available');
        }
        this.emit();
        break;
      }
      default:
        break;
    }
  }

  /** Walkman transition to a slower/faster track matching the current pace. */
  private startWalkman(dir: WalkmanDir): boolean {
    const cur = this.currentInst?.lt.track;
    if (!cur) return false;
    const pace = this.state.pace;
    const lt = this.pick(pace, 'run', cur.id);
    const curCad = trackCadence(cur);
    const newCad = trackCadence(lt.track);
    const better = tempoError(newCad, pace) < tempoError(curCad, pace) - 1e-9;
    const rightWay = dir === 'slow' ? newCad < curCad : newCad > curCad;
    if (!better || !rightWay) return false;
    const tx = this.planTransition(lt, 'walkman', undefined, dir);
    if (!tx || !tx.walkman) return false;
    this.playVoice(dir === 'slow' ? 'slowing_beat' : 'speeding_beat', tx.walkman.start);
    this.pushEvent('pace_change', `Walkman ${dir === 'slow' ? '↓ slowing' : '↑ speeding'} to ${fmtBpm(lt.track.bpm)} BPM`);
    return true;
  }

  // ------------------------------------------------------------ scheduler
  private tick() {
    // pace easing (works even when not playing)
    if (this.ease) {
      const k = (wall() - this.ease.start) / this.ease.dur;
      const v = Math.round(this.ease.from + (this.ease.to - this.ease.from) * smoothstep(k));
      if (k >= 1) this.ease = null;
      if (v !== this.state.pace) this.applyPace(v, false);
    }
    const ctx = this.ctx;
    if (!ctx || !this.state.playing) return;
    const now = ctx.currentTime;

    // due actions, in time order
    if (this.actions.length) {
      this.actions.sort((a, b) => a.at - b.at);
      const due: Action[] = [];
      this.actions = this.actions.filter((a) => {
        const ready = a.audio ? a.at <= now + TUNING.LOOKAHEAD : a.at <= now;
        if (ready) due.push(a);
        return !ready;
      });
      for (const a of due) {
        try {
          a.fn();
        } catch (e) {
          console.error('[foulee] action failed', e);
        }
      }
    }

    this.visualClock();

    // commit a planned transition when it enters the lookahead window
    if (this.pending && this.pending.commitAt - now <= TUNING.LOOKAHEAD) this.commit(this.pending);

    // récup: debounced slider changes
    if (this.paceDirty && this.state.mode === 'recup' && !this.ease && wall() - this.lastPaceChangeAt >= TUNING.PACE_DEBOUNCE) {
      this.evaluateRecupPace();
    } else if (this.state.mode !== 'recup') {
      this.paceDirty = false;
    }

    // run: rhythm warning / walkman
    this.stepRhythmMachine(now);

    // steady: preview running out → track at the same cadence
    if (!this.pending && this.timeline.length) {
      const last = this.timeline[this.timeline.length - 1];
      const end = Math.min(last.to, last.inst.t0 + last.inst.lt.playEnd);
      const bar = barDuration(last.inst.lt.track);
      if (end - now < TUNING.STEADY_BARS_LEFT * bar) {
        const mode: Mode = this.state.mode;
        const ref = last.inst.lt.track;
        const target = mode === 'recup' ? TUNING.RECUP_TARGET_PACE : trackCadence(ref);
        const lt = this.pick(target, mode, ref.id);
        this.planTransition(lt, 'steady');
      }
    }
  }

  // ------------------------------------------------------------ visual clock (beats, steps, position)
  private frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    this.visualClock();
  };

  /**
   * Fires onBeat/onStep and updates positionSec. Driven by requestAnimationFrame
   * and also by the 25 ms scheduler tick, so it keeps working when rAF is throttled
   * (hidden pane / background tab). Idempotent: uses lastAud as the cursor.
   */
  private visualClock() {
    const ctx = this.ctx;
    if (!ctx || !this.state.playing) return;
    const lat = (ctx as AudioContext & { outputLatency?: number }).outputLatency || ctx.baseLatency || 0;
    const aud = ctx.currentTime - lat;
    if (this.lastAud === null || aud - this.lastAud > 1 || aud < this.lastAud) this.lastAud = aud - 0.0001;
    const from = this.lastAud;

    // beats
    const beats = this.gridBeats(from, aud);
    for (const b of beats) {
      const ev = { index: this.beatIndex++, isDownbeat: b.isDownbeat };
      this.beatListeners.forEach((fn) => fn(ev));
    }

    // steps: locked to the beat grid when matched (2 steps/beat half-time, 1 full-time)
    const cur = this.currentInst?.lt.track;
    const locked = !!cur && aud >= this.startedAt && trackMatches(this.state.pace, cur);
    if (locked) {
      const around = this.gridBeats(from - 2, aud + 2).map((b) => b.time);
      const times = stepsOf(cur) === 2 ? halfBeatTimes(around) : around;
      for (const t of times) {
        if (t >= from && t < aud) {
          this.lastStep = t;
          this.stepListeners.forEach((fn) => fn());
        }
      }
      this.nextFreeStep = null;
    } else if (aud >= this.startedAt) {
      const period = 60 / this.state.pace;
      if (this.nextFreeStep === null || this.nextFreeStep < aud - 1) {
        this.nextFreeStep = Math.max(aud, this.lastStep + period);
      }
      while (this.nextFreeStep <= aud) {
        this.lastStep = this.nextFreeStep;
        this.nextFreeStep += period;
        this.stepListeners.forEach((fn) => fn());
      }
    }
    this.lastAud = aud;

    // position (throttled emit ~10 Hz)
    if (this.currentInst) {
      const pos = Math.max(0, aud - this.currentInst.t0);
      const w = wall();
      if (w - this.lastEmit > 0.1) {
        this.state = { ...this.state, positionSec: pos };
        this.emit();
      }
    }
  }

  // ------------------------------------------------------------ assets refresh
  private needsRefresh() {
    return this.needsCatalogRefresh() || this.voiceSource !== 'voice';
  }

  private needsCatalogRefresh() {
    if (this.catalogListed < 0) return false; // ?dev forced
    return this.catalogSource === 'dev' || this.catalog.length < this.catalogListed;
  }

  /** While on fallbacks, poll for catalog.json / voice.json and hot-swap when they appear. */
  private async refreshAssets() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      if (this.needsCatalogRefresh()) {
        const have = this.catalogSource === 'catalog' ? new Set(this.catalog.map((l) => l.track.id)) : new Set<number>();
        const real = await loadRealCatalog(have, this.trackIds);
        if (real && real.tracks.length) {
          const added = real.tracks.map(prepTrack);
          if (this.catalogSource === 'dev') this.catalog = added;
          else this.catalog = [...this.catalog, ...added];
          this.catalogSource = 'catalog';
          this.catalogListed = real.listed;
          this.pushEvent('start', `Catalog loaded: ${this.catalog.length} tracks`);
          console.info(`[foulee] catalog.json loaded: ${this.catalog.length}/${real.listed} tracks`);
          if (!this.state.playing) this.state = { ...this.state, next: this.predictNext()?.track ?? null };
          this.emit();
        }
      }
      if (this.voiceSource !== 'voice') {
        const v = await loadVoice(this.voiceUrl);
        if (v.source !== 'fallback') {
          this.voices = v.lines;
          this.voiceLang = this.voiceLang ?? v.lang;
          this.voiceSource = v.source;
          console.info(`[foulee] voice.json loaded (${v.source})`);
        }
      }
    } finally {
      this.refreshing = false;
      if (!this.needsRefresh() && this.refreshTimer) {
        clearInterval(this.refreshTimer);
        this.refreshTimer = null;
      }
    }
  }

  // ------------------------------------------------------------ state plumbing
  private pushEvent(type: EngineEvent['type'], label: string) {
    const t = this.ctx && this.state.playing ? Math.max(0, this.ctx.currentTime - this.startedAt) : 0;
    const events = [...this.state.events, { t: +t.toFixed(2), type, label }];
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
    this.state = { ...this.state, events };
  }

  private emit() {
    this.lastEmit = wall();
    const s = this.state;
    this.listeners.forEach((fn) => fn(s));
  }
}

export interface LoadEngineOptions {
  /** Only these catalog ids (session playlist). Missing/empty = whole catalog. */
  trackIds?: number[];
  /** Coach voice.json, e.g. '/audio/coaches/hype-us/voice.json'. Default 'voice.json'. */
  voiceUrl?: string;
  /** Run goal cadence (spm) or null for a free run. */
  targetCadence?: number | null;
  /** Speech fallback language ('en' | 'fr'); default: voice.json `lang`, else English. */
  voiceLang?: string;
}

let enginePromise: Promise<Engine> | null = null;
let current: FouleeEngine | null = null;
let seq = 0;

async function createEngine(opts: LoadEngineOptions): Promise<FouleeEngine> {
  const [cat, voice] = await Promise.all([loadCatalog(opts.trackIds), loadVoice(opts.voiceUrl)]);
  const engine = new FouleeEngine(cat.tracks, cat.source, cat.listed, voice.lines, voice.source, {
    ...opts,
    voiceLang: opts.voiceLang ?? voice.lang,
  });
  (globalThis as unknown as { __foulee?: FouleeEngine }).__foulee = engine; // debug handle
  return engine;
}

/**
 * Fetches catalog.json + voice.json and decodes audio (falls back to dev loops / speech).
 * - `loadEngine()` (no args): shared singleton (StrictMode-safe), as before.
 * - `loadEngine(opts)`: a fresh engine for this session; the previous opts-engine is stopped and disposed.
 */
export function loadEngine(opts?: LoadEngineOptions): Promise<Engine> {
  if (opts) {
    const my = ++seq;
    return createEngine(opts).then((e) => {
      if (my !== seq) {
        e.dispose(); // superseded by a newer loadEngine(opts) call (e.g. StrictMode double effect)
        return e;
      }
      if (current && current !== e) current.dispose();
      current = e;
      return e;
    });
  }
  if (!enginePromise) {
    enginePromise = createEngine({});
    enginePromise.catch(() => {
      enginePromise = null;
    });
  }
  return enginePromise;
}
