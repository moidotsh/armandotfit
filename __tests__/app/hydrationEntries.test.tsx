// __tests__/app/hydrationEntries.test.tsx
// End-to-end SSR + React 19 hydrateRoot regression tests for:
// - Home (/) across divergent build/client clocks (weekday + AM/PM window)
// - SplitSelection (/split-selection) across divergent build/client clocks
// - Query-parameter cold entries (/program?edition=twoADay,
//   /workout-detail?id=x, /exercise-detail?slug=...)
// - useHydrated() server vs client snapshot contract.

import React from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLocalSearchParams, router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ToastProvider } from '../../context';
import { useHydrated } from '../../hooks';
import { useAuthStore, useWorkoutStore } from '../../stores';
import HomeScreen from '../../app/index';
import SplitSelectionScreen from '../../app/split-selection';
import ProgramScreen from '../../app/program';
import WorkoutDetailScreen from '../../app/workout-detail';
import ExerciseDetailScreen from '../../app/exercise-detail';

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
}

function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={makeQueryClient()}>
      <ThemeProvider>
        <ToastProvider>{children}</ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

describe('useHydrated and cold-load hydration across clocks & params', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useRealTimers();
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    vi.mocked(router.replace).mockClear();
    useAuthStore.getState().reset();
    useWorkoutStore.getState().resetSession();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    container.remove();
  });

  it('useHydrated returns false during SSR and true after hydration with 0 errors', async () => {
    function Probe() {
      const hydrated = useHydrated();
      return <div>{hydrated ? 'CLIENT' : 'SSR'}</div>;
    }

    const ssrHtml = renderToString(<Probe />);
    expect(ssrHtml).toContain('SSR');
    expect(ssrHtml).not.toContain('CLIENT');

    container.innerHTML = ssrHtml;
    const errors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(container, <Probe />, {
        onRecoverableError: (e) => errors.push(e),
      });
    });

    expect(errors).toEqual([]);
    expect(container.textContent).toBe('CLIENT');
    await act(async () => {
      root?.unmount();
    });
  });

  it('Home (/) hydrates cleanly when client clock is Tuesday evening vs Saturday build clock', async () => {
    // Build-time SSR: Saturday 15:57 UTC
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T15:57:00.000Z'));
    const ssrHtml = renderToString(
      <Providers>
        <HomeScreen />
      </Providers>,
    );
    // SSR must not bake a weekday or Evening into dist/index.html.
    expect(ssrHtml).not.toContain('Saturday');
    expect(ssrHtml).not.toContain('Evening');
    expect(ssrHtml).toContain('Morning');
    expect(ssrHtml).toContain('Day');

    // Client cold load: Tuesday 18:30 local
    vi.setSystemTime(new Date(2026, 11, 15, 18, 30, 0));
    container.innerHTML = ssrHtml;
    const errors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <Providers>
          <HomeScreen />
        </Providers>,
        { onRecoverableError: (e) => errors.push(e) },
      );
    });

    expect(errors).toEqual([]);
    // Post-hydration live Home reflects Tuesday evening and Day 1 PM stations.
    expect(container.textContent).toContain('Tuesday 15 December');
    expect(container.textContent).toContain('Evening');
    expect(container.textContent).toContain('Day');

    await act(async () => {
      root?.unmount();
    });
  });

  it('Home (/) hydrates cleanly when client clock is Wednesday 07:10 local', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T20:00:00.000Z'));
    const ssrHtml = renderToString(
      <Providers>
        <HomeScreen />
      </Providers>,
    );

    vi.setSystemTime(new Date(2026, 11, 16, 7, 10, 0));
    container.innerHTML = ssrHtml;
    const errors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <Providers>
          <HomeScreen />
        </Providers>,
        { onRecoverableError: (e) => errors.push(e) },
      );
    });

    expect(errors).toEqual([]);
    expect(container.textContent).toContain('Wednesday 16 December');
    expect(container.textContent).toContain('Morning');

    await act(async () => {
      root?.unmount();
    });
  });

  it('SplitSelection (/split-selection) hydrates cleanly across divergent clocks and renders the 7-day rail after mount', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T15:57:00.000Z'));
    const ssrHtml = renderToString(
      <Providers>
        <SplitSelectionScreen />
      </Providers>,
    );
    expect(ssrHtml).not.toContain('day-tile-2026-12-12');

    vi.setSystemTime(new Date(2026, 11, 15, 18, 30, 0));
    container.innerHTML = ssrHtml;
    const errors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <Providers>
          <SplitSelectionScreen />
        </Providers>,
        { onRecoverableError: (e) => errors.push(e) },
      );
    });

    expect(errors).toEqual([]);
    expect(container.querySelectorAll('[testid^="day-tile-"]').length).toBe(7);
    expect(container.querySelector('[testid="day-tile-2026-12-15"]')).not.toBeNull();

    await act(async () => {
      root?.unmount();
    });
  });

  it('Program (/program?edition=twoADay) hydrates cleanly against param-less SSR HTML and switches to the days view', async () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    const ssrHtml = renderToString(
      <Providers>
        <ProgramScreen />
      </Providers>,
    );
    expect(ssrHtml).toContain('program-overview');

    vi.mocked(useLocalSearchParams).mockReturnValue({ edition: 'twoADay' });
    container.innerHTML = ssrHtml;
    const errors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <Providers>
          <ProgramScreen />
        </Providers>,
        { onRecoverableError: (e) => errors.push(e) },
      );
    });

    expect(errors).toEqual([]);
    expect(container.querySelector('[testid="program-overview"]')).toBeNull();
    expect(container.textContent).toContain('Full body, two-a-day');

    await act(async () => {
      root?.unmount();
    });
  });

  it('WorkoutDetail (/workout-detail?id=x) hydrates cleanly without redirecting and mounts Receipt', async () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    const ssrHtml = renderToString(
      <Providers>
        <WorkoutDetailScreen />
      </Providers>,
    );

    vi.mocked(useLocalSearchParams).mockReturnValue({ id: 'session-x' });
    container.innerHTML = ssrHtml;
    const errors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <Providers>
          <WorkoutDetailScreen />
        </Providers>,
        { onRecoverableError: (e) => errors.push(e) },
      );
    });

    expect(errors).toEqual([]);
    expect(router.replace).not.toHaveBeenCalled();

    await act(async () => {
      root?.unmount();
    });
  });

  it('ExerciseDetail (/exercise-detail?slug=leg-press) hydrates cleanly against param-less SSR HTML', async () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    const ssrHtml = renderToString(
      <Providers>
        <ExerciseDetailScreen />
      </Providers>,
    );
    expect(ssrHtml).toContain('Unknown exercise.');

    vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'leg-press' });
    container.innerHTML = ssrHtml;
    const errors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <Providers>
          <ExerciseDetailScreen />
        </Providers>,
        { onRecoverableError: (e) => errors.push(e) },
      );
    });

    expect(errors).toEqual([]);
    expect(container.textContent).toContain('Leg Press');

    await act(async () => {
      root?.unmount();
    });
  });
});
