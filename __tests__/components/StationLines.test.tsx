// __tests__/components/StationLines.test.tsx
// Tests for StationLines (renders buildStationCopy verbatim, setup press
// callback, plain setup) and NEXT-line copy integration.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { StationLines } from '../../components/composed';
import {
  buildStationCopy,
  derivePlan,
  derivePlanWithCurrentBlock,
  type PlanSession,
} from '../../services';
import { fromDisplayWeight, roundDisplayWeight, toDisplayWeight, weightStep } from '../../utils';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

const NOW_MS = Date.parse('2026-12-12T12:00:00.000Z');
const TWO_DAYS_AGO = '2026-12-10T12:00:00.000Z';

describe('StationLines', () => {
  it('prints SETUP, PLAN and LAST strings verbatim and fires onPressSetup', () => {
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
    expect(setupBtn?.textContent).toBe('SETUP: dual pulley');
    expect(getByText('PLAN 300×10–12, REPS UP (WAS 8–10)')).toBeTruthy();
    expect(getByText('LAST 300×10 (8–10), + LIGHT, 2D AGO')).toBeTruthy();

    fireEvent.click(setupBtn!);
    expect(onPressSetup).toHaveBeenCalledTimes(1);
  });

  it('renders + SETUP on a plain setup and omits LAST on first time', () => {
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

    expect(getByText('+ SETUP')).toBeTruthy();
    expect(getByText('PLAN 3×8–10, FIRST TIME')).toBeTruthy();
    expect(container.querySelector('[testid="plain-last"]')).toBeNull();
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
