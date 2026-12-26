// __tests__/app/homeTrainTogether.test.tsx
// TRAIN TOGETHER (P3, the way in; Q6, foolproof): Home (app/index.tsx)
// prints one row under the session card WHENEVER a partner is linked
// and the lifter's own session (open or not) has no partner session
// attached - running or not, loading or not: `Train together` with
// `Tina's session is running` (ink) or `Tina has not started yet` (the
// muted ink) beside it, the index's own row grammar, the chevron, the
// a11y label naming the state. One tap opens the workout screen (the
// running session, else the Start Workout picker), sets the intent to
// train together (trainTogetherWanted, taken by the next startSession)
// and, while she runs, attaches the partner's session as today (the
// draft's field when a session is open, the pending attach when none
// is). Not without a partner, not when a partner session is already
// attached. A lifter without a partner sees Home exactly as before
// (the tree is compared with the tree the empty partner context
// prints). The service is spied at its boundary (T2); navigation is
// read off the expo-router mock (setup.ts).

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { router } from 'expo-router';
import { ThemeProvider, ToastProvider } from '../../context';
import { WorkoutService } from '../../services/workoutService';
import { ok, type RepositoryResult } from '../../utils/supabase/repositories';
import { queryKeys } from '../../lib/react-query';
import { useAuthStore, useNetworkStore } from '../../stores';
import { useWorkoutStore, type DraftSession } from '../../stores/workoutStore';
import { theme } from '../../constants';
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

/** The flattened style prop of a rendered element (React's props on the node). */
function flattenedStyle(el: Element | null | undefined): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  const raw = (el as unknown as Record<string, { style?: unknown }>)[key]?.style;
  const out: Record<string, unknown> = {};
  const visit = (item: unknown) => {
    if (!item) return;
    if (Array.isArray(item)) { for (const child of item) visit(child); return; }
    if (typeof item === 'object') Object.assign(out, item);
  };
  visit(raw);
  return out;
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
    dynamicRestDays: 0,
    daysOff: [],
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

describe('Home - the way in (train together, P3 and Q6)', () => {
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

  it("Q6-1. linked, her session running: the row reads Tina's session is running in ink; one tap attaches (today), sets the intent and opens the Start Workout picker, and the next startSession takes both", async () => {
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
    expect(row.textContent).toBe("Train togetherTina's session is running");
    const caption = byTestId(view, 'home-train-together-caption');
    expect(caption?.textContent).toBe("Tina's session is running");
    // Ink while her session runs.
    expect(flattenedStyle(caption).color).toBe(theme.colors.light.text);
    // The row sits right under the session card.
    const order = Array.from(view.container.querySelectorAll('[testid]')).map((el) =>
      el.getAttribute('testid'),
    );
    expect(order.indexOf('home-train-together')).toBe(order.indexOf('home-start') + 1);

    jumpClock();
    fireEvent.click(row);
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBe(PARTNER_SESSION);
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(true);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/split-selection');

    // The picker starts the session: it opens attached AND wanting it,
    // both pendings consumed.
    useWorkoutStore.getState().startSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 1,
    });
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe(PARTNER_SESSION);
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(true);
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);
    // Attached: the row is gone.
    await waitFor(() => expect(byTestId(view, 'home-train-together')).toBeNull());
  });

  it("Q6-2. linked, running, the lifter's own session open: the tap attaches the draft, sets the intent and opens the workout screen", async () => {
    linkPartner({ running: true });
    useWorkoutStore.setState({ draft: openDraft(null), isSessionActive: true });
    const view = renderHome();
    const row = await findTestId(view, 'home-train-together');
    await findTestId(view, 'home-resume');
    expect(row.textContent).toBe("Train togetherTina's session is running");

    jumpClock();
    fireEvent.click(row);
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe(PARTNER_SESSION);
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(true);
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/workout-detail');
    await waitFor(() => expect(byTestId(view, 'home-train-together')).toBeNull());
  });

  it("Q6-3. linked, not running: the row reads Tina has not started yet in the muted ink; the tap sets the intent alone and opens the picker; the next startSession takes it", async () => {
    linkPartner({ running: false });
    const view = renderHome();
    const row = await findTestId(view, 'home-train-together');
    await findTestId(view, 'home-start');
    await waitFor(() => expect(WorkoutService.getUserFacts).toHaveBeenCalled());
    expect(row.textContent).toBe("Train togetherTina has not started yet");
    expect(row.getAttribute('aria-label')).toBe('Tina has not started yet. Train together');
    const caption = byTestId(view, 'home-train-together-caption');
    expect(caption?.textContent).toBe('Tina has not started yet');
    // The muted ink: not running is not yet.
    expect(flattenedStyle(caption).color).toBe(theme.colors.light.textMuted);

    jumpClock();
    fireEvent.click(row);
    expect(useWorkoutStore.getState().draft).toBeNull();
    // Nothing to attach yet: the intent alone.
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(true);
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith('/split-selection');

    useWorkoutStore.getState().startSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 1,
    });
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(true);
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);
    // A session is open now and nothing attached: the row still prints.
    expect(byTestId(view, 'home-train-together')).not.toBeNull();
  });

  it("Q6-4. while the partner context is still loading the row already prints: never a blank, and the caption follows when the read answers", async () => {
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    let answer: (s: RepositoryResult<SessionWithDetails | null>) => void = () => {};
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(
      () => new Promise<RepositoryResult<SessionWithDetails | null>>((resolve) => { answer = resolve; }),
    );
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([pastSession()]));
    const view = renderHome();
    const row = await findTestId(view, 'home-train-together');
    await findTestId(view, 'home-start');
    // Loading: the fallback name, the not-started state - never a blank.
    expect(row.textContent).toBe('Train togetherPartner has not started yet');
    expect(row.getAttribute('aria-label')).toBe('Partner has not started yet. Train together');

    // The read answers: she runs, in her own name, in ink.
    answer(ok(partnerSession()));
    await waitFor(() => expect(row.textContent).toBe("Train togetherTina's session is running"));
    expect(row.getAttribute('aria-label')).toBe("Tina's session is running. Train together");
    expect(flattenedStyle(byTestId(view, 'home-train-together-caption')).color).toBe(theme.colors.light.text);
  });

  it("Q6-5. her session ended: the row stays and reads Tina has not started yet (the way in is always there)", async () => {
    linkPartner({ running: false });
    const view = renderHome();
    const row = await findTestId(view, 'home-train-together');
    await findTestId(view, 'home-start');
    await waitFor(() => expect(WorkoutService.getUserFacts).toHaveBeenCalled());
    expect(row.textContent).toBe('Train togetherTina has not started yet');
    expect(view.container.textContent).not.toContain('session is running');
  });

  it('Q6-6. not linked: no row, no intent, nothing new (a lifter without a partner sees Home as before)', async () => {
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    const running = vi.spyOn(WorkoutService, 'getRunningSession');
    const view = renderHome();
    await findTestId(view, 'home-start');
    await waitFor(() => expect(WorkoutService.resolveTrainingPartner).toHaveBeenCalled());
    expect(running).not.toHaveBeenCalled();
    expect(byTestId(view, 'home-train-together')).toBeNull();
    expect(view.container.textContent).not.toContain('Train together');
    expect(view.container.textContent).not.toContain('has not started yet');
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);
    expect(useWorkoutStore.getState().draft).toBeNull();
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

  it("Q6-7. a name that cannot be read says Partner, in either state", async () => {
    linkPartner({ running: true, name: null });
    const running = renderHome();
    const row = await findTestId(running, 'home-train-together');
    expect(row.getAttribute('aria-label')).toBe("Partner's session is running. Train together");
    expect(row.textContent).toBe("Train togetherPartner's session is running");
    running.unmount();

    linkPartner({ running: false, name: null });
    const idle = renderHome();
    const idleRow = await findTestId(idle, 'home-train-together');
    await waitFor(() => expect(WorkoutService.getUserFacts).toHaveBeenCalled());
    expect(idleRow.textContent).toBe('Train togetherPartner has not started yet');
  });

  it('Q6-8. the update row (an old build says so) prints nothing while the probe fails', async () => {
    linkPartner({ running: true });
    const view = renderHome();
    await findTestId(view, 'home-train-together');
    await new Promise((r) => setTimeout(r, 50));
    expect(byTestId(view, 'home-update-available')).toBeNull();
    expect(view.container.textContent).not.toContain('A new version is available');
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
    expect(before).not.toContain('has not started yet');

    answer(null);
    await waitFor(() => expect(running).not.toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(view.container.innerHTML).toBe(before);
    expect(running).not.toHaveBeenCalled();
    expect(facts).not.toHaveBeenCalled();
  });
});

// Q16 (do my partner's day): under Train together, while she runs - her
// day is mine: `Same day as Tina`, said in place (no button, no
// chevron); another day: `Do Tina's day`, one tap sets the intent and
// opens the workout like Train together; after adopting: `Doing Tina's
// day`. No partner or no running session: no row.
describe('Home - do my partner\'s day (Q16)', () => {
  const HER_DAY = [
    { position: 1, exerciseName: 'Bench Press', setupLabel: null },
    { position: 2, exerciseName: 'Romanian Deadlift', setupLabel: null },
  ];

  function linkRunningPartner(opts: { partner?: boolean; plan?: typeof HER_DAY }) {
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(opts.partner === false ? null : 'user-2');
    const session = partnerSession();
    session.plan = opts.plan === undefined ? HER_DAY : opts.plan;
    vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(session));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' }),
    );
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([pastSession()]));
  }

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

  it("Q16-1. her day is not mine: `Do Tina's day` with the chevron, right under Train together; the tap sets the intent and opens the picker; the next startSession takes it", async () => {
    linkRunningPartner({});
    const view = renderHome();
    const row = await findTestId(view, 'home-partner-day');
    await findTestId(view, 'home-start');
    expect(row.textContent).toBe("Do Tina's day");
    expect(row.getAttribute('aria-label')).toBe("Do Tina's day");
    const order = Array.from(view.container.querySelectorAll('[testid]')).map((el) =>
      el.getAttribute('testid'),
    );
    expect(order.indexOf('home-partner-day')).toBe(order.indexOf('home-train-together-caption') + 1);
    expect(byTestId(view, 'home-partner-day-same')).toBeNull();

    jumpClock();
    fireEvent.click(row);
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(useWorkoutStore.getState().pendingAdoptPartnerDay).toBe(true);
    expect(router.push).toHaveBeenCalledWith('/split-selection');

    useWorkoutStore.getState().startSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 1,
    });
    expect(useWorkoutStore.getState().draft?.adoptPartnerDayWanted).toBe(true);
    expect(useWorkoutStore.getState().pendingAdoptPartnerDay).toBe(false);
  });

  it("Q16-2. with my session open and another day: the tap sets the intent on the draft and opens the workout", async () => {
    linkRunningPartner({});
    useWorkoutStore.setState({ draft: openDraft(null), isSessionActive: true });
    const view = renderHome();
    const row = await findTestId(view, 'home-partner-day');
    await findTestId(view, 'home-resume');
    jumpClock();
    fireEvent.click(row);
    expect(useWorkoutStore.getState().draft?.adoptPartnerDayWanted).toBe(true);
    expect(useWorkoutStore.getState().pendingAdoptPartnerDay).toBe(false);
    expect(router.push).toHaveBeenCalledWith('/workout-detail');
  });

  it("Q16-3. the same day: `Same day as Tina` in the muted ink, not a button, no chevron", async () => {
    linkRunningPartner({});
    const draft = openDraft(PARTNER_SESSION);
    draft.exercises = HER_DAY.map((s, i) => ({
      localId: `e${i}`,
      exerciseSlug: '',
      exerciseName: s.exerciseName,
      position: i + 1,
      authoredLabel: null,
      setupLabel: null,
      loadBasis: 'total' as const,
      loadUnit: null,
      eachSide: null,
      targetRx: null,
      rating: null,
      note: null,
      sets: [],
    }));
    useWorkoutStore.setState({ draft, isSessionActive: true });
    const view = renderHome();
    const row = await findTestId(view, 'home-partner-day-same');
    await findTestId(view, 'home-resume');
    expect(row.textContent).toBe('Same day as Tina');
    expect(row.getAttribute('aria-label')).toBe("You are already doing Tina's day");
    expect(row.getAttribute('role')).not.toBe('button');
    expect(flattenedStyle(row.firstElementChild).color).toBe(theme.colors.light.textMuted);
    expect(byTestId(view, 'home-partner-day')).toBeNull();
    expect(view.container.textContent).not.toContain("Do Tina's day");
  });

  it("Q16-4. after adopting: `Doing Tina's day` in the muted ink, not a button", async () => {
    linkRunningPartner({});
    useWorkoutStore.setState({
      draft: { ...openDraft(PARTNER_SESSION), adoptedPartnerDay: true },
      isSessionActive: true,
    });
    const view = renderHome();
    const row = await findTestId(view, 'home-partner-day-doing');
    await findTestId(view, 'home-resume');
    expect(row.textContent).toBe("Doing Tina's day");
    expect(row.getAttribute('role')).not.toBe('button');
    expect(flattenedStyle(row.firstElementChild).color).toBe(theme.colors.light.textMuted);
    expect(byTestId(view, 'home-partner-day')).toBeNull();
  });

  it('Q16-5. no partner, or no running session: no row at all', async () => {
    linkRunningPartner({ partner: false });
    const none = renderHome();
    await findTestId(none, 'home-start');
    await waitFor(() => expect(WorkoutService.resolveTrainingPartner).toHaveBeenCalled());
    expect(none.container.textContent).not.toContain("Tina's day");
    none.unmount();

    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(null));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(ok({ displayName: 'Tina', weightUnit: 'kg' }));
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([pastSession()]));
    const idle = renderHome();
    const together = await findTestId(idle, 'home-train-together');
    await waitFor(() => expect(together.textContent).toBe("Train togetherTina has not started yet"));
    expect(byTestId(idle, 'home-partner-day')).toBeNull();
    expect(idle.container.textContent).not.toContain("Tina's day");
  });
});
