// services/setupPlan.ts
// Pure per-setup list, default resolution, plan replay, slot prescription,
// record derivation, and Floor copy builders.

import {
  MAX_CLIMBS_PER_WEIGHT,
  RATING_GLYPH,
  REP_LADDER,
  rangeLabel,
  rungOf,
  capRungFor,
  type EffortRating,
  type Rung,
} from './progressionEngine';
import {
  defaultLoadBasis,
  fromTotalLoadKg,
  isLoadBasisLocked,
  legacyBasisFromTags,
  legacySetupFromTags,
  normalizeLoadBasis,
  normalizeSetupLabel,
  setupKey,
  stepInTotalKg,
  totalLoadKg,
  resolveEachSide,
  type LoadBasis,
  type SideExercise,
  type SideWord,
} from './loadBasis';
import { PROGRESSION_BANDS, SYSTEM_EXERCISES, SYSTEM_EXERCISES_BY_SLUG } from '../shared/exercises';
import type { ProgramSlotOverride, WeightUnit } from '../shared/types';
import {
  fromDisplayWeight,
  joinFacts,
  roundDisplayWeight,
  toDisplayWeight,
  weightStep,
} from '../utils';

// Existing typographic characters copied verbatim from Floor.tsx,
// TheLogger.tsx, and progressionEngine.ts so one screen keeps one convention.
export const COPY_MULTIPLY = '\u00D7'; // U+00D7 MULTIPLICATION SIGN
export const COPY_RANGE_DASH = '\u2013'; // U+2013 EN DASH
export const COPY_MIDDOT = '\u00B7'; // U+00B7 MIDDLE DOT

const MS_PER_DAY = 86_400_000;

// ── Input shapes ────────────────────────────────────────────────────────

export interface PlanSet {
  weight: number | null;
  reps: number | null;
}

export interface PlanExerciseRow {
  exerciseName: string;
  setupLabel?: string | null;
  loadBasis?: string | null;
  /** The stored equipment unit ('lb' | 'kg'; null or absent on older rows). */
  loadUnit?: string | null;
  /** Run 20a - the stored sides fact (true: a rep on each side; null or
   *  absent on older rows, and the lift's default then decides). */
  eachSide?: boolean | null;
  tags?: ReadonlyArray<string> | null;
  rating?: string | null;
  /** Q33 - the Today range the station printed when the row was saved
   *  (`rangeLabel` text); null or absent on rows before the column. */
  targetRange?: string | null;
  sets: ReadonlyArray<PlanSet>;
}

export interface PlanSession {
  startedAt: string;
  exercises: ReadonlyArray<PlanExerciseRow>;
}

// ── Output shapes ───────────────────────────────────────────────────────

export interface SetupSummary {
  key: string;
  label: string | null;
  instanceCount: number;
  lastAt: string;
  lastWeightKg: number | null;
  lastReps: number;
  lastRating: EffortRating | null;
  basis: LoadBasis;
  /** The unit of the setup's most recent row ('lb' | 'kg'); null when
   *  none of its rows carries one, and the station then reads in the
   *  lifter's own unit (resolveStationUnit). */
  unit: WeightUnit | null;
  /** Run 20a - the sides fact of the setup's most recent row (true /
   *  false); null when none of its rows carries one, and the station
   *  then resolves the lift's default (resolveEachSide). */
  eachSide: boolean | null;
  recordTotalKg: number | null;
}

export interface ResolveDefaultSetupArgs {
  sessions: ReadonlyArray<PlanSession>;
  exerciseName: string;
  pinnedLabel?: string | null;
  authoredLabel?: string | null;
  catalogBasis: LoadBasis;
}

export interface DefaultSetupResolution {
  label: string | null;
  loadBasis: LoadBasis;
  source: 'pinned' | 'recent' | 'authored' | 'plain';
}

export type PlanReason =
  | 'first_time'
  | 'reps_climbed'
  | 'weight_up'
  | 'reps_dropped'
  | 'weight_down'
  | 'holding'
  | 'deload';

export interface PlanResult {
  last: {
    at: string;
    weightKg: number | null;
    reps: number;
    range: Rung;
    rating: EffortRating | null;
  } | null;
  today: {
    weightKg: number | null;
    range: Rung;
    reps: number;
    reason: PlanReason;
    prevRange: Rung | null;
    stepKg: number;
  };
  instanceCount: number;
  /** Q32 - the stall read: trailing instances at Today's weight rated
   *  `right` with top-set reps at the rung's high end; null when none. */
  stall: { count: number; atCeiling: boolean } | null;
  /** Q33 - the range the last session's station printed, when it differs
   *  from the range today's origin assigns that session (the Rx or the
   *  setup moved underneath the plan); null when equal or unrecorded. */
  rangeWas: string | null;
}

export interface DerivePlanArgs {
  sessions: ReadonlyArray<PlanSession>;
  exerciseName: string;
  setupLabel: string | null;
  loadBasis: LoadBasis;
  /** The slot's Rx (the origin). Absent: the lift's band origin (Q37,
   *  `shared/exercises/progressionBands.ts`), else 8–10. */
  originRange?: readonly [number, number];
  stepKg: number;
  /** The slot's authored rep-range cap (`SplitSlot.repsCap`); absent, the
   *  lift's band cap, else the origin plus two rungs. See `capRungFor`. */
  repsCap?: readonly [number, number];
  deload?: boolean;
}

/** The origin every plan falls back to: a lift with no band and no Rx. */
export const DEFAULT_ORIGIN: Rung = [8, 10];

/** Q37 - the two numbers every plan read shares: the slot's Rx and `repsCap`
 *  win; else the lift's band (by NAME); else 8–10 with the engine's default
 *  cap. `derivePlan` resolves them itself; the Floor resolves once so its
 *  deload and copy read the same pair. */
export function resolvePlanBand(args: {
  exerciseName?: string;
  originRange?: Rung;
  repsCap?: Rung;
}): { originRange: Rung; repsCap?: Rung } {
  const band = args.exerciseName ? PROGRESSION_BANDS.get(args.exerciseName) : undefined;
  return {
    originRange: args.originRange ?? band?.origin ?? DEFAULT_ORIGIN,
    repsCap: args.repsCap ?? band?.cap,
  };
}

export interface SetupRecord {
  key: string;
  exerciseName: string;
  label: string | null;
  bestTotalKg: number;
  weightKg: number;
  reps: number;
  at: string;
}

export type PlanTone = 'ink' | 'secondary' | 'muted';

export interface StationCopyLastInput {
  weightDisplay: string;
  reps: number;
  range: Rung;
  rating: EffortRating | null;
  at: string;
}

export interface StationCopyTodayInput {
  weightDisplay: string | null;
  range: Rung;
  reason: PlanReason;
  prevRange: Rung | null;
}

export interface StationCopyInput {
  setupLabel: string | null;
  last: StationCopyLastInput | null;
  today: StationCopyTodayInput;
  /** Q32 - the plan's stall read and the slot's origin range (the
   *  weight-up nudge returns to it); absent, no stall copy is built. */
  stall?: PlanResult['stall'];
  originRange?: readonly [number, number];
  /** Q33 - the plan's `rangeWas`; absent, no range-was line is built. */
  rangeWas?: string | null;
  stepDisplay: string;
  unit: 'lb' | 'kg';
  targetSets: number | null;
  loadBasis: LoadBasis;
  /** Run 20a - the station's sides, when a rep is done on each side:
   *  the caption gains the lift's word after `per hand` / `total`
   *  (`lb per hand, each leg`). Absent or not each-side: the caption is
   *  exactly as before. */
  side?: { eachSide: boolean; side: SideWord } | null;
  nowMs: number;
  planPrefix?: string;
}

export interface BoardRowItem {
  exerciseName: string;
  setupLabel?: string | null;
}

export interface StationCopy {
  setupLine: string | null;
  lastLine: string | null;
  planLine: string;
  kickerTarget: string;
  basisCaption: string;
  tone: PlanTone;
  // ── Structured copy (the d04 station block) — additive, derived in the
  // same function from the same inputs as the lines above. A bodyweight
  // station (no working weight) prints its figure as "x 10" / "x 8–10".
  /** "37.5 x 10" in the display unit, or null with no history. */
  lastFigure: string | null;
  /** "Just right · today" (verdict word · day word), "Unrated · today", or null. */
  lastNote: string | null;
  /** "37.5 x 8–10" (the plan's weight and range, or the reps for a bodyweight station). */
  todayFigure: string;
  /** Holding | First time | Reps climb | Weight up {step} {unit} | Reps drop | Weight down {step} {unit} | Deload. */
  todayReason: string;
  /** True for every reason except Holding and First time. */
  todayChanged: boolean;
  /** Q32 - `3rd session at 130 lb × 10–12`, from the second session; null otherwise. */
  stallLine: string | null;
  /** Q32 - `12–15 at 130 lb · REPS UP` or `135 lb × 10–12 · WEIGHT UP 5 lb`; null when not stalled. */
  nudgeLine: string | null;
  /** Q33 - `Range was 8–10` under Today when the last session printed a
   *  range today's origin does not give it; null otherwise. */
  rangeWas: string | null;
}

/** `1st`, `2nd`, `3rd`, `4th`, `11th`-`13th` take `th`. */
function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export interface PrescribeSlotInput {
  /** Catalog slug (e.g. 'lat-pulldown'). */
  exerciseSlug: string;
  /** Coarse display name (e.g. 'Lat Pulldown'). */
  exerciseName: string;
  /** Programmed set range [min, max]. */
  sets: readonly [number, number];
  /** Programmed rep range [min, max]. */
  reps: readonly [number, number];
  /** Authored setup label for first use (slot.setupLabel ?? null). */
  authoredLabel?: string | null;
  /** Optional override map key (liveSlotKey) for looking up a pinned override. */
  overrideKey?: string;
}

export interface PrescribeSlotArgs {
  slot: PrescribeSlotInput;
  sessions: ReadonlyArray<PlanSession>;
  overrides?: Readonly<Record<string, ProgramSlotOverride>>;
  unit: WeightUnit;
  deload?: boolean;
  /** Optional timestamp (ms) for buildStationCopy recency tokens; defaults to Date.now(). */
  nowMs?: number;
}

export interface SlotPrescription {
  /** Resolved setup label for this slot (null = plain setup). */
  setupLabel: string | null;
  /** How the setup was chosen (pinned, recent, authored, plain). */
  setupSource: DefaultSetupResolution['source'];
  /** Resolved load basis for this slot ('total' | 'per-side'). */
  loadBasis: LoadBasis;
  /** Today's target weight in display units (rounded), or null when unset. */
  weightDisplay: number | null;
  /** Today's target rep range (origin rung when first_time or deload). */
  range: Rung;
  /** Underlying plan reason. */
  reason: PlanReason;
  /**
   * Floor-matched progression reason text for Home rows:
   * - reps_climbed -> 'REPS UP (WAS 8–10)'
   * - weight_up    -> 'WEIGHT UP (+5 LB)'
   * - reps_dropped -> 'REPS DOWN (WAS 10–12)'
   * - weight_down  -> 'WEIGHT DOWN (-5 LB)'
   * - holding / first_time / deload -> null
   */
  reasonText: string | null;
  /**
   * Formatted target figure for Home and split-picker rows:
   * - Loaded normal:  '300 × 10–12'
   * - Loaded deload:  '300 × 8'
   * - Unset normal:   '8–10'
   * - Unset deload:   '8'
   */
  figure: string;
  /** True when no working load exists (weight is null or 0). */
  figureMuted: boolean;
  /** Muted metadata line for Home (setup label, per-side basis, reason words). */
  homeMeta: string | null;
  /** Muted metadata line for the split picker (setup label when non-plain). */
  pickerMeta: string | null;
  /** Full underlying PlanResult (with deload applied). */
  plan: PlanResult;
  /** Full Floor copy lines from buildStationCopy. */
  copy: StationCopy;
}

// ── Row accessors ───────────────────────────────────────────────────────

export function rowSetupLabel(row: PlanExerciseRow): string | null {
  if (typeof row.setupLabel === 'string') {
    return normalizeSetupLabel(row.setupLabel);
  }
  return legacySetupFromTags(row.tags);
}

export function rowLoadBasis(row: PlanExerciseRow): LoadBasis {
  if (row.loadBasis != null) {
    return normalizeLoadBasis(row.loadBasis);
  }
  return legacyBasisFromTags(row.tags);
}

/** A row's equipment unit: the stored `loadUnit` when it is the
 *  vocabulary ('lb' | 'kg'), else null. No legacy fallback and nothing
 *  read from the catalog - null means the lifter's own unit. */
export function rowLoadUnit(row: PlanExerciseRow): WeightUnit | null {
  if (row.loadUnit === 'lb' || row.loadUnit === 'kg') return row.loadUnit;
  return null;
}

/** Run 20a - a row's stored sides fact: true or false exactly as the
 *  column has it, else null (a row saved before it). */
export function rowEachSideValue(row: PlanExerciseRow): boolean | null {
  return typeof row.eachSide === 'boolean' ? row.eachSide : null;
}

/** Run 20a - a row's sides by the rule (history reads by it): the stored
 *  `each_side`, else the lift's default (`defaultEachSide`). A legacy
 *  row on a unilateral lift resolves each-side; on a bilateral lift,
 *  not. No row is rewritten. */
export function rowEachSide(
  row: PlanExerciseRow,
  exercise: SideExercise | null | undefined,
): boolean {
  return resolveEachSide(rowEachSideValue(row), exercise);
}

/** The station unit, resolved once per station: the setup's own unit
 *  (the unit of its most recent row), else the lifter's. */
export function resolveStationUnit(
  setupUnit: WeightUnit | null,
  lifterUnit: WeightUnit,
): WeightUnit {
  return setupUnit ?? lifterUnit;
}

// ── Internal helpers ────────────────────────────────────────────────────

function parseRating(rating: string | null | undefined): EffortRating | null {
  if (rating === 'light' || rating === 'right' || rating === 'heavy') {
    return rating;
  }
  return null;
}

function normalizeExerciseName(name: string): string {
  return name.trim().toLowerCase();
}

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

function topSetOf(sets: ReadonlyArray<PlanSet>): { weight: number; reps: number } {
  let bestWeight = -1;
  let bestReps = 0;

  for (const set of sets) {
    const w = set.weight ?? 0;
    const r = set.reps ?? 0;
    if (w > bestWeight || (w === bestWeight && r > bestReps)) {
      bestWeight = w;
      bestReps = r;
    }
  }

  return {
    weight: bestWeight < 0 ? 0 : bestWeight,
    reps: bestReps,
  };
}

function sameRung(a: Rung, b: Rung): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function recencyToken(isoDate: string, nowMs: number): string {
  const sessionDate = new Date(isoDate);
  const nowDate = new Date(nowMs);
  if (Number.isNaN(sessionDate.getTime()) || Number.isNaN(nowDate.getTime())) {
    return 'TODAY';
  }
  const sessionLocalDay = Date.UTC(
    sessionDate.getFullYear(),
    sessionDate.getMonth(),
    sessionDate.getDate(),
  );
  const nowLocalDay = Date.UTC(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  );
  const days = Math.max(0, Math.round((nowLocalDay - sessionLocalDay) / MS_PER_DAY));
  if (days === 0) return 'TODAY';
  if (days === 1) return '1D AGO';
  return `${days}D AGO`;
}

// ── Setup list ──────────────────────────────────────────────────────────

export function deriveSetupList(
  sessions: ReadonlyArray<PlanSession>,
  exerciseName: string,
): SetupSummary[] {
  const targetExercise = normalizeExerciseName(exerciseName);
  const ordered = sortSessionsAsc(sessions);

  const byKey = new Map<string, { summary: SetupSummary; lastSeq: number }>();
  let seq = 0;

  for (const session of ordered) {
    for (const row of session.exercises) {
      if (normalizeExerciseName(row.exerciseName) !== targetExercise) continue;

      seq += 1;
      const label = rowSetupLabel(row);
      const key = setupKey(row.exerciseName, label);
      const basis = rowLoadBasis(row);
      const unit = rowLoadUnit(row);
      const eachSide = rowEachSideValue(row);
      const hasSets = row.sets.length > 0;
      const rating = parseRating(row.rating);

      let entry = byKey.get(key);
      if (!entry) {
        entry = {
          summary: {
            key,
            label,
            instanceCount: 0,
            lastAt: session.startedAt,
            lastWeightKg: null,
            lastReps: 0,
            lastRating: rating,
            basis,
            unit,
            eachSide,
            recordTotalKg: null,
          },
          lastSeq: seq,
        };
        byKey.set(key, entry);
      }

      entry.summary.label = label;
      entry.summary.lastAt = session.startedAt;
      entry.summary.basis = basis;
      entry.summary.unit = unit;
      entry.summary.eachSide = eachSide;
      entry.lastSeq = seq;

      if (hasSets) {
        const top = topSetOf(row.sets);
        entry.summary.instanceCount += 1;
        entry.summary.lastWeightKg = top.weight;
        entry.summary.lastReps = top.reps;
        entry.summary.lastRating = rating;

        for (const set of row.sets) {
          const w = set.weight ?? 0;
          if (w <= 0) continue;
          const totalKg = totalLoadKg(w, basis);
          if (
            entry.summary.recordTotalKg === null ||
            totalKg > entry.summary.recordTotalKg
          ) {
            entry.summary.recordTotalKg = totalKg;
          }
        }
      }
    }
  }

  return Array.from(byKey.values())
    .sort((a, b) => b.lastSeq - a.lastSeq)
    .map((entry) => entry.summary);
}

// ── Default setup resolution ────────────────────────────────────────────

export function resolveDefaultSetup(
  args: ResolveDefaultSetupArgs,
): DefaultSetupResolution {
  const setups = deriveSetupList(args.sessions, args.exerciseName);

  let label: string | null;
  let source: DefaultSetupResolution['source'];

  if (args.pinnedLabel !== undefined) {
    label = normalizeSetupLabel(args.pinnedLabel);
    source = 'pinned';
  } else if (setups.length > 0) {
    label = setups[0].label;
    source = 'recent';
  } else {
    const authored = normalizeSetupLabel(args.authoredLabel);
    if (authored !== null) {
      label = authored;
      source = 'authored';
    } else {
      label = null;
      source = 'plain';
    }
  }

  const chosenKey = setupKey(args.exerciseName, label);
  const existing = setups.find((item) => item.key === chosenKey);
  const loadBasis = existing ? existing.basis : args.catalogBasis;

  return { label, loadBasis, source };
}

// ── Station plan derivation ─────────────────────────────────────────────

export function derivePlan(args: DerivePlanArgs): PlanResult {
  const {
    sessions,
    exerciseName,
    setupLabel,
    loadBasis,
    stepKg,
    deload = false,
  } = args;
  const { originRange, repsCap } = resolvePlanBand(args);

  const targetKey = setupKey(exerciseName, setupLabel);
  const ordered = sortSessionsAsc(sessions);

  const instances: Array<{
    at: string;
    totalKg: number;
    reps: number;
    rating: EffortRating | null;
    targetRange: string | null;
  }> = [];

  for (const session of ordered) {
    for (const row of session.exercises) {
      if (setupKey(row.exerciseName, rowSetupLabel(row)) !== targetKey) continue;
      if (row.sets.length === 0) continue;
      const top = topSetOf(row.sets);
      const basis = rowLoadBasis(row);
      instances.push({
        at: session.startedAt,
        totalKg: totalLoadKg(top.weight, basis),
        reps: top.reps,
        rating: parseRating(row.rating),
        targetRange: row.targetRange ?? null,
      });
    }
  }

  const origin = rungOf(originRange);
  const originRung = REP_LADDER[origin];
  // An authored cap is a RUNG the climb never passes (a manual weight jump
  // resets the count, not the band). A slot that names none keeps the
  // count-based default: two climbs per weight, up to the top of the ladder.
  const capRung = repsCap ? capRungFor(origin, repsCap) : REP_LADDER.length - 1;
  const maxClimbs = repsCap ? capRung - origin : MAX_CLIMBS_PER_WEIGHT;

  if (instances.length === 0) {
    return {
      last: null,
      today: {
        weightKg: null,
        range: originRung,
        reps: originRung[0],
        reason: 'first_time',
        prevRange: null,
        stepKg,
      },
      instanceCount: 0,
      stall: null,
      rangeWas: null,
    };
  }

  const totalStep = stepInTotalKg(stepKg, loadBasis);
  // Q47 (owner, 2026-12-26): history awareness — the last session's
  // printed range or the reps actually performed place today at least at
  // that rung (`10–12 and 12 reps` never drops back to `8–10`). A
  // session rated Too heavy keeps its drop.
  const rungFromPrintedRange = (label: string | null): number | null => {
    if (!label) return null;
    const norm = label.trim().replace('-', '–');
    const idx = REP_LADDER.findIndex((r) => rangeLabel(r) === norm);
    return idx >= 0 ? idx : null;
  };
  const rungForReps = (reps: number): number => {
    const idx = REP_LADDER.findIndex((r) => reps <= r[1]);
    return idx >= 0 ? idx : REP_LADDER.length - 1;
  };
  let weight: number | null = null;
  let rung = origin;
  let climbs = 0;
  let reason: PlanReason = 'holding';
  let lastRangeHere: Rung = originRung;
  let stallCount = 0;

  for (let i = 0; i < instances.length; i += 1) {
    const instance = instances[i];
    const isLast = i === instances.length - 1;

    if (weight === null) {
      weight = instance.totalKg;
    } else {
      const changed =
        totalStep > 0
          ? Math.abs(instance.totalKg - weight) >= totalStep * 0.5
          : instance.totalKg !== weight;
      if (changed) {
        weight = instance.totalKg;
        climbs = 0;
        stallCount = 0;
      }
    }

    const rangeHere = REP_LADDER[rung];
    lastRangeHere = rangeHere;

    if (instance.rating === 'light') {
      if (climbs < maxClimbs && rung < capRung) {
        rung += 1;
        climbs += 1;
        reason = 'reps_climbed';
      } else if (deload && isLast) {
        rung = origin;
        climbs = 0;
        reason = 'deload';
      } else {
        weight += totalStep;
        rung = origin;
        climbs = 0;
        reason = 'weight_up';
      }
    } else if (instance.rating === 'heavy') {
      if (rung > origin) {
        rung -= 1;
        climbs = Math.max(0, climbs - 1);
        reason = 'reps_dropped';
      } else {
        weight = Math.max(0, weight - totalStep);
        rung = origin;
        climbs = 0;
        reason = 'weight_down';
      }
    } else {
      reason = 'holding';
    }
    if (instance.rating === 'right' && instance.reps >= rangeHere[1]) {
      stallCount += 1;
    } else {
      stallCount = 0;
    }
  }

  const finalInstance = instances[instances.length - 1];
  // Only at the SAME weight: a weight step resets the climb, so reps/range
  // done at the old weight never hold the new weight at a higher rung.
  const sameWeightAsToday =
    weight !== null && Math.abs(finalInstance.totalKg - weight) < 1e-9;
  if (finalInstance.rating !== 'heavy' && reason !== 'deload' && sameWeightAsToday) {
    const printed = rungFromPrintedRange(finalInstance.targetRange);
    // The reps performed place the rung only when the session was rated
    // Just right (Too light already climbs; Heavy drops; unrated holds).
    const performed =
      finalInstance.rating === 'right' ? rungForReps(finalInstance.reps) : -1;
    const implied = Math.max(printed ?? -1, performed);
    if (implied > rung) {
      rung = Math.min(capRung, implied);
      lastRangeHere = REP_LADDER[rung];
    }
  }
  const last = {
    at: finalInstance.at,
    weightKg: fromTotalLoadKg(finalInstance.totalKg, loadBasis),
    reps: finalInstance.reps,
    range: lastRangeHere,
    rating: finalInstance.rating,
  };

  const todayRange = REP_LADDER[rung];
  const prevRange = sameRung(last.range, todayRange) ? null : last.range;
  const todayWeightKg = weight === null ? null : fromTotalLoadKg(weight, loadBasis);
  const todayReps = reason === 'holding' ? last.reps : todayRange[0];

  return {
    last,
    today: {
      weightKg: todayWeightKg,
      range: todayRange,
      reps: todayReps,
      reason,
      prevRange,
      stepKg,
    },
    instanceCount: instances.length,
    stall:
      stallCount > 0
        ? {
            count: stallCount,
            atCeiling: climbs >= maxClimbs || rung >= capRung,
          }
        : null,
    // Q33: what the last station printed vs what today's origin gives it.
    rangeWas:
      finalInstance.targetRange != null &&
      finalInstance.targetRange !== rangeLabel(last.range)
        ? finalInstance.targetRange
        : null,
  };
}

export interface DerivePlanWithBlockArgs extends DerivePlanArgs {
  /** Current in-progress station block (or blocks) appended as the newest instance. */
  currentBlock: PlanExerciseRow | ReadonlyArray<PlanExerciseRow>;
  /** Optional ISO timestamp for the appended session (defaults strictly newer than history). */
  nowIso?: string;
}

/**
 * Pure helper (D3): runs `derivePlan` on settled history plus the current
 * live block(s) appended as the newest session instance. Blocks with no
 * filled sets are ignored so an empty block changes nothing.
 */
export function derivePlanWithCurrentBlock(
  args: DerivePlanWithBlockArgs,
): PlanResult {
  const { currentBlock, nowIso, ...planArgs } = args;
  const rawBlocks: ReadonlyArray<PlanExerciseRow> = Array.isArray(currentBlock)
    ? currentBlock
    : [currentBlock];
  const populatedBlocks: PlanExerciseRow[] = [];

  for (const block of rawBlocks) {
    const filledSets = block.sets.filter(
      (s) => s.weight != null && s.reps != null,
    );
    if (filledSets.length > 0) {
      populatedBlocks.push({ ...block, sets: filledSets });
    }
  }

  if (populatedBlocks.length === 0) {
    return derivePlan(planArgs);
  }

  let latestMs = Date.now();
  for (const session of planArgs.sessions) {
    const ms = Date.parse(session.startedAt);
    if (Number.isFinite(ms) && ms >= latestMs) {
      latestMs = ms + 1000;
    }
  }

  const sessions: PlanSession[] = [
    ...planArgs.sessions,
    {
      startedAt: nowIso ?? new Date(latestMs).toISOString(),
      exercises: populatedBlocks,
    },
  ];

  return derivePlan({ ...planArgs, sessions });
}

/**
 * Pure helper (D4): during a deload week, the station shows and arms the
 * origin range's low end regardless of the plan's underlying reason.
 */
export function applyDeloadToPlan(
  plan: PlanResult,
  originRange: readonly [number, number],
  deload: boolean,
): PlanResult {
  if (!deload) return plan;
  const originRung = REP_LADDER[rungOf(originRange)];
  return {
    ...plan,
    today: {
      ...plan.today,
      range: originRung,
      reps: originRung[0],
      reason: 'deload',
      prevRange: null,
    },
  };
}

// ── Per-setup all-time records ──────────────────────────────────────────

export function deriveSetupRecords(
  sessions: ReadonlyArray<PlanSession>,
): Map<string, SetupRecord> {
  const ordered = sortSessionsAsc(sessions);

  const currentMeta = new Map<
    string,
    { basis: LoadBasis; label: string | null; exerciseName: string }
  >();
  const bestByKey = new Map<
    string,
    { bestTotalKg: number; reps: number; at: string }
  >();

  for (const session of ordered) {
    for (const row of session.exercises) {
      const label = rowSetupLabel(row);
      const key = setupKey(row.exerciseName, label);
      const basis = rowLoadBasis(row);

      currentMeta.set(key, {
        basis,
        label,
        exerciseName: row.exerciseName,
      });

      for (const set of row.sets) {
        const rawWeight = set.weight ?? 0;
        if (rawWeight <= 0) continue;
        const totalKg = totalLoadKg(rawWeight, basis);
        const existing = bestByKey.get(key);
        if (!existing || totalKg > existing.bestTotalKg) {
          bestByKey.set(key, {
            bestTotalKg: totalKg,
            reps: set.reps ?? 0,
            at: session.startedAt,
          });
        }
      }
    }
  }

  const records = new Map<string, SetupRecord>();
  for (const [key, best] of bestByKey.entries()) {
    const meta = currentMeta.get(key);
    if (!meta) continue;
    records.set(key, {
      key,
      exerciseName: meta.exerciseName,
      label: meta.label,
      bestTotalKg: best.bestTotalKg,
      weightKg: fromTotalLoadKg(best.bestTotalKg, meta.basis),
      reps: best.reps,
      at: best.at,
    });
  }

  return records;
}

// ── Copy builder ────────────────────────────────────────────────────────

function formatVerdict(rating: EffortRating | null): string {
  if (rating === 'light') return `${RATING_GLYPH.light} LIGHT`;
  if (rating === 'right') return `${RATING_GLYPH.right} RIGHT`;
  if (rating === 'heavy') return `${RATING_GLYPH.heavy} HEAVY`;
  return 'UNRATED';
}

/** The structured copy's verdict words (sentence case, no glyph). */
function formatVerdictWord(rating: EffortRating | null): string {
  if (rating === 'light') return 'Too light';
  if (rating === 'right') return 'Just right';
  if (rating === 'heavy') return 'Too heavy';
  return 'Unrated';
}

/** The day word the structured note uses — the lastLine recency token, lower-cased. */
function dayWord(isoDate: string, nowMs: number): string {
  return recencyToken(isoDate, nowMs).toLowerCase();
}

/** "37.5 × 10" — the figure in the display unit; no working load (null,
 *  '-' or 0 — a bodyweight station) prints "× 10", never a zero that
 *  means no data. */
function figureWithWeight(weightDisplay: string | null, repsToken: string): string {
  const load = weightDisplay == null ? NaN : Number(weightDisplay);
  return Number.isFinite(load) && load > 0
    ? `${weightDisplay} ${COPY_MULTIPLY} ${repsToken}`
    : `${COPY_MULTIPLY} ${repsToken}`;
}

/** The structured Today reason — one plain phrase per plan reason. */
function formatTodayReason(
  reason: PlanReason,
  stepDisplay: string,
  unit: WeightUnit,
): string {
  switch (reason) {
    case 'reps_climbed':
      return 'Reps climb';
    case 'weight_up':
      return `Weight up ${stepDisplay} ${unit}`;
    case 'reps_dropped':
      return 'Reps drop';
    case 'weight_down':
      return `Weight down ${stepDisplay} ${unit}`;
    case 'holding':
      return 'Holding';
    case 'first_time':
      return 'First time';
    case 'deload':
      return 'Deload';
  }
}

function toneForReason(reason: PlanReason): PlanTone {
  if (reason === 'reps_climbed' || reason === 'weight_up') return 'ink';
  if (reason === 'reps_dropped' || reason === 'weight_down') return 'secondary';
  return 'muted';
}

function formatProgressionReason(
  reason: PlanReason,
  prevRange: Rung | null,
  stepDisplay: string,
  unit: WeightUnit,
): string | null {
  const unitUpper = unit.toUpperCase();
  const prevRangeToken = prevRange ? rangeLabel(prevRange) : null;
  switch (reason) {
    case 'reps_climbed':
      return prevRangeToken ? `REPS UP (WAS ${prevRangeToken})` : 'REPS UP';
    case 'weight_up':
      return `WEIGHT UP (+${stepDisplay} ${unitUpper})`;
    case 'reps_dropped':
      return prevRangeToken ? `REPS DOWN (WAS ${prevRangeToken})` : 'REPS DOWN';
    case 'weight_down':
      return `WEIGHT DOWN (-${stepDisplay} ${unitUpper})`;
    case 'holding':
    case 'first_time':
    case 'deload':
      return null;
  }
}

export function buildStationCopy(input: StationCopyInput): StationCopy {
  const setupLine = normalizeSetupLabel(input.setupLabel);
  const basisWords = input.loadBasis === 'per-side' ? `${input.unit} per hand` : `${input.unit} total`;
  const basisCaption = input.side?.eachSide
    ? `${basisWords}, ${input.side.side}`
    : basisWords;
  const tone = toneForReason(input.today.reason);

  const lastLine = input.last
    ? `LAST ${input.last.weightDisplay}${COPY_MULTIPLY}${input.last.reps} (${rangeLabel(input.last.range)}), ${formatVerdict(input.last.rating)}, ${recencyToken(input.last.at, input.nowMs)}`
    : null;

  const weightToken = input.today.weightDisplay ?? '-';
  const rangeToken = rangeLabel(input.today.range);
  const progressionReason = formatProgressionReason(
    input.today.reason,
    input.today.prevRange,
    input.stepDisplay,
    input.unit,
  );

  const prefix = input.planPrefix ?? 'PLAN';
  let planLine: string;
  let kickerTarget: string;

  switch (input.today.reason) {
    case 'reps_climbed':
      planLine = `${prefix} ${weightToken}${COPY_MULTIPLY}${rangeToken}, ${progressionReason}`;
      kickerTarget = `target ${rangeToken}, reps climb`;
      break;
    case 'weight_up':
      planLine = `${prefix} ${weightToken}${COPY_MULTIPLY}${rangeToken}, ${progressionReason}`;
      kickerTarget = `target ${rangeToken}, weight up ${input.stepDisplay} ${input.unit}`;
      break;
    case 'reps_dropped':
      planLine = `${prefix} ${weightToken}${COPY_MULTIPLY}${rangeToken}, ${progressionReason}`;
      kickerTarget = `target ${rangeToken}, reps drop`;
      break;
    case 'weight_down':
      planLine = `${prefix} ${weightToken}${COPY_MULTIPLY}${rangeToken}, ${progressionReason}`;
      kickerTarget = `target ${rangeToken}, weight down ${input.stepDisplay} ${input.unit}`;
      break;
    case 'holding':
      planLine = `${prefix} ${weightToken}${COPY_MULTIPLY}${rangeToken}, HOLDING`;
      kickerTarget = `target ${rangeToken}`;
      break;
    case 'first_time': {
      const setsToken = input.targetSets != null ? String(input.targetSets) : '-';
      planLine = `${prefix} ${setsToken}${COPY_MULTIPLY}${rangeToken}, FIRST TIME`;
      kickerTarget = `target ${rangeToken}`;
      break;
    }
    case 'deload':
      planLine = `${prefix} ${weightToken}${COPY_MULTIPLY}${input.today.range[0]}, DELOAD`;
      kickerTarget = `target ${input.today.range[0]}, deload`;
      break;
  }

  // ── The structured copy (additive) — the same inputs again, in words.
  // The note joins through the fact join (middot + hair spaces).
  const lastFigure = input.last
    ? figureWithWeight(input.last.weightDisplay, String(input.last.reps))
    : null;
  const lastNote = input.last
    ? joinFacts([formatVerdictWord(input.last.rating), dayWord(input.last.at, input.nowMs)])
    : null;
  const todayFigure = figureWithWeight(
    input.today.weightDisplay,
    input.today.reason === 'deload'
      ? String(input.today.range[0])
      : rangeLabel(input.today.range),
  );
  const todayReason = formatTodayReason(
    input.today.reason,
    input.stepDisplay,
    input.unit,
  );
  const todayChanged = input.today.reason !== 'holding' && input.today.reason !== 'first_time';

  // Q32 - the stall read: from the second session at the same weight with
  // the bar met, say so and propose the next step, reps first (rung + 1),
  // else the weight step back at the origin range.
  const stall = input.stall != null && input.stall.count >= 2 ? input.stall : null;
  const stallWeight = Number(input.today.weightDisplay);
  const loaded = Number.isFinite(stallWeight) && stallWeight > 0;
  const weightWords = loaded ? `${input.today.weightDisplay} ${input.unit}` : null;
  let stallLine: string | null = null;
  let nudgeLine: string | null = null;
  if (stall) {
    // Q35 - the figure's own words (unit unnamed, as above it); the caller
    // names the unit for a partner when it differs from the signed-in lifter's.
    stallLine = `${ordinal(stall.count)} session at ${figureWithWeight(input.today.weightDisplay, rangeToken)}`;
    const rungIndex = rungOf(input.today.range);
    // Q47 (owner, 2026-12-26): the next line reads weight × reps, then
    // the change in the fewest words — `15 lb × 15–20 · +5 lb`,
    // `130 lb × 13–15 · reps up` — never the uppercase shout.
    if (stall.atCeiling) {
      const origin = input.originRange;
      if (loaded && origin) {
        nudgeLine = joinFacts([
          `${stallWeight + Number(input.stepDisplay)} ${input.unit} ${COPY_MULTIPLY} ${rangeLabel(origin)}`,
          `+${input.stepDisplay} ${input.unit}`,
        ]);
      }
    } else if (weightWords) {
      nudgeLine = joinFacts([
        `${input.today.weightDisplay} ${input.unit} ${COPY_MULTIPLY} ${rangeLabel(REP_LADDER[rungIndex + 1])}`,
        'reps up',
      ]);
    }
  }

  return {
    stallLine,
    nudgeLine,
    rangeWas: input.rangeWas ?? null,
    setupLine,
    lastLine,
    planLine,
    kickerTarget,
    basisCaption,
    tone,
    lastFigure,
    lastNote,
    todayFigure,
    todayReason,
    todayChanged,
  };
}

// ── Slot prescription (Home + split picker) ─────────────────────────────

function resolveCatalogEntry(exerciseSlug: string, exerciseName: string) {
  return (
    (exerciseSlug ? SYSTEM_EXERCISES_BY_SLUG[exerciseSlug] : undefined) ??
    SYSTEM_EXERCISES.find(
      (e) => e.name.toLowerCase() === exerciseName.trim().toLowerCase(),
    )
  );
}

/**
 * Pure per-setup prescription for one program slot (D1–D6).
 * Uses the exact same setup/basis precedence and plan replay as the Floor:
 * pinned override -> movement's most recent setup -> authored label -> plain,
 * with basis inherited from the setup's most recent row before the default
 * (`defaultLoadBasis`: total for every lift since d23, owner 2026-12-14;
 * barbell locked to total).
 */
export function prescribeSlot(args: PrescribeSlotArgs): SlotPrescription {
  const { slot, sessions, overrides, unit, deload = false, nowMs = Date.now() } = args;

  const ov =
    slot.overrideKey && overrides ? overrides[slot.overrideKey] : undefined;
  const pinnedLabel =
    ov && ov.setupLabel !== undefined
      ? normalizeSetupLabel(ov.setupLabel)
      : undefined;

  const catalog = resolveCatalogEntry(slot.exerciseSlug, slot.exerciseName);
  const modality = catalog?.modality ?? '';
  const catalogBasis = defaultLoadBasis({
    slug: catalog?.slug ?? slot.exerciseSlug,
    name: catalog?.name ?? slot.exerciseName,
    modality,
  });

  const resolved = resolveDefaultSetup({
    sessions,
    exerciseName: slot.exerciseName,
    pinnedLabel,
    authoredLabel: slot.authoredLabel,
    catalogBasis,
  });

  const loadBasis: LoadBasis = isLoadBasisLocked(modality)
    ? 'total'
    : resolved.loadBasis;

  const stepDisplayNum = weightStep(unit);
  const stepDisplay = String(stepDisplayNum);
  const stepKg = fromDisplayWeight(stepDisplayNum, unit);
  const originRange: readonly [number, number] = slot.reps;
  const targetSets =
    slot.sets[1] > 0 ? slot.sets[1] : slot.sets[0] > 0 ? slot.sets[0] : null;

  const rawPlan = derivePlan({
    sessions,
    exerciseName: slot.exerciseName,
    setupLabel: resolved.label,
    loadBasis,
    originRange,
    stepKg,
    deload,
  });
  const plan = applyDeloadToPlan(rawPlan, originRange, deload);

  const weightDisplay =
    plan.today.weightKg == null
      ? null
      : roundDisplayWeight(toDisplayWeight(plan.today.weightKg, unit));
  const lastWeightDisplay =
    plan.last == null || plan.last.weightKg == null
      ? null
      : String(roundDisplayWeight(toDisplayWeight(plan.last.weightKg, unit)));

  const copy = buildStationCopy({
    setupLabel: resolved.label,
    last: plan.last
      ? {
          weightDisplay: lastWeightDisplay ?? '-',
          reps: plan.last.reps,
          range: plan.last.range,
          rating: plan.last.rating,
          at: plan.last.at,
        }
      : null,
    today: {
      weightDisplay: weightDisplay == null ? null : String(weightDisplay),
      range: plan.today.range,
      reason: plan.today.reason,
      prevRange: plan.today.prevRange,
    },
    stepDisplay,
    unit,
    targetSets,
    loadBasis,
    nowMs,
  });

  const reasonText = formatProgressionReason(
    plan.today.reason,
    plan.today.prevRange,
    stepDisplay,
    unit,
  );

  const rangeText =
    plan.today.reason === 'deload'
      ? String(plan.today.range[0])
      : rangeLabel(plan.today.range);
  const hasLoad = plan.today.weightKg != null && plan.today.weightKg > 0;
  const figure = hasLoad
    ? `${weightDisplay} ${COPY_MULTIPLY} ${rangeText}`
    : rangeText;
  const figureMuted = !hasLoad;

  const homeMetaJoined = joinFacts([
    resolved.label,
    loadBasis === 'per-side' ? copy.basisCaption : null,
    reasonText,
  ]);
  const homeMeta = homeMetaJoined.length > 0 ? homeMetaJoined : null;
  const pickerMeta = resolved.label;

  return {
    setupLabel: resolved.label,
    setupSource: resolved.source,
    loadBasis,
    weightDisplay,
    range: plan.today.range,
    reason: plan.today.reason,
    reasonText,
    figure,
    figureMuted,
    homeMeta,
    pickerMeta,
    plan,
    copy,
  };
}

/**
 * Pure helper for the Floor's session board row label: when the session holds
 * more than one block of the same movement, each duplicate row names its setup
 * (or "plain setup" when unlabelled) after a middle dot without truncation.
 */
export function boardRowLabel(
  blocks: ReadonlyArray<BoardRowItem>,
  index: number,
): string {
  const block = blocks[index];
  if (!block) return '';

  const targetName = normalizeExerciseName(block.exerciseName);
  let matches = 0;
  for (const item of blocks) {
    if (normalizeExerciseName(item.exerciseName) === targetName) {
      matches += 1;
      if (matches > 1) break;
    }
  }

  if (matches <= 1) {
    return block.exerciseName;
  }

  const trimmed =
    typeof block.setupLabel === 'string'
      ? block.setupLabel.trim().replace(/\s+/g, ' ')
      : '';
  const setupText = trimmed.length > 0 ? trimmed : 'plain setup';
  return `${block.exerciseName} ${COPY_MIDDOT} ${setupText}`;
}
