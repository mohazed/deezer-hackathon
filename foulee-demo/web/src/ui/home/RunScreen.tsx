// Run session: the Lecteur on a per-session engine, plus stride calibration when a run goal is set.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '../../engine';
import {
  adaptiveNext,
  calibrateStride,
  loadCatalog,
  simulatedCalibration,
  targetCadenceFor,
  topUpPool,
  type AdaptiveMode,
  type FouleeTrack,
} from '../../playlist';
import { Lecteur } from '../Lecteur';
import { useFullTrackBridge } from '../../deezer/useFullTrackBridge';
import { setTargetCadence, useEngine, useEngineState, useRunStats } from '../hooks';
import { fmtTime } from '../format';
import type { Session } from './Entry';
import { advanceRunProgress, INITIAL_RUN_PROGRESS, phaseProgress, RUN_PHASE_LABELS, runPhases } from '../../session/runProgram';
import { CALIBRATION_SEC, CUSTOM_COACH, addOnce, coachEmoji, fmtMinPerKm, targetPaceMinPerKm } from './logic';
import { pushSample, type RunSample } from '../../stats';
import { personaFor, renderScript, runCoachVariants, runScript, type ScriptLine } from '../../script';

export interface SummaryData {
  mode: 'run' | 'gym';
  durationSec: number;
  km?: number;
  tracks: Track[];
  coachName: string;
  playlistName: string;
  targetCadence?: number | null;
  /** 1 Hz cadence samples recorded by the run screen (App falls back to the global recorder). */
  samples?: RunSample[];
}

/** Calibration length: CALIBRATION_SEC, or `?calib=<seconds>` (5..600) to shorten it for filming. */
function calibrationSec(): number {
  try {
    const v = Number(new URLSearchParams(window.location.search).get('calib'));
    if (Number.isFinite(v) && v >= 5 && v <= 600) return Math.round(v);
  } catch {
    /* no window */
  }
  return CALIBRATION_SEC;
}

function formatBlockAmount(unit: 'time' | 'distance', amount: number): string {
  if (unit === 'time') return fmtTime(Math.ceil(amount));
  if (amount < 1) return `${Math.ceil(amount * 1000)} m`;
  return `${amount.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} km`;
}

export function RunScreen({ session, onFinish }: { session: Session; onFinish: (d: SummaryData) => void }) {
  const goal = session.config.run ?? null;
  const opts = useMemo(
    () => ({ trackIds: session.config.playlist, voiceUrl: session.voiceUrl, targetCadence: null }),
    [session],
  );
  const { engine, error } = useEngine(opts);
  const s = useEngineState(engine);
  // Deezer Premium connected: the full song plays through the SDK, the engine keeps choosing (preview muted)
  const fullTracks = useFullTrackBridge({
    trackId: engine ? s.current?.id ?? null : null,
    playing: !!engine && s.playing && !s.paused,
    ducking: s.ducking,
  });
  useEffect(() => {
    engine?.setMusicMuted?.(fullTracks);
  }, [engine, fullTracks]);
  // mockState reports playing: true while the engine loads: only count time once the real engine plays.
  const stats = useRunStats(!!engine && s.playing, s.pace);
  const program = session.config.runProgram;
  const phases = useMemo(() => program ? runPhases(program) : [], [program]);
  const [progress, setProgress] = useState(INITIAL_RUN_PROGRESS);
  useEffect(() => {
    if (phases.length) setProgress((previous) => advanceRunProgress(phases, previous, stats));
  }, [phases, stats]);
  const phaseIndex = progress.index;
  const phase = phases[phaseIndex];
  const nextPhase = phases[phaseIndex + 1];
  const completedAmount = phase ? phaseProgress(phase, progress) : 0;
  const appliedPhase = useRef<number | null>(null);
  useEffect(() => {
    if (!engine || !s.playing || !phase || appliedPhase.current === phaseIndex) return;
    appliedPhase.current = phaseIndex;
    const effort = phase.kind === 'effort';
    // track lengths: bangers ride efforts and the end of the session, recoveries stay medium
    engine.setSessionContext?.({ progress: phaseIndex / Math.max(1, phases.length - 1), effort });
    const changesMode = (engine.getState().mode === 'recup') === effort;
    engine.setRecup(!effort);
    if (!changesMode || session.voiceUrl === null) engine.signalRunPhase(effort);
  }, [engine, s.playing, phase, phaseIndex, phases.length, session.voiceUrl]);
  const [played, setPlayed] = useState<number[]>([]);
  const [target, setTarget] = useState<{ cadence: number; strideM: number } | null>(null);
  const calibrating = !!goal && !target;
  const [calibSec] = useState(calibrationSec);
  // Show the calibration result for a few seconds, then give the space back to the player.
  const [showDone, setShowDone] = useState(false);
  useEffect(() => {
    if (!target) return;
    setShowDone(true);
    const id = setTimeout(() => setShowDone(false), 10000);
    return () => clearTimeout(id);
  }, [target]);

  useEffect(() => {
    if (s.playing) setPlayed((p) => addOnce(p, s.current?.id));
  }, [s.playing, s.current?.id]);

  // Imported / searched Deezer tracks are not in catalog.json: hand them to the engine once it is up.
  const pool = useRef<Track[]>(session.tracks);
  const [extraTracks, setExtraTracks] = useState<Track[]>([]);
  useEffect(() => {
    if (!engine) return;
    void engine.addTracks?.(session.tracks);
  }, [engine, session.tracks]);

  // Strict no-repeat + previews played once: a long run would exhaust the playlist. When few distinct
  // unplayed songs are left, add catalog tracks (same genres first, near the runner's cadence) to the pool.
  const toppingUp = useRef(false);
  useEffect(() => {
    if (!engine?.addTracks || toppingUp.current || !played.length) return;
    toppingUp.current = true;
    void loadCatalog()
      .then(async (catalog) => {
        const add = topUpPool(catalog, pool.current, played, { cadence: engine.getState().pace });
        if (!add.length) return;
        pool.current = [...pool.current, ...add];
        setExtraTracks((x) => [...x, ...add]);
        await engine.addTracks?.(add);
      })
      .catch(() => undefined)
      .finally(() => {
        toppingUp.current = false;
      });
  }, [engine, played]);

  // Session script (coach + DJ): rendered with Gradium in the background as soon as the engine is up.
  // Lines arrive one by one and replace the coach's generic ones (offline: the generic ones stay).
  const coachId = session.config.coachId;
  const speak = useRef<(lines: ScriptLine[]) => void>(() => {});
  useEffect(() => {
    if (!engine?.addLines || session.voiceUrl === null) return; // "Sans coach": no voice at all
    const ctl = new AbortController();
    speak.current = (lines) => void renderScript(lines, coachId, (l) => engine.addLines?.([l]), { signal: ctl.signal });
    speak.current(runScript(coachId, session.tracks, goal, null));
    return () => ctl.abort();
  }, [engine, coachId, session.tracks, session.voiceUrl, goal]);
  // km milestones
  const lastKm = useRef(0);
  useEffect(() => {
    const n = Math.floor(stats.km);
    if (n > lastKm.current) {
      lastKm.current = n;
      engine?.cue?.(`km_${n}`);
    }
  }, [stats.km, engine]);

  // Adaptive playlist: when the wanted cadence changes (goal set, sprint, récup), look for a gap in the
  // pool and fill it from Deezer (searched + analysed in the browser). The French label goes on screen.
  const [adapt, setAdapt] = useState<string | null>(null);
  const adaptSeq = useRef(0);
  const runAdaptive = (mode: AdaptiveMode, targetCadence: number | null) => {
    if (!engine) return;
    const my = ++adaptSeq.current;
    const st = engine.getState();
    adaptiveNext(
      {
        mode,
        cadence: st.pace,
        targetCadence,
        pool: pool.current as FouleeTrack[],
        currentId: st.current?.id ?? null,
        recentIds: played,
        prefs: session.config.music,
        elapsedSec: stats.elapsed,
      },
      { maxAnalyse: 6, enough: 2 },
    ).then(
      (r) => {
        if (my !== adaptSeq.current) return;
        if (r.added.length) {
          pool.current = [...pool.current, ...r.added];
          setExtraTracks((x) => [...x, ...r.added]);
          void engine.addTracks?.(r.added);
        }
        setAdapt(r.label);
      },
      () => undefined, // offline: keep the current pool
    );
  };
  useEffect(() => {
    if (!adapt) return;
    const id = setTimeout(() => setAdapt(null), 9000);
    return () => clearTimeout(id);
  }, [adapt]);
  const lastMode = useRef(s.mode);
  useEffect(() => {
    if (s.mode === lastMode.current) return;
    lastMode.current = s.mode;
    if (s.mode === 'recup' || s.mode === 'sprint') runAdaptive(s.mode, target?.cadence ?? null);
  });

  const done = useRef(false);
  const calibrate = () => {
    if (!goal || done.current) return;
    done.current = true;
    const strideM = calibrateStride(simulatedCalibration());
    const cadence = Math.round(targetCadenceFor(goal, strideM));
    // the target is for the coach only: the music keeps following the runner's measured pace
    setTargetCadence(engine, cadence);
    setTarget({ cadence, strideM });
    // the coach now knows the target: re-render the warnings with the number in them
    speak.current(runCoachVariants(personaFor(coachId), cadence).rhythm_warning.map((text, i) => ({ key: `rhythm_warning~${i}`, text, role: 'coach' as const })));
    runAdaptive('run', cadence);
  };
  const lastTap = useRef(0);
  const secretTap = () => {
    const t = Date.now();
    if (t - lastTap.current < 400) calibrate();
    lastTap.current = t;
  };
  useEffect(() => {
    if (calibrating && stats.elapsed >= calibSec) calibrate();
  });

  // Cadence samples (1 Hz) from this screen's own engine, for the summary chart and the track lifts.
  const samples = useRef<RunSample[]>([]);
  useEffect(() => {
    if (!engine) return;
    let t = 0;
    const id = setInterval(() => {
      const st = engine.getState();
      if (st.playing) t += 1;
      pushSample(samples.current, st, t);
    }, 1000);
    return () => clearInterval(id);
  }, [engine]);

  const finished = useRef(false);
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    engine?.stop();
    const byId = new Map([...session.tracks, ...extraTracks].map((t) => [t.id, t]));
    onFinish({
      mode: 'run',
      durationSec: stats.elapsed,
      km: stats.km,
      tracks: played.map((id) => byId.get(id)).filter((t): t is Track => !!t),
      coachName: session.coachName,
      playlistName: session.playlistName,
      targetCadence: target?.cadence ?? null,
      samples: [...samples.current],
    });
  }, [engine, extraTracks, onFinish, played, session, stats, target]);
  useEffect(() => {
    if (phases.length > 0 && phaseIndex === phases.length) finish();
  }, [finish, phases.length, phaseIndex]);

  if (error) {
    return (
      <div className="fl">
        <p>Impossible de charger la musique : {error}</p>
        <button className="pill sec" onClick={finish}>
          Retour
        </button>
      </div>
    );
  }

  const pace = targetPaceMinPerKm(goal);
  const adaptPill = adapt ? (
    <div className="radapt" role="status">
      <span className="radapt-b">Playlist adaptative</span>
      <span>{adapt}</span>
    </div>
  ) : null;
  const goalTop = goal ? (
    calibrating ? (
      // Hidden shortcut kept: double-tap the card to finish calibration now (also in the demo drawer).
      <div className="rcal" onPointerUp={secretTap}>
        <div className="rcal-h">
          <b>Calibration de ta foulée</b>
          <span className="tnum">
            {fmtTime(Math.min(stats.elapsed, calibSec))} / {fmtTime(calibSec)}
          </span>
        </div>
        <div className="rcal-bar">
          <i style={{ width: `${Math.min(100, (stats.elapsed / calibSec) * 100)}%` }} />
        </div>
        <span className="rcal-f">Cours à ton allure naturelle, je mesure ta foulée.</span>
      </div>
    ) : showDone ? (
      <div className="rcal ok">
        <div className="rcal-h">
          <b className="tnum">Cadence cible {target?.cadence} pas/min</b>
          <span className="tnum">{pace !== null ? `${fmtMinPerKm(pace)} /km` : ''}</span>
        </div>
        <span className="rcal-f">
          Foulée mesurée : {target?.strideM.toFixed(2).replace('.', ',')} m · le coach te guide vers cette cadence
        </span>
      </div>
    ) : null
  ) : null;
  const top =
    goalTop || adaptPill ? (
      <>
        {goalTop}
        {adaptPill}
      </>
    ) : null;

  return (
    <Lecteur
      engine={engine}
      interval={phase && (
        <section className="rinterval" aria-label="Programme de course">
          <div className="rinterval-head">
            <strong role="status">
              {RUN_PHASE_LABELS[phase.kind]}
              {phase.round && <small>Bloc {phase.round.group} · Rép. {phase.round.repeat}/{phase.round.total}</small>}
              {phase.speedKmh !== undefined && (
                <small>Cible · {fmtTime(Math.round(3600 / phase.speedKmh))} /km</small>
              )}
            </strong>
            <span className="tnum" role={phase.unit === 'time' ? 'timer' : undefined}>
              {formatBlockAmount(phase.unit, phase.amount - completedAmount)}
            </span>
          </div>
          <progress max={phase.amount} value={completedAmount} aria-label="Progression de la phase" />
          <small>{nextPhase ? `Ensuite · ${RUN_PHASE_LABELS[nextPhase.kind]} · ${formatBlockAmount(nextPhase.unit, nextPhase.amount)}` : 'Dernière phase'}</small>
        </section>
      )}
      top={top}
      targetCadence={target?.cadence ?? null}
      onFinish={finish}
      subtitle={`${session.coachName} · ${session.playlistName}`}
      coachName={session.coachName}
      coachAvatar={coachEmoji(session.config.coachPrompt ? CUSTOM_COACH : session.config.coachId)}
      noCoach={session.voiceUrl === null}
      goal={goal}
      stats={stats}
      demo={
        calibrating ? (
          <button className="pill ghost" onClick={calibrate}>
            Calibrer (démo)
          </button>
        ) : null
      }
    />
  );
}
