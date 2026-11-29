// One shared <audio> for 30 s previews (playlist page, home mini-player): tap a track to hear its hook.
import { useEffect, useRef, useState } from 'react';
import type { Track } from '../../engine';

const BASE = import.meta.env.BASE_URL ?? '/';
const fileUrl = (f: string) => (/^(https?:|blob:|data:|\/)/.test(f) ? f : BASE + f);

/** One shared <audio> for previews: tap a track to hear its hook, tap again to stop. */
export function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<number | null>(null);
  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [],
  );
  const toggle = (t: Track) => {
    if (!audio.current) {
      audio.current = new Audio();
      audio.current.addEventListener('ended', () => setPlaying(null));
    }
    const a = audio.current;
    if (playing === t.id) {
      a.pause();
      setPlaying(null);
      return;
    }
    a.src = fileUrl(t.file);
    const seek = () => {
      try {
        a.currentTime = Math.max(0, Math.min(t.hookStart || 0, (t.duration || 30) - 12));
      } catch {
        /* not seekable yet */
      }
    };
    if (a.readyState >= 1) seek();
    else a.addEventListener('loadedmetadata', seek, { once: true });
    void a.play().catch(() => setPlaying(null));
    setPlaying(t.id);
  };
  const stop = () => {
    audio.current?.pause();
    setPlaying(null);
  };
  return { playing, toggle, stop };
}

