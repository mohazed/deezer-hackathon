import { describe, expect, it } from 'vitest';
import { poseFor } from './exercisePose';

describe('poseFor', () => {
  it.each([
    ['Développé couché', 'bench'],
    ['Développé militaire', 'press'],
    ['Tirage vertical', 'pullup'],
    ['Tirage horizontal', 'row'],
    ['Leg curl', 'deadlift'],
    ['Curl marteau', 'curl'],
    ['Leg extension', 'squat'],
    ['Extension triceps poulie', 'dips'],
    ['Crunch', 'plank'],
    ['Run', 'run'],
    ['Exercice inventé', 'curl'],
  ])('%s → %s', (name, pose) => expect(poseFor(name)).toBe(pose));
});
