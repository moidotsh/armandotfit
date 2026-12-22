// __tests__/components/FloorTrainTogether.test.tsx
// TRAIN TOGETHER (P2, owner decision 2026-12-22): one station, two
// lifters - the switch on the Floor. The service module is mocked at its
// boundary (spied, T2): the partner link, the running session, the facts,
// the history and the partner write path. The signed-in lifter's own reads
// come from the query cache as every Floor test does.
//   1. no partner, or none attached: the dock is as before, no switch,
//      and the interactive cap still sees 12 families;
//   2. attached and running: the switch renders with You selected; one
//      tap selects Tina;
//   3. on her side the unit, the step and the caption are hers (a kg
//      partner on a lb setup), the plan is hers, and the draft is
//      untouched after a set is logged;
//   4. Log set on her side calls logSetForPartner with her session, the
//      exercise, her setup facts and the set; a rating calls
//      updateLiftFields; her set rows list the returned set;
//   5. the station lines show both lifters' Last time and Today, and
//      `not today` for a lift she does not have;
//   6. the flip after a set, and the manual flip that stands;
//   7. when her session ends: the switch leaves, the queue is flushed,
//      the attached state clears.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, fireEvent, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as RN from 'react-native';
import { ThemeProvider, ToastProvider } from '../../context';
import { Floor } from '../../components/composed';
import { WorkoutService, sessionSaveQueue, COPY_MULTIPLY, COPY_RANGE_DASH } from '../../services';
import { ok } from '../../utils/supabase/repositories';
import * as utils from '../../utils';
import { queryKeys } from '../../lib/react-query';
import {
  useAuthStore,
  useDeloadStore,
  useProgramOverrideStore,
  useRestStore,
  useWorkoutStore,
  type DraftExercise,
} from '../../stores';
import type {
  Profile,
  SessionWithDetails,
  WeightUnit,
} from '../../shared/types';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const PARTNER_SESSION = 'sess-tina';

function makeProfile(weightUnit: WeightUnit): Profile {
  return {
    id: 'u1',
    displayName: 'Lifter',
    restDays: [],
    sickDays: [],
    weightUnit,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeQueryClient(weightUnit: WeightUnit = 'lb') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.profile.current(), makeProfile(weightUnit));
  qc.setQueryData(queryKeys.workouts.history(), [] as SessionWithDetails[]);
  return qc;
}

function renderFloor(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <Floor />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function makeExercise(overrides: Partial<DraftExercise> = {}): DraftExercise {
  return {
    localId: 'ex-1',
    exerciseSlug: 'lat-pulldown',
    exerciseName: 'Lat Pulldown',
    position: 1,
    authoredLabel: null,
    setupLabel: null,
    loadBasis: 'total',
    loadUnit: null,
    eachSide: null,
    setupTouched: true,
    targetRx: '3×8–10',
    note: null,
    rating: null,
    sets: [],
    ...overrides,
  };
}

function seedDraft(exercises: DraftExercise[], partnerSessionId: string | null) {
  useWorkoutStore.setState({
    draft: {
      date: '2026-12-22',
      day: 1,
      sessionMode: 'am',
      program: { kind: 'starter', program: 'ppl' },
      adHoc: true,
      notes: '',
      exercises,
      cardio: [],
      serverSessionId: null,
      partnerSessionId,
    },
    isSaving: false,
    sessionError: null,
    selectedExerciseLocalId: exercises[0]?.localId ?? null,
  });
}

/** Tina's running session: Lat Pulldown, 61.5 kg x 10 so far. */
function makePartnerSession(sets: number, id = PARTNER_SESSION): SessionWithDetails {
  return {
    id,
    userId: 'user-2',
    startedAt: '2026-12-22T10:00:00.000Z',
    note: null,
    splitDay: 1,
    exercises: [
      {
        id: 'le-tina-1',
        sessionId: id,
        exerciseId: 'ex-lat',
        position: 1,
        tags: [],
        setupLabel: null,
        loadBasis: 'total',
        loadUnit: 'kg',
        eachSide: null,
        note: null,
        rating: null,
        loggedBy: null,
        exerciseName: 'Lat Pulldown',
        sets: Array.from({ length: sets }, (_, i) => ({
          id: `set-tina-${i + 1}`,
          loggedExerciseId: 'le-tina-1',
          position: i + 1,
          reps: 10,
          weight: 61.5,
          note: null,
        })),
      },
    ],
    cardio: [],
  };
}

/** Tina's history: four rated sessions of 61.5 kg x 10, oldest first. */
function makePartnerHistory(): SessionWithDetails[] {
  return Array.from({ length: 4 }, (_, i) => ({
    id: `tina-hist-${i + 1}`,
    userId: 'user-2',
    startedAt: new Date(NOW.getTime() - (12 - i) * 86_400_000).toISOString(),
    note: null,
    splitDay: 1,
    exercises: [
      {
        id: `tina-hist-le-${i + 1}`,
        sessionId: `tina-hist-${i + 1}`,
        exerciseId: 'ex-lat',
        position: 1,
        tags: [],
        setupLabel: null,
        loadBasis: 'total' as const,
        loadUnit: 'kg' as const,
        eachSide: null,
        note: null,
        rating: 'right' as const,
        loggedBy: null,
        exerciseName: 'Lat Pulldown',
        sets: [
          {
            id: `tina-hist-set-${i + 1}`,
            loggedExerciseId: `tina-hist-le-${i + 1}`,
            position: 1,
            reps: 10,
            weight: 61.5,
            note: null,
          },
        ],
      },
    ],
    cardio: [],
  }));
}

function spyOnPartner(args: {
  partnerId?: string | null;
  running?: SessionWithDetails | null;
  facts?: { displayName: string; weightUnit: WeightUnit };
  history?: SessionWithDetails[];
}) {
  const running = args.running === undefined ? makePartnerSession(1) : args.running;
  vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(
    args.partnerId === undefined ? 'user-2' : args.partnerId,
  );
  vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async (userId) => {
    if (userId !== 'user-2') return ok(null);
    return ok(running);
  });
  vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
    ok(args.facts ?? { displayName: 'Tina', weightUnit: 'kg' }),
  );
  vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(
    ok(args.history ?? makePartnerHistory()),
  );
}

async function waitSwitch(container: HTMLElement) {
  await waitFor(
    () => expect(container.querySelector('[testid="logger-who"]')).not.toBeNull(),
    { timeout: 3000 },
  );
}

function selectedWho(container: HTMLElement): string | null {
  const cells = Array.from(container.querySelectorAll('[testid^="logger-who-"]'));
  const selected = cells.find(
    (cell) => (cell.getAttribute('accessibilitystate') ?? '').includes('selected:true'),
  );
  return selected?.getAttribute('testid') ?? null;
}

describe('Floor - train together (P2): the switch', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
    sessionSaveQueue.reset();
    // The log's haptics: the expo mock has no ImpactFeedbackStyle export.
    vi.spyOn(utils, 'hapticImpactLight').mockImplementation(() => {});
    vi.spyOn(utils, 'hapticImpactMedium').mockImplementation(() => {});
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 390,
      height: 844,
      scale: 2,
      fontScale: 1,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  it('1. no partner linked, or none attached: no switch on the dock, the dock as before, and the cap still sees 12', async () => {
    spyOnPartner({ partnerId: null });
    seedDraft([makeExercise()], null);
    const noPartner = renderFloor(makeQueryClient('lb'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(noPartner.container.querySelector('[testid="logger-who"]')).toBeNull();
    expect(noPartner.container.querySelector('[testid="armed-set"]')).not.toBeNull();
    const dockBefore = noPartner.container.querySelector('[testid="armed-set"]')?.innerHTML;
    noPartner.unmount();

    // Linked and running, but not attached: the same dock, byte for byte.
    spyOnPartner({});
    seedDraft([makeExercise()], null);
    const notAttached = renderFloor(makeQueryClient('lb'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(notAttached.container.querySelector('[testid="logger-who"]')).toBeNull();
    expect(notAttached.container.querySelector('[testid="armed-set"]')?.innerHTML).toBe(dockBefore);
    notAttached.unmount();

    // The cap: the idle Floor at 375x667 stays inside 12 families.
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    const capped = renderFloor(makeQueryClient('lb'));
    const buttons = Array.from(capped.container.querySelectorAll('[accessibilityrole="button"]'));
    const families = new Set(
      buttons.map((btn, idx) => {
        const tid = btn.getAttribute('testid') ?? btn.getAttribute('accessibilitylabel') ?? `btn-${idx}`;
        if (tid.endsWith('-dec') || tid.endsWith('-inc')) return 'armed-set-stepper-pair';
        return tid;
      }),
    );
    expect(families.size).toBeLessThanOrEqual(12);
  });

  it('2. attached and running: the switch renders with You selected; one tap selects Tina', async () => {
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    expect(container.querySelector('[testid="logger-who"]')?.getAttribute('accessibilityrole')).toBe(
      'radiogroup',
    );
    expect(container.querySelector('[testid="logger-who-you"] text')?.textContent).toBe('You');
    expect(container.querySelector('[testid="logger-who-partner"] text')?.textContent).toBe('Tina');
    expect(selectedWho(container)).toBe('logger-who-you');

    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    expect(selectedWho(container)).toBe('logger-who-partner');
  });

  it('3. on her side the unit, the step and the caption are hers, the plan is hers, and the draft is untouched after a set is logged', async () => {
    const logSpy = vi
      .spyOn(WorkoutService, 'logSetForPartner')
      .mockResolvedValue(ok({ loggedExerciseId: 'le-tina-1', queued: false }));
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    const draftBefore = JSON.stringify(useWorkoutStore.getState().draft);

    // On You: the pound setup, as before.
    expect(container.querySelector('[testid="armed-set-step-hint"]')?.textContent).toBe('Step 5 lb');
    expect(container.querySelector('[testid="armed-set-basis-caption"]')?.textContent).toBe('lb total');

    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);

    // Her side: kilograms (her row's unit, her profile's), the kg step,
    // the kg caption with no foreign figure after an equals sign.
    expect(container.querySelector('[testid="armed-set-step-hint"]')?.textContent).toBe('Step 2.5 kg');
    expect(container.querySelector('[testid="armed-set-basis-caption"]')?.textContent).toBe('kg total');
    expect(container.querySelector('[testid="armed-set-weight-tap"] text')?.textContent).toBe('61.5');
    expect(container.querySelector('[testid="armed-set-kicker"]')?.textContent).toContain('target 8–10');
    expect(container.querySelector('[testid="armed-set-kicker"]')?.textContent).toContain('Set 2');
    // The stepper steps her field by her step.
    fireEvent.click(container.querySelector('[testid="armed-set-weight-inc"]')!);
    expect(container.querySelector('[testid="armed-set-weight-tap"] text')?.textContent).toBe('64');

    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    const [sessionId, exercise, setup, set] = logSpy.mock.calls[0];
    expect(sessionId).toBe(PARTNER_SESSION);
    expect(exercise).toEqual({ exerciseName: 'Lat Pulldown' });
    expect(setup).toEqual({ setupLabel: null, loadBasis: 'total', loadUnit: 'kg', eachSide: false });
    // 64 kg typed crosses into storage kilograms unchanged; her plan's
    // reps (the range's low end) ride along.
    expect(set).toMatchObject({ weight: 64 });
    // Her plan carries her last reps (10).
    expect(set!.reps).toBe(10);

    // The signed-in lifter's draft is untouched: not one byte moved.
    expect(JSON.stringify(useWorkoutStore.getState().draft)).toBe(draftBefore);
  });

  it('4. Log set on her side writes through logSetForPartner with her set rows listing the returned set; a rating calls updateLiftFields', async () => {
    let herSets = 1;
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner').mockImplementation(async () => {
      herSets += 1;
      return ok({ loggedExerciseId: 'le-tina-1', queued: false });
    });
    const rateSpy = vi.spyOn(WorkoutService, 'updateLiftFields').mockResolvedValue(ok(undefined));
    spyOnPartner({});
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () =>
      ok(makePartnerSession(herSets)),
    );
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    expect(container.querySelector('[testid="stage-set-row-1"]')).toBeNull();

    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    expect(selectedWho(container)).toBe('logger-who-partner');
    expect(container.querySelector('[testid="stage-set-row-1"]')?.textContent).toContain('61.5');
    expect(container.querySelector('[testid="stage-set-figure-1"]')?.textContent).toBe('61.5');

    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    // The context refreshed: her second set, the one the write returned,
    // is on her set row.
    await waitFor(() =>
      expect(container.querySelector('[testid="stage-set-row-2"]')).not.toBeNull(),
    );
    expect(container.querySelector('[testid="stage-set-figure-2"]')?.textContent).toBe('61.5');
    // Nothing of hers reached the signed-in lifter's station.
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(0);

    // The feel rating follows: updateLiftFields carries it on her lift.
    fireEvent.click(container.querySelector('[testid="stage-rating-right"]')!);
    await waitFor(() => expect(rateSpy).toHaveBeenCalledTimes(1));
    expect(rateSpy.mock.calls[0][0]).toBe('le-tina-1');
    expect(rateSpy.mock.calls[0][1]).toEqual({ rating: 'right' });
    expect(useWorkoutStore.getState().draft?.exercises[0].rating).toBeNull();
  });

  it('5. the station lines show both lifters on the same rows, her unit named, and not today for a lift she does not have', async () => {
    spyOnPartner({});
    seedDraft(
      [
        makeExercise(),
        makeExercise({
          localId: 'ex-2',
          exerciseSlug: 'barbell-bench-press',
          exerciseName: 'Barbell Bench Press',
          position: 2,
        }),
      ],
      PARTNER_SESSION,
    );
    const qc = makeQueryClient('lb');
    const { container, unmount } = renderFloor(qc);
    await waitSwitch(container);

    const last = container.querySelector('[testid="stage-station-lines-last-partner"]')!;
    const today = container.querySelector('[testid="stage-station-lines-plan-partner"]')!;
    expect(last.textContent).toBe(`Tina 61.5 kg ${COPY_MULTIPLY} 10`);
    expect(today.textContent).toBe(
      `Tina 61.5 kg ${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`,
    );
    expect(
      container.querySelector('[testid="stage-station-lines-last"]')?.textContent,
    ).toContain(`No history yet | Tina 61.5 kg`);
    unmount();

    // A lift she does not have today: both of her figures read not today.
    seedDraft(
      [
        makeExercise({
          localId: 'ex-2',
          exerciseSlug: 'barbell-bench-press',
          exerciseName: 'Barbell Bench Press',
          position: 1,
        }),
      ],
      PARTNER_SESSION,
    );
    const second = renderFloor(makeQueryClient('lb'));
    await waitSwitch(second.container);
    expect(second.container.querySelector('[testid="stage-station-lines-last-partner"]')?.textContent).toBe(
      'Tina not today',
    );
    expect(second.container.querySelector('[testid="stage-station-lines-plan-partner"]')?.textContent).toBe(
      'Tina not today',
    );
  });

  it('6. the flip: after a set on You with a set due for her the switch selects her; after hers, back to You; a manual flip stands', async () => {
    const logSpy = vi
      .spyOn(WorkoutService, 'logSetForPartner')
      .mockResolvedValue(ok({ loggedExerciseId: 'le-tina-1', queued: false }));
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    // A set on You (she has 1 of 3 due): the dock flips to her.
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(selectedWho(container)).toBe('logger-who-partner'));
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(1);
    expect(logSpy).not.toHaveBeenCalled();

    // Her set (You has 1 of 3 due): back to You.
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(selectedWho(container)).toBe('logger-who-you'));

    // A flip by hand stands: You -> her by hand, a set on her side does
    // not flip back on this station until the next set.
    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(2));
    expect(selectedWho(container)).toBe('logger-who-partner');
  });

  it('7. when her session ends: the switch leaves, pending writes are flushed, the attached state clears', async () => {
    let running: SessionWithDetails | null = makePartnerSession(1);
    spyOnPartner({});
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () => ok(running));
    const flushSpy = vi
      .spyOn(sessionSaveQueue, 'flush')
      .mockResolvedValue({ synced: 0, remaining: 0, stoppedOnError: false });
    // The hook's front-return listener, captured so the test can drive
    // the re-read the way the app does (AppState 'active').
    let onAppState: ((state: string) => void) | null = null;
    vi.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, handler) => {
      onAppState = handler as (state: string) => void;
      return { remove: () => {} };
    });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    expect(flushSpy).not.toHaveBeenCalled();

    // She ends it: the next read says nothing runs.
    running = null;
    expect(onAppState).not.toBeNull();
    await act(async () => {
      onAppState?.('active');
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(container.querySelector('[testid="logger-who"]')).toBeNull(),
    );
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
    expect(flushSpy).toHaveBeenCalled();
    // The dock is the signed-in lifter's own again.
    expect(container.querySelector('[testid="armed-set-step-hint"]')?.textContent).toBe('Step 5 lb');
  });
});
