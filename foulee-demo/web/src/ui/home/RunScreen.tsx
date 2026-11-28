// Run session: the Lecteur on a per-session engine, plus stride calibration when a run goal is set.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '../../engine';
import {
  adaptiveNext,
  calibrateStride,
  simulatedCalibration,
  targetCadenceFor,
  type AdaptiveMode,
  type FouleeTrack,
} from '../../playlist';
import { Lecteur } from '../Lecteur';
import { setTargetCadence, useEngine, useEngineState, useRunStats } from '../hooks';
import { fmtTime } from '../format';
import type { Session } from './Entry';
import { CALIBRATION_SEC, addOnce, fmtMinPerKm, targetPaceMinPerKm } from './logic';
import { djRunLine, personaFor, renderScript, runCoachVariants, runScript, type ScriptLine } from '../../script';

export interface SummaryData {
  mode: 'run' | 'gym';
  durationSec: number;
  km?: number;
  tracks: Track[];
  coachName: string;
  playlistName: string;
  targetCadence?: number | null;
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

export function RunScreen({ session, onFinish }: { session: Session; onFinish: (d: SummaryData) => void }) {
  const goal = session.config.run ?? null;
  const opts = useMemo(
    () => ({ trackIds: session.config.playlist, voiceUrl: session.voiceUrl, targetCadence: null }),
    [session],
  );
  const { engine, error } = useEngine(opts);
  const s = useEngineState(engine);
  // mockState reports playing: true while the engine loads: only count time once the real engine plays.
  const stats = useRunStats(!!engine && s.playing, s.pace);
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

  // Session script (coach + DJ): rendered with Gradium in the background as soon as the engine is up.
  // Lines arrive one by one and replace the coach's generic ones (offline: the generic ones stay).
  const coachId = session.config.coachId;
  const speak = useRef<(lines: ScriptLine[]) => void>(() => {});
  useEffect(() => {
    if (!engine?.addLines) return;
    const ctl = new AbortController();
    speak.current = (lines) => void renderScript(lines, coachId, (l) => engine.addLines?.([l]), { signal: ctl.signal });
    speak.current(runScript(coachId, session.tracks, goal, null));
    return () => ctl.abort();
  }, [engine, coachId, session.tracks, goal]);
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
          const p = personaFor(coachId);
          speak.current(r.added.map((t) => ({ key: `dj@${t.id}`, text: djRunLine(p, t), role: 'artist' as const })));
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
    setTargetCadence(engine, cadence);
    // Simulated runner: settle on the target so the engine doesn't fire a mismatch warning straight away.
    engine?.setPace(cadence);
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

  const finish = () => {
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
    });
  };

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
          Foulée mesurée : {target?.strideM.toFixed(2).replace('.', ',')} m · la musique suit cette cadence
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
      top={top}
      targetCadence={target?.cadence ?? null}
      onFinish={finish}
      subtitle={`${session.coachName} · ${session.playlistName}`}
      coachName={session.coachName}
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
