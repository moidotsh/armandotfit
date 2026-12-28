// __tests__/app/homeSetupLine.test.tsx
// Pins Home's station rows (app/index.tsx) for setup visibility and per-side
// load-basis captions:
//   1. A row of a lift with a named setup prints that name visibly.
//   2. A row of a per-side lift prints its load-basis caption (`lb per hand`
//      or `kg per hand` — never "per side", d23) under the figure, keeping
//      the figure digits-only.
//   3. A row of a lift with no setup prints no setup line.
//   4. A long setup name wraps freely while the figure stays whole.

import React from 'react';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ToastProvider } from '../../context';
import { theme } from '../../constants';
import { queryKeys } from '../../lib/react-query';
import {
  useAuthStore,
  useDeloadStore,
  useProgramOverrideStore,
  useSplitPreferenceStore,
  useWorkoutStore,
} from '../../stores';
import { fromDisplayWeight } from '../../utils';
import HomeScreen from '../../app/index';
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';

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

function makeQueryClient(opts: {
  weightUnit?: WeightUnit;
  history?: SessionWithDetails[];
}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  qc.setQueryData(queryKeys.profile.current(), makeProfile(opts.weightUnit ?? 'lb'));
  qc.setQueryData(queryKeys.workouts.history(), opts.history ?? []);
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

function flattenedStyle(el: Element | null | undefined): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  const raw = (el as unknown as Record<string, { style?: unknown }>)[key]?.style;
  const out: Record<string, unknown> = {};
  const visit = (item: unknown) => {
    if (!item) return;
    if (Array.isArray(item)) {
      for (const child of item) visit(child);
      return;
    }
    if (typeof item === 'object') {
      Object.assign(out, item);
    }
  };
  visit(raw);
  return out;
}

function makeDay2History(opts: {
  latSetup: string;
  latWeightDisplay: number;
  curlSetup: string | null;
  curlWeightDisplay: number;
  unit: WeightUnit;
}): SessionWithDetails[] {
  const latKg = fromDisplayWeight(opts.latWeightDisplay, opts.unit);
  const curlKg = fromDisplayWeight(opts.curlWeightDisplay, opts.unit);
  return [
    // Newest session is Day 1 yesterday -> Home suggests Day 2 today.
    {
      id: 'sess-day1-prev',
      userId: 'u1',
      startedAt: '2026-12-11T15:00:00.000Z',
      note: null,
      splitDay: 1,
      exercises: [],
      cardio: [],
    },
    // Prior Day 2 PM session with rated Lat Pulldown + Dumbbell Curl.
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
          setupLabel: opts.latSetup,
          loadBasis: 'total',
          loadUnit: null,
          eachSide: null,
          note: null,
          rating: 'light',
          sets: [
            {
              id: 'set-lat-1',
              loggedExerciseId: 'ex-lat',
              position: 1,
              reps: 10,
              weight: latKg,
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
          setupLabel: opts.curlSetup === null ? '' : opts.curlSetup,
          loadBasis: 'per-side',
          loadUnit: null,
          eachSide: null,
          note: null,
          rating: 'light',
          sets: [
            {
              id: 'set-curl-1',
              loggedExerciseId: 'ex-curl',
              position: 1,
              reps: 10,
              weight: curlKg,
              note: null,
            },
          ],
        },
      ],
      cardio: [],
    },
  ];
}

describe('HomeScreen station rows: setup name and per-side basis caption', () => {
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

  it('prints the setup name on a row of a lift with a named setup and keeps existing testIDs and a11y label', () => {
    // Saturday 12 Dec 2026, 18:00 local -> PM window, Day 2.
    vi.setSystemTime(new Date(2026, 11, 12, 18, 0, 0));
    const qc = makeQueryClient({
      weightUnit: 'lb',
      history: makeDay2History({
        latSetup: 'underhand, lat bar, dual pulley',
        latWeightDisplay: 300,
        curlSetup: 'seated, incline',
        curlWeightDisplay: 28,
        unit: 'lb',
      }),
    });

    const { container } = renderHome(qc);
    const light = theme.colors.light;

    const row0 = container.querySelector('[testid="home-board-row-0"]');
    const setup0 = container.querySelector('[testid="home-board-setup-0"]');
    const meta0 = container.querySelector('[testid="home-board-meta-0"]');
    const figure0 = container.querySelector('[testid="home-board-figure-0"]');
    const basis0 = container.querySelector('[testid="home-board-basis-0"]');

    expect(row0).not.toBeNull();
    expect(row0?.textContent).toContain('Lat Pulldown');
    expect(setup0?.textContent).toBe('underhand, lat bar, dual pulley');
    expect(flattenedStyle(setup0).color).toBe(light.textSecondary);
    expect(flattenedStyle(setup0).fontSize).toBe(theme.typography.mobileMeta.fontSize);
    expect(meta0?.textContent).toBe('Reps climb');
    expect(figure0?.textContent).toBe('300 × 10–12');
    // Total-load lift shows no per-side basis caption.
    expect(basis0).toBeNull();
    expect(row0?.getAttribute('aria-label')).toBe(
      'Lat Pulldown, underhand, lat bar, dual pulley, 300 × 10–12, Reps climb',
    );
  });

  it('prints the per-side load-basis caption under the figure in lb and kg without mutating the figure', () => {
    vi.setSystemTime(new Date(2026, 11, 12, 18, 0, 0));
    const light = theme.colors.light;

    // lb per hand
    const qcLb = makeQueryClient({
      weightUnit: 'lb',
      history: makeDay2History({
        latSetup: 'underhand, lat bar, dual pulley',
        latWeightDisplay: 300,
        curlSetup: null,
        curlWeightDisplay: 28,
        unit: 'lb',
      }),
    });
    const { container: lbContainer, unmount: unmountLb } = renderHome(qcLb);

    const row2Lb = lbContainer.querySelector('[testid="home-board-row-2"]');
    const figure2Lb = lbContainer.querySelector('[testid="home-board-figure-2"]');
    const basis2Lb = lbContainer.querySelector('[testid="home-board-basis-2"]');
    const meta2Lb = lbContainer.querySelector('[testid="home-board-meta-2"]');

    expect(row2Lb?.textContent).toContain('Dumbbell Curl');
    expect(figure2Lb?.textContent).toBe('28 × 10–12');
    expect(basis2Lb?.textContent).toBe('lb per hand');
    expect(flattenedStyle(basis2Lb).color).toBe(light.textMuted);
    expect(flattenedStyle(basis2Lb).fontSize).toBe(theme.typography.mobileMeta.fontSize);
    expect(meta2Lb?.textContent).toBe('Reps climb');
    expect(row2Lb?.getAttribute('aria-label')).toBe(
      'Dumbbell Curl, 28 × 10–12, lb per hand, Reps climb',
    );
    unmountLb();

    // kg per hand
    const qcKg = makeQueryClient({
      weightUnit: 'kg',
      history: makeDay2History({
        latSetup: 'underhand, lat bar',
        latWeightDisplay: 100,
        curlSetup: null,
        curlWeightDisplay: 14,
        unit: 'kg',
      }),
    });
    const { container: kgContainer } = renderHome(qcKg);

    const figure2Kg = kgContainer.querySelector('[testid="home-board-figure-2"]');
    const basis2Kg = kgContainer.querySelector('[testid="home-board-basis-2"]');
    expect(figure2Kg?.textContent).toBe('14 × 10–12');
    expect(basis2Kg?.textContent).toBe('kg per hand');
  });

  it('prints no setup line on a row of a lift with no setup', () => {
    // Saturday 12 Dec 2026, 10:00 local -> AM window, Day 1 (Leg Press has no setup).
    vi.setSystemTime(new Date(2026, 11, 12, 10, 0, 0));
    const qc = makeQueryClient({
      weightUnit: 'lb',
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

    const { container } = renderHome(qc);

    // Slot 0 (Leg Press): no setup -> no setup node rendered.
    const row0 = container.querySelector('[testid="home-board-row-0"]');
    const meta0 = container.querySelector('[testid="home-board-meta-0"]');
    expect(row0?.textContent).toContain('Leg Press');
    expect(container.querySelector('[testid="home-board-setup-0"]')).toBeNull();
    expect(meta0?.textContent).toBe('First time');
    expect(meta0?.parentElement?.children.length).toBe(2);
    expect(container.querySelector('[testid="home-board-figure-0"]')?.textContent).toBe(
      '8–10',
    );

    // Slot 3 (Leg Raise): authored setupLabel 'captains chair' -> prints setup line.
    expect(container.querySelector('[testid="home-board-setup-3"]')?.textContent).toBe(
      'captains chair',
    );
  });

  it('wraps a long setup name freely while keeping the figure whole and unshrunk', () => {
    vi.setSystemTime(new Date(2026, 11, 12, 18, 0, 0));
    const longSetup = 'underhand narrow neutral lat bar dual pulley';
    const qc = makeQueryClient({
      weightUnit: 'lb',
      history: makeDay2History({
        latSetup: longSetup,
        latWeightDisplay: 300,
        curlSetup: 'seated, incline',
        curlWeightDisplay: 28,
        unit: 'lb',
      }),
    });

    const { container } = renderHome(qc);

    const setup0 = container.querySelector('[testid="home-board-setup-0"]');
    const figure0 = container.querySelector('[testid="home-board-figure-0"]');
    const leftCol = setup0?.parentElement;
    const rightCol = figure0?.parentElement;

    // Setup name renders in full on its own wrapping line inside the flex:1 left column.
    expect(setup0?.textContent).toBe(longSetup);
    expect(setup0?.getAttribute('numberoflines')).toBeNull();
    expect(flattenedStyle(leftCol).flex).toBe(1);
    expect(flattenedStyle(leftCol).minWidth).toBe(0);

    // Figure stays whole, single-line, and never yields space to the left column.
    expect(figure0?.textContent).toBe('300 × 10–12');
    expect(figure0?.getAttribute('numberoflines')).toBe('1');
    expect(flattenedStyle(figure0).flexShrink).toBe(0);
    expect(flattenedStyle(figure0).flexGrow).toBe(0);
    expect(flattenedStyle(rightCol).flexShrink).toBe(0);
    expect(flattenedStyle(rightCol).flexGrow).toBe(0);
  });
});
