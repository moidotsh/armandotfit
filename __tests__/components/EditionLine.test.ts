// __tests__/components/EditionLine.test.ts
// Pure-helper tests for the recent-edition row's tonnage derivation:
// each block routes through setVolumeKg / totalLoadKg with its own basis,
// legacy per-arm rows double their loaded weight, and bodyweight rides
// additively without doubling.

import { describe, expect, it } from 'vitest';
import {
  deriveEditionTonnageKg,
  formatEditionDate,
  formatEditionFigure,
} from '../../components/composed/EditionLine';

describe('deriveEditionTonnageKg', () => {
  it('sums total and per-side blocks using each block’s own load basis', () => {
    const tonnage = deriveEditionTonnageKg(
      [
        {
          exerciseName: 'Dumbbell Curl',
          setupLabel: 'standing',
          loadBasis: 'per-side',
          sets: [
            { weight: 15, reps: 10 }, // 30 * 10 = 300
            { weight: 15, reps: 8 }, // 30 * 8 = 240
          ],
        },
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          sets: [{ weight: 100, reps: 8 }], // 100 * 8 = 800
        },
      ],
      '2026-12-10T10:00:00Z',
    );

    expect(tonnage).toBeCloseTo(1340, 5);
  });

  it('derives per-side basis from legacy per-arm tags when loadBasis is null', () => {
    const tonnage = deriveEditionTonnageKg(
      [
        {
          exerciseName: 'Dumbbell Curl',
          setupLabel: null,
          loadBasis: null,
          tags: ['per-arm'],
          sets: [{ weight: 12.5, reps: 10 }], // 25 * 10 = 250
        },
      ],
      '2026-12-10T10:00:00Z',
    );

    expect(tonnage).toBeCloseTo(250, 5);
  });

  it('adds as-of bodyweight component additively on bodyweight movements', () => {
    const tonnage = deriveEditionTonnageKg(
      [
        {
          exerciseName: 'Pull-up', // bodyweightLoadFactor = 0.95
          setupLabel: null,
          loadBasis: 'total',
          sets: [{ weight: 20, reps: 5 }], // (20 + 0.95 * 80) * 5 = 480
        },
      ],
      '2026-12-10T10:00:00Z',
      [
        { weightKg: 80, recordedAt: '2026-12-01T08:00:00Z' },
        { weightKg: 85, recordedAt: '2026-12-20T08:00:00Z' },
      ],
    );

    expect(tonnage).toBeCloseTo(480, 5);
  });

  it('returns 0 for empty exercises or unfilled sets', () => {
    expect(deriveEditionTonnageKg([], '2026-12-10T10:00:00Z')).toBe(0);
    expect(
      deriveEditionTonnageKg(
        [
          {
            exerciseName: 'Cable Row',
            loadBasis: 'total',
            sets: [{ weight: null, reps: 10 }],
          },
        ],
        '2026-12-10T10:00:00Z',
      ),
    ).toBe(0);
  });
});

describe('formatEditionDate', () => {
  const now = new Date(2026, 11, 12, 10, 0, 0); // Sat 12 Dec 2026

  it('returns Today for the same calendar day', () => {
    expect(formatEditionDate(new Date(2026, 11, 12, 7, 30, 0).toISOString(), now)).toBe('Today');
  });

  it('returns Yesterday for the previous calendar day', () => {
    expect(formatEditionDate(new Date(2026, 11, 11, 18, 0, 0).toISOString(), now)).toBe('Yesterday');
  });

  it('returns short weekday, day, and short month for earlier dates', () => {
    expect(formatEditionDate(new Date(2026, 11, 10, 9, 0, 0).toISOString(), now)).toBe('Thu 10 Dec');
  });
});

describe('formatEditionFigure', () => {
  it('formats tonnage with its unit and word', () => {
    expect(formatEditionFigure(8473.1, 14, 'lb')).toBe('18,680 lb moved');
    expect(formatEditionFigure(1340, 6, 'kg')).toBe('1,340 kg moved');
  });

  it('falls back to set count when tonnage is zero', () => {
    expect(formatEditionFigure(0, 14, 'lb')).toBe('14 sets');
    expect(formatEditionFigure(0, 1, 'kg')).toBe('1 set');
    expect(formatEditionFigure(0, 0, 'kg')).toBeNull();
  });
});
