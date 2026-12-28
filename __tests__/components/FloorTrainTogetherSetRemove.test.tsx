// __tests__/components/FloorTrainTogetherSetRemove.test.tsx
// TRAIN TOGETHER (owner report 2026-12-27): "I logged for Tina a set she
// didn't do then I couldn't x it out and neither could she." The X on a
// done set only knew how to drop a set from the signed-in lifter's own
// local draft, so every server set (the partner's row in my session, my
// row in her session, a queued partner set) met a silent return.
//   1. her side: a set I typed (lift loggedBy me) has an X; confirm
//      deletes it from HER session and her running read refreshes;
//   2. her side: a set that is hers (lift loggedBy null) has no X - a
//      control that cannot act is never drawn;
//   3. my side: a set she typed into MY running session has an X;
//      confirm deletes it from my session id;
//   4. her side: a queued partner set (network down) has an X; confirm
//      drops it from the queue and writes nothing.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, fireEvent, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as RN from 'react-native';
import { ThemeProvider, ToastProvider } from '../../context';
import { Floor } from '../../components/composed';
import { WorkoutService, sessionSaveQueue } from '../../services';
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
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';

const NOW = new Date('2026-12-27T12:00:00.000Z');
const PARTNER_SESSION = 'sess-tina';
const MY_SESSION = 'sess-me';
const ME = 'u1';
const PARTNER = 'user-2';

function makeProfile(weightUnit: WeightUnit): Profile {
  return {
    id: ME,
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

function seedDraft(partnerSessionId: string | null, serverSessionId: string | null) {
  useWorkoutStore.setState({
    draft: {
      date: '2026-12-27',
      day: 1,
      sessionMode: 'am',
      program: { kind: 'starter', program: 'ppl' },
      adHoc: true,
      notes: '',
      exercises: [makeExercise()],
      cardio: [],
      serverSessionId,
      partnerSessionId,
    },
    isSaving: false,
    sessionError: null,
    selectedExerciseLocalId: 'ex-1',
  });
}

/** A Lat Pulldown lift with sets, owned by `userId`, typed by `loggedBy`. */
function makeLiftSession(args: {
  id: string;
  userId: string;
  loggedBy: string | null;
  setIds: string[];
  setWeight?: number;
}): SessionWithDetails {
  return {
    id: args.id,
    userId: args.userId,
    startedAt: '2026-12-27T10:00:00.000Z',
    note: null,
    splitDay: 1,
    exercises: [
      {
        id: `le-${args.id}`,
        sessionId: args.id,
        exerciseId: 'ex-lat',
        position: 1,
        tags: [],
        setupLabel: null,
        loadBasis: 'total',
        loadUnit: 'kg',
        eachSide: null,
        note: null,
        rating: null,
        loggedBy: args.loggedBy,
        exerciseName: 'Lat Pulldown',
        sets: args.setIds.map((id, i) => ({
          id,
          loggedExerciseId: `le-${args.id}`,
          position: i + 1,
          reps: 10,
          weight: args.setWeight ?? 61.5,
          note: null,
        })),
      },
    ],
    cardio: [],
  };
}

function spyOnPartner(args: { herSession?: SessionWithDetails | null; mySession?: SessionWithDetails | null }) {
  const herSession =
    args.herSession === undefined
      ? makeLiftSession({ id: PARTNER_SESSION, userId: PARTNER, loggedBy: ME, setIds: ['set-her-1'] })
      : args.herSession;
  vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(PARTNER);
  vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async (userId) => {
    if (userId !== PARTNER) return ok(null);
    return ok(herSession);
  });
  vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
    ok({ displayName: 'Tina', weightUnit: 'kg' as WeightUnit }),
  );
  vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
  vi.spyOn(WorkoutService, 'getSessionDetail').mockResolvedValue(ok(args.mySession ?? null));
}

async function waitSwitch(container: HTMLElement) {
  await waitFor(
    () => expect(container.querySelector('[testid="logger-who"]')).not.toBeNull(),
    { timeout: 3000 },
  );
}

describe('Floor - train together: taking a set back (2026-12-27)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(NOW);
    useAuthStore.getState().setSession({ userId: ME, email: 'lifter@example.com' });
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

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  it('1. her side: a set I typed has an X; confirm deletes it from HER session and her read refreshes', async () => {
    const delSpy = vi
      .spyOn(WorkoutService, 'deleteSessionSet')
      .mockResolvedValue(ok(undefined));
    spyOnPartner({});
    seedDraft(PARTNER_SESSION, MY_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);

    const cross = container.querySelector('[testid="stage-set-remove-1"]');
    expect(cross).not.toBeNull();
    fireEvent.click(cross!);
    expect(container.querySelector('[testid="stage-set-remove-dialog"]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(400);
    });
    const readsBefore = (WorkoutService.getRunningSession as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    fireEvent.click(container.querySelector('[testid="stage-set-remove-confirm"]')!);

    await waitFor(() => expect(delSpy).toHaveBeenCalledTimes(1));
    expect(delSpy.mock.calls[0]).toEqual(['set-her-1', PARTNER_SESSION]);
    // Her running read is refreshed so the row leaves both phones.
    await waitFor(() =>
      expect(
        (WorkoutService.getRunningSession as unknown as { mock: { calls: unknown[] } }).mock.calls
          .length,
      ).toBeGreaterThan(readsBefore),
    );
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(0);
  });

  it('2. her side: her own set (lift loggedBy null) draws no X', async () => {
    spyOnPartner({
      herSession: makeLiftSession({
        id: PARTNER_SESSION,
        userId: PARTNER,
        loggedBy: null,
        setIds: ['set-her-1'],
      }),
    });
    seedDraft(PARTNER_SESSION, MY_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    await waitFor(() =>
      expect(container.querySelector('[testid="stage-set-row-1"]')).not.toBeNull(),
    );
    expect(container.querySelector('[testid="stage-set-remove-1"]')).toBeNull();
  });

  it('3. my side: a set she typed into my running session has an X; confirm deletes it from MY session', async () => {
    const delSpy = vi
      .spyOn(WorkoutService, 'deleteSessionSet')
      .mockResolvedValue(ok(undefined));
    spyOnPartner({
      herSession: null,
      mySession: makeLiftSession({
        id: MY_SESSION,
        userId: ME,
        loggedBy: PARTNER,
        setIds: ['set-him-1'],
      }),
    });
    seedDraft(null, MY_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(
      () => expect(container.querySelector('[testid="stage-set-remove-1"]')).not.toBeNull(),
      { timeout: 3000 },
    );
    fireEvent.click(container.querySelector('[testid="stage-set-remove-1"]')!);
    expect(container.querySelector('[testid="stage-set-remove-dialog"]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.click(container.querySelector('[testid="stage-set-remove-confirm"]')!);
    await waitFor(() => expect(delSpy).toHaveBeenCalledTimes(1));
    expect(delSpy.mock.calls[0]).toEqual(['set-him-1', MY_SESSION]);
    expect(useWorkoutStore.getState().draft?.exercises[0].sets).toHaveLength(0);
  });

  it('4. her side: a queued partner set (network down) has an X; confirm drops it from the queue and writes nothing', async () => {
    const delSpy = vi
      .spyOn(WorkoutService, 'deleteSessionSet')
      .mockResolvedValue(ok(undefined));
    sessionSaveQueue.enqueuePartnerSet({
      sessionId: PARTNER_SESSION,
      exercise: { exerciseName: 'Lat Pulldown' },
      setup: { setupLabel: null, loadBasis: 'total', loadUnit: 'kg', eachSide: false },
      set: { weight: 61.5, reps: 10 },
    });
    spyOnPartner({
      herSession: makeLiftSession({
        id: PARTNER_SESSION,
        userId: PARTNER,
        loggedBy: ME,
        setIds: [],
      }),
    });
    seedDraft(PARTNER_SESSION, MY_SESSION);
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitSwitch(container);
    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);

    const cross = container.querySelector('[testid="stage-set-remove-1"]');
    expect(cross).not.toBeNull();
    fireEvent.click(cross!);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.click(container.querySelector('[testid="stage-set-remove-confirm"]')!);

    expect(sessionSaveQueue.getAll()).toEqual([]);
    expect(delSpy).not.toHaveBeenCalled();
  });
});
