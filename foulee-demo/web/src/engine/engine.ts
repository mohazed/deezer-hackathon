// Foulée Web Audio engine: beat-aligned transitions, sprint countdown, récup,
// rhythm-loss warning + walkman transitions, voice ducking.
import { previousAction, rewindHistory } from './previous';
import {
  COUNTDOWN_IDS,
  decodeTracks,
  fallbackVoice,
  loadCatalog,
  loadSharedCountdown,
  loadRealCatalog,
  loadVoice,
  VOICE_ALIASES,
  type DecodedTrack,
  type DecodedVoice,
} from './assets';
import { resetRhythm, stepRhythm, type RhythmPhase } from './rhythm';
import { normalizeTarget, targetLineId } from './target';
import { RunVoicePolicy } from '../coach/policy';
import { LinePicker } from '../script/variety';
import { matchRatio, pickOpener, pickTrack, playedTester, stepsOf, tempoError, trackCadence, trackKey, trackMatches } from './selection';
import {
  barDuration,
  beatPeriod,
  chooseCountdown,
  equalPowerCurve,
  extendGrid,
  halfBeatTimes,
  incomingOffset,
  markDownbeats,
  smoothstep,
  speechBounds,
  type GridBeat,
} from './timing';
import type { Engine, EngineEvent, EngineState, Mode, Track, TransitionKind, VoiceLine } from './types';
import { planCrossfade, planEndCrossfade, samePace, type MixConfig } from './mix';
import { extendTrack, fullTrackLength, targetLength, toBufferTime, type LengthContext, type TrackLoop } from './extend';
import { planWalkman, scheduleWalkman, type WalkmanConfig, type WalkmanDir } from './walkman';

// ---------------------------------------------------------------- constants to tune
export const TUNING = {
  /** scheduler timer period (ms) */
  TICK_MS: 25,
  /** audio actions are committed this far ahead (s) */
  LOOKAHEAD: 0.15,
  /** a transition downbeat must be at least this far ahead (s) */
  MIN_LEAD: 0.3,
  /**
   * Same pace (cadences within 4 %): DJ blend length (s). Equal-power; at the end of a track it starts on the
   * beat closest to end − 5 s and ENDS when the outgoing track ends. The outgoing track is rate-matched so
   * both beat grids stay locked (see mix.ts).
   */
  XFADE_SEC: 5,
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
  /** récup (and right after it): wait for the pace to settle before re-picking (s) */
  PACE_DEBOUNCE: 1.5,
  /** pace-follow: a move smaller than this (spm) does not restart the debounce (sensor jitter) */
  PACE_FOLLOW_SPM: 3,
  /** after a récup ends, the music follows the pace back up (debounced, no warning) for this long (s) */
  PACE_FOLLOW_AFTER_RECUP: 18,
  /** rhythm drift: a > 4 % drift must last this long before the coach reacts (s) */
  RHYTHM_SUSTAIN: 5,
  /** a track change also waits until the pace moved less than SETTLE_SPM over the last SETTLE_SEC */
  RHYTHM_SETTLE_SEC: 3,
  RHYTHM_SETTLE_SPM: 3,
  /** after any track lands, no tempo change for this long (s): each song gets to play */
  TRACK_MIN_HOLD: 10,
  /** rhythm loss: grace period after the warning line ends, in bars */
  RHYTHM_GRACE_BARS: 2,
  /** after a failed walkman (no better track), wait before trying again (s) */
  RHYTHM_RETRY: 8,
  /** silence kept between the end of one count and the next (s) */
  COUNTDOWN_GAP: 0.04,
  /** music level under "3, 2, 1" and under "GO" (the hook must hit) */
  COUNTDOWN_DUCK: 0.3,
  GO_DUCK: 0.6,
  /** the GO overlay stays at least this long (s) */
  GO_HOLD: 0.7,
  /** sprint: the music's cadence goes up by at least this factor / this many spm (whichever is more) */
  SPRINT_BOOST: 1.1,
  SPRINT_MIN_RISE: 15,
  /** sprint: never ask for more than this cadence */
  SPRINT_MAX_PACE: 200,
  /** demo runner (slider source): the pace eases down to this in a récup */
  RECUP_PACE: 140,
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
  /** the track in "virtual" time (extended mix: beats/downbeats/duration include the loop repeats) */
  track: Track;
  /** the track as analysed (30 s preview), before the extended mix */
  base: Track;
  buffer: AudioBuffer;
  /** phrase repeated to make the track longer than its 30 s preview (null = played as is) */
  loop: TrackLoop | null;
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
  /** crossfade between two tracks at the same pace (long beat-matched blend, no coach line) */
  samePace: boolean;
  /** outgoing playbackRate from D on (beat-matching), 1 = untouched */
  outRate: number;
  prevTo: number;
  /** when audio must be committed (D, or the walkman FX start) */
  commitAt: number;
  walkman?: { dir: WalkmanDir; start: number };
  token: number;
}

const wall = () => performance.now() / 1000;

function prepTrack(d: DecodedTrack, target?: number, maxRepeats?: number): LoadedTrack {
  const { track, loop } = extendTrack(d.track, d.buffer.duration, target ?? targetLength(d.track), maxRepeats);
  const realEnd = Math.min(d.track.duration || d.buffer.duration, d.buffer.duration);
  return {
    track,
    base: d.track,
    buffer: d.buffer,
    loop,
    isDown: markDownbeats(track),
    playEnd: realEnd + (loop ? loop.repeats * (loop.end - loop.start) : 0) - 0.02,
  };
}

const fmtBpm = (b: number) => Math.round(b);
/** decoded tracks kept in memory: the current one (n) plus n-1 and n-2 for "previous" */
const KEEP_DECODED = 3;

function mixConfig(): MixConfig {
  return { SAME_PACE_SEC: TUNING.XFADE_SEC, TEMPO_CHANGE_BARS: TUNING.XFADE_BARS_TEMPO_CHANGE };
}

export class FouleeEngine implements Engine {
  private catalog: LoadedTrack[];
  private voices: Map<string, DecodedVoice>;
  private catalogSource: 'catalog' | 'dev';
  private voiceSource: 'voice' | 'fallback' | 'partial';
  private catalogListed: number;

  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  /** After the ducked bus: 0 when the music plays elsewhere (full tracks through the Deezer SDK). */
  private musicOut!: GainNode;
  private musicMuted = false;
  private fxBus!: GainNode;
  private voiceBus!: GainNode;

  private timeline: Segment[] = [];
  private actions: Action[] = [];
  private pending: PlannedTx | null = null;
  private currentInst: Inst | null = null;
  private recent: number[] = [];
  /** every track that landed this session, oldest first: pick() never repeats one while an unplayed one exists */
  private played: number[] = [];
  /** trackKey() of every played track (same song under another Deezer id counts as played) */
  private playedKeys: string[] = [];
  /** played tracks whose decoded audio was dropped from the pool (only the last KEEP_DECODED stay in memory) */
  private evicted = new Set<number>();
  /** random source for the shuffle, the opener and the track lengths (LoadEngineOptions.rng for tests) */
  private rng: () => number;
  private txToken = 0;

  private state: EngineState;
  private listeners = new Set<(s: EngineState) => void>();
  private beatListeners = new Set<(b: { index: number; isDownbeat: boolean }) => void>();
  private stepListeners = new Set<() => void>();

  private rhythm: RhythmPhase = resetRhythm();
  private rhythmHoldUntil = 0;
  /** recent paces (ctx time) for the settle check */
  private paceLog: { t: number; pace: number }[] = [];
  private paceDirty = false;
  private lastPaceChangeAt = 0;
  /** pace at the last debounce restart (moves under PACE_FOLLOW_SPM are jitter) */
  private paceFollowRef = TUNING.DEFAULT_PACE;
  /** wall time until which run mode follows the pace with a debounced crossfade (after a récup) */
  private followPaceUntil = 0;
  private ease: { from: number; to: number; start: number; dur: number } | null = null;
  private savedPace: number | null = null;
  /** sprint (toggle): minimum cadence of the music until the runner stops the sprint (null = no sprint) */
  private sprintPace: number | null = null;
  /** pace before the sprint, restored when it stops (demo runner) */
  private preSprintPace: number | null = null;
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
  private voiceUrl: string | null;
  private voiceLang: string | undefined;
  private voiceBusyUntil = 0;
  /** short shared English countdown (public/voice.json), fallback when the coach's clips don't fit the beat */
  sharedCountdown = new Map<string, DecodedVoice>();
  private bounds = new WeakMap<AudioBuffer, { start: number; end: number }>();
  /** Session-script lines (coach + DJ, see src/script): `dj@<id>`, `<line>@<id>`, `<line>~<n>`, `km_<n>`… */
  private extra = new Map<string, DecodedVoice>();
  /** random variant choice per line id, never one of the last few (src/script/variety.ts) */
  private picker: LinePicker;
  private djDone = new Set<number>();
  /** run talk policy: pace changes, km and start only (src/coach/policy.ts) */
  private talk = new RunVoicePolicy();

  constructor(
    tracks: DecodedTrack[],
    catalogSource: 'catalog' | 'dev',
    catalogListed: number,
    voices: Map<string, DecodedVoice>,
    voiceSource: 'voice' | 'fallback' | 'partial',
    opts: LoadEngineOptions = {},
  ) {
    this.catalog = tracks.map((d) => prepTrack(d));
    this.trackIds = opts.trackIds?.length ? [...opts.trackIds] : null;
    this.voiceUrl = opts.voiceUrl === null ? null : (opts.voiceUrl || 'voice.json');
    this.voiceLang = opts.voiceLang;
    this.rng = opts.rng ?? Math.random;
    this.picker = new LinePicker(this.rng);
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
    if (this.state.paused && this.ctx) {
      // resume exactly where we paused: same track, same position, every scheduled action intact
      await this.ctx.resume();
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.resume();
      this.lastAud = null;
      this.state = { ...this.state, playing: true, paused: false };
      this.pushEvent('start', 'Resume');
      this.emit();
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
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
    this.played = [];
    this.playedKeys = [];
    this.followPaceUntil = 0;
    this.duckEnd = 0;
    this.voiceBusyUntil = 0;
    this.talk.reset();
    this.rhythm = resetRhythm();
    this.musicBus.gain.cancelScheduledValues(0);
    this.musicBus.gain.setValueAtTime(1, ctx.currentTime);

    const lt = this.pickFirst(this.state.pace, this.state.mode === 'recup' ? 'recup' : 'run');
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

    this.state = { ...this.state, playing: true, paused: false, countdown: null, positionSec: offset, rhythmWarning: false, transition: 'none' };
    if (this.state.mode === 'sprint') this.state.mode = 'run';
    this.sprintPace = null;
    this.preSprintPace = null;
    this.pushEvent('start', `Start — ${this.state.pace} spm`);
    this.landTrack(inst);
    this.paceDirty = false;

    // welcome on the second downbeat
    const downs = this.gridBeats(when + 1, when + 12).filter((b) => b.isDownbeat);
    if (downs[0]) this.playVoice('welcome', downs[0].time);
    const tc = this.state.targetCadence;
    const tLine = tc != null ? this.targetLine(tc) : null;
    if (tLine && downs[1]) this.playVoice(tLine, downs[1].time);
    // DJ names the opening track right after the welcome (queued behind it)
    const dj = this.extra.get(`dj@${lt.track.id}`);
    if (dj?.buffer && downs[1]) {
      this.djDone.add(lt.track.id);
      this.playVoice(`dj@${lt.track.id}`, downs[1].time, undefined, { voice: dj });
    }

    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Freeze everything (AudioContext suspended). start() resumes the same track at the same position. */
  pause(): void {
    if (!this.state.playing || !this.ctx) return;
    void this.ctx.suspend();
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.pause();
    cancelAnimationFrame(this.raf);
    this.ease = null;
    this.pushEvent('stop', 'Pause');
    this.state = { ...this.state, playing: false, paused: true };
    this.emit();
  }

  stop(): void {
    if (!this.state.playing && !this.state.paused) return;
    const ctx = this.ctx!;
    if (this.state.paused) void ctx.resume(); // let the scheduled fade-outs run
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
    this.sprintPace = null;
    this.preSprintPace = null;
    this.state = {
      ...this.state,
      playing: false,
      paused: false,
      countdown: null,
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
   * Run goal for the COACH only (null = no goal): announces the nearest `run_target_cadence_<n>` line.
   * The music never moves because of the target: tracks follow the measured pace (setPace), so a target
   * change alone never starts a transition. The coach nudges the runner; once the runner's pace really
   * changes, the rhythm machine follows it.
   */
  setTargetCadence(spm: number | null): void {
    const t = normalizeTarget(spm);
    if (t === this.state.targetCadence) return;
    this.state = { ...this.state, targetCadence: t };
    this.pushEvent('pace_change', t != null ? `Target cadence ${t} spm` : 'Target cadence off', { paceChanged: false });
    if (this.state.playing && t != null && this.state.mode === 'run') {
      const D = this.nextDownbeatTime();
      const line = this.targetLine(t);
      if (line && D !== null) this.playVoice(line, D);
    }
    this.emit();
  }

  /** Script variants for this exact target if rendered, else the nearest run_target_cadence clip (no speech fallback). */
  private targetLine(spm: number): string | null {
    const exact = `run_target_cadence_${spm}`;
    if (this.scriptVariants(exact).length) return exact;
    return targetLineId(spm, (id) => this.variants(id).length > 0);
  }

  /**
   * Récup on/off. The programmed phase itself never forces a new tempo: the music changes only once the
   * runner's pace really moves (debounced pace-follow, see followPace). In récup the picks prefer calm
   * tracks (wider tolerance); after a récup the music follows the pace back up without a rhythm warning.
   */
  setRecup(on: boolean): void {
    if (on && this.state.mode !== 'recup') {
      const beforeSprint = this.preSprintPace;
      this.cancelSprint();
      this.clearRhythm();
      this.savedPace = beforeSprint ?? this.state.pace;
      this.state = { ...this.state, mode: 'recup' };
      this.easePace(TUNING.RECUP_PACE); // demo runner slows down (a real sensor overrides it)
      this.paceDirty = false;
      this.paceFollowRef = this.state.pace;
      this.pushEvent('recup_on', 'Recovery');
      if (this.state.playing) {
        const D = this.nextDownbeatTime();
        if (D !== null) this.playVoice('recup_start', D, undefined, { trackId: this.lastInst()?.lt.track.id });
      }
      this.emit();
    } else if (!on && this.state.mode === 'recup') {
      const back = this.savedPace ?? TUNING.DEFAULT_PACE;
      this.savedPace = null;
      this.state = { ...this.state, mode: 'run' };
      this.easePace(back); // demo runner speeds back up (a real sensor overrides it)
      this.paceDirty = false;
      this.paceFollowRef = this.state.pace;
      this.followPaceUntil = wall() + TUNING.PACE_EASE_SEC + TUNING.PACE_FOLLOW_AFTER_RECUP;
      this.clearRhythm();
      this.pushEvent('recup_off', `Resume — ${back} spm`);
      if (this.state.playing) {
        const D = this.nextDownbeatTime();
        if (D !== null) this.playVoice('recup_end', D);
      }
      this.emit();
    }
  }

  signalRunPhase(effort: boolean): void {
    if (!this.ctx || !this.state.playing) return;
    const id = effort ? 'countdown_go' : 'countdown_1';
    this.playVoice(id, this.ctx.currentTime + TUNING.MIN_LEAD, undefined, { voice: fallbackVoice(id) });
  }

  /** Context time the current track landed (for "previous": restart vs go back). */
  private landedAt = 0;

  /** Deezer "previous": restart the current track past 3 s, else go back to the one before. */
  previousTrack(): void {
    const { current, playing, countdown } = this.state;
    if (!playing || !current || countdown || this.pending) return;
    const cur = this.lastInst()?.lt;
    if (!cur || cur.track.id !== current.id) return;
    const elapsed = (this.ctx?.currentTime ?? 0) - this.landedAt;
    const action = previousAction(elapsed, this.recent, current.id);
    const back = action.kind === 'restart' ? null : this.catalog.find((x) => x.track.id === action.id);
    const lt = action.kind === 'restart' ? cur : back ? this.sized(back, this.state.mode) : null;
    if (!lt) return;
    if (action.kind === 'previous') this.recent = rewindHistory(this.recent, current.id, action.id);
    else this.recent.pop(); // landing pushes the same id again
    this.planTransition(lt, 'steady');
    this.pushEvent('track_change', action.kind === 'restart' ? 'Previous: restart the track' : 'Previous track');
    this.emit();
  }

  skipTrack(): void {
    const { current, playing, mode, countdown } = this.state;
    if (!playing || !current || countdown || this.catalog.length < 2) return;
    if (this.pending) return; // An automatic or requested transition is already queued.
    if (this.lastInst()?.lt.track.id !== current.id) return;
    this.planTransition(this.nextFor(this.state.pace, mode, current.id), 'steady');
  }

  sprint(): void {
    if (!this.state.playing || this.state.mode === 'sprint' || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.state.mode === 'recup') {
      // sprinting ends the recovery; keep the slider where it is
      this.ease = null;
      this.savedPace = null;
      this.pushEvent('recup_off', 'Recovery over');
    }
    this.cancelPending();
    this.clearRhythm();

    // A transition whose audio is already committed (walkman FX, crossfade) is still landing:
    // count on the new track only, never across two tempos.
    let landing = -Infinity;
    for (const seg of this.timeline) if (seg.from > now) landing = Math.max(landing, seg.from);
    const base = { minLead: TUNING.MIN_LEAD, gap: TUNING.COUNTDOWN_GAP, earliest: landing > now ? landing : undefined };
    const sets = this.countdownSets();

    let beats = this.gridBeats(now, now + 20);
    let pick = chooseCountdown(beats, now, sets, base);
    if (!pick) {
      const ref = this.lastInst()?.lt.track;
      const period = ref ? beatPeriod(ref) : 60 / (this.state.pace / 2);
      if (!beats.length) beats = [{ time: now + TUNING.MIN_LEAD, isDownbeat: true }];
      beats = extendGrid(beats, period, now + 20);
      pick = chooseCountdown(beats, now, sets, base);
    }
    if (!pick) return;
    const { plan } = pick;
    const clips = sets[Number(pick.key)].clips;

    // the music goes up straight away and stays up until stopSprint()
    const from = this.state.pace;
    this.preSprintPace = from;
    this.sprintPace = Math.min(TUNING.SPRINT_MAX_PACE, Math.round(Math.max(from * TUNING.SPRINT_BOOST, from + TUNING.SPRINT_MIN_RISE)));
    this.easePace(this.sprintPace); // demo runner speeds up (a real sensor overrides it)
    this.paceFollowRef = this.sprintPace;
    const lt = this.pick(this.sprintPace, 'sprint', this.lastInst()?.lt.track.id ?? null);
    this.planTransition(lt, 'sprint', plan.go);

    const times = [...plan.counts, plan.go];
    const glyphs = ['3', '2', '1', 'GO'] as const;
    const lat = this.outLat();
    let goDur = 0.4;
    times.forEach((t, i) => {
      const r = this.playVoice(COUNTDOWN_IDS[i], t, 'sprint', {
        voice: clips[i],
        duck: i === 3 ? TUNING.GO_DUCK : TUNING.COUNTDOWN_DUCK,
      });
      if (i === 3 && r) goDur = r.dur;
      // overlay: each glyph appears when it is heard and stays until the next one (no flicker)
      this.actions.push({ at: t + lat, audio: false, tag: 'sprint', fn: () => this.setCountdown(glyphs[i]) });
    });
    this.actions.push({
      at: plan.go + lat + Math.max(TUNING.GO_HOLD, goDur),
      audio: false,
      tag: 'sprint',
      fn: () => this.setCountdown(null),
    });

    this.state = { ...this.state, mode: 'sprint' };
    const how = sets[Number(pick.key)].label;
    this.pushEvent('sprint', `Sprint! countdown ${how}${plan.stride > 1 ? `, every ${plan.stride} beats` : ''}`);
    this.emit();

    this.state.next = this.predictNext()?.track ?? null;
  }

  /** Stop the sprint (toggle off): the music follows the runner's pace back down. */
  stopSprint(): void {
    if (this.state.mode !== 'sprint') return;
    const back = this.preSprintPace ?? TUNING.DEFAULT_PACE;
    this.cancelSprint();
    this.easePace(back); // demo runner slows back down (a real sensor overrides it)
    this.paceDirty = false;
    this.paceFollowRef = this.state.pace;
    this.followPaceUntil = wall() + TUNING.PACE_EASE_SEC + TUNING.PACE_FOLLOW_AFTER_RECUP;
    this.clearRhythm();
    this.pushEvent('sprint', `Sprint over — back to ${back} spm`);
    if (this.state.playing) {
      const D = this.nextDownbeatTime();
      if (D !== null) this.playVoice('sprint_end', D, undefined, { trackId: this.lastInst()?.lt.track.id });
    }
    this.state.next = this.predictNext()?.track ?? null;
    this.emit();
  }

  private setCountdown(c: EngineState['countdown']) {
    if (this.state.countdown === c) return;
    this.state = { ...this.state, countdown: c };
    this.emit();
  }

  /** Clip sets for the countdown, in preference order (see chooseCountdown). */
  private countdownSets(): { clips: DecodedVoice[]; durs: [number, number, number]; strides: number[]; label: string; key: string }[] {
    const mk = (clips: DecodedVoice[], strides: number[], label: string) => {
      const d = clips.map((c) => this.clipSpan(c).dur);
      return { clips, durs: [d[0], d[1], d[2]] as [number, number, number], strides, label, key: '' };
    };
    const coach = COUNTDOWN_IDS.map((id) => this.voices.get(id));
    const coachReal = coach.every((v) => !!v?.buffer && !!v.line.file);
    const shared = COUNTDOWN_IDS.map((id) => this.sharedCountdown.get(id));
    const sharedReal = shared.every((v) => !!v?.buffer);
    const beeps = COUNTDOWN_IDS.map((id) => fallbackVoice(id));
    const out: ReturnType<typeof mk>[] = [];
    if (coachReal) out.push(mk(coach as DecodedVoice[], [1, 2], 'coach'));
    if (sharedReal) out.push(mk(shared as DecodedVoice[], [1, 2], 'shared'));
    if (coachReal) out.push(mk(coach as DecodedVoice[], [4], 'coach'));
    if (sharedReal) out.push(mk(shared as DecodedVoice[], [4], 'shared'));
    out.push(mk(beeps, [1, 2], 'beeps'));
    return out.map((x, i) => ({ ...x, key: String(i) }));
  }

  /** Voiced part of a clip: countdown clips skip their leading/trailing silence. */
  private clipSpan(v: DecodedVoice): { start: number; dur: number } {
    const b = v.buffer;
    if (!b) return { start: 0, dur: v.line.duration };
    if (v.line.role !== 'countdown') return { start: 0, dur: b.duration };
    let span = this.bounds.get(b);
    if (!span) {
      const x = b.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
      span = speechBounds(x, b.sampleRate, Math.max(0.005, peak * 0.06));
      span.start = Math.min(span.start, 0.15);
      this.bounds.set(b, span);
    }
    return { start: span.start, dur: Math.max(0.05, span.end - span.start) };
  }

  /** Seconds between scheduling a sound at ctx time t and hearing it. */
  private outLat(): number {
    const ctx = this.ctx as (AudioContext & { outputLatency?: number }) | null;
    if (!ctx) return 0;
    const l = ctx.outputLatency || ctx.baseLatency || 0;
    return Math.min(0.5, Math.max(0, l));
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
    this.musicOut = ctx.createGain();
    this.musicOut.gain.value = this.musicMuted ? 0 : 1;
    this.musicBus.connect(this.musicOut);
    this.musicOut.connect(comp);
    // walkman FX → fxBus (not ducked) → musicOut (muted with the music)
    this.fxBus = ctx.createGain();
    this.fxBus.connect(this.musicOut);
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
    const lp = inst.lt.loop;
    if (lp) {
      // extended mix: loop the phrase until the final repeat has started, then let it run into the tail
      const L = lp.end - lp.start;
      const lastRepeat = lp.end + (lp.repeats - 1) * L; // virtual time the final repeat starts
      if (offset < lastRepeat) {
        src.loop = true;
        src.loopStart = lp.start;
        src.loopEnd = lp.end;
        this.actions.push({ at: inst.t0 + lastRepeat + L / 2, audio: false, fn: () => (src.loop = false) });
      }
    }
    src.start(when, Math.max(0, toBufferTime(offset, lp)));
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

  /**
   * Silence the preview audio (selection, beats, voices keep running): the full track plays through the
   * Deezer SDK instead, following `current`. Voices still duck (state.ducking) so the SDK can follow.
   */
  setMusicMuted(on: boolean): void {
    this.musicMuted = on;
    if (this.musicOut && this.ctx) this.musicOut.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  // ------------------------------------------------------------ selection
  /** The cadence the music must match: the runner's pace, never below the sprint floor during a sprint. */
  private musicPace(pace: number, mode: Mode): number {
    return mode === 'sprint' && this.sprintPace !== null ? Math.max(pace, this.sprintPace) : pace;
  }

  /**
   * `targetPace` is a cadence (steps/min): always the runner's measured pace, never the coach's target.
   * Shuffled among equally good matches; never a track already played this session while another fits.
   */
  private pick(targetPace: number, mode: Mode, excludeId: number | null): LoadedTrack {
    targetPace = this.musicPace(targetPace, mode);
    const t = pickTrack(
      this.catalog.map((l) => l.track),
      { targetPace, mode, recent: this.recent, excludeId, rand: this.rng, played: this.played, playedKeys: this.playedKeys },
    );
    const lt = this.catalog.find((l) => l.track === t) ?? this.catalog[0];
    return this.sized(lt, mode);
  }

  /** Opening track: random among those that fit, never the last few openers (remembered across sessions). */
  private pickFirst(targetPace: number, mode: Mode): LoadedTrack {
    const KEY = 'cadence.recentOpeners';
    let avoid: number[] = [];
    try {
      avoid = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]');
    } catch {
      avoid = [];
    }
    const t = pickOpener(this.catalog.map((l) => l.track), { targetPace, mode }, avoid, this.rng);
    const lt = this.catalog.find((l) => l.track === t) ?? this.catalog[0];
    try {
      globalThis.localStorage?.setItem(KEY, JSON.stringify([...avoid.filter((id) => id !== lt.track.id), lt.track.id].slice(-8)));
    } catch {
      /* private mode */
    }
    return this.sized(lt, mode);
  }

  /** Session context for track lengths (Revision 4): set by the run screen from the programme. */
  private session: { progress: number | null; effort: boolean | null } = { progress: null, effort: null };

  setSessionContext(c: { progress?: number | null; effort?: boolean | null }): void {
    this.session = { ...this.session, ...c };
  }

  /**
   * The track sized for this moment of the session. Audible previews play ONCE, as they are (≈ 30 s, never
   * looped: MAX_REPEATS = 0), then the next distinct track comes. With full songs (Deezer SDK) the muted
   * preview only keeps time for fullTrackLength (30 s – 1:30 of the song from its hook), so it may loop
   * silently.
   */
  private sized(lt: LoadedTrack, mode: Mode): LoadedTrack {
    const effort = mode === 'sprint' || this.session.effort === true;
    const recup = mode === 'recup' || this.session.effort === false;
    const ctx: LengthContext = {
      phase: effort ? 'effort' : recup ? 'recup' : 'steady',
      progress: this.session.progress,
      rand: this.rng,
    };
    // full songs through the Deezer SDK: the muted preview just keeps time, so loop it as long as needed
    if (this.musicMuted) return prepTrack({ track: lt.base, buffer: lt.buffer }, fullTrackLength(lt.base, ctx), 20);
    return prepTrack({ track: lt.base, buffer: lt.buffer }, targetLength(lt.base, ctx));
  }

  private predictNext(): LoadedTrack | null {
    if (!this.catalog.length) return null;
    const mode = this.state.mode;
    const exclude = this.lastInst()?.lt.track.id ?? null;
    this.queued = this.pick(this.state.pace, mode, exclude);
    return this.queued;
  }

  /** The track shown as "next" (predictNext), as long as it still fits; otherwise a fresh pick. */
  private queued: LoadedTrack | null = null;
  private nextFor(pace: number, mode: Mode, excludeId: number | null): LoadedTrack {
    const q = this.queued;
    this.queued = null;
    if (
      q &&
      q.track.id !== excludeId &&
      !playedTester(this.catalog.map((l) => l.track), this.played, this.playedKeys)(q.track) &&
      this.catalog.some((l) => l.track.id === q.track.id) &&
      trackMatches(this.musicPace(pace, mode), q.track, mode === 'recup' ? 0.06 : 0.04)
    ) {
      return q;
    }
    return this.pick(pace, mode, excludeId);
  }

  // ------------------------------------------------------------ transitions
  /**
   * Plan a transition to `lt` on the next downbeat of whatever is playing at
   * that time (or exactly at `atTime`, which must be a downbeat). Audio is
   * committed LOOKAHEAD seconds before; until then the plan can be replaced.
   * A walkman transition reserves WALKMAN_DURATION before the downbeat for the FX.
   */
  private planTransition(lt: LoadedTrack, reason: TxReason, atTime?: number, dir?: WalkmanDir, endAligned = false): PlannedTx | null {
    const ctx = this.ctx;
    if (!ctx || !this.timeline.length) return null;
    this.cancelPending();
    const now = ctx.currentTime;
    const last = this.timeline[this.timeline.length - 1];
    const outgoing = last.inst;
    const isWalkman = reason === 'walkman';
    const fxLen = isWalkman ? TUNING.WALKMAN_DURATION : 0;
    const minT = Math.max(now + TUNING.MIN_LEAD + fxLen, last.from + 0.05 + fxLen);

    const useHook = reason === 'sprint';
    const outEnd = outgoing.t0 + outgoing.lt.playEnd;
    const bar = barDuration(outgoing.lt.track);
    // end of track: the blend ENDS when the outgoing track ends (starts on the beat closest to end − fade)
    const endPlan =
      endAligned && !useHook && !isWalkman && atTime === undefined
        ? planEndCrossfade(
            {
              outCadence: trackCadence(outgoing.lt.track),
              inCadence: trackCadence(lt.track),
              bar,
              end: outEnd,
              beats: this.gridBeats(minT, outEnd).map((b) => b.time),
              earliest: minT,
            },
            mixConfig(),
          )
        : null;
    let D = endPlan ? endPlan.start : atTime;
    if (D === undefined) {
      const b = this.gridBeats(minT, minT + 20).find((x) => x.isDownbeat);
      D = b ? b.time : minT;
    }
    if (D < now + 0.02) D = now + 0.02;

    const offset = incomingOffset(lt.track, useHook);
    const same = samePace(trackCadence(lt.track), trackCadence(outgoing.lt.track));
    let fadeIn: number;
    let fadeOut: number;
    let outRate = 1;
    if (useHook) {
      fadeIn = TUNING.SPRINT_FADE_IN;
      fadeOut = Math.max(0.02, Math.min(TUNING.SPRINT_FADE_OUT_BARS * bar, outEnd - D));
    } else if (isWalkman) {
      fadeIn = TUNING.WALKMAN_LAND_FADE;
      fadeOut = 0.012;
    } else {
      // DJ blend: 5 s and beat-matched at the same pace, short across a tempo change
      const x =
        endPlan ??
        planCrossfade(
          { outCadence: trackCadence(outgoing.lt.track), inCadence: trackCadence(lt.track), bar, outLeft: outEnd - D },
          mixConfig(),
        );
      fadeIn = fadeOut = x.fade;
      outRate = x.outRate;
    }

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
      samePace: kind === 'crossfade' && same,
      outRate,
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
      const plan = planWalkman(s, tx.D, toBufferTime(s - out.t0, out.lt.loop), tx.walkman.dir, cfg, out.lt.buffer.duration);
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
      if (tx.outRate !== 1) {
        // beat-match: from the shared downbeat on, the outgoing beats land on the incoming ones
        const r = out.source.playbackRate;
        r.cancelScheduledValues(when);
        r.setValueAtTime(1, when);
        r.linearRampToValueAtTime(tx.outRate, when + Math.min(0.5, tx.fadeOut / 4));
      }
      this.fade(out.gain.gain, 0, 1, when, tx.fadeOut, 'out');
      try {
        out.source.stop(when + tx.fadeOut + 0.05);
      } catch {
        /* noop */
      }
    }
    this.pending = null;
    const lat = this.outLat();
    this.actions.push({ at: tx.D + lat, audio: false, fn: () => this.landTrack(tx.incoming, tx) });
    this.actions.push({
      at: tx.D + lat + Math.max(tx.fadeIn, tx.walkman ? 0 : tx.fadeOut),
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
    this.landedAt = this.ctx?.currentTime ?? 0;
    const t = inst.lt.track;
    const prev = this.state.current;
    // did the music's tempo change? (false on the opener and on same-pace DJ blends)
    const paceChanged = !!prev && !samePace(trackCadence(t), trackCadence(prev));
    this.recent.push(t.id);
    if (this.recent.length > 16) this.recent.shift();
    this.played.push(t.id);
    this.playedKeys.push(trackKey(t));
    this.evictOld();
    const now = this.ctx?.currentTime ?? 0;
    this.timeline = this.timeline.filter((s) => s.to > now - 1);
    if (this.rhythm.kind === 'transition' || tx?.kind === 'walkman') this.rhythm = resetRhythm();
    this.rhythmHoldUntil = Math.max(this.rhythmHoldUntil, now + TUNING.TRACK_MIN_HOLD);
    const spb = stepsOf(t);
    this.state = {
      ...this.state,
      current: t,
      trackBpm: t.bpm,
      stepsPerBeat: spb,
      matchRatio: matchRatio(this.state.pace, t.bpm, spb),
    };
    this.state.next = this.pending?.incoming.lt.track ?? this.predictNext()?.track ?? null;
    this.pushEvent('track_change', `Track: ${t.title} — ${fmtBpm(t.bpm)} BPM${spb === 1 ? ' (full-time)' : ''}${paceChanged ? '' : tx ? ' (mix)' : ''}`, {
      paceChanged,
      reason: tx?.reason ?? 'start',
    });
    this.djIntro(t, tx, paceChanged);
    this.emit();
  }

  /**
   * Track landed in run mode: the DJ names it (first time). A same-pace change is a DJ blend: the coach
   * says nothing (no `steady` cue) and the DJ, if any, waits until the blend is over so the mix stays clean.
   * A tempo change without its own line gets the coach's `steady` cue. Never over a sprint or a récup.
   */
  private djIntro(t: Track, tx: PlannedTx | undefined, paceChanged: boolean) {
    if (!tx || !this.ctx || this.state.mode !== 'run' || tx.reason === 'sprint' || tx.reason === 'recup') return;
    const now = this.ctx.currentTime;
    if (this.voiceBusyUntil > now + 4) return; // already a lot to say
    const from = paceChanged ? now + 0.3 : Math.max(now + 0.3, tx.D + tx.fadeIn);
    const downs = this.gridBeats(from, from + 12).filter((b) => b.isDownbeat);
    const at = paceChanged ? (downs[1] ?? downs[0]) : downs[0];
    if (!at) return;
    const v = this.extra.get(`dj@${t.id}`);
    if (v?.buffer && !this.djDone.has(t.id)) {
      this.djDone.add(t.id);
      this.playVoice(`dj@${t.id}`, at.time, undefined, { voice: v });
    } else if (paceChanged && tx.reason === 'steady' && this.variants('steady').length) {
      this.playVoice('steady', at.time);
    }
  }

  // ------------------------------------------------------------ voice
  /** Add session-script lines (decoded). Later lines with the same key replace earlier ones. */
  addLines(lines: { key: string; text: string; role: 'coach' | 'artist'; buffer: AudioBuffer }[]): void {
    for (const l of lines) {
      this.extra.set(l.key, { line: { id: l.key, role: l.role, text: l.text, file: 'script', duration: l.buffer.duration }, buffer: l.buffer });
    }
  }

  /** Play a script line (e.g. `km_3`) on the next downbeat. False when it is not rendered. */
  cue(key: string): boolean {
    const v = this.extra.get(key);
    if (!v?.buffer || !this.state.playing) return false;
    const D = this.nextDownbeatTime() ?? (this.ctx?.currentTime ?? 0) + TUNING.MIN_LEAD;
    this.playVoice(key, D, undefined, { voice: v });
    this.emit();
    return true;
  }

  /**
   * Variants of a line id: the session script's `<id>~<n>` (rendered ones, gaps allowed), else the coach's
   * voice.json `<id>` plus its `<id>~<n>` clips. One is picked at random on every play, never one of the
   * last few (see lineFor).
   */
  private variants(id: string): DecodedVoice[] {
    const out = this.scriptVariants(id);
    if (out.length) return out;
    const base = this.voices.get(id);
    if (base?.buffer) out.push(base);
    for (let i = 0; i < 32; i++) {
      const v = this.voices.get(`${id}~${i}`);
      if (v?.buffer) out.push(v);
    }
    return out;
  }

  /**
   * Line for an id: the session script first (track-specific `<id>@<trackId>`, then a random variant,
   * then a replacement under the same id), then the coach's voice.json (random among `<id>`, `<id>~<n>`),
   * its alias, speech/beep fallback. `advance` consumes the pick; without it, the same upcoming pick is
   * returned (durations are measured before a line plays).
   */
  private lineFor(id: string, trackId?: number, advance = false): DecodedVoice {
    if (trackId != null) {
      const t = this.extra.get(`${id}@${trackId}`);
      if (t?.buffer) return t;
    }
    const x = this.extra.get(id);
    if (x?.buffer && !this.scriptVariants(id).length) return x;
    const vs = this.variants(id);
    if (vs.length) return vs[advance ? this.picker.take(id, vs.length) : this.picker.peek(id, vs.length)];
    const v = this.voices.get(id);
    const alias = VOICE_ALIASES[id] ? this.voices.get(VOICE_ALIASES[id]) : undefined;
    if (alias?.buffer) return alias;
    return v ?? fallbackVoice(id);
  }

  /** Rendered session-script variants `<id>~<n>` (gaps allowed: renders arrive out of order). */
  private scriptVariants(id: string): DecodedVoice[] {
    const out: DecodedVoice[] = [];
    for (let i = 0; i < 32; i++) {
      const v = this.extra.get(`${id}~${i}`);
      if (v?.buffer) out.push(v);
    }
    return out;
  }

  private voiceDuration(id: string): number {
    const v = this.lineFor(id);
    return v.buffer ? v.buffer.duration : v.line.duration;
  }

  /**
   * Schedule a line at `at` (pushed later if another line is still talking). Returns the actual start.
   * Countdown clips start at their first voiced sample, so the word lands on the beat.
   * State (voice / ducking) flips when the line is HEARD (`at` + output latency), so captions match the audio.
   */
  private playVoice(
    id: string,
    at: number,
    tag?: string,
    opts: { voice?: DecodedVoice; duck?: number; trackId?: number } = {},
  ): { line: VoiceLine; at: number; dur: number } | null {
    if (!this.ctx || (this.voiceUrl === null && !id.startsWith('countdown_'))) return null;
    const v = opts.voice ?? this.lineFor(id, opts.trackId, true);
    const line = v.line;
    const span = this.clipSpan(v);
    const dur = span.dur;
    const duckLevel = opts.duck ?? TUNING.DUCK_LEVEL;
    // don't talk over another line: push non-countdown lines to the next beat after it
    if (line.role !== 'countdown' && at < this.voiceBusyUntil) {
      const b = this.gridBeats(this.voiceBusyUntil + 0.1, this.voiceBusyUntil + 10)[0];
      at = b ? b.time : this.voiceBusyUntil + 0.1;
    }
    if (!this.talk.allow(id, line.role, at)) return null; // run talk policy (src/coach/policy.ts)
    this.voiceBusyUntil = Math.max(this.voiceBusyUntil, at + dur);
    const lat = this.outLat();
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
          const late = when - at;
          if (late >= dur) return;
          src.start(when, span.start + late, dur - late + 0.03);
          this.voiceSources.add(src);
          src.onended = () => {
            this.voiceSources.delete(src);
            src.disconnect();
          };
          this.duck(when, when + dur - late, duckLevel);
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
          this.duck(now, now + dur, duckLevel);
        },
      });
    }
    this.actions.push({
      at: at + lat,
      audio: false,
      tag,
      fn: () => {
        this.state = { ...this.state, voice: line, ducking: true };
        const who = line.id.startsWith('dj') ? 'DJ' : line.role === 'artist' ? 'Artist' : line.role === 'friend' ? 'Friend' : 'Coach';
        if (line.role !== 'countdown') this.pushEvent('voice', `${who}: “${line.text}”`);
        this.emit();
      },
    });
    this.actions.push({
      at: at + dur + lat,
      audio: false,
      tag,
      fn: () => {
        const now = this.ctx?.currentTime ?? 0;
        const stillDucked = now < this.duckEnd + lat - 0.02;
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
  private duck(start: number, end: number, DUCK_LEVEL = TUNING.DUCK_LEVEL) {
    const ctx = this.ctx!;
    const g = this.musicBus.gain;
    const now = ctx.currentTime;
    const { DUCK_ATTACK, DUCK_RELEASE } = TUNING;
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
    this.state = { ...this.state, mode: 'run', countdown: null };
    this.sprintPace = null;
    this.preSprintPace = null;
  }

  // ------------------------------------------------------------ pace & rhythm
  private applyPace(pace: number, fromUser: boolean) {
    if (pace === this.state.pace && !fromUser) return;
    const cur = this.currentInst?.lt.track;
    this.state = { ...this.state, pace, matchRatio: cur ? matchRatio(pace, cur.bpm, stepsOf(cur)) : null };
    // pace-follow debounce (récup, and run mode right after a récup); the rhythm machine handles run mode
    if (Math.abs(pace - this.paceFollowRef) >= TUNING.PACE_FOLLOW_SPM) {
      this.paceFollowRef = pace;
      this.paceDirty = true;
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

  /**
   * Pace-follow (récup, and run mode for a while after a récup): the runner's pace settled somewhere the
   * playing track no longer matches → crossfade to a better track. Only the measured pace drives this.
   */
  private followPace() {
    this.paceDirty = false;
    const mode = this.state.mode;
    const pace = this.musicPace(this.state.pace, mode);
    const ref = this.lastInst();
    if (!ref || !this.state.playing || this.pending) return;
    if (trackMatches(pace, ref.lt.track, mode === 'recup' ? 0.06 : 0.04)) return;
    const lt = this.pick(pace, mode, ref.lt.track.id);
    if (tempoError(trackCadence(lt.track), pace) >= tempoError(trackCadence(ref.lt.track), pace) - 1e-9) return;
    this.clearRhythm();
    this.pushEvent('pace_change', `Pace ${pace} spm → ${fmtBpm(lt.track.bpm)} BPM`, { paceChanged: true });
    this.planTransition(lt, 'pace');
    this.emit();
  }

  /** Run mode: warning / back on beat / walkman transitions. */
  private stepRhythmMachine(now: number) {
    this.paceLog.push({ t: now, pace: this.state.pace });
    while (this.paceLog.length && this.paceLog[0].t < now - TUNING.RHYTHM_SETTLE_SEC) this.paceLog.shift();
    let lo = Infinity;
    let hi = -Infinity;
    for (const x of this.paceLog) {
      lo = Math.min(lo, x.pace);
      hi = Math.max(hi, x.pace);
    }
    const settled = hi - lo <= TUNING.RHYTHM_SETTLE_SPM;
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
      { now, pace: this.state.pace, cadence: trackCadence(track), graceSec, settled },
      { tolerance: 0.04, sustain: TUNING.RHYTHM_SUSTAIN },
    );
    this.rhythm = r.phase;
    switch (r.action) {
      case 'warn': {
        // direction-specific script lines when rendered (runner ahead of / behind the beat)
        const dirId = this.state.pace > trackCadence(track) ? 'rhythm_warning_fast' : 'rhythm_warning_slow';
        const played = this.playVoice(this.variants(dirId).length ? dirId : 'rhythm_warning', this.nextBeatTime());
        if (played) this.rhythm = { kind: 'warning', until: played.at + played.dur + TUNING.RHYTHM_GRACE_BARS * bar };
        this.state = { ...this.state, rhythmWarning: true };
        this.pushEvent('pace_change', 'Losing rhythm — warning', { paceChanged: false });
        this.emit();
        break;
      }
      case 'back_on_beat':
        this.playVoice('back_on_beat', this.nextBeatTime());
        this.state = { ...this.state, rhythmWarning: false };
        this.pushEvent('pace_change', 'Back on the beat', { paceChanged: false });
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
          this.pushEvent('pace_change', dir === 'slow' ? 'No slower track available' : 'No faster track available', {
            paceChanged: false,
          });
        }
        this.emit();
        break;
      }
      default:
        break;
    }
  }

  /**
   * Walkman transition to a slower/faster track matching the runner's measured pace. The run-goal target
   * never steers the music (it is the coach's business), so the music always follows the runner.
   */
  private startWalkman(dir: WalkmanDir): boolean {
    const cur = this.currentInst?.lt.track;
    if (!cur) return false;
    const want = this.state.pace;
    const curCad = trackCadence(cur);
    const lt = this.pick(want, 'run', cur.id);
    const newCad = trackCadence(lt.track);
    const better = tempoError(newCad, want) < tempoError(curCad, want) - 1e-9;
    const d: WalkmanDir = dir;
    const rightWay = d === 'slow' ? newCad < curCad : newCad > curCad;
    if (!better || !rightWay) return false;
    const tx = this.planTransition(lt, 'walkman', undefined, d);
    if (!tx || !tx.walkman) return false;
    this.playVoice(d === 'slow' ? 'slowing_beat' : 'speeding_beat', tx.walkman.start);
    this.pushEvent('pace_change', `Walkman ${d === 'slow' ? '↓ slowing' : '↑ speeding'} to ${fmtBpm(lt.track.bpm)} BPM`, {
      paceChanged: true,
    });
    return true;
  }

  // ------------------------------------------------------------ adaptive pool (Deezer import / adaptive playlist)
  /**
   * Replace the pool pick() draws from. New files are decoded first; the playing
   * track and any planned transition keep going. Ignored if nothing decodes.
   */
  async setTracks(tracks: Track[]): Promise<void> {
    const have = new Map(this.catalog.map((l) => [l.track.id, l]));
    tracks = tracks.filter((t) => !this.evicted.has(t.id));
    const fresh = await decodeTracks(tracks, new Set(have.keys()));
    const byId = new Map(fresh.map((d) => [d.track.id, prepTrack(d)]));
    const next: LoadedTrack[] = [];
    for (const t of tracks) {
      const l = have.get(t.id) ?? byId.get(t.id);
      if (l) next.push(l);
    }
    if (!next.length) return;
    this.catalog = next;
    this.trackIds = next.map((l) => l.track.id);
    this.lockPool();
    this.pushEvent('start', `Playlist: ${next.length} tracks`);
    this.state = { ...this.state, next: this.pending?.incoming.lt.track ?? this.predictNext()?.track ?? null };
    this.emit();
  }

  /**
   * Memory on phones: once track n lands, drop the decoded audio of tracks n-3 and older (they never play
   * again this session). The current track and the two before it stay so "previous" still works.
   */
  private evictOld() {
    const keep = new Set(this.played.slice(-KEEP_DECODED));
    const live = this.lastInst()?.lt.track.id;
    if (live !== undefined) keep.add(live);
    const inc = this.pending?.incoming.lt.track.id;
    if (inc !== undefined) keep.add(inc);
    const drop = new Set(this.played.filter((id) => !keep.has(id) && !this.evicted.has(id)));
    if (!drop.size) return;
    const before = this.catalog.length;
    this.catalog = this.catalog.filter((l) => !drop.has(l.track.id));
    for (const id of drop) this.evicted.add(id);
    if (this.trackIds) this.trackIds = this.trackIds.filter((id) => !drop.has(id));
    if (before !== this.catalog.length) this.pushEvent('start', `Freed ${before - this.catalog.length} played track(s)`);
  }

  /** Add tracks to the pool (ids already loaded or freed after playing are skipped). */
  async addTracks(tracks: Track[]): Promise<void> {
    const fresh = await decodeTracks(tracks, new Set([...this.catalog.map((l) => l.track.id), ...this.evicted]));
    if (!fresh.length) return;
    this.catalog = [...this.catalog, ...fresh.map((d) => prepTrack(d))];
    if (this.trackIds) this.trackIds = this.catalog.map((l) => l.track.id);
    this.lockPool();
    this.pushEvent('start', `Playlist +${fresh.length} tracks (${this.catalog.length})`);
    if (!this.pending) this.state = { ...this.state, next: this.predictNext()?.track ?? null };
    this.emit();
  }

  /** After a manual pool change, stop the catalog.json poller from overwriting it. */
  private lockPool() {
    this.catalogSource = 'catalog';
    this.catalogListed = this.catalog.length;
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

    // pace-follow: récup, and run mode right after a récup (debounced, measured pace only)
    const following =
      this.state.mode === 'recup' || this.state.mode === 'sprint' || (this.state.mode === 'run' && wall() < this.followPaceUntil);
    if (this.paceDirty && following && !this.ease && wall() - this.lastPaceChangeAt >= TUNING.PACE_DEBOUNCE) {
      this.followPace();
    } else if (!following) {
      this.paceDirty = false;
    }

    // run: rhythm warning / walkman
    this.stepRhythmMachine(now);

    // steady: track running out → next track at the runner's pace; the 5 s blend ends with the track
    if (!this.pending && this.timeline.length) {
      const last = this.timeline[this.timeline.length - 1];
      const end = Math.min(last.to, last.inst.t0 + last.inst.lt.playEnd);
      const beat = barDuration(last.inst.lt.track) / 4;
      // plan a little before end − 5 s (×1.05: rate-matched outgoing), so the start beat is still ahead
      if (end - now < TUNING.XFADE_SEC * 1.05 + beat + TUNING.MIN_LEAD + TUNING.LOOKAHEAD) {
        const mode: Mode = this.state.mode;
        const lt = this.nextFor(this.state.pace, mode, last.inst.lt.track.id);
        this.planTransition(lt, 'steady', undefined, undefined, true);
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
    return this.needsCatalogRefresh() || (this.voiceUrl !== null && this.voiceSource !== 'voice');
  }

  private needsCatalogRefresh() {
    if (this.catalogListed < 0) return false; // ?dev forced
    return this.catalogSource === 'dev' || this.catalog.length + this.evicted.size < this.catalogListed;
  }

  /** While on fallbacks, poll for catalog.json / voice.json and hot-swap when they appear. */
  private async refreshAssets() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      if (this.needsCatalogRefresh()) {
        const have = this.catalogSource === 'catalog' ? new Set([...this.catalog.map((l) => l.track.id), ...this.evicted]) : new Set<number>();
        const real = await loadRealCatalog(have, this.trackIds);
        if (real && real.tracks.length) {
          const added = real.tracks.map((d) => prepTrack(d));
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
      if (this.voiceUrl !== null && this.voiceSource !== 'voice') {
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
  private pushEvent(type: EngineEvent['type'], label: string, extra: Pick<EngineEvent, 'paceChanged' | 'reason'> = {}) {
    const t = this.ctx && this.state.playing ? Math.max(0, this.ctx.currentTime - this.startedAt) : 0;
    const events = [...this.state.events, { t: +t.toFixed(2), type, label, ...extra }];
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
  voiceUrl?: string | null;
  /** Run goal cadence (spm) or null for a free run. */
  targetCadence?: number | null;
  /** Speech fallback language ('en' | 'fr'); default: voice.json `lang`, else English. */
  voiceLang?: string;
  /** Random source for the shuffle / opener / track lengths (default Math.random; inject a seeded one in tests). */
  rng?: () => number;
}

let enginePromise: Promise<Engine> | null = null;
let current: FouleeEngine | null = null;
let seq = 0;

async function createEngine(opts: LoadEngineOptions): Promise<FouleeEngine> {
  const noCoach = opts.voiceUrl === null;
  const [cat, voice, shared] = await Promise.all([
    loadCatalog(opts.trackIds),
    noCoach ? { lines: new Map<string, DecodedVoice>(), source: 'fallback' as const, lang: undefined } : loadVoice(opts.voiceUrl ?? undefined),
    noCoach ? new Map<string, DecodedVoice>() : loadSharedCountdown().catch(() => new Map<string, DecodedVoice>()),
  ]);
  const engine = new FouleeEngine(cat.tracks, cat.source, cat.listed, voice.lines, voice.source, {
    ...opts,
    voiceLang: opts.voiceLang ?? voice.lang,
  });
  engine.sharedCountdown = shared;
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
