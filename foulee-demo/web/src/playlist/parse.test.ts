import { describe, expect, it } from 'vitest';
import { isEmptyPrefs, localParseMusicPrompt, MUSIC_OPTIONS, sanitizePrefs } from './parse';

describe('localParseMusicPrompt', () => {
  it('R&B hip-hop années 2000', () => {
    const p = localParseMusicPrompt('R&B hip-hop années 2000');
    expect(p.genres).toEqual(['rap-us', 'rnb']);
    expect(p.eras).toEqual(['2000s']);
    expect(p.prompt).toBe('R&B hip-hop années 2000');
  });
  it('du rap US qui motive', () => {
    const p = localParseMusicPrompt('du rap US qui motive');
    expect(p.genres).toEqual(['rap-us']);
    expect(p.moods).toEqual(['motivation']);
  });
  it('un truc calme', () => {
    const p = localParseMusicPrompt('un truc calme');
    expect(p.genres).toEqual([]);
    expect(p.moods).toEqual(['detente']);
  });
  it('english + accents + punctuation', () => {
    expect(localParseMusicPrompt('Some chill RnB from the 90s').genres).toEqual(['rnb']);
    expect(localParseMusicPrompt('Some chill RnB from the 90s').eras).toEqual(['90s']);
    expect(localParseMusicPrompt('Some chill RnB from the 90s').moods).toEqual(['detente']);
    expect(localParseMusicPrompt("de l'électro qui envoie, pour danser").genres).toEqual(['electro']);
    expect(localParseMusicPrompt("de l'électro qui envoie, pour danser").moods).toEqual(['energie', 'fun']);
    expect(localParseMusicPrompt('les tubes pop des années 2010').eras).toEqual(['2010s']);
    expect(localParseMusicPrompt('du rock old school').eras).toEqual(['90s']);
  });
  it('hip-hop is not pop', () => {
    expect(localParseMusicPrompt('hip-hop').genres).toEqual(['rap-us']);
  });
  it('nonsense → empty', () => {
    expect(isEmptyPrefs(localParseMusicPrompt('bonjour'))).toBe(true);
  });
});

describe('sanitizePrefs', () => {
  it('keeps known ids only', () => {
    expect(sanitizePrefs({ genres: ['RNB', 'jazz'], eras: ['2000s'], moods: ['fun', 'x'] }, 'q')).toEqual({
      prompt: 'q',
      genres: ['rnb'],
      eras: ['2000s'],
      moods: ['fun'],
    });
    expect(sanitizePrefs('nope')).toBeNull();
    expect(sanitizePrefs({})).toBeNull();
  });
  it('MUSIC_OPTIONS have French labels', () => {
    expect(MUSIC_OPTIONS.genres.map((g) => g.id)).toEqual(['rap-us', 'rap-fr', 'rnb', 'pop', 'electro', 'rock']);
    expect(MUSIC_OPTIONS.moods.find((m) => m.id === 'detente')?.label).toBe('Détente');
  });
});
