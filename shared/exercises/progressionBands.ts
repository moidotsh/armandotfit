// shared/exercises/progressionBands.ts
// PROGRESSION BANDS (Q37, owner decision 2026-12-24; docs/progression-ladder.md).
// Every catalog lift gets a band — an ORIGIN (the rep range a weight starts
// at) and a CAP (the rung the climb stops at before the weight goes up) —
// from ONE pure classifier over the catalog entry, first rule wins. The
// owner's words: a weight that was hard at 8–10 on a CNS-heavy lift should
// not have to be easy at 15–20 before it goes up; a unilateral lift doubles
// the set count, so its band is shorter; small muscles take the full ladder.
// Lifts the keywords get wrong are overridden by hand (`BAND_OVERRIDES`).
// Q39 (the manual audit of all 697, pinned by `progressionBands.audit.test.ts`):
// a core lift's authored origin snaps to the ladder and its cap stays within
// two rungs of it; the keyword families below are the audit's.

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
const TRUNK = new Set(['abs', 'lower-abs', 'lower-back', 'obliques']);
const UNILATERAL =
  /one[- ]leg|single[- ]leg|split|bulgarian|pistol|step[- ]up|lunge|alternating|one[- ]arm|single[- ]arm|isolateral|shotgun/i;
// A single-bell kettlebell press is one arm at a time; a double bell is not.
const SINGLE_BELL_PRESS = /\bkettlebell\b.*\bpress\b/i;
const DOUBLE_BELL = /double|two[- ]arm/i;
const EXPLOSIVE = /\bclean\b(?![- ]grip)|\bsnatch\b|\bjerk\b|jump|bound|sprint|throw|slam|plyo|\bhigh pull\b/i;
// A slow heavy pull or strongman hinge whatever its muscle field says (many say
// lower-back), and a LOADED back extension; checked before the explosive rule so a
// clean or snatch DEADLIFT and the jerk DIP SQUAT stay slow, and before trunk.
const HEAVY_HINGE =
  /deadlift|dip squat|atlas stone|(?:keg|sandbag) load|tire flip|yoke|sled[- ](?:push|drag)|rack pull|pull[- ]through|good morning|\bweighted\b.*(?:back[- ]extension|hyperextension)/i;
const HEAVY = /squat|press|deadlift|\blift\b|hinge|thrust|good morning|extension|raise|stiff[- ]leg|drag/i;
const UPPER_COMPOUND =
  /press|\brows?\b|pulldown|pull[- ]?ups?|push[- ]?ups?|\bchin|\bdips?\b|muscle[- ]up|rope climb|thruster|jammer|\blog lift\b|circus bell|bench pull/i;
const FLY = /\bfly/i;
// Single-joint work despite the word "press", and shrugs (a clean shrug is a shrug).
const ISOLATION_FIRST = /triceps? press|tate press|scapular pull[- ]up|shrug/i;
// Trunk by name, for a muscle field that is wrong (flutter kicks say glutes).
const TRUNK_NAME =
  /crunch|sit[- ]?up|leg raise|knee raise|plank|rollout|twist|wood chop|side bend|russian|flutter|pallof|windmill|figure 8|spell caster|landmine 180|judo flip/i;

// The core catalog's authored rep ranges are origins; the imported file's
// `defaultReps` is the importer's uniform 8–12 filler and is never one.
const CORE_SLUGS = new Set(CORE_EXERCISES.map((e) => e.slug));

// Q38 + Q39: lifts the keywords get wrong, decided by hand (slug -> band).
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
  'bent-press': ['compound-unilateral', 'a vintage one-arm overhead press; its muscle field says abs'],
  'smith-machine-hip-raise': ['heavy', 'a loaded Smith-machine hip thrust; its muscle field says abs'],
  'incline-dumbbell-bench-with-palms-facing-in': ['compound', 'an incline dumbbell bench press with no "press" in its name'],
};

/** The classifier. Null for cardio: duration-first work has no rep ladder. */
export function progressionBandFor(exercise: SystemExerciseData): ProgressionBand | null {
  const text = `${exercise.slug} ${exercise.name}`;
  const of = (band: BandName): ProgressionBand => ({ band, origin: BAND_TABLE[band].origin, cap: BAND_TABLE[band].cap });
  // 0. A hand-decided override wins over the keywords.
  const override = BAND_OVERRIDES[exercise.slug];
  if (override) return of(override[0]);
  const muscles = exercise.primaryMuscles;
  const lower = muscles.some((m) => LOWER_BODY.has(m));
  const unilateral = UNILATERAL.test(text) || (SINGLE_BELL_PRESS.test(text) && !DOUBLE_BELL.test(text));
  const compound = UPPER_COMPOUND.test(text) && !FLY.test(text);

  // 1. Cardio: no rep ladder.
  if (exercise.modality === 'cardio' || exercise.exerciseType === 'cardio') return null;
  // 2. Single-joint work despite the word "press", and shrugs: before the explosive rule too.
  if (ISOLATION_FIRST.test(text)) return of('isolation');
  // 3. A slow heavy hinge (never a unilateral pull: that is rule 5's).
  if (!unilateral && HEAVY_HINGE.test(text)) return of('heavy');
  // 4. Explosive work never climbs to high reps.
  if (EXPLOSIVE.test(text)) return of('explosive');
  // 5. Lower-body AND unilateral: the owner's split-squat rule.
  if (lower && unilateral) return of('heavy-unilateral');
  // 6. Lower-body compound, bilateral: CNS-heavy; twenty-rep leg presses never proposed.
  if (lower && HEAVY.test(text)) return of('heavy');
  // 7. Trunk by muscle, any modality (cable crunches, Pallof presses): before the press rule.
  if (muscles.some((m) => TRUNK.has(m))) return of('trunk');
  // 8. Upper-body compound, one side at a time.
  if (compound && unilateral) return of('compound-unilateral');
  // 9. Upper-body compound, both sides.
  if (compound) return of('compound');
  // 10. Trunk by name; a fly with a twist is still a fly.
  if (!FLY.test(text) && TRUNK_NAME.test(text)) return of('trunk');
  // 11. Isolation, and everything unmatched: small muscles take the full ladder.
  return of('isolation');
}

/** The ladder restated for the band arithmetic: the engine's `REP_LADDER`
 *  (`services/progressionEngine.ts`), pinned equal in the audit test. */
export const BAND_LADDER: readonly Rung[] = [
  [4, 6],
  [6, 8],
  [8, 10],
  [10, 12],
  [12, 15],
  [15, 20],
];

/** The rung a range belongs to: the one whose low bound it carries, else the
 *  nearest by low bound — the engine's `rungOf`. */
const rungOf = (range: Rung): number =>
  BAND_LADDER.reduce((best, [lo], i) => (Math.abs(lo - range[0]) < Math.abs(BAND_LADDER[best][0] - range[0]) ? i : best), 0);

const SMALL_MUSCLE = new Set<BandName>(['isolation', 'trunk']);
// Q39: two isolation lifts that are hard rather than small — a low authored origin
// shortens their ladder too.
const HARD_ISOLATION = new Set(['barbell-shrug', 'nordic-hamstring-curl']);

/** A core lift's authored range is its ORIGIN, snapped to the ladder. The cap
 *  stays within two rungs of that origin and never below it — unless the muscle
 *  is small and takes the band's full ladder. A compound-unilateral origin never
 *  drops below the band's: one side at a time keeps the band one rung. */
function withAuthoredOrigin(band: ProgressionBand, slug: string, authored: Rung): ProgressionBand {
  const floor = band.band === 'compound-unilateral' ? rungOf(band.origin) : 0;
  const originRung = Math.max(rungOf(authored), floor);
  const small = SMALL_MUSCLE.has(band.band) && !HARD_ISOLATION.has(slug);
  const reach = small ? BAND_LADDER.length : originRung + 2;
  const capRung = Math.min(Math.max(Math.min(rungOf(band.cap), reach), originRung), BAND_LADDER.length - 1);
  return { ...band, origin: BAND_LADDER[originRung], cap: BAND_LADDER[capRung] };
}

/** The band per catalog lift, keyed by NAME (identity joins by name). */
export const PROGRESSION_BANDS: ReadonlyMap<string, ProgressionBand> = new Map(
  SYSTEM_EXERCISES.flatMap((e) => {
    const band = progressionBandFor(e);
    if (!band) return [];
    // Where a core lift authors `defaultReps`, that pair is its ORIGIN.
    return [[e.name, CORE_SLUGS.has(e.slug) ? withAuthoredOrigin(band, e.slug, e.defaultReps) : band]];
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
