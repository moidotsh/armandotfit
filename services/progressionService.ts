// services/progressionService.ts
// Dashboard summary + streaks — computed from raw session history at
// read time. Nothing aggregated is ever stored (the design forbids it).
// Pure derivations over rows the shared activity log already fetched.

import type { LoadBasis, ProgressionSummary, StreakInfo, TrainingSession } from '../shared/types';
import { e1rm } from './sessionMath';
import { setupKey, totalLoadKg } from './loadBasis';
import { rowLoadBasis, rowSetupLabel } from './setupPlan';

/** Local calendar date ('YYYY-MM-DD') of an ISO timestamp. */
function localDate(iso: string): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Consecutive-day streaks over a set of session dates (sorted input not
 * required). A day counts when ≥1 session started on it (local time).
 *
 * DECLARED DAYS OFF ARE NEUTRAL: a rest day-of-week the profile marks,
 * or a single marked sick date — neither extends nor breaks a run; the
 * streak measures the training days, not the calendar's mercy (a
 * Tue/Thu/Sat rest cadence or a flu Tuesday can no longer shred an
 * otherwise perfect run). Nothing declared ⇒ the strict
 * consecutive-day rule, unchanged.
 */
export function computeStreaks(
  startedAts: string[],
  restDows: readonly number[] = [],
  sickDates: readonly string[] = [],
): StreakInfo {
  const rest = new Set(restDows);
  const sick = new Set(sickDates);
  const days = new Set(startedAts.map(localDate));
  if (days.size === 0) return { current: 0, best: 0 };

  const sorted = Array.from(days).sort();
  let best = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(sorted[i - 1] + 'T12:00:00');
    const cur = new Date(sorted[i] + 'T12:00:00');
    // The gap between two training days keeps the run alive only when
    // every skipped day was declared off (rest dow or sick date).
    run = gapAllDeclaredOff(prev, cur, rest, sick) ? run + 1 : 1;
    if (run > best) best = run;
  }

  // Current streak counts back from today (or yesterday — a streak
  // survives until a TRAINING day fully passes without a session).
  // Declared days off read through: they never break the walk.
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  let current = 0;
  const cursor = new Date(today);
  if (!days.has(dateStr(cursor)) && !isDeclaredOff(cursor, rest, sick)) {
    cursor.setDate(cursor.getDate() - 1);
  }
  const floor = new Date(sorted[0] + 'T12:00:00');
  while (cursor.getTime() >= floor.getTime()) {
    if (days.has(dateStr(cursor))) current++;
    else if (!isDeclaredOff(cursor, rest, sick)) break;
    cursor.setDate(cursor.getDate() - 1);
  }

  return { current, best: Math.max(best, current) };
}

/** A declared day off: the profile's rest day-of-week, or a marked
 * sick date ('YYYY-MM-DD'). Either way, the calendar's mercy applies. */
function isDeclaredOff(d: Date, rest: ReadonlySet<number>, sick: ReadonlySet<string>): boolean {
  return rest.has(d.getDay()) || sick.has(dateStr(d));
}

/** Every calendar day STRICTLY BETWEEN prev and cur is a declared day
 * off — rest dow or sick date (noon-anchored dates + setDate
 * arithmetic — DST-safe). With nothing declared this is the plain
 * consecutive-day test. */
function gapAllDeclaredOff(
  prev: Date,
  cur: Date,
  rest: ReadonlySet<number>,
  sick: ReadonlySet<string>,
): boolean {
  const diff = Math.round((cur.getTime() - prev.getTime()) / 86_400_000);
  if (diff === 1) return true;
  if (rest.size === 0 && sick.size === 0) return false;
  for (let d = new Date(prev); d < cur; d.setDate(d.getDate() + 1)) {
    if (d.getTime() !== prev.getTime() && !isDeclaredOff(d, rest, sick)) return false;
  }
  return true;
}

function dateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Monday of the current week (local), 'YYYY-MM-DD'. */
function weekStart(): string {
  const d = new Date();
  const day = (d.getDay() + 6) % 7; // Mon = 0
  d.setDate(d.getDate() - day);
  return dateStr(d);
}

/**
 * Effective estimated 1RM in storage kilograms.
 * Loaded weight passes through `totalLoadKg`; any bodyweight component
 * (`bodyweightFactor * bodyweightKg`) is strictly additive in kilograms
 * and is never doubled for per-side lifts.
 */
export function effectiveE1rmKg(args: {
  weightKg: number;
  reps: number;
  loadBasis: LoadBasis;
  bodyweightKg?: number | null;
  bodyweightFactor?: number | null;
}): number {
  const loadedKg = totalLoadKg(args.weightKg, args.loadBasis);
  const bwAddKg =
    args.bodyweightFactor != null &&
    args.bodyweightFactor > 0 &&
    args.bodyweightKg != null &&
    args.bodyweightKg > 0
      ? args.bodyweightFactor * args.bodyweightKg
      : 0;
  return e1rm(loadedKg + bwAddKg, args.reps);
}

/** One movement + setup personal-best line — computed at read, never stored. */
export interface PersonalBest {
  /** Setup identity key: `setupKey(exerciseName, setupLabel)`. */
  key: string;
  exerciseName: string;
  /** Normalized setup label, or null for a plain setup. */
  setupLabel: string | null;
  /** Load basis of the winning set ('total' | 'per-side'). */
  loadBasis: LoadBasis;
  /** Best set's logged weight in storage kg (per-side if loadBasis === 'per-side'). */
  bestWeight: number;
  /** Best set's total load in storage kg (`totalLoadKg(bestWeight, loadBasis)`). */
  bestTotalKg: number;
  bestReps: number;
  /** Best set's estimated 1RM in storage kg (totalLoadKg + optional additive bodyweight). */
  bestE1rm: number;
  /** ISO of the session holding the best. */
  bestAt: string;
}

export interface PersonalBestExerciseRow {
  exerciseName: string;
  setupLabel?: string | null;
  loadBasis?: string | null;
  tags?: ReadonlyArray<string> | null;
  sets: ReadonlyArray<{ reps: number; weight: number }>;
}

export interface PersonalBestOptions {
  /**
   * Optional resolver returning the additive bodyweight contribution in kg
   * (`bodyweightFactor * bodyweightKg`) for an exercise at a session ISO.
   * Never doubled for per-side lifts.
   */
  bodyweightAddKg?: (exerciseName: string, sessionStartedAt: string) => number | null;
}

/**
 * Personal bests from history: one row per movement AND setup, keyed on
 * `setupKey(exerciseName, rowSetupLabel(row))`. Sets rank by Epley e1RM
 * over `totalLoadKg(weight, rowLoadBasis(row))` plus any additive
 * bodyweight contribution in kilograms.
 */
export function computePersonalBests(
  sessions: ReadonlyArray<{
    startedAt: string;
    exercises: ReadonlyArray<PersonalBestExerciseRow>;
  }>,
  options?: PersonalBestOptions,
): PersonalBest[] {
  const best = new Map<string, PersonalBest>();
  for (const session of sessions) {
    for (const ex of session.exercises) {
      if (!ex.exerciseName) continue;
      const rowMeta = {
        exerciseName: ex.exerciseName,
        setupLabel: ex.setupLabel,
        loadBasis: ex.loadBasis,
        tags: ex.tags,
        sets: [] as const,
      };
      const label = rowSetupLabel(rowMeta);
      const basis = rowLoadBasis(rowMeta);
      const key = setupKey(ex.exerciseName, label);
      const rawBwAdd = options?.bodyweightAddKg?.(ex.exerciseName, session.startedAt);
      const bwAddKg = rawBwAdd != null && rawBwAdd > 0 ? rawBwAdd : 0;

      for (const set of ex.sets) {
        const totalKg = totalLoadKg(set.weight, basis);
        const estimate = e1rm(totalKg + bwAddKg, set.reps);
        const current = best.get(key);
        if (!current || estimate > current.bestE1rm) {
          best.set(key, {
            key,
            exerciseName: ex.exerciseName,
            setupLabel: label,
            loadBasis: basis,
            bestWeight: set.weight,
            bestTotalKg: totalKg,
            bestReps: set.reps,
            bestE1rm: estimate,
            bestAt: session.startedAt,
          });
        }
      }
    }
  }
  return [...best.values()].sort((a, b) => b.bestE1rm - a.bestE1rm);
}

/** A fallen record: the session where one `(movement, setup)` best first moved. */
export interface PrEvent {
  /** Setup identity key: `setupKey(exerciseName, setupLabel)`. */
  key: string;
  at: number;
  exerciseName: string;
  /** Normalized setup label, or null for a plain setup. */
  setupLabel: string | null;
  /** Load basis of the record-setting block. */
  loadBasis: LoadBasis;
  /** Logged top-set weight (kg, storage; per-side if loadBasis === 'per-side'). */
  weight: number;
  /** Total load of the top set in storage kg (`totalLoadKg(weight, loadBasis)`). */
  totalWeightKg: number;
  reps: number;
}

export interface PrTimelineExerciseRow {
  exerciseName: string;
  setupLabel?: string | null;
  loadBasis?: string | null;
  tags?: ReadonlyArray<string> | null;
  sets: ReadonlyArray<{ weight: number | null; reps: number | null }>;
}

/**
 * The PR timeline per setup: walking history oldest→latest per
 * `setupKey(exerciseName, rowSetupLabel(row))`, every block that raises
 * that setup's best `totalLoadKg` is a record. Returns latest-first, capped.
 */
export function derivePrTimeline(
  sessions: ReadonlyArray<{
    startedAt: string;
    exercises: ReadonlyArray<PrTimelineExerciseRow>;
  }>,
  cap = 8,
): PrEvent[] {
  const ordered = sessions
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
    });

  const best = new Map<string, number>();
  const events: PrEvent[] = [];

  for (const { session } of ordered) {
    const at = new Date(session.startedAt).getTime();
    for (const ex of session.exercises) {
      if (!ex.exerciseName || ex.sets.length === 0) continue;
      const rowMeta = {
        exerciseName: ex.exerciseName,
        setupLabel: ex.setupLabel,
        loadBasis: ex.loadBasis,
        tags: ex.tags,
        sets: [] as const,
      };
      const label = rowSetupLabel(rowMeta);
      const basis = rowLoadBasis(rowMeta);
      const key = setupKey(ex.exerciseName, label);

      let topWeight = 0;
      let topTotalKg = 0;
      let topReps = 0;
      for (const s of ex.sets) {
        const w = s.weight ?? 0;
        if (w <= 0) continue;
        const total = totalLoadKg(w, basis);
        const r = s.reps ?? 0;
        if (total > topTotalKg || (total === topTotalKg && r > topReps)) {
          topWeight = w;
          topTotalKg = total;
          topReps = r;
        }
      }
      if (topTotalKg <= 0) continue;

      const prev = best.get(key) ?? 0;
      if (topTotalKg > prev) {
        best.set(key, topTotalKg);
        events.push({
          key,
          at,
          exerciseName: ex.exerciseName,
          setupLabel: label,
          loadBasis: basis,
          weight: topWeight,
          totalWeightKg: topTotalKg,
          reps: topReps,
        });
      }
    }
  }

  return events.reverse().slice(0, cap);
}

export class ProgressionService {
  /**
   * Home-dashboard summary over the shared activity log. Zeros across
   * the board for fresh accounts. `restDays` (the profile's declared
   * day-of-week rest marks) and `sickDays` (marked 'YYYY-MM-DD' dates)
   * stay neutral inside the streak.
   */
  static summarizeActivity(
    sessions: ReadonlyArray<Pick<TrainingSession, 'startedAt'>>,
    restDays: readonly number[] = [],
    sickDays: readonly string[] = [],
  ): ProgressionSummary {
    const startedAts = sessions.map((s) => s.startedAt);
    const ws = weekStart();
    const thisWeek = sessions.filter((s) => localDate(s.startedAt) >= ws).length;
    return {
      streak: computeStreaks(startedAts, restDays, sickDays),
      totalSessions: sessions.length,
      thisWeekSessions: thisWeek,
      lastSessionDate: sessions[0]?.startedAt ?? null,
    };
  }
}

/**
 * THE PRIOR RECORD: the all-time top LOADED total weight (`totalLoadKg`)
 * per `(movement, setup)` key (`setupKey(exerciseName, rowSetupLabel(row))`),
 * from sessions that started strictly BEFORE `startedBeforeIso`.
 * The session being viewed can never inflate its own bar.
 * Bodyweight sets (weight 0/null) contribute nothing.
 */
export function derivePriorTopSets(
  sessions: ReadonlyArray<{
    startedAt: string;
    exercises: ReadonlyArray<{
      exerciseName: string;
      setupLabel?: string | null;
      loadBasis?: string | null;
      tags?: ReadonlyArray<string> | null;
      sets: ReadonlyArray<{ weight: number | null; reps?: number | null }>;
    }>;
  }>,
  startedBeforeIso: string,
): Map<string, number> {
  const cutoff = new Date(startedBeforeIso).getTime();
  const map = new Map<string, number>();
  for (const session of sessions) {
    if (new Date(session.startedAt).getTime() >= cutoff) continue;
    for (const ex of session.exercises) {
      if (!ex.exerciseName) continue;
      const rowMeta = {
        exerciseName: ex.exerciseName,
        setupLabel: ex.setupLabel,
        loadBasis: ex.loadBasis,
        tags: ex.tags,
        sets: [] as const,
      };
      const label = rowSetupLabel(rowMeta);
      const basis = rowLoadBasis(rowMeta);
      const key = setupKey(ex.exerciseName, label);
      for (const set of ex.sets) {
        const w = set.weight ?? 0;
        if (w > 0) {
          const total = totalLoadKg(w, basis);
          map.set(key, Math.max(map.get(key) ?? 0, total));
        }
      }
    }
  }
  return map;
}

export default ProgressionService;
