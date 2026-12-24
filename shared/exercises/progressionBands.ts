// shared/exercises/progressionBands.ts
// PROGRESSION BANDS (Q37, owner decision 2026-12-24; docs/progression-ladder.md).
// Every catalog lift gets a band — an ORIGIN (the rep range a weight starts
// at) and a CAP (the rung the climb stops at before the weight goes up) —
// from ONE pure classifier over the catalog entry, first rule wins. The
// owner's words: a weight that was hard at 8–10 on a CNS-heavy lift should
// not have to be easy at 15–20 before it goes up; a unilateral lift doubles
// the set count, so its band is shorter; small muscles take the full ladder.
// Eleven lifts the keywords got wrong are overridden by hand (`BAND_OVERRIDES`).

import { CORE_EXERCISES, SYSTEM_EXERCISES, type SystemExerciseData } from './data';

export type Rung = readonly [number, number];

export type BandName =
  | 'explosive'
  | 'heavy-unilateral'
  | 'heavy'
  | 'compound-unilateral'
  | 'compound'
  | 'trunk'
  | 'isolation';

export interface ProgressionBand {
  band: BandName;
  origin: Rung;
  cap: Rung;
}

/** The band table: origin, cap, and the reason for each. */
export const BAND_TABLE = {
  explosive: { origin: [6, 8], cap: [8, 10], reason: 'Explosive work never climbs to high reps.' },
  'heavy-unilateral': {
    origin: [8, 10],
    cap: [10, 12],
    reason: 'The split-squat rule: a unilateral lift doubles the set count, so its band is shorter.',
  },
  heavy: {
    origin: [6, 8],
    cap: [10, 12],
    reason: 'CNS-heavy lower-body compounds; twenty-rep leg presses are never proposed.',
  },
  'compound-unilateral': {
    origin: [10, 12],
    cap: [12, 15],
    reason: 'Upper-body compound, one side at a time: the set count doubles.',
  },
  compound: { origin: [8, 10], cap: [12, 15], reason: 'Upper-body compound, both sides: the default ladder.' },
  isolation: { origin: [12, 15], cap: [15, 20], reason: 'Small muscles take the full ladder.' },
  trunk: { origin: [12, 15], cap: [15, 20], reason: 'Floor abs and lower-back work; small muscles take the full ladder.' },
} as const satisfies Record<BandName, { origin: Rung; cap: Rung; reason: string }>;

const LOWER_BODY = new Set(['quads', 'hamstrings', 'glutes']);
const TRUNK = new Set(['abs', 'lower-abs', 'lower-back']);
const UNILATERAL =
  /one[- ]leg|single[- ]leg|split|bulgarian|pistol|step[- ]up|lunge|alternating|one[- ]arm|single[- ]arm|isolateral/i;
const EXPLOSIVE = /\bclean\b(?![- ]grip)|\bsnatch\b|\bjerk\b|jump|bound|sprint|throw/i;
const HEAVY = /squat|press|deadlift|\blift\b|hinge|thrust|good morning|extension|raise/i;
const UPPER_COMPOUND = /press|\brow\b|pulldown|pull[- ]up|push[- ]up|\bchin|\bdips?\b/i;
const FLY = /\bfly\b/i;

// The core catalog's authored rep ranges are origins; the imported file's
// `defaultReps` is the importer's uniform 8–12 filler and is never one.
const CORE_SLUGS = new Set(CORE_EXERCISES.map((e) => e.slug));

// Q38: lifts the keyword order gets wrong, decided by hand (slug -> band).
// Consulted before the classifier; the origin/cap still come from BAND_TABLE.
export const BAND_OVERRIDES: Readonly<Record<string, [BandName, string]>> = {
  'leg-extension': ['isolation', 'a machine isolation lift; "extension" is not a hinge'],
  'hip-extension-with-bands': ['isolation', 'band isolation; "extension" is not a hinge'],
  'one-legged-cable-kickback': ['isolation', 'a glute kickback, one joint moves; not a loaded unilateral squat'],
  'single-leg-leg-extension': ['isolation', 'machine isolation, one leg at a time; not a loaded unilateral squat'],
  'leg-press-calf-raise': ['isolation', 'a calf raise on a leg press is a calf raise'],
  'calf-press': ['isolation', 'a calf raise on a leg press is a calf raise'],
  'straight-arm-pulldown': ['isolation', 'the elbow stays locked; the "pulldown" keyword is not a row'],
  'rope-straight-arm-pulldown': ['isolation', 'the elbow stays locked; the "pulldown" keyword is not a row'],
  'pallof-press-with-rotation': ['isolation', 'an anti-rotation hold; the "press" keyword is not a press'],
  'clean-shrug': ['heavy', 'a barbell shrug from a clean\'s start position; a shrug, not an explosive lift'],
  'snatch-shrug': ['heavy', 'a barbell shrug from a snatch\'s start position; a shrug, not an explosive lift'],
};

/** The classifier. Null for cardio: duration-first work has no rep ladder. */
export function progressionBandFor(exercise: SystemExerciseData): ProgressionBand | null {
  const text = `${exercise.slug} ${exercise.name}`;
  const of = (band: BandName): ProgressionBand => ({ band, origin: BAND_TABLE[band].origin, cap: BAND_TABLE[band].cap });
  // 0. A hand-decided override wins over the keywords.
  const override = BAND_OVERRIDES[exercise.slug];
  if (override) return of(override[0]);
  const lower = exercise.primaryMuscles.some((m) => LOWER_BODY.has(m));
  const unilateral = UNILATERAL.test(text);
  const compound = UPPER_COMPOUND.test(text) && !FLY.test(text);

  // 1. Cardio: no rep ladder.
  if (exercise.modality === 'cardio' || exercise.exerciseType === 'cardio') return null;
  // 2. Explosive work never climbs to high reps.
  if (EXPLOSIVE.test(text)) return of('explosive');
  // 3. Lower-body AND unilateral: the owner's split-squat rule.
  if (lower && unilateral) return of('heavy-unilateral');
  // 4. Lower-body compound, bilateral: CNS-heavy; twenty-rep leg presses never proposed.
  if (lower && HEAVY.test(text)) return of('heavy');
  // 5. Upper-body compound, one side at a time.
  if (compound && unilateral) return of('compound-unilateral');
  // 6. Upper-body compound, both sides.
  if (compound) return of('compound');
  // 7. Trunk: floor abs / lower-back work. Checked before the isolation
  //    keywords so a floor leg raise is trunk, not a "raise".
  if (exercise.modality === 'floor' && exercise.primaryMuscles.some((m) => TRUNK.has(m))) return of('trunk');
  // 8. Isolation, and everything unmatched: small muscles take the full ladder.
  return of('isolation');
}

/** The band per catalog lift, keyed by NAME (identity joins by name). */
export const PROGRESSION_BANDS: ReadonlyMap<string, ProgressionBand> = new Map(
  SYSTEM_EXERCISES.flatMap((e) => {
    const band = progressionBandFor(e);
    if (!band) return [];
    // Where a core lift authors `defaultReps`, that pair is its ORIGIN (the cap stays the band's).
    return [[e.name, CORE_SLUGS.has(e.slug) ? { ...band, origin: e.defaultReps } : band]];
  }),
);

/** The per-band count over the whole catalog (the doc's table; `bands:check`). */
const counts: Record<BandName, number> = {
  explosive: 0,
  'heavy-unilateral': 0,
  heavy: 0,
  'compound-unilateral': 0,
  compound: 0,
  trunk: 0,
  isolation: 0,
};
for (const { band } of PROGRESSION_BANDS.values()) counts[band] += 1;
export const PROGRESSION_BAND_COUNTS: Readonly<Record<BandName, number>> = counts;

/** The lifts with no band at all (cardio). */
export const UNBANDED_COUNT = SYSTEM_EXERCISES.length - PROGRESSION_BANDS.size;
