// __tests__/supabase/workout-repository-mappers.test.ts
// Pure unit tests for WorkoutRepository's row mapping (D2), DTO write
// mapping (D4 + D5), and relabel row selection / target formatting (D7).
// Pure helpers only — no database or module mocks.

import { describe, expect, it } from 'vitest';
import {
  formatRelabelTarget,
  selectRelabelRowIds,
  toLoggedExercise,
  toLoggedExerciseInsert,
  type LoggedExerciseRow,
  type RelabelCandidateRow,
} from '../../utils/supabase/repositories';
import { rowLoadBasis, rowSetupLabel } from '../../services/setupPlan';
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
      note: 'pin 7',
      rating: 'light',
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

describe('toLoggedExerciseInsert — DTO write mapping (D4 + D5)', () => {
  it('writes normalized setup_label, explicit load_basis, and empty tags for new rows', () => {
    const dto: LoggedExerciseInputDTO = {
      exerciseName: 'Dumbbell Curl',
      position: 2,
      setupLabel: '  incline   bench  ',
      loadBasis: 'per-side',
      tags: ['per-arm', 'seated'], // ignored on new writes — no transitional marker
      note: '30 deg',
      rating: 'right',
      sets: [{ reps: 10, weight: 15 }],
    };

    expect(toLoggedExerciseInsert('s-1', 'ex-1', dto)).toEqual({
      session_id: 's-1',
      exercise_id: 'ex-1',
      position: 2,
      tags: [],
      setup_label: 'incline bench',
      load_basis: 'per-side',
      note: '30 deg',
      rating: 'right',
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
      note: null,
    });
    expect('rating' in row).toBe(false);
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
