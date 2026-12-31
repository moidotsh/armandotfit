// __tests__/hooks/usePartnerSession.test.tsx
// TRAIN TOGETHER (P2): the partner context. No partner linked: nothing is
// read. Linked: the running session, the facts and the history are read
// together, `running` reports the server, the reads refresh on return to
// the front and by hand, the running session stays out of the history,
// and a failed read keeps the last known state. P3 (the way in): on
// return to the front the open session's rows refetch once with it, and
// nothing refetches for a lifter without a partner. The service is spied
// at its boundary (T2).
//
// Q5 (the live row): while a partner is linked and the app is active, only
// the running-session read repeats on the timer (fake timers on the
// interval pair only; waitFor polls on setInterval, so the block settles
// the reads by hand).

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import * as RN from 'react-native';
import {
  usePartnerSession,
  EMPTY_PARTNER_SESSION,
  PARTNER_RUNNING_POLL_MS,
  READS_LOG_SIZE,
  sameStationsAs,
} from '../../hooks/usePartnerSession';
import { WorkoutService } from '../../services/workoutService';
import { ok } from '../../utils/supabase/repositories';
import { queryKeys } from '../../lib/react-query';
import { useAuthStore, useNetworkStore } from '../../stores';
import { useWorkoutStore, type DraftSession } from '../../stores/workoutStore';
import type { SessionWithDetails } from '../../shared/types';

// P3: the hook reads the query client (the open session's rows refetch on
// return to the front through the detail query), so it renders inside a
// provider; the client is kept for the test to spy on.
let queryClient: QueryClient;
function Wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
function renderPartner(todayPlan?: { exerciseName: string }[]) {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return renderHook(() => usePartnerSession(todayPlan), { wrapper: Wrapper });
}

function session(id: string, _ended: boolean, plan?: SessionWithDetails['plan']): SessionWithDetails {
  return {
    id,
    userId: 'user-2',
    startedAt: '2026-12-22T10:00:00.000Z',
    note: null,
    splitDay: 1,
    exercises: [],
    cardio: [],
    ...(plan ? { plan } : {}),
  } as SessionWithDetails;
}

/** A minimal open draft (P1's serverSessionId left to the test). */
function openDraft(): DraftSession {
  return {
    date: '2026-12-22',
    program: { kind: 'edition', split: 'twoADay' },
    day: 1,
    adHoc: false,
    sessionMode: 'am',
    notes: null,
    exercises: [],
    cardio: [],
    serverSessionId: null,
    partnerSessionId: null,
  };
}

let onAppState: ((state: string) => void) | null = null;

describe('usePartnerSession (train together, P2)', () => {
  beforeEach(() => {
    useNetworkStore.getState().setOnline();
    onAppState = null;
    vi.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, handler) => {
      onAppState = handler as (state: string) => void;
      return { remove: () => {} };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.setState({ userId: null, status: 'unauthenticated' } as never);
  });

  it('does nothing without a partner linked: no read, running false', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    const resolve = vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    const running = vi.spyOn(WorkoutService, 'getRunningSession');
    const facts = vi.spyOn(WorkoutService, 'getUserFacts');
    const history = vi.spyOn(WorkoutService, 'getRecentWithDetails');
    const { result } = renderPartner();
    await waitFor(() => expect(result.current.partnerId).toBeNull());
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(running).not.toHaveBeenCalled();
    expect(facts).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();
    expect(result.current.running).toBe(false);
    expect(result.current.session).toBeNull();
    expect(result.current).toMatchObject({ name: null, unit: 'kg', history: [], loading: false });
  });

  it('a guest has no partner to read', async () => {
    useAuthStore.setState({ userId: null, status: 'unauthenticated' } as never);
    const resolve = vi.spyOn(WorkoutService, 'resolveTrainingPartner');
    const { result } = renderPartner();
    await act(async () => { await Promise.resolve(); });
    expect(resolve).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({
      partnerId: null,
      name: null,
      unit: 'kg',
      running: false,
      session: null,
      history: [],
      loading: false,
      known: false,
    });
    expect(EMPTY_PARTNER_SESSION.running).toBe(false);
  });

  it('linked: reads the running session, the facts and the history together, reports running, and keeps the running session out of the history', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    const running = vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(session('s-run', false)));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(
      ok([session('s-run', false), session('s-old', true)]),
    );
    const { result } = renderPartner();
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(running).toHaveBeenCalledWith('user-2');
    expect(result.current).toMatchObject({
      partnerId: 'user-2',
      name: 'Tina',
      unit: 'kg',
      running: true,
      known: true,
      loading: false,
    });
    expect(result.current.session?.id).toBe('s-run');
    expect(result.current.history.map((s) => s.id)).toEqual(['s-old']);
  });

  it('refreshes on return to the front and by hand, and a session that ended reads as not running', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    let current: SessionWithDetails | null = session('s-run', false);
    const running = vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () => ok(current));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { result } = renderPartner();
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(running).toHaveBeenCalledTimes(1);
    expect(onAppState).not.toBeNull();

    // Back to the front: one re-read.
    await act(async () => { onAppState?.('active'); });
    await waitFor(() => expect(running).toHaveBeenCalledTimes(2));
    expect(result.current.running).toBe(true);

    // She ends it; the next refresh says so.
    current = null;
    await act(async () => { await result.current.refresh(); });
    expect(result.current.running).toBe(false);
    expect(result.current.session).toBeNull();
  });

  it('a read that fails keeps the last known state', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    let fail = false;
    const running = vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () =>
      fail ? { success: false, error: { code: 'NETWORK_ERROR', message: 'offline' } } as never : ok(session('s-run', false)),
    );
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { result } = renderPartner();
    await waitFor(() => expect(result.current.known).toBe(true));
    fail = true;
    await act(async () => { await result.current.refresh(); });
    expect(result.current.running).toBe(true);
    expect(result.current.session?.id).toBe('s-run');
    expect(result.current.loading).toBe(false);
  });

  it('P3: on return to the front the open session\'s rows refetch once beside the partner context', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    const running = vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(session('s-run', false)));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    // The lifter's own open session is on the server (P1): the draft
    // carries its row id.
    useWorkoutStore.setState({
      draft: {
        ...(useWorkoutStore.getState().draft ?? openDraft()),
        serverSessionId: 's-mine',
      },
    });
    const { result } = renderPartner();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(running).toHaveBeenCalledTimes(1);
    expect(invalidate).not.toHaveBeenCalled();

    await act(async () => { onAppState?.('active'); });
    await waitFor(() => expect(running).toHaveBeenCalledTimes(2));
    expect(running).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.workouts.detail('s-mine') });

    // Another state change that is not the front does nothing.
    await act(async () => { onAppState?.('background'); });
    expect(running).toHaveBeenCalledTimes(2);
    expect(invalidate).toHaveBeenCalledTimes(1);
    useWorkoutStore.setState({ draft: null, isSessionActive: false });
  });

  it('THE QR: on return to the front the link is read again - a partner linked meanwhile lands in the hook without a reload', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    let linked: string | null = null;
    const resolve = vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockImplementation(async () => linked);
    const running = vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(session('s-run', false)));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { result } = renderPartner();
    await waitFor(() => expect(resolve).toHaveBeenCalledTimes(1));
    expect(result.current.partnerId).toBeNull();
    expect(running).not.toHaveBeenCalled();

    // The code was accepted in the browser (the QR opens the browser, not
    // the PWA); back in the app the partner is there at once, reads and all.
    linked = 'user-2';
    await act(async () => { onAppState?.('active'); });
    await waitFor(() => expect(resolve).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.partnerId).toBe('user-2'));
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(running).toHaveBeenCalledWith('user-2');
    expect(result.current.name).toBe('Tina');
  });

  it('P3: nothing refetches on return to the front for a lifter without a partner - only the link is read again', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    const resolve = vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    const running = vi.spyOn(WorkoutService, 'getRunningSession');
    useWorkoutStore.setState({
      draft: { ...(useWorkoutStore.getState().draft ?? openDraft()), serverSessionId: 's-mine' },
    });
    const { result } = renderPartner();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await waitFor(() => expect(result.current.partnerId).toBeNull());
    expect(resolve).toHaveBeenCalledTimes(1);
    await act(async () => { onAppState?.('active'); });
    await waitFor(() => expect(resolve).toHaveBeenCalledTimes(2));
    expect(running).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ partnerId: null, running: false, known: false });
    useWorkoutStore.setState({ draft: null, isSessionActive: false });
  });
});

describe('Q15: sameStationsAs (the same-day check)', () => {
  const theirs = [
    { position: 1, exerciseName: 'Lat Pulldown', setupLabel: null },
    { position: 2, exerciseName: 'Pull-up', setupLabel: 'wide' },
  ];
  it('the same lifts in another order, trimmed and case-insensitive, are the same day', () => {
    expect(sameStationsAs([{ exerciseName: ' pull-up ' }, { exerciseName: 'LAT PULLDOWN' }], theirs)).toBe(true);
  });
  it('one different lift is not the same day', () => {
    expect(sameStationsAs([{ exerciseName: 'Lat Pulldown' }, { exerciseName: 'Row' }], theirs)).toBe(false);
    // Nor a plan with one lift missing.
    expect(sameStationsAs([{ exerciseName: 'Lat Pulldown' }], theirs)).toBe(false);
  });
  it('an empty plan (either side, or both) is never the same day', () => {
    expect(sameStationsAs([], [])).toBe(false);
    expect(sameStationsAs(null, theirs)).toBe(false);
    expect(sameStationsAs([{ exerciseName: 'Lat Pulldown' }], undefined)).toBe(false);
  });
});

describe('usePartnerSession (Q15: the partner plan and the same-day flag)', () => {
  beforeEach(() => {
    useNetworkStore.getState().setOnline();
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useWorkoutStore.getState().resetSession();
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    vi.spyOn(RN.AppState, 'addEventListener').mockReturnValue({ remove: () => {} } as never);
  });
  afterEach(() => {
    useWorkoutStore.getState().resetSession();
    useAuthStore.getState().setSession(null);
    vi.restoreAllMocks();
  });

  it('carries the partner plan off the running session row, and sameDay flips true once my draft names the same lifts', async () => {
    const plan = [
      { position: 1, exerciseName: 'Lat Pulldown', setupLabel: 'underhand' },
      { position: 2, exerciseName: 'Pull-up', setupLabel: null },
    ];
    vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(session('s-run', false, plan)));
    const { result } = renderPartner();
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(result.current.plan).toEqual(plan);
    // My draft has no stations yet: nothing to compare, not the same day.
    expect(result.current.sameDay).toBe(false);

    act(() => {
      useWorkoutStore.getState().startSession({
        date: '2026-12-22',
        program: { kind: 'edition', split: 'twoADay' },
        day: 1,
        sessionMode: 'am',
      });
    });
    expect(result.current.sameDay).toBe(false);
    act(() => {
      useWorkoutStore.setState(({ draft }) => ({
        draft: draft && {
          ...draft,
          exercises: [
            { ...openDraft().exercises[0], localId: 'a', exerciseName: 'Pull-up', position: 2 } as never,
            { ...openDraft().exercises[0], localId: 'b', exerciseName: 'lat pulldown', position: 1 } as never,
          ],
        },
      }));
    });
    expect(result.current.sameDay).toBe(true);
  });

  it('without a published plan, plan is null and sameDay is false', async () => {
    vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(session('s-run', false)));
    const { result } = renderPartner();
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(result.current.plan).toBeNull();
    expect(result.current.sameDay).toBe(false);
    expect(EMPTY_PARTNER_SESSION).toMatchObject({ plan: null, sameDay: false });
  });
});

describe('usePartnerSession (Q20: no draft - same day compares her plan with today\'s plan)', () => {
  const plan = [
    { position: 1, exerciseName: 'Lat Pulldown', setupLabel: null },
    { position: 2, exerciseName: 'Pull-up', setupLabel: null },
  ];
  const today = [{ exerciseName: 'Pull-up' }, { exerciseName: 'Lat Pulldown' }];

  beforeEach(() => {
    useNetworkStore.getState().setOnline();
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useWorkoutStore.getState().resetSession();
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(session('s-run', false, plan)));
    vi.spyOn(RN.AppState, 'addEventListener').mockReturnValue({ remove: () => {} } as never);
  });
  afterEach(() => {
    useWorkoutStore.getState().resetSession();
    useAuthStore.getState().setSession(null);
    vi.restoreAllMocks();
  });

  it('no draft, today\'s plan equal to her plan: sameDay true', async () => {
    const { result } = renderPartner(today);
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(result.current.sameDay).toBe(true);
  });

  it('no draft, one different lift in today\'s plan: false; no today plan given: false', async () => {
    const { result } = renderPartner([{ exerciseName: 'Lat Pulldown' }, { exerciseName: 'Row' }]);
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(result.current.sameDay).toBe(false);
    const bare = renderPartner();
    await waitFor(() => expect(bare.result.current.known).toBe(true));
    expect(bare.result.current.sameDay).toBe(false);
  });

  it('a draft present decides, not today\'s plan', async () => {
    const { result } = renderPartner(today);
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(result.current.sameDay).toBe(true);
    // A draft with no stations yet: the draft decides (false) even
    // though today's plan still names her lifts.
    act(() => {
      useWorkoutStore.getState().startSession({
        date: '2026-12-22',
        program: { kind: 'edition', split: 'twoADay' },
        day: 1,
        sessionMode: 'am',
      });
    });
    expect(result.current.sameDay).toBe(false);
    act(() => {
      useWorkoutStore.setState(({ draft }) => ({
        draft: draft && {
          ...draft,
          exercises: [
            { ...openDraft().exercises[0], localId: 'a', exerciseName: 'Lat Pulldown', position: 1 } as never,
            { ...openDraft().exercises[0], localId: 'b', exerciseName: 'Pull-up', position: 2 } as never,
          ],
        },
      }));
    });
    expect(result.current.sameDay).toBe(true);
  });
});

describe('usePartnerSession (Q5, the live row: the running-session tick)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    useNetworkStore.getState().setOnline();
    onAppState = null;
    vi.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, handler) => {
      onAppState = handler as (state: string) => void;
      return { remove: () => {} };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useAuthStore.setState({ userId: null, status: 'unauthenticated' } as never);
  });

  async function tick(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  // waitFor polls on setInterval, which is faked here: flush the reads by
  // hand until the condition holds (bounded, then asserted).
  async function settle(check: () => boolean) {
    for (let i = 0; i < 20 && !check(); i++) {
      await act(async () => {
        await Promise.resolve();
      });
    }
    expect(check()).toBe(true);
  }

  it('Q5: with a partner linked and the app active, the running-session read repeats every 20 s; the facts and the history are read once', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    let current: SessionWithDetails | null = null;
    const running = vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () => ok(current));
    const facts = vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' }),
    );
    const history = vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { result } = renderPartner();
    await settle(() => result.current.known);
    expect(PARTNER_RUNNING_POLL_MS).toBe(20_000);
    expect(running).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    expect(result.current.running).toBe(false);

    // 19 s: nothing yet. At 20 s: one more running read, nothing else.
    await tick(19_000);
    expect(running).toHaveBeenCalledTimes(1);
    await tick(1_000);
    expect(running).toHaveBeenCalledTimes(2);
    expect(facts).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledTimes(1);

    // She starts her session at the bench: the next tick reports it live.
    current = session('s-run', false);
    await tick(20_000);
    expect(running).toHaveBeenCalledTimes(3);
    expect(result.current.running).toBe(true);
    expect(result.current.session?.id).toBe('s-run');
    expect(result.current.loading).toBe(false);
    expect(result.current.name).toBe('Tina');

    // Every 20 s, not faster: two more periods, two more reads.
    await tick(40_000);
    expect(running).toHaveBeenCalledTimes(5);
    expect(facts).toHaveBeenCalledTimes(1);
    expect(history).toHaveBeenCalledTimes(1);
  });

  it('Q5: the timer stops while the app is backgrounded and resumes on active, and it stops on unmount', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    const running = vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(null));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { result, unmount } = renderPartner();
    await settle(() => result.current.known);
    expect(running).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);

    // Backgrounded: the timer is gone and a minute passes without a read.
    await act(async () => { onAppState?.('background'); });
    expect(vi.getTimerCount()).toBe(0);
    await tick(60_000);
    expect(running).toHaveBeenCalledTimes(1);

    // Back to the front: the front rule re-reads once, and the tick restarts.
    await act(async () => { onAppState?.('active'); });
    await settle(() => running.mock.calls.length === 2);
    expect(vi.getTimerCount()).toBe(1);
    await tick(20_000);
    expect(running).toHaveBeenCalledTimes(3);

    // Unmount: the timer is cleared and nothing more is read.
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    await tick(60_000);
    expect(running).toHaveBeenCalledTimes(3);
  });

  it('Q5: without a partner no timer starts - no read after 20 s', async () => {
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    const resolve = vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    const running = vi.spyOn(WorkoutService, 'getRunningSession');
    const { result } = renderPartner();
    await settle(() => resolve.mock.calls.length === 1);
    await settle(() => result.current.partnerId === null && !result.current.loading);
    // Back to the front: the link alone is read again; no timer starts.
    await act(async () => { onAppState?.('active'); });
    await settle(() => resolve.mock.calls.length === 2);
    expect(vi.getTimerCount()).toBe(0);
    await tick(60_000);
    expect(running).not.toHaveBeenCalled();
    expect(result.current.running).toBe(false);
    expect(result.current.known).toBe(false);
  });
});

describe('usePartnerSession (THE READS LOG: what the phone read)', () => {
  beforeEach(() => {
    useNetworkStore.getState().setOnline();
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' }),
    );
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    vi.spyOn(RN.AppState, 'addEventListener').mockReturnValue({ remove: () => {} } as never);
  });
  afterEach(() => {
    useAuthStore.getState().setSession(null);
    vi.restoreAllMocks();
  });

  it('every read leaves an entry - a success with her session, plan and lifts, a failure with its error - and the log keeps twenty', async () => {
    const withDraft: SessionWithDetails = {
      ...session('sess-abcdef1234', false, [
        { position: 1, exerciseName: 'Lat Pulldown', setupLabel: null },
        { position: 2, exerciseName: 'Pull-up', setupLabel: null },
      ]),
      liveDraft: {
        build: 'abc123',
        stations: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: null,
            loadBasis: 'total',
            loadUnit: 'kg',
            eachSide: null,
            rating: 'right',
            sets: [{ reps: 10, weight: 40 }],
          },
          {
            exerciseName: 'Pull-up',
            setupLabel: null,
            loadBasis: 'total',
            loadUnit: 'kg',
            eachSide: null,
            rating: null,
            sets: [],
          },
        ],
      },
    };
    let current: SessionWithDetails | null = withDraft;
    let fail = false;
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () =>
      fail
        ? { success: false, error: { code: 'NETWORK_ERROR', message: 'offline' } } as never
        : ok(current),
    );
    const { result } = renderPartner();
    await waitFor(() => expect(result.current.known).toBe(true));
    expect(result.current.readsLog).toHaveLength(1);
    expect(result.current.readsLog[0]).toMatchObject({
      ok: true,
      sessionId: 'sess-abcdef1234',
      planStations: 2,
      lifts: 1,
      error: null,
    });
    expect(result.current.readsLog[0].at).toMatch(/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d/);
    // Both builds: hers is the one her live draft carries; this phone
    // loaded no entry script here.
    expect(result.current.partnerBuild).toBe('abc123');
    expect(result.current.myBuild).toBeNull();

    fail = true;
    await act(async () => { await result.current.refresh(); });
    expect(result.current.readsLog).toHaveLength(2);
    expect(result.current.readsLog[1]).toMatchObject({
      ok: false,
      sessionId: null,
      planStations: null,
      lifts: null,
      error: 'offline',
    });

    // Reads that land no session say so; the log keeps its twenty, the
    // newest last, and the early entries are gone.
    fail = false;
    current = null;
    for (let i = 0; i < 25; i++) {
      await act(async () => { await result.current.refresh(); });
    }
    expect(READS_LOG_SIZE).toBe(20);
    expect(result.current.readsLog).toHaveLength(READS_LOG_SIZE);
    expect(result.current.readsLog.at(-1)).toMatchObject({
      ok: true,
      sessionId: null,
      planStations: null,
      lifts: null,
    });
    expect(result.current.readsLog.some((entry) => !entry.ok)).toBe(false);
  });
});
