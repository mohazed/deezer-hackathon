import { describe, expect, it } from 'vitest';
import { hookPosition } from './fullTracks';

describe('hookPosition', () => {
  it('lands on the first chorus area, within 25–80 s', () => {
    expect(hookPosition(200)).toBe(56);
    expect(hookPosition(60)).toBe(25);
    expect(hookPosition(400)).toBe(80);
    expect(hookPosition(0)).toBe(30);
  });
});
