// __tests__/shared/progressionBands.test.ts
// Q37 - PROGRESSION BANDS: every catalog lift has an origin and a cap from
// one classifier. The counts are PINNED: a catalog regeneration or a rule
// tweak that shifts them fails here (and `bun run bands:check` on the doc).

import { describe, expect, it } from 'vitest';
import {
  BAND_OVERRIDES,
  BAND_TABLE,
  PROGRESSION_BANDS,
  PROGRESSION_BAND_COUNTS,
  SYSTEM_EXERCISES,
  progressionBandFor,
} from '../../shared/exercises';

const isCardio = (e: (typeof SYSTEM_EXERCISES)[number]) =>
  e.modality === 'cardio' || e.exerciseType === 'cardio';

describe('Q37 - progression bands for every lift', () => {
  it('every non-cardio catalog lift gets a band; cardio gets none', () => {
    const strength = SYSTEM_EXERCISES.filter((e) => !isCardio(e));
    expect(strength).toHaveLength(693);
    for (const e of strength) {
      const band = progressionBandFor(e);
      expect(band, e.name).not.toBeNull();
      // The map = the classifier's band; a core lift's authored defaultReps is its
      // origin and the cap follows it (Q39), pinned below and in the audit test.
      expect(PROGRESSION_BANDS.get(e.name), e.name).toMatchObject({ band: band?.band });
    }
    for (const e of SYSTEM_EXERCISES.filter(isCardio)) expect(progressionBandFor(e), e.name).toBeNull();
    expect(PROGRESSION_BANDS.size).toBe(693);
  });

  it('one pinned example per band, with the table origin and cap', () => {
    const pins: Array<[string, keyof typeof BAND_TABLE, readonly [number, number], readonly [number, number]]> = [
      ['Power Clean', 'explosive', [6, 8], [8, 10]],
      ['Bulgarian Split Squat', 'heavy-unilateral', [8, 10], [10, 12]],
      ['Leg Press', 'heavy', [8, 10], [10, 12]],
      ['One-Arm Dumbbell Row', 'compound-unilateral', [10, 12], [12, 15]],
      ['Lat Pulldown', 'compound', [8, 10], [12, 15]],
      ['Cable Curl', 'isolation', [10, 12], [15, 20]],
      ['Floor Leg Raise', 'trunk', [15, 20], [15, 20]],
    ];
    for (const [name, band, origin, cap] of pins) {
      const entry = SYSTEM_EXERCISES.find((e) => e.name === name);
      expect(entry, name).toBeDefined();
      expect(progressionBandFor(entry!), name).toMatchObject({ band, origin: BAND_TABLE[band].origin, cap });
      expect(PROGRESSION_BANDS.get(name), name).toEqual({ band, origin, cap });
    }
  });

  it('a core lift authors its origin through defaultReps; the imported 8–12 filler is never one', () => {
    expect(PROGRESSION_BANDS.get('Cable Curl')?.origin).toEqual([10, 12]);
    expect(PROGRESSION_BANDS.get('Power Clean')?.origin).toEqual([6, 8]);
  });

  it('Q38/Q39 - every hand override resolves to its band, with the table origin and cap', () => {
    expect(Object.keys(BAND_OVERRIDES)).toHaveLength(11);
    for (const [slug, [band]] of Object.entries(BAND_OVERRIDES)) {
      const entry = SYSTEM_EXERCISES.find((e) => e.slug === slug);
      expect(entry, slug).toBeDefined();
      expect(progressionBandFor(entry!), slug).toMatchObject({ band, cap: BAND_TABLE[band].cap });
    }
  });

  it('the per-band counts over the 697', () => {
    expect({ ...PROGRESSION_BAND_COUNTS }).toEqual({
      explosive: 52,
      'heavy-unilateral': 24,
      heavy: 96,
      'compound-unilateral': 33,
      compound: 147,
      isolation: 257,
      trunk: 84,
    });
    const total = Object.values(PROGRESSION_BAND_COUNTS).reduce((a, b) => a + b, 0);
    expect(total + SYSTEM_EXERCISES.filter(isCardio).length).toBe(697);
  });
});
