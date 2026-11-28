// Gym / Hyrox session: lane C's GymSession, timed for the summary. onExit(stats?) is read tolerantly
// (stats/gym.ts normalizeGymStats) so it works with or without lane C's stats payload.
import { useState } from 'react';
import { DEFAULT_GYM_PROGRAM, GymSession, resolvePlan } from '../../gym';

import { normalizeGymStats, type SessionSummary } from '../../stats';
import type { Session } from './Entry';

export function GymScreen({ session, onFinish }: { session: Session; onFinish: (d: SessionSummary) => void }) {
  const [startedAt] = useState(() => performance.now());
  const program = session.config.gym ?? DEFAULT_GYM_PROGRAM;
  const onExit = (stats?: unknown) => {
    const gym = normalizeGymStats(stats, resolvePlan(program), program.style, session.tracks);
    onFinish({
      mode: 'gym',
      durationSec: gym.durationSec ?? (performance.now() - startedAt) / 1000,
      tracks: gym.tracksPlayed.length ? gym.tracksPlayed : session.tracks,
      coachName: session.coachName,
      playlistName: session.playlistName,
      gym,
    });
  };
  return <GymSession config={session.config} tracks={session.tracks} voiceUrl={session.voiceUrl} onExit={onExit} />;
}
