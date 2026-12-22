// __tests__/hooks/usePartnerSession.test.tsx
// TRAIN TOGETHER (P2): the partner context. No partner linked: nothing is
// read. Linked: the running session, the facts and the history are read
// together, `running` reports the server, the reads refresh on return to
// the front and by hand, the running session stays out of the history,
// and a failed read keeps the last known state. The service is spied at
// its boundary (T2).

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import * as RN from 'react-native';
import { usePartnerSession, EMPTY_PARTNER_SESSION } from '../../hooks/usePartnerSession';
import { WorkoutService } from '../../services/workoutService';
import { ok } from '../../utils/supabase/repositories';
import { useAuthStore, useNetworkStore } from '../../stores';
import type { SessionWithDetails } from '../../shared/types';

function session(id: string, _ended: boolean): SessionWithDetails {
  return {
    id,
    userId: 'user-2',
    startedAt: '2026-12-22T10:00:00.000Z',
    note: null,
    splitDay: 1,
    exercises: [],
    cardio: [],
  } as SessionWithDetails;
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
    const { result } = renderHook(() => usePartnerSession());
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
    const { result } = renderHook(() => usePartnerSession());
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
    const { result } = renderHook(() => usePartnerSession());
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
    const { result } = renderHook(() => usePartnerSession());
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
    const { result } = renderHook(() => usePartnerSession());
    await waitFor(() => expect(result.current.known).toBe(true));
    fail = true;
    await act(async () => { await result.current.refresh(); });
    expect(result.current.running).toBe(true);
    expect(result.current.session?.id).toBe('s-run');
    expect(result.current.loading).toBe(false);
  });
});
