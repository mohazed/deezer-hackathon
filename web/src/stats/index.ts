// Session stats for the summary screen (lane D).
import type { Track } from '../engine/types';
import type { GymSummary } from './gym';
import type { RunSample } from './run';

export * from './run';
export * from './gym';
export * from './adapters';
export { pushSample, useRunRecorder, MAX_SAMPLES } from './recorder';

/** What the Summary screen shows: lane A's SummaryData fields plus recorded run samples / gym stats. */
export interface SessionSummary {
  mode: 'run' | 'gym';
  durationSec: number;
  km?: number;
  tracks: Track[];
  coachName: string;
  playlistName: string;
  targetCadence?: number | null;
  /** Run: 1 Hz cadence samples (empty when not recorded). */
  samples?: RunSample[];
  /** Gym: normalised GymSession stats. */
  gym?: GymSummary;
}
