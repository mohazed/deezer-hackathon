import { useFullTrackBridge } from '../deezer/useFullTrackBridge';
import { type MouseEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { findCoach, loadCoaches } from '../coach';
import type { Track } from '../engine/types';
import type { SessionConfig } from '../session/types';

import { useTrackSwipe } from '../ui/useTrackSwipe';
import { useCoverTint } from '../ui/hooks';
import { IconHeart, IconNext, IconPrev } from '../ui/home/icons';
import { loadTaste, tasteOf, vote } from '../stats';
import { GymAudio, type MusicMode } from './audio';
import {
  DEFAULT_GYM_PROGRAM,
  type GymAction,
  type GymEffect,
  type GymState,
  type GymStats,
  exerciseAt,
  gymStats,
  initGymState,
  primaryAction,
  remainingSec,
  step,
  totalSets,
} from './machine';
import { autoPage, coachColor, coachInitials, exerciseNames, tapTarget } from './stories/pages';
import { PauseIcon, StoryBars, StoryBody, StoryHeader, type CoachLook, type StoryModel, headerLabel } from './stories/StoryPages';
import { useStoryNav } from './stories/useStoryNav';
import { setLabel } from './plan';
import { primeGymAudio } from './unlock';
import { fallbackGymVoice, loadGymVoice } from './voice';
import { gymScript, renderScript } from '../script';
import './gym.css';

const BASE = import.meta.env.BASE_URL ?? '/';

const PHASE_LABEL: Record<GymState['phase'], string> = {
  waiting: 'Attente du Go',
  countdown: 'Décompte',
  set: 'Série',
  rest: 'Repos',
  overtime: 'Repos dépassé',
  paused: 'Pause',
  done: 'Séance terminée',
};

function urlSurprise(): number | null {
  try {
    const v = new URLSearchParams(window.location.search).get('surprise');
    return v ? Number(v) || null : null;
  } catch {
    return null;
  }
}

export interface GymSessionProps {
  config: SessionConfig;
  tracks: Track[];
  voiceUrl: string | null;
  /** Called with the session stats when the user leaves (X) or ends (Terminer). */
  onExit(stats?: GymStats): void;
  /** "Chanson surprise" gag: the first set plays this track instead (also `?surprise=<id>`). */
  surpriseTrackId?: number;
}

export function GymSession({ config, tracks, voiceUrl, onExit, surpriseTrackId }: GymSessionProps) {
  const program = config.gym ?? DEFAULT_GYM_PROGRAM;
  const noCoach = voiceUrl === null;
  const hyrox = program.style === 'hyrox';
  const [initial] = useState(() => initGymState(program));
  const stateRef = useRef<GymState>(initial);
  const audioRef = useRef<GymAudio | null>(null);
  const wakeRef = useRef<{ release(): Promise<void> } | null>(null);
  const [state, setState] = useState<GymState>(initial);
  const [now, setNow] = useState(() => performance.now());
  const [ready, setReady] = useState(false);
  /** Rest music already playing before Go, so the earbud Play button reaches the page. */
  const [primed, setPrimed] = useState(false);
  const [voiceSource, setVoiceSource] = useState<'coach' | 'speech'>('speech');
  const [track, setTrack] = useState<Track | null>(null);
  const [musicMode, setMusicMode] = useState<MusicMode>('stop');
  const [ducking, setDucking] = useState(false);
  // Deezer Premium connected: full songs through the SDK, the gym player keeps choosing (previews muted)
  const fullTracks = useFullTrackBridge({
    trackId: track?.id ?? null,
    playing: musicMode === 'set' || musicMode === 'rest',
    ducking,
    offsetFor: () => 20,
  });
  useEffect(() => {
    audioRef.current?.setMusicMuted(fullTracks);
  }, [fullTracks]);
  /** Deezer full-screen player: the set page takes the colour of the current cover. */
  const tint = useCoverTint(track?.cover);
  const [taste, setTaste] = useState(loadTaste);
  const [subtitle, setSubtitle] = useState<string | null>(null);
  /** Demo panel: long-press the header, or open with `?surprise` (empty value). */
  const [debug, setDebug] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('surprise') === '';
    } catch {
      return false;
    }
  });
  const [lastLine, setLastLine] = useState<string | null>(null);
  const names = useMemo(() => exerciseNames(program), [program]);
  const playedRef = useRef<number[]>([]);
  const exit = useCallback(() => {
    onExit(gymStats(stateRef.current, performance.now(), playedRef.current));
  }, [onExit]);
  const [coachLook, setCoachLook] = useState<CoachLook>(() => ({
    name: 'Ton coach',
    color: coachColor(config.coachId),
    avatar: 'C',
  }));
  useEffect(() => {
    if (noCoach) return;
    let alive = true;
    loadCoaches()
      .then((list) => {
        const c = list.length ? findCoach(list, config.coachId) : undefined;
        if (!alive || !c) return;
        const custom = !!config.coachPrompt;
        const name = custom ? 'Mon coach' : c.name;
        setCoachLook({
          name,
          color: coachColor(c.id),
          avatar: coachInitials(name),
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [config.coachId, config.coachPrompt, noCoach]);
  useEffect(() => {
    if (subtitle) setLastLine(subtitle);
  }, [subtitle]);
  const [extraTracks, setExtraTracks] = useState<Track[]>([]);
  const allTracks = useMemo(() => {
    const m = new Map<number, Track>();
    [...tracks, ...extraTracks].forEach((t) => m.set(t.id, t));
    return [...m.values()];
  }, [tracks, extraTracks]);
  const defaultSurprise = useMemo(() => {
    const wanted = surpriseTrackId ?? urlSurprise();
    if (wanted != null) return wanted;
    const mariah = allTracks.find((t) => /mariah/i.test(t.artist) || /christmas/i.test(t.title));
    if (mariah) return mariah.id;
    // No Mariah in the catalog: the calmest track is the funniest contrast before a deadlift.
    return [...allTracks].sort((a, b) => a.energy - b.energy)[0]?.id ?? null;
  }, [allTracks, surpriseTrackId]);
  const surpriseRef = useRef<number | null>(null);
  useEffect(() => {
    surpriseRef.current = defaultSurprise;
  }, [defaultSurprise]);

  const runEffects = useCallback((effects: GymEffect[]) => {
    const a = audioRef.current;
    if (!a) return;
    a.setProgress(stateRef.current.completedSets / Math.max(1, totalSets(program)));
    for (const e of effects) {
      if (e.type === 'beep') {
        if (!noCoach || e.long || stateRef.current.lastBeepSec <= 3) a.beep(e.long);
      } else if (e.type === 'say') {
        if (noCoach) continue;
        // Session script first: the line for this exercise / set (state = the upcoming set during rests).
        const st = stateRef.current;
        const at = `${st.exercise}:${st.set}`;
        const keys =
          e.id === 'gym_set_end' ? [`gym_rest_start:${at}`] : [`${e.id}:${at}`, `${e.id}:${st.exercise}`];
        a.sayFirst(keys, e.id);
        // …then the DJ names the track this set plays on.
        const t = e.id === 'gym_set_start' ? a.currentTrack : null;
        if (t && a.hasScript(`djg@${t.id}`)) a.say(`djg@${t.id}`);
      } else if (e.type === 'music') a.setMusic(e.mode, e.surprise ? (surpriseRef.current ?? undefined) : e.trackId);
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = stateRef.current.phase === 'paused' ? 'paused' : 'playing';
    }
  }, [noCoach, program]);

  const dispatch = useCallback(
    (action: GymAction) => {
      const t = performance.now();
      const r = step(stateRef.current, action, t);
      if (r.state !== stateRef.current) {
        stateRef.current = r.state;
        setState(r.state);
      }
      runEffects(r.effects);
      setNow(t);
    },
    [runEffects],
  );

  // Audio + voice setup (keyed by track ids so a new array with the same tracks doesn't rebuild audio).
  const tracksRef = useRef(tracks);
  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);
  const trackKey = tracks.map((t) => t.id).join(',');
  useEffect(() => {
    let alive = true;
    // The player exists from mount (text voice first) so the very first tap can unlock audio.
    const audio = new GymAudio(tracksRef.current, fallbackGymVoice());
    audio.onTrack = (t) => {
      setTrack(t);
      if (t) playedRef.current.push(t.id);
    };
    audio.onVoice = setSubtitle;
    audio.onMusic = (m) => setMusicMode(m);
    audio.onDuck = setDucking;
    audioRef.current = audio;
    (globalThis as unknown as { __gymAudio?: GymAudio }).__gymAudio = audio; // debug handle
    // Opening the session usually follows a tap ("Lancer"): browsers with sticky activation allow this.
    primeGymAudio();
    if (voiceUrl === null) setReady(true);
    else void loadGymVoice(voiceUrl).then((voice) => {
      if (!alive) return;
      audio.setVoice(voice);
      setVoiceSource(voice.source);
      setReady(true);
    });
    return () => {
      alive = false;
      audio.dispose();
      if (audioRef.current === audio) audioRef.current = null;
      void wakeRef.current?.release().catch(() => {});
    };
  }, [trackKey, voiceUrl]);

  // Session script (coach + DJ): rendered with Gradium in the background once the coach voice is in.
  useEffect(() => {
    if (!ready || noCoach) return;
    const ctl = new AbortController();
    const lines = gymScript(config.coachId, stateRef.current.plan, tracksRef.current);
    void renderScript(lines, config.coachId, (l) => audioRef.current?.addScript([l]), { signal: ctl.signal });
    return () => ctl.abort();
  }, [ready, noCoach, config.coachId, trackKey]);

  // Surprise candidates from the full catalog (the gag track may not be in the playlist).
  useEffect(() => {
    fetch(BASE + 'catalog.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((c: { tracks?: Track[] } | null) => {
        const surprise = (c?.tracks ?? []).filter((t) => /mariah|christmas/i.test(`${t.artist} ${t.title}`));
        if (surprise.length) setExtraTracks(surprise);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    audioRef.current?.addTracks(extraTracks);
  }, [extraTracks, ready]);

  // Arm the surprise from props / URL for the first set.
  useEffect(() => {
    const wanted = surpriseTrackId ?? urlSurprise();
    if (wanted != null) dispatch({ type: 'setSurprise', trackId: wanted });
  }, [surpriseTrackId, dispatch]);

  // Clock.
  useEffect(() => {
    const id = window.setInterval(() => dispatch({ type: 'tick' }), 100);
    return () => window.clearInterval(id);
  }, [dispatch]);

  const primary = useCallback(() => {
    const a = primaryAction(stateRef.current);
    if (a) dispatch(a);
  }, [dispatch]);

  const keepAwake = useCallback(() => {
    if (!wakeRef.current && 'wakeLock' in navigator) {
      (navigator as Navigator & { wakeLock: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock
        .request('screen')
        .then((w) => (wakeRef.current = w))
        .catch(() => {});
    }
  }, []);

  const prime = useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    void a.prime().then((ok) => {
      if (audioRef.current !== a) return;
      setPrimed(ok);
      if (ok && 'mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
    });
  }, []);

  // As soon as the coach is loaded, start the quiet rest music so earbud Play can start the session.
  useEffect(() => {
    if (ready && stateRef.current.phase === 'waiting') prime();
  }, [ready, prime]);
  useEffect(() => {
    if (!ready) prime(); // try right away too (works where the launch tap still counts as a gesture)
  }, [ready, prime]);

  /** In-app button: also unlocks audio (user gesture) and keeps the screen on. */
  const tap = useCallback(
    (action: GymAction) => {
      audioRef.current?.unlock();
      keepAwake();
      dispatch(action);
    },
    [dispatch, keepAwake],
  );

  /** Any tap on the session (capture phase, so it runs inside the gesture): unlocks audio + the silent keeper. */
  const arm = useCallback(() => {
    audioRef.current?.unlock();
    keepAwake();
    if (!primed && stateRef.current.phase === 'waiting') prime();
  }, [primed, keepAwake, prime]);

  // Earbuds: Play / Pause / Next all mean "the one button" (Go, Fin de série, Reprendre).
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      ['play', () => primary()],
      ['pause', () => primary()],
      ['nexttrack', () => primary()],
      ['previoustrack', () => dispatch({ type: 'pause' })],
      ['stop', () => dispatch({ type: 'pause' })],
    ];
    for (const [a, h] of handlers) {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* unsupported action */
      }
    }
    return () => {
      for (const [a] of handlers) {
        try {
          ms.setActionHandler(a, null);
        } catch {
          /* ignore */
        }
      }
    };
  }, [primary, dispatch]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const s = stateRef.current;
    const e = exerciseAt(s);
    const where = s.phase === 'done' ? PHASE_LABEL.done : `${PHASE_LABEL[s.phase]} · ${e.name} ${setLabel(e)}`;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track ? track.title : 'Cadence Muscu',
      artist: track ? `${track.artist} · ${where}` : where,
      album: 'Cadence · Deezer',
      artwork: track?.cover ? [{ src: track.cover, sizes: '250x250', type: 'image/jpeg' }] : [],
    });
  }, [track, state.phase, state.exercise]);

  const s = state;
  const auto = autoPage(s, now, subtitle != null);
  const { page, goTo } = useStoryNav(auto, `${s.phase}|${s.exercise}|${s.set}|${auto}`);
  const model: StoryModel = {
    s,
    now,
    program,
    hyrox,
    names,
    track,
    line: subtitle,
    lastLine,
    coach: coachLook,
  };
  const rem = remainingSec(s, now);
  const last10 = s.phase === 'rest' && (rem ?? 99) <= 10;

  const swipe = useTrackSwipe(() => audioRef.current?.skipTrack());
  const canSwipe = s.phase === 'set' || s.phase === 'rest' || s.phase === 'overtime';
  const liked = !!track && tasteOf(taste, track.id) === 'like';

  const onStoryTap = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    goTo(tapTarget(page, e.clientX - r.left, r.width));
  };

  const pauseBtn = (
    <button type="button" className="gst-round" aria-label="Pause de séance" onClick={() => tap({ type: 'pause' })}>
      <PauseIcon />
    </button>
  );

  let hint: string | null = null;
  let actions: ReactNode = null;
  const curEx = exerciseAt(s);
  const endLabel = curEx.kind === 'run' ? 'Fin du run' : hyrox ? 'Station finie' : 'Fin de série';
  {
    switch (s.phase) {
      case 'waiting':
        hint = !ready
          ? noCoach ? 'Chargement de la séance…' : 'Chargement du coach…'
          : primed
            ? 'Prêt ? Go ici ou Play sur tes écouteurs'
            : "Touche l'écran une fois pour activer tes écouteurs";
        actions = (
          <button type="button" className="gst-btn purple" onClick={() => tap({ type: 'go' })}>
            GO
          </button>
        );
        break;
      case 'countdown':
        hint = s.resumed ? 'On reprend' : 'Mets-toi en place';
        actions = (
          <>
            {pauseBtn}
            <button type="button" className="gst-btn white" aria-live="polite" onClick={() => tap({ type: 'skipCountdown' })}>
              Départ dans {Math.ceil(rem ?? 0)} · go
            </button>
          </>
        );
        break;
      case 'set':
        actions = (
          <>
            {pauseBtn}
            <button type="button" className="gst-btn white" onClick={() => tap({ type: 'endSet' })}>
              {endLabel}
            </button>
          </>
        );
        break;
      case 'rest':
        actions = (
          <>
            {pauseBtn}
            {last10 ? (
              <button type="button" className="gst-btn white small" onClick={() => tap({ type: 'notReady' })}>
                Pas prêt, j'attends la machine
              </button>
            ) : (
              <button type="button" className="gst-btn purple" onClick={() => tap({ type: 'go' })}>
                GO
              </button>
            )}
          </>
        );
        break;
      case 'overtime':
        actions = (
          <>
            {pauseBtn}
            <button type="button" className="gst-btn purple" onClick={() => tap({ type: 'go' })}>
              GO
            </button>
          </>
        );
        break;
      case 'paused':
        hint = 'Séance en pause';
        actions = (
          <button type="button" className="gst-btn purple" onClick={() => tap({ type: 'resume' })}>
            Reprendre
          </button>
        );
        break;
      case 'done':
        hint = `${s.completedSets} ${hyrox ? 'rounds' : 'séries'} sur ${totalSets(program)} · bravo`;
        actions = (
          <button type="button" className="gst-btn purple" onClick={exit}>
            Terminer
          </button>
        );
        break;
    }
  }
  if (canSwipe && !hint) hint = '← Glisse pour changer de titre';

  if (page === 5) hint = 'Musique baissée pendant que le coach parle';

  return (
    <div
      className={`gym-root gym-session gst-root gst-p${page} phase-${s.phase}`}
      style={{ ['--tint' as string]: tint, ...(page === 5 ? { background: coachLook.color } : {}) }}
      onPointerDownCapture={arm}
    >
      <div className="gst-frame">
        <StoryBars page={page} />
        <StoryHeader
          label={headerLabel(page, model)}
          coach={noCoach || page === 5 ? null : coachLook}
          onExit={exit}
          onLongPress={() => setDebug((d) => !d)}
        />
        <div className="gst-body" key={page}>
          <StoryBody page={page} m={model} />
        </div>
        <div className="gst-tap" {...(canSwipe ? swipe : {})} onClick={onStoryTap} aria-hidden="true" />
        <div className="gst-foot">
          {canSwipe && track && (page === 2 || page === 3) && (
            <div className="gst-trk" aria-label="Musique">
              <button type="button" aria-label="Titre précédent" onClick={() => audioRef.current?.previousTrack()}>
                <IconPrev size={28} />
              </button>
              <button
                type="button"
                className={liked ? 'on' : ''}
                aria-label="Coup de cœur"
                aria-pressed={liked}
                onClick={() => setTaste(vote(track, 'like'))}
              >
                <IconHeart filled={liked} />
              </button>
              <button type="button" aria-label="Titre suivant" onClick={() => audioRef.current?.skipTrack()}>
                <IconNext size={28} />
              </button>
            </div>
          )}
          {hint && <span className="gst-hint">{hint}</span>}
          {actions && <div className="gst-actions">{actions}</div>}
        </div>
      </div>

      {debug && (
        <div className="gym-debug">
          <div className="gym-debug-title">Démo</div>
          <label>
            Chanson surprise (prochaine série)
            <select
              value={s.surpriseTrackId ?? ''}
              onChange={(e) => dispatch({ type: 'setSurprise', trackId: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">Aucune</option>
              {allTracks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.artist} · {t.title}
                </option>
              ))}
            </select>
          </label>
          <div className="gym-row">
            <button
              type="button"
              className="gym-btn gym-soft small"
              disabled={defaultSurprise == null}
              onClick={() => dispatch({ type: 'setSurprise', trackId: defaultSurprise })}
            >
              Armer la surprise
            </button>
            <button type="button" className="gym-btn gym-soft small" onClick={() => dispatch({ type: 'skipTo', remainingSec: 12 })}>
              Repos → 12 s
            </button>
          </div>
          <div className="gym-debug-note">
            {s.surpriseTrackId != null ? 'Surprise armée pour la prochaine série.' : ' '}
            {` · ${allTracks.length} morceaux · coach ${noCoach ? 'désactivé' : voiceSource === 'coach' ? 'enregistré' : 'voix de synthèse'}`}
          </div>
          <button type="button" className="gym-btn gym-soft small" onClick={() => setDebug(false)}>
            Fermer
          </button>
        </div>
      )}
    </div>
  );
}
