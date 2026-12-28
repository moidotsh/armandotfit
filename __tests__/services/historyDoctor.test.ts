// __tests__/services/historyDoctor.test.ts
//
// The History Doctor's read: per movement and setup, the sessions whose
// top-set weight doubled or halved against the session before, and the
// rescale each stretch needs. Pinned on the owner's two cases (kg),
// the tolerance edges, and the grouping rules.

import { describe, it, expect } from 'vitest';
import {
  buildLoadSeries,
  detectBreaks,
  propose,
  scanHistory,
  type HistorySession,
  type LoadPoint,
  type Proposal,
} from '../../services';
import { setupKey } from '../../services/loadBasis';

type Lift = {
  exerciseName: string;
  setupLabel?: string | null;
  /** Each set: its weight (8 reps), or [weight, reps]. */
  sets: Array<number | [number, number]>;
};

const DAY = (n: number) => `2026-11-${String(n + 1).padStart(2, '0')}T07:00:00.000Z`;

/** A session of lifts. */
const S = (id: string, startedAt: string, lifts: Lift[]): HistorySession => ({
  id,
  startedAt,
  exercises: lifts.map(({ exerciseName, setupLabel = null, sets }) => ({
    exerciseName,
    setupLabel,
    tags: [],
    sets: sets.map((set) => (typeof set === 'number' ? { weight: set, reps: 8 } : { weight: set[0], reps: set[1] })),
  })),
});

/** A movement's history: one session per weight, a day apart. */
const sessions = (exerciseName: string, weights: number[], setupLabel: string | null = null): HistorySession[] =>
  weights.map((weight, i) => S(`${exerciseName} ${i + 1}`, DAY(i), [{ exerciseName, setupLabel, sets: [weight] }]));

const first = (history: HistorySession[]) => buildLoadSeries(history)[0];
const suspects = (proposal: Proposal) => proposal.suspects.map((s) => [s.point.sessionId, s.scale]);

/** The owner's first case: about 27.5 (per hand, typed as the total) for three sessions, then about 59. */
const CASE_1 = [
  S('1', DAY(0), [{ exerciseName: 'Incline Dumbbell Press', sets: [25, [27.5, 8], 25] }]),
  S('2', DAY(3), [{ exerciseName: 'Incline Dumbbell Press', sets: [27.5, 25, 25] }]),
  S('3', DAY(6), [{ exerciseName: 'Incline Dumbbell Press', sets: [26, 28, 26] }]),
  S('4', DAY(9), [{ exerciseName: 'Incline Dumbbell Press', sets: [59, 57.5, 55] }]),
  S('5', DAY(12), [{ exerciseName: 'Incline Dumbbell Press', sets: [60, 60, 57.5] }]),
];

describe('buildLoadSeries - one point per lift, grouped by movement and setup', () => {
  it("takes the top set: its weight, that set's reps, the lift's set count", () => {
    const series = first([S('1', DAY(0), [{ exerciseName: 'Bench Press', sets: [[25, 10], 27.5, [26, 9]] }])]);
    expect(series.points).toEqual([{ sessionId: '1', startedAt: DAY(0), weightKg: 27.5, reps: 8, setCount: 3 }]);
  });

  it('groups by movement and setup and orders the points oldest first (the first case, out of order)', () => {
    const series = first([...CASE_1].reverse());
    expect(series.key).toBe(setupKey('Incline Dumbbell Press', null));
    expect(series.setupLabel).toBeNull();
    expect(series.points.map((p) => p.sessionId)).toEqual(['1', '2', '3', '4', '5']);
    expect(series.points.map((p) => p.weightKg)).toEqual([27.5, 27.5, 28, 59, 60]);
  });

  it('a bodyweight lift (every set at 0) makes no point', () => {
    const series = buildLoadSeries([
      S('1', DAY(0), [
        { exerciseName: 'Pull-up', sets: [0, 0, 0] },
        { exerciseName: 'Bench Press', sets: [60] },
      ]),
    ]);
    expect(series.map((s) => s.exerciseName)).toEqual(['Bench Press']);
  });

  it('one movement under two setups makes two series', () => {
    const series = buildLoadSeries([
      ...sessions('Lat Pulldown', [50, 52], 'single pulley'),
      ...sessions('Lat Pulldown', [136, 140], 'dual pulley'),
    ]);
    expect(series.map((s) => [s.key, s.setupLabel, s.points.map((p) => p.weightKg)])).toEqual([
      [setupKey('Lat Pulldown', 'single pulley'), 'single pulley', [50, 52]],
      [setupKey('Lat Pulldown', 'dual pulley'), 'dual pulley', [136, 140]],
    ]);
  });
});

describe('detectBreaks - the tolerance edges', () => {
  const EDGES: Array<[from: number, to: number, factor: 2 | 0.5 | null]> = [
    [100, 169, null],
    [100, 170, 2],
    [100, 235, 2],
    [100, 236, null],
    [100, 60, null],
    [100, 59, 0.5],
    [100, 43, 0.5],
    [100, 42, null],
  ];
  const point = (n: number, weightKg: number): LoadPoint => ({
    sessionId: String(n),
    startedAt: DAY(n),
    weightKg,
    reps: 8,
    setCount: 1,
  });

  it.each(EDGES)('%i -> %i kg: %s', (from, to, factor) => {
    expect(detectBreaks([point(0, from), point(1, to)])).toEqual(factor === null ? [] : [{ at: 1, factor }]);
  });
});

describe('propose - the rescale per stretch', () => {
  it("the owner's first case: the three at 27.5 double under the newest reference, the two at 59 halve under the oldest", () => {
    const series = first(CASE_1);
    const newest = propose(series);
    expect(newest.reference).toBe('newest');
    expect(newest.stretches).toEqual([
      { from: 0, to: 2, scale: 2 },
      { from: 3, to: 4, scale: 1 },
    ]);
    expect(suspects(newest)).toEqual([
      ['1', 2],
      ['2', 2],
      ['3', 2],
    ]);
    const oldest = propose(series, 'oldest');
    expect(oldest.stretches).toEqual([
      { from: 0, to: 2, scale: 1 },
      { from: 3, to: 4, scale: 0.5 },
    ]);
    expect(suspects(oldest)).toEqual([
      ['4', 0.5],
      ['5', 0.5],
    ]);
  });

  it("the owner's second case: the three at 45 halve under the newest reference, the two at 25 double under the oldest", () => {
    const series = first(sessions('Seated Cable Row', [45, 45, 45, 25, 25]));
    expect(suspects(propose(series))).toEqual([
      ['Seated Cable Row 1', 0.5],
      ['Seated Cable Row 2', 0.5],
      ['Seated Cable Row 3', 0.5],
    ]);
    expect(suspects(propose(series, 'oldest'))).toEqual([
      ['Seated Cable Row 4', 2],
      ['Seated Cable Row 5', 2],
    ]);
  });

  it('two breaks (30, 60, 30, 32.5): the middle stretch alone is the suspect, under either reference', () => {
    const series = first(sessions('Lat Pulldown', [30, 60, 30, 32.5]));
    const newest = propose(series);
    expect(newest.stretches).toEqual([
      { from: 0, to: 0, scale: 1 },
      { from: 1, to: 1, scale: 0.5 },
      { from: 2, to: 3, scale: 1 },
    ]);
    expect(suspects(newest)).toEqual([['Lat Pulldown 2', 0.5]]);
    expect(suspects(propose(series, 'oldest'))).toEqual([['Lat Pulldown 2', 0.5]]);
  });

  it('two halvings in a row (120, 60, 30): the scales compound to 0.25 under the newest, 4 under the oldest', () => {
    const series = first(sessions('Bench Press', [120, 60, 30]));
    expect(suspects(propose(series))).toEqual([
      ['Bench Press 1', 0.25],
      ['Bench Press 2', 0.5],
    ]);
    expect(suspects(propose(series, 'oldest'))).toEqual([
      ['Bench Press 2', 2],
      ['Bench Press 3', 4],
    ]);
  });
});

describe('scanHistory - the candidates', () => {
  it('lists suspects first (count descending, then movement), then the clean ones by movement; a once-logged movement is no candidate', () => {
    const scan = scanHistory([
      ...sessions('Squat', [100, 102, 104]),
      ...sessions('Dip', [30, 60, 30]),
      ...sessions('Bench Press', [60, 62, 61]),
      ...sessions('Curl', [30, 60, 30]),
      ...sessions('Lat Pulldown', [27.5, 27.5, 27.5, 59, 59]),
      ...sessions('Overhead Press', [40]),
    ]);
    expect(scan.map((c) => [c.series.exerciseName, c.suspectCount])).toEqual([
      ['Lat Pulldown', 3],
      ['Curl', 1],
      ['Dip', 1],
      ['Bench Press', 0],
      ['Squat', 0],
    ]);
    expect(scan[0].breaks).toEqual([{ at: 3, factor: 2 }]);
    expect(suspects(scan[0].proposal)).toEqual([
      ['Lat Pulldown 1', 2],
      ['Lat Pulldown 2', 2],
      ['Lat Pulldown 3', 2],
    ]);
    expect(scan[3].breaks).toEqual([]);
  });
});
