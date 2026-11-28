import { describe, expect, it } from 'vitest';
import { addOnce, fmtMinPerKm, normOptions, playlistName, resolveVoiceFile, targetPaceMinPerKm, toggle } from './logic';

describe('home logic', () => {
  it('normalises option lists', () => {
    expect(normOptions(['rnb'])).toEqual([{ id: 'rnb', label: 'rnb' }]);
    expect(normOptions([{ id: 'rap-us', label: 'Rap US' }, null])).toEqual([{ id: 'rap-us', label: 'Rap US' }]);
    expect(normOptions(undefined)).toEqual([]);
  });
  it('toggles', () => {
    expect(toggle(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggle(['a', 'b'], 'a')).toEqual(['b']);
  });
  it('computes target pace', () => {
    expect(targetPaceMinPerKm({ distanceKm: 10, targetMin: 50 })).toBe(5);
    expect(targetPaceMinPerKm({ distanceKm: 0, targetMin: 50 })).toBeNull();
    expect(targetPaceMinPerKm(null)).toBeNull();
    expect(fmtMinPerKm(5.25)).toBe('5:15');
    expect(fmtMinPerKm(4.999)).toBe('5:00');
  });
  it('names playlists', () => {
    expect(playlistName({ genres: ['rnb'], eras: ['2000s'], moods: [] }, { rnb: 'R&B' })).toBe('Cadence · R&B · 2000s');
    expect(playlistName({ genres: [], eras: [], moods: [] })).toBe('Cadence · Mix du moment');
  });
  it('resolves voice files', () => {
    expect(resolveVoiceFile('/audio/coaches/zen/voice.json', 'audio/coaches/zen/welcome.mp3')).toBe('/audio/coaches/zen/welcome.mp3');
    expect(resolveVoiceFile('/audio/coaches/zen/voice.json', 'welcome.mp3')).toBe('/audio/coaches/zen/welcome.mp3');
    expect(resolveVoiceFile('/x/voice.json', '/a.mp3')).toBe('/a.mp3');
    expect(resolveVoiceFile('/x/voice.json', 'https://h/a.mp3')).toBe('https://h/a.mp3');
  });
  it('adds once', () => {
    expect(addOnce([1], 1)).toEqual([1]);
    expect(addOnce([1], 2)).toEqual([1, 2]);
    expect(addOnce([1], null)).toEqual([1]);
  });
});

import { CUSTOM_COACH, coachColor, coachInitials, musicSummary, parseCoachPrefs, snapIndex } from './logic';

describe('coach helpers', () => {
  it('initials and colours', () => {
    expect(coachInitials('grande-soeur', 'La grande sœur')).toBe('GS');
    expect(coachInitials('x', 'Le coach nocturne')).toBe('CN');
    expect(coachInitials('y', 'Zorro')).toBe('ZO');
    expect(coachColor('sergent')).toBe('#3E6B4F');
    expect(coachColor('unknown')).toMatch(/^#/);
  });
  it('parses saved coach prefs', () => {
    expect(parseCoachPrefs(null, 'hype-us')).toEqual({ coachId: 'hype-us', prompts: {} });
    expect(parseCoachPrefs('{bad', 'hype-us').coachId).toBe('hype-us');
    expect(parseCoachPrefs(JSON.stringify({ coachId: 'zen', prompts: { zen: 'calme', x: '' } }), 'hype-us')).toEqual({
      coachId: 'zen',
      prompts: { zen: 'calme' },
    });
    expect(parseCoachPrefs(JSON.stringify({ coachId: CUSTOM_COACH, prompts: {} }), 'hype-us').coachId).toBe('hype-us');
  });
  it('snaps and summarises', () => {
    expect(snapIndex(0, 242, 10)).toBe(0);
    expect(snapIndex(250, 242, 10)).toBe(1);
    expect(snapIndex(99999, 242, 10)).toBe(9);
    expect(musicSummary({ genres: ['rnb'], eras: ['2000s'], moods: [] }, { rnb: 'R&B', '2000s': 'Années 2000' })).toBe('R&B, Années 2000');
    expect(musicSummary({ genres: [], eras: [], moods: [] })).toBe('Mix du moment');
  });
});
