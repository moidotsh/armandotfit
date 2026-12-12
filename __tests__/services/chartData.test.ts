import { describe, it, expect } from 'vitest';
import {
  PLAIN_SETUP_LABEL,
  deriveTrajectory,
  deriveMuscleShare,
  deriveExerciseVolumeByWeek,
  deriveTopLiftTrends,
  deriveWeeklyTonnage,
  buildSetupSearchIndex,
  matchSetupSearchNames,
  deriveMostRecentSetupNumbers,
  derivePrTimeline,
  deriveWeeklyGroupVolume,
  estOneRm,
  setVolumeKg,
  setupKey,
  MUSCLE_GROUPS,
} from '../../services';
import type { LoadBasis, SessionWithDetails } from '../../shared/types';

// Fixture builder: one session, one exercise, its sets + tags + optional setup fields.
function session(
  iso: string,
  name: string,
  tags: string[],
  sets: Array<{ weight: number; reps: number }>,
  setup?: { setupLabel?: string | null; loadBasis?: LoadBasis | null },
): SessionWithDetails {
  return {
    id: `s-${iso}-${tags.join()}-${setup?.setupLabel ?? ''}`,
    startedAt: iso,
    splitDay: 1,
    note: null,
    exercises: [
      {
        id: `e-${iso}-${name}`,
        exerciseName: name,
        tags,
        setupLabel: setup?.setupLabel !== undefined ? setup.setupLabel : null,
        loadBasis: setup?.loadBasis !== undefined ? setup.loadBasis : null,
        sets: sets.map((s, i) => ({
          id: `set-${i}`,
          position: i + 1,
          weight: s.weight,
          reps: s.reps,
          note: null,
        })),
      },
    ],
  } as unknown as SessionWithDetails;
}

describe('deriveTrajectory', () => {
  it('collects the top set per session, chronologically', () => {
    const t = deriveTrajectory(
      [
        session(
          '2027-01-03T10:00:00Z',
          'Cable Row',
          [],
          [
            { weight: 50, reps: 10 },
            { weight: 60, reps: 8 },
          ],
          { setupLabel: 'machine 2', loadBasis: 'total' },
        ),
        session(
          '2027-01-01T10:00:00Z',
          'Cable Row',
          [],
          [{ weight: 40, reps: 10 }],
          { setupLabel: 'machine 2', loadBasis: 'total' },
        ),
      ],
      'cable row',
    );
    expect(t.points.map((p) => p.weight)).toEqual([40, 60]);
    expect(t.points[0].at).toBeLessThan(t.points[1].at);
    expect(t.groups).toHaveLength(1);
    expect(t.groups[0].label).toBe('machine 2');
    expect(t.groups[0].signature).toBe(setupKey('Cable Row', 'machine 2'));
  });

  it('splits 300 at "dual pulley" and 120 at "single pulley" into two groups', () => {
    const t = deriveTrajectory(
      [
        session(
          '2027-01-01T10:00:00Z',
          'Lat Pulldown',
          [],
          [{ weight: 115, reps: 10 }],
          { setupLabel: 'single pulley', loadBasis: 'total' },
        ),
        session(
          '2027-01-03T10:00:00Z',
          'Lat Pulldown',
          [],
          [{ weight: 295, reps: 8 }],
          { setupLabel: 'dual pulley', loadBasis: 'total' },
        ),
        session(
          '2027-01-05T10:00:00Z',
          'Lat Pulldown',
          [],
          [{ weight: 120, reps: 10 }],
          { setupLabel: 'single pulley', loadBasis: 'total' },
        ),
        session(
          '2027-01-07T10:00:00Z',
          'Lat Pulldown',
          [],
          [{ weight: 300, reps: 8 }],
          { setupLabel: 'dual pulley', loadBasis: 'total' },
        ),
      ],
      'Lat Pulldown',
    );
    expect(t.points).toHaveLength(4);
    expect(t.groups).toHaveLength(2);
    // Most recent setup comes first ("dual pulley" on Jan 7).
    expect(t.groups[0].label).toBe('dual pulley');
    expect(t.groups[0].signature).toBe(setupKey('Lat Pulldown', 'dual pulley'));
    expect(t.groups[0].points.map((p) => p.weight)).toEqual([295, 300]);

    expect(t.groups[1].label).toBe('single pulley');
    expect(t.groups[1].signature).toBe(setupKey('Lat Pulldown', 'single pulley'));
    expect(t.groups[1].points.map((p) => p.weight)).toEqual([115, 120]);
  });

  it('labels plain setups as "Plain" and preserves both blocks in a single session', () => {
    const multiBlockSession = {
      id: 's-multi',
      startedAt: '2027-01-05T10:00:00Z',
      splitDay: 1,
      note: null,
      exercises: [
        {
          id: 'e-1',
          exerciseName: 'Lat Pulldown',
          tags: [],
          setupLabel: 'dual pulley',
          loadBasis: 'total' as LoadBasis,
          sets: [{ id: 'set-1', position: 1, weight: 300, reps: 8, note: null }],
        },
        {
          id: 'e-2',
          exerciseName: 'Lat Pulldown',
          tags: [],
          setupLabel: '',
          loadBasis: 'total' as LoadBasis,
          sets: [{ id: 'set-2', position: 1, weight: 120, reps: 10, note: null }],
        },
      ],
    } as unknown as SessionWithDetails;

    const t = deriveTrajectory([multiBlockSession], 'Lat Pulldown');
    expect(t.points).toHaveLength(2);
    expect(t.groups).toHaveLength(2);
    expect(t.groups[0].label).toBe(PLAIN_SETUP_LABEL);
    expect(t.groups[0].setupLabel).toBeNull();
    expect(t.groups[1].label).toBe('dual pulley');
  });

  it('joins a legacy per-arm row into its matching setup with per-side loadBasis', () => {
    const t = deriveTrajectory(
      [
        // Legacy row with dual-pulley + per-arm tags (no setupLabel/loadBasis columns yet)
        session(
          '2027-01-01T10:00:00Z',
          'Cable Row',
          ['dual-pulley', 'per-arm'],
          [{ weight: 25, reps: 10 }],
          { setupLabel: null, loadBasis: null },
        ),
        // New row with explicit setupLabel + per-side loadBasis
        session(
          '2027-01-05T10:00:00Z',
          'Cable Row',
          [],
          [{ weight: 30, reps: 10 }],
          { setupLabel: 'dual pulley', loadBasis: 'per-side' },
        ),
        // Legacy plain row carrying ONLY per-arm -> joins the Plain setup
        session(
          '2027-01-06T10:00:00Z',
          'Cable Row',
          ['per-arm'],
          [{ weight: 20, reps: 12 }],
          { setupLabel: null, loadBasis: null },
        ),
      ],
      'Cable Row',
    );

    expect(t.groups).toHaveLength(2);
    const dualGroup = t.groups.find((g) => g.label === 'dual pulley');
    expect(dualGroup).toBeDefined();
    expect(dualGroup!.points).toHaveLength(2);
    expect(dualGroup!.loadBasis).toBe('per-side');
    expect(dualGroup!.points.map((p) => p.weight)).toEqual([25, 30]);
    expect(dualGroup!.points.map((p) => p.totalWeightKg)).toEqual([50, 60]);

    const plainGroup = t.groups.find((g) => g.label === PLAIN_SETUP_LABEL);
    expect(plainGroup).toBeDefined();
    expect(plainGroup!.setupLabel).toBeNull();
    expect(plainGroup!.loadBasis).toBe('per-side');
    expect(plainGroup!.points[0].weight).toBe(20);
    expect(plainGroup!.points[0].totalWeightKg).toBe(40);
  });

  it('ignores sessions without the exercise', () => {
    const t = deriveTrajectory(
      [session('2027-01-01T10:00:00Z', 'Squat', [], [{ weight: 100, reps: 5 }])],
      'Cable Row',
    );
    expect(t.points).toHaveLength(0);
    expect(t.groups).toHaveLength(0);
  });
});

describe('deriveMuscleShare', () => {
  it('credits primaries full, secondaries half, and shares sum to 1', () => {
    // Lat Pulldown: primaries lats; secondaries biceps (per catalog).
    const rows = deriveMuscleShare(
      [session('2027-01-01T10:00:00Z', 'Lat Pulldown', [], [{ weight: 100, reps: 10 }])],
      90,
    );
    expect(rows.length).toBeGreaterThan(0);
    const total = rows.reduce((a, r) => a + r.share, 0);
    expect(total).toBeCloseTo(1, 5);
    const sorted = rows.map((r) => r.volume);
    expect([...sorted].sort((a, b) => b - a)).toEqual(sorted);
  });

  it('respects the range window', () => {
    const old = session('2020-01-01T10:00:00Z', 'Lat Pulldown', [], [{ weight: 100, reps: 10 }]);
    expect(deriveMuscleShare([old], 90)).toHaveLength(0);
  });

  it('skips custom lifts the catalog does not know', () => {
    const rows = deriveMuscleShare(
      [session('2027-01-01T10:00:00Z', 'My Mystery Contraption', [], [{ weight: 50, reps: 8 }])],
      90,
    );
    expect(rows).toHaveLength(0);
  });
});

describe('estOneRm (Epley)', () => {
  it('estimates the classical formula', () => {
    expect(estOneRm(100, 10)).toBeCloseTo(133.33, 1);
    expect(estOneRm(100, 1)).toBeCloseTo(103.33, 1);
  });
  it('zeroes on empty sets', () => {
    expect(estOneRm(0, 10)).toBe(0);
    expect(estOneRm(100, 0)).toBe(0);
  });
});

describe('deriveExerciseVolumeByWeek', () => {
  it('buckets tonnage by Monday-start week and filters excluded setups by setupKey', () => {
    const history = [
      session(
        '2027-01-04T10:00:00Z',
        'Lat Pulldown',
        [],
        [{ weight: 300, reps: 10 }],
        { setupLabel: 'dual pulley', loadBasis: 'total' },
      ),
      session(
        '2027-01-05T10:00:00Z',
        'Lat Pulldown',
        [],
        [{ weight: 120, reps: 10 }],
        { setupLabel: 'single pulley', loadBasis: 'total' },
      ),
      session(
        '2027-01-11T10:00:00Z',
        'Lat Pulldown',
        ['dual-pulley'],
        [{ weight: 305, reps: 10 }],
        { setupLabel: null, loadBasis: null },
      ),
    ];

    const allRows = deriveExerciseVolumeByWeek(history, 'Lat Pulldown');
    expect(allRows).toHaveLength(2);
    expect(allRows[0].volume).toBe(4200);
    expect(allRows[1].volume).toBe(3050);

    // Excluding "single pulley" by setupKey leaves only "dual pulley" (including the legacy row).
    const dualOnly = deriveExerciseVolumeByWeek(
      history,
      'Lat Pulldown',
      new Set([setupKey('Lat Pulldown', 'single pulley')]),
    );
    expect(dualOnly).toHaveLength(2);
    expect(dualOnly[0].volume).toBe(3000);
    expect(dualOnly[1].volume).toBe(3050);

    // Excluding "dual pulley" by setupKey leaves only "single pulley".
    const singleOnly = deriveExerciseVolumeByWeek(
      history,
      'Lat Pulldown',
      new Set([setupKey('Lat Pulldown', 'dual pulley')]),
    );
    expect(singleOnly).toHaveLength(1);
    expect(singleOnly[0].volume).toBe(1200);
  });
});

describe('deriveTopLiftTrends (Analytics)', () => {
  it('emits one trend line per setup and never mixes dual pulley and single pulley', () => {
    const now = Date.parse('2027-01-10T12:00:00Z');
    const history = [
      session('2027-01-02T10:00:00Z', 'Lat Pulldown', [], [{ weight: 290, reps: 8 }], {
        setupLabel: 'dual pulley',
        loadBasis: 'total',
      }),
      session('2027-01-04T10:00:00Z', 'Lat Pulldown', [], [{ weight: 115, reps: 10 }], {
        setupLabel: 'single pulley',
        loadBasis: 'total',
      }),
      session('2027-01-06T10:00:00Z', 'Lat Pulldown', [], [{ weight: 295, reps: 8 }], {
        setupLabel: 'dual pulley',
        loadBasis: 'total',
      }),
      session('2027-01-08T10:00:00Z', 'Lat Pulldown', [], [{ weight: 120, reps: 10 }], {
        setupLabel: 'single pulley',
        loadBasis: 'total',
      }),
      session('2027-01-09T10:00:00Z', 'Lat Pulldown', [], [{ weight: 300, reps: 8 }], {
        setupLabel: 'dual pulley',
        loadBasis: 'total',
      }),
    ];

    const trends = deriveTopLiftTrends(history, 30, 6, now);
    expect(trends).toHaveLength(2);
    expect(trends[0].key).toBe(setupKey('Lat Pulldown', 'dual pulley'));
    expect(trends[0].setupLabel).toBe('dual pulley');
    expect(trends[0].sessions).toBe(3);
    expect(trends[0].points.map((p) => p.weightKg)).toEqual([290, 295, 300]);

    expect(trends[1].key).toBe(setupKey('Lat Pulldown', 'single pulley'));
    expect(trends[1].setupLabel).toBe('single pulley');
    expect(trends[1].sessions).toBe(2);
    expect(trends[1].points.map((p) => p.weightKg)).toEqual([115, 120]);
  });
});

describe('deriveWeeklyTonnage (Analytics)', () => {
  it('routes per-side rows (explicit and legacy) through setVolumeKg with additive bodyweight', () => {
    const now = Date.parse('2027-01-12T12:00:00Z');
    const history = [
      // Week of Sunday 2027-01-03: 30 x 10 per-side = 600 kg
      session('2027-01-04T10:00:00Z', 'Dumbbell Curl', [], [{ weight: 30, reps: 10 }], {
        setupLabel: null,
        loadBasis: 'per-side',
      }),
      // Week of Sunday 2027-01-10: legacy per-arm 35 x 10 = 700 kg
      session('2027-01-11T10:00:00Z', 'Dumbbell Curl', ['per-arm'], [{ weight: 35, reps: 10 }], {
        setupLabel: null,
        loadBasis: null,
      }),
    ];

    const weeks = deriveWeeklyTonnage(history, 30, [], now);
    expect(weeks).toHaveLength(2);
    expect(weeks[0].volumeKg).toBe(600);
    expect(weeks[1].volumeKg).toBe(700);
  });
});

describe('library setup search index and most-recent setup numbers', () => {
  it('matches setup names from history (searching "pulley" finds Lat Pulldown)', () => {
    const history = [
      session('2027-01-05T10:00:00Z', 'Lat Pulldown', [], [{ weight: 300, reps: 8 }], {
        setupLabel: 'dual pulley',
        loadBasis: 'total',
      }),
      // Legacy hyphenated tag also joins via rowSetupLabel ("single pulley")
      session('2027-01-06T10:00:00Z', 'Cable Row', ['single-pulley'], [{ weight: 120, reps: 10 }], {
        setupLabel: null,
        loadBasis: null,
      }),
      session('2027-01-07T10:00:00Z', 'Incline Barbell Press', [], [{ weight: 100, reps: 8 }], {
        setupLabel: null,
        loadBasis: 'total',
      }),
    ];

    const index = buildSetupSearchIndex(history);
    const pulleyHits = matchSetupSearchNames(index, 'pulley');
    expect(pulleyHits.has('lat pulldown')).toBe(true);
    expect(pulleyHits.has('cable row')).toBe(true);
    expect(pulleyHits.has('incline barbell press')).toBe(false);

    const dualHits = matchSetupSearchNames(index, 'DUAL');
    expect(dualHits.has('lat pulldown')).toBe(true);
    expect(dualHits.has('cable row')).toBe(false);

    expect(matchSetupSearchNames(index, '   ').size).toBe(0);
  });

  it('derives the most recent setup figure, label and load basis per movement', () => {
    const history = [
      session('2027-01-01T10:00:00Z', 'Lat Pulldown', [], [{ weight: 300, reps: 8 }], {
        setupLabel: 'dual pulley',
        loadBasis: 'total',
      }),
      session('2027-01-05T10:00:00Z', 'Lat Pulldown', [], [{ weight: 120, reps: 10 }], {
        setupLabel: 'single pulley',
        loadBasis: 'total',
      }),
      session('2027-01-04T10:00:00Z', 'Dumbbell Curl', ['per-arm'], [{ weight: 30, reps: 10 }], {
        setupLabel: null,
        loadBasis: null,
      }),
    ];

    const numbers = deriveMostRecentSetupNumbers(history);
    expect(numbers.get('lat pulldown')).toMatchObject({
      setupLabel: 'single pulley',
      loadBasis: 'total',
      weightKg: 120,
      totalWeightKg: 120,
      reps: 10,
    });
    expect(numbers.get('dumbbell curl')).toMatchObject({
      setupLabel: null,
      loadBasis: 'per-side',
      weightKg: 30,
      totalWeightKg: 60,
      reps: 10,
    });
  });
});

describe('derivePrTimeline', () => {
  it('records only the sessions that raised a best per setup, latest first', () => {
    const events = derivePrTimeline([
      session('2027-01-01T10:00:00Z', 'Row', [], [{ weight: 50, reps: 8 }]),
      session('2027-01-02T10:00:00Z', 'Row', [], [{ weight: 50, reps: 9 }]), // no PR (weight equal)
      session('2027-01-03T10:00:00Z', 'Row', [], [{ weight: 60, reps: 6 }]), // PR
      session('2027-01-04T10:00:00Z', 'Row', [], [{ weight: 55, reps: 8 }]), // no PR
    ]);
    expect(events).toHaveLength(2);
    expect(events[0].weight).toBe(60); // latest first
  });
});

describe('deriveWeeklyGroupVolume', () => {
  it('splits credited volume into the six groups and caps weeks', () => {
    const weeks = deriveWeeklyGroupVolume(
      [
        session('2027-01-04T10:00:00Z', 'Lat Pulldown', [], [{ weight: 100, reps: 10 }]),
        session('2027-01-04T10:00:00Z', 'Leg Press', [], [{ weight: 140, reps: 5 }]),
      ],
      4,
    );
    expect(weeks).toHaveLength(1);
    const w = weeks[0];
    expect(w.total).toBeGreaterThan(0);
    const sum = MUSCLE_GROUPS.reduce((n, g) => n + w.byGroup[g], 0);
    expect(sum).toBeCloseTo(w.total, 6);
    expect(w.byGroup.back).toBeGreaterThan(0);
    expect(w.byGroup.legs).toBeGreaterThan(0);
  });
});

describe('volume unification (D9): one load accessor across sessionMath and chartData', () => {
  const recentIso = new Date().toISOString();

  it('one set of 30 x 10 per side is 600 across all four tonnage functions (new loadBasis column)', () => {
    // Dumbbell Shrug has primary [traps] and secondary [] — clean 1:1 primary credit.
    const history = [
      session(recentIso, 'Dumbbell Shrug', [], [{ weight: 30, reps: 10 }], {
        setupLabel: 'standing',
        loadBasis: 'per-side',
      }),
    ];

    const fromSessionMath = setVolumeKg({ weight: 30, reps: 10 }, 'per-side');
    const fromExerciseWeek = deriveExerciseVolumeByWeek(history, 'Dumbbell Shrug')[0]?.volume;
    const fromMuscleShare = deriveMuscleShare(history, 90)[0]?.volume;
    const fromWeeklyGroup = deriveWeeklyGroupVolume(history, 4)[0]?.byGroup.back;

    expect(fromSessionMath).toBe(600);
    expect(fromExerciseWeek).toBe(600);
    expect(fromMuscleShare).toBe(600);
    expect(fromWeeklyGroup).toBe(600);
  });

  it('one set of 30 x 10 per side is 600 for legacy rows (loadBasis null, per-arm tag)', () => {
    const history = [
      session(recentIso, 'Dumbbell Shrug', ['per-arm'], [{ weight: 30, reps: 10 }], {
        setupLabel: null,
        loadBasis: null,
      }),
    ];

    expect(setVolumeKg({ weight: 30, reps: 10 }, 'per-side')).toBe(600);
    expect(deriveExerciseVolumeByWeek(history, 'Dumbbell Shrug')[0]?.volume).toBe(600);
    expect(deriveMuscleShare(history, 90)[0]?.volume).toBe(600);
    expect(deriveWeeklyGroupVolume(history, 4)[0]?.byGroup.back).toBe(600);
  });

  it('Dumbbell Curl 30 x 10 per side credits 600 primary biceps + 300 secondary forearms', () => {
    const history = [
      session(recentIso, 'Dumbbell Curl', [], [{ weight: 30, reps: 10 }], {
        loadBasis: 'per-side',
      }),
    ];

    expect(setVolumeKg({ weight: 30, reps: 10 }, 'per-side')).toBe(600);
    expect(deriveExerciseVolumeByWeek(history, 'Dumbbell Curl')[0]?.volume).toBe(600);
    const share = deriveMuscleShare(history, 90);
    expect(share.find((r) => r.muscle === 'Biceps')?.volume).toBe(600);
    expect(share.find((r) => r.muscle === 'Forearms')?.volume).toBe(300);
    expect(deriveWeeklyGroupVolume(history, 4)[0]?.byGroup.arms).toBe(900);
  });

  it('explicit loadBasis total overrides legacy per-arm tags', () => {
    const history = [
      session(recentIso, 'Dumbbell Shrug', ['per-arm'], [{ weight: 30, reps: 10 }], {
        loadBasis: 'total',
      }),
    ];

    expect(deriveExerciseVolumeByWeek(history, 'Dumbbell Shrug')[0]?.volume).toBe(300);
    expect(deriveMuscleShare(history, 90)[0]?.volume).toBe(300);
    expect(deriveWeeklyGroupVolume(history, 4)[0]?.byGroup.back).toBe(300);
  });
});
