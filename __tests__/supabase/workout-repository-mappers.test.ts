// __tests__/supabase/workout-repository-mappers.test.ts
// Pure unit tests for WorkoutRepository's row mapping (D2), DTO write
// mapping (D4 + D5), and relabel row selection / target formatting (D7).
// Pure helpers only — no database or module mocks.

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  WorkoutRepository,
  formatRelabelTarget,
  normalizeSetupLabel as repoNormalizeSetupLabel,
  selectRelabelRowIds,
  toLoggedExercise,
  toLoggedExerciseInsert,
  toLoadUnit,
  toEachSide,
  workoutRepository,
  type LoggedExerciseRow,
  type RelabelCandidateRow,
} from '../../utils/supabase/repositories';
import { supabase } from '../../utils/supabase/client';
import {
  MAX_SETUP_LABEL_LENGTH as loadBasisMaxLen,
  normalizeSetupLabel as loadBasisNormalizeSetupLabel,
} from '../../services/loadBasis';
import { WorkoutService } from '../../services/workoutService';
import { rowLoadBasis, rowSetupLabel } from '../../services/setupPlan';
import {
  MAX_SETUP_LABEL_LENGTH as sharedMaxLen,
  normalizeSetupLabel as sharedNormalizeSetupLabel,
} from '../../shared/utils';
import type { LoggedExerciseInputDTO } from '../../shared/types';

function makeRow(overrides: Partial<LoggedExerciseRow> = {}): LoggedExerciseRow {
  return {
    id: 'le-1',
    session_id: 's-1',
    exercise_id: 'ex-1',
    position: 1,
    tags: [],
    setup_label: null,
    load_basis: null,
    note: null,
    rating: null,
    ...overrides,
  };
}

describe('toLoggedExercise — raw column mapping (D2)', () => {
  it('maps stored setup_label and load_basis verbatim', () => {
    const mapped = toLoggedExercise(
      makeRow({
        setup_label: 'dual pulley',
        load_basis: 'per-side',
        rating: 'light',
        note: 'pin 7',
        target_range: '8–10',
      }),
    );
    expect(mapped).toEqual({
      id: 'le-1',
      sessionId: 's-1',
      exerciseId: 'ex-1',
      position: 1,
      tags: [],
      setupLabel: 'dual pulley',
      loadBasis: 'per-side',
      loadUnit: null,
      eachSide: null,
      note: 'pin 7',
      rating: 'light',
      // Train together (P1): who typed the row - null on an owner's row.
      loggedBy: null,
      // Q33: the range the station printed at save, verbatim.
      targetRange: '8–10',
    });
  });

  it('is dumb about legacy rows: keeps NULL columns as null and does not map tags', () => {
    const mapped = toLoggedExercise(
      makeRow({
        tags: ['dual-pulley', 'per-arm'],
        setup_label: null,
        load_basis: null,
      }),
    );
    expect(mapped.setupLabel).toBeNull();
    expect(mapped.loadBasis).toBeNull();
    expect(mapped.tags).toEqual(['dual-pulley', 'per-arm']);

    // Resolving happens only in the pure layer:
    expect(rowSetupLabel({ ...mapped, exerciseName: 'Lat Pulldown', sets: [] })).toBe(
      'dual pulley',
    );
    expect(rowLoadBasis({ ...mapped, exerciseName: 'Lat Pulldown', sets: [] })).toBe(
      'per-side',
    );
  });

  it('preserves empty string setup_label verbatim so relabeled plain rows never spring back', () => {
    const mapped = toLoggedExercise(
      makeRow({
        tags: ['dual-pulley'],
        setup_label: '',
        load_basis: 'total',
      }),
    );
    expect(mapped.setupLabel).toBe('');
    expect(mapped.loadBasis).toBe('total');
    // Pure layer treats string '' as explicitly plain (null), NOT legacy tag fallback:
    expect(rowSetupLabel({ ...mapped, exerciseName: 'Lat Pulldown', sets: [] })).toBeNull();
  });

  it('maps undefined or unrecognized load_basis to null', () => {
    const missing = toLoggedExercise(makeRow({ setup_label: undefined, load_basis: undefined }));
    expect(missing.setupLabel).toBeNull();
    expect(missing.loadBasis).toBeNull();

    const invalid = toLoggedExercise(makeRow({ load_basis: 'per-limb' }));
    expect(invalid.loadBasis).toBeNull();
  });
});

describe('load_unit - the equipment unit round trip (17-units-data)', () => {
  it('writes load_unit on a new row and reads it back through toLoggedExercise', () => {
    const row = toLoggedExerciseInsert('s-1', 'ex-1', {
      exerciseName: 'Dumbbell Curl',
      position: 1,
      setupLabel: 'incline bench',
      loadBasis: 'per-side',
      loadUnit: 'lb',
      sets: [{ reps: 10, weight: 12.246976 }],
    });
    expect(row.load_unit).toBe('lb');

    // What the wire hands back after the insert: the column reads as the unit.
    const mapped = toLoggedExercise(makeRow({ ...row, id: 'le-1', rating: null }));
    expect(mapped.loadUnit).toBe('lb');
    expect(toLoggedExerciseInsert('s-1', 'ex-1', {
      exerciseName: 'Dumbbell Curl', position: 1, setupLabel: null, loadUnit: 'kg', sets: [],
    }).load_unit).toBe('kg');
  });

  it('a row without the column reads null, and anything but lb or kg reads null', () => {
    expect(toLoggedExercise(makeRow({ load_unit: undefined })).loadUnit).toBeNull();
    expect(toLoggedExercise(makeRow({ load_unit: null })).loadUnit).toBeNull();
    expect(toLoggedExercise(makeRow({ load_unit: 'LB' })).loadUnit).toBeNull();
    expect(toLoggedExercise(makeRow({ load_unit: 'stone' })).loadUnit).toBeNull();
    expect(toLoadUnit('lb')).toBe('lb');
    expect(toLoadUnit('kg')).toBe('kg');
    expect(toLoadUnit('lbs')).toBeNull();
    expect(toLoadUnit(null)).toBeNull();
    expect(toLoadUnit(undefined)).toBeNull();
  });

  it('a new-shape DTO with no unit writes null (the caller does not know it); a legacy DTO writes null too', () => {
    const newShape = toLoggedExerciseInsert('s-1', 'ex-1', {
      exerciseName: 'Lat Pulldown', position: 1, setupLabel: null, loadBasis: 'total', sets: [],
    });
    expect(newShape.load_unit).toBeNull();
    const legacy = toLoggedExerciseInsert('s-1', 'ex-1', {
      exerciseName: 'Lat Pulldown', position: 1, tags: ['per-arm'], sets: [{ reps: 8, weight: 40 }],
    });
    expect(legacy.load_unit).toBeNull();
    expect(legacy.each_side).toBeNull();
  });
});

describe('each_side - the sides fact round trip (20a-each-side-data)', () => {
  it('writes each_side on a new row and reads it back through toLoggedExercise', () => {
    const row = toLoggedExerciseInsert('s-1', 'ex-1', {
      exerciseName: 'Bulgarian Split Squat',
      position: 1,
      setupLabel: null,
      loadBasis: 'per-side',
      loadUnit: 'lb',
      eachSide: true,
      sets: [{ reps: 10, weight: 13.6078 }],
    });
    expect(row.each_side).toBe(true);

    // What the wire hands back after the insert: the column reads as the fact.
    const mapped = toLoggedExercise(makeRow({ ...row, id: 'le-1', rating: null }));
    expect(mapped.eachSide).toBe(true);
    // A stored false is a fact too, never read back as null.
    expect(toLoggedExercise(makeRow({ each_side: false })).eachSide).toBe(false);
    // An older row, or anything but a boolean, reads null: the lift's
    // default then decides, in the service layer.
    expect(toLoggedExercise(makeRow({})).eachSide).toBeNull();
    expect(
      toLoggedExercise(makeRow({ each_side: 'yes' as unknown as boolean })).eachSide,
    ).toBeNull();
    expect(toEachSide(true)).toBe(true);
    expect(toEachSide(false)).toBe(false);
    expect(toEachSide(null)).toBeNull();
    expect(toEachSide(undefined)).toBeNull();
    // A caller that does not know the sides writes null, never a guess.
    expect(toLoggedExerciseInsert('s-1', 'ex-1', {
      exerciseName: 'Lat Pulldown', position: 1, setupLabel: null, loadBasis: 'total', sets: [],
    }).each_side).toBeNull();
  });
});

describe('toLoggedExerciseInsert — DTO write mapping (D4 + D5)', () => {
  it('writes normalized setup_label, explicit load_basis, and the tags the caller sends (none -> []; Q13: a swap row carries its marker)', () => {
    const dto: LoggedExerciseInputDTO = {
      exerciseName: 'Dumbbell Curl',
      position: 2,
      setupLabel: '  incline   bench  ',
      loadBasis: 'per-side',
      tags: ['per-arm', 'seated'], // kept as sent; the save path sends none
      note: '30 deg',
      rating: 'right',
      targetRange: '8–10',
      sets: [{ reps: 10, weight: 15 }],
    };

    expect(toLoggedExerciseInsert('s-1', 'ex-1', dto)).toEqual({
      session_id: 's-1',
      exercise_id: 'ex-1',
      position: 2,
      tags: ['per-arm', 'seated'],
      setup_label: 'incline bench',
      load_basis: 'per-side',
      load_unit: null,
      each_side: null,
      note: '30 deg',
      rating: 'right',
      target_range: '8–10',
    });
  });

  it('normalizes empty/whitespace setupLabel to null and defaults absent loadBasis to total', () => {
    const dto: LoggedExerciseInputDTO = {
      exerciseName: 'Lat Pulldown',
      position: 1,
      setupLabel: '   ',
      sets: [{ reps: 8, weight: 60 }],
    };

    const row = toLoggedExerciseInsert('s-1', 'ex-1', dto);
    expect(row).toEqual({
      session_id: 's-1',
      exercise_id: 'ex-1',
      position: 1,
      tags: [],
      setup_label: null,
      load_basis: 'total',
      load_unit: null,
      each_side: null,
      note: null,
    });
    expect('rating' in row).toBe(false);
    // Q33: a caller that does not know the printed range writes no column.
    expect('target_range' in row).toBe(false);
  });

  it('caps overly long setupLabel at 48 characters on write', () => {
    const longLabel = 'a'.repeat(60);
    const row = toLoggedExerciseInsert('s-1', 'ex-1', {
      exerciseName: 'Cable Row',
      position: 1,
      setupLabel: longLabel,
      loadBasis: 'total',
      sets: [],
    });
    expect(row.setup_label).toBe('a'.repeat(48));
  });

  it('preserves old-shape DTOs (neither setupLabel nor loadBasis): NULL columns + legacy tags (D5)', () => {
    const oldShapeDto: LoggedExerciseInputDTO = {
      exerciseName: 'Lat Pulldown',
      position: 1,
      tags: ['dual-pulley', 'per-arm'],
      note: null,
      rating: null,
      sets: [{ reps: 10, weight: 40 }],
    };

    const row = toLoggedExerciseInsert('s-1', 'ex-1', oldShapeDto);
    expect(row).toEqual({
      session_id: 's-1',
      exercise_id: 'ex-1',
      position: 1,
      tags: ['dual-pulley', 'per-arm'],
      setup_label: null,
      load_basis: null,
      load_unit: null,
      each_side: null,
      note: null,
    });
    expect('rating' in row).toBe(false);
  });
});

describe('selectRelabelRowIds & formatRelabelTarget — relabel selection (D7)', () => {
  const resolveWithPureLayer = (row: RelabelCandidateRow) =>
    rowSetupLabel({
      exerciseName: 'Lat Pulldown',
      setupLabel: row.setup_label,
      tags: row.tags,
      sets: [],
    });

  const rows: RelabelCandidateRow[] = [
    { id: 'stored-exact', setup_label: 'dual pulley', tags: [] },
    { id: 'stored-mixed', setup_label: '  DUAL   Pulley ', tags: [] },
    { id: 'legacy-tag', setup_label: null, tags: ['dual-pulley', 'per-arm'] },
    { id: 'other-setup', setup_label: 'single pulley', tags: [] },
    { id: 'explicit-plain', setup_label: '', tags: ['dual-pulley'] },
    { id: 'legacy-plain-empty', setup_label: null, tags: [] },
    { id: 'legacy-plain-sides', setup_label: null, tags: ['per-arm'] },
  ];

  it('matches both stored and legacy rows for a label (case and whitespace insensitive)', () => {
    expect(
      selectRelabelRowIds(rows, '  Dual   pulley  ', resolveWithPureLayer),
    ).toEqual(['stored-exact', 'stored-mixed', 'legacy-tag']);
  });

  it('does not match an explicitly plain row even when legacy tags remain', () => {
    const ids = selectRelabelRowIds(rows, 'dual pulley', resolveWithPureLayer);
    expect(ids).not.toContain('explicit-plain');
  });

  it('targets plain rows when oldLabel is null, empty, or whitespace', () => {
    const expectedPlain = [
      'explicit-plain',
      'legacy-plain-empty',
      'legacy-plain-sides',
    ];
    expect(selectRelabelRowIds(rows, null, resolveWithPureLayer)).toEqual(expectedPlain);
    expect(selectRelabelRowIds(rows, '', resolveWithPureLayer)).toEqual(expectedPlain);
    expect(selectRelabelRowIds(rows, '   ', resolveWithPureLayer)).toEqual(expectedPlain);
  });

  it('returns an empty list when no row matches', () => {
    expect(
      selectRelabelRowIds(rows, 'far corner stack', resolveWithPureLayer),
    ).toEqual([]);
  });

  it('formatRelabelTarget normalizes labels and writes empty string (never null) for plain', () => {
    expect(formatRelabelTarget('  far   column  ')).toBe('far column');
    expect(formatRelabelTarget(null)).toBe('');
    expect(formatRelabelTarget('')).toBe('');
    expect(formatRelabelTarget('   ')).toBe('');
    expect(formatRelabelTarget('x'.repeat(60))).toBe('x'.repeat(48));
  });
});

// Compile-time assertions (D7): resolveLabel is a REQUIRED argument on both
// WorkoutRepository.relabelSetup and selectRelabelRowIds so a caller can
// never silently default legacy tagged rows to plain.
type RelabelSetupParams = Parameters<WorkoutRepository['relabelSetup']>;
type SelectRelabelParams = Parameters<typeof selectRelabelRowIds>;
const _assertRequiredResolverArity = (
  _relabelArity: RelabelSetupParams['length'] extends 4 ? true : never,
  _selectArity: SelectRelabelParams['length'] extends 3 ? true : never,
) => [_relabelArity, _selectArity];
void _assertRequiredResolverArity;

const _assertResolverRequiredAtTypeLevel = (repo: WorkoutRepository) => {
  // @ts-expect-error resolveLabel is required on WorkoutRepository.relabelSetup
  void repo.relabelSetup('Lat Pulldown', 'dual pulley', 'wide pulley');
  // @ts-expect-error resolveLabel cannot be undefined on WorkoutRepository.relabelSetup
  void repo.relabelSetup('Lat Pulldown', 'dual pulley', 'wide pulley', undefined);
  // @ts-expect-error resolveLabel is required on selectRelabelRowIds
  selectRelabelRowIds([], 'dual pulley');
  // @ts-expect-error resolveLabel cannot be undefined on selectRelabelRowIds
  selectRelabelRowIds([], 'dual pulley', undefined);
};
void _assertResolverRequiredAtTypeLevel;

describe('single canonical setup-label normalizer (D6)', () => {
  it('repository and services/loadBasis hand out the exact same normalizer from shared/utils', () => {
    expect(repoNormalizeSetupLabel).toBe(loadBasisNormalizeSetupLabel);
    expect(repoNormalizeSetupLabel).toBe(sharedNormalizeSetupLabel);
    expect(loadBasisMaxLen).toBe(48);
    expect(sharedMaxLen).toBe(48);
    expect(repoNormalizeSetupLabel('  Station   2  ')).toBe('Station 2');
    expect(repoNormalizeSetupLabel('x'.repeat(60))).toBe('x'.repeat(48));
    expect(repoNormalizeSetupLabel('   ')).toBeNull();
  });
});

describe('WorkoutRepository.relabelSetup — rename, merge, plain target, legacy rows (D7)', () => {
  const resolveWithPureLayer = (row: RelabelCandidateRow) =>
    rowSetupLabel({
      exerciseName: 'Lat Pulldown',
      setupLabel: row.setup_label,
      tags: row.tags,
      sets: [],
    });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function stubRelabelSupabase(candidateRows: RelabelCandidateRow[]) {
    const updates: Array<{ payload: { setup_label: string }; ids: string[] }> = [];

    vi.spyOn(supabase.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'user-1' } as never },
      error: null,
    });

    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table === 'exercises') {
        return {
          select: vi.fn(() => ({
            or: vi.fn(() =>
              Promise.resolve({
                data: [
                  { id: 'ex-lat', name: 'Lat Pulldown' },
                  { id: 'ex-row', name: 'Cable Row' },
                ],
                error: null,
              }),
            ),
          })),
        } as never;
      }

      if (table === 'logged_exercises') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(() => ({
              eq: vi.fn(() =>
                Promise.resolve({
                  data: candidateRows,
                  error: null,
                }),
              ),
            })),
          })),
          update: vi.fn((payload: { setup_label: string }) => ({
            in: vi.fn((_col: string, ids: string[]) => {
              updates.push({ payload, ids });
              return Promise.resolve({ data: null, error: null });
            }),
          })),
        } as never;
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    return { updates };
  }

  const mixedRows: RelabelCandidateRow[] = [
    { id: 'stored-st2', setup_label: 'station 2', tags: [] },
    { id: 'legacy-st2', setup_label: null, tags: ['station-2', 'per-arm'] },
    { id: 'other-dual', setup_label: 'dual pulley', tags: [] },
    { id: 'explicit-plain', setup_label: '', tags: ['station-2'] },
  ];

  it('renames matching stored and legacy tagged rows without touching other setups or explicit plain rows', async () => {
    const { updates } = stubRelabelSupabase(mixedRows);

    const res = await workoutRepository.relabelSetup(
      'Lat Pulldown',
      'station 2',
      '  far   column  ',
      resolveWithPureLayer,
    );

    expect(res).toEqual({ success: true, data: 2 });
    expect(updates).toEqual([
      {
        payload: { setup_label: 'far column' },
        ids: ['stored-st2', 'legacy-st2'],
      },
    ]);
  });

  it('merges one setup (including legacy tagged rows) into another existing setup', async () => {
    const { updates } = stubRelabelSupabase(mixedRows);

    const res = await workoutRepository.relabelSetup(
      'Lat Pulldown',
      'station 2',
      'dual pulley',
      resolveWithPureLayer,
    );

    expect(res).toEqual({ success: true, data: 2 });
    expect(updates).toEqual([
      {
        payload: { setup_label: 'dual pulley' },
        ids: ['stored-st2', 'legacy-st2'],
      },
    ]);
  });

  it('writes empty string (never null) when targeting the plain setup so legacy tags cannot spring back', async () => {
    const { updates } = stubRelabelSupabase(mixedRows);

    const res = await workoutRepository.relabelSetup(
      'Lat Pulldown',
      'station 2',
      null,
      resolveWithPureLayer,
    );

    expect(res).toEqual({ success: true, data: 2 });
    expect(updates).toEqual([
      {
        payload: { setup_label: '' },
        ids: ['stored-st2', 'legacy-st2'],
      },
    ]);
  });

  it('returns 0 and performs no update when no rows match', async () => {
    const { updates } = stubRelabelSupabase(mixedRows);

    const res = await workoutRepository.relabelSetup(
      'Lat Pulldown',
      'missing setup',
      'far column',
      resolveWithPureLayer,
    );

    expect(res).toEqual({ success: true, data: 0 });
    expect(updates).toEqual([]);
  });

  it('WorkoutService.relabelSetup passes the pure rowSetupLabel resolver so legacy tagged rows are found', async () => {
    const { updates } = stubRelabelSupabase(mixedRows);

    const res = await WorkoutService.relabelSetup(
      'Lat Pulldown',
      'station 2',
      'far column',
    );

    expect(res).toEqual({ success: true, data: 2 });
    expect(updates).toEqual([
      {
        payload: { setup_label: 'far column' },
        ids: ['stored-st2', 'legacy-st2'],
      },
    ]);
  });
});
