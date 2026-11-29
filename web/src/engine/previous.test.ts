import { describe, expect, it } from 'vitest';
import { PREVIOUS_RESTART_SEC, previousAction, rewindHistory } from './previous';

describe('previousAction', () => {
  it('restarts the current track once it has played a few seconds', () => {
    expect(previousAction(PREVIOUS_RESTART_SEC + 0.5, [1, 2, 3], 3)).toEqual({ kind: 'restart' });
  });
  it('goes back to the track before in the first seconds', () => {
    expect(previousAction(1, [1, 2, 3], 3)).toEqual({ kind: 'previous', id: 2 });
  });
  it('restarts when there is nothing before', () => {
    expect(previousAction(0.5, [3], 3)).toEqual({ kind: 'restart' });
    expect(previousAction(0.5, [], 3)).toEqual({ kind: 'restart' });
  });
  it('skips repeats of the current track', () => {
    expect(previousAction(1, [1, 3, 3], 3)).toEqual({ kind: 'previous', id: 1 });
  });
  it('works when the history does not end on the current track yet', () => {
    expect(previousAction(1, [1, 2], 3)).toEqual({ kind: 'previous', id: 2 });
  });
});

describe('rewindHistory', () => {
  it('drops the current track and the target so the next press keeps walking back', () => {
    const h = rewindHistory([1, 2, 3], 3, 2);
    expect(h).toEqual([1]);
    // the player lands on 2 and pushes it: the next "previous" goes to 1
    expect(previousAction(0.5, [...h, 2], 2)).toEqual({ kind: 'previous', id: 1 });
  });
});
