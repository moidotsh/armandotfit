// __tests__/shared/progressionBands.audit.test.ts
// Q39 - THE MANUAL AUDIT of all 697 lifts (owner request, 2026-12-24): four
// reviewers went line by line; the 111 lifts they changed are copied in below
// verbatim from the audit. Every line must resolve EXACTLY (band, origin, cap)
// from PROGRESSION_BANDS — the systematic rules in progressionBands.ts and the
// hand overrides both answer here. A slug that leaves the catalog fails too.

import { describe, expect, it } from 'vitest';
import { REP_LADDER } from '../../services';
import { BAND_LADDER, PROGRESSION_BANDS, SYSTEM_EXERCISES_BY_SLUG } from '../../shared/exercises';

/** [slug, band, origin, cap] — the audit's verdict. */
const AUDITED: ReadonlyArray<[string, string, string, string]> = [
  ['bodyweight-squat', 'heavy', '15-20', '15-20'],
  ['clean-shrug', 'isolation', '12-15', '15-20'],
  ['snatch-shrug', 'isolation', '12-15', '15-20'],
  ['clean-deadlift', 'heavy', '6-8', '10-12'],
  ['snatch-deadlift', 'heavy', '6-8', '10-12'],
  ['jerk-dip-squat', 'heavy', '6-8', '10-12'],
  ['incline-barbell-press', 'compound', '6-8', '10-12'],
  ['barbell-overhead-press', 'compound', '6-8', '10-12'],
  ['push-up', 'compound', '10-12', '12-15'],
  ['pike-push-up', 'compound', '8-10', '12-15'],
  ['one-arm-dumbbell-row', 'compound-unilateral', '10-12', '12-15'],
  ['inverted-row', 'compound', '8-10', '12-15'],
  ['chest-supported-dumbbell-row', 'compound', '8-10', '12-15'],
  ['flat-barbell-bench-press', 'compound', '6-8', '10-12'],
  ['flat-dumbbell-bench-press', 'compound', '8-10', '12-15'],
  ['machine-chest-press', 'compound', '8-10', '12-15'],
  ['t-bar-row', 'compound', '8-10', '12-15'],
  ['machine-seated-row', 'compound', '8-10', '12-15'],
  ['chin-up', 'compound', '6-8', '10-12'],
  ['arnold-press', 'compound', '8-10', '12-15'],
  ['bent-press', 'compound-unilateral', '10-12', '12-15'],
  ['body-tricep-press', 'isolation', '12-15', '15-20'],
  ['kettlebell-arnold-press', 'compound-unilateral', '10-12', '12-15'],
  ['kettlebell-seated-press', 'compound-unilateral', '10-12', '12-15'],
  ['lying-close-grip-barbell-triceps-press-to-chin', 'isolation', '12-15', '15-20'],
  ['pallof-press', 'trunk', '12-15', '15-20'],
  ['press-sit-up', 'trunk', '12-15', '15-20'],
  ['scapular-pull-up', 'isolation', '12-15', '15-20'],
  ['seated-triceps-press', 'isolation', '12-15', '15-20'],
  ['shotgun-row', 'compound-unilateral', '10-12', '12-15'],
  ['tate-press', 'isolation', '12-15', '15-20'],
  ['leg-raise', 'trunk', '15-20', '15-20'],
  ['machine-ab-crunch', 'trunk', '15-20', '15-20'],
  ['cable-rope-crunch', 'trunk', '15-20', '15-20'],
  ['cable-wood-chop', 'trunk', '12-15', '15-20'],
  ['barbell-standing-calf-raise', 'isolation', '10-12', '15-20'],
  ['barbell-shrug', 'isolation', '8-10', '12-15'],
  ['nordic-hamstring-curl', 'isolation', '6-8', '10-12'],
  ['barbell-curl', 'isolation', '8-10', '15-20'],
  ['barbell-skull-crusher', 'isolation', '8-10', '15-20'],
  ['ez-bar-curl', 'isolation', '8-10', '15-20'],
  ['machine-back-extension', 'trunk', '10-12', '15-20'],
  ['hanging-knee-raise', 'trunk', '10-12', '15-20'],
  ['advanced-kettlebell-windmill', 'trunk', '12-15', '15-20'],
  ['backward-drag', 'heavy', '6-8', '10-12'],
  ['barbell-ab-rollout', 'trunk', '12-15', '15-20'],
  ['barbell-ab-rollout-on-knees', 'trunk', '12-15', '15-20'],
  ['barbell-rollout-from-bench', 'trunk', '12-15', '15-20'],
  ['barbell-side-bend', 'trunk', '12-15', '15-20'],
  ['bosu-ball-cable-crunch-with-side-bends', 'trunk', '12-15', '15-20'],
  ['cable-judo-flip', 'trunk', '12-15', '15-20'],
  ['cable-reverse-crunch', 'trunk', '12-15', '15-20'],
  ['cable-russian-twists', 'trunk', '12-15', '15-20'],
  ['cable-seated-crunch', 'trunk', '12-15', '15-20'],
  ['circus-bell', 'compound', '8-10', '12-15'],
  ['deadlift-with-bands', 'heavy', '6-8', '10-12'],
  ['deadlift-with-chains', 'heavy', '6-8', '10-12'],
  ['double-kettlebell-windmill', 'trunk', '12-15', '15-20'],
  ['dumbbell-side-bend', 'trunk', '12-15', '15-20'],
  ['elevated-cable-rows', 'compound', '8-10', '12-15'],
  ['flutter-kicks', 'trunk', '12-15', '15-20'],
  ['incline-bench-pull', 'compound', '8-10', '12-15'],
  ['incline-dumbbell-bench-with-palms-facing-in', 'compound', '8-10', '12-15'],
  ['kettlebell-figure-8', 'trunk', '12-15', '15-20'],
  ['kettlebell-pass-between-the-legs', 'trunk', '12-15', '15-20'],
  ['kettlebell-sumo-high-pull', 'explosive', '6-8', '8-10'],
  ['kettlebell-thruster', 'compound', '8-10', '12-15'],
  ['kettlebell-windmill', 'trunk', '12-15', '15-20'],
  ['kipping-muscle-up', 'compound', '8-10', '12-15'],
  ['kneeling-cable-crunch-with-alternating-oblique-twists', 'trunk', '12-15', '15-20'],
  ['landmine-180-s', 'trunk', '12-15', '15-20'],
  ['landmine-linear-jammer', 'compound', '8-10', '12-15'],
  ['log-lift', 'compound', '8-10', '12-15'],
  ['muscle-up', 'compound', '8-10', '12-15'],
  ['one-arm-high-pulley-cable-side-bends', 'trunk', '12-15', '15-20'],
  ['pallof-press-with-rotation', 'trunk', '12-15', '15-20'],
  ['pull-through', 'heavy', '6-8', '10-12'],
  ['pushups', 'compound', '8-10', '12-15'],
  ['pushups-close-and-wide-hand-positions', 'compound', '8-10', '12-15'],
  ['rack-pull-with-bands', 'heavy', '6-8', '10-12'],
  ['rack-pulls', 'heavy', '6-8', '10-12'],
  ['reverse-band-deadlift', 'heavy', '6-8', '10-12'],
  ['reverse-grip-bent-over-rows', 'compound', '8-10', '12-15'],
  ['rope-climb', 'compound', '8-10', '12-15'],
  ['rope-crunch', 'trunk', '12-15', '15-20'],
  ['sandbag-load', 'heavy', '6-8', '10-12'],
  ['seated-barbell-twist', 'trunk', '12-15', '15-20'],
  ['seated-good-mornings', 'heavy', '6-8', '10-12'],
  ['seated-one-arm-cable-pulley-rows', 'compound-unilateral', '10-12', '12-15'],
  ['single-arm-linear-jammer', 'compound-unilateral', '10-12', '12-15'],
  ['sled-drag-harness', 'heavy', '6-8', '10-12'],
  ['sled-push', 'heavy', '6-8', '10-12'],
  ['smith-machine-hip-raise', 'heavy', '6-8', '10-12'],
  ['spell-caster', 'trunk', '12-15', '15-20'],
  ['standing-cable-lift', 'trunk', '12-15', '15-20'],
  ['standing-cable-wood-chop', 'trunk', '12-15', '15-20'],
  ['standing-rope-crunch', 'trunk', '12-15', '15-20'],
  ['stiff-leg-barbell-good-morning', 'heavy', '6-8', '10-12'],
  ['straight-bar-bench-mid-rows', 'compound', '8-10', '12-15'],
  ['tire-flip', 'heavy', '6-8', '10-12'],
  ['v-bar-pullup', 'compound', '8-10', '12-15'],
  ['wide-stance-stiff-legs', 'heavy', '6-8', '10-12'],
  ['yoke-walk', 'heavy', '6-8', '10-12'],
  ['plyo-kettlebell-pushups', 'explosive', '6-8', '8-10'],
  ['ab-wheel-rollout', 'trunk', '8-10', '15-20'],
  ['atlas-stone-trainer', 'heavy', '6-8', '10-12'],
  ['atlas-stones', 'heavy', '6-8', '10-12'],
  ['axle-deadlift', 'heavy', '6-8', '10-12'],
  ['keg-load', 'heavy', '6-8', '10-12'],
  ['one-arm-medicine-ball-slam', 'explosive', '6-8', '8-10'],
  ['weighted-ball-hyperextension', 'heavy', '6-8', '10-12'],
];

const rung = (s: string): [number, number] => {
  const [lo, hi] = s.split('-').map(Number);
  return [lo, hi];
};

describe('Q39 - the manual audit of all 697 lifts', () => {
  it('the band ladder is the engine\'s ladder', () => {
    expect(BAND_LADDER).toEqual(REP_LADDER);
  });

  it('every audited line resolves exactly from PROGRESSION_BANDS', () => {
    expect(AUDITED).toHaveLength(111);
    for (const [slug, band, origin, cap] of AUDITED) {
      const entry = SYSTEM_EXERCISES_BY_SLUG[slug];
      expect(entry, slug).toBeDefined();
      expect(PROGRESSION_BANDS.get(entry!.name), slug).toEqual({ band, origin: rung(origin), cap: rung(cap) });
    }
  });
});
