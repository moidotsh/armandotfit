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
import { ThemeProvider, ToastProvider, useToast } from '../../context';
import { Floor } from '../../components/composed';
import { loggerDockHeight } from '../../components/composed/TheLogger';
import { WorkoutService, sessionSaveQueue, COPY_MULTIPLY, COPY_RANGE_DASH } from '../../services';

import { ok, err, RepositoryErrorCode } from '../../utils/supabase/repositories';
import { supabase } from '../../utils/supabase/client';
import * as utils from '../../utils';
import { FACT_JOIN } from '../../utils';
import { queryKeys } from '../../lib/react-query';
import { theme } from '../../constants';
import {
  useAuthStore,
  useDeloadStore,
  useProgramOverrideStore,
  useRestStore,
  useWorkoutStore,
  useSplitPreferenceStore,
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
    dynamicRestDays: 0,
    daysOff: [],
    weightUnit,
    programPreference: null,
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

/** The toast stack as text: `type message`, one per toast. */
function ToastProbe() {
  const { toasts } = useToast();
  return (
    <RN.Text testID="toast-probe">{toasts.map((t) => `${t.type} ${t.message}`).join(' | ')}</RN.Text>
  );
}

function renderFloor(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <Floor />
          <ToastProbe />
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
  mySession?: SessionWithDetails | null;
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
  vi.spyOn(WorkoutService, 'getSessionDetail').mockResolvedValue(
    ok(args.mySession ?? null),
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
  // P4: the cell itself says so - aria-checked on the DOM element that
  // carries the testID (the native read beside it, checked:true).
  const selected = cells.find(
    (cell) =>
      cell.getAttribute('aria-checked') === 'true' &&
      (cell.getAttribute('accessibilitystate') ?? '').includes('checked:true'),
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

  it('4c. a rest started logging for Tina stays on her side: switching to You hides it, switching back to Tina shows it again (Q47)', async () => {
    useRestStore.setState({ endsAt: null, partnerEndsAt: null });
    vi.spyOn(WorkoutService, 'logSetForPartner').mockResolvedValue(
      ok({ loggedExerciseId: 'le-tina-1', queued: false }),
    );
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() =>
      expect(container.querySelector('[testid="armed-set-rest"]')).not.toBeNull(),
    );

    // Back on my side: her rest band is not shown (my clock is empty).
    fireEvent.click(container.querySelector('[testid="logger-who-you"]')!);
    expect(container.querySelector('[testid="armed-set-rest"]')).toBeNull();

    // On her side again her rest is still running.
    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    expect(container.querySelector('[testid="armed-set-rest"]')).not.toBeNull();
    useRestStore.setState({ endsAt: null, partnerEndsAt: null });
  });

  it("4c2. her rest settling while the dock shows You announces Tina's rest complete with one MEDIUM haptic; my own rest settling keeps Rest complete and its haptic (owner, 2026-12-27)", async () => {
    useRestStore.setState({ endsAt: null, partnerEndsAt: null });
    vi.spyOn(WorkoutService, 'logSetForPartner').mockResolvedValue(
      ok({ loggedExerciseId: 'le-tina-1', queued: false }),
    );
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    const announcement = () =>
      container.querySelector('[testid="floor-announcement"]')?.textContent;
    const buzz = vi.mocked(utils.hapticImpactMedium);

    // Her set: her rest starts under its own Set logged announcement.
    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() =>
      expect(container.querySelector('[testid="armed-set-rest"]')).not.toBeNull(),
    );
    expect(announcement()).toContain('Set logged for Tina');

    // On my side her band is away; her clock settling still speaks and buzzes.
    fireEvent.click(container.querySelector('[testid="logger-who-you"]')!);
    expect(container.querySelector('[testid="armed-set-rest"]')).toBeNull();
    useRestStore.setState({ partnerEndsAt: Date.now() - 5000 });
    await waitFor(() => expect(announcement()).toBe("Tina's rest complete"));
    expect(buzz).toHaveBeenCalledTimes(1);

    // My own rest: the same settle, in my words, with its pulse.
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(announcement()).toContain('rest started'));
    useRestStore.setState({ endsAt: Date.now() - 5000 });
    await waitFor(() => expect(announcement()).toBe('Rest complete'));
    expect(buzz).toHaveBeenCalledTimes(2);
    useRestStore.setState({ endsAt: null, partnerEndsAt: null });
  });

  it('4d. Q47: when every set was logged for her by the partner, Finish closes the session without inserting empty lift rows', async () => {
    const herSession: SessionWithDetails = {
      ...makePartnerSession(0, 'my-session'),
      exercises: [
        {
          ...makePartnerSession(1, 'my-session').exercises[0],
          loggedBy: 'user-2',
          sets: [
            {
              id: 'set-him-1',
              loggedExerciseId: 'le-tina-1',
              position: 1,
              reps: 10,
              weight: 61.5,
              note: null,
            },
          ],
        },
      ],
    };
    spyOnPartner({ mySession: herSession });
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState({
      draft: { ...useWorkoutStore.getState().draft!, serverSessionId: 'my-session' },
    });
    const logSpy = vi.spyOn(WorkoutService, 'logSession');
    const closeSpy = vi.spyOn(WorkoutService, 'closeSession').mockResolvedValue(ok(undefined));
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(container.textContent).toContain('1 of 3'));
    fireEvent.click(container.querySelector('[testid="stage-finish"]')!);
    fireEvent.click(document.querySelector('[testid="stage-save"]')!);
    expect(logSpy).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    // Finish reads her rows once more before it closes (owner, 2026-12-28).
    await waitFor(() => expect(useWorkoutStore.getState().draft).toBeNull());
    expect(closeSpy).toHaveBeenCalledWith('my-session', { discarded: false });
  });

  it('4d2. the all-hers finish rotates the picker default like every save: a two-a-day AM draft leaves the next default PM (owner, 2026-12-27)', async () => {
    const herSession: SessionWithDetails = {
      ...makePartnerSession(0, 'my-session'),
      exercises: [{ ...makePartnerSession(1, 'my-session').exercises[0], loggedBy: 'user-2' }],
    };
    spyOnPartner({ mySession: herSession });
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState({
      draft: {
        ...useWorkoutStore.getState().draft!,
        program: { kind: 'edition', split: 'twoADay' },
        serverSessionId: 'my-session',
      },
    });
    useSplitPreferenceStore.setState({ sessionMode: 'am' });
    vi.spyOn(WorkoutService, 'closeSession').mockResolvedValue(ok(undefined));
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(container.textContent).toContain('1 of 3'));
    fireEvent.click(container.querySelector('[testid="stage-finish"]')!);
    fireEvent.click(document.querySelector('[testid="stage-save"]')!);
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    await waitFor(() => expect(useWorkoutStore.getState().draft).toBeNull());
    expect(useSplitPreferenceStore.getState().sessionMode).toBe('pm');
  });

  it("4d3. Finish reads her rows once more before the save is built: a set she logged after the last poll leaves no empty lift row (owner, 2026-12-28)", async () => {
    // The last poll of my session: nothing of his in it.
    spyOnPartner({ mySession: null });
    seedDraft(
      [
        makeExercise(),
        makeExercise({
          localId: 'ex-2',
          exerciseSlug: 'flat-barbell-bench-press',
          exerciseName: 'Flat Barbell Bench Press',
          position: 2,
          sets: [{ localId: 's1', position: 1, reps: 10, weight: 40, note: null }],
        }),
      ],
      PARTNER_SESSION,
    );
    useWorkoutStore.setState({
      draft: { ...useWorkoutStore.getState().draft!, serverSessionId: 'my-session' },
    });
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    // She logs Lat Pulldown into my session seconds before Finish:
    // the next read of my session carries it, the last poll did not.
    const read = vi.mocked(WorkoutService.getSessionDetail);
    read.mockResolvedValue(
      ok({
        ...makePartnerSession(0, 'my-session'),
        exercises: [{ ...makePartnerSession(1, 'my-session').exercises[0], loggedBy: 'user-2' }],
      }),
    );
    const logSpy = vi
      .spyOn(WorkoutService, 'logSession')
      .mockResolvedValue(ok({ ...makePartnerSession(0, 'my-session'), userId: 'u1' }));
    const readsBefore = read.mock.calls.length;

    fireEvent.click(container.querySelector('[testid="stage-finish"]')!);
    fireEvent.click(document.querySelector('[testid="stage-save"]')!);

    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    // The read came first, then the save - with no empty Lat Pulldown row.
    expect(read.mock.calls.length).toBeGreaterThan(readsBefore);
    expect(read.mock.invocationCallOrder[read.mock.calls.length - 1]).toBeLessThan(
      logSpy.mock.invocationCallOrder[0],
    );
    expect(logSpy.mock.calls[0][0].exercises.map((e) => e.exerciseName)).toEqual([
      'Flat Barbell Bench Press',
    ]);
  });

  it('4e. Q47b: my own draft publishes its live snapshot on my session when a partner is linked, so his phone reads my own sets live', async () => {
    const pub = vi.spyOn(WorkoutService, 'publishLiveDraft').mockResolvedValue(ok(undefined));
    spyOnPartner({});
    seedDraft(
      [
        makeExercise({
          sets: [{ localId: 's1', position: 1, reps: 10, weight: 40, note: null }],
        }),
      ],
      PARTNER_SESSION,
    );
    useWorkoutStore.setState({
      draft: { ...useWorkoutStore.getState().draft!, serverSessionId: 'my-session' },
    });
    const { unmount } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(pub).toHaveBeenCalled(), { timeout: 3000 });
    expect(pub.mock.calls[0][0]).toBe('my-session');
    expect(pub.mock.calls[0][1]?.stations[0].exerciseName).toBe('Lat Pulldown');
    expect(pub.mock.calls[0][1]?.stations[0].sets).toEqual([
      { reps: 10, weight: 40, note: null },
    ]);
    // No entry script loaded here: the snapshot carries no build.
    expect(pub.mock.calls[0][1]?.build).toBeNull();
    unmount();
  });

  it('4e2. the live snapshot carries the build that publishes it: the loaded entry hash on web', async () => {
    const script = document.createElement('script');
    script.src = '/_expo/static/js/web/entry-abc123.js';
    document.head.appendChild(script);
    const pub = vi.spyOn(WorkoutService, 'publishLiveDraft').mockResolvedValue(ok(undefined));
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState({
      draft: { ...useWorkoutStore.getState().draft!, serverSessionId: 'my-session' },
    });
    const { unmount } = renderFloor(makeQueryClient('lb'));
    try {
      await waitFor(() => expect(pub).toHaveBeenCalled(), { timeout: 3000 });
      expect(pub.mock.calls[0][0]).toBe('my-session');
      expect(pub.mock.calls[0][1]?.build).toBe('abc123');
    } finally {
      unmount();
      script.remove();
    }
  });

  it('4e3. the live draft republishes on mount and on every return to the front with no draft change, so her stations never sit stale (owner, 2026-12-28)', async () => {
    const pub = vi.spyOn(WorkoutService, 'publishLiveDraft').mockResolvedValue(ok(undefined));
    vi.spyOn(WorkoutService, 'publishSessionPlan').mockResolvedValue(ok(undefined));
    spyOnPartner({});
    seedDraft(
      [
        makeExercise({
          sets: [{ localId: 's1', position: 1, reps: 10, weight: 40, note: null }],
        }),
      ],
      PARTNER_SESSION,
    );
    useWorkoutStore.setState({
      draft: { ...useWorkoutStore.getState().draft!, serverSessionId: 'my-session' },
    });
    // Every front-return listener (the app's realtime rebuild, the
    // hook's and the Floor's), as the app fires them. The mocked client
    // has no realtime piece: with no channel open there is nothing to
    // rebuild.
    (supabase as unknown as Record<string, unknown>).realtime = {
      channels: [],
      disconnect: vi.fn(),
      connect: vi.fn(),
    };
    const onFront: Array<(state: string) => void> = [];
    vi.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, handler) => {
      onFront.push(handler as (state: string) => void);
      return { remove: () => {} };
    });
    const { unmount } = renderFloor(makeQueryClient('lb'));
    try {
      await waitFor(() => expect(pub).toHaveBeenCalled(), { timeout: 3000 });
      // The debounced mount publish lands too, then the count stands.
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 400));
      });
      const afterMount = pub.mock.calls.length;
      expect(afterMount).toBeGreaterThan(0);
      const draftBefore = JSON.stringify(useWorkoutStore.getState().draft);

      await act(async () => {
        for (const listener of onFront) listener('active');
        await Promise.resolve();
      });

      // Nothing in the draft moved: the return to the front alone republished.
      expect(JSON.stringify(useWorkoutStore.getState().draft)).toBe(draftBefore);
      expect(pub.mock.calls.length).toBe(afterMount + 1);
      expect(pub.mock.calls[afterMount][0]).toBe('my-session');
      expect(pub.mock.calls[afterMount][1]?.stations[0]).toMatchObject({
        exerciseName: 'Lat Pulldown',
        sets: [{ reps: 10, weight: 40, note: null }],
      });
    } finally {
      unmount();
    }
  });

  it('4f. Q47b: the partner\'s live draft shows her own sets and rating on her side of my station before she finishes', async () => {
    const running = makePartnerSession(1);
    running.liveDraft = {
      stations: [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: null,
          loadBasis: 'total',
          loadUnit: 'kg',
          eachSide: null,
          rating: 'right',
          sets: [{ reps: 8, weight: 50 }],
        },
      ],
    };
    spyOnPartner({ running });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    // Her server set (61.5) + her live draft set (50) both stand as done sets.
    expect(container.querySelector('[testid="stage-set-row-2"]')).not.toBeNull();
    expect(container.querySelector('[testid="stage-set-figure-2"]')?.textContent).toBe('50');
    // Her live verdict shows too.
    expect(container.querySelector('[testid="stage-rating-right"]')).not.toBeNull();
  });

  it('4b. sets the partner logged into MY session show live as done sets on my station (Q46)', async () => {
    const partnerLift = {
      id: 'le-mine-partner',
      sessionId: 's-mine',
      exerciseId: 'ex-lat',
      position: 1,
      tags: [],
      setupLabel: null,
      loadBasis: 'total' as const,
      loadUnit: 'kg' as const,
      eachSide: null,
      note: null,
      rating: null,
      loggedBy: 'user-2',
      exerciseName: 'Lat Pulldown',
      sets: [
        { id: 'set-p-1', loggedExerciseId: 'le-mine-partner', position: 1, reps: 10, weight: 10, note: null },
        { id: 'set-p-2', loggedExerciseId: 'le-mine-partner', position: 2, reps: 10, weight: 10, note: null },
      ],
    };
    const mySession: SessionWithDetails = {
      id: 's-mine',
      userId: 'u1',
      startedAt: '2026-12-22T10:00:00.000Z',
      note: null,
      splitDay: 1,
      exercises: [partnerLift],
      cardio: [],
    };
    spyOnPartner({ mySession });
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState((s) => ({ draft: { ...s.draft!, serverSessionId: 's-mine' } }));
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    await waitFor(() =>
      expect(container.querySelector('[testid="stage-set-row-2"]')).not.toBeNull(),
    );
    // 10 kg in my pound station unit, two cells beside my own (none yet).
    expect(container.querySelector('[testid="stage-set-figure-1"]')?.textContent).toBe('22');
    expect(container.querySelector('[testid="stage-set-row-2"]')?.textContent).toContain('22');
    expect(container.querySelector('[testid="stage-count"]')?.textContent).toContain('2 of 3');
    // Two of three: the All sets done tag stays off (4b2 is the half that shows it).
    expect(container.querySelector('[testid="stage-count-done-tag"]')).toBeNull();
    // The draft is untouched: his rows are read, never copied.
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(0);
  });

  it('4b2. three sets the partner logged into MY session and none of mine: 3 of 3 and the All sets done tag (owner, 2026-12-27)', async () => {
    // The partner's rows in MY session: the helper's lift with his byline.
    const base = makePartnerSession(3, 's-mine');
    const mySession: SessionWithDetails = {
      ...base,
      exercises: base.exercises.map((lift) => ({ ...lift, loggedBy: 'user-2' })),
    };
    spyOnPartner({ mySession });
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState((s) => ({ draft: { ...s.draft!, serverSessionId: 's-mine' } }));
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    await waitFor(() =>
      expect(container.querySelector('[testid="stage-count-done-tag"]')).not.toBeNull(),
    );
    expect(container.querySelector('[testid="stage-count"]')?.textContent).toContain('3 of 3');
    // The draft is untouched: the tag counts his rows, never copies them.
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(0);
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
    // Q30: her line is her own text node under mine - no pipe.
    const lastColumn = container.querySelector('[testid="stage-station-lines-last"]')!;
    expect(lastColumn.textContent).not.toContain('|');
    expect(Array.from(lastColumn.querySelectorAll('text')).map((t) => t.textContent)).toEqual([
      'Last time',
      'No history yet',
      `Tina 61.5 kg ${COPY_MULTIPLY} 10`,
    ]);
    unmount();

    // A lift she does not have today: both of her figures read not today -
    // and the station is not shared: no switch, a set on You keeps the
    // dock on You, and nothing of hers is written or rated.
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner');
    const rateSpy = vi.spyOn(WorkoutService, 'updateLiftFields');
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
    await waitFor(
      () =>
        expect(second.container.querySelector('[testid="stage-station-lines-last-partner"]')?.textContent).toBe(
          'Tina not today',
        ),
      { timeout: 3000 },
    );
    expect(second.container.querySelector('[testid="stage-station-lines-plan-partner"]')?.textContent).toBe(
      'Tina not today',
    );
    expect(second.container.querySelector('[testid="logger-who"]')).toBeNull();

    fireEvent.click(second.container.querySelector('[testid="armed-set-log"]')!);
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(1);
    expect(second.container.querySelector('[testid="stage-rating-ex-2"]')).not.toBeNull();
    fireEvent.click(second.container.querySelector('[testid="stage-rating-right"]')!);
    expect(second.container.querySelector('[testid="logger-who"]')).toBeNull();
    expect(second.container.querySelector('[testid="armed-set-rest"]')).not.toBeNull();
    expect(logSpy).not.toHaveBeenCalled();
    expect(rateSpy).not.toHaveBeenCalled();
  });

  it('6. the flip waits for the rating: after a set on You the dock stays on You while the row is open; the verdict flips it to her; after her set, back to You; a manual flip stands', async () => {
    const logSpy = vi
      .spyOn(WorkoutService, 'logSetForPartner')
      .mockResolvedValue(ok({ loggedExerciseId: 'le-tina-1', queued: false }));
    let herSets = 1;
    spyOnPartner({});
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () =>
      ok(makePartnerSession(herSets)),
    );
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    // A set on You (she has 1 of 3 due): the row opens, the dock STAYS on
    // You - the rating is the one thing on screen (P4).
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(1);
    expect(container.querySelector('[testid="stage-rating-ex-1"]')).not.toBeNull();
    expect(selectedWho(container)).toBe('logger-who-you');
    expect(logSpy).not.toHaveBeenCalled();

    // The verdict closes the row: the held flip fires.
    fireEvent.click(container.querySelector('[testid="stage-rating-right"]')!);
    expect(selectedWho(container)).toBe('logger-who-partner');

    // Her set (her second of three, no ask moment: it flips as before; You
    // has 1 of 3 due): back to You.
    herSets = 2;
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

  it('6b. a set the phone could not write for Tina is announced as queued: a warning toast, the queued announcement, and her rest and the flip go on', async () => {
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner').mockResolvedValue(
      ok({ loggedExerciseId: null, queued: true }),
    );
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    // The same path as 6: my set, the verdict flips to her, then her set.
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    fireEvent.click(container.querySelector('[testid="stage-rating-right"]')!);
    expect(selectedWho(container)).toBe('logger-who-partner');

    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(selectedWho(container)).toBe('logger-who-you'));
    expect(container.querySelector('[testid="toast-probe"]')?.textContent).toContain(
      'warning Set for Tina queued, syncing',
    );
    expect(container.querySelector('[testid="floor-announcement"]')?.textContent).toBe(
      'Set for Tina queued, syncing, rest started',
    );
    // Her rest started (its band shows on her side only; the dock is on You now).
    expect(useRestStore.getState().partnerEndsAt).not.toBeNull();
    useRestStore.setState({ endsAt: null, partnerEndsAt: null });
  });

  it('7. when her session ends: the switch leaves, pending writes are flushed, the attached state clears', async () => {
    let running: SessionWithDetails | null = makePartnerSession(1);
    spyOnPartner({});
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () => ok(running));
    const flushSpy = vi
      .spyOn(sessionSaveQueue, 'flush')
      .mockResolvedValue({ synced: 0, remaining: 0, stoppedOnError: false, droppedPartnerSets: 0 });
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
    // ... and the leaving is said (owner, 2026-12-28).
    expect(container.querySelector('[testid="toast-probe"]')?.textContent).toContain(
      "warning Tina's session is no longer there",
    );
  });

  it("7b. when another session of hers runs instead of the attached one: the switch leaves and the toast says Tina's session ended", async () => {
    let running: SessionWithDetails | null = makePartnerSession(1);
    spyOnPartner({});
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () => ok(running));
    vi
      .spyOn(sessionSaveQueue, 'flush')
      .mockResolvedValue({ synced: 0, remaining: 0, stoppedOnError: false, droppedPartnerSets: 0 });
    let onAppState: ((state: string) => void) | null = null;
    vi.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, handler) => {
      onAppState = handler as (state: string) => void;
      return { remove: () => {} };
    });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    // She finished that one and started another: the next read says so.
    running = makePartnerSession(0, 'sess-tina-next');
    await act(async () => {
      onAppState?.('active');
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(container.querySelector('[testid="logger-who"]')).toBeNull(),
    );
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
    expect(container.querySelector('[testid="toast-probe"]')?.textContent).toContain(
      "warning Tina's session ended",
    );
  });
});

// ── TRAIN TOGETHER (P4): the polish ──────────────────────────────────────
// The rating row is never covered, the flip waits for the rating, her
// figures show on arrival, the selected cell says so, and a lifter
// without a partner sees nothing change.
describe('Floor - train together (P4): the rating row, the flip that waits, her figures on arrival', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
    sessionSaveQueue.reset();
    vi.spyOn(utils, 'hapticImpactLight').mockImplementation(() => {});
    vi.spyOn(utils, 'hapticImpactMedium').mockImplementation(() => {});
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 390,
      height: 844,
      scale: 2,
      fontScale: 1,
    });
  });

  function propsOf(el: Element): Record<string, unknown> {
    const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
    if (!key) throw new Error('no react props on element');
    return (el as unknown as Record<string, Record<string, unknown>>)[key];
  }

  /** Window geometry: the scroller shows 100-400; the dock starts at
   *  `dockTop` (400 without the switch, 360 with its 40px row). The row
   *  sits at 380-460: under the dock's top edge by the hidden amount. The
   *  measurements answer by frame (the dock zone holds the logger, the
   *  row's frame holds the verdict), so they arm before the row exists. */
  function armGeometry(container: HTMLElement, dockTop: number, row = { y: 380, h: 80 }) {
    const scroller = container.querySelector('[testid="floor-scroll"]')!;
    const scrollTo = vi.fn();
    (scroller as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
    act(() => {
      (propsOf(scroller).onLayout as (e: unknown) => void)({
        nativeEvent: { layout: { height: 300 } },
      });
    });
    type Cb = (x: number, y: number, w: number, h: number) => void;
    const proto = Object.getPrototypeOf(scroller) as object;
    Object.defineProperty(proto, 'measureInWindow', {
      configurable: true,
      value(this: Element, cb: Cb) {
        if (this.querySelector('[testid="armed-set"]')) return cb(0, dockTop, 390, 425);
        if (this.querySelector('[testid^="stage-rating-"]')) return cb(0, row.y, 350, row.h);
        return cb(0, 0, 0, 0);
      },
    });
    return { scrollTo, scroller };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
    delete (HTMLDivElement.prototype as unknown as Record<string, unknown>).measureInWindow;
  });

  /** Her running session with no row for the lift yet (nothing logged
   *  today); her history still holds the lift. */
  function emptyPartnerSession(): SessionWithDetails {
    return { ...makePartnerSession(0), exercises: [] };
  }

  it('P4-1. the dock with the switch counts the switch row, the rating row precedes the rest band in tree order, and the ask brings her row above the dock by exactly the hidden amount', async () => {
    const SWITCH = loggerDockHeight(844, 'total', false, false, false, 1, true).dock - loggerDockHeight(844, 'total').dock;
    expect(SWITCH).toBe(40);
    expect(loggerDockHeight(667, 'total', false, false, false, 1, true).dock - loggerDockHeight(667, 'total').dock).toBe(40);

    let herSets = 0;
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner').mockImplementation(async () => {
      herSets += 1;
      return ok({ loggedExerciseId: 'le-tina-1', queued: false });
    });
    spyOnPartner({ running: emptyPartnerSession() });
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () =>
      ok({ ...emptyPartnerSession(), exercises: makePartnerSession(herSets).exercises }),
    );
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    // Her side by hand; her row is closed (no set today), nothing moves.
    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    const { scrollTo, scroller } = armGeometry(container, 400 - SWITCH);
    expect(container.querySelector('[testid="stage-rating-ex-1"]')).toBeNull();

    // Her set: the row opens under the rest band's dock - the ask brings
    // it above the dock: 60 without the switch, 108 with it.
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    const row = container.querySelector('[testid="stage-rating-ex-1"]')!;
    expect(row).not.toBeNull();
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1));
    expect(scrollTo).toHaveBeenCalledWith({ y: 380 + 80 - (400 - SWITCH), animated: false });
    // Tree order the layout uses: the row (in the scroller, above) comes
    // before the rest band (in the dock, below); the row's frame is the
    // scroller's child, never the dock's, so the band cannot paint on it.
    const band = container.querySelector('[testid="armed-set-rest"]')!;
    expect(band).not.toBeNull();
    expect(row.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(scroller.contains(row)).toBe(true);
    expect(scroller.contains(band)).toBe(false);
    expect(container.querySelector('[testid="armed-set"]')!.contains(row)).toBe(false);
    expect(row.querySelector('[testid="stage-rating-light"]')).not.toBeNull();
    // Rated: the row closes, nothing scrolls again.
    fireEvent.click(container.querySelector('[testid="stage-rating-light"]')!);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('P4-2. the same from her side: after her set the dock stays on her while her row is open; her verdict flips it to You', async () => {
    let herSets = 0;
    let herRating: 'heavy' | null = null;
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner').mockImplementation(async () => {
      herSets += 1;
      return ok({ loggedExerciseId: 'le-tina-1', queued: false });
    });
    vi.spyOn(WorkoutService, 'updateLiftFields').mockImplementation(async () => {
      herRating = 'heavy';
      return ok(undefined);
    });
    spyOnPartner({ running: emptyPartnerSession() });
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () => {
      const session = makePartnerSession(herSets);
      return ok({
        ...emptyPartnerSession(),
        exercises: session.exercises.map((lift) => ({ ...lift, rating: herRating })),
      });
    });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    // My set opens my row (the dock waits on You); my verdict is the
    // automatic flip to her - no hand flip, today's stand-down never arms.
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    fireEvent.click(container.querySelector('[testid="stage-rating-right"]')!);
    expect(selectedWho(container)).toBe('logger-who-partner');

    // Her first set opens her row: the dock waits on her side.
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(container.querySelector('[testid="stage-rating-ex-1"]')).not.toBeNull());
    expect(selectedWho(container)).toBe('logger-who-partner');

    // Her verdict (updateLiftFields on her lift, the context refreshed)
    // closes the row: the held flip fires to You.
    fireEvent.click(container.querySelector('[testid="stage-rating-heavy"]')!);
    await waitFor(() => expect(selectedWho(container)).toBe('logger-who-you'));
  });

  it('P4-3. a set logged in between without a verdict flips as before; the completing set waits for the verdict too', async () => {
    const logSpy = vi
      .spyOn(WorkoutService, 'logSetForPartner')
      .mockResolvedValue(ok({ loggedExerciseId: 'le-tina-1', queued: false }));
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    // Set one opens the row: the dock waits on You.
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    expect(selectedWho(container)).toBe('logger-who-you');
    // Set two, still unrated: the ask moment has passed - it flips as before.
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    expect(selectedWho(container)).toBe('logger-who-partner');
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(2);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('P4-4. the lines read her figures from her plan on the first render, with no write; a lift she has no history of reads not today', async () => {
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner');
    spyOnPartner({ running: emptyPartnerSession() });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container, unmount } = renderFloor(makeQueryClient('lb'));
    // Her history's plan prints at once; with no row of hers today the
    // station is not shared, so no switch (Q12) and no write.
    await waitFor(
      () =>
        expect(container.querySelector('[testid="stage-station-lines-last-partner"]')?.textContent).toBe(
          `Tina 61.5 kg ${COPY_MULTIPLY} 10`,
        ),
      { timeout: 3000 },
    );
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();
    // No row of hers today, no write: her history's plan prints at once.
    expect(container.querySelector('[testid="stage-set-row-1"]')).toBeNull();
    expect(container.querySelector('[testid="stage-station-lines-last-partner"]')?.textContent).toBe(
      `Tina 61.5 kg ${COPY_MULTIPLY} 10`,
    );
    expect(container.querySelector('[testid="stage-station-lines-plan-partner"]')?.textContent).toBe(
      `Tina 61.5 kg ${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`,
    );
    expect(logSpy).not.toHaveBeenCalled();
    unmount();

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
    // Not a shared station: no switch (Q12), so the lines are the arrival mark.
    await waitFor(
      () =>
        expect(second.container.querySelector('[testid="stage-station-lines-last-partner"]')?.textContent).toBe(
          'Tina not today',
        ),
      { timeout: 3000 },
    );
    expect(second.container.querySelector('[testid="logger-who"]')).toBeNull();
    expect(second.container.querySelector('[testid="stage-station-lines-plan-partner"]')?.textContent).toBe(
      'Tina not today',
    );
  });

  it('Q32/Q35. each lifter\'s stall line sits under their own figure with the figure\'s unit rule (her four sessions at one weight rated right; my three at 300 lb)', async () => {
    spyOnPartner({ running: emptyPartnerSession() });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const qc = makeQueryClient('lb');
    const weightKg = utils.fromDisplayWeight(300, 'lb');
    qc.setQueryData(
      queryKeys.workouts.history(),
      [1, 2, 3].map((n): SessionWithDetails => ({
        id: `mine-${n}`,
        userId: 'u1',
        startedAt: `2026-12-0${n}T12:00:00.000Z`,
        note: null,
        splitDay: 1,
        cardio: [],
        exercises: [
          {
            id: `le-${n}`,
            sessionId: `mine-${n}`,
            exerciseId: 'cat-1',
            exerciseName: 'Lat Pulldown',
            position: 1,
            tags: [],
            setupLabel: null,
            loadBasis: 'total',
            loadUnit: null,
            eachSide: null,
            note: null,
            rating: 'right',
            sets: [{ id: `ls-${n}`, loggedExerciseId: `le-${n}`, position: 1, reps: 10, weight: weightKg, note: null }],
          },
        ],
      })),
    );
    const { container } = renderFloor(qc);
    await waitFor(
      () => {
        expect(container.querySelector('[testid="stage-stall-line"]')?.textContent).toBe(
          `3rd session at 300 ${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`,
        );
        expect(container.querySelector('[testid="stage-stall-line-partner"]')?.textContent).toBe(
          `4th session at 61.5 kg ${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`,
        );
      },
      { timeout: 3000 },
    );
    // Q35 - under Today: my figure, my stall, her figure, her stall.
    const order = Array.from(
      container.querySelector('[testid="stage-station-lines-plan"]')!.querySelectorAll('[testid]'),
    ).map((node) => node.getAttribute('testid'));
    const at = (id: string) => order.indexOf(id);
    expect(at('stage-stall-line')).toBeLessThan(at('stage-station-lines-plan-partner'));
    expect(at('stage-station-lines-plan-partner')).toBeLessThan(at('stage-stall-line-partner'));
    // Q34 - the nudge on her ruled Next time line before she rates.
    expect(container.querySelector('[testid="stage-next-time-partner"]')?.textContent).toBe(
      `61.5 kg ${COPY_MULTIPLY} 10${COPY_RANGE_DASH}12${FACT_JOIN}reps up`,
    );
    expect(container.querySelector('[testid="stage-next-time"]')?.textContent).toBe(
      `300 lb ${COPY_MULTIPLY} 10${COPY_RANGE_DASH}12${FACT_JOIN}reps up`,
    );
  });

  it('P4-5. without a partner nothing changes: no switch, no partner figure, no scroll and no flip on the first set, no checked cell', () => {
    spyOnPartner({ partnerId: null });
    seedDraft([makeExercise()], null);
    const { container } = renderFloor(makeQueryClient('lb'));
    const { scrollTo } = armGeometry(container, 400);
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(1);
    expect(container.querySelector('[testid="stage-rating-ex-1"]')).not.toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();
    expect(container.querySelector('[aria-checked]')).toBeNull();
    expect(container.querySelector('[testid="stage-station-lines-last-partner"]')).toBeNull();
    // The verdict: the row closes on its Next time line, the dock is the
    // lifter's own under the running rest band, unmoved.
    fireEvent.click(container.querySelector('[testid="stage-rating-right"]')!);
    expect(container.querySelector('[testid="stage-rating-next"]')).not.toBeNull();
    expect(container.querySelector('[testid="armed-set-rest"]')).not.toBeNull();
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

// Q13 (owner, 2026-12-23): "the swaps on one phone carry over". A swap
// applied on a station that is attached AND shared (the Q12 condition)
// is written to the partner's running session with the station's facts;
// on any other station nothing is written.
describe('Floor - train together (Q13): the swap carries to her session', () => {
  function reactProps(el: Element): Record<string, unknown> {
    const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
    return key ? (el[key as unknown as keyof typeof el] as unknown as Record<string, unknown>) : {};
  }
  function pick(name: string) {
    const row = document.querySelector(`[aria-label="Swap to ${name}"]`);
    expect(row).toBeTruthy();
    fireEvent.click(row!);
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
    sessionSaveQueue.reset();
    vi.spyOn(utils, 'hapticImpactLight').mockImplementation(() => {});
    vi.spyOn(utils, 'hapticImpactMedium').mockImplementation(() => {});
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 2, fontScale: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  it('a swap on a shared attached station writes recordPartnerSwap with the station facts; an unshared station writes nothing', async () => {
    const swapSpy = vi.spyOn(WorkoutService, 'recordPartnerSwap').mockResolvedValue(ok('le-1'));
    spyOnPartner({});
    seedDraft(
      [
        makeExercise(),
        makeExercise({
          localId: 'ex-2',
          exerciseSlug: 'flat-barbell-bench-press',
          exerciseName: 'Flat Barbell Bench Press',
          position: 2,
          setupLabel: 'paused',
        }),
      ],
      PARTNER_SESSION,
    );
    const { container, unmount } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    // Station 1: Tina holds Lat Pulldown here too - the swap is hers to
    // see once Q18's question is answered "Both of us" (default: Just me).
    fireEvent.click(container.querySelector('[aria-label="Change Lat Pulldown"]')!);
    const search = document.querySelector('[testid="live-swap-picker-search"]');
    expect(search).not.toBeNull();
    fireEvent.click(document.querySelector('[testid="swap-scope-both"]')!);
    await act(async () => {
      (reactProps(search!).onChangeText as (t: string) => void)('flat barbell bench press');
    });
    pick('Flat Barbell Bench Press');
    await waitFor(() =>
      expect(swapSpy).toHaveBeenCalledWith(PARTNER_SESSION, {
        position: 1,
        fromName: 'Lat Pulldown',
        toName: 'Flat Barbell Bench Press',
        setupLabel: null,
        loadBasis: 'total',
        loadUnit: null,
        eachSide: null,
      }),
    );
    swapSpy.mockClear();
    unmount();

    // Station 1 alone, now Flat Barbell Bench Press (Tina does not hold
    // it): attached but not shared - no write.
    seedDraft(
      [makeExercise({ exerciseSlug: 'flat-barbell-bench-press', exerciseName: 'Flat Barbell Bench Press' })],
      PARTNER_SESSION,
    );
    const again = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(again.container.querySelector('[testid="logger-who"]')).toBeNull());
    fireEvent.click(again.container.querySelector('[aria-label="Change Flat Barbell Bench Press"]')!);
    expect(document.querySelector('[testid="live-swap-picker-scope"]')).toBeNull();
    const search2 = document.querySelector('[testid="live-swap-picker-search"]');
    await act(async () => {
      (reactProps(search2!).onChangeText as (t: string) => void)('lat pulldown');
    });
    pick('Lat Pulldown');
    expect(swapSpy).not.toHaveBeenCalled();
  });

  it("a Both of us swap the wire did not take is queued and said (Swap saved, syncs when back online) while my own swap and its toast stand; a refused one is said as an error and queues nothing (owner, 2026-12-28)", async () => {
    const swapSpy = vi.spyOn(WorkoutService, 'recordPartnerSwap').mockResolvedValue(
      err('network gone', RepositoryErrorCode.NETWORK_ERROR) as never,
    );
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container, unmount } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    const swapBoth = (root: HTMLElement) => {
      fireEvent.click(root.querySelector('[aria-label="Change Lat Pulldown"]')!);
      fireEvent.click(document.querySelector('[testid="swap-scope-both"]')!);
      const search = document.querySelector('[testid="live-swap-picker-search"]')!;
      return act(async () => {
        (reactProps(search).onChangeText as (t: string) => void)('flat barbell bench press');
      });
    };
    const probe = (root: HTMLElement) =>
      root.querySelector('[testid="toast-probe"]')?.textContent ?? '';

    await swapBoth(container);
    pick('Flat Barbell Bench Press');
    await waitFor(() => expect(probe(container)).toContain('warning Swap saved, syncs when back online'));
    expect(swapSpy).toHaveBeenCalledTimes(1);
    const queued = sessionSaveQueue.getAll();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      kind: 'partner-swap',
      partnerSessionId: PARTNER_SESSION,
      swap: { position: 1, fromName: 'Lat Pulldown', toName: 'Flat Barbell Bench Press' },
    });
    // My own swap went through, and its toast stands.
    expect(useWorkoutStore.getState().draft?.exercises[0].exerciseName).toBe('Flat Barbell Bench Press');
    expect(probe(container)).toContain('success Flat Barbell Bench Press');
    unmount();

    // A refusal the database will not take back: said, not queued.
    swapSpy.mockResolvedValue(err('policy refused', RepositoryErrorCode.UNAUTHORIZED) as never);
    seedDraft([makeExercise()], PARTNER_SESSION);
    const again = renderFloor(makeQueryClient('lb'));
    await waitSwitch(again.container);
    await swapBoth(again.container);
    pick('Flat Barbell Bench Press');
    await waitFor(() => expect(probe(again.container)).toContain('error policy refused'));
    expect(sessionSaveQueue.getAll()).toHaveLength(1);
  });
});

// Q18 (owner, 2026-12-23): a swap on a shared attached station asks
// "Just me, or both of us?" - remembered, and gating the partner write.
describe('Floor - train together (Q18): swap scope', () => {
  function reactProps(el: Element): Record<string, unknown> {
    const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
    return key ? (el[key as unknown as keyof typeof el] as unknown as Record<string, unknown>) : {};
  }
  function pick(name: string) {
    fireEvent.click(document.querySelector(`[aria-label="Swap to ${name}"]`)!);
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
    useSplitPreferenceStore.setState({ swapScope: 'me' });
    sessionSaveQueue.reset();
    vi.spyOn(utils, 'hapticImpactLight').mockImplementation(() => {});
    vi.spyOn(utils, 'hapticImpactMedium').mockImplementation(() => {});
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 2, fontScale: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
    useSplitPreferenceStore.setState({ swapScope: 'me' });
  });

  it('"Just me": no partner write, my plan publishes; the choice is remembered', async () => {
    const swapSpy = vi.spyOn(WorkoutService, 'recordPartnerSwap').mockResolvedValue(ok('le-1'));
    const publishSpy = vi.spyOn(WorkoutService, 'publishSessionPlan').mockResolvedValue(ok(undefined));
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState((s) => ({ draft: { ...s.draft!, serverSessionId: 's-mine' } }));
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    fireEvent.click(container.querySelector('[aria-label="Change Lat Pulldown"]')!);
    expect(document.querySelector('[testid="live-swap-picker-scope"]')).not.toBeNull();
    expect(document.querySelector('[testid="swap-scope-me"]')).not.toBeNull();
    expect(document.querySelector('[testid="swap-scope-both"]')).not.toBeNull();
    expect(document.querySelector('[testid="live-swap-picker-scope"]')?.textContent).toBe('Swap forJust meBoth of us');
    fireEvent.click(document.querySelector('[testid="swap-scope-me"]')!);
    expect(useSplitPreferenceStore.getState().swapScope).toBe('me');
    const search = document.querySelector('[testid="live-swap-picker-search"]')!;
    await act(async () => {
      (reactProps(search).onChangeText as (t: string) => void)('flat barbell bench press');
    });
    pick('Flat Barbell Bench Press');
    // Q46: the swap asks once at the moment of the swap.
    expect(swapSpy).not.toHaveBeenCalled();
    expect(document.querySelector('[testid="swap-both-dialog"]')).not.toBeNull();
    fireEvent.click(document.querySelector('[testid="swap-both-me"]')!);
    await waitFor(() => expect(publishSpy).toHaveBeenCalledTimes(1));
    expect(swapSpy).not.toHaveBeenCalled();
    expect(useSplitPreferenceStore.getState().swapScope).toBe('me');
  });

  it('prompts at the swap when the remembered scope is Just me; Both of us writes the partner swap, remembers it, and swaps my station', async () => {
    const swapSpy = vi.spyOn(WorkoutService, 'recordPartnerSwap').mockResolvedValue(ok('le-1'));
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState((s) => ({ draft: { ...s.draft!, serverSessionId: 's-mine' } }));
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    fireEvent.click(container.querySelector('[aria-label="Change Lat Pulldown"]')!);
    const search = document.querySelector('[testid="live-swap-picker-search"]')!;
    await act(async () => {
      (reactProps(search).onChangeText as (t: string) => void)('flat barbell bench press');
    });
    pick('Flat Barbell Bench Press');
    expect(swapSpy).not.toHaveBeenCalled();
    expect(document.querySelector('[testid="swap-both-message"]')?.textContent).toContain('Tina');
    fireEvent.click(document.querySelector('[testid="swap-both-both"]')!);
    await waitFor(() => expect(swapSpy).toHaveBeenCalledTimes(1));
    expect(swapSpy).toHaveBeenCalledWith(PARTNER_SESSION, {
      position: 1,
      fromName: 'Lat Pulldown',
      toName: 'Flat Barbell Bench Press',
      setupLabel: null,
      loadBasis: 'total',
      loadUnit: null,
      eachSide: null,
    });
    expect(useSplitPreferenceStore.getState().swapScope).toBe('both');
    expect(useWorkoutStore.getState().draft?.exercises[0].exerciseName).toBe(
      'Flat Barbell Bench Press',
    );
  });

  it('"Both of us": the partner write and the plan publish; the choice is remembered', async () => {
    const swapSpy = vi.spyOn(WorkoutService, 'recordPartnerSwap').mockResolvedValue(ok('le-1'));
    const publishSpy = vi.spyOn(WorkoutService, 'publishSessionPlan').mockResolvedValue(ok(undefined));
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState((s) => ({ draft: { ...s.draft!, serverSessionId: 's-mine' } }));
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    fireEvent.click(container.querySelector('[aria-label="Change Lat Pulldown"]')!);
    fireEvent.click(document.querySelector('[testid="swap-scope-both"]')!);
    expect(useSplitPreferenceStore.getState().swapScope).toBe('both');
    const search = document.querySelector('[testid="live-swap-picker-search"]')!;
    await act(async () => {
      (reactProps(search).onChangeText as (t: string) => void)('flat barbell bench press');
    });
    pick('Flat Barbell Bench Press');
    await waitFor(() => expect(swapSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(publishSpy).toHaveBeenCalledTimes(1));
  });
});

// Q14: the swap she made carries to my station, and the note says so.
describe('Floor - train together (Q14): a swap carries over', () => {
  const SWAP_ROW = { id: 'le-tina-swap', sessionId: PARTNER_SESSION, exerciseId: 'ex-bench', position: 1, tags: ['swapped:lat pulldown'], setupLabel: null, loadBasis: 'total' as const, loadUnit: 'kg' as const, eachSide: null, note: null, rating: null, loggedBy: null, exerciseName: 'Flat Barbell Bench Press', sets: [] };

  /** Tina swapped Lat Pulldown for Flat Barbell Bench Press at station 1. */
  function swappedSession(): SessionWithDetails {
    const session = makePartnerSession(1);
    session.exercises.push(SWAP_ROW);
    return session;
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
    sessionSaveQueue.reset();
    vi.spyOn(utils, 'hapticImpactLight').mockImplementation(() => {});
    vi.spyOn(utils, 'hapticImpactMedium').mockImplementation(() => {});
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 2, fontScale: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  const note = (c: HTMLElement) => c.querySelector('[testid="stage-partner-swap-note-text"]')?.textContent ?? null;

  it('(a) a shared station with no sets takes the swap, prints the note, and the station is shared again', async () => {
    spyOnPartner({ running: swappedSession() });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(note(container)).toBe('Swapped with Tina: Flat Barbell Bench Press'));
    // The auto-apply lands in an effect one tick after the note: wait for it.
    await waitFor(() => {
      expect(container.querySelector('[testid="stage-partner-swap-apply"]')).toBeNull();
      expect(useWorkoutStore.getState().draft!.exercises[0].exerciseName).toBe('Flat Barbell Bench Press');
    });
    const station = useWorkoutStore.getState().draft!.exercises[0];
    expect(station.position).toBe(1);
    expect(station.sets).toEqual([]);
    expect(useWorkoutStore.getState().draft!.appliedPartnerSwapIds).toEqual(['le-tina-swap']);
    // Q12: both hold the new lift - the switch is on the station.
    await waitSwitch(container);
  });

  it('(b) a station with my sets does not take it; the note carries Swap, which applies it', async () => {
    spyOnPartner({ running: swappedSession() });
    const withSets = makeExercise({
      sets: [{ localId: 'set-1', position: 1, reps: 8, weight: 100, note: null }],
    });
    seedDraft([withSets], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(note(container)).toBe('Swapped with Tina: Flat Barbell Bench Press'));
    expect(useWorkoutStore.getState().draft!.exercises[0].exerciseName).toBe('Lat Pulldown');
    fireEvent.click(container.querySelector('[testid="stage-partner-swap-apply"]')!);
    await waitFor(() =>
      expect(useWorkoutStore.getState().draft!.exercises[0].exerciseName).toBe('Flat Barbell Bench Press'),
    );
    // The sets stay with the station; the note stays, the button leaves.
    expect(useWorkoutStore.getState().draft!.exercises[0].sets).toHaveLength(1);
    expect(note(container)).toBe('Swapped with Tina: Flat Barbell Bench Press');
    expect(container.querySelector('[testid="stage-partner-swap-apply"]')).toBeNull();
  });

  it('(e) Q47: a Both of us swap made on the partner phone lands in MY session row and applies to my station, and the switch stays', async () => {
    const mySwapRow = {
      id: 'le-my-swap',
      sessionId: 'my-session',
      exerciseId: 'ex-bench',
      position: 1,
      tags: ['swapped:lat pulldown'],
      setupLabel: null,
      loadBasis: 'total' as const,
      loadUnit: 'kg' as const,
      eachSide: null,
      note: null,
      rating: null,
      loggedBy: 'user-2',
      exerciseName: 'Flat Barbell Bench Press',
      sets: [],
    };
    const mySession: SessionWithDetails = {
      ...makePartnerSession(0, 'my-session'),
      exercises: [mySwapRow],
    };
    const running = makePartnerSession(0, PARTNER_SESSION);
    running.plan = [{ position: 1, exerciseName: 'Flat Barbell Bench Press', setupLabel: null }];
    spyOnPartner({ running, mySession });
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState({
      draft: { ...useWorkoutStore.getState().draft!, serverSessionId: 'my-session' },
    });
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() =>
      expect(useWorkoutStore.getState().draft!.exercises[0].exerciseName).toBe(
        'Flat Barbell Bench Press',
      ),
    );
    await waitSwitch(container);
  });

  it('(c) an unshared station is untouched, and (d) the same swap applies once', async () => {
    spyOnPartner({ running: swappedSession() });
    seedDraft(
      [
        makeExercise(),
        makeExercise({ localId: 'ex-2', exerciseSlug: 'flat-barbell-bench-press', exerciseName: 'Flat Barbell Bench Press', position: 2 }),
      ],
      PARTNER_SESSION,
    );
    const qc = makeQueryClient('lb');
    const { container, unmount } = renderFloor(qc);
    await waitFor(() =>
      expect(useWorkoutStore.getState().draft!.exercises[0].exerciseName).toBe('Flat Barbell Bench Press'),
    );
    await waitFor(() => expect(note(container)).toBe('Swapped with Tina: Flat Barbell Bench Press'));
    // Another read of the same session (the 20s tick): nothing more to apply.
    await act(async () => {
      await qc.refetchQueries();
    });
    expect(useWorkoutStore.getState().draft!.appliedPartnerSwapIds).toEqual(['le-tina-swap']);
    unmount();

    // Only the unshared station in the draft: no note, no change.
    seedDraft(
      [makeExercise({ exerciseSlug: 'flat-barbell-bench-press', exerciseName: 'Flat Barbell Bench Press' })],
      PARTNER_SESSION,
    );
    const alone = renderFloor(makeQueryClient('lb'));
    await waitSwitch(alone.container);
    expect(note(alone.container)).toBeNull();
    expect(useWorkoutStore.getState().draft!.exercises[0].exerciseName).toBe('Flat Barbell Bench Press');
  });
});

// Q17: a station is shared when her PLAN holds the lift, not only once she
// has logged it - the coach logs her first set.
describe('Floor - train together (Q17): shared by plan', () => {
  const PLAN = [{ position: 1, exerciseName: ' lat pulldown ', setupLabel: null }];

  function plannedSession(): SessionWithDetails {
    return { ...makePartnerSession(0), plan: PLAN };
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    // (a) logs on her side, which starts her rest: clear it for the next test.
    useRestStore.setState({ endsAt: null, partnerEndsAt: null });
    sessionSaveQueue.reset();
    vi.spyOn(utils, 'hapticImpactLight').mockImplementation(() => {});
    vi.spyOn(utils, 'hapticImpactMedium').mockImplementation(() => {});
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 2, fontScale: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  it('(a) her plan holds the lift, none logged: the switch renders and her first set logs, the lift created', async () => {
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner').mockResolvedValue(
      ok({ loggedExerciseId: 'le-tina-new', queued: false }),
    );
    spyOnPartner({ running: plannedSession() });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);

    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    expect(logSpy.mock.calls[0][0]).toBe(PARTNER_SESSION);
    expect(logSpy.mock.calls[0][1]).toEqual({ exerciseName: 'Lat Pulldown' });
  });

  it('(b) her plan without the lift, none logged: no switch, no write', async () => {
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner');
    spyOnPartner({
      running: { ...makePartnerSession(0), plan: [{ position: 1, exerciseName: 'Row', setupLabel: null }] },
    });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('(c) no plan on her session, a logged lift: shared (the older-session fallback)', async () => {
    spyOnPartner({ running: makePartnerSession(1) });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
  });

  // Owner, 2026-12-28: the published plan is one fire-and-forget write;
  // the live draft (republished on every change) is the truth about her
  // stations. A missing or empty plan never reads not today.
  it('(d) her plan null and her live draft carrying the lift: shared, and her side reads the live draft station\'s facts ahead of her history', async () => {
    const logSpy = vi.spyOn(WorkoutService, 'logSetForPartner').mockResolvedValue(
      ok({ loggedExerciseId: 'le-tina-new', queued: false }),
    );
    const running: SessionWithDetails = { ...makePartnerSession(0), exercises: [] };
    running.liveDraft = {
      stations: [
        {
          exerciseName: ' Lat Pulldown ',
          setupLabel: null,
          loadBasis: 'per-side',
          loadUnit: 'lb',
          eachSide: false,
          rating: null,
          sets: [],
        },
      ],
    };
    spyOnPartner({ running });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    // Her live draft says lb per hand, ahead of her kg-total history and
    // her kg profile.
    expect(container.querySelector('[testid="armed-set-step-hint"]')?.textContent).toBe('Step 5 lb per hand');
    fireEvent.click(container.querySelector('[testid="armed-set-log"]')!);
    await waitFor(() => expect(logSpy).toHaveBeenCalledTimes(1));
    expect(logSpy.mock.calls[0][2]).toEqual({ setupLabel: null, loadBasis: 'per-side', loadUnit: 'lb', eachSide: false });
  });

  it('(e) her plan an empty array and a lift logged today: shared (an empty plan no longer means nothing is shared)', async () => {
    spyOnPartner({ running: { ...makePartnerSession(1), plan: [] } });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
  });

  it('(f) her plan an empty array, no lift logged today and no live draft station: not shared, not today', async () => {
    spyOnPartner({ running: { ...makePartnerSession(0), plan: [], exercises: [] }, history: [] });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(
      () =>
        expect(container.querySelector('[testid="stage-station-lines-last-partner"]')?.textContent).toBe(
          'Tina not today',
        ),
      { timeout: 3000 },
    );
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();
  });
});

// Owner, 2026-12-28: "how we can re-connect / get caught up / recover".
// A station out of sync - attached, yet not shared - keeps `Tina not
// today`, says why in words and offers the two ways back: Share this
// station anyway (the station is shared from now on, whatever her
// session says) and Re-read her plan (the partner read again). Discard
// tells the truth about the sets the partner typed into my session.
describe('Floor - train together: a station out of sync says why, shares anyway, re-reads her plan; Discard names his sets', () => {
  const READ_FAILED = { success: false, error: { code: 'NETWORK_ERROR', message: 'offline' } } as never;
  const reason = (container: HTMLElement) =>
    container.querySelector('[testid="station-out-of-sync-reason"]')?.textContent;

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null, partnerEndsAt: null });
    sessionSaveQueue.reset();
    vi.spyOn(utils, 'hapticImpactLight').mockImplementation(() => {});
    vi.spyOn(utils, 'hapticImpactMedium').mockImplementation(() => {});
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 2, fontScale: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  it('her plan missing or empty: the partner line keeps Tina not today, and the reason under it reads Her plan is not on her session yet.', async () => {
    // No plan on the row, nothing logged, no history: not shared.
    spyOnPartner({ running: { ...makePartnerSession(0), exercises: [] }, history: [] });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const first = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(reason(first.container)).toBe('Her plan is not on her session yet.'), {
      timeout: 3000,
    });
    expect(first.container.querySelector('[testid="stage-station-lines-plan-partner"]')?.textContent).toBe(
      'Tina not today',
    );
    expect(first.container.querySelector('[testid="logger-who"]')).toBeNull();
    expect(first.container.querySelector('[testid="station-share-anyway"]')?.textContent).toBe(
      'Share this station anyway',
    );
    expect(first.container.querySelector('[testid="station-reread-plan"]')?.textContent).toBe(
      'Re-read her plan',
    );
    first.unmount();

    // The plan as an empty array reads the same.
    spyOnPartner({ running: { ...makePartnerSession(0), plan: [], exercises: [] }, history: [] });
    const second = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(reason(second.container)).toBe('Her plan is not on her session yet.'), {
      timeout: 3000,
    });
  });

  it('her plan without the lift: the reason reads She does not have this lift today.', async () => {
    spyOnPartner({
      running: { ...makePartnerSession(0), plan: [{ position: 1, exerciseName: 'Row', setupLabel: null }] },
      history: [],
    });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(reason(container)).toBe('She does not have this lift today.'), {
      timeout: 3000,
    });
  });

  it('no read of her session answered: the reason reads Her session is not being read., and Re-read her plan reads again - the switch shows once the read lands', async () => {
    spyOnPartner({});
    const readSpy = vi
      .spyOn(WorkoutService, 'getRunningSession')
      .mockResolvedValue(READ_FAILED);
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(reason(container)).toBe('Her session is not being read.'), {
      timeout: 3000,
    });
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();

    // Her session answers from now on; the tap is the read that brings it.
    const planned: SessionWithDetails = {
      ...makePartnerSession(0),
      plan: [{ position: 1, exerciseName: 'Lat Pulldown', setupLabel: null }],
    };
    readSpy.mockImplementation(async () => ok(planned));
    const readsBefore = readSpy.mock.calls.length;
    fireEvent.click(container.querySelector('[testid="station-reread-plan"]')!);
    await waitSwitch(container);
    expect(readSpy.mock.calls.length).toBe(readsBefore + 1);
    expect(container.querySelector('[testid="station-out-of-sync"]')).toBeNull();
  });

  it('Share this station anyway makes the station shared (the switch shows) and the name stays in the draft', async () => {
    spyOnPartner({ running: { ...makePartnerSession(0), plan: [], exercises: [] }, history: [] });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(container.querySelector('[testid="station-share-anyway"]')).not.toBeNull(), {
      timeout: 3000,
    });
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();

    fireEvent.click(container.querySelector('[testid="station-share-anyway"]')!);
    await waitSwitch(container);
    // Shared by hand: the reason block is gone, the lift is on the draft.
    expect(container.querySelector('[testid="station-out-of-sync"]')).toBeNull();
    expect(useWorkoutStore.getState().draft?.forcedSharedMovements).toEqual(['lat pulldown']);
  });

  it('Discard names the count and the partner when he logged sets into my session', async () => {
    const base = makePartnerSession(2, 's-mine');
    spyOnPartner({ mySession: { ...base, exercises: base.exercises.map((lift) => ({ ...lift, loggedBy: 'user-2' })) } });
    seedDraft([makeExercise()], PARTNER_SESSION);
    useWorkoutStore.setState((s) => ({ draft: { ...s.draft!, serverSessionId: 's-mine' } }));
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(container.textContent).toContain('2 of 3'));

    fireEvent.click(container.querySelector('[testid="stage-finish"]')!);
    await waitFor(() => expect(document.querySelector('[testid="stage-discard"]')?.textContent).toBe('Discard session'));
    fireEvent.click(document.querySelector('[testid="stage-discard"]')!);
    await waitFor(() =>
      expect(document.querySelector('[testid="stage-discard"]')?.textContent).toBe(
        'Tap again: deletes the 2 sets Tina logged',
      ),
    );
    // The accessibility label follows.
    expect(document.querySelector('[testid="stage-discard"]')?.getAttribute('aria-label')).toBe(
      'Tap again: deletes the 2 sets Tina logged',
    );
  });

  it('Discard without his sets keeps today\'s words', async () => {
    spyOnPartner({ partnerId: null });
    seedDraft(
      [makeExercise({ sets: [{ localId: 's1', position: 1, reps: 10, weight: 40, note: null }] })],
      null,
    );
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(container.textContent).toContain('1 of 3'));

    fireEvent.click(container.querySelector('[testid="stage-finish"]')!);
    await waitFor(() => expect(document.querySelector('[testid="stage-discard"]')?.textContent).toBe('Discard session'));
    fireEvent.click(document.querySelector('[testid="stage-discard"]')!);
    await waitFor(() =>
      expect(document.querySelector('[testid="stage-discard"]')?.textContent).toBe('Tap again to discard'),
    );
    expect(document.querySelector('[testid="stage-discard"]')?.getAttribute('aria-label')).toBe(
      'Tap again to discard session',
    );
  });
});

// THE BOARD'S LIFTER (owner, 2026-12-28): "click between me and Tina to
// see her weights at a glance in the board, and mine at a glance". The
// segment rides the board's fact line only while attached; on Tina the
// grid is hers - her stations, her planned weight per set in her unit,
// her done sets in ink - and my stations she lacks by name follow in red.
describe('Floor - the board\'s You | Tina segment: her planned weights at a glance', () => {
  /** The color of a text element's style, as React holds it. */
  function textColor(el: Element | null): unknown {
    const key = el ? Object.keys(el).find((k) => k.startsWith('__reactProps')) : undefined;
    const style = key ? (el![key as unknown as keyof typeof el] as { style?: unknown }).style : undefined;
    const parts = (Array.isArray(style) ? style : [style]).filter((p) => p && typeof p === 'object');
    return (parts[parts.length - 1] as { color?: unknown } | undefined)?.color;
  }
  const checked = (container: HTMLElement, tid: string) =>
    container.querySelector(`[testid="${tid}"]`)?.getAttribute('aria-checked');
  const cellTexts = (container: HTMLElement, row: number) =>
    Array.from(container.querySelectorAll(`[testid="floor-map-partner-row-${row}-line-0"] text`));
  const rowText = (container: HTMLElement, row: number, part: string) =>
    container.querySelector(`[testid="floor-map-partner-row-${row}-${part}"]`)?.textContent ?? null;

  /** The board opens collapsed; MAP expands it (the mocked ScrollView has no scrollTo). */
  async function openBoard(container: HTMLElement) {
    (container.querySelector('[testid="floor-scroll"]') as unknown as { scrollTo: () => void }).scrollTo = () => {};
    fireEvent.click(container.querySelector('[testid="stage-map"]')!);
    await waitFor(() => expect(container.querySelector('[testid="floor-map-summary"]')).not.toBeNull());
  }

  async function openTinasBoard(container: HTMLElement) {
    await waitFor(
      () => expect(container.querySelector('[testid="floor-board-lifter"]')).not.toBeNull(),
      { timeout: 3000 },
    );
    fireEvent.click(container.querySelector('[testid="floor-board-lifter-partner"]')!);
    await waitFor(() => expect(container.querySelector('[testid="floor-map-partner"]')).not.toBeNull());
  }

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null, partnerEndsAt: null });
    sessionSaveQueue.reset();
    vi.spyOn(utils, 'hapticImpactLight').mockImplementation(() => {});
    vi.spyOn(utils, 'hapticImpactMedium').mockImplementation(() => {});
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 2, fontScale: 1 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  it('1. the segment shows only while attached: You selected, the board mine', async () => {
    spyOnPartner({ partnerId: null });
    seedDraft([makeExercise()], null);
    const alone = renderFloor(makeQueryClient('lb'));
    await act(async () => {
      await Promise.resolve();
    });
    await openBoard(alone.container);
    expect(alone.container.querySelector('[testid="floor-board-lifter"]')).toBeNull();
    expect(alone.container.querySelector('[testid="floor-map-row-0"]')).not.toBeNull();
    alone.unmount();

    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await openBoard(container);
    await waitFor(() => expect(container.querySelector('[testid="floor-board-lifter"]')).not.toBeNull(), {
      timeout: 3000,
    });
    expect(checked(container, 'floor-board-lifter-you')).toBe('true');
    expect(checked(container, 'floor-board-lifter-partner')).toBe('false');
    expect(container.querySelector('[testid="floor-map-row-0"]')).not.toBeNull();
    expect(container.querySelector('[testid="floor-map-partner"]')).toBeNull();
  });

  it('2. Tina lists her stations with her planned weight in her unit, her done sets in ink, and the fact line reads her sets', async () => {
    // One server set of hers and one on her live draft: two done, three planned (my Rx).
    const running = makePartnerSession(1);
    running.liveDraft = {
      stations: [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: null,
          loadBasis: 'total',
          loadUnit: 'kg',
          eachSide: null,
          rating: null,
          sets: [{ reps: 8, weight: 61.5 }],
        },
      ],
    };
    spyOnPartner({ running });
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await openBoard(container);
    await openTinasBoard(container);

    expect(container.querySelector('[testid="floor-map-grid"]')).toBeNull();
    expect(rowText(container, 0, 'name')).toBe('Lat Pulldown');
    // The Today line: her weight in her unit (kg beside my lb), her range.
    expect(container.querySelector('[testid="floor-map-partner-row-0"]')?.textContent).toContain(
      `61.5 kg ${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`,
    );
    const texts = cellTexts(container, 0);
    expect(texts.map((t) => t.textContent)).toEqual([
      '61.5', `${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`,
      '61.5', `${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`,
      '61.5', `${COPY_MULTIPLY} 8${COPY_RANGE_DASH}10`,
    ]);
    // Ink is done: her two sets in ink, the third still muted.
    expect([0, 2, 4].map((i) => textColor(texts[i]))).toEqual([
      theme.colors.light.text,
      theme.colors.light.text,
      theme.colors.light.textMuted,
    ]);
    expect(container.querySelector('[testid="floor-map-summary"]')?.textContent).toBe('2 of 3 sets done');
  });

  it('3. a station of mine she lacks by name appends in red with the reason: not today, or other lift when her station at that position carries another lift', async () => {
    const bench = makeExercise({
      localId: 'ex-2',
      exerciseSlug: 'barbell-bench-press',
      exerciseName: 'Barbell Bench Press',
      position: 2,
    });
    spyOnPartner({
      running: { ...makePartnerSession(0), plan: [{ position: 1, exerciseName: 'Lat Pulldown', setupLabel: null }] },
    });
    seedDraft([makeExercise(), bench], PARTNER_SESSION);
    const first = renderFloor(makeQueryClient('lb'));
    await openBoard(first.container);
    await openTinasBoard(first.container);
    // Her one station, then my Bench in red with the reason; its cells are empty.
    expect(rowText(first.container, 0, 'name')).toBe('Lat Pulldown');
    expect(rowText(first.container, 1, 'missing')).toBe('Barbell Bench Press');
    expect(rowText(first.container, 1, 'reason')).toBe('Tina: not today');
    expect(textColor(first.container.querySelector('[testid="floor-map-partner-row-1-missing"]'))).toBe(
      theme.colors.light.brandText,
    );
    expect(cellTexts(first.container, 1)).toHaveLength(0);
    first.unmount();

    // Her second station carries another lift: the reason says so.
    spyOnPartner({
      running: {
        ...makePartnerSession(0),
        plan: [
          { position: 1, exerciseName: 'Lat Pulldown', setupLabel: null },
          { position: 2, exerciseName: 'Seated Row', setupLabel: null },
        ],
      },
    });
    seedDraft([makeExercise(), bench], PARTNER_SESSION);
    const second = renderFloor(makeQueryClient('lb'));
    await openBoard(second.container);
    await openTinasBoard(second.container);
    expect(rowText(second.container, 1, 'name')).toBe('Seated Row');
    expect(rowText(second.container, 2, 'missing')).toBe('Barbell Bench Press');
    expect(rowText(second.container, 2, 'reason')).toBe('Tina: other lift');
  });

  it('4. back on You the board is mine as before; the detach puts it back on You', async () => {
    spyOnPartner({});
    seedDraft([makeExercise()], PARTNER_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await openBoard(container);
    await openTinasBoard(container);
    expect(checked(container, 'floor-board-lifter-partner')).toBe('true');

    fireEvent.click(container.querySelector('[testid="floor-board-lifter-you"]')!);
    expect(container.querySelector('[testid="floor-map-partner"]')).toBeNull();
    expect(container.querySelector('[testid="floor-map-row-0"]')).not.toBeNull();
    expect(container.querySelector('[testid="floor-map-summary"]')?.textContent).toBe('0 of 3 sets done');

    // Tina again, then the detach: the segment leaves, and a re-attach opens on You.
    fireEvent.click(container.querySelector('[testid="floor-board-lifter-partner"]')!);
    useWorkoutStore.setState((s) => ({ draft: { ...s.draft!, partnerSessionId: null } }));
    await waitFor(() => expect(container.querySelector('[testid="floor-board-lifter"]')).toBeNull());
    expect(container.querySelector('[testid="floor-map-partner"]')).toBeNull();
    useWorkoutStore.setState((s) => ({ draft: { ...s.draft!, partnerSessionId: PARTNER_SESSION } }));
    await waitFor(() => expect(container.querySelector('[testid="floor-board-lifter"]')).not.toBeNull(), {
      timeout: 3000,
    });
    expect(checked(container, 'floor-board-lifter-you')).toBe('true');
    expect(container.querySelector('[testid="floor-map-row-0"]')).not.toBeNull();
  });
});
