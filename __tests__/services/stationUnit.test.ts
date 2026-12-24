// __tests__/services/stationUnit.test.ts
// 17-units-data: the equipment unit, from the row to the station's figures.
// The station's wiring (components/composed/Floor.tsx) is mirrored here
// call for call: resolve the unit ONCE from the setup summaries the sheet
// lists, then step, plan, format and copy through it. The plan itself
// keeps working in kilograms and total load (D4).

import { describe, expect, it } from 'vitest';
import {
  COPY_MULTIPLY,
  COPY_RANGE_DASH,
  applyDeloadToPlan,
  buildStationCopy,
  derivePlan,
  derivePlanWithCurrentBlock,
  deriveSetupList,
  resolveStationUnit,
  rowLoadUnit,
  rowLoadBasis,
  setupKey,
  type LoadBasis,
  type PlanExerciseRow,
  type PlanResult,
  type PlanSession,
  type StationCopy,
} from '../../services';
import {
  fromDisplayWeight,
  roundDisplayWeight,
  toDisplayWeight,
  weightStep,
} from '../../utils';
import type { WeightUnit } from '../../shared/types';

const LB_KG = 0.45359237;
const kgOf = (lb: number): number => lb * LB_KG;
const NOW_MS = Date.parse('2026-12-22T12:00:00');

function makeSession(
  startedAt: string,
  exercises: ReadonlyArray<PlanExerciseRow>,
): PlanSession {
  return { startedAt, exercises };
}

type Unit = WeightUnit | undefined;

/** One rated block of the "incline bench" dumbbell curl, typed on pound
 *  equipment (weights stored in kg). `loadUnit` is what the row carries. */
function curlRow(reps: number, lb: number, loadUnit: Unit): PlanExerciseRow {
  return {
    exerciseName: 'Dumbbell Curl',
    setupLabel: 'incline bench',
    loadBasis: 'per-side',
    ...(loadUnit ? { loadUnit } : {}),
    rating: 'light',
    sets: [{ weight: kgOf(lb), reps }],
  };
}

function threeLights(loadUnit: Unit): PlanSession[] {
  return [
    makeSession('2026-12-01T10:00:00Z', [curlRow(8, 50, loadUnit)]),
    makeSession('2026-12-03T10:00:00Z', [curlRow(10, 50, loadUnit)]),
    makeSession('2026-12-05T10:00:00Z', [curlRow(12, 50, loadUnit)]),
  ];
}

interface Station {
  exerciseName: string;
  setupLabel: string | null;
  loadBasis: LoadBasis;
}

const CURL: Station = {
  exerciseName: 'Dumbbell Curl',
  setupLabel: 'incline bench',
  loadBasis: 'per-side',
};

/** The Floor's station wiring, call for call: movementSetups ->
 *  stationUnit -> stepKg -> plan -> formatDisplayWeight ->
 *  buildStationCopy (with the Next time projection when a current block
 *  is given, exactly as the Floor's nextStationCopy memo does). */
function stationFigures(
  history: ReadonlyArray<PlanSession>,
  station: Station,
  lifterUnit: WeightUnit,
  currentBlock?: {
    exerciseName: string;
    setupLabel: string | null;
    loadBasis: LoadBasis;
    rating: 'light' | 'right' | 'heavy';
    sets: ReadonlyArray<{ weight: number | null; reps: number | null }>;
  },
): { stationUnit: WeightUnit; stepKg: number; plan: PlanResult; copy: StationCopy } {
  const movementSetups = deriveSetupList(history, station.exerciseName);
  const key = setupKey(station.exerciseName, station.setupLabel);
  const setupUnit = movementSetups.find((item) => item.key === key)?.unit ?? null;
  const stationUnit = resolveStationUnit(setupUnit, lifterUnit);
  const stepKg = fromDisplayWeight(weightStep(stationUnit), stationUnit);
  const originRange: readonly [number, number] = [6, 8];
  const args = {
    sessions: history,
    exerciseName: station.exerciseName,
    setupLabel: station.setupLabel,
    loadBasis: station.loadBasis,
    originRange,
    repsCap: [10, 12] as const, // the engine's two-rung default; Dumbbell Curl's band (Q37) would widen it
    stepKg,
    deload: false,
  };
  const raw = currentBlock
    ? derivePlanWithCurrentBlock({ ...args, currentBlock })
    : derivePlan(args);
  const plan = applyDeloadToPlan(raw, originRange, false);
  const formatDisplayWeight = (kg: number | null): string | null =>
    kg == null ? null : String(roundDisplayWeight(toDisplayWeight(kg, stationUnit)));
  const copy = buildStationCopy({
    setupLabel: station.setupLabel,
    last: plan.last
      ? {
          weightDisplay: formatDisplayWeight(plan.last.weightKg) ?? '-',
          reps: plan.last.reps,
          range: plan.last.range,
          rating: plan.last.rating,
          at: plan.last.at,
        }
      : null,
    today: {
      weightDisplay: formatDisplayWeight(plan.today.weightKg),
      range: plan.today.range,
      reason: plan.today.reason,
      prevRange: plan.today.prevRange,
    },
    stepDisplay: String(weightStep(stationUnit)),
    unit: stationUnit,
    targetSets: 3,
    loadBasis: station.loadBasis,
    nowMs: NOW_MS,
  });
  return { stationUnit, stepKg, plan, copy };
}

describe('17-units-data - rowLoadUnit', () => {
  it('reads the stored unit (lb or kg) and null for anything else - never from tags or the catalog', () => {
    const base: PlanExerciseRow = {
      exerciseName: 'Dumbbell Curl',
      setupLabel: 'incline bench',
      loadBasis: 'per-side',
      sets: [],
    };
    expect(rowLoadUnit({ ...base, loadUnit: 'lb' })).toBe('lb');
    expect(rowLoadUnit({ ...base, loadUnit: 'kg' })).toBe('kg');
    expect(rowLoadUnit({ ...base, loadUnit: null })).toBeNull();
    expect(rowLoadUnit(base)).toBeNull();
    expect(rowLoadUnit({ ...base, loadUnit: 'LB' })).toBeNull();
    expect(rowLoadUnit({ ...base, loadUnit: 'stone', tags: ['per-arm'] })).toBeNull();
    // The basis accessor is untouched by the unit.
    expect(rowLoadBasis({ ...base, loadUnit: 'lb', loadBasis: 'total' })).toBe('total');
  });
});

describe('17-units-data - deriveSetupList: a setup carries the unit of its most recent row', () => {
  it('gives a setup its most recent row\'s unit, null when no row carries one, and nothing with no rows', () => {
    const sessions = [
      // Older rows typed in kg; the most recent row (12-05) typed in lb.
      ...threeLights('kg'),
      makeSession('2026-12-07T10:00:00Z', [curlRow(8, 50, 'lb')]),
      // A second setup of the movement on kilogram equipment, unit never carried.
      makeSession('2026-12-06T10:00:00Z', [
        { ...curlRow(10, 20, undefined), setupLabel: 'standing' },
      ]),
    ];
    const list = deriveSetupList(sessions, 'Dumbbell Curl');
    expect(list.map((s) => [s.label, s.unit])).toEqual([
      ['incline bench', 'lb'],
      ['standing', null],
    ]);

    // The same setup, rows only ever typed in kg: the unit is kg, not null.
    expect(deriveSetupList(threeLights('kg'), 'Dumbbell Curl')[0]?.unit).toBe('kg');

    // Rows with no unit at all: null (the station then reads in the lifter's).
    expect(deriveSetupList(threeLights(undefined), 'Dumbbell Curl')[0]?.unit).toBeNull();

    // No rows: no setup, no unit.
    expect(deriveSetupList([], 'Dumbbell Curl')).toEqual([]);
  });

  it('follows the most recent row even when it has no sets, exactly where the basis follows it', () => {
    const sessions = [
      ...threeLights('kg'),
      makeSession('2026-12-08T10:00:00Z', [
        { ...curlRow(0, 0, 'lb'), sets: [] },
      ]),
    ];
    const [summary] = deriveSetupList(sessions, 'Dumbbell Curl');
    expect(summary?.unit).toBe('lb');
    expect(summary?.basis).toBe('per-side');
    expect(summary?.instanceCount).toBe(3);
  });
});

describe('17-units-data - resolveStationUnit', () => {
  it('prefers the setup\'s unit and falls back to the lifter\'s', () => {
    expect(resolveStationUnit('lb', 'kg')).toBe('lb');
    expect(resolveStationUnit('kg', 'lb')).toBe('kg');
    expect(resolveStationUnit(null, 'kg')).toBe('kg');
    expect(resolveStationUnit(null, 'lb')).toBe('lb');
    // Agreement is the lifter's unit, unchanged.
    expect(resolveStationUnit('kg', 'kg')).toBe('kg');
  });
});

describe('17-units-data - the station plan works in the station unit', () => {
  it('a kilogram lifter on a pound setup: the step is 5 lb (2.268 kg to storage) and Last time and Today are whole pounds', () => {
    const { stationUnit, stepKg, plan, copy } = stationFigures(
      threeLights('lb'),
      CURL,
      'kg',
    );
    expect(stationUnit).toBe('lb');
    // 5 lb crosses into storage; within a gram of 2.268 kg.
    expect(Math.abs(stepKg - 2.268)).toBeLessThan(0.001);
    expect(stepKg).toBe(fromDisplayWeight(5, 'lb'));
    expect(weightStep(stationUnit)).toBe(5);

    // Three lights at 50 lb: the plan adds one step to storage kg.
    expect(plan.today.reason).toBe('weight_up');
    expect(Math.abs((plan.today.weightKg ?? 0) - kgOf(55))).toBeLessThan(0.001);

    // The figures print in the station unit: whole pounds, not the
    // lifter's kilograms (which would read 22.7 and 24.9).
    expect(copy.lastFigure).toBe(`50 ${COPY_MULTIPLY} 12`);
    expect(copy.todayFigure).toBe(`55 ${COPY_MULTIPLY} 6${COPY_RANGE_DASH}8`);
    expect(copy.todayReason).toBe('Weight up 5 lb');
    expect(copy.basisCaption).toBe('lb per hand');
    expect(copy.kickerTarget).toBe(`target 6${COPY_RANGE_DASH}8, weight up 5 lb`);
    // What the lifter's own unit would have printed, for the contrast.
    expect(roundDisplayWeight(toDisplayWeight(kgOf(50), 'kg'))).toBe(22.7);
    expect(roundDisplayWeight(toDisplayWeight(kgOf(55), 'kg'))).toBe(24.9);
  });

  it('the same kilogram lifter on a setup without a unit gets kilograms, as today', () => {
    const { stationUnit, stepKg, copy } = stationFigures(threeLights(undefined), CURL, 'kg');
    expect(stationUnit).toBe('kg');
    expect(stepKg).toBe(2.5);
    expect(copy.lastFigure).toBe(`22.7 ${COPY_MULTIPLY} 12`);
    expect(copy.todayFigure).toBe(`25.2 ${COPY_MULTIPLY} 6${COPY_RANGE_DASH}8`);
    expect(copy.todayReason).toBe('Weight up 2.5 kg');
    expect(copy.basisCaption).toBe('kg per hand');
  });

  it('the typed figure crosses into storage through the station unit (60 lb is 27.2 kg, not 60 kg)', () => {
    const { stationUnit } = stationFigures(threeLights('lb'), CURL, 'kg');
    const typed = 60;
    expect(fromDisplayWeight(typed, stationUnit)).toBeCloseTo(27.2155, 3);
    expect(roundDisplayWeight(toDisplayWeight(fromDisplayWeight(typed, stationUnit), 'lb'))).toBe(60);
  });
});

describe('17-units-data - the Next time projection prints in the station unit', () => {
  it('projects the current block through derivePlanWithCurrentBlock and prints whole pounds on the pound station', () => {
    // The lifter logs today's block at the plan's 55 lb and rates it light.
    const next = stationFigures(threeLights('lb'), CURL, 'kg', {
      exerciseName: CURL.exerciseName,
      setupLabel: CURL.setupLabel,
      loadBasis: CURL.loadBasis,
      rating: 'light',
      sets: [{ weight: kgOf(55), reps: 8 }],
    });
    expect(next.stationUnit).toBe('lb');
    // The fourth light climbs a rung at the same weight.
    expect(next.plan.today.reason).toBe('reps_climbed');
    expect(Math.abs((next.plan.today.weightKg ?? 0) - kgOf(55))).toBeLessThan(0.001);
    expect(next.copy.todayFigure).toBe(`55 ${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`);
    expect(next.copy.todayReason).toBe('Reps climb');
    expect(next.copy.planLine).toContain(`55${COPY_MULTIPLY}8${COPY_RANGE_DASH}10`);

    // The same projection on a unit-less setup prints in the lifter's kg.
    const kgNext = stationFigures(threeLights(undefined), CURL, 'kg', {
      exerciseName: CURL.exerciseName,
      setupLabel: CURL.setupLabel,
      loadBasis: CURL.loadBasis,
      rating: 'light',
      sets: [{ weight: 25.1796, reps: 8 }],
    });
    expect(kgNext.copy.todayFigure).toBe(`25.2 ${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`);
  });
});
