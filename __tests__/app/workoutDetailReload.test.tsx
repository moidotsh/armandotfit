// __tests__/app/workoutDetailReload.test.tsx
// Regression tests for D6: a mid-session reload of /workout-detail must
// return straight into the live Floor with every line kept, never bounce
// to /split-selection while useWorkoutStore rehydrates asynchronously.

import React from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const DRAFT_KEY = 'armandotfit:session-draft';

const PERSISTED_LIVE_DRAFT = {
  state: {
    draft: {
      date: '2026-12-12T16:00:00.000Z',
      program: { kind: 'edition', split: 'twoADay' },
      day: 2,
      adHoc: false,
      sessionMode: 'am',
      notes: null,
      exercises: [
        {
          localId: 'ex-1',
          exerciseSlug: 'lat-pulldown',
          exerciseName: 'Lat Pulldown',
          position: 1,
          authoredLabel: null,
          setupLabel: 'underhand, lat bar, dual pulley',
          loadBasis: 'total',
          setupTouched: true,
          targetRx: '3 × 10–12',
          rating: 'light',
          note: null,
          sets: [
            {
              localId: 'set-1',
              position: 1,
              reps: 10,
              weight: 136.0777,
              note: null,
            },
          ],
        },
      ],
      cardio: [],
    },
    sessionStartedAt: '2026-12-12T16:00:00.000Z',
    isSessionActive: true,
    selectedExerciseLocalId: 'ex-1',
  },
  version: 3,
};

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
}

describe('WorkoutDetailScreen mid-session reload (D6)', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container.remove();
    window.localStorage.clear();
  });

  it('stays on the live Floor with all lines kept when /workout-detail hydrates before persist finishes', async () => {
    // 1. Seed localStorage as if a live session is in progress.
    const serialized = JSON.stringify(PERSISTED_LIVE_DRAFT);
    window.localStorage.setItem(DRAFT_KEY, serialized);

    vi.resetModules();
    const [{ router }, { ThemeProvider, ToastProvider }, { useWorkoutStore, zustandStorage }, { default: WorkoutDetailScreen }] =
      await Promise.all([
        import('expo-router'),
        import('../../context'),
        import('../../stores'),
        import('../../app/workout-detail'),
      ]);

    const replaceSpy = vi.mocked(router.replace);
    replaceSpy.mockClear();

    // 2. Put the store into the exact cold-boot pre-rehydration state:
    //    reset in memory (without touching localStorage), hold the async
    //    `zustandStorage.getItem` Promise open until AFTER `hydrateRoot`
    //    commits its initial render + passive effects.
    let resolveDraftRead!: (value: string | null) => void;
    const origGetItem = zustandStorage.getItem.bind(zustandStorage);
    vi.spyOn(zustandStorage, 'getItem').mockImplementation((name) => {
      if (name === DRAFT_KEY) {
        return new Promise<string | null>((resolve) => {
          resolveDraftRead = resolve;
        });
      }
      return origGetItem(name);
    });

    useWorkoutStore.setState({
      draft: null,
      sessionStartedAt: null,
      isSessionActive: false,
      selectedExerciseLocalId: null,
    });
    // Re-seed storage (setState above triggered persist.setItem) and start
    // an in-flight rehydrate() so `persist.hasHydrated()` is strictly false.
    window.localStorage.setItem(DRAFT_KEY, serialized);
    const rehydratePromise = useWorkoutStore.persist.rehydrate();
    expect(useWorkoutStore.persist.hasHydrated()).toBe(false);
    expect(useWorkoutStore.getState().isSessionActive).toBe(false);

    // 3. Pre-render SSR HTML for /workout-detail (empty draft -> spinner),
    //    matching `dist/workout-detail.html`.
    container.innerHTML = renderToString(
      <QueryClientProvider client={makeQueryClient()}>
        <ThemeProvider>
          <ToastProvider>
            <WorkoutDetailScreen />
          </ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );

    // 4. Hydrate cleanly while `persist.hasHydrated()` is STILL false.
    //    On the old code, `useEffect` immediately fired `replaceWithSplitSelection()`.
    const recoverableErrors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <QueryClientProvider client={makeQueryClient()}>
          <ThemeProvider>
            <ToastProvider>
              <WorkoutDetailScreen />
            </ToastProvider>
          </ThemeProvider>
        </QueryClientProvider>,
        {
          onRecoverableError: (err) => recoverableErrors.push(err),
        },
      );
    });

    expect(recoverableErrors).toEqual([]);
    expect(replaceSpy).not.toHaveBeenCalled();

    // 5. Now resolve the async storage read (simulating the microtask completing).
    await act(async () => {
      resolveDraftRead(serialized);
      await rehydratePromise;
    });

    expect(replaceSpy).not.toHaveBeenCalled();
    expect(useWorkoutStore.persist.hasHydrated()).toBe(true);
    expect(useWorkoutStore.getState().isSessionActive).toBe(true);
    expect(container.textContent).toContain('Lat Pulldown');
    expect(container.textContent).toContain('underhand, lat bar, dual pulley');

    await act(async () => {
      root?.unmount();
    });
    // Timing pin (d10 §C): passes alone in ~2s, but the whole suite on a
    // busy machine overran vitest's 5s default (2 of 3 full runs). No
    // assertion changed.
  }, 20_000);

  it('redirects to /split-selection once persist finishes when no draft exists', async () => {
    vi.resetModules();
    const [{ router }, { ThemeProvider, ToastProvider }, { useWorkoutStore, zustandStorage }, { default: WorkoutDetailScreen }] =
      await Promise.all([
        import('expo-router'),
        import('../../context'),
        import('../../stores'),
        import('../../app/workout-detail'),
      ]);

    const replaceSpy = vi.mocked(router.replace);
    replaceSpy.mockClear();

    let resolveDraftRead!: (value: string | null) => void;
    const origGetItem = zustandStorage.getItem.bind(zustandStorage);
    vi.spyOn(zustandStorage, 'getItem').mockImplementation((name) => {
      if (name === DRAFT_KEY) {
        return new Promise<string | null>((resolve) => {
          resolveDraftRead = resolve;
        });
      }
      return origGetItem(name);
    });

    useWorkoutStore.setState({
      draft: null,
      sessionStartedAt: null,
      isSessionActive: false,
      selectedExerciseLocalId: null,
    });
    window.localStorage.removeItem(DRAFT_KEY);
    const rehydratePromise = useWorkoutStore.persist.rehydrate();
    expect(useWorkoutStore.persist.hasHydrated()).toBe(false);

    container.innerHTML = renderToString(
      <QueryClientProvider client={makeQueryClient()}>
        <ThemeProvider>
          <ToastProvider>
            <WorkoutDetailScreen />
          </ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );

    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <QueryClientProvider client={makeQueryClient()}>
          <ThemeProvider>
            <ToastProvider>
              <WorkoutDetailScreen />
            </ToastProvider>
          </ThemeProvider>
        </QueryClientProvider>,
      );
    });

    // Must not redirect while storage read is still in flight.
    expect(replaceSpy).not.toHaveBeenCalled();

    // Empty storage resolves -> now redirect to /split-selection.
    await act(async () => {
      resolveDraftRead(null);
      await rehydratePromise;
    });

    expect(replaceSpy).toHaveBeenCalledWith('/split-selection');

    await act(async () => {
      root?.unmount();
    });
  }, 20_000);

  it('redirects to /split-selection immediately when an active session resets (finish/discard)', async () => {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(PERSISTED_LIVE_DRAFT));
    vi.resetModules();
    const [{ router }, { ThemeProvider, ToastProvider }, { useWorkoutStore }, { default: WorkoutDetailScreen }] =
      await Promise.all([
        import('expo-router'),
        import('../../context'),
        import('../../stores'),
        import('../../app/workout-detail'),
      ]);

    const replaceSpy = vi.mocked(router.replace);
    replaceSpy.mockClear();

    await act(async () => {
      await useWorkoutStore.persist.rehydrate();
    });
    expect(useWorkoutStore.getState().isSessionActive).toBe(true);

    container.innerHTML = renderToString(
      <QueryClientProvider client={makeQueryClient()}>
        <ThemeProvider>
          <ToastProvider>
            <WorkoutDetailScreen />
          </ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );

    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <QueryClientProvider client={makeQueryClient()}>
          <ThemeProvider>
            <ToastProvider>
              <WorkoutDetailScreen />
            </ToastProvider>
          </ThemeProvider>
        </QueryClientProvider>,
      );
    });

    expect(replaceSpy).not.toHaveBeenCalled();

    await act(async () => {
      useWorkoutStore.getState().resetSession();
    });

    expect(replaceSpy).toHaveBeenCalledWith('/split-selection');

    await act(async () => {
      root?.unmount();
    });
  }, 20_000);
});
