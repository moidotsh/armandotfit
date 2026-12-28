// __tests__/app/homeRowUnit.test.tsx
// 19-units-views: Home's plan row (app/index.tsx) leads with the figure on
// the equipment. A kilogram lifter whose setup was typed in pounds reads
// `300 x 10-12 lb` (the app's own marks, the unit word after the figure,
// one space, D2); when the setup's unit is the lifter's the row is exactly
// as it was (D1). The per-side caption and the reason words speak the
// setup's unit too, as the station does.

import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import {
  useAuthStore,
  useDeloadStore,
  useProgramOverrideStore,
  useSplitPreferenceStore,
  useWorkoutStore,
} from '../../stores';
import { COPY_MULTIPLY, COPY_RANGE_DASH } from '../../services';
import { fromDisplayWeight } from '../../utils';
import HomeScreen from '../../app/index';
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';

const LAT_SETUP = 'underhand, lat bar, dual pulley';

function makeProfile(weightUnit: WeightUnit): Profile {
  return {
    id: 'u1',
    displayName: 'Lifter',
    restDays: [],
    dynamicRestDays: 0,
    daysOff: [],
    weightUnit,
    programPreference: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeQueryClient(opts: { weightUnit: WeightUnit; history: SessionWithDetails[] }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  qc.setQueryData(queryKeys.profile.current(), makeProfile(opts.weightUnit));
  qc.setQueryData(queryKeys.workouts.history(), opts.history);
  return qc;
}

function renderHome(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <HomeScreen />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** Day 2 PM history: one rated light Lat Pulldown (total) and one rated
 *  light Dumbbell Curl (per-side), each typed in `rowUnit` at the display
 *  figures given in that unit. */
function makeDay2History(opts: {
  rowUnit: WeightUnit;
  latWeight: number;
  curlWeight: number;
}): SessionWithDetails[] {
  return [
    {
      id: 'sess-day1-prev',
      userId: 'u1',
      startedAt: '2026-12-11T15:00:00.000Z',
      note: null,
      splitDay: 1,
      exercises: [],
      cardio: [],
    },
    {
      id: 'sess-day2-prev',
      userId: 'u1',
      startedAt: '2026-12-08T18:00:00.000Z',
      note: null,
      splitDay: 2,
      exercises: [
        {
          id: 'ex-lat',
          sessionId: 'sess-day2-prev',
          exerciseId: 'lat-pulldown',
          exerciseName: 'Lat Pulldown',
          position: 1,
          tags: [],
          setupLabel: LAT_SETUP,
          loadBasis: 'total',
          loadUnit: opts.rowUnit,
          eachSide: null,
          note: null,
          rating: 'light',
          sets: [
            {
              id: 'set-lat-1',
              loggedExerciseId: 'ex-lat',
              position: 1,
              reps: 10,
              weight: fromDisplayWeight(opts.latWeight, opts.rowUnit),
              note: null,
            },
          ],
        },
        {
          id: 'ex-curl',
          sessionId: 'sess-day2-prev',
          exerciseId: 'dumbbell-curl',
          exerciseName: 'Dumbbell Curl',
          position: 2,
          tags: [],
          setupLabel: '',
          loadBasis: 'per-side',
          loadUnit: opts.rowUnit,
          eachSide: null,
          note: null,
          rating: 'light',
          sets: [
            {
              id: 'set-curl-1',
              loggedExerciseId: 'ex-curl',
              position: 1,
              reps: 10,
              weight: fromDisplayWeight(opts.curlWeight, opts.rowUnit),
              note: null,
            },
          ],
        },
      ],
      cardio: [],
    },
  ];
}

describe('HomeScreen plan row leads with the setup unit (19-units-views)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useAuthStore.getState().reset();
    useWorkoutStore.getState().resetSession();
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'pm',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('prints 300 x 10-12 lb for a kilogram lifter whose setup is typed in pounds', () => {
    // Saturday 12 Dec 2026, 18:00 local -> PM window, Day 2.
    vi.setSystemTime(new Date(2026, 11, 12, 18, 0, 0));
    const qc = makeQueryClient({
      weightUnit: 'kg',
      history: makeDay2History({ rowUnit: 'lb', latWeight: 300, curlWeight: 28 }),
    });

    const { container } = renderHome(qc);
    const range = `10${COPY_RANGE_DASH}12`;

    // The total-load row: the pound figure, the app's marks, the unit word.
    expect(container.querySelector('[testid="home-board-row-0"]')?.textContent).toContain(
      'Lat Pulldown',
    );
    expect(container.querySelector('[testid="home-board-figure-0"]')?.textContent).toBe(
      `300 ${COPY_MULTIPLY} ${range} lb`,
    );
    expect(container.querySelector('[testid="home-board-basis-0"]')).toBeNull();
    expect(container.querySelector('[testid="home-board-row-0"]')?.getAttribute('aria-label')).toBe(
      `Lat Pulldown, ${LAT_SETUP}, 300 ${COPY_MULTIPLY} ${range} lb, Reps climb`,
    );

    // The per-side row: its figure and its caption both speak pounds.
    expect(container.querySelector('[testid="home-board-figure-2"]')?.textContent).toBe(
      `28 ${COPY_MULTIPLY} ${range} lb`,
    );
    expect(container.querySelector('[testid="home-board-basis-2"]')?.textContent).toBe(
      'lb per hand',
    );
    expect(container.querySelector('[testid="home-board-meta-2"]')?.textContent).toBe(
      'Reps climb',
    );
  });

  it('prints the row exactly as before when the setup unit is the lifter unit (control)', () => {
    vi.setSystemTime(new Date(2026, 11, 12, 18, 0, 0));
    const range = `10${COPY_RANGE_DASH}12`;

    // Kilogram lifter, setup typed in kilograms.
    const kg = renderHome(
      makeQueryClient({
        weightUnit: 'kg',
        history: makeDay2History({ rowUnit: 'kg', latWeight: 100, curlWeight: 14 }),
      }),
    );
    expect(kg.container.querySelector('[testid="home-board-figure-0"]')?.textContent).toBe(
      `100 ${COPY_MULTIPLY} ${range}`,
    );
    expect(kg.container.querySelector('[testid="home-board-figure-2"]')?.textContent).toBe(
      `14 ${COPY_MULTIPLY} ${range}`,
    );
    expect(kg.container.querySelector('[testid="home-board-basis-2"]')?.textContent).toBe(
      'kg per hand',
    );
    expect(
      kg.container.querySelector('[testid="home-board-row-0"]')?.getAttribute('aria-label'),
    ).toBe(`Lat Pulldown, ${LAT_SETUP}, 100 ${COPY_MULTIPLY} ${range}, Reps climb`);
    kg.unmount();

    // Pound lifter, setup typed in pounds: no unit word anywhere new.
    const lb = renderHome(
      makeQueryClient({
        weightUnit: 'lb',
        history: makeDay2History({ rowUnit: 'lb', latWeight: 300, curlWeight: 28 }),
      }),
    );
    expect(lb.container.querySelector('[testid="home-board-figure-0"]')?.textContent).toBe(
      `300 ${COPY_MULTIPLY} ${range}`,
    );
    expect(lb.container.querySelector('[testid="home-board-figure-2"]')?.textContent).toBe(
      `28 ${COPY_MULTIPLY} ${range}`,
    );
    expect(lb.container.querySelector('[testid="home-board-basis-2"]')?.textContent).toBe(
      'lb per hand',
    );
  });

  it('names no unit on a first-time row (the range alone) and on a row saved before the unit was carried', () => {
    vi.setSystemTime(new Date(2026, 11, 12, 10, 0, 0));
    // AM window, Day 1 after a Day 4 session: every slot is first time.
    const qc = makeQueryClient({
      weightUnit: 'kg',
      history: [
        {
          id: 'sess-day4-prev',
          userId: 'u1',
          startedAt: '2026-12-11T15:00:00.000Z',
          note: null,
          splitDay: 4,
          exercises: [],
          cardio: [],
        },
      ],
    });
    const first = renderHome(qc);
    expect(first.container.querySelector('[testid="home-board-figure-0"]')?.textContent).toBe(
      `8${COPY_RANGE_DASH}10`,
    );
    first.unmount();

    // A kilogram lifter with a row that carries no unit (loadUnit null):
    // the station reads in the lifter's unit, so the row names nothing.
    vi.setSystemTime(new Date(2026, 11, 12, 18, 0, 0));
    const legacy = makeDay2History({ rowUnit: 'kg', latWeight: 100, curlWeight: 14 });
    for (const session of legacy) {
      for (const ex of session.exercises) ex.loadUnit = null;
    }
    const nullUnit = renderHome(makeQueryClient({ weightUnit: 'kg', history: legacy }));
    expect(nullUnit.container.querySelector('[testid="home-board-figure-0"]')?.textContent).toBe(
      `100 ${COPY_MULTIPLY} 10${COPY_RANGE_DASH}12`,
    );
  });

  it('the Program jump row opens /program with no query string (never the press event)', () => {
    vi.setSystemTime(new Date(2026, 11, 12, 18, 0, 0));
    vi.mocked(router.push).mockClear();
    const qc = makeQueryClient({
      weightUnit: 'kg',
      history: makeDay2History({ rowUnit: 'lb', latWeight: 300, curlWeight: 28 }),
    });
    const { container } = renderHome(qc);
    const row = container.querySelector('[testid="home-index-program"]');
    expect(row).toBeTruthy();
    fireEvent.click(row!);
    const calls = vi.mocked(router.push).mock.calls.map((c) => String(c[0]));
    expect(calls).toContain('/program');
    expect(calls.some((u) => u.includes('[object'))).toBe(false);
  });
});
