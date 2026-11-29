// Foulée app shell: plain React state navigation (CONTRACT.md Revision 3, lane 1).
// Home → Workout setup → Music & coach → Run or Gym → Summary.
import { useEffect, useLayoutEffect, useState } from 'react';
import { useEngine } from './ui/hooks';
import { Lecteur } from './ui/Lecteur';
import { Home } from './ui/home/Home';
import { PlaylistScreen } from './ui/home/PlaylistScreen';
import type { Mix } from './playlist';
import { DEFAULT_DRAFT, Entry, WorkoutSetup, type EntryDraft, type Session } from './ui/home/Entry';
import { CoachSettings } from './ui/home/CoachSettings';
import { RunScreen, type SummaryData } from './ui/home/RunScreen';
import { useRunRecorder, type RunSample, type SessionSummary } from './stats';
import { GymScreen } from './ui/home/GymScreen';
import { Summary } from './ui/home/Summary';
import { loadCoachPrefs, NO_COACH, saveCoachPrefs, type CoachPrefs } from './ui/home/logic';
import { refreshDeezerSession } from './deezer/fullTracks';
import './ui/foulee.css';
import './ui/home/home.css';
import './ui/natif.css';

// Deezer account state (full tracks): read once at start; the OAuth callback lands on /?deezer=connected.
void refreshDeezerSession().then(() => {
  if (location.search.includes('deezer=connected')) history.replaceState(null, '', location.pathname);
});

type Screen =
  | { name: 'home' }
  | { name: 'playlist'; mix: Mix }
  | { name: 'entry' }
  | { name: 'music' }
  | { name: 'coaches'; back?: 'home' | 'music' }
  | { name: 'run'; session: Session }
  | { name: 'gym'; session: Session }
  | { name: 'summary'; data: SessionSummary };

function LegacyLecteur() {
  const { engine, error } = useEngine();
  if (error) {
    return (
      <div className="fl">
        <p>Impossible de charger la musique : {error}</p>
      </div>
    );
  }
  return <Lecteur engine={engine} />;
}

export default function App() {
  const [screen, setScreenRaw] = useState<Screen>(() => {
    const h = typeof location !== 'undefined' ? location.hash : '';
    return h === '#entry' ? { name: 'entry' } : h === '#coachs' ? { name: 'coaches' } : { name: 'home' };
  });
  const [draft, setDraft] = useState<EntryDraft>(DEFAULT_DRAFT);
  const [coachPrefs, setCoachPrefs] = useState<CoachPrefs>(() => loadCoachPrefs(NO_COACH));
  useEffect(() => saveCoachPrefs(coachPrefs), [coachPrefs]);
  // Cadence samples for the run summary (RunScreen keeps its engine private; see stats/recorder.ts).
  const recorded = useRunRecorder(screen.name === 'run');
  const finishRun = (data: SummaryData) => {
    const own = (data as SummaryData & { samples?: RunSample[] }).samples;
    setScreen({ name: 'summary', data: { ...data, samples: own?.length ? own : [...recorded.current] } });
  };

  const setScreen = (s: Screen) => {
    setScreenRaw(s);
    window.scrollTo(0, 0);
  };
  // Scroll again once the new screen has rendered: on a phone the old scroll offset can survive the swap
  // and leave the top of the screen unreachable.
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [screen]);
  if (typeof location !== 'undefined' && location.hash === '#lecteur') return <LegacyLecteur />;

  switch (screen.name) {
    case 'home':
      return (
        <Home
          onFoulee={() => {
            setDraft((d) => ({ ...d, mix: null }));
            setScreen({ name: 'entry' });
          }}
          onMix={(mix) => setScreen({ name: 'playlist', mix })}
          onSettings={() => setScreen({ name: 'coaches', back: 'home' })}
        />
      );
    case 'playlist': {
      // The session draws its tracks from this mix only (Entry: mixPool), the engine still picks by BPM in it.
      // `mix` is the playlist as the user edited it (removed tracks out, their order first).
      const start = (mode: 'run' | 'gym', mix: Mix) => {
        setDraft((d) => ({ ...d, mode, mix, prefs: mix.prefs, reply: null, extra: [], imported: null }));
        setScreen({ name: 'entry' });
      };
      return (
        <PlaylistScreen
          mix={screen.mix}
          onBack={() => setScreen({ name: 'home' })}
          onRun={(m) => start('run', m)}
          onGym={(m) => start('gym', m)}
        />
      );
    }
    case 'entry':
      return (
        <WorkoutSetup
          draft={draft}
          onDraft={setDraft}
          onBack={() => setScreen({ name: 'home' })}
          onContinue={() => setScreen({ name: 'music' })}
        />
      );
    case 'music':
      return (
        <Entry
          draft={draft}
          onDraft={setDraft}
          coachPrefs={coachPrefs}
          onCoachPrefs={setCoachPrefs}
          onBack={() => setScreen({ name: 'entry' })}
          onSettings={() => setScreen({ name: 'coaches' })}
          onStart={(session) => setScreen({ name: session.config.mode === 'gym' ? 'gym' : 'run', session })}
        />
      );
    case 'coaches':
      return <CoachSettings coachPrefs={coachPrefs} onCoachPrefs={setCoachPrefs} onBack={() => setScreen({ name: screen.back ?? 'music' })} />;
    case 'run':
      return <RunScreen session={screen.session} onFinish={finishRun} />;
    case 'gym':
      return <GymScreen session={screen.session} onFinish={(data) => setScreen({ name: 'summary', data })} />;
    case 'summary':
      return (
        <Summary
          data={screen.data}
          onHome={() => setScreen({ name: 'home' })}
          onAgain={() => setScreen({ name: 'entry' })}
        />
      );
  }
}
