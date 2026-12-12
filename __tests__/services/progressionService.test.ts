// __tests__/services/progressionService.test.ts
// The streak's law (scoreboard: computed, never stored). Two rules
// under test: the strict consecutive-day run — unchanged when no rest
// days are declared — and REST-DAY NEUTRALITY: a declared rest day
// neither extends nor breaks a run, so a Tue/Thu/Sat rest cadence can
// no longer shred an otherwise perfect one.

import { describe, expect, it } from 'vitest';
import {
  computePersonalBests,
  computeStreaks,
  derivePrTimeline,
  effectiveE1rmKg,
} from '../../services/progressionService';
import { setupKey } from '../../services/loadBasis';
import { e1rm } from '../../services/sessionMath';
import { fromDisplayWeight, roundDisplayWeight, toDisplayWeight } from '../../utils/weight';

/** Local 'YYYY-MM-DD' of N days ago (noon anchors the date). */
function keyDaysAgo(n: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - n);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Local noon ISO for N days ago (noon anchors the date against DST). */
function isoDaysAgo(n: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d.toISOString();
}

/** Day-of-week (JS getDay) of N days ago. */
function dowDaysAgo(n: number): number {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d.getDay();
}

/** Offset (days ago) of the most recent `dow` at least `minBack` back. */
function lastDowBefore(minBack: number, dow: number): number {
  for (let n = minBack; n < minBack + 7; n++) {
    if (dowDaysAgo(n) === dow) return n;
  }
  return minBack;
}

describe('computeStreaks — the strict rule (no rest days declared)', () => {
  it('counts today and yesterday; an unexcused gap ends the walk', () => {
    const s = computeStreaks([isoDaysAgo(0), isoDaysAgo(1), isoDaysAgo(3)]);
    expect(s.current).toBe(2);
    expect(s.best).toBe(2);
  });

  it('keeps the grace day: trained yesterday only reads current 1', () => {
    const s = computeStreaks([isoDaysAgo(1)]);
    expect(s.current).toBe(1);
  });
});

describe('computeStreaks — a marked sick day is neutral, like a rest dow', () => {
  it('a sick day inside a gap keeps the best run alive', () => {
    // Tuesday → (Wednesday, marked sick) → Thursday.
    const wed = lastDowBefore(10, 3);
    const sessions = [isoDaysAgo(wed + 1), isoDaysAgo(wed - 1)];
    expect(computeStreaks(sessions).best).toBe(1); // strict: two runs of one
    expect(computeStreaks(sessions, [], [keyDaysAgo(wed)]).best).toBe(2);
  });

  it('the current-streak walk reads through a marked sick day', () => {
    // Trained two and three days ago; today untrained, yesterday
    // marked sick — the walk steps over it and lands on the run.
    const sessions = [isoDaysAgo(2), isoDaysAgo(3)];
    expect(computeStreaks(sessions).current).toBe(0);
    expect(computeStreaks(sessions, [], [keyDaysAgo(1)]).current).toBe(2);
  });

  it('a trained sick day still counts — the mark only excuses absence', () => {
    const sessions = [isoDaysAgo(0), isoDaysAgo(1)];
    const s = computeStreaks(sessions, [], [keyDaysAgo(1)]);
    expect(s.current).toBe(2);
    expect(s.best).toBe(2);
  });

  it('half a gap excused (one sick date, one hostile day) still breaks', () => {
    // Two training days three apart; the gap holds two days. Marking
    // one sick leaves the other hostile.
    const wed = lastDowBefore(10, 3);
    const sessions = [isoDaysAgo(wed + 2), isoDaysAgo(wed - 1)];
    expect(computeStreaks(sessions, [], [keyDaysAgo(wed)]).best).toBe(1);
    expect(computeStreaks(sessions, [], [keyDaysAgo(wed), keyDaysAgo(wed + 1)]).best).toBe(2);
  });

  it('rest dows and sick dates excuse a gap together', () => {
    // A three-day gap: the outer two days are rest dows, the middle
    // one is marked sick — the whole bridge is declared off.
    const sessions = [isoDaysAgo(6), isoDaysAgo(2)];
    const rest = [dowDaysAgo(5), dowDaysAgo(3)];
    expect(computeStreaks(sessions, rest).best).toBe(1);
    expect(computeStreaks(sessions, rest, [keyDaysAgo(4)]).best).toBe(2);
  });
});

describe('computeStreaks — declared rest days are neutral', () => {
  it('a rest day inside a gap keeps the best run alive', () => {
    // Tuesday → (Wednesday, declared rest) → Thursday.
    const wed = lastDowBefore(10, 3);
    const sessions = [isoDaysAgo(wed + 1), isoDaysAgo(wed - 1)];
    expect(computeStreaks(sessions).best).toBe(1); // strict: two runs of one
    expect(computeStreaks(sessions, [3]).best).toBe(2); // Wednesday excused
  });

  it('the current-streak walk reads through declared rest days', () => {
    // Trained two and three days ago; today untrained (its own rest
    // day) and yesterday untrained but declared rest — the walk skips
    // both and lands on the run.
    const restDays = [dowDaysAgo(0), dowDaysAgo(1)];
    const sessions = [isoDaysAgo(2), isoDaysAgo(3)];
    expect(computeStreaks(sessions).current).toBe(0);
    expect(computeStreaks(sessions, restDays).current).toBe(2);
    expect(computeStreaks(sessions, restDays).best).toBe(2);
  });

  it('a trained rest day still counts — rest only excuses the absence', () => {
    const restDays = [dowDaysAgo(1)];
    const sessions = [isoDaysAgo(0), isoDaysAgo(1)];
    const s = computeStreaks(sessions, restDays);
    expect(s.current).toBe(2);
    expect(s.best).toBe(2);
  });

  it('an unexcused gap still breaks the run even with rest days declared', () => {
    // Two training days three apart; the gap holds Tuesday and
    // Wednesday. Excusing only one still leaves the other hostile.
    const wed = lastDowBefore(10, 3);
    const sessions = [isoDaysAgo(wed + 2), isoDaysAgo(wed - 1)];
    expect(computeStreaks(sessions, [3]).best).toBe(1);
    expect(computeStreaks(sessions, [2, 3]).best).toBe(2);
  });
});

describe('computePersonalBests — per-setup records, legacy per-arm, additive bodyweight', () => {
  it('keeps 300 at "dual pulley" and 120 at "single pulley" as two separate records', () => {
    const kg300 = fromDisplayWeight(300, 'lb');
    const kg120 = fromDisplayWeight(120, 'lb');
    const bests = computePersonalBests([
      {
        startedAt: '2026-12-10T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            sets: [{ weight: kg300, reps: 8 }],
          },
        ],
      },
      {
        startedAt: '2026-12-11T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'single pulley',
            loadBasis: 'total',
            sets: [{ weight: kg120, reps: 10 }],
          },
        ],
      },
    ]);

    expect(bests).toHaveLength(2);
    const dual = bests.find((b) => b.key === setupKey('Lat Pulldown', 'dual pulley'));
    const single = bests.find((b) => b.key === setupKey('Lat Pulldown', 'single pulley'));
    expect(dual).toBeDefined();
    expect(single).toBeDefined();
    expect(dual!.setupLabel).toBe('dual pulley');
    expect(single!.setupLabel).toBe('single pulley');
    expect(roundDisplayWeight(toDisplayWeight(dual!.bestWeight, 'lb'))).toBe(300);
    expect(roundDisplayWeight(toDisplayWeight(single!.bestWeight, 'lb'))).toBe(120);
  });

  it('treats a legacy per-arm row as per-side and derives its label from tags', () => {
    const bests = computePersonalBests([
      {
        startedAt: '2026-10-01T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: null,
            loadBasis: null,
            tags: ['seated', 'per-arm'],
            sets: [{ weight: 15, reps: 10 }],
          },
        ],
      },
    ]);

    expect(bests).toHaveLength(1);
    expect(bests[0].key).toBe(setupKey('Dumbbell Curl', 'seated'));
    expect(bests[0].setupLabel).toBe('seated');
    expect(bests[0].loadBasis).toBe('per-side');
    expect(bests[0].bestWeight).toBe(15);
    expect(bests[0].bestTotalKg).toBe(30);
    expect(bests[0].bestE1rm).toBeCloseTo(e1rm(30, 10), 5);
  });

  it('keeps plain setups unlabelled (null)', () => {
    const bests = computePersonalBests([
      {
        startedAt: '2026-12-10T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Incline Barbell Press',
            setupLabel: null,
            loadBasis: 'total',
            tags: [],
            sets: [{ weight: 80, reps: 6 }],
          },
        ],
      },
    ]);
    expect(bests[0].setupLabel).toBeNull();
    expect(bests[0].key).toBe('incline barbell press|');
  });

  it('keeps bodyweight strictly additive and never doubled on a per-side loaded set', () => {
    // 10 kg per side = 20 kg iron + 52 kg bodyweight component (0.65 * 80 kg) = 72 kg effective.
    const bests = computePersonalBests(
      [
        {
          startedAt: '2026-12-10T10:00:00Z',
          exercises: [
            {
              exerciseName: 'Split Squat',
              setupLabel: 'dumbbell',
              loadBasis: 'per-side',
              sets: [{ weight: 10, reps: 10 }],
            },
          ],
        },
      ],
      { bodyweightAddKg: () => 0.65 * 80 },
    );

    expect(bests[0].bestTotalKg).toBe(20);
    expect(bests[0].bestE1rm).toBeCloseTo(e1rm(20 + 52, 10), 5);
  });

  it('computes calisthenic effectiveE1rmKg strictly in kilograms regardless of display unit', () => {
    // Pull-up: factor 0.95, bodyweight 80 kg, +20 kg added (44.1 lb), 8 reps.
    // Effective load = 0.95 * 80 + 20 = 96 kg; e1RM = 96 * (1 + 8/30) = 121.6 kg.
    const e1rmKg = effectiveE1rmKg({
      weightKg: 20,
      reps: 8,
      loadBasis: 'total',
      bodyweightKg: 80,
      bodyweightFactor: 0.95,
    });
    expect(e1rmKg).toBeCloseTo(121.6, 5);
    // Subtracting aVal (76 kg) yields 45.6 kg remainder -> 100.5 lb in lb mode (never mixing lb + kg).
    const remainderKg = e1rmKg - 0.95 * 80;
    expect(roundDisplayWeight(toDisplayWeight(remainderKg, 'kg'))).toBe(45.6);
    expect(roundDisplayWeight(toDisplayWeight(remainderKg, 'lb'))).toBe(100.5);

    // Pure bodyweight (weightKg = 0): effective load = 76 kg, 10 reps -> e1RM = 101.333... kg.
    const bwOnlyKg = effectiveE1rmKg({
      weightKg: 0,
      reps: 10,
      loadBasis: 'total',
      bodyweightKg: 80,
      bodyweightFactor: 0.95,
    });
    expect(bwOnlyKg).toBeCloseTo(e1rm(76, 10), 5);

    // Per-side loaded bodyweight: 10 kg/side (20 kg) + 52 kg BW = 72 kg (BW never doubled).
    const perSideBwKg = effectiveE1rmKg({
      weightKg: 10,
      reps: 10,
      loadBasis: 'per-side',
      bodyweightKg: 80,
      bodyweightFactor: 0.65,
    });
    expect(perSideBwKg).toBeCloseTo(e1rm(72, 10), 5);
  });
});

describe('derivePrTimeline — per-setup records and legacy per-arm', () => {
  it('records 300 at "dual pulley" and 120 at "single pulley" as two independent records', () => {
    const kg300 = fromDisplayWeight(300, 'lb');
    const kg280 = fromDisplayWeight(280, 'lb');
    const kg120 = fromDisplayWeight(120, 'lb');
    const kg125 = fromDisplayWeight(125, 'lb');

    // Pass newest-first (as useSessionHistory delivers) to verify chronological walk.
    const events = derivePrTimeline([
      {
        startedAt: '2026-12-04T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'single pulley',
            loadBasis: 'total',
            sets: [{ weight: kg125, reps: 8 }],
          },
        ],
      },
      {
        startedAt: '2026-12-03T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            sets: [{ weight: kg280, reps: 8 }], // below 300 at dual pulley -> not a PR
          },
        ],
      },
      {
        startedAt: '2026-12-02T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'single pulley',
            loadBasis: 'total',
            sets: [{ weight: kg120, reps: 10 }], // record at single pulley despite 300 at dual
          },
        ],
      },
      {
        startedAt: '2026-12-01T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            sets: [{ weight: kg300, reps: 8 }],
          },
        ],
      },
    ]);

    expect(events).toHaveLength(3);
    // Latest-first feed: 125 single -> 120 single -> 300 dual.
    expect(events.map((e) => e.setupLabel)).toEqual([
      'single pulley',
      'single pulley',
      'dual pulley',
    ]);
    expect(events.map((e) => roundDisplayWeight(toDisplayWeight(e.weight, 'lb')))).toEqual([
      125,
      120,
      300,
    ]);
  });

  it('compares legacy per-arm rows using totalLoadKg (2x)', () => {
    const events = derivePrTimeline([
      {
        startedAt: '2026-12-01T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: null,
            loadBasis: null,
            tags: ['per-arm'],
            sets: [{ weight: 15, reps: 10 }], // 30 kg total
          },
        ],
      },
      {
        startedAt: '2026-12-02T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: null,
            loadBasis: 'total',
            sets: [{ weight: 28, reps: 10 }], // 28 kg total <= 30 kg -> NOT a PR
          },
        ],
      },
      {
        startedAt: '2026-12-03T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: null,
            loadBasis: 'per-side',
            sets: [{ weight: 17.5, reps: 8 }], // 35 kg total > 30 kg -> PR
          },
        ],
      },
    ]);

    expect(events).toHaveLength(2);
    expect(events[0].weight).toBe(17.5);
    expect(events[0].totalWeightKg).toBe(35);
    expect(events[0].loadBasis).toBe('per-side');
    expect(events[0].setupLabel).toBeNull();
    expect(events[1].weight).toBe(15);
    expect(events[1].totalWeightKg).toBe(30);
    expect(events[1].loadBasis).toBe('per-side');
  });
});
