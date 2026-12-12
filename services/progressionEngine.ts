// services/progressionEngine.ts
// THE PROGRESSION LADDER — rep-range rungs and verdict glyphs shared by
// the per-setup plan engine (`services/setupPlan.ts`) and the screens.

import type { EffortRating } from '../shared/types';

// ── The ladder ─────────────────────────────────────────────────────────

/** The rep-range rungs, bottom to top. [low, high] pairs. */
export const REP_LADDER: readonly (readonly [number, number])[] = [
  [4, 6],
  [6, 8],
  [8, 10],
  [10, 12],
  [12, 15],
  [15, 20],
];

/** A weight serves at most this many range climbs before the bump. */
export const MAX_CLIMBS_PER_WEIGHT = 2;

export type Rung = readonly [number, number];

/** The rung a range belongs to; unmatched ranges snap to the nearest
 *  rung by low bound (programs may author ranges off-ladder). */
export function rungOf(range: readonly [number, number]): number {
  let best = 0;
  let bestDist = Infinity;
  REP_LADDER.forEach((rung, i) => {
    const dist = Math.abs(rung[0] - range[0]);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  });
  return best;
}

// ── The rating ─────────────────────────────────────────────────────────

/** The station's verdict on the weight — the shared raw-fact shape. */
export type { EffortRating };

/** The glyph the notebook would carry. */
export const RATING_GLYPH: Record<EffortRating, string> = {
  light: '+',
  right: '✓',
  heavy: '−',
};

/** The Rx label the surfaces print ("8–10", "6–8"). */
export function rangeLabel(range: Rung): string {
  return `${range[0]}–${range[1]}`;
}
