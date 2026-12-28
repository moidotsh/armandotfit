// __tests__/app/exerciseDetailUnits.test.tsx
// 19-units-views: the exercise page (app/exercise-detail.tsx) leads with
// the figure on the equipment. For a kilogram lifter whose setup was typed
// in pounds the last-time line reads `28 x 12 lb` and its caption reads
// `lb per hand`; every trajectory session line reads that lift's own
// figure with `lb`; the estimated one-rep max summary and WEEKLY WORK stay
// in kilograms (D3). When the setup's unit is the lifter's, no unit word
// is printed (D1). A setup whose rows were typed in two units shows each
// row in that row's unit (D4).

import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import {
  useNetworkStore,
  useProgramOverrideStore,
  useSplitPreferenceStore,
  useWorkoutStore,
} from '../../stores';
import { COPY_MULTIPLY } from '../../services';
import { fromDisplayWeight } from '../../utils';
import ExerciseDetailScreen from '../../app/exercise-detail';
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';

function makeProfile(weightUnit: WeightUnit): Profile {
  return {
    id: 'user-1',
    displayName: 'Lifter',
    restDays: [],
    dynamicRestDays: 0,
    daysOff: [],
    weightUnit,
    programPreference: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeQueryClient(weightUnit: WeightUnit, history: SessionWithDetails[]) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.profile.current(), makeProfile(weightUnit));
  qc.setQueryData(queryKeys.workouts.history(), history);
  return qc;
}

/** One "incline bench" Dumbbell Curl block, per hand, typed in `loadUnit`
 *  (null = saved before the unit was carried). */
function makeSession(args: {
  id: string;
  startedAt: string;
  weight: number;
  reps: number;
  loadUnit: WeightUnit | null;
}): SessionWithDetails {
  const rowId = `row-${args.id}`;
  return {
    id: args.id,
    userId: 'user-1',
    startedAt: args.startedAt,
    note: null,
    splitDay: 2,
    exercises: [
      {
        id: rowId,
        sessionId: args.id,
        exerciseId: 'dumbbell-curl',
        exerciseName: 'Dumbbell Curl',
        position: 1,
        tags: [],
        setupLabel: 'incline bench',
        loadBasis: 'per-side',
        loadUnit: args.loadUnit,
        eachSide: null,
        note: null,
        rating: 'right',
        sets: Array.from({ length: 2 }, (_, idx) => ({
          id: `${rowId}-set-${idx + 1}`,
          loggedExerciseId: rowId,
          position: idx + 1,
          reps: args.reps,
          weight:
            args.loadUnit == null ? args.weight : fromDisplayWeight(args.weight, args.loadUnit),
          note: null,
        })),
      },
    ],
    cardio: [],
  };
}

/** Two pound sessions, oldest first: 25 x 10 then 28 x 12 per hand. */
function poundHistory(loadUnit: WeightUnit | null): SessionWithDetails[] {
  return [
    makeSession({ id: 's-1', startedAt: '2026-12-03T18:00:00.000Z', weight: 25, reps: 10, loadUnit }),
    makeSession({ id: 's-2', startedAt: '2026-12-10T18:00:00.000Z', weight: 28, reps: 12, loadUnit }),
  ];
}

function renderExerciseDetail(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <ExerciseDetailScreen />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function byTestId(root: ParentNode, id: string): Element | null {
  return root.querySelector(`[testid="${id}"]`);
}

function trajectoryLineTexts(root: ParentNode): string[] {
  return Array.from(root.querySelectorAll('[testid^="entry-trajectory-line-"]')).map(
    (el) => el.textContent ?? '',
  );
}

async function renderReady(qc: QueryClient) {
  const view = renderExerciseDetail(qc);
  await waitFor(() => {
    expect(byTestId(view.container, 'entry-trajectory')).toBeTruthy();
  });
  return view;
}

describe('ExerciseDetailScreen leads with the setup unit (19-units-views)', () => {
  beforeEach(() => {
    vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'dumbbell-curl' });
    useNetworkStore.getState().setOnline();
    useWorkoutStore.getState().resetSession();
    useProgramOverrideStore.setState({ overrides: {} });
    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'am',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });
  });

  afterEach(() => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    useWorkoutStore.getState().resetSession();
  });

  it('reads the pound figures with lb for a kilogram lifter while the summary and weekly work stay in kilograms', async () => {
    const { container } = await renderReady(
      makeQueryClient('kg', poundHistory('lb')),
    );

    // The last-time line and its caption.
    expect(byTestId(container, 'entry-last-line')?.textContent).toContain(
      `28 ${COPY_MULTIPLY} 12 lb`,
    );
    expect(byTestId(container, 'entry-last-line')?.textContent).toContain('Dec 10');
    const caption = byTestId(container, 'entry-last-caption')?.textContent ?? '';
    expect(caption).toContain('incline bench');
    expect(caption).toContain('lb per hand');
    expect(caption).not.toContain('kg per hand');

    // Every session line: that lift's own pound figure, named (newest first).
    const lines = trajectoryLineTexts(container);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Dec 10');
    expect(lines[0]).toContain(`28 ${COPY_MULTIPLY} 12 lb`);
    expect(lines[1]).toContain('Dec 3');
    expect(lines[1]).toContain(`25 ${COPY_MULTIPLY} 10 lb`);

    // The estimated one-rep max summary speaks kilograms, never pounds.
    const trend = byTestId(container, 'entry-trend');
    expect(trend?.textContent).toMatch(/^Est\. 1RM .+ kg/);
    expect(trend?.textContent).not.toContain(' lb');

    // WEEKLY WORK is a sum: kilograms.
    const weekRows = container.querySelectorAll('[testid^="entry-volume-line-"]');
    expect(weekRows.length).toBe(2);
    for (const row of Array.from(weekRows)) {
      expect(row.getAttribute('aria-label')).toMatch(/: \d[\d,]* kg$/);
      expect(row.textContent).not.toContain('lb');
    }
  });

  it('prints no unit word when the setup unit is the lifter unit (control)', async () => {
    const kg = await renderReady(
      makeQueryClient('kg', poundHistory('kg')),
    );
    expect(byTestId(kg.container, 'entry-last-line')?.textContent).toContain(
      `28 ${COPY_MULTIPLY} 12`,
    );
    expect(byTestId(kg.container, 'entry-last-line')?.textContent).not.toContain(' lb');
    expect(byTestId(kg.container, 'entry-last-caption')?.textContent).toContain('kg per hand');
    for (const line of trajectoryLineTexts(kg.container)) {
      expect(line).not.toContain(' kg');
      expect(line).not.toContain(' lb');
    }
    kg.unmount();

    const lb = await renderReady(
      makeQueryClient('lb', poundHistory('lb')),
    );
    expect(byTestId(lb.container, 'entry-last-line')?.textContent).toContain(
      `28 ${COPY_MULTIPLY} 12`,
    );
    expect(byTestId(lb.container, 'entry-last-line')?.textContent).not.toContain(' lb');
    expect(byTestId(lb.container, 'entry-last-caption')?.textContent).toContain('lb per hand');
    for (const line of trajectoryLineTexts(lb.container)) {
      expect(line).not.toContain(' lb');
    }
  });

  it('shows each row in its own unit when a setup was typed in two units', async () => {
    const history = [
      makeSession({ id: 's-1', startedAt: '2026-12-03T18:00:00.000Z', weight: 12.5, reps: 10, loadUnit: 'kg' }),
      makeSession({ id: 's-2', startedAt: '2026-12-10T18:00:00.000Z', weight: 28, reps: 12, loadUnit: 'lb' }),
    ];
    const { container } = await renderReady(makeQueryClient('kg', history));

    const lines = trajectoryLineTexts(container);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(`28 ${COPY_MULTIPLY} 12 lb`);
    expect(lines[1]).toContain(`12.5 ${COPY_MULTIPLY} 10`);
    expect(lines[1]).not.toContain('kg');
    expect(lines[1]).not.toContain(' lb');
    expect(byTestId(container, 'entry-last-line')?.textContent).toContain(`28 ${COPY_MULTIPLY} 12 lb`);
  });

  it('reads a row saved before the unit was carried in the lifter unit, naming nothing', async () => {
    const { container } = await renderReady(
      makeQueryClient('kg', [
        makeSession({ id: 's-1', startedAt: '2026-12-03T18:00:00.000Z', weight: 12.5, reps: 10, loadUnit: null }),
        makeSession({ id: 's-2', startedAt: '2026-12-10T18:00:00.000Z', weight: 14, reps: 12, loadUnit: null }),
      ]),
    );
    expect(byTestId(container, 'entry-last-line')?.textContent).toContain(`14 ${COPY_MULTIPLY} 12`);
    expect(byTestId(container, 'entry-last-caption')?.textContent).toContain('kg per hand');
    for (const line of trajectoryLineTexts(container)) {
      expect(line).not.toContain('kg');
      expect(line).not.toContain(' lb');
    }
  });
});
