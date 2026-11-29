import { describe, expect, it } from 'vitest';
import { classifyRunLine, RunVoicePolicy, RUN_MIN_GAP_SEC } from './policy';

describe('run talk policy', () => {
  it('never talks about the artist or the track, nor on a same-pace track change', () => {
    const p = new RunVoicePolicy();
    expect(p.allow('dj@3135556', 'artist', 100)).toBe(false);
    expect(p.allow('artist_km5', 'artist', 200)).toBe(false);
    expect(p.allow('friend_cheer', 'friend', 300)).toBe(false);
    // same-pace transition: the engine plays `steady`; praise when back on the beat
    expect(p.allow('steady', 'coach', 400)).toBe(false);
    expect(p.allow('back_on_beat', 'coach', 500)).toBe(false);
  });

  it('talks on a pace change: programmed phase switch and runner speeding up / slowing down', () => {
    const p = new RunVoicePolicy();
    expect(p.allow('recup_start', 'coach', 100)).toBe(true);
    expect(p.allow('recup_end', 'coach', 200)).toBe(true);
    expect(p.allow('run_target_cadence_170', 'coach', 300)).toBe(true);
    expect(p.allow('speeding_beat', 'coach', 400)).toBe(true);
    expect(p.allow('slowing_beat', 'coach', 500)).toBe(true);
    expect(p.allow('rhythm_warning', 'coach', 600)).toBe(true);
    expect(classifyRunLine('pace_up', 'coach')).toBe('drift');
    expect(classifyRunLine('rhythm_warning_fast~2', 'coach')).toBe('drift');
    expect(classifyRunLine('rhythm_warning_slow', 'coach')).toBe('drift');
    expect(classifyRunLine('run_target_cadence_172~1', 'coach')).toBe('phase');
  });

  it('announces every km, even right after another line', () => {
    const p = new RunVoicePolicy();
    expect(p.allow('recup_start', 'coach', 100)).toBe(true);
    for (let n = 1; n <= 5; n++) expect(p.allow(`km_${n}`, 'coach', 100 + n)).toBe(true);
  });

  it('keeps a quiet period between lines (km and countdown excepted)', () => {
    const p = new RunVoicePolicy();
    expect(p.allow('km_1', 'coach', 100)).toBe(true);
    expect(p.allow('rhythm_warning', 'coach', 100 + RUN_MIN_GAP_SEC - 1)).toBe(false);
    expect(p.allow('countdown_go', 'countdown', 105)).toBe(true);
    expect(p.allow('countdown_3', 'countdown', 106)).toBe(true);
    expect(p.allow('rhythm_warning', 'coach', 100 + RUN_MIN_GAP_SEC)).toBe(true);
    expect(p.allow('speeding_beat', 'coach', 100 + RUN_MIN_GAP_SEC + 10)).toBe(false);
    // a target cadence spammed by the slider is said once
    expect(p.allow('run_target_cadence_165', 'coach', 300)).toBe(true);
    expect(p.allow('run_target_cadence_175', 'coach', 302)).toBe(false);
    expect(p.allow('run_target_cadence_175', 'coach', 310)).toBe(true);
  });

  it('welcome and the start target line both play', () => {
    const p = new RunVoicePolicy();
    expect(p.allow('welcome', 'coach', 1)).toBe(true);
    expect(p.allow('run_target_cadence_170', 'coach', 3)).toBe(true);
    p.reset();
    expect(p.allow('rhythm_warning', 'coach', 4)).toBe(true);
  });
});
