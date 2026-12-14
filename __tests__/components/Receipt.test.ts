// __tests__/components/Receipt.test.ts
// Pure-helper tests for the receipt's per-block derivation and tonnage:
// setup label printed (plain prints none), digits-only figures, the four
// basis captions, per-setup record mark, and unified totalLoadKg tonnage.

import { describe, expect, it } from 'vitest';
import {
  deriveReceiptBlock,
  deriveReceiptTonnageKg,
  formatBasisCaption,
} from '../../components/composed/Receipt';
import { derivePriorTopSets } from '../../services/progressionService';
import { setupKey } from '../../services/loadBasis';
import { fromDisplayWeight } from '../../utils/weight';

describe('formatBasisCaption — the four load-basis captions', () => {
  it('prints lb per side, kg per side, lb, and kg', () => {
    expect(formatBasisCaption('per-side', 'lb')).toBe('lb per hand');
    expect(formatBasisCaption('per-side', 'kg')).toBe('kg per hand');
    expect(formatBasisCaption('total', 'lb')).toBe('lb');
    expect(formatBasisCaption('total', 'kg')).toBe('kg');
  });
});

describe('deriveReceiptBlock — label, digits-only figure, caption, per-setup record', () => {
  it('prints setup label, digits-only figure, and per-side caption for 30 lb per side at "dual pulley"', () => {
    const block = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        loadBasis: 'per-side',
        sets: [{ weight: fromDisplayWeight(30, 'lb'), reps: 8 }],
      },
      unit: 'lb',
      priorRecordKg: new Map(),
    });

    expect(block.setupLabel).toBe('dual pulley');
    expect(block.basisCaption).toBe('lb per hand');
    expect(block.sets[0].figure).toBe('30 × 8');
    expect(block.sets[0].primary).toBe('30');
    expect(block.sets[0].secondary).toBe('× 8');
    expect(block.sets[0].figure).not.toContain('s');
    expect(block.hasRecord).toBe(false);
    expect(block.sets[0].isRecord).toBe(false);
  });

  it('derives bodyweight timetable cell lines ("× reps" over "reps") and additive bodyweight lines', () => {
    const bwOnly = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Leg Raise',
        setupLabel: null,
        loadBasis: 'total',
        sets: [{ weight: 0, reps: 15 }],
      },
      unit: 'lb',
      priorRecordKg: new Map(),
      bodyweightOnly: true,
    });
    expect(bwOnly.sets[0].primary).toBe('× 15');
    expect(bwOnly.sets[0].secondary).toBe('reps');

    const bwWithWeighIn = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Pull-up',
        setupLabel: null,
        loadBasis: 'total',
        sets: [
          { weight: 0, reps: 10 },
          { weight: 10, reps: 8 },
        ],
      },
      unit: 'kg',
      priorRecordKg: new Map(),
      hasBodyweight: true,
    });
    expect(bwWithWeighIn.sets[0].primary).toBe('a');
    expect(bwWithWeighIn.sets[0].secondary).toBe('× 10');
    expect(bwWithWeighIn.sets[1].primary).toBe('a+10');
    expect(bwWithWeighIn.sets[1].secondary).toBe('× 8');
  });

  it('prints no setup label for a plain block at 300 lb and uses the "lb" caption', () => {
    const block = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Lat Pulldown',
        setupLabel: null,
        loadBasis: 'total',
        sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 8 }],
      },
      unit: 'lb',
      priorRecordKg: new Map(),
    });

    expect(block.setupLabel).toBeNull();
    expect(block.basisCaption).toBe('lb');
    expect(block.sets[0].figure).toBe('300 × 8');
  });

  it('prints kg captions when unit is kg', () => {
    const perSide = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Dumbbell Curl',
        setupLabel: 'seated',
        loadBasis: 'per-side',
        sets: [{ weight: 15, reps: 10 }],
      },
      unit: 'kg',
      priorRecordKg: new Map(),
    });
    expect(perSide.basisCaption).toBe('kg per hand');
    expect(perSide.sets[0].figure).toBe('15 × 10');

    const total = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Barbell Row',
        setupLabel: null,
        loadBasis: 'total',
        sets: [{ weight: 80, reps: 8 }],
      },
      unit: 'kg',
      priorRecordKg: new Map(),
    });
    expect(total.basisCaption).toBe('kg');
    expect(total.sets[0].figure).toBe('80 × 8');
  });

  it('marks a record ONLY when the block beats the prior record of ITS setup', () => {
    const prior = derivePriorTopSets(
      [
        {
          startedAt: '2026-12-01T10:00:00Z',
          exercises: [
            {
              exerciseName: 'Lat Pulldown',
              setupLabel: 'dual pulley',
              loadBasis: 'total',
              sets: [{ weight: fromDisplayWeight(300, 'lb') }],
            },
            {
              exerciseName: 'Lat Pulldown',
              setupLabel: 'single pulley',
              loadBasis: 'total',
              sets: [{ weight: fromDisplayWeight(110, 'lb') }],
            },
          ],
        },
        // Current session at 2026-12-10 must never inflate its own prior baseline.
        {
          startedAt: '2026-12-10T10:00:00Z',
          exercises: [
            {
              exerciseName: 'Lat Pulldown',
              setupLabel: 'single pulley',
              loadBasis: 'total',
              sets: [{ weight: fromDisplayWeight(120, 'lb') }],
            },
          ],
        },
      ],
      '2026-12-10T10:00:00Z',
    );

    // 120 at "single pulley" beats prior 110 at "single pulley" (never judged against 300 at "dual pulley").
    const single = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'single pulley',
        loadBasis: 'total',
        sets: [
          { weight: fromDisplayWeight(110, 'lb'), reps: 10 },
          { weight: fromDisplayWeight(120, 'lb'), reps: 8 },
        ],
      },
      unit: 'lb',
      priorRecordKg: prior,
    });
    expect(single.hasRecord).toBe(true);
    expect(single.sets[0].isRecord).toBe(false); // tie
    expect(single.sets[1].isRecord).toBe(true); // beats 110

    // 290 at "dual pulley" does NOT beat prior 300 at "dual pulley" (even though 290 > 110).
    const dual = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        sets: [{ weight: fromDisplayWeight(290, 'lb'), reps: 8 }],
      },
      unit: 'lb',
      priorRecordKg: prior,
    });
    expect(dual.hasRecord).toBe(false);
    expect(dual.sets[0].isRecord).toBe(false);

    // First-ever session at a brand-new setup has no prior record -> no record mark.
    const brandNew = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'wide bar',
        loadBasis: 'total',
        sets: [{ weight: fromDisplayWeight(180, 'lb'), reps: 8 }],
      },
      unit: 'lb',
      priorRecordKg: prior,
    });
    expect(brandNew.hasRecord).toBe(false);
    expect(brandNew.sets[0].isRecord).toBe(false);
  });

  it('derives label, per-side caption, and totalLoadKg record for legacy per-arm rows', () => {
    const prior = new Map<string, number>([[setupKey('Dumbbell Curl', 'seated'), 25]]);
    const legacy = deriveReceiptBlock({
      exercise: {
        exerciseName: 'Dumbbell Curl',
        setupLabel: null,
        loadBasis: null,
        tags: ['seated', 'per-arm'],
        sets: [{ weight: 15, reps: 10 }], // 30 kg total > 25 kg prior
      },
      unit: 'kg',
      priorRecordKg: prior,
    });

    expect(legacy.setupLabel).toBe('seated');
    expect(legacy.loadBasis).toBe('per-side');
    expect(legacy.basisCaption).toBe('kg per hand');
    expect(legacy.sets[0].figure).toBe('15 × 10');
    expect(legacy.sets[0].totalLoadKg).toBe(30);
    expect(legacy.hasRecord).toBe(true);
    expect(legacy.sets[0].isRecord).toBe(true);
  });
});

describe('deriveReceiptTonnageKg — unified load accessor', () => {
  it('doubles per-side iron and keeps bodyweight additive', () => {
    const tonnage = deriveReceiptTonnageKg(
      [
        {
          exerciseName: 'Dumbbell Curl',
          setupLabel: 'seated',
          loadBasis: 'per-side',
          sets: [{ weight: 15, reps: 10 }], // 30 * 10 = 300 kg
        },
        {
          exerciseName: 'Incline Barbell Press',
          setupLabel: null,
          loadBasis: 'total',
          sets: [{ weight: 80, reps: 5 }], // 80 * 5 = 400 kg
        },
        {
          exerciseName: 'Pull-up', // bodyweightLoadFactor = 0.95
          setupLabel: null,
          loadBasis: 'total',
          sets: [{ weight: 10, reps: 10 }], // (10 + 0.95 * 80) * 10 = 860 kg
        },
      ],
      80,
    );

    expect(tonnage).toBeCloseTo(300 + 400 + 860, 5);
  });
});
