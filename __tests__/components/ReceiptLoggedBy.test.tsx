// __tests__/components/ReceiptLoggedBy.test.tsx
// TRAIN TOGETHER (P3, the marks): the receipt (components/composed/
// Receipt.tsx) prints `logged by Tina` under the caption of every lift
// the partner typed into the owner's session (loggedBy set, not the
// owner), the partner's display name read through resolveTrainingPartner
// and getUserFacts; the owner's own rows print nothing; a name that
// cannot be read prints `logged by your partner`. A lifter without a
// partner reads nothing and the receipt is as it was: a session with no
// partner-typed row never asks for the partner, and the tree is the same
// with or without one. The service is spied at its boundary (T2).

import React from 'react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { Receipt } from '../../components/composed/Receipt';
import { WorkoutService } from '../../services/workoutService';
import { ok } from '../../utils/supabase/repositories';
import { useAuthStore, useNetworkStore } from '../../stores';
import type { LoggedExercise, SessionWithDetails } from '../../shared/types';

function lift(id: string, name: string, loggedBy: string | null): LoggedExercise {
  return {
    id,
    sessionId: 'sess-1',
    exerciseId: `ex-${id}`,
    exerciseName: name,
    position: 1,
    tags: [],
    setupLabel: null,
    loadBasis: 'total',
    loadUnit: 'lb',
    eachSide: null,
    note: null,
    rating: null,
    loggedBy,
    sets: [{ id: `set-${id}`, loggedExerciseId: id, position: 1, reps: 10, weight: 60, note: null }],
  } as unknown as LoggedExercise;
}

function makeSession(loggedBys: Array<string | null>): SessionWithDetails {
  return {
    id: 'sess-1',
    userId: 'user-1',
    startedAt: '2026-12-10T18:00:00.000Z',
    note: null,
    splitDay: 2,
    exercises: loggedBys.map((by, i) => lift(`ex-${i + 1}`, `Lift ${i + 1}`, by)),
    cardio: [],
  } as unknown as SessionWithDetails;
}

async function renderReceipt(session: SessionWithDetails) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.profile.current(), {
    id: 'user-1', displayName: 'Lifter', restDays: [], dynamicRestDays: 0, daysOff: [], weightUnit: 'lb', createdAt: 'x',
  });
  qc.setQueryData(queryKeys.workouts.detail('sess-1'), session);
  qc.setQueryData(queryKeys.workouts.history(), []);
  const view = render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <Receipt id="sess-1" />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => {
    expect(view.container.querySelector('[testid="receipt-grid"]')).not.toBeNull();
  });
  return view;
}

/** react-native-web prints `testid`, not `data-testid`: the DOM is read directly. */
type Mark = { testId: string; text: string };
function marks(view: ReturnType<typeof render>): Mark[] {
  return Array.from(view.container.querySelectorAll('[testid^="receipt-logged-by-"]')).map(
    (el) => ({ testId: el.getAttribute('testid') ?? '', text: el.textContent ?? '' }),
  );
}

describe('Receipt - the marks (train together, P3)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().reset();
  });

  it("prints logged by Tina on the partner's rows and nothing on the owner's", async () => {
    useNetworkStore.setState({ isOnline: true });
    useAuthStore.getState().setSession({ userId: 'user-1', email: 'lifter@example.com' });
    const resolve = vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    const facts = vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' }),
    );
    const view = await renderReceipt(makeSession([null, 'user-2', null, 'user-2']));
    await waitFor(() => expect(marks(view).length).toBe(2));
    expect(marks(view)).toEqual([
      { testId: 'receipt-logged-by-2', text: 'logged by Tina' },
      { testId: 'receipt-logged-by-4', text: 'logged by Tina' },
    ]);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(facts).toHaveBeenCalledWith('user-2');
    // The mark sits in the lift's own station cell, under its caption.
    for (const { testId: id } of marks(view)) {
      const n = id.slice('receipt-logged-by-'.length);
      const cell = view.container.querySelector(`[testid="receipt-basis-ex-${n}"]`)?.parentElement;
      expect(cell).not.toBeNull();
      expect(cell!.textContent).toContain(`logged by Tina`);
    }
  });

  it('a name that cannot be read prints logged by your partner', async () => {
    useNetworkStore.setState({ isOnline: true });
    useAuthStore.getState().setSession({ userId: 'user-1', email: 'lifter@example.com' });
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      { success: false, error: { code: 'NETWORK_ERROR', message: 'offline' } } as never,
    );
    const view = await renderReceipt(makeSession(['user-2', null]));
    await waitFor(() => expect(marks(view).length).toBe(1));
    expect(marks(view)).toEqual([{ testId: 'receipt-logged-by-1', text: 'logged by your partner' }]);
  });

  it('a lifter without a partner: nothing is read for the partner and nothing prints', async () => {
    useNetworkStore.setState({ isOnline: true });
    useAuthStore.getState().setSession({ userId: 'user-1', email: 'lifter@example.com' });
    const resolve = vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    const facts = vi.spyOn(WorkoutService, 'getUserFacts');
    const view = await renderReceipt(makeSession([null, 'user-2']));
    await waitFor(() => expect(resolve).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(facts).not.toHaveBeenCalled();
    expect(marks(view)).toEqual([]);
    expect(view.container.textContent).not.toContain('logged by');
  });

  it('a session with no partner-typed row never asks for the partner, with or without one: the receipt is as it was', async () => {
    useNetworkStore.setState({ isOnline: true });
    useAuthStore.getState().setSession({ userId: 'user-1', email: 'lifter@example.com' });
    const resolve = vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' }),
    );
    const withPartner = await renderReceipt(makeSession([null, null]));
    await new Promise((r) => setTimeout(r, 50));
    expect(resolve).not.toHaveBeenCalled();
    expect(marks(withPartner)).toEqual([]);
    const html = withPartner.container.innerHTML;
    withPartner.unmount();

    vi.restoreAllMocks();
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    const withoutPartner = await renderReceipt(makeSession([null, null]));
    await new Promise((r) => setTimeout(r, 50));
    expect(WorkoutService.resolveTrainingPartner).not.toHaveBeenCalled();
    expect(withoutPartner.container.innerHTML).toBe(html);
    expect(html).not.toContain('logged by');
  });
});
