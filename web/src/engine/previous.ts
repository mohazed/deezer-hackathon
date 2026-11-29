// "Previous" button, Deezer style (pure, unit-tested in previous.test.ts): past the first few seconds it
// restarts the current track, otherwise it goes back to the track played before it.

/** Seconds into a track after which "previous" restarts it instead of going back. */
export const PREVIOUS_RESTART_SEC = 3;

export type PreviousAction = { kind: 'restart' } | { kind: 'previous'; id: number };

/**
 * @param elapsedSec seconds since the current track started
 * @param history ids played, oldest first; the last one is the current track
 */
export function previousAction(elapsedSec: number, history: readonly number[], currentId: number): PreviousAction {
  if (elapsedSec > PREVIOUS_RESTART_SEC) return { kind: 'restart' };
  const end = history[history.length - 1] === currentId ? history.length - 1 : history.length;
  for (let i = end - 1; i >= 0; i--) {
    if (history[i] !== currentId) return { kind: 'previous', id: history[i] };
  }
  return { kind: 'restart' };
}

/**
 * History after going back to `id`: drops the current track and `id` itself (the player pushes `id` again
 * when it lands), so pressing "previous" again keeps walking back instead of bouncing between two tracks.
 */
export function rewindHistory(history: readonly number[], currentId: number, id: number): number[] {
  const out = [...history];
  if (out[out.length - 1] === currentId) out.pop();
  const at = out.lastIndexOf(id);
  return at >= 0 ? out.slice(0, at) : out;
}
