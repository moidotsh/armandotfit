// __tests__/app/coupleTrainTogether.test.tsx
// TRAIN TOGETHER (P3, the way in): the couple page (app/couple.tsx)
// prints the same row as Home's at the top of its live section, the same
// words and rule: `Train together` with `Tina's session is running.`
// while the partner's session runs and no partner session is attached;
// not when it ended, not when one is attached. One tap attaches the
// partner's session and opens the workout screen, the running session
// or else the Start Workout picker. A lifter without a partner (the
// live section absent) sees the page exactly as before: the tree is
// byte-identical before and after the partner read answers. The service
// is spied at its boundary (T2); the partner link and the recent
// sessions ride the query cache; navigation is read off the expo-router
// mock (setup.ts).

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
import CoupleScreen from '../../app/couple';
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

/** The page with the partner link in the cache (the live section) or without one. */
function renderCouple(opts: { linked: boolean }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  if (opts.linked) {
    qc.setQueryData(queryKeys.partner.current(), {
      partnerId: 'user-2',
      partnerDisplayName: 'Tina',
      connectedAt: '2026-12-01T00:00:00.000Z',
    });
    qc.setQueryData(queryKeys.partner.sessions(), []);
  }
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <CoupleScreen />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** The partner linked and running (or not), the service at its boundary. */
function linkPartner(opts: { running: boolean }) {
  vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
  vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(
    ok(opts.running ? partnerSession() : null),
  );
  vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
    ok({ displayName: 'Tina', weightUnit: 'kg' }),
  );
  vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
}

describe('The couple page - the way in (train together, P3)', () => {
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

  it("prints the row at the top of the live section while the partner's session runs, and one tap opens the Start Workout picker attached", async () => {
    linkPartner({ running: true });
    const view = renderCouple({ linked: true });
    const row = await findTestId(view, 'couple-train-together');
    expect(row.getAttribute('aria-label')).toBe("Tina's session is running. Train together");
    expect(row.textContent).toBe("Train togetherTina's session is running.");
    // The first row of the live section: right after its fact line.
    const training = Array.from(view.container.querySelectorAll('text')).find(
      (el) => el.textContent === 'The Training',
    );
    expect(training).not.toBeNull();
    const section = training!.parentElement!;
    const children = Array.from(section.children);
    const rowIndex = children.indexOf(row);
    expect(rowIndex).toBe(2);
    expect(children[1].textContent).toContain('Tina');

    jumpClock();
    fireEvent.click(row);
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBe(PARTNER_SESSION);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/split-selection');
  });

  it("with the lifter's own session running: the tap attaches the draft and opens the workout screen", async () => {
    linkPartner({ running: true });
    useWorkoutStore.setState({ draft: openDraft(null), isSessionActive: true });
    const view = renderCouple({ linked: true });
    const row = await findTestId(view, 'couple-train-together');
    jumpClock();
    fireEvent.click(row);
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe(PARTNER_SESSION);
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    expect(router.push).toHaveBeenCalledWith('/workout-detail');
  });

  it("does not print the row when the partner's session has ended", async () => {
    linkPartner({ running: false });
    const view = renderCouple({ linked: true });
    await findTestId(view, 'couple-mode');
    await waitFor(() => expect(WorkoutService.getUserFacts).toHaveBeenCalled());
    expect(byTestId(view, 'couple-train-together')).toBeNull();
    expect(view.container.textContent).not.toContain('Train together');
  });

  it('does not print the row when a partner session is already attached', async () => {
    linkPartner({ running: true });
    useWorkoutStore.setState({ draft: openDraft(PARTNER_SESSION), isSessionActive: true });
    const view = renderCouple({ linked: true });
    await waitFor(() => expect(WorkoutService.getUserFacts).toHaveBeenCalled());
    expect(byTestId(view, 'couple-train-together')).toBeNull();
  });

  it('a lifter without a partner: the tree is byte-identical before and after the partner read answers, and carries nothing new', async () => {
    let answer: (id: string | null) => void = () => {};
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockImplementation(
      () => new Promise<string | null>((resolve) => { answer = resolve; }),
    );
    const running = vi.spyOn(WorkoutService, 'getRunningSession');
    const view = renderCouple({ linked: false });
    await findTestId(view, 'couple-mode');
    await waitFor(() => expect(WorkoutService.resolveTrainingPartner).toHaveBeenCalled());
    const before = view.container.innerHTML;
    expect(before).not.toContain('The Training');
    expect(before).not.toContain('train-together');
    expect(before).not.toContain('Train together');

    answer(null);
    await new Promise((r) => setTimeout(r, 50));
    expect(view.container.innerHTML).toBe(before);
    expect(running).not.toHaveBeenCalled();
  });
});
