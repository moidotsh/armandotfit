// __tests__/services/priorTopSets.test.ts
//
// derivePriorTopSets — THE PRIOR RECORD (the upending pass): the
// record mark's baseline on the Floor and the receipt. The law under
// test: the session being viewed can never inflate its own bar —
// only sessions that started strictly BEFORE the cutoff contribute,
// bodyweight sets contribute nothing, and ties keep the earlier
// value (the mark is strictly `>` at the call site).

import { describe, it, expect } from 'vitest';
import { derivePriorTopSets } from '../../services/progressionService';
import { setupKey } from '../../services/loadBasis';

const S = (
  startedAt: string,
  exercises: Array<{
    exerciseName: string;
    setupLabel?: string | null;
    loadBasis?: string | null;
    tags?: string[];
    sets: Array<{ weight: number | null }>;
  }>,
) => ({ startedAt, exercises });

describe('derivePriorTopSets — the prior record baseline per setup', () => {
  const history = [
    S('2026-10-16T17:45:00', [
      { exerciseName: 'Incline Barbell Press', sets: [{ weight: 62.5 }, { weight: 60 }] },
      { exerciseName: 'Pull-up', sets: [{ weight: 0 }, { weight: null }] },
    ]),
    S('2026-10-15T07:15:00', [
      { exerciseName: 'Incline Barbell Press', sets: [{ weight: 60 }] },
      { exerciseName: 'Lat Pulldown', setupLabel: 'dual pulley', sets: [{ weight: 136 }] },
      { exerciseName: 'Lat Pulldown', setupLabel: 'single pulley', sets: [{ weight: 50 }] },
    ]),
    // The session under view — its sets must NOT raise the baseline.
    S('2026-10-16T18:00:00', [
      { exerciseName: 'Incline Barbell Press', sets: [{ weight: 100 }] },
    ]),
  ];

  it('takes the max total load per (movement, setup) across prior sessions only', () => {
    const m = derivePriorTopSets(history, '2026-10-16T18:00:00');
    expect(m.get(setupKey('Incline Barbell Press', null))).toBe(62.5);
    expect(m.get(setupKey('Lat Pulldown', 'dual pulley'))).toBe(136);
    expect(m.get(setupKey('Lat Pulldown', 'single pulley'))).toBe(50);
  });

  it('excludes the session being viewed (same start excluded, later start excluded)', () => {
    // The cutoff session itself started AT 18:00 — excluded (>=).
    const m = derivePriorTopSets(history, '2026-10-16T18:00:00');
    expect(m.get(setupKey('Incline Barbell Press', null))).toBe(62.5);
    // A cutoff before all history: empty baseline.
    expect(derivePriorTopSets(history, '2026-10-14T00:00:00').size).toBe(0);
  });

  it('bodyweight sets (0 / null) contribute nothing', () => {
    const m = derivePriorTopSets(history, '2026-10-16T18:00:00');
    expect(m.has(setupKey('Pull-up', null))).toBe(false);
  });

  it('a first-ever exercise has no baseline (empty history → empty map)', () => {
    expect(derivePriorTopSets([], '2026-10-16T18:00:00').size).toBe(0);
    const m = derivePriorTopSets(
      [S('2026-10-16T10:00:00', [{ exerciseName: 'Cable Row', sets: [{ weight: 50 }] }])],
      '2026-10-17T10:00:00',
    );
    expect(m.get(setupKey('Cable Row', null))).toBe(50);
  });

  it('sessions after the cutoff never contribute', () => {
    const m = derivePriorTopSets(
      [
        S('2026-10-10T10:00:00', [{ exerciseName: 'Cable Row', sets: [{ weight: 50 }] }]),
        S('2026-10-20T10:00:00', [{ exerciseName: 'Cable Row', sets: [{ weight: 90 }] }]),
      ],
      '2026-10-15T00:00:00',
    );
    expect(m.get(setupKey('Cable Row', null))).toBe(50);
  });

  it('doubles per-side and legacy per-arm rows into totalLoadKg under their derived setup key', () => {
    const m = derivePriorTopSets(
      [
        S('2026-10-10T10:00:00', [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: null,
            loadBasis: null,
            tags: ['seated', 'per-arm'],
            sets: [{ weight: 15 }],
          },
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: 'standing',
            loadBasis: 'per-side',
            sets: [{ weight: 20 }],
          },
        ]),
      ],
      '2026-10-15T00:00:00',
    );
    expect(m.get(setupKey('Dumbbell Curl', 'seated'))).toBe(30);
    expect(m.get(setupKey('Dumbbell Curl', 'standing'))).toBe(40);
  });
});
