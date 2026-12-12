// __tests__/components/StationLines.test.tsx
// Tests for StationLines (renders buildStationCopy verbatim, setup press
// callback, plain setup) and NEXT-line copy integration.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import * as RN from 'react-native';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { StationLines } from '../../components/composed';
import {
  COPY_MULTIPLY,
  COPY_RANGE_DASH,
  buildStationCopy,
  derivePlan,
  derivePlanWithCurrentBlock,
  type PlanSession,
} from '../../services';
import {
  fromDisplayWeight,
  joinFacts,
  roundDisplayWeight,
  toDisplayWeight,
  weightStep,
} from '../../utils';
import { theme } from '../../constants';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

/** Read flattened RN style passed to a mocked host element in jsdom. */
function flattenedStyle(el: Element | null): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  const raw = (el as unknown as Record<string, { style?: unknown }>)[key]?.style;
  const out: Record<string, unknown> = {};
  const visit = (s: unknown) => {
    if (!s) return;
    if (Array.isArray(s)) {
      s.forEach(visit);
    } else if (typeof s === 'object') {
      Object.assign(out, s);
    }
  };
  visit(raw);
  return out;
}

const NOW_MS = Date.parse('2026-12-12T12:00:00.000Z');
const TWO_DAYS_AGO = '2026-12-10T12:00:00.000Z';

describe('StationLines', () => {
  const X = COPY_MULTIPLY;
  const R = COPY_RANGE_DASH;

  it('prints setup row and Last time beside Today columns for a moving plan and fires onPressSetup', () => {
    const stepKg = fromDisplayWeight(weightStep('lb'), 'lb');
    const history: PlanSession[] = [
      {
        startedAt: TWO_DAYS_AGO,
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            rating: 'light',
            sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
          },
        ],
      },
    ];
    const plan = derivePlan({
      sessions: history,
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      stepKg,
    });
    const copy = buildStationCopy({
      setupLabel: 'dual pulley',
      last: plan.last
        ? {
            weightDisplay: String(roundDisplayWeight(toDisplayWeight(plan.last.weightKg ?? 0, 'lb'))),
            reps: plan.last.reps,
            range: plan.last.range,
            rating: plan.last.rating,
            at: plan.last.at,
          }
        : null,
      today: {
        weightDisplay:
          plan.today.weightKg == null
            ? null
            : String(roundDisplayWeight(toDisplayWeight(plan.today.weightKg, 'lb'))),
        range: plan.today.range,
        reason: plan.today.reason,
        prevRange: plan.today.prevRange,
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
    });

    const onPressSetup = vi.fn();
    const { getByText, container } = render(
      <Wrap>
        <StationLines
          copy={copy}
          setupLabel="dual pulley"
          onPressSetup={onPressSetup}
          testID="lines"
        />
      </Wrap>,
    );

    const setupBtn = container.querySelector('[testid="lines-setup"]');
    expect(setupBtn?.textContent).toBe('Setup: dual pulley ›');
    const lastCol = container.querySelector('[testid="lines-last"]');
    expect(lastCol?.textContent).toContain('Last time');
    expect(getByText(`300 ${X} 10`)).toBeTruthy();
    expect(lastCol?.textContent).toContain(joinFacts(['Too light', '2d ago']));
    expect(getByText('Today')).toBeTruthy();
    expect(getByText(`300 ${X} 10${R}12`)).toBeTruthy();
    const reasonEl = getByText('Reps climb');
    expect(reasonEl).toBeTruthy();
    expect(flattenedStyle(reasonEl).color).toBe(theme.colors.light.brandText);

    fireEvent.click(setupBtn!);
    expect(onPressSetup).toHaveBeenCalledTimes(1);
  });

  it('renders Add a setup on a plain setup and No history yet (no note) on first time', () => {
    const copy = buildStationCopy({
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
      loadBasis: 'total',
      nowMs: NOW_MS,
    });

    const onPressSetup = vi.fn();
    const { getByText, container } = render(
      <Wrap>
        <StationLines
          copy={copy}
          setupLabel={null}
          onPressSetup={onPressSetup}
          testID="plain"
        />
      </Wrap>,
    );

    expect(getByText('Add a setup ›')).toBeTruthy();
    expect(getByText('No history yet')).toBeTruthy();
    expect(getByText(`${X} 8${R}10`)).toBeTruthy();
    const reasonEl = getByText('First time');
    expect(reasonEl).toBeTruthy();
    expect(flattenedStyle(reasonEl).color).toBe(theme.colors.light.textSecondary);
    // Last column renders label + "No history yet" only (2 Text nodes, no note).
    const lastCol = container.querySelector('[testid="plain-last"]');
    expect(lastCol?.children.length).toBe(2);
  });

  it('renders holding reason in textSecondary and deload reason in brandText', () => {
    const holdingCopy = buildStationCopy({
      setupLabel: 'dual pulley',
      last: {
        weightDisplay: '37.5',
        reps: 10,
        range: [8, 10],
        rating: 'right',
        at: '2026-12-12T10:00:00.000Z',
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
      nowMs: NOW_MS,
    });

    const { getByText, container, rerender } = render(
      <Wrap>
        <StationLines
          copy={holdingCopy}
          setupLabel="dual pulley"
          onPressSetup={() => {}}
          testID="hold"
        />
      </Wrap>,
    );

    expect(getByText(`37.5 ${X} 10`)).toBeTruthy();
    expect(container.querySelector('[testid="hold-last"]')?.textContent).toContain(
      joinFacts(['Just right', 'today']),
    );
    expect(getByText(`37.5 ${X} 8${R}10`)).toBeTruthy();
    expect(flattenedStyle(getByText('Holding')).color).toBe(
      theme.colors.light.textSecondary,
    );

    const deloadCopy = buildStationCopy({
      setupLabel: 'dual pulley',
      last: {
        weightDisplay: '37.5',
        reps: 10,
        range: [8, 10],
        rating: 'right',
        at: '2026-12-12T10:00:00.000Z',
      },
      today: {
        weightDisplay: '37.5',
        range: [8, 10],
        reason: 'deload',
        prevRange: null,
      },
      stepDisplay: '2.5',
      unit: 'kg',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
    });

    rerender(
      <Wrap>
        <StationLines
          copy={deloadCopy}
          setupLabel="dual pulley"
          onPressSetup={() => {}}
          testID="deload"
        />
      </Wrap>,
    );

    expect(getByText(`37.5 ${X} 8`)).toBeTruthy();
    expect(flattenedStyle(getByText('Deload')).color).toBe(
      theme.colors.light.brandText,
    );
  });

  it('keeps both columns side by side at every width, with 10px gap under 390 wide', () => {
    const copy = buildStationCopy({
      setupLabel: 'dual pulley',
      last: {
        weightDisplay: '215',
        reps: 15,
        range: [12, 15],
        rating: 'light',
        at: TWO_DAYS_AGO,
      },
      today: {
        weightDisplay: '215',
        range: [15, 20],
        reason: 'reps_climbed',
        prevRange: [12, 15],
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
    });

    const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    try {
      const { container, rerender } = render(
        <Wrap>
          <StationLines
            copy={copy}
            setupLabel="dual pulley"
            onPressSetup={() => {}}
            testID="narrow"
          />
        </Wrap>,
      );

      const narrowCols = flattenedStyle(
        container.querySelector('[testid="narrow-columns"]'),
      );
      expect(narrowCols.flexDirection).toBe('row');
      expect(narrowCols.gap).toBe(10);

      spy.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
      rerender(
        <Wrap>
          <StationLines
            copy={copy}
            setupLabel="dual pulley"
            onPressSetup={() => {}}
            testID="narrow"
          />
        </Wrap>,
      );

      const regularCols = flattenedStyle(
        container.querySelector('[testid="narrow-columns"]'),
      );
      expect(regularCols.flexDirection).toBe('row');
      expect(regularCols.gap).toBe(14);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('derivePlanWithCurrentBlock + buildStationCopy (D3 NEXT line)', () => {
  const stepKg = fromDisplayWeight(5, 'lb');

  it('produces exact NEXT copy for light and heavy verdicts without mutating history', () => {
    const prior: PlanSession[] = [
      {
        startedAt: TWO_DAYS_AGO,
        exercises: [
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
        ],
      },
    ];

    const planAfterSecondLight = derivePlanWithCurrentBlock({
      sessions: prior,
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
    expect(prior).toHaveLength(1);
    expect(planAfterSecondLight.today.reason).toBe('reps_climbed');
    expect(planAfterSecondLight.today.range).toEqual([12, 15]);

    const planAfterHeavy = derivePlanWithCurrentBlock({
      sessions: prior,
      currentBlock: {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'single pulley',
        loadBasis: 'total',
        rating: 'heavy',
        sets: [{ weight: fromDisplayWeight(120, 'lb'), reps: 8 }],
      },
      exerciseName: 'Lat Pulldown',
      setupLabel: 'single pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      stepKg,
    });
    expect(planAfterHeavy.today.reason).toBe('weight_down');
    expect(roundDisplayWeight(toDisplayWeight(planAfterHeavy.today.weightKg ?? 0, 'lb'))).toBe(115);

    const nextLightCopy = buildStationCopy({
      setupLabel: 'dual pulley',
      last: null,
      today: {
        weightDisplay: String(
          roundDisplayWeight(toDisplayWeight(planAfterSecondLight.today.weightKg ?? 0, 'lb')),
        ),
        range: planAfterSecondLight.today.range,
        reason: planAfterSecondLight.today.reason,
        prevRange: planAfterSecondLight.today.prevRange,
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
      planPrefix: 'NEXT TIME',
    });
    expect(nextLightCopy.planLine).toBe('NEXT TIME 300×12–15, REPS UP (WAS 10–12)');

    const nextCopy = buildStationCopy({
      setupLabel: 'single pulley',
      last: null,
      today: {
        weightDisplay: String(roundDisplayWeight(toDisplayWeight(planAfterHeavy.today.weightKg ?? 0, 'lb'))),
        range: planAfterHeavy.today.range,
        reason: planAfterHeavy.today.reason,
        prevRange: planAfterHeavy.today.prevRange,
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
      planPrefix: 'NEXT TIME',
    });
    expect(nextCopy.planLine).toBe('NEXT TIME 115×8–10, WEIGHT DOWN (-5 LB)');
  });
});
