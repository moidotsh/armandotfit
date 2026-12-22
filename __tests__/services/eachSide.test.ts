// __tests__/services/eachSide.test.ts
// Run 20a - EACH SIDE: a rep done on each side counts both sides.
// The default is the lift's (family or slug), strength keeps the held
// load, volume counts both sides through the one helper, and history
// reads by the rule (a null each_side resolves to the lift's default).

import { describe, it, expect } from 'vitest';
import {
  EACH_SIDE_SLUG_FRAGMENTS,
  defaultEachSide,
  resolveEachSide,
  rowEachSide,
  rowEachSideValue,
  sideWord,
  totalLoadKg,
  volumeLoadKg,
  setVolumeKg,
  e1rm,
  deriveSetupList,
  deriveWeeklyTonnage,
  buildStationCopy,
  deriveSetupRecords,
  type PlanSession,
} from '../../services';
import { effectiveE1rmKg } from '../../services/progressionService';
import { SYSTEM_EXERCISES_BY_SLUG } from '../../shared/exercises';
import { fromDisplayWeight, toDisplayWeight } from '../../utils';

const BSS = SYSTEM_EXERCISES_BY_SLUG['bulgarian-split-squat'];
const ROW = SYSTEM_EXERCISES_BY_SLUG['one-arm-dumbbell-row'];
const LAT = SYSTEM_EXERCISES_BY_SLUG['lat-pulldown'];
const CALF = SYSTEM_EXERCISES_BY_SLUG['single-leg-calf-raise'];
const ONE_LEG_CALF_IMPORT = SYSTEM_EXERCISES_BY_SLUG['dumbbell-seated-one-leg-calf-raise'];

/** 30 lb per hand, stored in kilograms, 10 reps. */
const w30 = fromDisplayWeight(30, 'lb');
/** 60 lb total, stored in kilograms. */
const w60 = fromDisplayWeight(60, 'lb');

describe('defaultEachSide - the default is the lift\'s', () => {
  it('is true for a family ending in -unilateral', () => {
    expect(BSS?.family).toBe('knee-dominant-unilateral');
    expect(defaultEachSide(BSS!)).toBe(true);
    expect(defaultEachSide({ slug: 'anything', family: 'hip-dominant-unilateral' })).toBe(true);
  });

  it('is true for a slug that says one arm or one leg, whatever the family', () => {
    // The core one-arm row has a generic pull family: only the slug says it.
    expect(ROW?.family).toBe('horizontal-pull');
    expect(defaultEachSide(ROW!)).toBe(true);
    // The imported lifts carry no family at all: the slug is all there is.
    expect(ONE_LEG_CALF_IMPORT?.family).toBeUndefined();
    expect(defaultEachSide(ONE_LEG_CALF_IMPORT!)).toBe(true);
    for (const fragment of EACH_SIDE_SLUG_FRAGMENTS) {
      expect(defaultEachSide({ slug: `dumbbell-${fragment}-thing` })).toBe(true);
      expect(defaultEachSide({ slug: `${fragment}-press`, family: 'chest-press' })).toBe(true);
    }
  });

  it('is false for a bilateral lift and for an alternating one', () => {
    expect(defaultEachSide(LAT!)).toBe(false);
    expect(defaultEachSide({ slug: 'back-squat', family: 'knee-dominant' })).toBe(false);
    // Alternating is not each-side: an alternating curl is one rep per
    // arm by the catalog's own count, and its basis already says how it
    // is loaded.
    expect(defaultEachSide({ slug: 'alternating-dumbbell-curl' })).toBe(false);
    expect(defaultEachSide({ slug: 'alternating-dumbbell-curl', family: 'elbow-flexion' })).toBe(false);
    // A lift the catalog does not know is bilateral.
    expect(defaultEachSide({ slug: '' })).toBe(false);
  });
});

describe('volumeLoadKg - the one helper every volume sum calls', () => {
  it('30 lb per hand, each leg, is 120 lb; 60 lb total, each leg, is 120 lb', () => {
    expect(toDisplayWeight(volumeLoadKg(w30, 'per-side', true), 'lb')).toBe(120);
    expect(toDisplayWeight(volumeLoadKg(w60, 'total', true), 'lb')).toBe(120);
  });

  it('28 lb per hand, not each side, is 56 lb - exactly the held load', () => {
    const w28 = fromDisplayWeight(28, 'lb');
    expect(toDisplayWeight(volumeLoadKg(w28, 'per-side', false), 'lb')).toBe(56);
    expect(toDisplayWeight(volumeLoadKg(w28, 'per-side'), 'lb')).toBe(56);
  });

  it('with bodyweight, the bodyweight is inside the doubled load', () => {
    // 20 kg per hand (40 held) + 30 kg effective bodyweight = 70 moved;
    // each side doubles the whole 70, not just the iron.
    expect(volumeLoadKg(20, 'per-side', true, 30)).toBe(140);
    expect(volumeLoadKg(20, 'per-side', false, 30)).toBe(70);
    expect(volumeLoadKg(0, 'total', true, 30)).toBe(60);
  });

  it('every volume figure for a bilateral lift is unchanged word for word', () => {
    for (const basis of ['total', 'per-side'] as const) {
      expect(volumeLoadKg(w30, basis, false)).toBe(totalLoadKg(w30, basis));
      expect(volumeLoadKg(w30, basis)).toBe(totalLoadKg(w30, basis));
      expect(volumeLoadKg(w30, basis, false, 10)).toBe(totalLoadKg(w30, basis) + 10);
    }
    const set = { reps: 10, weight: w30 };
    expect(setVolumeKg(set, 'per-side')).toBe(10 * totalLoadKg(w30, 'per-side'));
    expect(setVolumeKg(set, 'total')).toBe(10 * w30);
    expect(setVolumeKg(set, 'total', undefined, false)).toBe(10 * w30);
    expect(setVolumeKg({ reps: null, weight: w30 }, 'total', undefined, true)).toBe(0);
    expect(setVolumeKg({ reps: 10, weight: null }, 'per-side', undefined, true)).toBe(0);
  });
});

describe('a session - the owner\'s example, both ways of typing it', () => {
  // One set of 10 reps (the owner's rep), typed each way.
  const sets = [{ reps: 10, weight: 1 }];

  it('Bulgarian Split Squat, two 30 lb dumbbells typed as 30 per hand, 10 reps: 1,200 lb', () => {
    const perHand = sets.map((s) => ({ ...s, weight: w30 }));
    const kg = perHand.reduce((n, s) => n + setVolumeKg(s, 'per-side', undefined, true), 0);
    expect(Math.round(toDisplayWeight(kg, 'lb'))).toBe(1200);
  });

  it('the same sets logged as 60 total give the same 1,200 lb', () => {
    const total = sets.map((s) => ({ ...s, weight: w60 }));
    const kg = total.reduce((n, s) => n + setVolumeKg(s, 'total', undefined, true), 0);
    expect(Math.round(toDisplayWeight(kg, 'lb'))).toBe(1200);
  });

  it('the estimated one-rep max is computed on the held load (60 lb), unchanged', () => {
    // Epley on 60 lb x 10 = 80 lb. The sides never enter: the helper
    // has no eachSide argument and the figure is the pre-run one.
    const held = effectiveE1rmKg({ weightKg: w30, reps: 10, loadBasis: 'per-side' });
    expect(toDisplayWeight(held, 'lb')).toBeCloseTo(80, 5);
    expect(held).toBe(e1rm(totalLoadKg(w30, 'per-side'), 10));
    expect(effectiveE1rmKg({ weightKg: w60, reps: 10, loadBasis: 'total' })).toBe(held);
  });

  it('records and the plan compare on the held load - the sides never double them', () => {
    const sessions: ReadonlyArray<PlanSession> = [
      {
        startedAt: '2026-12-01T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Bulgarian Split Squat',
            setupLabel: null,
            loadBasis: 'per-side',
            eachSide: true,
            rating: 'right',
            sets: [{ weight: w30, reps: 10 }],
          },
        ],
      },
    ];
    const records = deriveSetupRecords(sessions);
    const record = [...records.values()][0];
    expect(toDisplayWeight(record.bestTotalKg, 'lb')).toBeCloseTo(60, 5);
    const [summary] = deriveSetupList(sessions, 'Bulgarian Split Squat');
    expect(toDisplayWeight(summary.recordTotalKg!, 'lb')).toBeCloseTo(60, 5);
    expect(summary.eachSide).toBe(true);
  });
});

describe('history reads by the rule', () => {
  it('a legacy row with a null each_side resolves each-side on a -unilateral lift, not on a bilateral lift', () => {
    const legacyUnilateral = { exerciseName: 'Bulgarian Split Squat', sets: [] };
    const legacyBilateral = { exerciseName: 'Lat Pulldown', sets: [] };
    expect((legacyUnilateral as Record<string, unknown>).eachSide).toBeUndefined();
    expect(rowEachSideValue(legacyUnilateral)).toBeNull();
    expect(rowEachSide(legacyUnilateral, BSS)).toBe(true);
    expect(rowEachSide(legacyBilateral, LAT)).toBe(false);
    expect(rowEachSide({ ...legacyUnilateral, eachSide: null }, BSS)).toBe(true);
  });

  it('a stored value always wins over the default', () => {
    expect(rowEachSide({ exerciseName: 'x', sets: [], eachSide: false }, BSS)).toBe(false);
    expect(rowEachSide({ exerciseName: 'x', sets: [], eachSide: true }, LAT)).toBe(true);
    expect(resolveEachSide(false, BSS)).toBe(false);
    expect(resolveEachSide(true, LAT)).toBe(true);
    expect(resolveEachSide(null, BSS)).toBe(true);
    expect(resolveEachSide(null, LAT)).toBe(false);
    expect(resolveEachSide(undefined, undefined)).toBe(false);
  });

  it('a setup\'s value is its most recent row\'s stored value, null when none', () => {
    const sessions: ReadonlyArray<PlanSession> = [
      {
        startedAt: '2026-12-01T10:00:00Z',
        exercises: [{ exerciseName: 'Lat Pulldown', setupLabel: null, loadBasis: 'total', sets: [{ weight: 50, reps: 5 }] }],
      },
      {
        startedAt: '2026-12-02T10:00:00Z',
        exercises: [{ exerciseName: 'Lat Pulldown', setupLabel: null, loadBasis: 'total', eachSide: true, sets: [{ weight: 50, reps: 5 }] }],
      },
      {
        startedAt: '2026-12-03T10:00:00Z',
        exercises: [{ exerciseName: 'Lat Pulldown', setupLabel: null, loadBasis: 'total', sets: [{ weight: 50, reps: 5 }] }],
      },
    ];
    const [summary] = deriveSetupList(sessions, 'Lat Pulldown');
    // The most recent row carries no stored fact: the setup has none.
    expect(summary.eachSide).toBeNull();
    expect(resolveEachSide(summary.eachSide, LAT)).toBe(false);
    const [stored] = deriveSetupList(sessions.slice(0, 2), 'Lat Pulldown');
    expect(stored.eachSide).toBe(true);
    expect(resolveEachSide(stored.eachSide, LAT)).toBe(true);
  });

  it('weekly tonnage doubles a unilateral lift\'s past volume and leaves a bilateral lift\'s alone', () => {
    const session = (exerciseName: string, eachSide?: boolean | null): PlanSession => ({
      startedAt: '2026-12-20T10:00:00Z',
      exercises: [{ exerciseName, setupLabel: null, loadBasis: 'per-side', eachSide, sets: [{ weight: w30, reps: 10 }] }],
    });
    const now = Date.parse('2026-12-22T12:00:00Z');
    const [unilateral] = deriveWeeklyTonnage([session('Bulgarian Split Squat')], 30, [], now);
    expect(Math.round(toDisplayWeight(unilateral.volumeKg, 'lb'))).toBe(1200);
    const [bilateral] = deriveWeeklyTonnage([session('Dumbbell Curl')], 30, [], now);
    expect(Math.round(toDisplayWeight(bilateral.volumeKg, 'lb'))).toBe(600);
    // A row that says NOT each side on a unilateral lift is honored.
    const [notEachSide] = deriveWeeklyTonnage([session('Bulgarian Split Squat', false)], 30, [], now);
    expect(Math.round(toDisplayWeight(notEachSide.volumeKg, 'lb'))).toBe(600);
  });
});

describe('the words follow the lift', () => {
  it('each leg for a leg lift by slug, family or category; each arm by slug or upper-body muscles', () => {
    expect(sideWord(BSS!)).toBe('each leg');
    expect(sideWord(CALF!)).toBe('each leg');
    expect(sideWord(ONE_LEG_CALF_IMPORT!)).toBe('each leg');
    expect(sideWord({ slug: 'x', family: 'hip-dominant-unilateral' })).toBe('each leg');
    expect(sideWord({ slug: 'x', category: 'Hamstrings' })).toBe('each leg');
    expect(sideWord(ROW!)).toBe('each arm');
    expect(sideWord({ slug: 'single-arm-cable-thing', primaryMuscles: ['obliques'] })).toBe('each arm');
    expect(sideWord({ slug: 'side-plank', primaryMuscles: ['obliques'] })).toBe('each side');
    expect(sideWord({ slug: 'x', primaryMuscles: ['lats', 'quads'] })).toBe('each side');
    expect(sideWord({ slug: 'x' })).toBe('each side');
  });

  it('the station copy\'s caption gains the lift\'s word after per hand or total', () => {
    const base = {
      setupLabel: null,
      last: null,
      today: { weightDisplay: '30', range: [8, 10] as const, reason: 'first_time' as const, prevRange: null },
      stepDisplay: '5',
      unit: 'lb' as const,
      targetSets: 2,
      nowMs: 0,
    };
    expect(buildStationCopy({ ...base, loadBasis: 'per-side' }).basisCaption).toBe('lb per hand');
    expect(buildStationCopy({ ...base, loadBasis: 'total' }).basisCaption).toBe('lb total');
    expect(buildStationCopy({ ...base, loadBasis: 'per-side', side: null }).basisCaption).toBe('lb per hand');
    expect(
      buildStationCopy({ ...base, loadBasis: 'per-side', side: { eachSide: false, side: 'each leg' } }).basisCaption,
    ).toBe('lb per hand');
    expect(
      buildStationCopy({ ...base, loadBasis: 'per-side', side: { eachSide: true, side: 'each leg' } }).basisCaption,
    ).toBe('lb per hand, each leg');
    expect(
      buildStationCopy({ ...base, loadBasis: 'total', side: { eachSide: true, side: 'each arm' } }).basisCaption,
    ).toBe('lb total, each arm');
  });
});
