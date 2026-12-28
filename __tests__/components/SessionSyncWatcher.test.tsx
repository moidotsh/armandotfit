// __tests__/components/SessionSyncWatcher.test.tsx
// A partner set the phone could not write is retried while the app is
// in front (owner, 2026-12-27): the watcher flushes the save queue when
// the app returns to the front and on every partner-set tick, only
// while online. The real queue carries the set; the service write is
// spied at its boundary (T2).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as RN from 'react-native';
import { ToastProvider } from '../../context';
import { SessionSyncWatcher } from '../../components/composed';
import { WorkoutService, sessionSaveQueue } from '../../services';
import { PARTNER_SET_POLL_MS } from '../../hooks';
import { useNetworkStore } from '../../stores';
import { ok } from '../../utils/supabase/repositories';

/** One set the phone queued for Tina: 61.5 kg x 10, her session. */
function queueHerSet(): void {
  sessionSaveQueue.enqueuePartnerSet({
    sessionId: 'sess-tina',
    exercise: { exerciseName: 'Lat Pulldown' },
    setup: { setupLabel: null, loadBasis: 'total', loadUnit: 'kg', eachSide: false },
    set: { weight: 61.5, reps: 10 },
  });
}

describe('SessionSyncWatcher: a queued partner set retries while the app is in front', () => {
  // The AppState 'change' listener and its handle, captured so the test
  // drives the front-return the way the app does.
  let onAppState: ((state: string) => void) | null = null;
  let removes: ReturnType<typeof vi.fn>[] = [];

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    sessionSaveQueue.reset();
    useNetworkStore.setState({ isOnline: true });
    onAppState = null;
    removes = [];
    vi.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, handler) => {
      onAppState = handler as (state: string) => void;
      const remove = vi.fn();
      removes.push(remove);
      return { remove };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionSaveQueue.reset();
    useNetworkStore.setState({ isOnline: true });
  });

  function renderWatcher() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <SessionSyncWatcher />
        </ToastProvider>
      </QueryClientProvider>,
    );
  }

  it("lands on 'active' and on the tick while online", async () => {
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner').mockResolvedValue(
      ok({ loggedExerciseId: 'le-tina-1', queued: false }),
    );
    const { unmount } = renderWatcher();
    // The boot flush meets an empty queue: nothing is written.
    await act(async () => {
      await Promise.resolve();
    });
    expect(logSpy).not.toHaveBeenCalled();
    expect(onAppState).not.toBeNull();

    // Back to the front: her queued set lands.
    queueHerSet();
    await act(async () => {
      onAppState?.('active');
    });
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    expect(logSpy.mock.calls[0][0]).toBe('sess-tina');
    expect(logSpy.mock.calls[0][3]).toEqual({ weight: 61.5, reps: 10 });
    expect(sessionSaveQueue.count()).toBe(0);

    // The tick, with the app left in front: the next one lands too.
    queueHerSet();
    logSpy.mockClear();
    await act(async () => {
      vi.advanceTimersByTime(PARTNER_SET_POLL_MS);
    });
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    expect(sessionSaveQueue.count()).toBe(0);
    unmount();
    expect(removes[0]).toHaveBeenCalled();
  });

  it('is not flushed while offline: no listener, no tick; the reconnect flush lands it', async () => {
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner').mockResolvedValue(
      ok({ loggedExerciseId: 'le-tina-1', queued: false }),
    );
    const { unmount } = renderWatcher();
    await act(async () => {
      await Promise.resolve();
    });

    useNetworkStore.setState({ isOnline: false });
    // Offline: the front listener is gone, the tick is cleared.
    await act(async () => {
      await Promise.resolve();
    });
    expect(removes[0]).toHaveBeenCalledTimes(1);
    queueHerSet();
    await act(async () => {
      vi.advanceTimersByTime(PARTNER_SET_POLL_MS * 3);
    });
    expect(logSpy).not.toHaveBeenCalled();
    expect(sessionSaveQueue.count()).toBe(1);

    // Online again: the reconnect flush lands it.
    useNetworkStore.setState({ isOnline: true });
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    expect(sessionSaveQueue.count()).toBe(0);
    unmount();
  });
});
