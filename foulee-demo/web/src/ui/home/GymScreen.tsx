// Gym / Hyrox session: lane 3's GymSession, timed for the summary.
import { useState } from 'react';
import { GymSession } from '../../gym';
import type { Session } from './Entry';
import type { SummaryData } from './RunScreen';

export function GymScreen({ session, onFinish }: { session: Session; onFinish: (d: SummaryData) => void }) {
  const [startedAt] = useState(() => performance.now());
  return (
    <GymSession
      config={session.config}
      tracks={session.tracks}
      voiceUrl={session.voiceUrl}
      onExit={() =>
        onFinish({
          mode: 'gym',
          durationSec: (performance.now() - startedAt) / 1000,
          tracks: session.tracks,
          coachName: session.coachName,
          playlistName: session.playlistName,
        })
      }
    />
  );
}
