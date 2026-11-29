// Audio unlock for the gym session. iOS only lets a page start audio inside a user gesture, and only routes the
// earbud Play button to a page that is already "playing". A silent looping <audio> started on the first tap
// (the "Lancer" button, opening the session, any tap on it) keeps the page the now-playing app, also while the
// music is paused, so earbud Play works for the very first Go and for Reprendre.

let keeper: HTMLAudioElement | null = null;
let keeperUrl: string | null = null;

/** 2 s of 8 kHz mono 16-bit silence as a WAV blob URL. */
function silentWavUrl(): string {
  const rate = 8000;
  const samples = rate * 2;
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const str = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

function getKeeper(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!keeper) {
    try {
      keeperUrl = silentWavUrl();
      keeper = new Audio(keeperUrl);
      keeper.loop = true;
      keeper.volume = 0.01;
      keeper.setAttribute('playsinline', '');
    } catch {
      keeper = null;
    }
  }
  return keeper;
}

/**
 * Call synchronously inside a user gesture (tap). Starts the silent loop; safe to call many times.
 * Lane 1 may call it from the "Lancer la séance" click so the session is unlocked before it even mounts.
 */
export function primeGymAudio(): void {
  const k = getKeeper();
  if (!k || !k.paused) return;
  void k.play().catch(() => {});
}

export function keeperPlaying(): boolean {
  return !!keeper && !keeper.paused;
}

/** Stops the silent loop (session left). */
export function releaseGymAudio(): void {
  if (keeper) keeper.pause();
}
