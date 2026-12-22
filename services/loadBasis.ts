// services/loadBasis.ts
// Pure load-basis and setup-key helpers for the setup model.
// No React, no storage, no I/O, no runtime imports.

import type { LoadBasis } from '../shared/types';
import { MAX_SETUP_LABEL_LENGTH, normalizeSetupLabel } from '../shared/utils';

export type { LoadBasis };
export { MAX_SETUP_LABEL_LENGTH, normalizeSetupLabel };

export const SIDES_TAGS: readonly string[] = ['per-side', 'per-arm', 'per-leg'];

export const SINGLE_IMPLEMENT_DUMBBELL_SLUGS: readonly string[] = [
  'dumbbell-goblet-squat',
  'dumbbell-pullover',
  'plie-dumbbell-squat',
];

/**
 * EACH SIDE (run 20a, owner decision 2026-12-22). The catalog says a
 * lift is unilateral two ways: a handful of core lifts carry a family
 * ending in `-unilateral`, and the hundreds of imported lifts carry a
 * generic family and say it only in their slug (`one-arm-dumbbell-row`,
 * `single-leg-...`). A default built on the family alone would miss
 * almost all of them, so the slug is read too. `alternating-...` is
 * deliberately NOT here: an alternating curl is one rep per arm by the
 * catalog's own count, and its basis already says how it is loaded.
 */
export const EACH_SIDE_SLUG_FRAGMENTS: readonly string[] = [
  'one-arm',
  'single-arm',
  'one-leg',
  'single-leg',
];

/** The leg categories the catalog uses (`category` on a core entry). */
export const LEG_CATEGORIES: readonly string[] = [
  'Upper Leg',
  'Lower Leg',
  'Glutes',
  'Calves',
  'Hamstrings',
  'Quadriceps',
];

/** The upper-body muscle vocabulary, for `sideWord`: a lift whose
 *  primary muscles are all from this list is worked with the arms. */
const UPPER_BODY_MUSCLES: ReadonlySet<string> = new Set([
  'chest',
  'upper-chest',
  'lower-chest',
  'upper-back',
  'lats',
  'traps',
  'rhomboids',
  'front-delts',
  'side-delts',
  'rear-delts',
  'biceps',
  'triceps',
  'forearms',
]);

/** The catalog facts the sides model reads. Nothing is written to the
 *  catalog; the default and the word read it as it is. */
export interface SideExercise {
  slug: string;
  family?: string;
  category?: string;
  primaryMuscles?: readonly string[];
}

/** The word a caption uses for the side: follows the lift. */
export type SideWord = 'each leg' | 'each arm' | 'each side';

/**
 * The default sides fact for a lift: true when the catalog family ends
 * in `-unilateral` OR the slug says one arm or one leg
 * (`EACH_SIDE_SLUG_FRAGMENTS`); else false. A lift the catalog does not
 * know (no slug) is bilateral. This is the fallback only: a row's stored
 * `each_side` wins, then the setup's most recent row's.
 */
export function defaultEachSide(exercise: {
  slug: string;
  family?: string;
}): boolean {
  const slug = exercise.slug.toLowerCase();
  if (EACH_SIDE_SLUG_FRAGMENTS.some((fragment) => slug.includes(fragment))) {
    return true;
  }
  return (exercise.family ?? '').toLowerCase().endsWith('-unilateral');
}

/**
 * The station's sides, resolved once: the setup's value (its most
 * recent row's stored `each_side`, null when none), else the lift's
 * default. A row resolves the same way with its own stored value.
 */
export function resolveEachSide(
  setupValue: boolean | null | undefined,
  exercise: SideExercise | null | undefined,
): boolean {
  if (typeof setupValue === 'boolean') return setupValue;
  return defaultEachSide(exercise ?? { slug: '' });
}

/**
 * The side word, following the lift: `each leg` when the slug says one
 * leg, or the family is a knee- or hip-dominant one, or the category
 * names a leg; `each arm` when the slug says one arm, or the primary
 * muscles are all upper body; else `each side`.
 */
export function sideWord(exercise: SideExercise): SideWord {
  const slug = exercise.slug.toLowerCase();
  const family = (exercise.family ?? '').toLowerCase();
  const category = (exercise.category ?? '').trim().toLowerCase();
  if (
    slug.includes('one-leg') ||
    slug.includes('single-leg') ||
    family.startsWith('knee-dominant') ||
    family.startsWith('hip-dominant') ||
    LEG_CATEGORIES.some((c) => c.toLowerCase() === category)
  ) {
    return 'each leg';
  }
  if (slug.includes('one-arm') || slug.includes('single-arm')) {
    return 'each arm';
  }
  const muscles = exercise.primaryMuscles ?? [];
  if (muscles.length > 0 && muscles.every((m) => UPPER_BODY_MUSCLES.has(m))) {
    return 'each arm';
  }
  return 'each side';
}

// Canonical legacy backfill axis order: stance, grip, attachment, implement,
// pulley, station.
const LEGACY_AXIS_MEMBERS: readonly (readonly string[])[] = [
  ['seated', 'standing', 'kneeling'],
  ['underhand', 'overhand', 'neutral'],
  ['rope', 'straight-bar', 'ez-bar', 'lat-bar', 'v-grip', 'handle'],
  ['machine', 'dumbbell', 'barbell', 'cable'],
  ['single-pulley', 'dual-pulley'],
];

const STATION_AXIS_INDEX = LEGACY_AXIS_MEMBERS.length; // 5
const FREE_WORD_AXIS_INDEX = STATION_AXIS_INDEX + 1; // 6

const STATION_TAG_RE = /^station-(\d+)$/;

function isSidesTag(tag: string): boolean {
  return SIDES_TAGS.includes(tag.trim().toLowerCase());
}

function legacyTagOrder(tag: string): { axis: number; sub: number; lower: string } {
  const lower = tag.trim().toLowerCase();
  for (let axis = 0; axis < LEGACY_AXIS_MEMBERS.length; axis += 1) {
    const memberIndex = LEGACY_AXIS_MEMBERS[axis].indexOf(lower);
    if (memberIndex !== -1) {
      return { axis, sub: memberIndex, lower };
    }
  }
  const stationMatch = STATION_TAG_RE.exec(lower);
  if (stationMatch) {
    return { axis: STATION_AXIS_INDEX, sub: Number(stationMatch[1]), lower };
  }
  return { axis: FREE_WORD_AXIS_INDEX, sub: 0, lower };
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeLoadBasis(value: unknown): LoadBasis {
  return value === 'per-side' ? 'per-side' : 'total';
}

export function setupKey(
  exerciseName: string,
  setupLabel: string | null | undefined,
): string {
  const normalizedName = exerciseName.trim().toLowerCase();
  const normalizedLabel = normalizeSetupLabel(setupLabel);
  return `${normalizedName}|${normalizedLabel ? normalizedLabel.toLowerCase() : ''}`;
}

export function legacySetupFromTags(
  tags: ReadonlyArray<string> | null | undefined,
): string | null {
  if (!tags || tags.length === 0) return null;

  const seen = new Set<string>();
  const kept: Array<{ raw: string; axis: number; sub: number; lower: string }> = [];

  for (const tag of tags) {
    if (typeof tag !== 'string') continue;
    const trimmed = tag.trim();
    if (trimmed.length === 0) continue;
    if (isSidesTag(trimmed)) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    const order = legacyTagOrder(trimmed);
    kept.push({ raw: trimmed, ...order });
  }

  if (kept.length === 0) return null;

  kept.sort((a, b) => {
    if (a.axis !== b.axis) return a.axis - b.axis;
    if (a.sub !== b.sub) return a.sub - b.sub;
    if (a.lower !== b.lower) return a.lower < b.lower ? -1 : 1;
    return 0;
  });

  const joined = kept.map((item) => item.raw.replace(/-/g, ' ')).join(', ');
  return normalizeSetupLabel(joined);
}

export function legacyBasisFromTags(
  tags: ReadonlyArray<string> | null | undefined,
): LoadBasis {
  if (!tags || tags.length === 0) return 'total';
  for (const tag of tags) {
    if (typeof tag === 'string' && isSidesTag(tag)) {
      return 'per-side';
    }
  }
  return 'total';
}

/**
 * The default load basis for a NEW station: `'total'` for every input —
 * barbell, dumbbell, single-implement, any modality (owner's decision,
 * 2026-12-14, run d23). The default is total because an automatic
 * per-side default on dumbbell lifts let a lifter type the carried weight
 * (60 for two 30s, or 30 for the one dumbbell a split squat is held with)
 * and read it doubled for weeks. Per hand — one of two equal loads carried
 * at once, doubled on read, stored as `'per-side'` — is chosen explicitly
 * per setup in the Floor's setup sheet, and from then on the setup's most
 * recent row keeps it. The signature and the argument shape are unchanged
 * (callers pass the catalog entry). `SIDES_TAGS` and
 * `SINGLE_IMPLEMENT_DUMBBELL_SLUGS` stay exported for other code and
 * tests, but they no longer decide the default.
 */
export function defaultLoadBasis(_entry: {
  slug: string;
  name: string;
  modality: string;
}): LoadBasis {
  return 'total';
}

export function isLoadBasisLocked(modality: string): boolean {
  return modality.trim().toLowerCase() === 'barbell';
}

export function totalLoadKg(weightKg: number, basis: LoadBasis): number {
  return basis === 'per-side' ? weightKg * 2 : weightKg;
}

/**
 * THE VOLUME LOAD (run 20a) - the load one rep MOVES, in kg, when the
 * lift is done on each side: the held load (`totalLoadKg`) times two,
 * with the effective bodyweight inside the doubled load (one body
 * lifts per side). When the lift is not each-side this is exactly the
 * held load plus the bodyweight, as before. Every volume or tonnage sum
 * calls this; the estimated one-rep max, records and the plan never do
 * (strength keeps the held load, `totalLoadKg`).
 */
export function volumeLoadKg(
  weightKg: number,
  basis: LoadBasis,
  eachSide = false,
  bodyweightEffectiveKg?: number,
): number {
  const load = totalLoadKg(weightKg, basis) + (bodyweightEffectiveKg ?? 0);
  return eachSide ? load * 2 : load;
}

export function fromTotalLoadKg(totalKg: number, basis: LoadBasis): number {
  return basis === 'per-side' ? totalKg / 2 : totalKg;
}

export function convertLoadForBasis(
  weight: number,
  from: LoadBasis,
  to: LoadBasis,
): number {
  if (from === to) return roundToTwoDecimals(weight);
  return roundToTwoDecimals(fromTotalLoadKg(totalLoadKg(weight, from), to));
}

export function stepInTotalKg(stepKg: number, basis: LoadBasis): number {
  return basis === 'per-side' ? stepKg * 2 : stepKg;
}
