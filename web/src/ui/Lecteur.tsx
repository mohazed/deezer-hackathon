import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useTrackSwipe } from './useTrackSwipe';
import type { Engine } from '../engine';
import type { RunGoal } from '../session/types';
import { useCoverTint, useEngineState, usePulseOnChange, useRunStats } from './hooks';
import { countdownGlyph, fmtAllure, fmtKm, fmtTime, rev2, VOICE_WHO } from './format';
import { ArtistInsight, BeatGrid, Cover, Icon, Journal, PreviewLane, Simulator, type PaceSource } from './parts';
import { useCadenceSensor } from '../sensor/useCadenceSensor';
import { CadenceMark } from './brand';
import { PaceSheet } from './PaceSheet';
import { IconNext, IconNoCoach, IconPrev } from './home/icons';
import { loadTaste, tasteOf, vote } from '../stats';

// phones default to the accelerometer, laptops to the slider
const defaultSource = (): PaceSource =>
  typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 'sensor' : 'slider';

export interface LecteurProps {
  engine: Engine | null;
  /** Extra block shown under the stat tiles (calibration card). */
  top?: ReactNode;
  interval?: ReactNode;
  /** Target cadence (spm) to show next to the live pace, when a run goal is set. */
  targetCadence?: number | null;
  /** When set, a "Terminer" button ends the session. */
  onFinish?: () => void;
  subtitle?: string;
  /** Coach display name for the header. */
  coachName?: string;
  /** @deprecated emoji avatars are gone from the player; kept so callers still compile */
  coachAvatar?: string;
  noCoach?: boolean;
  /** Run goal, for the progress bar. */
  goal?: RunGoal | null;
  /** Run stats owned by the caller (so the summary and the screen agree). Integrated here when absent. */
  stats?: { elapsed: number; km: number };
  /** Extra controls for the "Contrôles démo" drawer. */
  demo?: ReactNode;
}

/** The Foulée run screen: a Deezer full-screen player. `engine` is null while audio loads. */
export function Lecteur({ engine, top, interval, targetCadence, onFinish, subtitle, coachName, noCoach, goal, stats, demo }: LecteurProps) {
  const s = useEngineState(engine);
  // the engine holds the live target (the cadence slider below changes it, for the coach only: the music
  // follows the measured pace); the caller's target is the run-goal default
  const target = s.targetCadence ?? targetCadence ?? null;
  const ready = !!engine;
  const live = ready && s.playing;
  const swipe = useTrackSwipe(() => engine?.skipTrack());
  const paused = ready && !s.playing && s.paused === true;
  /** a track is on screen: playing or paused on it */
  const shown = live || paused;
  const own = useRunStats(live && !stats, s.pace);
  const run = stats ?? own;
  const [starting, setStarting] = useState(false);
  const [liked, setLiked] = useState<Record<number, boolean>>({});
  const [taste, setTaste] = useState(loadTaste);
  const [drawer, setDrawer] = useState(false);
  const xfade = usePulseOnChange(s.current?.id, 1800);
  // engine-driven glyph (in sync with what is heard, no flicker between counts); voice-based fallback for old engines
  const cd = s.countdown !== undefined ? s.countdown : countdownGlyph(s.voice);
  const r = rev2(s);
  const walkman = live && r.transition === 'walkman';
  // before Lecture: show the first track the engine is about to play (its cover, its colour)
  const art = shown ? s.current : (s.next ?? null);
  const tint = useCoverTint(art?.cover);
  const [source, setSource] = useState<PaceSource>(defaultSource);
  const { sensor, enable: enableSensor, disable: disableSensor } = useCadenceSensor((v) => engine?.setPace(v));
  const chooseSource = (src: PaceSource) => {
    setSource(src);
    if (src === 'slider') disableSensor();
  };


  const bpm = s.trackBpm !== null ? Math.round(s.trackBpm) : null;
  const ratio = s.matchRatio;
  const matched = ratio !== null && Math.abs(ratio - 1) <= 0.04;
  const dev = ratio !== null ? Math.abs(Math.round((ratio - 1) * 100)) : 0;
  const warning = live && r.rhythmWarning && s.mode === 'run';
  // during a walkman change the outgoing track is still current: slower runner → tape slows down
  const slowing = bpm !== null && s.pace < bpm * r.stepsPerBeat;

  const start = async () => {
    if (!engine) return;
    setStarting(true);
    try {
      // both inside the same tap: iOS needs the gesture for audio and for the motion permission
      const started = engine.start();
      if (source === 'sensor' && sensor.status === 'off') void enableSensor();
      await started;
    } finally {
      setStarting(false);
    }
  };

  const sprinting = s.mode === 'sprint';
  const sprintLabel = sprinting ? 'Sprint en cours : arrêter' : 'Lancer un sprint';
  const close = onFinish ?? (() => engine?.stop());

  // Status pill on the cover.
  let pill: { cls: string; text: string } | null = null;
  if (paused) pill = { cls: 'off', text: 'En pause' };
  else if (live && !cd) {
    if (s.mode === 'recup') pill = { cls: 'calm', text: 'Récupération' };
    else if (sprinting) pill = { cls: 'sprint', text: 'Sprint' };
    else if (warning) pill = { cls: 'warn', text: 'Tu perds le rythme' };
    else if (matched) pill = { cls: 'ok', text: 'Calé sur tes pas' };
    else if (ratio !== null) pill = { cls: 'off', text: `Écart ${dev} % · on change au temps fort` };
  }

  const voice = live && s.voice && s.voice.role !== 'countdown' ? s.voice : null;
  const musicCadence = bpm !== null && live ? bpm * r.stepsPerBeat : null;
  const goalPct = goal && goal.distanceKm > 0 ? Math.min(100, (run.km / goal.distanceKm) * 100) : null;
  const trackPct = shown && s.current ? Math.min(100, (s.positionSec / (s.current.duration || 30)) * 100) : 0;
  const isLiked = !!(s.current && (liked[s.current.id] ?? tasteOf(taste, s.current.id) === 'like'));

  return (
    <div className="fl player" style={{ ['--tint' as string]: tint } as CSSProperties}>
      <div className="pl">
        <header className="pl-head">
          <button className="pl-icon" aria-label={onFinish ? 'Terminer la course' : 'Arrêter'} onClick={close}>
            <Icon.chevron />
          </button>
          <div className="pl-title">
            <span>Cadence · Run</span>
            <b>
              {noCoach && <IconNoCoach />}
              {coachName ?? subtitle ?? 'Course libre'}
            </b>
          </div>
          <button className="pl-icon" aria-label="Contrôles démo" aria-expanded={drawer} onClick={() => setDrawer((d) => !d)}>
            <Icon.more />
          </button>
        </header>

        {interval}
        <div {...(live ? swipe : {})} onDragStart={(e) => e.preventDefault()} style={{ touchAction: 'pan-y pinch-zoom' }} className={`cover-box pl-cover${walkman ? ` walkman ${slowing ? 'slow' : 'fast'}` : ''}`}>
          <Cover track={art} className="cover" big />
          {walkman && (
            <>
              <div className="tracking" aria-hidden="true" />
              <span className="tag tape">{slowing ? '◀◀ Cassette : on ralentit' : '▶▶ Cassette : on accélère'}</span>
            </>
          )}
          {xfade && live && !walkman && (
            <span className="tag">{r.transition === 'hook' ? 'Refrain pile sur GO' : 'Fondu sur le temps fort'}</span>
          )}
          {pill && (
            <span className={`pl-pill ${pill.cls}`} role="status">
              <i aria-hidden="true" />
              {pill.text}
            </span>
          )}
          {voice && (
            <div className="pl-sub" aria-live="polite" key={voice.id}>
              <b>{voice.role === 'coach' ? coachName ?? VOICE_WHO.coach : VOICE_WHO[voice.role]}</b>
              <span>{voice.text}</span>
            </div>
          )}
          {cd && live && (
            <div className={`cd${cd === 'GO' ? ' go' : ''}`} key={cd} aria-live="assertive">
              {cd}
            </div>
          )}
        </div>

        <div className="pl-np">
          <div className="pl-np-l">
            <div className="pl-np-t">
              {shown && s.current ? s.current.title : ready ? 'Prêt à courir' : 'Chargement de la musique…'}
            </div>
            <div className="pl-np-a">
              {shown && s.current
                ? s.current.artist
                : ready
                  ? 'La musique se cale sur ta foulée'
                  : 'Extraits Deezer et analyse des temps'}
            </div>
          </div>
          <div className="pl-np-r">
            {shown && s.current && bpm !== null && (
              <span className="pl-bpm tnum" title={`Tempo du morceau : ${bpm} BPM`}>
                <CountUp value={bpm} /> BPM
              </span>
            )}
            <button
              className={`pl-icon heart${isLiked ? ' on' : ''}`}
              aria-label="Coup de cœur"
              aria-pressed={isLiked}
              disabled={!live || !s.current}
              onClick={() => {
                if (!s.current) return;
                const t = s.current;
                setTaste(vote(t, 'like'));
                setLiked((l) => ({ ...l, [t.id]: !isLiked }));
              }}
            >
              <Icon.heart on={isLiked} />
            </button>
          </div>
        </div>

        <div className="pl-prog tnum">
          <div className="pl-bar">
            <i style={{ width: `${goalPct ?? trackPct}%` }} />
          </div>
          <div className="pl-prog-l">
            <span>
              {fmtKm(run.km)} km · {fmtTime(run.elapsed)} · {fmtAllure(s.pace)} /km
            </span>
            <span>
              {goal ? `Objectif ${goal.distanceKm} km · ${fmtTime(goal.targetMin * 60)}` : interval ? 'Course programmée' : 'Course libre'}
            </span>
          </div>
        </div>

        <nav className="pl-ctrl" aria-label="Commandes">
          <button className="pl-icon pl-skip" aria-label="Titre précédent" disabled={!live || !!cd} onClick={() => engine?.previousTrack?.()}>
            <IconPrev />
          </button>
          <button
            className="pl-play"
            aria-label={live ? 'Pause' : paused ? 'Reprendre la lecture' : 'Lecture'}
            disabled={!ready || starting}
            onClick={() => (live ? (engine?.pause ? engine.pause() : engine?.stop()) : void start())}
          >
            {live ? <Icon.pause /> : <Icon.play />}
          </button>
          <button className="pl-icon pl-skip" aria-label="Titre suivant" disabled={!live || !!cd} onClick={() => engine?.skipTrack()}>
            <IconNext />
          </button>
        </nav>
        {/* one row: Récup on the left, the cadence pill (opens the target slider) in the middle, Sprint on the right */}
        <div className="pl-dock">
          <button
            className="pl-mode recup"
            role="switch"
            aria-checked={s.mode === 'recup'}
            aria-label={s.mode === 'recup' ? 'Récupération en cours : arrêter' : 'Lancer une récupération'}
            disabled={!live}
            onClick={() => engine?.setRecup(s.mode !== 'recup')}
          >
            <i aria-hidden="true" />
            Récup
          </button>
          <PaceSheet
            warn={warning}
            ready={ready}
            target={target}
            start={targetCadence ?? null}
            pace={s.pace}
            onSet={(v) => engine?.setTargetCadence(v)}
          >
            <CadenceMark size={26} />
            <span className="pl-cad-v">
              <span>
                <b>{s.pace}</b> pas/min
              </span>
              <small>{musicCadence !== null ? `musique ${musicCadence}` : 'ta foulée'}</small>
            </span>
          </PaceSheet>
          <button
            className="pl-mode sprint"
            role="switch"
            aria-checked={sprinting}
            aria-label={sprintLabel}
            disabled={!live}
            onClick={() => (sprinting ? engine?.stopSprint?.() : engine?.sprint())}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor" />
            </svg>
            {sprinting ? 'Stop' : 'Sprint'}
          </button>
        </div>
        {live && s.next && (
          <div className="pl-next">
            <span>À suivre</span>
            <b>{s.next.title}</b>
            <small>{s.next.artist}</small>
          </div>
        )}
        {live && <small className="pl-swipe">Glisse sur la pochette pour changer de titre</small>}

        {top}
        <div className="pl-spacer" />
        {!ready && <p className="pl-hint">Chargement…</p>}
        {ready && !live && !starting && s.events.length === 0 && <p className="pl-hint">Appuie sur lecture pour démarrer la course</p>}
      </div>

      {drawer && <div className="demo-scrim" onClick={() => setDrawer(false)} aria-hidden="true" />}
      <aside className={`demo${drawer ? ' open' : ''}`} aria-label="Contrôles démo" aria-hidden={!drawer}>
        <div className="demo-h">
          <h2>Contrôles démo</h2>
          <button className="pl-icon" aria-label="Fermer" onClick={() => setDrawer(false)}>
            <Icon.close />
          </button>
        </div>
        {drawer && (
          <div className="demo-in">
            <Simulator
              pace={s.pace}
              onPace={(v) => engine?.setPace(v)}
              disabled={!ready}
              source={source}
              onSource={chooseSource}
              sensor={sensor}
              onEnableSensor={() => void enableSensor()}
            />
            <div className="demo-btns">
              {!noCoach && (
                <>
                  <button className="pill ghost" disabled={!live} onClick={() => engine?.artistCheer()}>
                    Encouragement artiste
                  </button>
                  <button className="pill ghost" disabled={!live} onClick={() => engine?.friendCheer()}>
                    Encouragement ami
                  </button>
                </>
              )}
              {demo}
              {onFinish ? (
                <button className="pill sec" onClick={onFinish}>
                  Terminer la course
                </button>
              ) : (
                live && (
                  <button className="pill sec" onClick={() => engine?.stop()}>
                    Arrêter
                  </button>
                )
              )}
            </div>
            <div className="demo-band tnum">
              <span>
                Foulée <b>{s.pace}</b> pas/min
              </span>
              <span>
                Musique <b>{bpm !== null && live ? `${bpm}×${r.stepsPerBeat}` : '—'}</b>
              </span>
              <span>{live && ratio !== null ? (matched ? 'calé' : `écart ${dev} %`) : ''}</span>
            </div>
            <BeatGrid engine={engine} bpm={s.trackBpm} stepsPerBeat={r.stepsPerBeat} />
            {live && s.current && <PreviewLane track={s.current} positionSec={s.positionSec} />}
            {live && s.next && (
              <div className="row">
                <Cover track={s.next} className="thumb" />
                <div className="row-m">
                  <div>
                    <span className="muted">À suivre · </span>
                    {s.next.title}
                  </div>
                  <div>
                    {s.next.artist} · {Math.round(s.next.bpm)} BPM
                  </div>
                </div>
              </div>
            )}
            <ArtistInsight track={live ? s.current : null} />
            <Journal events={ready ? s.events : []} />
          </div>
        )}
      </aside>
    </div>
  );
}

/** Counts point by point from the previous value to the new one (BPM between two tracks). */
function CountUp({ value }: { value: number }) {
  const [shownV, setShownV] = useState(value);
  useEffect(() => {
    if (shownV === value) return;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const diff = Math.abs(value - shownV);
    const jump = reduce || diff > 80;
    // about 1 s for the whole climb, never slower than 90 ms a point
    const stepMs = jump ? 0 : Math.min(90, Math.max(18, 1000 / diff));
    const id = window.setTimeout(() => setShownV((v) => (jump ? value : v + Math.sign(value - v))), stepMs);
    return () => window.clearTimeout(id);
  }, [value, shownV]);
  const dir = shownV < value ? ' up' : shownV > value ? ' down' : '';
  return <b className={`pl-bpm-n${dir}`}>{shownV}</b>;
}
