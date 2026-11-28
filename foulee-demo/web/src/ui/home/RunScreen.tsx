// Run session: the Lecteur on a per-session engine, plus stride calibration when a run goal is set.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '../../engine';
import { calibrateStride, simulatedCalibration, targetCadenceFor } from '../../playlist';
import { Lecteur } from '../Lecteur';
import { setTargetCadence, useEngine, useEngineState, useRunStats } from '../hooks';
import { fmtTime } from '../format';
import type { Session } from './Entry';
import { CALIBRATION_SEC, addOnce, fmtMinPerKm, targetPaceMinPerKm } from './logic';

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
  const stats = useRunStats(s.playing, s.pace);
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
    const byId = new Map(session.tracks.map((t) => [t.id, t]));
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
  const top = goal ? (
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
