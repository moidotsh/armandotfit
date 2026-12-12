// __tests__/services/progressionEngine.test.ts
// THE PROGRESSION LADDER — shared rep-range rungs, rung snapping,
// range formatting, and rating glyphs used by setupPlan and the screens.

import { describe, expect, it } from 'vitest';
import {
  RATING_GLYPH,
  REP_LADDER,
  rangeLabel,
  rungOf,
} from '../../services';

describe('progressionEngine ladder helpers', () => {
  it('REP_LADDER is ordered ascending by low bound', () => {
    expect(REP_LADDER.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < REP_LADDER.length; i += 1) {
      expect(REP_LADDER[i][0]).toBeGreaterThan(REP_LADDER[i - 1][0]);
    }
  });

  it('rungOf matches exact rungs and snaps off-ladder ranges to the nearest rung', () => {
    expect(REP_LADDER[rungOf([6, 8])]).toEqual([6, 8]);
    expect(REP_LADDER[rungOf([8, 10])]).toEqual([8, 10]);
    expect(rungOf([7, 9])).toBe(rungOf([6, 8]));
    expect(rungOf([1, 3])).toBe(0);
    expect(rungOf([25, 30])).toBe(REP_LADDER.length - 1);
  });

  it('rangeLabel formats rungs with an en dash', () => {
    expect(rangeLabel([4, 6] as const)).toBe('4–6');
    expect(rangeLabel([8, 10] as const)).toBe('8–10');
    expect(rangeLabel([15, 20] as const)).toBe('15–20');
  });

  it('RATING_GLYPH carries the three notebook glyphs', () => {
    expect(RATING_GLYPH).toEqual({
      light: '+',
      right: '✓',
      heavy: '−',
    });
  });
});
