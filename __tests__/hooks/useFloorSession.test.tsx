// __tests__/hooks/useFloorSession.test.tsx
// Verifies session-start default setup resolution across all cache/network
// states: cached history on render 1, in-flight history arriving after
// initial hydration (reconciling untouched stations while preserving
// touched ones and pinned overrides), offline/failed requests opening
// immediately without a blank screen, and continued sessions keeping their
// exact setup and basis.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useFloorSession, useRestClock } from '../../hooks';
import {
  useAuthStore,
  useProgramOverrideStore,
  useRestStore,
  useWorkoutStore,
} from '../../stores';
import { WorkoutService } from '../../services';
import { queryKeys } from '../../lib/react-query';
import type { SessionWithDetails } from '../../shared/types';
import { ok, err, RepositoryErrorCode } from '../../utils/supabase/repositories/types';

function makeHistorySession(): SessionWithDetails {
  return {
    id: 'sess-1',
    userId: 'user-1',
    startedAt: '2026-12-10T10:00:00.000Z',
    note: null,
    splitDay: 2,
    cardio: [],
    exercises: [
      {
        id: 'ex-1',
        sessionId: 'sess-1',
        exerciseId: 'cat-1',
        exerciseName: 'Lat Pulldown',
        position: 1,
        tags: [],
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        loadUnit: null,
        eachSide: null,
        note: null,
        rating: 'light',
        sets: [
          {
            id: 'set-1',
            loggedExerciseId: 'ex-1',
            position: 1,
            reps: 10,
            weight: 136,
            note: null,
          },
        ],
      },
      {
        id: 'ex-2',
        sessionId: 'sess-1',
        exerciseId: 'cat-2',
        exerciseName: 'Dumbbell Curl',
        position: 2,
        tags: [],
        setupLabel: 'standing',
        loadBasis: 'per-side',
        loadUnit: null,
        eachSide: null,
        note: null,
        rating: 'right',
        sets: [
          {
            id: 'set-2',
            loggedExerciseId: 'ex-2',
            position: 1,
            reps: 10,
            weight: 15,
            note: null,
          },
        ],
      },
      {
        id: 'ex-3',
        sessionId: 'sess-1',
        exerciseId: 'cat-3',
        exerciseName: 'Face Pull',
        position: 3,
        tags: [],
        setupLabel: 'high cable',
        loadBasis: 'total',
        loadUnit: null,
        eachSide: null,
        note: null,
        rating: 'right',
        sets: [
          {
            id: 'set-3',
            loggedExerciseId: 'ex-3',
            position: 1,
            reps: 15,
            weight: 30,
            note: null,
          },
        ],
      },
    ],
  };
}

function makeWrapper(client: QueryClient) {
  return function Wrap({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe('useFloorSession — history-aware default setup hydration', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
      },
    });
    useAuthStore.setState({ userId: 'user-1', status: 'authenticated' });
    useWorkoutStore.getState().resetSession();
    useProgramOverrideStore.setState({ overrides: {} });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
    useWorkoutStore.getState().resetSession();
    useProgramOverrideStore.setState({ overrides: {} });
    useAuthStore.setState({ userId: null, status: 'unauthenticated' });
  });

  it('hydrates immediately with real setups when history is already in cache', () => {
    const history = [makeHistorySession()];
    queryClient.setQueryData(queryKeys.workouts.history(), history);
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok(history));

    useWorkoutStore.getState().startSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 2,
      sessionMode: 'pm',
    });

    const { result } = renderHook(() => useFloorSession(), {
      wrapper: makeWrapper(queryClient),
    });

    const exercises = result.current.draft!.exercises;
    expect(exercises).toHaveLength(4);
    expect(exercises[0].exerciseName).toBe('Lat Pulldown');
    expect(exercises[0].setupLabel).toBe('dual pulley');
    expect(exercises[0].loadBasis).toBe('total');
    expect(exercises[2].exerciseName).toBe('Dumbbell Curl');
    expect(exercises[2].setupLabel).toBe('standing');
    expect(exercises[2].loadBasis).toBe('per-side');
    expect(exercises[3].exerciseName).toBe('Face Pull');
    expect(exercises[3].setupLabel).toBe('high cable');
  });

  it('reconciles untouched stations when in-flight history arrives while preserving touched stations and pinned overrides', async () => {
    let resolveHistory!: (value: ReturnType<typeof ok<SessionWithDetails[]>>) => void;
    const pending = new Promise<ReturnType<typeof ok<SessionWithDetails[]>>>((res) => {
      resolveHistory = res;
    });
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockReturnValue(pending);

    // Pin Face Pull (slot 4) to 'rope pin' — must keep its pin even after history arrives.
    useProgramOverrideStore.getState().setOverride('twoADay:2:pm:4', {
      setupLabel: 'rope pin',
    });

    useWorkoutStore.getState().startSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 2,
      sessionMode: 'pm',
    });

    const { result } = renderHook(() => useFloorSession(), {
      wrapper: makeWrapper(queryClient),
    });

    // Before history lands: Floor is ALREADY hydrated (no blank wait) with
    // authored / pinned defaults.
    expect(result.current.draft!.exercises).toHaveLength(4);
    expect(result.current.draft!.exercises[0].setupLabel).toBe('underhand, lat bar');
    expect(result.current.draft!.exercises[2].setupLabel).toBe('seated, incline');
    expect(result.current.draft!.exercises[3].setupLabel).toBe('rope pin');

    // Lifter touches Dumbbell Curl by hand before history arrives, and logs a set on Floor Crunch.
    const abCrunchId = result.current.draft!.exercises[1].localId;
    const dbCurlId = result.current.draft!.exercises[2].localId;
    act(() => {
      useWorkoutStore.getState().addSetToDraft(abCrunchId, { weight: 40, reps: 12 });
      useWorkoutStore.getState().setDraftExerciseSetup(dbCurlId, {
        setupLabel: 'preacher bench',
        loadBasis: 'total',
      });
    });

    // Now history arrives.
    act(() => {
      resolveHistory(ok([makeHistorySession()]));
    });

    await waitFor(() => {
      expect(result.current.draft!.exercises[0].setupLabel).toBe('dual pulley');
    });

    const after = result.current.draft!.exercises;
    // Untouched Lat Pulldown updated from authored -> real history 'dual pulley'.
    expect(after[0].setupLabel).toBe('dual pulley');
    expect(after[0].loadBasis).toBe('total');
    // Station with a logged set stayed untouched (plain floor setup, no label).
    expect(after[1].sets).toHaveLength(1);
    expect(after[1].setupLabel).toBeNull();
    // Station whose setup/basis was chosen by hand kept the lifter's choice.
    expect(after[2].setupLabel).toBe('preacher bench');
    expect(after[2].loadBasis).toBe('total');
    // Pinned override kept its pin over history ('high cable').
    expect(after[3].setupLabel).toBe('rope pin');
  });

  it('opens immediately with authored or plain setups when history request fails (offline)', async () => {
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(
      err('Network offline', RepositoryErrorCode.NETWORK_ERROR),
    );

    useWorkoutStore.getState().startSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 2,
      sessionMode: 'pm',
    });

    const { result } = renderHook(() => useFloorSession(), {
      wrapper: makeWrapper(queryClient),
    });

    // Hydrated on the very first render with authored labels (never blank).
    const exercises = result.current.draft!.exercises;
    expect(exercises).toHaveLength(4);
    expect(exercises[0].setupLabel).toBe('underhand, lat bar');
    expect(exercises[2].loadBasis).toBe('total');
    expect(exercises[3].setupLabel).toBe('neutral, rope');

    // Wait for the failing query to settle — setups stay intact with no blank.
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.draft!.exercises[0].setupLabel).toBe('underhand, lat bar');
  });

  it('keeps a continued session’s exact setup and basis even after history arrives', async () => {
    let resolveHistory!: (value: ReturnType<typeof ok<SessionWithDetails[]>>) => void;
    const pending = new Promise<ReturnType<typeof ok<SessionWithDetails[]>>>((res) => {
      resolveHistory = res;
    });
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockReturnValue(pending);

    useWorkoutStore.getState().continueSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 2,
      sessionMode: 'pm',
      exercises: [
        {
          exerciseName: 'Lat Pulldown',
          exerciseSlug: 'lat-pulldown',
          setupLabel: 'single pulley',
          loadBasis: 'per-side',
          targetRx: '3 × 8–10',
        },
      ],
      cardio: [],
    });

    const { result } = renderHook(() => useFloorSession(), {
      wrapper: makeWrapper(queryClient),
    });

    act(() => {
      resolveHistory(ok([makeHistorySession()]));
    });

    await waitFor(() => {
      expect(result.current.history).toHaveLength(1);
    });

    expect(result.current.draft!.exercises[0].setupLabel).toBe('single pulley');
    expect(result.current.draft!.exercises[0].loadBasis).toBe('per-side');
  });
});

describe('useFloorSession — workout screen clock', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    vi.useFakeTimers();
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
      },
    });
    useAuthStore.setState({ userId: 'user-1', status: 'authenticated' });
    useWorkoutStore.getState().resetSession();
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    queryClient.clear();
    useWorkoutStore.getState().resetSession();
    useAuthStore.setState({ userId: null, status: 'unauthenticated' });
  });

  it('reads sessionStartedAt for the elapsed clock after choosing Yesterday at 00:30 (shows 00:00, never 23 hours)', () => {
    const startAt = new Date(2026, 11, 13, 0, 30, 0); // Sunday 00:30 local
    const yesterdayEvening = new Date(2026, 11, 12, 23, 59, 0); // Saturday 23:59 local
    vi.setSystemTime(startAt);

    useWorkoutStore.getState().startSession({
      date: yesterdayEvening.toISOString(),
      startedAt: startAt.toISOString(),
      program: { kind: 'edition', split: 'twoADay' },
      day: 1,
      sessionMode: 'pm',
    });

    const { result } = renderHook(() => useFloorSession(), {
      wrapper: makeWrapper(queryClient),
    });

    // Right after start at 00:30, the clock reads 00:00 (real start), never 31:00 or 23 hours.
    expect(result.current.elapsed).toBe('00:00');

    // Advancing 95 seconds ticks from the real start.
    act(() => {
      vi.advanceTimersByTime(95_000);
    });
    expect(result.current.elapsed).toBe('01:35');
  });

  it('falls back to draft.date when a persisted draft has no sessionStartedAt', () => {
    const legacyDraftStart = new Date(2026, 11, 12, 18, 0, 0);
    const now = new Date(2026, 11, 12, 18, 12, 30);
    vi.setSystemTime(now);

    useWorkoutStore.setState({
      isSessionActive: true,
      sessionStartedAt: null,
      draft: {
        date: legacyDraftStart.toISOString(),
        program: { kind: 'edition', split: 'twoADay' },
        day: 1,
        adHoc: false,
        sessionMode: 'pm',
        notes: null,
        exercises: [],
        cardio: [],
      },
    });

    const { result } = renderHook(() => useFloorSession(), {
      wrapper: makeWrapper(queryClient),
    });

    expect(result.current.elapsed).toBe('12:30');

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(result.current.elapsed).toBe('12:35');
  });
});

describe('useRestClock — adjustRest', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));
    useRestStore.setState({ endsAt: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    useRestStore.setState({ endsAt: null });
  });

  it('shifts a running rest end, floors at zero, and is a no-op once settled or dismissed', () => {
    const { result } = renderHook(() => useRestClock());

    // Dismissed (no active rest): adjustRest is a no-op.
    act(() => {
      result.current.adjustRest(15);
    });
    expect(result.current.active).toBe(false);
    expect(result.current.remainingSec).toBe(0);

    // Start a 90s rest and shift +15 s and -15 s.
    act(() => {
      result.current.startRest(90);
    });
    expect(result.current.readout).toBe('1:30');

    act(() => {
      result.current.adjustRest(15);
    });
    expect(result.current.remainingSec).toBe(105);
    expect(result.current.readout).toBe('1:45');

    act(() => {
      result.current.adjustRest(-15);
    });
    expect(result.current.remainingSec).toBe(90);
    expect(result.current.readout).toBe('1:30');

    // Floor at zero when subtracting more than remaining seconds.
    act(() => {
      result.current.startRest(10);
    });
    expect(result.current.readout).toBe('0:10');

    act(() => {
      result.current.adjustRest(-15);
    });
    expect(result.current.remainingSec).toBe(0);
    expect(result.current.readout).toBe('0:00');
    expect(result.current.settled).toBe(true);

    // Once settled, adjustRest is a no-op.
    const settledEndsAt = useRestStore.getState().endsAt;
    act(() => {
      result.current.adjustRest(15);
    });
    expect(useRestStore.getState().endsAt).toBe(settledEndsAt);
    expect(result.current.remainingSec).toBe(0);
    expect(result.current.settled).toBe(true);
  });
});
