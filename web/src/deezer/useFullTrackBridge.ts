// Makes the Deezer SDK follow a session's engine: same track id, play/pause, lower volume while the coach
// talks. The engine keeps choosing tracks from the analysed previews; its own audio is muted meanwhile.
import { useEffect, useRef, useState } from 'react';
import {
  getFullTrackStatus,
  onFullTrackStatus,
  pauseFullTrack,
  playFullTrack,
  prepareFullTracks,
  resumeFullTrack,
  setFullTrackVolume,
  stopFullTrack,
  type FullTrackStatus,
} from './fullTracks';

export interface BridgeSource {
  /** Deezer id of the track the session is playing (null = nothing). */
  trackId: number | null;
  playing: boolean;
  /** coach/DJ speaking: music goes down */
  ducking: boolean;
  /** Where to start the full song: 'hook' (its best-known part, default) or a position (s). */
  startFor?: (trackId: number) => number | 'hook';
}

export function useFullTrackStatus(): FullTrackStatus {
  const [s, setS] = useState<FullTrackStatus>(getFullTrackStatus());
  useEffect(() => onFullTrackStatus(setS), []);
  return s;
}

/**
 * Returns true while full tracks are actually playing (the caller mutes its preview audio then).
 * Falls back (returns false) as soon as the SDK fails, so the previews take over.
 */
export function useFullTrackBridge(src: BridgeSource, enabled = true): boolean {
  const status = useFullTrackStatus();
  const [active, setActive] = useState(false);
  const failed = useRef(false);
  const want = enabled && status === 'ready' && !failed.current;

  // prepare the player once (the session start was a user gesture)
  useEffect(() => {
    if (!want) {
      setActive(false);
      return;
    }
    let alive = true;
    prepareFullTracks().then((ok) => {
      if (!alive) return;
      if (!ok) failed.current = true;
      setActive(ok);
    });
    return () => {
      alive = false;
    };
  }, [want]);

  // follow the track
  const lastId = useRef<number | null>(null);
  useEffect(() => {
    if (!active || src.trackId == null) return;
    if (lastId.current === src.trackId) return;
    lastId.current = src.trackId;
    const id = src.trackId;
    void playFullTrack(id, src.startFor?.(id) ?? 'hook').then((ok) => {
      if (!ok) {
        failed.current = true;
        setActive(false);
      }
    });
  }, [active, src.trackId, src]);

  // play / pause
  useEffect(() => {
    if (!active || lastId.current == null) return;
    if (src.playing) resumeFullTrack();
    else pauseFullTrack();
  }, [active, src.playing]);

  // duck under the voice
  useEffect(() => {
    if (!active) return;
    setFullTrackVolume(src.ducking ? 0.3 : 1);
  }, [active, src.ducking]);

  // stop when leaving the session
  useEffect(
    () => () => {
      stopFullTrack();
      lastId.current = null;
    },
    [],
  );

  return active;
}
