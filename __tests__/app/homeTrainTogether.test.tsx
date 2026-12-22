// __tests__/app/homeTrainTogether.test.tsx
// TRAIN TOGETHER (P3, the way in): Home (app/index.tsx) prints one row
// under the session card while the partner's session runs and the
// lifter's own session (open or not) has no partner session attached:
// `Train together` with `Tina's session is running.` beside it, the
// index's own row grammar, the chevron. Not when the partner's session
// ended, not without a partner, not when a partner session is already
// attached. One tap attaches the partner's session (the draft's field
// when a session is open, the pending attach when none is) and opens
// the workout screen: the running session, else the Start Workout
// picker. A lifter without a partner sees Home exactly as before (the
// tree is compared with the tree the empty partner context prints). The
// service is spied at its boundary (T2); navigation is read off the
// expo-router mock (setup.ts).

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { router } from 'expo-router';
import { ThemeProvider, ToastProvider } from '../../context';
import { WorkoutService } from '../../services/workoutService';
import { ok } from '../../utils/supabase/repositories';
import { queryKeys } from '../../lib/react-query';
import { useAuthStore, useNetworkStore } from '../../stores';
import { useWorkoutStore, type DraftSession } from '../../stores/workoutStore';
import HomeScreen from '../../app/index';
import type { SessionWithDetails } from '../../shared/types';

const PARTNER_SESSION = 's-tina-running';

function partnerSession(): SessionWithDetails {
  return {
    id: PARTNER_SESSION,
    userId: 'user-2',
    startedAt: '2026-12-22T10:00:00.000Z',
    note: null,
    splitDay: 1,
    exercises: [],
    cardio: [],
  } as SessionWithDetails;
}

function pastSession(): SessionWithDetails {
  return {
    id: 'sess-past',
    userId: 'u1',
    startedAt: '2026-12-20T10:00:00.000Z',
    note: null,
    splitDay: 1,
    exercises: [],
    cardio: [],
  } as SessionWithDetails;
}

function openDraft(partnerSessionId: string | null): DraftSession {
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
    partnerSessionId,
  };
}

/** react-native-web prints `testid`, not `data-testid`: the DOM is read directly. */
function byTestId(view: ReturnType<typeof render>, id: string): HTMLElement | null {
  return view.container.querySelector(`[testid="${id}"]`);
}

async function findTestId(view: ReturnType<typeof render>, id: string): Promise<HTMLElement> {
  return waitFor(() => {
    const el = byTestId(view, id);
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
}

let clock = 0;
/** Set just before a tap: the clock jumps monotonically so
 *  NavigationHelper's 400ms duplicate-push guard never drops an
 *  expected push between tests. */
const jumpClock = () => {
  const realNow = Date.now.bind(Date);
  vi.spyOn(Date, 'now').mockImplementation(() => realNow() + ++clock * 1000);
};

function renderHome() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  qc.setQueryData(queryKeys.profile.current(), {
    id: 'u1',
    displayName: 'Lifter',
    restDays: [],
    sickDays: [],
    weightUnit: 'lb',
    createdAt: 'x',
  });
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

/** The partner linked and running (or not), the service at its boundary.
 *  The history read answers with one past session so the hub renders. */
function linkPartner(opts: { running: boolean; name?: string | null }) {
  vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
  vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(
    ok(opts.running ? partnerSession() : null),
  );
  vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
    opts.name === null
      ? ({ success: false, error: { code: 'NETWORK_ERROR', message: 'offline' } } as never)
      : ok({ displayName: opts.name ?? 'Tina', weightUnit: 'kg' }),
  );
  vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([pastSession()]));
}

describe('Home - the way in (train together, P3)', () => {
  beforeEach(() => {
    useNetworkStore.setState({ isOnline: true });
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useWorkoutStore.getState().resetSession();
    vi.mocked(router.push).mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().reset();
    useWorkoutStore.getState().resetSession();
  });

  it("prints the row while the partner's session runs and nothing is attached, and one tap opens the Start Workout picker attached", async () => {
    linkPartner({ running: true });
    // P1's server open at Start Workout: refused here, nothing reaches the database.
    vi.spyOn(WorkoutService, 'startSession').mockResolvedValue(
      { success: false, error: { code: 'NETWORK_ERROR', message: 'offline' } } as never,
    );
    const view = renderHome();
    const row = await findTestId(view, 'home-train-together');
    await findTestId(view, 'home-start');
    expect(byTestId(view, 'home-resume')).toBeNull();
    expect(row.getAttribute('aria-label')).toBe("Tina's session is running. Train together");
    expect(row.textContent).toBe("Train togetherTina's session is running.");
    // The row sits right under the session card.
    const order = Array.from(view.container.querySelectorAll('[testid]')).map((el) =>
      el.getAttribute('testid'),
    );
    expect(order.indexOf('home-train-together')).toBe(order.indexOf('home-start') + 1);

    jumpClock();
    fireEvent.click(row);
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBe(PARTNER_SESSION);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/split-selection');

    // The picker starts the session: it opens attached, the pending is consumed.
    useWorkoutStore.getState().startSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 1,
    });
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe(PARTNER_SESSION);
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    // Attached: the row is gone.
    await waitFor(() => expect(byTestId(view, 'home-train-together')).toBeNull());
  });

  it("with the lifter's own session running: the row prints, the tap attaches the draft and opens the workout screen", async () => {
    linkPartner({ running: true });
    useWorkoutStore.setState({ draft: openDraft(null), isSessionActive: true });
    const view = renderHome();
    const row = await findTestId(view, 'home-train-together');
    await findTestId(view, 'home-resume');

    jumpClock();
    fireEvent.click(row);
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe(PARTNER_SESSION);
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/workout-detail');
    await waitFor(() => expect(byTestId(view, 'home-train-together')).toBeNull());
  });

  it("does not print the row when the partner's session has ended", async () => {
    linkPartner({ running: false });
    const view = renderHome();
    await waitFor(() => expect(WorkoutService.getRunningSession).toHaveBeenCalled());
    await findTestId(view, 'home-start');
    await waitFor(() => expect(WorkoutService.getUserFacts).toHaveBeenCalled());
    expect(byTestId(view, 'home-train-together')).toBeNull();
    expect(view.container.textContent).not.toContain('Train together');
    expect(view.container.textContent).not.toContain('session is running');
  });

  it('does not print the row when no partner is linked', async () => {
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    const running = vi.spyOn(WorkoutService, 'getRunningSession');
    const view = renderHome();
    await findTestId(view, 'home-start');
    await waitFor(() => expect(WorkoutService.resolveTrainingPartner).toHaveBeenCalled());
    expect(running).not.toHaveBeenCalled();
    expect(byTestId(view, 'home-train-together')).toBeNull();
    expect(view.container.textContent).not.toContain('Train together');
  });

  it('does not print the row when a partner session is already attached', async () => {
    linkPartner({ running: true });
    useWorkoutStore.setState({ draft: openDraft(PARTNER_SESSION), isSessionActive: true });
    const view = renderHome();
    await waitFor(() => expect(WorkoutService.getRunningSession).toHaveBeenCalled());
    await findTestId(view, 'home-resume');
    await waitFor(() => expect(WorkoutService.getUserFacts).toHaveBeenCalled());
    expect(byTestId(view, 'home-train-together')).toBeNull();
  });

  it("a name that cannot be read says Partner: Partner's session is running.", async () => {
    linkPartner({ running: true, name: null });
    const view = renderHome();
    const row = await findTestId(view, 'home-train-together');
    expect(row.getAttribute('aria-label')).toBe("Partner's session is running. Train together");
    expect(row.textContent).toBe("Train togetherPartner's session is running.");
  });

  it('a lifter without a partner: the tree is byte-identical before and after the partner read answers, and carries nothing new', async () => {
    // The partner read is held back so the tree can be taken on both
    // sides of it: the empty partner context prints nothing, so the
    // tree is the tree Home printed before the way in existed.
    let answer: (id: string | null) => void = () => {};
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockImplementation(
      () => new Promise<string | null>((resolve) => { answer = resolve; }),
    );
    const running = vi.spyOn(WorkoutService, 'getRunningSession');
    const facts = vi.spyOn(WorkoutService, 'getUserFacts');
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([pastSession()]));
    const view = renderHome();
    await findTestId(view, 'home-start');
    await waitFor(() => expect(WorkoutService.resolveTrainingPartner).toHaveBeenCalled());
    await waitFor(() => expect(byTestId(view, 'recent-sess-past')).not.toBeNull());
    const before = view.container.innerHTML;
    expect(before).not.toContain('train-together');
    expect(before).not.toContain('Train together');
    expect(before).not.toContain('session is running');

    answer(null);
    await waitFor(() => expect(running).not.toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(view.container.innerHTML).toBe(before);
    expect(running).not.toHaveBeenCalled();
    expect(facts).not.toHaveBeenCalled();
  });
});
