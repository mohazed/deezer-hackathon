// Standalone harness for lane 3 (open /src/gym/dev.html on the dev server). Not used by the app.
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Track } from '../engine/types';
import type { GymProgram, SessionConfig } from '../session/types';
import { DEFAULT_GYM_PROGRAM, GymSession, GymSetup, type GymStats } from './index';

function Harness() {
  const [program, setProgram] = useState<GymProgram>({ ...DEFAULT_GYM_PROGRAM, exercises: 2, setsPerExercise: 2, restBetweenSetsSec: 30 });
  const [tracks, setTracks] = useState<Track[]>([]);
  const [started, setStarted] = useState(false);
  const [stats, setStats] = useState<GymStats | null>(null);
  useEffect(() => {
    fetch('/catalog.json')
      .then((r) => r.json())
      .then((c) => setTracks(c.tracks));
  }, []);
  const config: SessionConfig = { music: { genres: [], eras: [], moods: [] }, coachId: 'hype-us', mode: 'gym', gym: program, playlist: tracks.map((t) => t.id) };
  if (started) return <GymSession config={config} tracks={tracks} voiceUrl="/audio/coaches/hype-us/voice.json" onExit={(st) => {
          setStats(st ?? null);
          setStarted(false);
        }}
      />;
  return (
    <div style={{ padding: 16, maxWidth: 480, margin: '0 auto', color: '#fff', fontFamily: 'system-ui' }}>
      <h2>Programmer la séance</h2>
      {stats && <pre id="gym-stats" style={{ fontSize: 11, whiteSpace: 'pre-wrap' }}>{JSON.stringify(stats)}</pre>}
      <GymSetup value={program} onChange={setProgram} />
      <button style={{ marginTop: 16, width: '100%', minHeight: 56, fontSize: 18 }} disabled={!tracks.length} onClick={() => setStarted(true)}>
        Lancer ({tracks.length} morceaux)
      </button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
