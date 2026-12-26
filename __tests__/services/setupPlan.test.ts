// __tests__/services/setupPlan.test.ts
// Table-driven tests for setup list, default setup resolution, station plan
// replay, per-setup records, kg/lb round-trips, and Floor copy builders.

import { describe, it, expect } from 'vitest';
import {
  COPY_MULTIPLY,
  COPY_RANGE_DASH,
  COPY_MIDDOT,
  RATING_GLYPH,
  boardRowLabel,
  buildStationCopy,
  derivePlan,
  type DerivePlanArgs,
  derivePlanWithCurrentBlock,
  applyDeloadToPlan,
  deriveSetupList,
  deriveSetupRecords,
  legacySetupFromTags,
  prescribeSlot,
  rangeLabel,
  resolveDefaultSetup,
  rowLoadBasis,
  rowSetupLabel,
  setupKey,
  totalLoadKg,
  type LoadBasis,
  type PlanExerciseRow,
  type PlanReason,
  type PlanSession,
  type PlanTone,
  type Rung,
  type StationCopy,
  type StationCopyInput,
} from '../../services';
import {
  FACT_JOIN,
  fromDisplayWeight,
  roundDisplayWeight,
  toDisplayWeight,
} from '../../utils';
import { FEMALE_ONE_A_DAY_SPLITS } from '../../shared/exercises';

function formatTable(
  title: string,
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string>>,
): string {
  const widths = headers.map((header, i) =>
    Math.max(header.length, ...rows.map((row) => (row[i] ?? '').length)),
  );
  const sep = `+${widths.map((w) => '-'.repeat(w + 2)).join('+')}+`;
  const renderRow = (cells: ReadonlyArray<string>): string =>
    `| ${cells.map((cell, i) => cell.padEnd(widths[i])).join(' | ')} |`;

  return [
    `\n=== ${title} ===`,
    sep,
    renderRow(headers),
    sep,
    ...rows.map(renderRow),
    sep,
  ].join('\n');
}

function makeSession(
  startedAt: string,
  exercises: ReadonlyArray<PlanExerciseRow>,
): PlanSession {
  return { startedAt, exercises };
}

function fmtRung(rung: Rung | null): string {
  return rung ? `${rung[0]}-${rung[1]}` : '-';
}

function fmtNum(n: number | null): string {
  if (n === null) return '-';
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

describe('setupPlan - row accessors', () => {
  it('prefers explicit setupLabel and loadBasis, falling back to legacy tags', () => {
    expect(
      rowSetupLabel({
        exerciseName: 'Cable Row',
        setupLabel: '  Dual  Pulley ',
        tags: ['single-pulley'],
        sets: [],
      }),
    ).toBe('Dual Pulley');

    expect(
      rowSetupLabel({
        exerciseName: 'Cable Row',
        setupLabel: '',
        tags: ['single-pulley'],
        sets: [],
      }),
    ).toBeNull();

    expect(
      rowSetupLabel({
        exerciseName: 'Cable Row',
        setupLabel: null,
        tags: ['dual-pulley', 'station-2', 'per-arm'],
        sets: [],
      }),
    ).toBe('dual pulley, station 2');

    expect(
      rowLoadBasis({
        exerciseName: 'Dumbbell Curl',
        loadBasis: 'total',
        tags: ['per-arm'],
        sets: [],
      }),
    ).toBe('total');

    expect(
      rowLoadBasis({
        exerciseName: 'Dumbbell Curl',
        loadBasis: null,
        tags: ['per-arm'],
        sets: [],
      }),
    ).toBe('per-side');

    expect(
      rowLoadBasis({
        exerciseName: 'Dumbbell Curl',
        tags: [],
        sets: [],
      }),
    ).toBe('total');
  });
});

describe('setupPlan - derivePlan worked rules (table-driven)', () => {
  const ORIGIN: readonly [number, number] = [6, 8];
  const STEP_KG = 2.5;

  const row = (
    weight: number,
    reps: number,
    rating: string | null,
    opts?: {
      setupLabel?: string | null;
      loadBasis?: string | null;
      tags?: ReadonlyArray<string> | null;
      exerciseName?: string;
    },
  ): PlanExerciseRow => ({
    // An UNLISTED lift: no band (Q37), so the table documents the engine's
    // count-based default — the lot of a lift with no slot cap and no band.
    exerciseName: opts?.exerciseName ?? 'Unlisted Curl',
    setupLabel: opts?.setupLabel,
    loadBasis: opts?.loadBasis,
    tags: opts?.tags,
    rating,
    sets: [{ weight, reps }],
  });

  const cases: ReadonlyArray<{
    caseName: string;
    sessions: ReadonlyArray<PlanSession>;
    setupLabel: string | null;
    loadBasis: LoadBasis;
    originRange?: readonly [number, number];
    deload?: boolean;
    expected: {
      instanceCount: number;
      lastWeightKg: number | null;
      lastReps: number | null;
      lastRange: Rung | null;
      lastRating: string | null;
      todayWeightKg: number | null;
      todayRange: Rung;
      todayReps: number;
      reason: PlanReason;
      prevRange: Rung | null;
    };
  }> = [
    {
      caseName: 'first time (no history)',
      sessions: [],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 0,
        lastWeightKg: null,
        lastReps: null,
        lastRange: null,
        lastRating: null,
        todayWeightKg: null,
        todayRange: [6, 8],
        todayReps: 6,
        reason: 'first_time',
        prevRange: null,
      },
    },
    {
      caseName: '1st light at 30 -> 30 x 8-10',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'light')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 1,
        lastWeightKg: 30,
        lastReps: 8,
        lastRange: [6, 8],
        lastRating: 'light',
        todayWeightKg: 30,
        todayRange: [8, 10],
        todayReps: 8,
        reason: 'reps_climbed',
        prevRange: [6, 8],
      },
    },
    {
      caseName: '2nd light at 30 -> 30 x 10-12',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'light')]),
        makeSession('2026-12-03T10:00:00Z', [row(30, 10, 'light')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 2,
        lastWeightKg: 30,
        lastReps: 10,
        lastRange: [8, 10],
        lastRating: 'light',
        todayWeightKg: 30,
        todayRange: [10, 12],
        todayReps: 10,
        reason: 'reps_climbed',
        prevRange: [8, 10],
      },
    },
    {
      caseName: '3rd light at 30 -> 32.5 x 6-8 (weight_up)',
      sessions: [
        // Deliberately unsorted to verify startedAt ascending sort
        makeSession('2026-12-05T10:00:00Z', [row(30, 12, 'light')]),
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'light')]),
        makeSession('2026-12-03T10:00:00Z', [row(30, 10, 'light')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 3,
        lastWeightKg: 30,
        lastReps: 12,
        lastRange: [10, 12],
        lastRating: 'light',
        todayWeightKg: 32.5,
        todayRange: [6, 8],
        todayReps: 6,
        reason: 'weight_up',
        prevRange: [10, 12],
      },
    },
    {
      caseName: 'right at 8-10 -> holds weight, range, reps',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'light')]),
        makeSession('2026-12-03T10:00:00Z', [row(30, 9, 'right')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 2,
        lastWeightKg: 30,
        lastReps: 9,
        lastRange: [8, 10],
        lastRating: 'right',
        todayWeightKg: 30,
        todayRange: [8, 10],
        todayReps: 9,
        reason: 'holding',
        prevRange: null,
      },
    },
    {
      caseName: 'heavy at 8-10 -> 30 x 6-8 (reps_dropped)',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'light')]),
        makeSession('2026-12-03T10:00:00Z', [row(30, 7, 'heavy')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 2,
        lastWeightKg: 30,
        lastReps: 7,
        lastRange: [8, 10],
        lastRating: 'heavy',
        todayWeightKg: 30,
        todayRange: [6, 8],
        todayReps: 6,
        reason: 'reps_dropped',
        prevRange: [8, 10],
      },
    },
    {
      caseName: 'heavy at origin -> 27.5 x 6-8 (weight_down)',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 5, 'heavy')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 1,
        lastWeightKg: 30,
        lastReps: 5,
        lastRange: [6, 8],
        lastRating: 'heavy',
        todayWeightKg: 27.5,
        todayRange: [6, 8],
        todayReps: 6,
        reason: 'weight_down',
        prevRange: null,
      },
    },
    {
      caseName: 'manual jump 30 -> 35 (2nd light at 35 climbs)',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'light')]),
        makeSession('2026-12-03T10:00:00Z', [row(35, 10, 'light')]),
        makeSession('2026-12-05T10:00:00Z', [row(35, 12, 'light')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 3,
        lastWeightKg: 35,
        lastReps: 12,
        lastRange: [10, 12],
        lastRating: 'light',
        todayWeightKg: 35,
        todayRange: [12, 15],
        todayReps: 12,
        reason: 'reps_climbed',
        prevRange: [10, 12],
      },
    },
    {
      caseName: 'manual jump 30 -> 35 (3rd light at 35 bumps)',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'light')]),
        makeSession('2026-12-03T10:00:00Z', [row(35, 10, 'light')]),
        makeSession('2026-12-05T10:00:00Z', [row(35, 12, 'light')]),
        makeSession('2026-12-07T10:00:00Z', [row(35, 15, 'light')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 4,
        lastWeightKg: 35,
        lastReps: 15,
        lastRange: [12, 15],
        lastRating: 'light',
        todayWeightKg: 37.5,
        todayRange: [6, 8],
        todayReps: 6,
        reason: 'weight_up',
        prevRange: [12, 15],
      },
    },
    {
      caseName: 'unrated with weight change (updates wt, holds rung)',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'light')]),
        makeSession('2026-12-03T10:00:00Z', [row(35, 9, null)]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 2,
        lastWeightKg: 35,
        lastReps: 9,
        lastRange: [8, 10],
        lastRating: null,
        todayWeightKg: 35,
        todayRange: [8, 10],
        todayReps: 9,
        reason: 'holding',
        prevRange: null,
      },
    },
    {
      caseName: 'invalid rating string reads as unrated',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'not-a-rating')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 1,
        lastWeightKg: 30,
        lastReps: 8,
        lastRange: [6, 8],
        lastRating: null,
        todayWeightKg: 30,
        todayRange: [6, 8],
        todayReps: 8,
        reason: 'holding',
        prevRange: null,
      },
    },
    {
      caseName: 'deload suppresses 3rd light bump -> 30 x 6-8',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(30, 8, 'light')]),
        makeSession('2026-12-03T10:00:00Z', [row(30, 10, 'light')]),
        makeSession('2026-12-05T10:00:00Z', [row(30, 12, 'light')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      deload: true,
      expected: {
        instanceCount: 3,
        lastWeightKg: 30,
        lastReps: 12,
        lastRange: [10, 12],
        lastRating: 'light',
        todayWeightKg: 30,
        todayRange: [6, 8],
        todayReps: 6,
        reason: 'deload',
        prevRange: [10, 12],
      },
    },
    {
      caseName: 'legacy 60 total on per-side station -> 32.5 per side',
      sessions: [
        makeSession('2026-10-01T10:00:00Z', [
          row(60, 8, 'light', { loadBasis: null, tags: [] }),
        ]),
        makeSession('2026-10-03T10:00:00Z', [
          row(60, 10, 'light', { loadBasis: null, tags: [] }),
        ]),
        makeSession('2026-10-05T10:00:00Z', [
          row(60, 12, 'light', { loadBasis: null, tags: [] }),
        ]),
      ],
      setupLabel: null,
      loadBasis: 'per-side',
      expected: {
        instanceCount: 3,
        lastWeightKg: 30,
        lastReps: 12,
        lastRange: [10, 12],
        lastRating: 'light',
        todayWeightKg: 32.5,
        todayRange: [6, 8],
        todayReps: 6,
        reason: 'weight_up',
        prevRange: [10, 12],
      },
    },
    {
      caseName: 'two blocks of one movement in one session (block 2)',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [
          row(50, 8, 'heavy', {
            exerciseName: 'Cable Row',
            setupLabel: 'dual pulley',
            loadBasis: 'total',
          }),
          row(20, 10, 'light', {
            exerciseName: 'Cable Row',
            setupLabel: 'single pulley',
            loadBasis: 'total',
          }),
        ]),
      ],
      setupLabel: 'single pulley',
      loadBasis: 'total',
      expected: {
        instanceCount: 1,
        lastWeightKg: 20,
        lastReps: 10,
        lastRange: [6, 8],
        lastRating: 'light',
        todayWeightKg: 20,
        todayRange: [8, 10],
        todayReps: 8,
        reason: 'reps_climbed',
        prevRange: [6, 8],
      },
    },
    {
      caseName: 'light at top rung [15,20] bumps weight immediately',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [row(20, 20, 'light')]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      originRange: [15, 20],
      expected: {
        instanceCount: 1,
        lastWeightKg: 20,
        lastReps: 20,
        lastRange: [15, 20],
        lastRating: 'light',
        todayWeightKg: 22.5,
        todayRange: [15, 20],
        todayReps: 15,
        reason: 'weight_up',
        prevRange: null,
      },
    },
    {
      caseName: 'heavy at 0 kg bodyweight clamps at 0',
      sessions: [
        makeSession('2026-12-01T10:00:00Z', [
          {
            exerciseName: 'Unlisted Curl',
            rating: 'heavy',
            sets: [{ weight: null, reps: 6 }],
          },
        ]),
      ],
      setupLabel: null,
      loadBasis: 'total',
      expected: {
        instanceCount: 1,
        lastWeightKg: 0,
        lastReps: 6,
        lastRange: [6, 8],
        lastRating: 'heavy',
        todayWeightKg: 0,
        todayRange: [6, 8],
        todayReps: 6,
        reason: 'weight_down',
        prevRange: null,
      },
    },
  ];

  it('matches every worked plan rule and prints the transition table', () => {
    const rendered: string[][] = [];

    for (const c of cases) {
      const exerciseName =
        c.sessions[0]?.exercises.find(
          (e) =>
            setupKey(e.exerciseName, rowSetupLabel(e)) ===
            setupKey(e.exerciseName, c.setupLabel),
        )?.exerciseName ?? 'Unlisted Curl';

      const result = derivePlan({
        sessions: c.sessions,
        exerciseName,
        setupLabel: c.setupLabel,
        loadBasis: c.loadBasis,
        originRange: c.originRange ?? ORIGIN,
        stepKg: STEP_KG,
        deload: c.deload,
      });

      expect(result.instanceCount).toBe(c.expected.instanceCount);
      if (c.expected.lastWeightKg === null) {
        expect(result.last).toBeNull();
      } else {
        expect(result.last).not.toBeNull();
        expect(result.last?.weightKg).toBe(c.expected.lastWeightKg);
        expect(result.last?.reps).toBe(c.expected.lastReps);
        expect(result.last?.range).toEqual(c.expected.lastRange);
        expect(result.last?.rating).toBe(c.expected.lastRating);
      }

      expect(result.today.weightKg).toBe(c.expected.todayWeightKg);
      expect(result.today.range).toEqual(c.expected.todayRange);
      expect(result.today.reps).toBe(c.expected.todayReps);
      expect(result.today.reason).toBe(c.expected.reason);
      expect(result.today.prevRange).toEqual(c.expected.prevRange);
      expect(result.today.stepKg).toBe(STEP_KG);

      const lastCell = result.last
        ? `${fmtNum(result.last.weightKg)}x${result.last.reps} (${fmtRung(result.last.range)}) ${result.last.rating ?? 'unrated'}`
        : '(none)';
      const todayCell = `${fmtNum(result.today.weightKg)}x${fmtRung(result.today.range)} (arm ${result.today.reps})`;

      rendered.push([
        c.caseName,
        lastCell,
        todayCell,
        result.today.reason,
        fmtRung(result.today.prevRange),
      ]);
    }

    console.log(
      formatTable(
        'Table 4: Station plan replay (derivePlan)',
        ['case', 'last', 'today', 'reason', 'prevRange'],
        rendered,
      ),
    );
  });
});

describe('setupPlan - two cable stations isolation, setup list, and records', () => {
  const DUAL_KG = 136.08; // ~300 lb
  const SINGLE_KG = 54.43; // ~120 lb

  const sessions: ReadonlyArray<PlanSession> = [
    makeSession('2026-12-01T10:00:00Z', [
      {
        exerciseName: 'Cable Row',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        rating: 'light',
        sets: [
          { weight: DUAL_KG, reps: 8 },
          { weight: DUAL_KG, reps: 7 },
        ],
      },
      {
        exerciseName: 'Cable Row',
        setupLabel: 'single pulley',
        loadBasis: 'total',
        rating: 'right',
        sets: [{ weight: SINGLE_KG, reps: 10 }],
      },
    ]),
    makeSession('2026-12-04T10:00:00Z', [
      {
        exerciseName: 'Cable Row',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        rating: 'right',
        sets: [{ weight: DUAL_KG, reps: 9 }],
      },
    ]),
    makeSession('2026-12-06T10:00:00Z', [
      {
        exerciseName: 'Cable Row',
        setupLabel: 'single pulley',
        loadBasis: 'total',
        rating: 'heavy',
        sets: [{ weight: SINGLE_KG, reps: 6 }],
      },
    ]),
    // Block with no sets: affects recency (lastAt) in deriveSetupList, ignored by instanceCount & derivePlan
    makeSession('2026-12-08T10:00:00Z', [
      {
        exerciseName: 'Cable Row',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        rating: null,
        sets: [],
      },
    ]),
  ];

  it('keeps dual pulley (136.08 kg) and single pulley (54.43 kg) plans and records isolated', () => {
    const dualPlan = derivePlan({
      sessions,
      exerciseName: 'Cable Row',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [6, 8],
      stepKg: 2.5,
    });
    const singlePlan = derivePlan({
      sessions,
      exerciseName: 'Cable Row',
      setupLabel: 'single pulley',
      loadBasis: 'total',
      originRange: [6, 8],
      stepKg: 2.5,
    });

    expect(dualPlan.instanceCount).toBe(2);
    expect(dualPlan.last?.weightKg).toBe(DUAL_KG);
    expect(dualPlan.last?.reps).toBe(9);
    expect(dualPlan.today.weightKg).toBe(DUAL_KG);
    expect(dualPlan.today.range).toEqual([8, 10]);
    expect(dualPlan.today.reps).toBe(9);
    expect(dualPlan.today.reason).toBe('holding');

    expect(singlePlan.instanceCount).toBe(2);
    expect(singlePlan.last?.weightKg).toBe(SINGLE_KG);
    expect(singlePlan.last?.reps).toBe(6);
    expect(singlePlan.today.weightKg).toBeCloseTo(SINGLE_KG - 2.5, 6);
    expect(singlePlan.today.range).toEqual([6, 8]);
    expect(singlePlan.today.reps).toBe(6);
    expect(singlePlan.today.reason).toBe('weight_down');

    const records = deriveSetupRecords(sessions);
    const dualRec = records.get(setupKey('Cable Row', 'dual pulley'));
    const singleRec = records.get(setupKey('Cable Row', 'single pulley'));

    expect(dualRec).toEqual({
      key: 'cable row|dual pulley',
      exerciseName: 'Cable Row',
      label: 'dual pulley',
      bestTotalKg: DUAL_KG,
      weightKg: DUAL_KG,
      reps: 8, // tie at 136.08 keeps earlier set (2026-12-01, 8 reps)
      at: '2026-12-01T10:00:00Z',
    });
    expect(singleRec).toEqual({
      key: 'cable row|single pulley',
      exerciseName: 'Cable Row',
      label: 'single pulley',
      bestTotalKg: SINGLE_KG,
      weightKg: SINGLE_KG,
      reps: 10, // tie at 54.43 keeps earlier set (2026-12-01, 10 reps)
      at: '2026-12-01T10:00:00Z',
    });

    const list = deriveSetupList(sessions, 'Cable Row');
    expect(list).toHaveLength(2);
    // dual pulley has most recent block (2026-12-08, 0 sets) so it comes first
    expect(list[0]).toEqual({
      key: 'cable row|dual pulley',
      label: 'dual pulley',
      instanceCount: 2,
      lastAt: '2026-12-08T10:00:00Z',
      lastWeightKg: DUAL_KG,
      lastReps: 9,
      lastRating: 'right',
      basis: 'total',
      unit: null,
      eachSide: null,
      recordTotalKg: DUAL_KG,
    });
    expect(list[1]).toEqual({
      key: 'cable row|single pulley',
      label: 'single pulley',
      instanceCount: 2,
      lastAt: '2026-12-06T10:00:00Z',
      lastWeightKg: SINGLE_KG,
      lastReps: 6,
      lastRating: 'heavy',
      basis: 'total',
      unit: null,
      eachSide: null,
      recordTotalKg: SINGLE_KG,
    });

    console.log(
      formatTable(
        'Table 5: Two cable stations (isolated plans and records)',
        ['station', 'instances', 'lastAt', 'todayWeightKg', 'todayRange', 'reason', 'recordTotalKg', 'recordAt'],
        [
          [
            'dual pulley',
            String(dualPlan.instanceCount),
            list[0].lastAt,
            fmtNum(dualPlan.today.weightKg),
            fmtRung(dualPlan.today.range),
            dualPlan.today.reason,
            fmtNum(dualRec?.bestTotalKg ?? null),
            dualRec?.at ?? '-',
          ],
          [
            'single pulley',
            String(singlePlan.instanceCount),
            list[1].lastAt,
            fmtNum(singlePlan.today.weightKg),
            fmtRung(singlePlan.today.range),
            singlePlan.today.reason,
            fmtNum(singleRec?.bestTotalKg ?? null),
            singleRec?.at ?? '-',
          ],
        ],
      ),
    );
  });

  it('expresses record weightKg in current basis and ignores zero-load sets', () => {
    const mixedSessions: ReadonlyArray<PlanSession> = [
      makeSession('2026-10-01T10:00:00Z', [
        {
          exerciseName: 'Dumbbell Curl',
          setupLabel: null,
          loadBasis: 'total',
          sets: [{ weight: 60, reps: 10 }],
        },
        {
          exerciseName: 'Push-Up',
          setupLabel: null,
          loadBasis: 'total',
          sets: [{ weight: 0, reps: 20 }],
        },
      ]),
      makeSession('2026-12-01T10:00:00Z', [
        {
          exerciseName: 'Dumbbell Curl',
          setupLabel: null,
          loadBasis: 'per-side',
          sets: [{ weight: 27.5, reps: 10 }],
        },
      ]),
    ];

    const records = deriveSetupRecords(mixedSessions);
    expect(records.has(setupKey('Push-Up', null))).toBe(false);
    expect(records.get(setupKey('Dumbbell Curl', null))).toEqual({
      key: 'dumbbell curl|',
      exerciseName: 'Dumbbell Curl',
      label: null,
      bestTotalKg: 60,
      weightKg: 30, // expressed in current per-side basis
      reps: 10,
      at: '2026-10-01T10:00:00Z',
    });
  });
});

describe('setupPlan - kg and lb round trips', () => {
  it('bumps 20 kg by 2.5 kg to 22.5 kg and 136.0777 kg by 5 lb to 305 lb', () => {
    const kgSessions: ReadonlyArray<PlanSession> = [
      makeSession('2026-12-01T10:00:00Z', [
        { exerciseName: 'Bench Press', rating: 'light', sets: [{ weight: 20, reps: 8 }] },
      ]),
      makeSession('2026-12-03T10:00:00Z', [
        { exerciseName: 'Bench Press', rating: 'light', sets: [{ weight: 20, reps: 10 }] },
      ]),
      makeSession('2026-12-05T10:00:00Z', [
        { exerciseName: 'Bench Press', rating: 'light', sets: [{ weight: 20, reps: 12 }] },
      ]),
    ];

    const kgPlan = derivePlan({
      sessions: kgSessions,
      exerciseName: 'Bench Press',
      setupLabel: null,
      loadBasis: 'total',
      originRange: [6, 8],
      stepKg: 2.5,
    });

    expect(kgPlan.today.reason).toBe('weight_up');
    expect(kgPlan.today.weightKg).toBe(22.5);
    expect(roundDisplayWeight(toDisplayWeight(kgPlan.today.weightKg ?? 0, 'kg'))).toBe(22.5);

    const fiveLbKg = fromDisplayWeight(5, 'lb');
    const lbSessions: ReadonlyArray<PlanSession> = [
      makeSession('2026-12-01T10:00:00Z', [
        {
          exerciseName: 'Cable Row',
          setupLabel: 'dual pulley',
          rating: 'light',
          sets: [{ weight: 136.0777, reps: 8 }],
        },
      ]),
      makeSession('2026-12-03T10:00:00Z', [
        {
          exerciseName: 'Cable Row',
          setupLabel: 'dual pulley',
          rating: 'light',
          sets: [{ weight: 136.0777, reps: 10 }],
        },
      ]),
      makeSession('2026-12-05T10:00:00Z', [
        {
          exerciseName: 'Cable Row',
          setupLabel: 'dual pulley',
          rating: 'light',
          sets: [{ weight: 136.0777, reps: 12 }],
        },
      ]),
    ];

    const lbPlan = derivePlan({
      sessions: lbSessions,
      exerciseName: 'Cable Row',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [6, 8],
      repsCap: [10, 12], // the engine's two-rung default; the band (Q37) would widen it
      stepKg: fiveLbKg,
    });

    const displayLb = roundDisplayWeight(toDisplayWeight(lbPlan.today.weightKg ?? 0, 'lb'));
    expect(lbPlan.today.reason).toBe('weight_up');
    expect(displayLb).toBe(305);

    console.log(
      formatTable(
        'Table 6: Kilograms and pounds round-trip bumps',
        ['unit', 'baseKg', 'stepKg', 'bumpedKg', 'displayRoundTrip'],
        [
          ['kg', '20', '2.5', String(kgPlan.today.weightKg), `${kgPlan.today.weightKg} kg`],
          [
            'lb',
            '136.0777',
            fiveLbKg.toFixed(6),
            (lbPlan.today.weightKg ?? 0).toFixed(6),
            `${displayLb} lb`,
          ],
        ],
      ),
    );
  });
});

describe('setupPlan - copy builder and character scan', () => {
  // Use local calendar dates constructed explicitly so recency is deterministic
  // in any timezone.
  const nowLocal = new Date(2026, 11, 12, 14, 0, 0).getTime(); // 2026-12-12 14:00 local
  const todayIso = new Date(2026, 11, 12, 8, 30, 0).toISOString();
  const oneDayAgoIso = new Date(2026, 11, 11, 22, 0, 0).toISOString();
  const twoDaysAgoIso = new Date(2026, 11, 10, 10, 0, 0).toISOString();
  const fourteenDaysAgoIso = new Date(2026, 10, 28, 10, 0, 0).toISOString();

  const X = COPY_MULTIPLY;
  const R = COPY_RANGE_DASH;
  const J = FACT_JOIN;

  const copyCases: ReadonlyArray<{
    name: string;
    input: StationCopyInput;
    expected: StationCopy;
  }> = [
    {
      name: 'reps_climbed (lb, total, + LIGHT, 2D AGO)',
      input: {
        setupLabel: 'dual pulley',
        last: {
          weightDisplay: '300',
          reps: 8,
          range: [6, 8],
          rating: 'light',
          at: twoDaysAgoIso,
        },
        today: {
          weightDisplay: '300',
          range: [8, 10],
          reason: 'reps_climbed',
          prevRange: [6, 8],
        },
        stepDisplay: '5',
        unit: 'lb',
        targetSets: 3,
        loadBasis: 'total',
        nowMs: nowLocal,
      },
      expected: {
        setupLine: 'dual pulley',
        lastLine: `LAST 300${X}8 (6${R}8), ${RATING_GLYPH.light} LIGHT, 2D AGO`,
        planLine: `PLAN 300${X}8${R}10, REPS UP (WAS 6${R}8)`,
        kickerTarget: `target 8${R}10, reps climb`,
        basisCaption: 'lb total',
        tone: 'ink',
        lastFigure: `300 ${X} 8`,
        lastNote: `Too light${J}2d ago`,
        todayFigure: `300 ${X} 8${R}10`,
        todayReason: 'Reps climb',
        todayChanged: true,
        stallLine: null,
        nudgeLine: null,
        rangeWas: null,
      },
    },
    {
      name: 'weight_up (lb, per-side, + LIGHT, TODAY)',
      input: {
        setupLabel: 'incline bench',
        last: {
          weightDisplay: '30',
          reps: 12,
          range: [10, 12],
          rating: 'light',
          at: todayIso,
        },
        today: {
          weightDisplay: '35',
          range: [6, 8],
          reason: 'weight_up',
          prevRange: [10, 12],
        },
        stepDisplay: '5',
        unit: 'lb',
        targetSets: 3,
        loadBasis: 'per-side',
        nowMs: nowLocal,
      },
      expected: {
        setupLine: 'incline bench',
        lastLine: `LAST 30${X}12 (10${R}12), ${RATING_GLYPH.light} LIGHT, TODAY`,
        planLine: `PLAN 35${X}6${R}8, WEIGHT UP (+5 LB)`,
        kickerTarget: `target 6${R}8, weight up 5 lb`,
        basisCaption: 'lb per hand',
        tone: 'ink',
        lastFigure: `30 ${X} 12`,
        lastNote: `Too light${J}today`,
        todayFigure: `35 ${X} 6${R}8`,
        todayReason: 'Weight up 5 lb',
        todayChanged: true,
        stallLine: null,
        nudgeLine: null,
        rangeWas: null,
      },
    },
    {
      name: 'reps_dropped (kg, per-side, HEAVY, 1D AGO)',
      input: {
        setupLabel: null,
        last: {
          weightDisplay: '15',
          reps: 7,
          range: [8, 10],
          rating: 'heavy',
          at: oneDayAgoIso,
        },
        today: {
          weightDisplay: '15',
          range: [6, 8],
          reason: 'reps_dropped',
          prevRange: [8, 10],
        },
        stepDisplay: '2.5',
        unit: 'kg',
        targetSets: 3,
        loadBasis: 'per-side',
        nowMs: nowLocal,
      },
      expected: {
        setupLine: null,
        lastLine: `LAST 15${X}7 (8${R}10), ${RATING_GLYPH.heavy} HEAVY, 1D AGO`,
        planLine: `PLAN 15${X}6${R}8, REPS DOWN (WAS 8${R}10)`,
        kickerTarget: `target 6${R}8, reps drop`,
        basisCaption: 'kg per hand',
        tone: 'secondary',
        lastFigure: `15 ${X} 7`,
        lastNote: `Too heavy${J}1d ago`,
        todayFigure: `15 ${X} 6${R}8`,
        todayReason: 'Reps drop',
        todayChanged: true,
        stallLine: null,
        nudgeLine: null,
        rangeWas: null,
      },
    },
    {
      name: 'weight_down (lb, total, HEAVY, 14D AGO)',
      input: {
        setupLabel: 'single pulley',
        last: {
          weightDisplay: '120',
          reps: 5,
          range: [6, 8],
          rating: 'heavy',
          at: fourteenDaysAgoIso,
        },
        today: {
          weightDisplay: '115',
          range: [6, 8],
          reason: 'weight_down',
          prevRange: null,
        },
        stepDisplay: '5',
        unit: 'lb',
        targetSets: 3,
        loadBasis: 'total',
        nowMs: nowLocal,
      },
      expected: {
        setupLine: 'single pulley',
        lastLine: `LAST 120${X}5 (6${R}8), ${RATING_GLYPH.heavy} HEAVY, 14D AGO`,
        planLine: `PLAN 115${X}6${R}8, WEIGHT DOWN (-5 LB)`,
        kickerTarget: `target 6${R}8, weight down 5 lb`,
        basisCaption: 'lb total',
        tone: 'secondary',
        lastFigure: `120 ${X} 5`,
        lastNote: `Too heavy${J}14d ago`,
        todayFigure: `115 ${X} 6${R}8`,
        todayReason: 'Weight down 5 lb',
        todayChanged: true,
        stallLine: null,
        nudgeLine: null,
        rangeWas: null,
      },
    },
    {
      name: 'holding (kg, total, RIGHT, 2D AGO)',
      input: {
        setupLabel: null,
        last: {
          weightDisplay: '60',
          reps: 9,
          range: [8, 10],
          rating: 'right',
          at: twoDaysAgoIso,
        },
        today: {
          weightDisplay: '60',
          range: [8, 10],
          reason: 'holding',
          prevRange: null,
        },
        stepDisplay: '2.5',
        unit: 'kg',
        targetSets: 3,
        loadBasis: 'total',
        nowMs: nowLocal,
      },
      expected: {
        setupLine: null,
        lastLine: `LAST 60${X}9 (8${R}10), ${RATING_GLYPH.right} RIGHT, 2D AGO`,
        planLine: `PLAN 60${X}8${R}10, HOLDING`,
        kickerTarget: `target 8${R}10`,
        basisCaption: 'kg total',
        tone: 'muted',
        lastFigure: `60 ${X} 9`,
        lastNote: `Just right${J}2d ago`,
        todayFigure: `60 ${X} 8${R}10`,
        todayReason: 'Holding',
        todayChanged: false,
        stallLine: null,
        nudgeLine: null,
        rangeWas: null,
      },
    },
    {
      name: 'holding (lb, total, UNRATED, 1D AGO)',
      input: {
        setupLabel: 'seated, neutral, v grip',
        last: {
          weightDisplay: '140',
          reps: 8,
          range: [8, 10],
          rating: null,
          at: oneDayAgoIso,
        },
        today: {
          weightDisplay: '140',
          range: [8, 10],
          reason: 'holding',
          prevRange: null,
        },
        stepDisplay: '5',
        unit: 'lb',
        targetSets: 3,
        loadBasis: 'total',
        nowMs: nowLocal,
      },
      expected: {
        setupLine: 'seated, neutral, v grip',
        lastLine: `LAST 140${X}8 (8${R}10), UNRATED, 1D AGO`,
        planLine: `PLAN 140${X}8${R}10, HOLDING`,
        kickerTarget: `target 8${R}10`,
        basisCaption: 'lb total',
        tone: 'muted',
        lastFigure: `140 ${X} 8`,
        lastNote: `Unrated${J}1d ago`,
        todayFigure: `140 ${X} 8${R}10`,
        todayReason: 'Holding',
        todayChanged: false,
        stallLine: null,
        nudgeLine: null,
        rangeWas: null,
      },
    },
    {
      name: 'first_time (with targetSets=3, no last)',
      input: {
        setupLabel: null,
        last: null,
        today: {
          weightDisplay: null,
          range: [8, 10],
          reason: 'first_time',
          prevRange: null,
        },
        stepDisplay: '5',
        unit: 'lb',
        targetSets: 3,
        loadBasis: 'per-side',
        nowMs: nowLocal,
      },
      expected: {
        setupLine: null,
        lastLine: null,
        planLine: `PLAN 3${X}8${R}10, FIRST TIME`,
        kickerTarget: `target 8${R}10`,
        basisCaption: 'lb per hand',
        tone: 'muted',
        lastFigure: null,
        lastNote: null,
        todayFigure: `${X} 8${R}10`,
        todayReason: 'First time',
        todayChanged: false,
        stallLine: null,
        nudgeLine: null,
        rangeWas: null,
      },
    },
    {
      name: 'first_time (targetSets=null, no last)',
      input: {
        setupLabel: 'far column',
        last: null,
        today: {
          weightDisplay: null,
          range: [6, 8],
          reason: 'first_time',
          prevRange: null,
        },
        stepDisplay: '2.5',
        unit: 'kg',
        targetSets: null,
        loadBasis: 'total',
        nowMs: nowLocal,
      },
      expected: {
        setupLine: 'far column',
        lastLine: null,
        planLine: `PLAN -${X}6${R}8, FIRST TIME`,
        kickerTarget: `target 6${R}8`,
        basisCaption: 'kg total',
        tone: 'muted',
        lastFigure: null,
        lastNote: null,
        todayFigure: `${X} 6${R}8`,
        todayReason: 'First time',
        todayChanged: false,
        stallLine: null,
        nudgeLine: null,
        rangeWas: null,
      },
    },
    {
      name: 'deload (lb, total, + LIGHT, 2D AGO)',
      input: {
        setupLabel: 'dual pulley',
        last: {
          weightDisplay: '300',
          reps: 12,
          range: [10, 12],
          rating: 'light',
          at: twoDaysAgoIso,
        },
        today: {
          weightDisplay: '300',
          range: [6, 8],
          reason: 'deload',
          prevRange: [10, 12],
        },
        stepDisplay: '5',
        unit: 'lb',
        targetSets: 3,
        loadBasis: 'total',
        nowMs: nowLocal,
      },
      expected: {
        setupLine: 'dual pulley',
        lastLine: `LAST 300${X}12 (10${R}12), ${RATING_GLYPH.light} LIGHT, 2D AGO`,
        planLine: `PLAN 300${X}6, DELOAD`,
        kickerTarget: 'target 6, deload',
        basisCaption: 'lb total',
        tone: 'muted',
        lastFigure: `300 ${X} 12`,
        lastNote: `Too light${J}2d ago`,
        todayFigure: `300 ${X} 6`,
        todayReason: 'Deload',
        todayChanged: true,
        stallLine: null,
        nudgeLine: null,
        rangeWas: null,
      },
    },
  ];

  it('renders every copy reason, verdict, recency, basis caption, and tone', () => {
    expect(COPY_MULTIPLY.codePointAt(0)).toBe(0x00d7);
    expect(COPY_RANGE_DASH.codePointAt(0)).toBe(0x2013);
    expect(rangeLabel([6, 8])).toBe(`6${COPY_RANGE_DASH}8`);

    const rendered: string[][] = [];
    const allStrings: string[] = [];

    for (const c of copyCases) {
      const actual = buildStationCopy(c.input);
      expect(actual).toEqual(c.expected);

      rendered.push([
        c.name,
        actual.setupLine ?? '(plain)',
        actual.lastLine ?? '(none)',
        actual.planLine,
        actual.kickerTarget,
        actual.basisCaption,
        actual.tone,
      ]);

      for (const value of Object.values(actual)) {
        if (typeof value === 'string') {
          allStrings.push(value);
        }
      }
    }

    // Character scan: ASCII + {U+00D7, U+2013, U+2713, U+2212, U+00B7, U+2009} ONLY; no em dash.
    const ALLOWED_NON_ASCII = new Set([0x00d7, 0x2013, 0x2713, 0x2212, 0x00b7, 0x2009]);
    for (const str of allStrings) {
      expect(str.includes('\u2014')).toBe(false);
      // Owner's copy law: no EARNED in any letter case, no bare (UP) or (DOWN).
      expect(/\bearned\b/i.test(str), `Retired word EARNED in "${str}"`).toBe(false);
      expect(str.endsWith('(UP)'), `Bare (UP) suffix in "${str}"`).toBe(false);
      expect(str.endsWith('(DOWN)'), `Bare (DOWN) suffix in "${str}"`).toBe(false);
      for (const ch of str) {
        const cp = ch.codePointAt(0) ?? 0;
        const allowed = cp <= 0x7f || ALLOWED_NON_ASCII.has(cp);
        expect(allowed, `Disallowed char U+${cp.toString(16).toUpperCase()} in "${str}"`).toBe(
          true,
        );
      }
    }

    console.log(
      formatTable(
        'Table 7: Station copy (buildStationCopy)',
        ['case', 'setupLine', 'lastLine', 'planLine', 'kickerTarget', 'basisCaption', 'tone'],
        rendered,
      ),
    );
  });

  it('structured copy — holding: lastFigure, lastNote, todayFigure, Holding, todayChanged false', () => {
    const copy = buildStationCopy({
      setupLabel: 'dual pulley, column 2',
      last: {
        weightDisplay: '37.5',
        reps: 10,
        range: [8, 10],
        rating: 'right',
        at: todayIso,
      },
      today: {
        weightDisplay: '37.5',
        range: [8, 10],
        reason: 'holding',
        prevRange: null,
      },
      stepDisplay: '2.5',
      unit: 'kg',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: nowLocal,
    });
    expect(copy.lastFigure).toBe(`37.5 ${X} 10`);
    expect(copy.lastNote).toBe(`Just right${J}today`);
    expect(copy.todayFigure).toBe(`37.5 ${X} 8${R}10`);
    expect(copy.todayReason).toBe('Holding');
    expect(copy.todayChanged).toBe(false);
  });

  it('structured copy — moving: reps climb, weight up, reps drop, weight down set todayChanged true', () => {
    const base = {
      setupLabel: 'dual pulley',
      last: {
        weightDisplay: '37.5',
        reps: 10,
        range: [8, 10] as Rung,
        rating: 'light' as const,
        at: twoDaysAgoIso,
      },
      stepDisplay: '2.5',
      unit: 'kg' as const,
      targetSets: 3,
      loadBasis: 'total' as const,
      nowMs: nowLocal,
    };

    const climbed = buildStationCopy({
      ...base,
      today: { weightDisplay: '37.5', range: [10, 12], reason: 'reps_climbed', prevRange: [8, 10] },
    });
    expect(climbed.todayFigure).toBe(`37.5 ${X} 10${R}12`);
    expect(climbed.todayReason).toBe('Reps climb');
    expect(climbed.todayChanged).toBe(true);

    const up = buildStationCopy({
      ...base,
      today: { weightDisplay: '40', range: [8, 10], reason: 'weight_up', prevRange: [12, 15] },
    });
    expect(up.todayFigure).toBe(`40 ${X} 8${R}10`);
    expect(up.todayReason).toBe('Weight up 2.5 kg');
    expect(up.todayChanged).toBe(true);

    const dropped = buildStationCopy({
      ...base,
      last: { ...base.last, rating: 'heavy' },
      today: { weightDisplay: '37.5', range: [6, 8], reason: 'reps_dropped', prevRange: [8, 10] },
    });
    expect(dropped.lastNote).toBe(`Too heavy${J}2d ago`);
    expect(dropped.todayReason).toBe('Reps drop');
    expect(dropped.todayChanged).toBe(true);

    const down = buildStationCopy({
      ...base,
      last: { ...base.last, rating: 'heavy' },
      today: { weightDisplay: '35', range: [8, 10], reason: 'weight_down', prevRange: null },
    });
    expect(down.todayReason).toBe('Weight down 2.5 kg');
    expect(down.todayChanged).toBe(true);
  });

  it('structured copy — first time: todayFigure uses reps only, First time, todayChanged false', () => {
    const copy = buildStationCopy({
      setupLabel: null,
      last: null,
      today: {
        weightDisplay: null,
        range: [8, 10],
        reason: 'first_time',
        prevRange: null,
      },
      stepDisplay: '2.5',
      unit: 'kg',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: nowLocal,
    });
    expect(copy.lastFigure).toBeNull();
    expect(copy.lastNote).toBeNull();
    expect(copy.todayFigure).toBe(`${X} 8${R}10`);
    expect(copy.todayReason).toBe('First time');
    expect(copy.todayChanged).toBe(false);
  });

  it('structured copy — no history and bodyweight: null last fields when absent, x reps when load is 0', () => {
    const noHistory = buildStationCopy({
      setupLabel: 'cable tower',
      last: null,
      today: {
        weightDisplay: '20',
        range: [10, 12],
        reason: 'holding',
        prevRange: null,
      },
      stepDisplay: '2.5',
      unit: 'kg',
      targetSets: 2,
      loadBasis: 'total',
      nowMs: nowLocal,
    });
    expect(noHistory.lastFigure).toBeNull();
    expect(noHistory.lastNote).toBeNull();
    expect(noHistory.todayFigure).toBe(`20 ${X} 10${R}12`);

    const bodyweight = buildStationCopy({
      setupLabel: null,
      last: {
        weightDisplay: '0',
        reps: 15,
        range: [12, 15],
        rating: null,
        at: todayIso,
      },
      today: {
        weightDisplay: '0',
        range: [12, 15],
        reason: 'holding',
        prevRange: null,
      },
      stepDisplay: '2.5',
      unit: 'kg',
      targetSets: 2,
      loadBasis: 'total',
      nowMs: nowLocal,
    });
    expect(bodyweight.lastFigure).toBe(`${X} 15`);
    expect(bodyweight.lastNote).toBe(`Unrated${J}today`);
    expect(bodyweight.todayFigure).toBe(`${X} 12${R}15`);
    expect(bodyweight.todayReason).toBe('Holding');
    expect(bodyweight.todayChanged).toBe(false);
  });

  it('structured copy — deload: Deload reason with todayChanged true and origin low-end reps', () => {
    const copy = buildStationCopy({
      setupLabel: 'dual pulley',
      last: {
        weightDisplay: '300',
        reps: 12,
        range: [10, 12],
        rating: 'light',
        at: twoDaysAgoIso,
      },
      today: {
        weightDisplay: '300',
        range: [8, 10],
        reason: 'deload',
        prevRange: [10, 12],
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: nowLocal,
    });
    expect(copy.lastFigure).toBe(`300 ${X} 12`);
    expect(copy.lastNote).toBe(`Too light${J}2d ago`);
    expect(copy.todayFigure).toBe(`300 ${X} 8`);
    expect(copy.todayReason).toBe('Deload');
    expect(copy.todayChanged).toBe(true);
  });
});

describe('setupPlan - resolveDefaultSetup precedence', () => {
  const historySessions: ReadonlyArray<PlanSession> = [
    makeSession('2026-12-01T10:00:00Z', [
      {
        exerciseName: 'Cable Row',
        setupLabel: 'dual pulley',
        loadBasis: 'per-side',
        sets: [{ weight: 40, reps: 10 }],
      },
      {
        exerciseName: 'Dumbbell Curl',
        setupLabel: null,
        loadBasis: 'total',
        sets: [{ weight: 30, reps: 10 }],
      },
    ]),
    makeSession('2026-12-05T10:00:00Z', [
      {
        exerciseName: 'Cable Row',
        setupLabel: 'single pulley',
        loadBasis: 'total',
        sets: [{ weight: 50, reps: 10 }],
      },
    ]),
  ];

  const cases: ReadonlyArray<{
    caseName: string;
    args: Parameters<typeof resolveDefaultSetup>[0];
    expected: ReturnType<typeof resolveDefaultSetup>;
  }> = [
    {
      caseName: 'pinned string with history basis',
      args: {
        sessions: historySessions,
        exerciseName: 'Cable Row',
        pinnedLabel: 'dual pulley',
        authoredLabel: 'seated, neutral, v grip',
        catalogBasis: 'total',
      },
      expected: {
        label: 'dual pulley',
        loadBasis: 'per-side',
        source: 'pinned',
      },
    },
    {
      caseName: 'pinned string without history -> catalog fallback',
      args: {
        sessions: historySessions,
        exerciseName: 'Cable Row',
        pinnedLabel: 'far column',
        authoredLabel: 'seated, neutral, v grip',
        catalogBasis: 'total',
      },
      expected: {
        label: 'far column',
        loadBasis: 'total',
        source: 'pinned',
      },
    },
    {
      caseName: 'pinned null with plain history basis',
      args: {
        sessions: historySessions,
        exerciseName: 'Dumbbell Curl',
        pinnedLabel: null,
        authoredLabel: 'incline',
        catalogBasis: 'per-side',
      },
      expected: {
        label: null,
        loadBasis: 'total',
        source: 'pinned',
      },
    },
    {
      caseName: 'pinned null without plain history -> catalog fallback',
      args: {
        sessions: historySessions,
        exerciseName: 'Cable Row',
        pinnedLabel: null,
        authoredLabel: 'seated, neutral, v grip',
        catalogBasis: 'per-side',
      },
      expected: {
        label: null,
        loadBasis: 'per-side',
        source: 'pinned',
      },
    },
    {
      caseName: 'recent labelled setup wins with its basis',
      args: {
        sessions: historySessions,
        exerciseName: 'Cable Row',
        authoredLabel: 'seated, neutral, v grip',
        catalogBasis: 'per-side',
      },
      expected: {
        label: 'single pulley',
        loadBasis: 'total',
        source: 'recent',
      },
    },
    {
      caseName: 'recent plain setup beats authoredLabel, keeps history basis',
      args: {
        sessions: historySessions,
        exerciseName: 'Dumbbell Curl',
        authoredLabel: 'incline',
        catalogBasis: 'per-side',
      },
      expected: {
        label: null,
        loadBasis: 'total',
        source: 'recent',
      },
    },
    {
      caseName: 'authored label when movement has no history',
      args: {
        sessions: historySessions,
        exerciseName: 'Lat Pulldown',
        authoredLabel: 'wide bar',
        catalogBasis: 'total',
      },
      expected: {
        label: 'wide bar',
        loadBasis: 'total',
        source: 'authored',
      },
    },
    {
      caseName: 'plain when movement has no history and no authored label',
      args: {
        sessions: historySessions,
        exerciseName: 'Lateral Raise',
        authoredLabel: null,
        catalogBasis: 'per-side',
      },
      expected: {
        label: null,
        loadBasis: 'per-side',
        source: 'plain',
      },
    },
  ];

  it('resolves default setup label, basis, and source across all precedence branches', () => {
    const rendered: string[][] = [];

    for (const c of cases) {
      const actual = resolveDefaultSetup(c.args);
      expect(actual).toEqual(c.expected);
      rendered.push([
        c.caseName,
        c.args.pinnedLabel === undefined ? '(undef)' : (c.args.pinnedLabel ?? '(null)'),
        c.args.authoredLabel ?? '(null)',
        c.args.catalogBasis,
        actual.label ?? '(null)',
        actual.loadBasis,
        actual.source,
      ]);
    }

    console.log(
      formatTable(
        'Table 8: Default setup resolution (resolveDefaultSetup)',
        ['case', 'pinned', 'authored', 'catalog', 'resolvedLabel', 'loadBasis', 'source'],
        rendered,
      ),
    );
    expect(rendered).toHaveLength(cases.length);
    const tones: readonly PlanTone[] = ['ink', 'secondary', 'muted'];
    expect(tones).toHaveLength(3);
  });
});

describe('derivePlanWithCurrentBlock (D3 live-block preview)', () => {
  const stepKg = fromDisplayWeight(5, 'lb');
  const baseHistory: PlanSession[] = [
    makeSession('2026-12-10T10:00:00Z', [
      {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        rating: 'light',
        sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
      },
      {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'single pulley',
        loadBasis: 'total',
        rating: 'right',
        sets: [{ weight: fromDisplayWeight(120, 'lb'), reps: 10 }],
      },
    ]),
  ];

  it('one block appended: advances the plan using the current block as newest without mutating history', () => {
    const plan = derivePlanWithCurrentBlock({
      sessions: baseHistory,
      currentBlock: {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        rating: 'light',
        sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 12 }],
      },
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      stepKg,
    });

    expect(baseHistory).toHaveLength(1);
    expect(plan.instanceCount).toBe(2);
    expect(plan.today.reason).toBe('reps_climbed');
    expect(plan.today.range).toEqual([12, 15]);
    expect(plan.today.prevRange).toEqual([10, 12]);
  });

  it('two blocks appended: iterates all appended blocks (two lights bump weight; separate setup stays isolated)', () => {
    const planAfterTwoLights = derivePlanWithCurrentBlock({
      sessions: baseHistory,
      currentBlock: [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 12 }],
        },
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 15 }],
        },
      ],
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      stepKg,
    });

    expect(planAfterTwoLights.instanceCount).toBe(3);
    expect(planAfterTwoLights.today.reason).toBe('weight_up');
    expect(planAfterTwoLights.today.range).toEqual([8, 10]);
    expect(
      roundDisplayWeight(toDisplayWeight(planAfterTwoLights.today.weightKg ?? 0, 'lb')),
    ).toBe(305);

    // Two blocks of different cable setups in the same live session stay independent.
    const singlePulleyPlan = derivePlanWithCurrentBlock({
      sessions: baseHistory,
      currentBlock: [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 12 }],
        },
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'single pulley',
          loadBasis: 'total',
          rating: 'heavy',
          sets: [{ weight: fromDisplayWeight(120, 'lb'), reps: 8 }],
        },
      ],
      exerciseName: 'Lat Pulldown',
      setupLabel: 'single pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      stepKg,
    });

    expect(singlePulleyPlan.instanceCount).toBe(2);
    expect(singlePulleyPlan.today.reason).toBe('weight_down');
    expect(
      roundDisplayWeight(toDisplayWeight(singlePulleyPlan.today.weightKg ?? 0, 'lb')),
    ).toBe(115);
  });

  it('a block with no sets (or only half-filled sets) changes nothing', () => {
    const baseline = derivePlan({
      sessions: baseHistory,
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      stepKg,
    });

    const withEmptySets = derivePlanWithCurrentBlock({
      sessions: baseHistory,
      currentBlock: {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        rating: 'light',
        sets: [],
      },
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      stepKg,
    });

    const withHalfFilledSet = derivePlanWithCurrentBlock({
      sessions: baseHistory,
      currentBlock: {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        rating: 'heavy',
        sets: [{ weight: null, reps: 10 }],
      },
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      stepKg,
    });

    expect(withEmptySets).toEqual(baseline);
    expect(withHalfFilledSet).toEqual(baseline);
  });
});

describe('applyDeloadToPlan (D4)', () => {
  it('forces origin low end and deload reason regardless of underlying plan reason', () => {
    const history: PlanSession[] = [
      makeSession('2026-12-10T12:00:00Z', [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
        },
      ]),
    ];
    const raw = derivePlan({
      sessions: history,
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      stepKg: fromDisplayWeight(5, 'lb'),
      deload: true,
    });
    expect(raw.today.reason).toBe('reps_climbed');
    expect(raw.today.reps).toBe(10);

    // Off: returns plan untouched.
    expect(applyDeloadToPlan(raw, [8, 10], false)).toBe(raw);

    // On: forces origin low end (8) and reason 'deload'.
    const deloaded = applyDeloadToPlan(raw, [8, 10], true);
    expect(deloaded.today.reason).toBe('deload');
    expect(deloaded.today.range).toEqual([8, 10]);
    expect(deloaded.today.reps).toBe(8);
    expect(deloaded.today.prevRange).toBeNull();

    const copy = buildStationCopy({
      setupLabel: 'dual pulley',
      last: null,
      today: {
        weightDisplay: String(roundDisplayWeight(toDisplayWeight(deloaded.today.weightKg ?? 0, 'lb'))),
        range: deloaded.today.range,
        reason: deloaded.today.reason,
        prevRange: deloaded.today.prevRange,
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: Date.parse('2026-12-12T12:00:00Z'),
    });
    expect(copy.planLine).toBe('PLAN 300×8, DELOAD');
    expect(copy.kickerTarget).toBe('target 8, deload');
    expect(copy.tone).toBe('muted');
  });
});

describe('buildStationCopy - planPrefix (default PLAN vs NEXT TIME preview)', () => {
  const NOW_MS = Date.parse('2026-12-12T12:00:00Z');
  const X = COPY_MULTIPLY;
  const R = COPY_RANGE_DASH;

  it('uses PLAN by default and NEXT TIME when asked for a climb, a weight step, and a hold', () => {
    const base = {
      setupLabel: 'dual pulley',
      last: null,
      stepDisplay: '5',
      unit: 'lb' as const,
      targetSets: 3,
      loadBasis: 'total' as const,
      nowMs: NOW_MS,
    };

    // Station head (today) vs post-rating preview (next session) for a climb
    const headClimb = buildStationCopy({
      ...base,
      today: {
        weightDisplay: '300',
        range: [10, 12],
        reason: 'reps_climbed',
        prevRange: [8, 10],
      },
    });
    const previewClimb = buildStationCopy({
      ...base,
      today: {
        weightDisplay: '300',
        range: [12, 15],
        reason: 'reps_climbed',
        prevRange: [10, 12],
      },
      planPrefix: 'NEXT TIME',
    });
    expect(headClimb.planLine).toBe(`PLAN 300${X}10${R}12, REPS UP (WAS 8${R}10)`);
    expect(previewClimb.planLine).toBe(`NEXT TIME 300${X}12${R}15, REPS UP (WAS 10${R}12)`);

    // Weight step
    const weightUpToday = {
      weightDisplay: '305',
      range: [8, 10] as Rung,
      reason: 'weight_up' as const,
      prevRange: [12, 15] as Rung,
    };
    expect(buildStationCopy({ ...base, today: weightUpToday }).planLine).toBe(
      `PLAN 305${X}8${R}10, WEIGHT UP (+5 LB)`,
    );
    expect(
      buildStationCopy({ ...base, today: weightUpToday, planPrefix: 'NEXT TIME' }).planLine,
    ).toBe(`NEXT TIME 305${X}8${R}10, WEIGHT UP (+5 LB)`);

    // Hold
    const holdToday = {
      weightDisplay: '300',
      range: [10, 12] as Rung,
      reason: 'holding' as const,
      prevRange: null,
    };
    expect(buildStationCopy({ ...base, today: holdToday }).planLine).toBe(
      `PLAN 300${X}10${R}12, HOLDING`,
    );
    expect(
      buildStationCopy({ ...base, today: holdToday, planPrefix: 'NEXT TIME' }).planLine,
    ).toBe(`NEXT TIME 300${X}10${R}12, HOLDING`);
  });
});

describe('boardRowLabel - session board duplicate movement disambiguation', () => {
  const DOT = COPY_MIDDOT;

  it('omits setup label for a movement with a single block', () => {
    expect(COPY_MIDDOT.codePointAt(0)).toBe(0x00b7);
    const blocks = [
      { exerciseName: 'Machine Ab Crunch', setupLabel: 'rope' },
      { exerciseName: 'Lat Pulldown', setupLabel: 'dual pulley' },
    ];
    expect(boardRowLabel(blocks, 0)).toBe('Machine Ab Crunch');
    expect(boardRowLabel(blocks, 1)).toBe('Lat Pulldown');
  });

  it('names each setup for two labelled blocks of the same movement', () => {
    const blocks = [
      { exerciseName: 'Lat Pulldown', setupLabel: 'dual pulley' },
      { exerciseName: 'Lat Pulldown', setupLabel: 'single pulley' },
      { exerciseName: 'Machine Ab Crunch', setupLabel: null },
    ];
    expect(boardRowLabel(blocks, 0)).toBe(`Lat Pulldown ${DOT} dual pulley`);
    expect(boardRowLabel(blocks, 1)).toBe(`Lat Pulldown ${DOT} single pulley`);
    expect(boardRowLabel(blocks, 2)).toBe('Machine Ab Crunch');
  });

  it('names a plain block among duplicates as plain setup', () => {
    const blocks = [
      { exerciseName: 'Lat Pulldown', setupLabel: 'dual pulley' },
      { exerciseName: 'Lat Pulldown', setupLabel: null },
      { exerciseName: 'Lat Pulldown', setupLabel: '   ' },
    ];
    expect(boardRowLabel(blocks, 0)).toBe(`Lat Pulldown ${DOT} dual pulley`);
    expect(boardRowLabel(blocks, 1)).toBe(`Lat Pulldown ${DOT} plain setup`);
    expect(boardRowLabel(blocks, 2)).toBe(`Lat Pulldown ${DOT} plain setup`);
  });

  it('returns a long setup label whole without truncation or ellipsis', () => {
    const longSetup = 'underhand, wide neutral grip, lat bar, dual pulley, far column';
    const blocks = [
      { exerciseName: 'Lat Pulldown', setupLabel: longSetup },
      { exerciseName: 'Lat Pulldown', setupLabel: 'single pulley' },
    ];
    expect(boardRowLabel(blocks, 0)).toBe(`Lat Pulldown ${DOT} ${longSetup}`);
    expect(boardRowLabel(blocks, 0).includes('...')).toBe(false);
    expect(boardRowLabel(blocks, 0).includes('\u2026')).toBe(false);
  });
});

describe('prescribeSlot - Home and split picker per-setup prescriptions', () => {
  const X = COPY_MULTIPLY;
  const R = COPY_RANGE_DASH;
  const NOW_MS = Date.parse('2026-12-12T12:00:00Z');

  const latSlot = {
    exerciseSlug: 'lat-pulldown',
    exerciseName: 'Lat Pulldown',
    sets: [3, 3] as const,
    reps: [8, 10] as const,
    authoredLabel: legacySetupFromTags(['lat-bar']),
    overrideKey: 'twoADay:2:am:1',
  };

  it('(a) prescribes two different answers for 300 lb at "dual pulley" (rated light) and 120 lb at "single pulley"', () => {
    const sessions: PlanSession[] = [
      makeSession('2026-12-08T10:00:00Z', [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'single pulley',
          loadBasis: 'total',
          rating: 'right',
          sets: [{ weight: fromDisplayWeight(120, 'lb'), reps: 9 }],
        },
      ]),
      makeSession('2026-12-10T10:00:00Z', [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
        },
      ]),
    ];

    // Most recent setup is "dual pulley" (300 lb rated light -> reps climbed 8–10 to 10–12).
    const dualRx = prescribeSlot({
      slot: latSlot,
      sessions,
      unit: 'lb',
      deload: false,
      nowMs: NOW_MS,
    });

    expect(dualRx.setupLabel).toBe('dual pulley');
    expect(dualRx.setupSource).toBe('recent');
    expect(dualRx.loadBasis).toBe('total');
    expect(dualRx.weightDisplay).toBe(300);
    expect(dualRx.range).toEqual([10, 12]);
    expect(dualRx.reason).toBe('reps_climbed');
    expect(dualRx.reasonText).toBe(`REPS UP (WAS 8${R}10)`);
    expect(dualRx.figure).toBe(`300 ${X} 10${R}12`);
    expect(dualRx.figureMuted).toBe(false);
    expect(dualRx.homeMeta).toBe(`dual pulley${FACT_JOIN}REPS UP (WAS 8${R}10)`);
    expect(dualRx.pickerMeta).toBe('dual pulley');
    expect(dualRx.copy.planLine).toBe(`PLAN 300${X}10${R}12, REPS UP (WAS 8${R}10)`);

    // When "single pulley" is the active station (e.g. pinned or most recent), it reads 120 lb holding 8–10.
    const singleRx = prescribeSlot({
      slot: latSlot,
      sessions,
      overrides: { 'twoADay:2:am:1': { setupLabel: 'single pulley' } },
      unit: 'lb',
      deload: false,
      nowMs: NOW_MS,
    });

    expect(singleRx.setupLabel).toBe('single pulley');
    expect(singleRx.setupSource).toBe('pinned');
    expect(singleRx.loadBasis).toBe('total');
    expect(singleRx.weightDisplay).toBe(120);
    expect(singleRx.range).toEqual([8, 10]);
    expect(singleRx.reason).toBe('holding');
    expect(singleRx.reasonText).toBeNull();
    expect(singleRx.figure).toBe(`120 ${X} 8${R}10`);
    expect(singleRx.figureMuted).toBe(false);
    expect(singleRx.homeMeta).toBe('single pulley');
    expect(singleRx.pickerMeta).toBe('single pulley');
    expect(singleRx.copy.planLine).toBe(`PLAN 120${X}8${R}10, HOLDING`);
  });

  it('(b) lets a pinned override win over more recent movement history (including pinning plain)', () => {
    const sessions: PlanSession[] = [
      makeSession('2026-12-06T10:00:00Z', [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'single pulley',
          loadBasis: 'total',
          rating: 'right',
          sets: [{ weight: fromDisplayWeight(120, 'lb'), reps: 9 }],
        },
      ]),
      makeSession('2026-12-10T10:00:00Z', [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
        },
      ]),
    ];

    const pinnedSingle = prescribeSlot({
      slot: latSlot,
      sessions,
      overrides: { 'twoADay:2:am:1': { setupLabel: 'single pulley' } },
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(pinnedSingle.setupLabel).toBe('single pulley');
    expect(pinnedSingle.setupSource).toBe('pinned');
    expect(pinnedSingle.weightDisplay).toBe(120);
    expect(pinnedSingle.figure).toBe(`120 ${X} 8${R}10`);

    // Pinning null pins the plain setup, winning over labelled history.
    const pinnedPlain = prescribeSlot({
      slot: latSlot,
      sessions,
      overrides: { 'twoADay:2:am:1': { setupLabel: null } },
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(pinnedPlain.setupLabel).toBeNull();
    expect(pinnedPlain.setupSource).toBe('pinned');
    expect(pinnedPlain.weightDisplay).toBeNull();
    expect(pinnedPlain.figure).toBe(`8${R}10`);
    expect(pinnedPlain.figureMuted).toBe(true);
    expect(pinnedPlain.homeMeta).toBeNull();
    expect(pinnedPlain.pickerMeta).toBeNull();
  });

  it('(c) returns unset figure on first time at a setup while the movement has history at another setup', () => {
    const sessions: PlanSession[] = [
      makeSession('2026-12-10T10:00:00Z', [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
        },
      ]),
    ];

    const firstTimeAtOtherSetup = prescribeSlot({
      slot: latSlot,
      sessions,
      overrides: { 'twoADay:2:am:1': { setupLabel: 'far column' } },
      unit: 'lb',
      nowMs: NOW_MS,
    });

    expect(firstTimeAtOtherSetup.setupLabel).toBe('far column');
    expect(firstTimeAtOtherSetup.setupSource).toBe('pinned');
    expect(firstTimeAtOtherSetup.weightDisplay).toBeNull();
    expect(firstTimeAtOtherSetup.range).toEqual([8, 10]);
    expect(firstTimeAtOtherSetup.reason).toBe('first_time');
    expect(firstTimeAtOtherSetup.reasonText).toBeNull();
    expect(firstTimeAtOtherSetup.figure).toBe(`8${R}10`);
    expect(firstTimeAtOtherSetup.figureMuted).toBe(true);
    expect(firstTimeAtOtherSetup.homeMeta).toBe('far column');
    expect(firstTimeAtOtherSetup.pickerMeta).toBe('far column');
    expect(firstTimeAtOtherSetup.copy.planLine).toBe(`PLAN 3${X}8${R}10, FIRST TIME`);
  });

  it('(d) derives a per-side basis and per-side figure from a legacy per-arm row (and respects catalog basis defaults)', () => {
    const legacySessions: PlanSession[] = [
      makeSession('2026-11-15T10:00:00Z', [
        {
          exerciseName: 'Cable Lateral Raise',
          tags: ['single-pulley', 'per-arm'],
          rating: 'right',
          sets: [{ weight: fromDisplayWeight(20, 'lb'), reps: 12 }],
        },
      ]),
    ];

    // Cable catalog default is 'total', but the setup's legacy per-arm row wins.
    const cablePerArm = prescribeSlot({
      slot: {
        exerciseSlug: 'cable-lateral-raise',
        exerciseName: 'Cable Lateral Raise',
        sets: [3, 3],
        reps: [10, 12],
        authoredLabel: null,
      },
      sessions: legacySessions,
      unit: 'lb',
      nowMs: NOW_MS,
    });

    expect(cablePerArm.setupLabel).toBe('single pulley');
    expect(cablePerArm.loadBasis).toBe('per-side');
    expect(cablePerArm.weightDisplay).toBe(20);
    expect(cablePerArm.figure).toBe(`20 ${X} 10${R}12`);
    expect(cablePerArm.figure.includes('s')).toBe(false);
    expect(cablePerArm.copy.basisCaption).toBe('lb per hand');
    expect(cablePerArm.homeMeta).toBe(`single pulley${FACT_JOIN}lb per hand`);
    expect(cablePerArm.pickerMeta).toBe('single pulley');

    // Catalog basis defaults on first use (d23): total for every lift —
    // barbell, single-implement dumbbell and pair dumbbell alike.
    const barbellRx = prescribeSlot({
      slot: {
        exerciseSlug: 'incline-barbell-press',
        exerciseName: 'Incline Barbell Press',
        sets: [3, 3],
        reps: [6, 8],
        authoredLabel: null,
      },
      sessions: [],
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(barbellRx.loadBasis).toBe('total');
    expect(barbellRx.homeMeta).toBeNull();

    const gobletRx = prescribeSlot({
      slot: {
        exerciseSlug: 'plie-dumbbell-squat',
        exerciseName: 'Plie Dumbbell Squat',
        sets: [3, 3],
        reps: [8, 10],
        authoredLabel: null,
      },
      sessions: [],
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(gobletRx.loadBasis).toBe('total');
    expect(gobletRx.homeMeta).toBeNull();

    const dbCurlRx = prescribeSlot({
      slot: {
        exerciseSlug: 'dumbbell-curl',
        exerciseName: 'Dumbbell Curl',
        sets: [3, 3],
        reps: [8, 10],
        authoredLabel: null,
      },
      sessions: [],
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(dbCurlRx.loadBasis).toBe('total');
    expect(dbCurlRx.copy.basisCaption).toBe('lb total');
    expect(dbCurlRx.homeMeta).toBeNull();
  });

  it('(e) shows the origin range low end during a deload week (loaded and unset)', () => {
    const threeLights: PlanSession[] = [
      makeSession('2026-12-06T10:00:00Z', [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
        },
      ]),
      makeSession('2026-12-08T10:00:00Z', [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 12 }],
        },
      ]),
      makeSession('2026-12-10T10:00:00Z', [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          rating: 'light',
          sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 15 }],
        },
      ]),
    ];

    const deloadLoaded = prescribeSlot({
      slot: latSlot,
      sessions: threeLights,
      unit: 'lb',
      deload: true,
      nowMs: NOW_MS,
    });

    expect(deloadLoaded.reason).toBe('deload');
    expect(deloadLoaded.reasonText).toBeNull();
    expect(deloadLoaded.weightDisplay).toBe(300); // weight bump suppressed on deload
    expect(deloadLoaded.range).toEqual([8, 10]);
    expect(deloadLoaded.figure).toBe(`300 ${X} 8`);
    expect(deloadLoaded.figureMuted).toBe(false);
    expect(deloadLoaded.homeMeta).toBe('dual pulley');
    expect(deloadLoaded.pickerMeta).toBe('dual pulley');
    expect(deloadLoaded.copy.planLine).toBe(`PLAN 300${X}8, DELOAD`);

    const deloadUnset = prescribeSlot({
      slot: { ...latSlot, authoredLabel: null },
      sessions: [],
      unit: 'lb',
      deload: true,
      nowMs: NOW_MS,
    });

    expect(deloadUnset.reason).toBe('deload');
    expect(deloadUnset.weightDisplay).toBeNull();
    expect(deloadUnset.figure).toBe('8');
    expect(deloadUnset.figureMuted).toBe(true);
  });

  it('(f) produces all four progression reason strings and stays silent for holding and first_time', () => {
    const w300 = fromDisplayWeight(300, 'lb');
    const makeRow = (rating: string | null, reps: number): PlanExerciseRow => ({
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      rating,
      sets: [{ weight: w300, reps }],
    });

    // 1. reps_climbed -> REPS UP (WAS 8–10)
    const repsUp = prescribeSlot({
      slot: latSlot,
      sessions: [makeSession('2026-12-10T10:00:00Z', [makeRow('light', 10)])],
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(repsUp.reason).toBe('reps_climbed');
    expect(repsUp.reasonText).toBe(`REPS UP (WAS 8${R}10)`);
    expect(repsUp.figure).toBe(`300 ${X} 10${R}12`);

    // 2. weight_up -> WEIGHT UP (+5 LB)
    const weightUp = prescribeSlot({
      slot: latSlot,
      sessions: [
        makeSession('2026-12-06T10:00:00Z', [makeRow('light', 10)]),
        makeSession('2026-12-08T10:00:00Z', [makeRow('light', 12)]),
        makeSession('2026-12-10T10:00:00Z', [makeRow('light', 15)]),
      ],
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(weightUp.reason).toBe('weight_up');
    expect(weightUp.reasonText).toBe('WEIGHT UP (+5 LB)');
    expect(weightUp.figure).toBe(`305 ${X} 8${R}10`);

    // 3. reps_dropped -> REPS DOWN (WAS 10–12)
    const repsDown = prescribeSlot({
      slot: latSlot,
      sessions: [
        makeSession('2026-12-08T10:00:00Z', [makeRow('light', 10)]),
        makeSession('2026-12-10T10:00:00Z', [makeRow('heavy', 9)]),
      ],
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(repsDown.reason).toBe('reps_dropped');
    expect(repsDown.reasonText).toBe(`REPS DOWN (WAS 10${R}12)`);
    expect(repsDown.figure).toBe(`300 ${X} 8${R}10`);

    // 4. weight_down -> WEIGHT DOWN (-5 LB)
    const weightDown = prescribeSlot({
      slot: latSlot,
      sessions: [makeSession('2026-12-10T10:00:00Z', [makeRow('heavy', 7)])],
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(weightDown.reason).toBe('weight_down');
    expect(weightDown.reasonText).toBe('WEIGHT DOWN (-5 LB)');
    expect(weightDown.figure).toBe(`295 ${X} 8${R}10`);

    // 5. holding (silent)
    const holding = prescribeSlot({
      slot: latSlot,
      sessions: [makeSession('2026-12-10T10:00:00Z', [makeRow('right', 9)])],
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(holding.reason).toBe('holding');
    expect(holding.reasonText).toBeNull();
    expect(holding.homeMeta).toBe('dual pulley');

    // 6. first_time (silent)
    const firstTime = prescribeSlot({
      slot: { ...latSlot, authoredLabel: null },
      sessions: [],
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(firstTime.reason).toBe('first_time');
    expect(firstTime.reasonText).toBeNull();
    expect(firstTime.homeMeta).toBeNull();

    // Copy law invariant across every generated string: no EARNED, no bare UP/DOWN.
    const allStrings = [repsUp, weightUp, repsDown, weightDown, holding, firstTime]
      .flatMap((rx) => [
        rx.figure,
        rx.reasonText,
        rx.homeMeta,
        rx.pickerMeta,
        rx.copy.planLine,
        rx.copy.kickerTarget,
      ])
      .filter((s): s is string => typeof s === 'string');

    for (const s of allStrings) {
      expect(/\bearned\b/i.test(s), `Retired word EARNED in "${s}"`).toBe(false);
      expect(s.endsWith('(UP)'), `Bare (UP) in "${s}"`).toBe(false);
      expect(s.endsWith('(DOWN)'), `Bare (DOWN) in "${s}"`).toBe(false);
    }
  });
});

// ── d23: total is the default load basis for every lift (owner's decision,
// 2026-12-14). An automatic per-side default on dumbbell lifts let a lifter
// type the carried weight and read it doubled for weeks. Per hand is chosen
// explicitly per setup; a setup's stored basis never moves.

describe('d23 — total is the default for every lift; an existing setup keeps its stored basis', () => {
  const NOW_MS = Date.parse('2026-12-14T12:00:00Z');
  const slotFor = (exerciseSlug: string, exerciseName: string) => ({
    exerciseSlug,
    exerciseName,
    sets: [3, 3] as const,
    reps: [8, 10] as const,
    authoredLabel: null,
  });
  const bssSlot = slotFor('bulgarian-split-squat', 'Bulgarian Split Squat');

  it('a station with no history opens on total: a barbell lift, a two-dumbbell lift, a single-implement lift, and a name on the single-implement pattern', () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['incline-barbell-press', 'Incline Barbell Press'],
      ['dumbbell-curl', 'Dumbbell Curl'],
      ['bulgarian-split-squat', 'Bulgarian Split Squat'],
      ['dumbbell-goblet-squat', 'Dumbbell Goblet Squat'],
      ['kettlebell-halo', 'Kettlebell Halo'],
    ];

    for (const [exerciseSlug, exerciseName] of cases) {
      const rx = prescribeSlot({
        slot: slotFor(exerciseSlug, exerciseName),
        sessions: [],
        unit: 'lb',
        nowMs: NOW_MS,
      });
      expect(rx.setupSource, exerciseName).toBe('plain');
      expect(rx.loadBasis, exerciseName).toBe('total');
      expect(rx.copy.basisCaption, exerciseName).toBe('lb total');
      expect(rx.homeMeta, exerciseName).toBeNull();
    }
  });

  it('an existing setup keeps its stored basis: a per-hand row still opens per hand, a total row still opens total', () => {
    const bss = (loadBasis: LoadBasis): PlanExerciseRow => ({
      exerciseName: 'Bulgarian Split Squat',
      setupLabel: null,
      loadBasis,
      sets: [{ weight: fromDisplayWeight(60, 'lb'), reps: 10 }],
    });
    const perHand: PlanSession[] = [makeSession('2026-12-10T10:00:00Z', [bss('per-side')])];
    const total: PlanSession[] = [makeSession('2026-12-10T10:00:00Z', [bss('total')])];
    const args = (
      sessions: ReadonlyArray<PlanSession>,
    ): Parameters<typeof resolveDefaultSetup>[0] => ({
      sessions,
      exerciseName: 'Bulgarian Split Squat',
      // The d23 default, which the setup's most recent row must beat.
      catalogBasis: 'total',
    });

    expect(resolveDefaultSetup(args(perHand))).toEqual({
      label: null,
      loadBasis: 'per-side',
      source: 'recent',
    });
    expect(resolveDefaultSetup(args(total))).toEqual({
      label: null,
      loadBasis: 'total',
      source: 'recent',
    });

    const perHandRx = prescribeSlot({
      slot: bssSlot,
      sessions: perHand,
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(perHandRx.loadBasis).toBe('per-side');
    expect(perHandRx.copy.basisCaption).toBe('lb per hand');
    expect(perHandRx.homeMeta).toBe('lb per hand');
    expect(perHandRx.weightDisplay).toBe(60);

    const totalRx = prescribeSlot({
      slot: bssSlot,
      sessions: total,
      unit: 'lb',
      nowMs: NOW_MS,
    });
    expect(totalRx.loadBasis).toBe('total');
    expect(totalRx.copy.basisCaption).toBe('lb total');
    expect(totalRx.homeMeta).toBeNull();
    expect(totalRx.weightDisplay).toBe(60);
  });
});

// ── d22: the forward default — after the write, the next session opens
// on the new reading by construction (the basis follows the setup's
// most recent row; no stored preference exists to keep it per side).

describe('d22 — after a load-basis change the next session opens on the new reading', () => {
  const bss = (loadBasis: LoadBasis, weight: number): PlanExerciseRow => ({
    exerciseName: 'Bulgarian Split Squat',
    setupLabel: null,
    loadBasis,
    sets: [{ weight, reps: 10 }],
  });
  // The owner's history: 60 typed on a per-side station, read as 120.
  const before: PlanSession[] = [
    makeSession('2026-12-01T10:00:00Z', [bss('per-side', 27.2155)]),
    makeSession('2026-12-03T10:00:00Z', [bss('per-side', 27.2155)]),
  ];
  const args = (sessions: ReadonlyArray<PlanSession>): Parameters<typeof resolveDefaultSetup>[0] => ({
    sessions,
    exerciseName: 'Bulgarian Split Squat',
    catalogBasis: 'per-side',
  });

  it('before: the setup resolves per-side from its most recent row', () => {
    const res = resolveDefaultSetup(args(before));
    expect(res).toEqual({ label: null, loadBasis: 'per-side', source: 'recent' });
    const [summary] = deriveSetupList(before, 'Bulgarian Split Squat');
    expect(summary.basis).toBe('per-side');
    expect(totalLoadKg(summary.lastWeightKg!, summary.basis)).toBeCloseTo(54.431);
  });

  it('after read-as-total (rows rewritten to total, typed numbers kept): the next session opens on total, 60 reading as 60', () => {
    const after: PlanSession[] = before.map((session) => ({
      ...session,
      exercises: session.exercises.map((row) => ({ ...row, loadBasis: 'total' as const })),
    }));
    expect(resolveDefaultSetup(args(after))).toEqual({ label: null, loadBasis: 'total', source: 'recent' });
    const [summary] = deriveSetupList(after, 'Bulgarian Split Squat');
    expect(summary.basis).toBe('total');
    expect(summary.lastWeightKg).toBe(27.2155);
    expect(totalLoadKg(summary.lastWeightKg!, summary.basis)).toBeCloseTo(27.2155);
    // The plan's today weight is the typed number, read as the total.
    const plan = derivePlan({
      sessions: after,
      exerciseName: 'Bulgarian Split Squat',
      setupLabel: null,
      loadBasis: 'total',
      originRange: [6, 8],
      stepKg: 2.5,
    });
    expect(plan.today.weightKg).toBe(27.2155);
  });

  it('after halve-numbers (rows kept per-side, numbers halved): the next session opens per-side on 30, 60 total', () => {
    const after: PlanSession[] = before.map((session) => ({
      ...session,
      exercises: session.exercises.map((row) => ({
        ...row,
        sets: row.sets.map((set) => ({ ...set, weight: Math.round(set.weight! * 50 + 1e-9) / 100 })),
      })),
    }));
    expect(resolveDefaultSetup(args(after))).toEqual({ label: null, loadBasis: 'per-side', source: 'recent' });
    const [summary] = deriveSetupList(after, 'Bulgarian Split Squat');
    expect(summary.basis).toBe('per-side');
    expect(summary.lastWeightKg).toBe(13.61);
    expect(totalLoadKg(summary.lastWeightKg!, summary.basis)).toBeCloseTo(27.22);
    const plan = derivePlan({
      sessions: after,
      exerciseName: 'Bulgarian Split Squat',
      setupLabel: null,
      loadBasis: 'per-side',
      originRange: [6, 8],
      stepKg: 2.5,
    });
    expect(plan.today.weightKg).toBe(13.61);
  });

  it('a pinned label never pins a basis: the basis still follows the setup\'s rows', () => {
    const after: PlanSession[] = before.map((session) => ({
      ...session,
      exercises: session.exercises.map((row) => ({ ...row, loadBasis: 'total' as const })),
    }));
    expect(
      resolveDefaultSetup({ ...args(after), pinnedLabel: null }),
    ).toEqual({ label: null, loadBasis: 'total', source: 'pinned' });
  });
});

describe('Q32 - the stall read (derivePlan.stall + buildStationCopy stallLine / nudgeLine)', () => {
  const X = COPY_MULTIPLY;
  const R = COPY_RANGE_DASH;
  const J = FACT_JOIN;
  const ORIGIN: readonly [number, number] = [8, 10];
  const row = (reps: number, rating: string | null, weight = 60): PlanExerciseRow => ({
    exerciseName: 'Lat Pulldown',
    setupLabel: null,
    loadBasis: 'total',
    tags: [],
    rating,
    sets: [{ weight, reps }],
  });
  const sessions = (...rows: PlanExerciseRow[]): PlanSession[] =>
    rows.map((r, i) => makeSession(`2026-12-0${i + 1}T10:00:00Z`, [r]));
  const derive = (rows: PlanExerciseRow[]) =>
    derivePlan({
      sessions: sessions(...rows),
      exerciseName: 'Lat Pulldown',
      setupLabel: null,
      loadBasis: 'total',
      originRange: ORIGIN,
      stepKg: 2.5,
    });
  const copy = (plan: ReturnType<typeof derivePlan>) =>
    buildStationCopy({
      setupLabel: null,
      last: null,
      stall: plan.stall,
      originRange: ORIGIN,
      today: {
        weightDisplay: String(plan.today.weightKg),
        range: plan.today.range,
        reason: plan.today.reason,
        prevRange: plan.today.prevRange,
      },
      stepDisplay: '2.5',
      unit: 'kg',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: Date.parse('2026-12-24T12:00:00Z'),
    });

  it('three trailing sessions at the same weight rated right with top reps at the high end count 3, not at the ceiling, and nudge REPS UP', () => {
    const plan = derive([row(10, 'right'), row(10, 'right'), row(10, 'right')]);
    expect(plan.stall).toEqual({ count: 3, atCeiling: false });
    expect(copy(plan).stallLine).toBe(`3rd session at 60 ${X} 8${R}10`);
    expect(copy(plan).nudgeLine).toBe(`60 kg ${X} 10${R}12${J}reps up`);
  });

  it('one session, a weight change, or a light rating reset the read to null', () => {
    expect(derive([row(10, 'right')]).stall).toEqual({ count: 1, atCeiling: false });
    expect(copy(derive([row(10, 'right')])).stallLine).toBeNull();
    expect(derive([row(10, 'right'), row(10, 'right'), row(10, 'right', 62.5)]).stall).toEqual({
      count: 1,
      atCeiling: false,
    });
    expect(derive([row(10, 'right'), row(10, 'right'), row(10, 'light')]).stall).toBeNull();
    // The bar not met (top reps under the high end) is work, not a stall.
    expect(derive([row(10, 'right'), row(9, 'right')]).stall).toBeNull();
  });

  it('at the ceiling (two climbs, top reps at the high end) the nudge names WEIGHT UP with the step and unit', () => {
    const plan = derive([
      row(8, 'light'), // climb 1 -> 10-12
      row(10, 'light'), // climb 2 -> 12-15
      row(15, 'right'),
      row(15, 'right'),
    ]);
    expect(plan.stall).toEqual({ count: 2, atCeiling: true });
    expect(copy(plan).stallLine).toBe(`2nd session at 60 ${X} 12${R}15`);
    expect(copy(plan).nudgeLine).toBe(`62.5 kg ${X} 8${R}10${J}+2.5 kg`);
  });
});

describe('Q33 - the range-was note (derivePlan.rangeWas -> buildStationCopy.rangeWas)', () => {
  const R = COPY_RANGE_DASH;
  const row = (
    reps: number,
    rating: string | null,
    targetRange: string | null | undefined = undefined,
    weight = 60,
  ): PlanExerciseRow => ({
    exerciseName: 'Lat Pulldown',
    setupLabel: null,
    loadBasis: 'total',
    tags: [],
    rating,
    ...(targetRange !== undefined ? { targetRange } : {}),
    sets: [{ weight, reps }],
  });
  const plan = (origin: readonly [number, number], ...history: PlanExerciseRow[]) =>
    derivePlan({
      sessions: history.map((r, i) => ({ startedAt: `2026-12-1${i}T10:00:00Z`, exercises: [r] })),
      exerciseName: 'Lat Pulldown',
      setupLabel: null,
      loadBasis: 'total',
      originRange: origin,
      stepKg: 2.5,
    });
  const copy = (p: ReturnType<typeof plan>) =>
    buildStationCopy({
      setupLabel: null,
      last: null,
      rangeWas: p.rangeWas,
      today: {
        weightDisplay: String(p.today.weightKg),
        range: p.today.range,
        reason: p.today.reason,
        prevRange: p.today.prevRange,
      },
      stepDisplay: '2.5',
      unit: 'kg',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: Date.parse('2026-12-24T12:00:00Z'),
    });

  it('the owner\'s case (history awareness, Q47): last session printed 10–12 rated Just right -> today stays 10–12, no Range was note', () => {
    const p = plan([8, 10], row(10, 'right', '10–12'));
    expect(p.today.range).toEqual([10, 12]);
    expect(p.rangeWas).toBeNull();
    expect(copy(p).rangeWas).toBeNull();
  });

  it('the Rx moved up: last printed 8–10, the origin now 10–12', () => {
    expect(plan([10, 12], row(10, 'right', '8–10')).rangeWas).toBe(`8${R}10`);
  });

  it('equal -> null: the label the replay gives the last session is the one it printed', () => {
    expect(plan([8, 10], row(10, 'right', '8–10')).rangeWas).toBeNull();
    // A climb is not a move: last printed 8–10 at the origin rung, rated light.
    expect(plan([8, 10], row(10, 'light', '8–10')).rangeWas).toBeNull();
    // Printed at a climbed rung (the session before rated light), rated
    // right: the replay sits there too - a climb is not a move.
    expect(plan([8, 10], row(10, 'light', '8–10'), row(12, 'right', '10–12')).rangeWas).toBeNull();
  });

  it('absent (rows before the column) or first time -> null', () => {
    expect(plan([8, 10], row(10, 'right')).rangeWas).toBeNull();
    expect(plan([8, 10], row(10, 'right', null)).rangeWas).toBeNull();
    expect(copy(plan([8, 10], row(10, 'right'))).rangeWas).toBeNull();
    expect(
      derivePlan({
        sessions: [],
        exerciseName: 'Lat Pulldown',
        setupLabel: null,
        loadBasis: 'total',
        originRange: [8, 10],
        stepKg: 2.5,
      }).rangeWas,
    ).toBeNull();
  });
});

describe('Q36 - the per-lift rep-range cap (repsCap): the climb stops at the cap, then weight up', () => {
  const ORIGIN: readonly [number, number] = [8, 10];
  const row = (rating: string | null, reps: number): PlanExerciseRow => ({
    exerciseName: 'Lat Pulldown',
    setupLabel: null,
    loadBasis: 'total',
    tags: [],
    rating,
    sets: [{ weight: 60, reps }],
  });
  const derive = (rows: PlanExerciseRow[], repsCap?: readonly [number, number]) =>
    derivePlan({
      sessions: rows.map((r, i) => makeSession(`2026-12-0${i + 1}T10:00:00Z`, [r])),
      exerciseName: 'Lat Pulldown',
      setupLabel: null,
      loadBasis: 'total',
      originRange: ORIGIN,
      stepKg: 2.5,
      repsCap,
    });

  it('an authored cap is a rung, not a count: a manual weight jump inside the band buys no rung past it', () => {
    const plan = derive([
      { ...row('light', 8), sets: [{ weight: 30, reps: 8 }] },
      { ...row('light', 10), sets: [{ weight: 35, reps: 10 }] },
    ], [10, 12]);
    expect(plan.today).toMatchObject({ range: ORIGIN, reason: 'weight_up', weightKg: 37.5 });
  });

  it('no cap authored: the default is the origin plus two rungs (12-15), the third light bumps weight', () => {
    const lights = [row('light', 8), row('light', 10), row('light', 12)];
    expect(derive(lights.slice(0, 2)).today).toMatchObject({ range: [12, 15], reason: 'reps_climbed' });
    expect(derive(lights).today).toMatchObject({ range: ORIGIN, reason: 'weight_up', weightKg: 62.5 });
  });

  it('a cap above the default (15-20) climbs a third rung before the bump', () => {
    const lights = [row('light', 8), row('light', 10), row('light', 12), row('light', 15)];
    expect(derive(lights.slice(0, 3), [15, 20]).today).toMatchObject({ range: [15, 20], reason: 'reps_climbed' });
    expect(derive(lights, [15, 20]).today).toMatchObject({ range: ORIGIN, reason: 'weight_up' });
  });

  it('a cap below the default (10-12, the Bulgarian) bumps weight at the second light', () => {
    expect(derive([row('light', 8)], [10, 12]).today).toMatchObject({ range: [10, 12], reason: 'reps_climbed' });
    expect(derive([row('light', 8), row('light', 10)], [10, 12]).today).toMatchObject({
      range: ORIGIN,
      reason: 'weight_up',
      weightKg: 62.5,
    });
  });

  it('the stall read: at an authored cap the nudge is at the ceiling', () => {
    const plan = derive([row('light', 8), row('right', 12), row('right', 12)], [10, 12]);
    expect(plan.today.range).toEqual([10, 12]);
    expect(plan.stall).toEqual({ count: 2, atCeiling: true });
    // The same history with no cap still has room to climb.
    expect(derive([row('light', 8), row('right', 12), row('right', 12)]).stall).toEqual({
      count: 2,
      atCeiling: false,
    });
  });

  it('data: the six authored caps of the lower-focus one-a-day programme, with their reasons beside them', () => {
    const capOf = (slug: string) =>
      FEMALE_ONE_A_DAY_SPLITS.flatMap((d) => d.session)
        .filter((s) => s.exercise === slug)
        .map((s) => s.repsCap)[0];
    expect([
      capOf('leg-press'),
      capOf('bulgarian-split-squat'),
      capOf('machine-leg-curl'),
      capOf('lat-pulldown'),
      capOf('dumbbell-curl'),
      capOf('cable-row'),
    ]).toEqual([[12, 15], [10, 12], [15, 20], [15, 20], [15, 20], [12, 15]]);
    // Only the six: every other slot in the programme rides the default.
    const capped = FEMALE_ONE_A_DAY_SPLITS.flatMap((d) => d.session).filter((s) => s.repsCap);
    expect(capped).toHaveLength(6);
  });
});

describe('Q37 - progression bands: with no slot Rx or repsCap the plan falls back to the lift\'s band', () => {
  const row = (exerciseName: string, rating: string, reps: number): PlanExerciseRow => ({
    exerciseName,
    setupLabel: null,
    loadBasis: 'total',
    tags: [],
    rating,
    sets: [{ weight: 60, reps }],
  });
  const derive = (exerciseName: string, rows: PlanExerciseRow[], extra: Partial<DerivePlanArgs> = {}) =>
    derivePlan({
      sessions: rows.map((r, i) => makeSession(`2026-12-0${i + 1}T10:00:00Z`, [r])),
      exerciseName,
      setupLabel: null,
      loadBasis: 'total',
      stepKg: 2.5,
      ...extra,
    });

  it('no Rx: the origin is the band origin (Power Clean, explosive 6–8), not the old 8–10', () => {
    expect(derive('Power Clean', []).today.range).toEqual([6, 8]);
    expect(derive('Bulgarian Split Squat', []).today.range).toEqual([8, 10]);
  });

  it('no repsCap: the climb stops at the band cap, then weight up', () => {
    expect(derive('Power Clean', [row('Power Clean', 'light', 6)]).today).toMatchObject({
      range: [8, 10],
      reason: 'reps_climbed',
    });
    expect(derive('Power Clean', [row('Power Clean', 'light', 6), row('Power Clean', 'light', 8)]).today).toMatchObject({
      range: [6, 8],
      reason: 'weight_up',
      weightKg: 62.5,
    });
    // Compound caps at 12–15 where the old default climbed to 15–20 only after a third rung.
    expect(derive('Lat Pulldown', [row('Lat Pulldown', 'light', 8), row('Lat Pulldown', 'light', 10)]).today.range).toEqual([12, 15]);
    expect(
      derive('Lat Pulldown', [row('Lat Pulldown', 'light', 8), row('Lat Pulldown', 'light', 10), row('Lat Pulldown', 'light', 12)]).today,
    ).toMatchObject({ range: [8, 10], reason: 'weight_up' });
  });

  it('a lift with no band and no Rx keeps 8–10 and the two-rung default', () => {
    expect(derive('My Custom Lift', []).today.range).toEqual([8, 10]);
    expect(derive('My Custom Lift', [row('My Custom Lift', 'light', 8), row('My Custom Lift', 'light', 10)]).today.range).toEqual([12, 15]);
  });

  it('the slot wins: its Rx is the origin and its repsCap the cap, over the band', () => {
    expect(derive('Power Clean', [], { originRange: [8, 10] }).today.range).toEqual([8, 10]);
    expect(
      derive('Power Clean', [row('Power Clean', 'light', 8)], { originRange: [8, 10], repsCap: [12, 15] }).today,
    ).toMatchObject({ range: [10, 12], reason: 'reps_climbed' });
  });


describe('Q47 — history awareness: the last session places the rung', () => {
  const mkRow = (weight: number, reps: number, rating: string | null, targetRange?: string): PlanExerciseRow => ({
    exerciseName: 'Dumbbell Curl',
    setupLabel: 'seated, incline',
    loadBasis: 'total',
    tags: [],
    rating,
    ...(targetRange !== undefined ? { targetRange } : {}),
    sets: [{ weight, reps }],
  });
  const planWith = (history: PlanExerciseRow[], origin: readonly [number, number] = [8, 10]) =>
    derivePlan({
      sessions: history.map((r, i) => ({ startedAt: `2026-12-2${i}T10:00:00Z`, exercises: [r] })),
      exerciseName: 'Dumbbell Curl',
      setupLabel: 'seated, incline',
      loadBasis: 'total',
      originRange: origin,
      stepKg: 2.5,
    });

  it('last time 10–12 rated Just right with 12 reps: today holds 10–12, never the 8–10 origin', () => {
    const p = planWith([mkRow(37.5, 12, 'right', '10–12')]);
    expect(p.today.range).toEqual([10, 12]);
    expect(p.today.reason).toBe('holding');
    expect(p.today.reps).toBe(12);
    expect(p.rangeWas).toBeNull();
  });

  it('reps alone (no stored target range) rated Just right place the rung: 12 reps pushes 8–10 to 10–12', () => {
    const p = planWith([mkRow(37.5, 12, 'right')]);
    expect(p.today.range).toEqual([10, 12]);
    expect(p.today.reason).toBe('holding');
  });

  it('Too heavy keeps its drop even with high reps', () => {
    const p = planWith([mkRow(37.5, 12, 'heavy')]);
    expect(p.today.reason).toBe('weight_down');
    expect(p.today.range).toEqual([8, 10]);
  });
});
});
