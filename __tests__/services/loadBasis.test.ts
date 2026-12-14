// __tests__/services/loadBasis.test.ts
// Table-driven tests for load basis defaults, legacy tag mapping,
// setup label normalization, setup keys, and load conversions.

import { describe, it, expect } from 'vitest';
import {
  SIDES_TAGS,
  SINGLE_IMPLEMENT_DUMBBELL_SLUGS,
  convertLoadForBasis,
  defaultLoadBasis,
  fromTotalLoadKg,
  isLoadBasisLocked,
  legacyBasisFromTags,
  legacySetupFromTags,
  normalizeLoadBasis,
  normalizeSetupLabel,
  setupKey,
  stepInTotalKg,
  totalLoadKg,
  type LoadBasis,
} from '../../services';
import { KG_PER_LB } from '../../utils';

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

describe('loadBasis - defaults and barbell lock (the default is total for every lift: an automatic per-side default let a typed carried weight read doubled, owner 2026-12-14)', () => {
  const cases: ReadonlyArray<{
    slug: string;
    name: string;
    modality: string;
    expectedBasis: LoadBasis;
    expectedLocked: boolean;
  }> = [
    {
      slug: 'dumbbell-curl',
      name: 'Dumbbell Curl',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'bulgarian-split-squat',
      name: 'Bulgarian Split Squat',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'double-kettlebell-clean',
      name: 'Double Kettlebell Clean',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'incline-barbell-press',
      name: 'Incline Barbell Press',
      modality: 'barbell',
      expectedBasis: 'total',
      expectedLocked: true,
    },
    {
      slug: 'cable-row',
      name: 'Cable Row',
      modality: 'cable',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'plie-dumbbell-squat',
      name: 'Plie Dumbbell Squat',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'dumbbell-goblet-squat',
      name: 'Dumbbell Goblet Squat',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'dumbbell-pullover',
      name: 'Dumbbell Pullover',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'push-up',
      name: 'Push-Up',
      modality: 'floor',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'leg-press',
      name: 'Leg Press',
      modality: 'machine',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'kettlebell-halo',
      name: 'Kettlebell Halo',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'kettlebell-swing',
      name: 'Kettlebell Swing',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'kettlebell-windmill',
      name: 'Kettlebell Windmill',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
    {
      slug: 'kettlebell-turkish-get-up',
      name: 'Kettlebell Turkish Get-Up',
      modality: 'dumbbell',
      expectedBasis: 'total',
      expectedLocked: false,
    },
  ];

  it('derives default load basis and barbell lock across modalities', () => {
    const rendered: string[][] = [];

    for (const c of cases) {
      const basis = defaultLoadBasis({
        slug: c.slug,
        name: c.name,
        modality: c.modality,
      });
      const locked = isLoadBasisLocked(c.modality);

      expect(basis).toBe(c.expectedBasis);
      expect(locked).toBe(c.expectedLocked);

      rendered.push([c.slug, c.modality, basis, locked ? 'locked' : 'editable']);
    }

    console.log(
      formatTable(
        'Table 1: Load basis defaults and barbell lock',
        ['slug', 'modality', 'defaultBasis', 'lock'],
        rendered,
      ),
    );
  });

  it('exposes exact SIDES_TAGS and SINGLE_IMPLEMENT_DUMBBELL_SLUGS constants', () => {
    expect(SIDES_TAGS).toEqual(['per-side', 'per-arm', 'per-leg']);
    expect(SINGLE_IMPLEMENT_DUMBBELL_SLUGS).toEqual([
      'dumbbell-goblet-squat',
      'dumbbell-pullover',
      'plie-dumbbell-squat',
    ]);
  });
});

describe('loadBasis - legacy tag mapping', () => {
  const cases: ReadonlyArray<{
    tags: ReadonlyArray<string> | null | undefined;
    expectedLabel: string | null;
    expectedBasis: LoadBasis;
  }> = [
    {
      tags: ['dual-pulley', 'station-2', 'per-arm'],
      expectedLabel: 'dual pulley, station 2',
      expectedBasis: 'per-side',
    },
    {
      tags: ['seated', 'v-grip', 'neutral'],
      expectedLabel: 'seated, neutral, v grip',
      expectedBasis: 'total',
    },
    {
      tags: ['neutral', 'v-grip', 'seated'],
      expectedLabel: 'seated, neutral, v grip',
      expectedBasis: 'total',
    },
    {
      tags: ['dumbbell', 'per-leg'],
      expectedLabel: 'dumbbell',
      expectedBasis: 'per-side',
    },
    {
      tags: ['station-10', 'zebra', 'alpha', 'single-pulley', 'rope'],
      expectedLabel: 'rope, single pulley, station 10, alpha, zebra',
      expectedBasis: 'total',
    },
    {
      tags: ['per-side'],
      expectedLabel: null,
      expectedBasis: 'per-side',
    },
    {
      tags: [],
      expectedLabel: null,
      expectedBasis: 'total',
    },
    {
      tags: null,
      expectedLabel: null,
      expectedBasis: 'total',
    },
  ];

  it('maps legacy tag arrays into ordered setup labels and load basis', () => {
    const rendered: string[][] = [];

    for (const c of cases) {
      const label = legacySetupFromTags(c.tags);
      const basis = legacyBasisFromTags(c.tags);

      expect(label).toBe(c.expectedLabel);
      expect(basis).toBe(c.expectedBasis);

      rendered.push([
        c.tags == null ? String(c.tags) : `[${c.tags.join(', ')}]`,
        label ?? '(null)',
        basis,
      ]);
    }

    console.log(
      formatTable(
        'Table 2: Legacy tag mapping',
        ['legacy tags', 'setupLabel', 'loadBasis'],
        rendered,
      ),
    );
  });
});

describe('loadBasis - conversions and normalization', () => {
  it('converts weights and steps between total and per-side', () => {
    const fiveLbKg = 5 * KG_PER_LB;
    const tenLbKg = 10 * KG_PER_LB;

    const totalToPerSide = convertLoadForBasis(60, 'total', 'per-side');
    const perSideToTotal = convertLoadForBasis(30, 'per-side', 'total');
    const sameBasis = convertLoadForBasis(22.5, 'total', 'total');
    const roundedConversion = convertLoadForBasis(22.55, 'total', 'per-side');
    const kgStepTotal = stepInTotalKg(2.5, 'per-side');
    const kgStepTotalPlain = stepInTotalKg(2.5, 'total');
    const lbStepTotal = stepInTotalKg(fiveLbKg, 'per-side');

    expect(totalToPerSide).toBe(30);
    expect(perSideToTotal).toBe(60);
    expect(sameBasis).toBe(22.5);
    expect(roundedConversion).toBe(11.28);
    expect(totalLoadKg(30, 'per-side')).toBe(60);
    expect(totalLoadKg(60, 'total')).toBe(60);
    expect(fromTotalLoadKg(60, 'per-side')).toBe(30);
    expect(fromTotalLoadKg(60, 'total')).toBe(60);
    expect(kgStepTotal).toBe(5);
    expect(kgStepTotalPlain).toBe(2.5);
    expect(lbStepTotal).toBeCloseTo(tenLbKg, 8);

    console.log(
      formatTable(
        'Table 3: Load basis conversions',
        ['operation', 'input', 'output'],
        [
          ['convertLoadForBasis(total -> per-side)', '60', String(totalToPerSide)],
          ['convertLoadForBasis(per-side -> total)', '30', String(perSideToTotal)],
          ['convertLoadForBasis(total -> per-side, round2)', '22.55', String(roundedConversion)],
          ['totalLoadKg(per-side)', '30 kg', `${totalLoadKg(30, 'per-side')} kg`],
          ['fromTotalLoadKg(per-side)', '60 kg', `${fromTotalLoadKg(60, 'per-side')} kg`],
          ['stepInTotalKg(per-side, kg)', '2.5 kg', `${kgStepTotal} kg`],
          ['stepInTotalKg(per-side, 5 lb in kg)', `${fiveLbKg.toFixed(6)} kg`, `${lbStepTotal.toFixed(6)} kg (10 lb)`],
        ],
      ),
    );
  });

  it('normalizes loadBasis, setupLabel, and setupKey strictly', () => {
    expect(normalizeLoadBasis('per-side')).toBe('per-side');
    expect(normalizeLoadBasis('total')).toBe('total');
    expect(normalizeLoadBasis('PER-SIDE')).toBe('total');
    expect(normalizeLoadBasis(null)).toBe('total');
    expect(normalizeLoadBasis(undefined)).toBe('total');
    expect(normalizeLoadBasis(123)).toBe('total');

    expect(normalizeSetupLabel('  Dual   Pulley  ')).toBe('Dual Pulley');
    expect(normalizeSetupLabel('   ')).toBeNull();
    expect(normalizeSetupLabel('')).toBeNull();
    expect(normalizeSetupLabel(null)).toBeNull();
    expect(normalizeSetupLabel(undefined)).toBeNull();

    const longLabel = 'a'.repeat(60);
    expect(normalizeSetupLabel(longLabel)).toHaveLength(48);

    expect(setupKey('  Lat Pulldown ', '  Dual   Pulley ')).toBe('lat pulldown|dual pulley');
    expect(setupKey('Lat Pulldown', null)).toBe('lat pulldown|');
    expect(setupKey('Lat Pulldown', '   ')).toBe('lat pulldown|');
  });
});
