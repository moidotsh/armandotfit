// __tests__/components/FloorTrainTogetherWanted.test.tsx
// TRAIN TOGETHER (Q6, foolproof): the switch appears by itself. The way
// in on Home sets the intent (DraftSession.trainTogetherWanted). On the
// Floor, one effect attaches the partner's running session the moment
// the partner context says it runs - no tap, no app switch; Q5's
// 20-second re-read brings the news. While the intent stands and her
// session does not run, the Floor prints one muted line in the
// continuity-note slot (`stage-partner-waiting`); it leaves when she
// starts or when the intent clears. The intent clears when her session
// ends (the existing detach path) and on detachPartnerSession. Without
// a partner linked, nothing prints and nothing is read (D3). The
// service is spied at its boundary (T2); the partner context's re-read
// is driven the way the app drives it (AppState 'active').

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
import { theme } from '../../constants';
import {
  useAuthStore,
  useDeloadStore,
  useProgramOverrideStore,
  useRestStore,
  useWorkoutStore,
  type DraftExercise,
} from '../../stores';
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const PARTNER_SESSION = 'sess-tina';
const WAITING_TEXT = "Waiting for Tina's session. The switch appears when she starts.";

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

function seedDraft(args: { trainTogetherWanted: boolean; partnerSessionId: string | null }) {
  useWorkoutStore.setState({
    draft: {
      date: '2026-12-22',
      day: 1,
      sessionMode: 'am',
      program: { kind: 'starter', program: 'ppl' },
      adHoc: true,
      notes: '',
      exercises: [makeExercise()],
      cardio: [],
      serverSessionId: null,
      partnerSessionId: args.partnerSessionId,
      trainTogetherWanted: args.trainTogetherWanted,
    },
    isSaving: false,
    sessionError: null,
    selectedExerciseLocalId: 'ex-1',
  });
}

/** Tina's running session: Lat Pulldown, 61.5 kg x 10 so far. */
function makePartnerSession(): SessionWithDetails {
  return {
    id: PARTNER_SESSION,
    userId: 'user-2',
    startedAt: '2026-12-22T10:00:00.000Z',
    note: null,
    splitDay: 1,
    exercises: [
      {
        id: 'le-tina-1',
        sessionId: PARTNER_SESSION,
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
        sets: [
          { id: 'set-tina-1', loggedExerciseId: 'le-tina-1', position: 1, reps: 10, weight: 61.5, note: null },
        ],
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

/** The partner linked, `running` on the server, the facts and the
 *  history in place. Returns the setter the test uses when she starts
 *  or ends her session (the next read answers with it). */
function spyOnPartner(initial: SessionWithDetails | null, partnerId: string | null = 'user-2') {
  let running = initial;
  vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(partnerId);
  vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async (userId) => {
    if (userId !== 'user-2') return ok(null);
    return ok(running);
  });
  vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
    ok({ displayName: 'Tina', weightUnit: 'kg' }),
  );
  vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok(makePartnerHistory()));
  return (next: SessionWithDetails | null) => {
    running = next;
  };
}

/** The hook's front-return listener, captured so the test can drive
 *  the re-read the way the app does (AppState 'active'). */
function captureAppState() {
  let onAppState: ((state: string) => void) | null = null;
  vi.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, handler) => {
    onAppState = handler as (state: string) => void;
    return { remove: () => {} };
  });
  return () => {
    if (!onAppState) throw new Error('AppState listener not registered');
    return onAppState;
  };
}

function flattenedStyle(el: Element | null | undefined): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  const raw = (el as unknown as Record<string, { style?: unknown }>)[key]?.style;
  const out: Record<string, unknown> = {};
  const visit = (item: unknown) => {
    if (!item) return;
    if (Array.isArray(item)) {
      for (const child of item) visit(child);
      return;
    }
    if (typeof item === 'object') Object.assign(out, item);
  };
  visit(raw);
  return out;
}

describe('Floor - train together (Q6): the switch appears by itself', () => {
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

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  it('Q6-3. the intent set, her session not running: the waiting line prints in the muted meta type; when her session appears the attach happens with no tap, the switch renders and the line leaves', async () => {
    const setRunning = spyOnPartner(null);
    const front = captureAppState();
    seedDraft({ trainTogetherWanted: true, partnerSessionId: null });
    const { container } = renderFloor(makeQueryClient('lb'));
    // The reads land: linked, known, not running.
    await waitFor(() => expect(WorkoutService.getUserFacts).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const line = container.querySelector('[testid="stage-partner-waiting"]');
    expect(line).not.toBeNull();
    const text = container.querySelector('[testid="stage-partner-waiting-text"]');
    expect(text?.textContent).toBe(WAITING_TEXT);
    expect(flattenedStyle(text).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(text).fontSize).toBe(theme.typography.mobileMeta.fontSize);
    // Nothing attached yet: no switch, no write.
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();

    // She starts: the next read (Q5's tick, driven here as the front
    // rule drives it) says her session runs.
    setRunning(makePartnerSession());
    await act(async () => {
      front()('active');
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    // The attach happened by itself, and the switch is on the dock.
    await waitFor(() =>
      expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe(PARTNER_SESSION),
    );
    await waitFor(() =>
      expect(container.querySelector('[testid="logger-who"]')).not.toBeNull(),
    );
    // The intent stands (the attach is its doing); the line is gone.
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(true);
    expect(container.querySelector('[testid="stage-partner-waiting"]')).toBeNull();
    expect(container.textContent).not.toContain('Waiting for');
  });

  it("Q6-3b. the waiting line carries Re-read: the tap reads her session again (owner, 2026-12-28)", async () => {
    spyOnPartner(null);
    seedDraft({ trainTogetherWanted: true, partnerSessionId: null });
    const { container } = renderFloor(makeQueryClient('lb'));
    const read = vi.mocked(WorkoutService.getRunningSession);
    await waitFor(() => expect(container.querySelector('[testid="waiting-reread"]')).not.toBeNull());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const readsBefore = read.mock.calls.length;

    fireEvent.click(container.querySelector('[testid="waiting-reread"]')!);

    await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(readsBefore));
  });

  it('Q6-4. the intent set and attached: when her session ends the detach path clears the attach and the intent, the switch leaves, and no line prints', async () => {
    const setRunning = spyOnPartner(makePartnerSession());
    const front = captureAppState();
    vi.spyOn(sessionSaveQueue, 'flush').mockResolvedValue({ synced: 0, remaining: 0, stoppedOnError: false, droppedPartnerSets: 0 });
    seedDraft({ trainTogetherWanted: true, partnerSessionId: PARTNER_SESSION });
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() =>
      expect(container.querySelector('[testid="logger-who"]')).not.toBeNull(),
    );
    expect(container.querySelector('[testid="stage-partner-waiting"]')).toBeNull();

    // She ends it: the next read says nothing runs.
    setRunning(null);
    await act(async () => {
      front()('active');
      await Promise.resolve();
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(container.querySelector('[testid="logger-who"]')).toBeNull(),
    );
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(false);
    expect(container.querySelector('[testid="stage-partner-waiting"]')).toBeNull();
  });

  it('Q6-6. not linked: with the intent on the draft nothing prints, nothing attaches, nothing is read', async () => {
    const running = vi.spyOn(WorkoutService, 'getRunningSession');
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' }),
    );
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    seedDraft({ trainTogetherWanted: true, partnerSessionId: null });
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(WorkoutService.resolveTrainingPartner).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(running).not.toHaveBeenCalled();
    expect(container.querySelector('[testid="stage-partner-waiting"]')).toBeNull();
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();
    expect(container.textContent).not.toContain('Waiting for');
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
  });

  it('Q6-6b. linked, the intent not set, her session running: nothing attaches by itself and no line prints (today, unchanged)', async () => {
    spyOnPartner(makePartnerSession());
    seedDraft({ trainTogetherWanted: false, partnerSessionId: null });
    const { container } = renderFloor(makeQueryClient('lb'));
    await waitFor(() => expect(WorkoutService.getUserFacts).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();
    expect(container.querySelector('[testid="stage-partner-waiting"]')).toBeNull();
  });
});
