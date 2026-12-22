// services/chartData.ts
//
// Chart and library derivations, computed at read from raw session history
// (nothing stored, nothing aggregated server-side).
//
//   • THE TRAJECTORY — an exercise's top set per block, grouped by setup
//     (`setupKey(exerciseName, rowSetupLabel(row))`) so different stations
//     never mix on one line; legacy rows join through `rowSetupLabel`.
//   • THE MUSCLE SHARE & WEEKLY TONNAGE — volume routed through the one
//     load accessor (`setVolumeKg` / `totalLoadKg`) with each row's own
//     `rowLoadBasis(row)`, and doubled for a lift done on each side
//     (run 20a: `rowEachSide` - the stored fact, else the lift's default).
//   • THE LIBRARY INDEX & NUMBERS — setup-name search matching and each
//     movement's most recent setup figure + basis.

import {
  SYSTEM_EXERCISES,
  SYSTEM_EXERCISES_BY_SLUG,
  MUSCLE_DISPLAY_NAMES,
  type MuscleSlug,
} from '../shared/exercises';
import type { ResolvedSlot } from '../shared/exercises/splits';
import { bodyweightAsOf } from '../utils/bodyweight';
import {
  joinFacts,
  roundDisplayWeight,
  toDisplayWeight,
  type WeightUnit,
} from '../utils';
import {
  fromTotalLoadKg,
  resolveEachSide,
  setupKey,
  totalLoadKg,
  type LoadBasis,
} from './loadBasis';
import { effectiveE1rmKg } from './progressionService';
import { setVolumeKg } from './sessionMath';
import {
  rowEachSide,
  rowLoadBasis,
  rowLoadUnit,
  rowSetupLabel,
  type PlanExerciseRow,
  type PlanSession,
} from './setupPlan';

/** Catalog identity joins by NAME (lowercased) — the data-spine rule. */
const CATALOG_BY_NAME = new Map(
  SYSTEM_EXERCISES.map((e) => [e.name.toLowerCase(), e] as const),
);

/** Run 20a - the sides a row's volume counts: its stored `each_side`,
 *  else the lift's default read from the catalog (an unknown lift is
 *  bilateral). Strength never passes here. */
function volumeEachSide(ex: PlanExerciseRow): boolean {
  return rowEachSide(ex, CATALOG_BY_NAME.get(ex.exerciseName.trim().toLowerCase()));
}

/** Display label used when a setup has no free label (`setupLabel === null`). */
export const PLAIN_SETUP_LABEL = 'Plain';

function sortSessionsAsc(sessions: ReadonlyArray<PlanSession>): PlanSession[] {
  return sessions
    .map((session, index) => ({
      session,
      index,
      ms: Date.parse(session.startedAt),
    }))
    .sort((a, b) => {
      if (Number.isFinite(a.ms) && Number.isFinite(b.ms) && a.ms !== b.ms) {
        return a.ms - b.ms;
      }
      if (a.session.startedAt !== b.session.startedAt) {
        return a.session.startedAt < b.session.startedAt ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.session);
}

function topSetByTotalLoad(
  sets: ReadonlyArray<{ weight: number | null; reps: number | null }>,
  basis: LoadBasis,
): { weight: number; totalWeightKg: number; reps: number } {
  let bestWeight = 0;
  let bestTotalKg = -1;
  let bestReps = 0;

  for (const s of sets) {
    const w = s.weight ?? 0;
    const totalKg = totalLoadKg(w, basis);
    const r = s.reps ?? 0;
    if (totalKg > bestTotalKg || (totalKg === bestTotalKg && r > bestReps)) {
      bestWeight = w;
      bestTotalKg = totalKg;
      bestReps = r;
    }
  }

  return {
    weight: bestWeight,
    totalWeightKg: bestTotalKg < 0 ? 0 : bestTotalKg,
    reps: bestReps,
  };
}

/** One point on a movement's trajectory: the top set of one logged block. */
export interface TrajectoryPoint {
  /** Session start, epoch ms. */
  at: number;
  /** The block's heaviest set weight, in kg (storage, in this block's loadBasis). */
  weight: number;
  /** Total load of that top set in storage kg (`totalLoadKg(weight, loadBasis)`). */
  totalWeightKg: number;
  /** Estimated 1RM of that top set in storage kg via `effectiveE1rmKg` (total load + additive bodyweight). */
  e1rmKg: number;
  reps: number;
  /** Number of sets logged in this block. */
  sets: number;
  /** Normalized setup label, or null for the plain setup. */
  setupLabel: string | null;
  /** Load basis of this block ('total' | 'per-side'). */
  loadBasis: LoadBasis;
  /** The unit this block was typed in ('lb' | 'kg'; null on rows saved
   *  before the unit was carried, and the lift then reads in the lifter's
   *  own unit). Each past lift reads in its own unit; nothing is rewritten. */
  loadUnit: WeightUnit | null;
  /** Stable setup key: `setupKey(exerciseName, setupLabel)`. */
  signature: string;
}

/** One setup's trajectory group for a movement. */
export interface TrajectoryGroup {
  /** Stable setup key: `setupKey(exerciseName, setupLabel)`. */
  signature: string;
  /** Normalized setup label, or null for the plain setup. */
  setupLabel: string | null;
  /** Display label: the setup label, or 'Plain' for the plain setup. */
  label: string;
  /** Most recent load basis recorded for this setup. */
  loadBasis: LoadBasis;
  /** Chronological points for this setup alone. */
  points: TrajectoryPoint[];
}

export interface Trajectory {
  /** Chronological points across all setups of the movement. */
  points: TrajectoryPoint[];
  /** One group per setup, ordered most-recent setup first. */
  groups: TrajectoryGroup[];
}

/**
 * Derive the per-setup trajectory for one exercise NAME from session history.
 * Walks every block in every session chronologically (never drops a second
 * setup logged in the same session). Groups key on
 * `setupKey(exerciseName, rowSetupLabel(row))`; legacy rows take part
 * through `rowSetupLabel` and `rowLoadBasis`.
 */
export function deriveTrajectory(
  sessions: ReadonlyArray<PlanSession>,
  exerciseName: string,
  bodyweightEntries: ReadonlyArray<{ weightKg: number; recordedAt: string }> = [],
): Trajectory {
  const target = exerciseName.trim().toLowerCase();
  const catalogEntry = CATALOG_BY_NAME.get(target);
  const bodyweightFactor = catalogEntry?.bodyweightLoadFactor ?? null;
  const ordered = sortSessionsAsc(sessions);
  const bySetup = new Map<string, { group: TrajectoryGroup; lastSeq: number }>();
  const points: TrajectoryPoint[] = [];
  let seq = 0;

  for (const session of ordered) {
    const at = new Date(session.startedAt).getTime();
    const bwKg =
      bodyweightFactor != null &&
      bodyweightFactor > 0 &&
      bodyweightEntries.length > 0
        ? bodyweightAsOf(bodyweightEntries, session.startedAt)
        : null;
    for (const ex of session.exercises) {
      if (ex.exerciseName.trim().toLowerCase() !== target) continue;
      if (ex.sets.length === 0) continue;

      seq += 1;
      const setupLabel = rowSetupLabel(ex);
      const loadBasis = rowLoadBasis(ex);
      const signature = setupKey(ex.exerciseName, setupLabel);
      const top = topSetByTotalLoad(ex.sets, loadBasis);
      const e1rmKg = effectiveE1rmKg({
        weightKg: top.weight,
        reps: top.reps,
        loadBasis,
        bodyweightKg: bwKg,
        bodyweightFactor,
      });

      const point: TrajectoryPoint = {
        at,
        weight: top.weight,
        totalWeightKg: top.totalWeightKg,
        e1rmKg,
        reps: top.reps,
        sets: ex.sets.length,
        setupLabel,
        loadBasis,
        loadUnit: rowLoadUnit(ex),
        signature,
      };
      points.push(point);

      let entry = bySetup.get(signature);
      if (!entry) {
        entry = {
          group: {
            signature,
            setupLabel,
            label: setupLabel ?? PLAIN_SETUP_LABEL,
            loadBasis,
            points: [],
          },
          lastSeq: seq,
        };
        bySetup.set(signature, entry);
      }
      entry.group.setupLabel = setupLabel;
      entry.group.label = setupLabel ?? PLAIN_SETUP_LABEL;
      entry.group.loadBasis = loadBasis;
      entry.lastSeq = seq;
      entry.group.points.push(point);
    }
  }

  return {
    points,
    groups: [...bySetup.values()]
      .sort((a, b) => b.lastSeq - a.lastSeq)
      .map((entry) => entry.group),
  };
}

/** A muscle's volume share over a range. */
export interface MuscleShareRow {
  muscle: string;
  /** Credited volume in kg (primaries full, secondaries half). */
  volume: number;
  /** Share of the range's credited total, 0..1. */
  share: number;
}

/**
 * Credit set volume to muscles over the last `daysBack` days:
 * primaries count full, secondaries half (a set's work lands mostly
 * where the lift targets). Exercises join the catalog by NAME;
 * custom lifts the catalog doesn't know are skipped (their muscles
 * are unknown — inventing them would mislead).
 */
export function deriveMuscleShare(
  sessions: ReadonlyArray<PlanSession>,
  daysBack = 90,
): MuscleShareRow[] {
  const since = Date.now() - daysBack * 24 * 60 * 60 * 1000;
  const byMuscle = new Map<string, number>();
  for (const session of sessions) {
    const at = new Date(session.startedAt).getTime();
    if (at < since) continue;
    for (const ex of session.exercises) {
      // Identity joins by NAME (data.ts); slug only rides the program.
      const entry = CATALOG_BY_NAME.get(ex.exerciseName.trim().toLowerCase());
      if (!entry) continue;
      const basis = rowLoadBasis(ex);
      const volume = ex.sets.reduce(
        (n, s) =>
          n +
          setVolumeKg(
            { reps: s.reps ?? null, weight: s.weight ?? null },
            basis,
            undefined,
            volumeEachSide(ex),
          ),
        0,
      );
      if (volume <= 0) continue;
      for (const m of entry.primaryMuscles) {
        const key = MUSCLE_DISPLAY_NAMES[m as MuscleSlug] ?? m;
        byMuscle.set(key, (byMuscle.get(key) ?? 0) + volume);
      }
      for (const m of entry.secondaryMuscles) {
        const key = MUSCLE_DISPLAY_NAMES[m as MuscleSlug] ?? m;
        byMuscle.set(key, (byMuscle.get(key) ?? 0) + volume * 0.5);
      }
    }
  }
  const total = [...byMuscle.values()].reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  return [...byMuscle.entries()]
    .map(([muscle, volume]) => ({ muscle, volume, share: volume / total }))
    .sort((a, b) => b.volume - a.volume);
}

// ── The chart suite, round two ─────────────────────────────────────────
// (per-exercise volume, top-lift per-setup trends, weekly tonnage,
// weekly volume by muscle group — still all computed at read)

/** Computed summary of a progression line's estimated 1RM series in display units. */
export interface E1rmTrendSummary {
  /** First point's estimated 1RM in display units (rounded for reading). */
  first: number;
  /** Last point's estimated 1RM in display units (rounded for reading). */
  last: number;
  /** Whole-number percent change from first to last, or null when first <= 0. */
  pct: number | null;
  /** Formatted percent segment ("+3%", "-17%"), or null when first <= 0. */
  pctText: string | null;
  /** Display unit ('kg' | 'lb'). */
  unit: WeightUnit;
  /** Compact figure for Analytics ("390 → 400 lb · +3%", or "0 → 400 lb" when first <= 0). */
  figure: string;
  /** Self-describing summary line for Exercise Detail ("Est. 1RM 390 → 400 lb · +3%", or "Est. 1RM 0 → 400 lb"). */
  summaryLine: string;
}

/**
 * Summarize a progression line's estimated 1RM from its first and last
 * storage-kg estimates. Shared by Analytics ("THE PROGRESSION") and the
 * exercise page's trajectory summary so the axis, unit, and honest percent
 * rule (omitting percent when first <= 0) stay identical across surfaces.
 */
export function formatE1rmTrendSummary(
  firstE1rmKg: number,
  lastE1rmKg: number,
  unit: WeightUnit,
): E1rmTrendSummary {
  const first = roundDisplayWeight(toDisplayWeight(firstE1rmKg, unit));
  const last = roundDisplayWeight(toDisplayWeight(lastE1rmKg, unit));
  const pct = first > 0 ? Math.round(((last - first) / first) * 100) : null;
  const pctText = pct !== null ? `${pct >= 0 ? '+' : ''}${pct}%` : null;
  const rangeWithUnit = `${first} → ${last} ${unit}`;
  return {
    first,
    last,
    pct,
    pctText,
    unit,
    figure: joinFacts([rangeWithUnit, pctText]),
    summaryLine: joinFacts([`Est. 1RM ${rangeWithUnit}`, pctText]),
  };
}

/** One week of an exercise's volume (kg, storage units). */
export interface ExerciseWeekVolume {
  /** Monday-start week key (YYYY-MM-DD). */
  weekStart: string;
  volume: number;
}

/**
 * An exercise's tonnage bucketed by week, respecting the setup filter
 * (`excluded` holds setup keys produced by `setupKey(exerciseName, setupLabel)`).
 * Complements the trajectory: the line reads strength, the bars read work.
 */
export function deriveExerciseVolumeByWeek(
  sessions: ReadonlyArray<PlanSession>,
  exerciseName: string,
  excluded?: ReadonlySet<string>,
): ExerciseWeekVolume[] {
  const target = exerciseName.trim().toLowerCase();
  const byWeek = new Map<string, number>();
  for (const session of sessions) {
    for (const ex of session.exercises) {
      if (ex.exerciseName.trim().toLowerCase() !== target) continue;
      if (ex.sets.length === 0) continue;
      const sig = setupKey(ex.exerciseName, rowSetupLabel(ex));
      if (excluded?.has(sig)) continue;
      const basis = rowLoadBasis(ex);
      const volume = ex.sets.reduce(
        (n, s) =>
          n +
          setVolumeKg(
            { reps: s.reps ?? null, weight: s.weight ?? null },
            basis,
            undefined,
            volumeEachSide(ex),
          ),
        0,
      );
      const key = weekKey(session.startedAt);
      byWeek.set(key, (byWeek.get(key) ?? 0) + volume);
    }
  }
  return [...byWeek.entries()]
    .map(([weekStart, volume]) => ({ weekStart, volume }))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}

function weekKey(iso: string): string {
  const d = new Date(iso);
  const day = (d.getDay() + 6) % 7; // Mon = 0
  d.setDate(d.getDate() - day);
  // Zero-padded so week keys sort chronologically as strings.
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function sundayWeekKey(iso: string): string {
  const d = new Date(iso);
  const sunday = new Date(d);
  sunday.setDate(d.getDate() - d.getDay());
  sunday.setHours(0, 0, 0, 0);
  return `${sunday.getFullYear()}-${String(sunday.getMonth() + 1).padStart(2, '0')}-${String(sunday.getDate()).padStart(2, '0')}`;
}

/** One point on an analytics per-setup top-lift trend. */
export interface TopLiftTrendPoint {
  at: number;
  /** Top-set weight in storage kg, expressed in the setup's current loadBasis. */
  weightKg: number;
  /** Total load in storage kg (`totalLoadKg(weight, loadBasis)`). */
  totalWeightKg: number;
  /** Estimated 1RM of the top set in storage kg via `effectiveE1rmKg` (total load + additive bodyweight). */
  e1rmKg: number;
  reps: number;
}

/** One per-setup trend line for Analytics (THE PROGRESSION). */
export interface TopLiftTrend {
  /** Setup identity key: `setupKey(exerciseName, setupLabel)`. */
  key: string;
  exerciseName: string;
  /** Normalized setup label, or null for the plain setup. */
  setupLabel: string | null;
  /** Display label ('Plain' when setupLabel is null). */
  label: string;
  /** Current load basis of this setup ('total' | 'per-side'). */
  loadBasis: LoadBasis;
  /** Distinct sessions in the range window that included this setup. */
  sessions: number;
  /** Chronological points for this setup alone. */
  points: TopLiftTrendPoint[];
}

/**
 * Top-lift trend lines for Analytics: one line per `(movement, setup)` keyed
 * on `setupKey(exerciseName, rowSetupLabel(row))`, ranked by session count in
 * the selected range window. Different setups of one movement never mix on one
 * line.
 */
export function deriveTopLiftTrends(
  sessions: ReadonlyArray<PlanSession>,
  rangeDays: number,
  limit = 6,
  nowMs = Date.now(),
  bodyweightEntries: ReadonlyArray<{ weightKg: number; recordedAt: string }> = [],
): TopLiftTrend[] {
  const since = nowMs - rangeDays * 86_400_000;
  const ordered = sortSessionsAsc(sessions);
  const counts = new Map<
    string,
    { exerciseName: string; count: number; lastAt: number }
  >();

  for (const session of ordered) {
    const at = new Date(session.startedAt).getTime();
    if (at < since) continue;
    const seenInSession = new Set<string>();
    for (const ex of session.exercises) {
      if (ex.sets.length === 0) continue;
      const key = setupKey(ex.exerciseName, rowSetupLabel(ex));
      if (seenInSession.has(key)) continue;
      seenInSession.add(key);
      const prev = counts.get(key);
      counts.set(key, {
        exerciseName: ex.exerciseName,
        count: (prev?.count ?? 0) + 1,
        lastAt: at,
      });
    }
  }

  const ranked = [...counts.entries()]
    .filter(([, meta]) => meta.count >= 2)
    .sort((a, b) => b[1].count - a[1].count || b[1].lastAt - a[1].lastAt)
    .slice(0, limit);

  const trajectoryCache = new Map<string, Trajectory>();
  const trends: TopLiftTrend[] = [];

  for (const [key, meta] of ranked) {
    const nameKey = meta.exerciseName.trim().toLowerCase();
    let trajectory = trajectoryCache.get(nameKey);
    if (!trajectory) {
      trajectory = deriveTrajectory(ordered, meta.exerciseName, bodyweightEntries);
      trajectoryCache.set(nameKey, trajectory);
    }
    const group = trajectory.groups.find((g) => g.signature === key);
    if (!group || group.points.length < 2) continue;

    trends.push({
      key,
      exerciseName: meta.exerciseName,
      setupLabel: group.setupLabel,
      label: group.label,
      loadBasis: group.loadBasis,
      sessions: meta.count,
      points: group.points.map((p) => ({
        at: p.at,
        weightKg: fromTotalLoadKg(p.totalWeightKg, group.loadBasis),
        totalWeightKg: p.totalWeightKg,
        e1rmKg: p.e1rmKg,
        reps: p.reps,
      })),
    });
  }

  return trends;
}

/** One Sunday-start week's total tonnage in storage kg. */
export interface WeeklyTonnagePoint {
  weekStart: string;
  at: number;
  volumeKg: number;
}

/**
 * Weekly tonnage across sessions in the range window, Sunday-first (matching
 * the register grid), routed through the one load accessor (`setVolumeKg`)
 * with each exercise row's own `rowLoadBasis(row)` and additive as-of
 * bodyweight for calisthenic lifts.
 */
export function deriveWeeklyTonnage(
  sessions: ReadonlyArray<PlanSession>,
  rangeDays: number,
  bodyweightEntries: ReadonlyArray<{ weightKg: number; recordedAt: string }> = [],
  nowMs = Date.now(),
): WeeklyTonnagePoint[] {
  const since = nowMs - rangeDays * 86_400_000;
  const buckets = new Map<string, number>();

  for (const s of sessions) {
    const t = new Date(s.startedAt).getTime();
    if (t < since) continue;
    const key = sundayWeekKey(s.startedAt);
    const bw =
      bodyweightEntries.length > 0
        ? bodyweightAsOf(bodyweightEntries, s.startedAt)
        : null;
    const vol = s.exercises.reduce((n, ex) => {
      const entry = CATALOG_BY_NAME.get(ex.exerciseName.trim().toLowerCase());
      const factor = entry?.bodyweightLoadFactor;
      const effectiveBw = factor != null && bw != null ? factor * bw : undefined;
      const basis = rowLoadBasis(ex);
      return (
        n +
        ex.sets.reduce(
          (acc, set) =>
            acc +
            setVolumeKg(
              { reps: set.reps ?? null, weight: set.weight ?? null },
              basis,
              effectiveBw,
              volumeEachSide(ex),
            ),
          0,
        )
      );
    }, 0);
    buckets.set(key, (buckets.get(key) ?? 0) + vol);
  }

  return [...buckets.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([weekStart, volumeKg]) => ({
      weekStart,
      at: new Date(`${weekStart}T00:00:00`).getTime(),
      volumeKg,
    }));
}

// ── THE LIBRARY: setup search index + most recent setup numbers ────────

/**
 * Build a search index mapping lowercased setup labels from history (including
 * legacy rows via `rowSetupLabel`) to the set of exercise names logged under
 * that setup.
 */
export function buildSetupSearchIndex(
  sessions: ReadonlyArray<PlanSession>,
): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const session of sessions) {
    for (const ex of session.exercises) {
      const label = rowSetupLabel(ex);
      if (!label) continue;
      const key = label.toLowerCase();
      let names = index.get(key);
      if (!names) {
        names = new Set<string>();
        index.set(key, names);
      }
      names.add(ex.exerciseName);
    }
  }
  return index;
}

/**
 * Return the set of lowercased exercise names whose recorded setup label
 * matches `query` (case-insensitive substring or all query words present).
 */
export function matchSetupSearchNames(
  index: ReadonlyMap<string, ReadonlySet<string>>,
  query: string,
): Set<string> {
  const needle = query.trim().toLowerCase();
  const matched = new Set<string>();
  if (needle.length === 0) return matched;
  const words = needle.split(/\s+/).filter(Boolean);

  for (const [labelLower, names] of index.entries()) {
    const isHit =
      labelLower.includes(needle) ||
      (words.length > 1 && words.every((w) => labelLower.includes(w)));
    if (!isHit) continue;
    for (const name of names) {
      matched.add(name.trim().toLowerCase());
    }
  }
  return matched;
}

/** Most recent setup's top-set figure for a movement (used by the Library). */
export interface RecentSetupNumber {
  /** Setup identity key: `setupKey(exerciseName, setupLabel)`. */
  key: string;
  exerciseName: string;
  /** Normalized setup label, or null for the plain setup. */
  setupLabel: string | null;
  /** Load basis of this setup ('total' | 'per-side'). */
  loadBasis: LoadBasis;
  /** Top-set weight in kg (storage, in loadBasis units). */
  weightKg: number;
  /** Total load in kg (`totalLoadKg(weightKg, loadBasis)`). */
  totalWeightKg: number;
  reps: number;
  sets: number;
  startedAt: string;
}

/**
 * Map each lowercased exercise name to the top set of its movement's most
 * recent logged setup (carrying the setup's label and load basis). Legacy rows
 * participate through `rowSetupLabel` and `rowLoadBasis`.
 */
export function deriveMostRecentSetupNumbers(
  sessions: ReadonlyArray<PlanSession>,
): Map<string, RecentSetupNumber> {
  const ordered = sortSessionsAsc(sessions);
  const out = new Map<string, RecentSetupNumber>();

  for (const session of ordered) {
    for (const ex of session.exercises) {
      if (ex.sets.length === 0) continue;
      const nameKey = ex.exerciseName.trim().toLowerCase();
      const setupLabel = rowSetupLabel(ex);
      const loadBasis = rowLoadBasis(ex);
      const top = topSetByTotalLoad(ex.sets, loadBasis);
      out.set(nameKey, {
        key: setupKey(ex.exerciseName, setupLabel),
        exerciseName: ex.exerciseName,
        setupLabel,
        loadBasis,
        weightKg: top.weight,
        totalWeightKg: top.totalWeightKg,
        reps: top.reps,
        sets: ex.sets.length,
        startedAt: session.startedAt,
      });
    }
  }

  return out;
}

/** The muscle groups (chart-round-two vocabulary, derived from slugs). */
export const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core'] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

const GROUP_OF_MUSCLE: Record<string, MuscleGroup> = {
  chest: 'chest', 'upper-chest': 'chest', 'lower-chest': 'chest',
  'upper-back': 'back', lats: 'back', 'lower-back': 'back', traps: 'back', rhomboids: 'back',
  'front-delts': 'shoulders', 'side-delts': 'shoulders', 'rear-delts': 'shoulders',
  biceps: 'arms', triceps: 'arms', forearms: 'arms',
  quads: 'legs', hamstrings: 'legs', glutes: 'legs', calves: 'legs', tibialis: 'legs',
  abs: 'core', 'lower-abs': 'core', obliques: 'core',
};

/** One week's credited volume split by muscle group. */
export interface GroupWeekVolume {
  weekStart: string;
  byGroup: Record<MuscleGroup, number>;
  total: number;
}

/**
 * Weekly volume by muscle group (primaries full, secondaries half),
 * Monday-start weeks, oldest→latest, capped to `weeks` most recent.
 */
export function deriveWeeklyGroupVolume(
  sessions: ReadonlyArray<PlanSession>,
  weeks = 10,
): GroupWeekVolume[] {
  const byWeek = new Map<string, Record<MuscleGroup, number>>();
  for (const session of sessions) {
    let week: Record<MuscleGroup, number> | undefined;
    for (const ex of session.exercises) {
      const entry = CATALOG_BY_NAME.get(ex.exerciseName.trim().toLowerCase());
      if (!entry) continue;
      const basis = rowLoadBasis(ex);
      const volume = ex.sets.reduce(
        (n, s) =>
          n +
          setVolumeKg(
            { reps: s.reps ?? null, weight: s.weight ?? null },
            basis,
            undefined,
            volumeEachSide(ex),
          ),
        0,
      );
      if (volume <= 0) continue;
      week ??= { chest: 0, back: 0, shoulders: 0, arms: 0, legs: 0, core: 0 };
      for (const m of entry.primaryMuscles) {
        const g = GROUP_OF_MUSCLE[m];
        if (g) week[g] += volume;
      }
      for (const m of entry.secondaryMuscles) {
        const g = GROUP_OF_MUSCLE[m];
        if (g) week[g] += volume * 0.5;
      }
    }
    if (!week) continue;
    const key = weekKey(session.startedAt);
    const existing = byWeek.get(key);
    if (existing) {
      for (const g of MUSCLE_GROUPS) existing[g] += week[g];
    } else {
      byWeek.set(key, week);
    }
  }
  return [...byWeek.entries()]
    .map(([weekStart, byGroup]) => ({
      weekStart,
      byGroup,
      total: MUSCLE_GROUPS.reduce((n, g) => n + byGroup[g], 0),
    }))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
    .slice(-weeks);
}


// ── THE PLAN'S SHARE (the timetable's muscle breakdown) ────────────────

export interface PlanMuscleShareRow {
  muscle: MuscleSlug;
  /** Programmed set-count credit (primary muscles, per slot). */
  sets: number;
  /** Share of the day's programmed work, 0–100 (rounded). */
  share: number;
}

/**
 * A day-plan's muscle share, computed at read from the SLOTS the
 * program authors: each slot credits its programmed set count (max,
 * else min) to each of its primary muscles. The timetable prints it as
 * GLYPH BARS — type as data (the register grid's own trick), never a
 * drawn chart. Sorted most-work-first, capped to `cap` rows.
 */
export function derivePlanMuscleShare(
  slots: ResolvedSlot[],
  cap = 5,
): PlanMuscleShareRow[] {
  const tally = new Map<MuscleSlug, number>();
  let total = 0;
  for (const slot of slots) {
    const sets = slot.sets[1] > 0 ? slot.sets[1] : slot.sets[0];
    for (const m of SYSTEM_EXERCISES_BY_SLUG[slot.exercise]?.primaryMuscles ?? []) {
      tally.set(m, (tally.get(m) ?? 0) + sets);
      total += sets;
    }
  }
  if (total === 0) return [];
  return [...tally.entries()]
    .map(([muscle, sets]) => ({ muscle, sets, share: Math.round((sets / total) * 100) }))
    .sort((a, b) => b.sets - a.sets)
    .slice(0, cap);
}
