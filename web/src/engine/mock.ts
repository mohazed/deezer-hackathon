// Realistic static state for UI work without audio.
import type { EngineState, Track } from './types';

function grid(bpm: number, first: number, len = 30) {
  const p = 60 / bpm;
  const beats: number[] = [];
  for (let t = first; t < len; t += p) beats.push(+t.toFixed(3));
  return { beats, downbeats: beats.filter((_, i) => i % 4 === 0) };
}

// Placeholder covers (inline SVG) so the UI never shows a broken image.
function cover(hue: number, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="250" height="250"><rect width="250" height="250" fill="hsl(${hue},65%,40%)"/><text x="125" y="140" font-family="sans-serif" font-size="40" font-weight="700" fill="white" text-anchor="middle">${label}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

const loseYourself: Track = {
  id: 1109731,
  title: 'Lose Yourself',
  artist: 'Eminem',
  cover: cover(20, 'LY'),
  file: 'audio/tracks/1109731.mp3',
  duration: 30,
  bpm: 86.1,
  ...grid(86.1, 0.41),
  hookStart: 12.25,
  energy: 0.72,
  calm: false,
  stepsPerBeat: 2,
  genre: 'rap-us',
  era: '2000s',
  moods: ['motivation', 'focus'],
};

const nextTrack: Track = {
  id: 3135556,
  title: 'Juicy',
  artist: 'The Notorious B.I.G.',
  cover: cover(200, 'JC'),
  file: 'audio/tracks/3135556.mp3',
  duration: 30,
  bpm: 88.4,
  ...grid(88.4, 0.18),
  hookStart: 11.04,
  energy: 0.58,
  calm: false,
  stepsPerBeat: 2,
  genre: 'rap-us',
  era: '90s',
  moods: ['motivation'],
};

export const mockState: EngineState = {
  playing: true,
  pace: 172,
  mode: 'run',
  current: loseYourself,
  next: nextTrack,
  trackBpm: 86.1,
  matchRatio: 172 / (86.1 * 2),
  positionSec: 14.6,
  voice: null,
  ducking: false,
  rhythmWarning: false,
  stepsPerBeat: 2,
  transition: 'none',
  targetCadence: 174,
  countdown: null,
  paused: false,
  events: [
    { t: 0.1, type: 'start', label: 'Start — 168 spm' },
    { t: 0.1, type: 'track_change', label: 'Track: Still D.R.E. — 84 BPM' },
    { t: 2.9, type: 'voice', label: 'Coach: “Let\'s go! I\'m locking the beat to your steps.”' },
    { t: 31.4, type: 'pace_change', label: 'Walkman ↑ speeding to 86 BPM' },
    { t: 33.2, type: 'track_change', label: 'Track: Lose Yourself — 86 BPM' },
    { t: 33.2, type: 'voice', label: 'Coach: “Oh, you want it faster? Speeding it up!”' },
  ],
};
