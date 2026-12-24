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

/* THE CAP (owner decision, 2026-12-24; docs/progression-ladder.md). Inside
 * a lift's band the ladder is the owner's: "too light" climbs one rung,
 * "heavy" drops one (the weight goes down only at the origin), and at the
 * lift's CAP "too light" means weight up, back to the origin. The cap is
 * authored per slot (`SplitSlot.repsCap`) because one cap cannot fit both
 * a leg curl and a Bulgarian split squat; a slot that names none gets the
 * origin plus MAX_CLIMBS_PER_WEIGHT rungs. */

/** The rung the climb stops at: the authored cap's rung, else the origin
 *  plus the default climbs, never past the top of the ladder. */
export function capRungFor(originRung: number, repsCap?: readonly [number, number]): number {
  if (repsCap) return Math.min(rungOf(repsCap), REP_LADDER.length - 1);
  return Math.min(REP_LADDER.length - 1, originRung + MAX_CLIMBS_PER_WEIGHT);
}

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
