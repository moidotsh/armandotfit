// __tests__/app/exerciseDetailHint.test.tsx
// Pins Run C (Setup Continuity, R5) on app/exercise-detail.tsx:
// - Split lift (named + plain) shows quiet muted/ink plain-lift count + ASSIGN SETUP
// - Never-named (plain-only) lift and named-only split lift show nothing
// - Guest (unauthenticated) sees nothing
// - Count carries "+" when session history is at HISTORY_LIMIT (200)
// - Tapping ASSIGN SETUP opens SetupRelabelSheet in place (no trip to Settings)
// - Merge/rename immediately refreshes chips, YOUR BEST, TRAJECTORY, WEEKLY WORK,
//   syncs holders, and renders persistent inline UNDO that restores everything
// - No new red mark is introduced by the hint

import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { theme } from '../../constants';
import { HISTORY_LIMIT } from '../../hooks';
import { queryKeys } from '../../lib/react-query';
import { WorkoutService, sessionSaveQueue, slotKey } from '../../services';
import {
  useAuthStore,
  useNetworkStore,
  useProgramOverrideStore,
  useSplitPreferenceStore,
  useWorkoutStore,
} from '../../stores';
import { AuthService } from '../../utils/supabase';
import { ok, type TrackedRelabelResult } from '../../utils/supabase/repositories';
import { fromDisplayWeight } from '../../utils';
import ExerciseDetailScreen, {
  formatPlainLiftHintAccessibilityLabel,
  formatPlainLiftHintCount,
} from '../../app/exercise-detail';
import type { Profile, SessionWithDetails } from '../../shared/types';

const SIGNED_IN_PROFILE: Profile = {
  id: 'user-1',
  displayName: 'Lifter',
  restDays: [],
  dynamicRestDays: 0,
  daysOff: [],
  weightUnit: 'lb',
  programPreference: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const RED_TOKENS = new Set<string>([
  theme.colors.light.brand,
  theme.colors.light.brandText,
  theme.colors.light.alert,
  theme.colors.light.status.error,
  theme.colors.dark.brand,
  theme.colors.dark.brandText,
  theme.colors.dark.alert,
  theme.colors.dark.status.error,
]);

function typeIntoTextInput(element: Element, text: string) {
  const propsKey = Object.keys(element).find((key) => key.startsWith('__reactProps'));
  if (!propsKey) {
    throw new Error('Could not find React props on TextInput element');
  }
  const reactProps = (element as unknown as Record<string, Record<string, unknown>>)[propsKey];
  const onChangeText = reactProps?.onChangeText;
  if (typeof onChangeText !== 'function') {
    throw new Error('TextInput element has no onChangeText prop');
  }
  act(() => {
    (onChangeText as (value: string) => void)(text);
  });
}

function byTestId(root: ParentNode, id: string): Element | null {
  return root.querySelector(`[testid="${id}"]`);
}

/** Read flattened RN style passed to a mocked host element in jsdom. */
function flattenedStyle(el: Element | null): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  const raw = (el as unknown as Record<string, { style?: unknown }>)[key]?.style;
  const out: Record<string, unknown> = {};
  const visit = (s: unknown) => {
    if (!s) return;
    if (Array.isArray(s)) {
      s.forEach(visit);
    } else if (typeof s === 'object') {
      Object.assign(out, s);
    }
  };
  visit(raw);
  return out;
}

function countRedElements(root: Element): number {
  let count = 0;
  const elements = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const el of elements) {
    const s = flattenedStyle(el);
    if (
      (typeof s.color === 'string' && RED_TOKENS.has(s.color)) ||
      (typeof s.backgroundColor === 'string' && RED_TOKENS.has(s.backgroundColor)) ||
      (typeof s.borderColor === 'string' && RED_TOKENS.has(s.borderColor))
    ) {
      count += 1;
    }
  }
  return count;
}

function makeSession(args: {
  id: string;
  startedAt: string;
  exerciseName: string;
  setupLabel: string | null;
  weightLb: number;
  reps?: number;
  setsCount?: number;
  rowId?: string;
}): SessionWithDetails {
  const rowId = args.rowId ?? `row-${args.id}`;
  const setsCount = args.setsCount ?? 2;
  const reps = args.reps ?? 10;
  return {
    id: args.id,
    userId: 'user-1',
    startedAt: args.startedAt,
    note: null,
    splitDay: 2,
    exercises: [
      {
        id: rowId,
        sessionId: args.id,
        exerciseId: 'ex-1',
        exerciseName: args.exerciseName,
        position: 1,
        tags: [],
        setupLabel: args.setupLabel,
        loadBasis: 'total',
        loadUnit: null,
        eachSide: null,
        note: null,
        rating: 'right',
        sets: Array.from({ length: setsCount }, (_, idx) => ({
          id: `${rowId}-set-${idx + 1}`,
          loggedExerciseId: rowId,
          position: idx + 1,
          reps,
          weight: fromDisplayWeight(args.weightLb, 'lb'),
          note: null,
        })),
      },
    ],
    cardio: [],
  };
}

function makeSplitLatPulldownHistory(): SessionWithDetails[] {
  // 2 named lifts (dual pulley) across 2 weeks + 3 plain lifts across 3 earlier weeks
  return [
    makeSession({
      id: 'sess-5',
      rowId: 'row-dp-2',
      startedAt: '2026-12-10T18:00:00.000Z',
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      weightLb: 190,
      reps: 10,
      setsCount: 2,
    }),
    makeSession({
      id: 'sess-4',
      rowId: 'row-dp-1',
      startedAt: '2026-12-03T18:00:00.000Z',
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      weightLb: 180,
      reps: 10,
      setsCount: 2,
    }),
    makeSession({
      id: 'sess-3',
      rowId: 'row-plain-3',
      startedAt: '2026-11-26T18:00:00.000Z',
      exerciseName: 'Lat Pulldown',
      setupLabel: null,
      weightLb: 170,
      reps: 10,
      setsCount: 2,
    }),
    makeSession({
      id: 'sess-2',
      rowId: 'row-plain-2',
      startedAt: '2026-11-19T18:00:00.000Z',
      exerciseName: 'Lat Pulldown',
      setupLabel: null,
      weightLb: 165,
      reps: 10,
      setsCount: 2,
    }),
    makeSession({
      id: 'sess-1',
      rowId: 'row-plain-1',
      startedAt: '2026-11-12T18:00:00.000Z',
      exerciseName: 'Lat Pulldown',
      setupLabel: null,
      weightLb: 160,
      reps: 10,
      setsCount: 2,
    }),
  ];
}

function makeQueryClient(history: SessionWithDetails[]) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: Infinity },
    },
  });
  qc.setQueryData(queryKeys.profile.current(), SIGNED_IN_PROFILE);
  qc.setQueryData(queryKeys.workouts.history(), history);
  return qc;
}

function renderExerciseDetail(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <ExerciseDetailScreen />
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

function setSignedIn() {
  vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
    userId: 'user-1',
    email: 'lifter@example.com',
    accessToken: 'tok',
    refreshToken: 'ref',
  });
  useAuthStore.getState().setSession({
    userId: 'user-1',
    email: 'lifter@example.com',
  });
}

function setGuest() {
  vi.spyOn(AuthService, 'restoreSession').mockResolvedValue(null);
  useAuthStore.getState().setSession(null);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'lat-pulldown' });
  useAuthStore.getState().reset();
  useNetworkStore.getState().setOnline();
  useWorkoutStore.getState().resetSession();
  useProgramOverrideStore.setState({ overrides: {} });
  useSplitPreferenceStore.setState({
    splitType: 'twoADay',
    sessionMode: 'am',
    edition: 'upper',
    liveProgram: { kind: 'edition', split: 'twoADay' },
  });
  sessionSaveQueue.reset();
  vi.spyOn(AuthService, 'onAuthStateChange').mockReturnValue(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(useLocalSearchParams).mockReturnValue({});
  useWorkoutStore.getState().resetSession();
  useProgramOverrideStore.setState({ overrides: {} });
  sessionSaveQueue.reset();
});

describe('ExerciseDetailScreen split-history plain-lift hint (Run C / R5)', () => {
  it('shows the quiet count line and ASSIGN SETUP button on a split lift (signed in)', async () => {
    setSignedIn();
    const qc = makeQueryClient(makeSplitLatPulldownHistory());

    const { container } = renderExerciseDetail(qc);

    await waitFor(() => {
      expect(byTestId(container, 'entry-plain-hint')).toBeTruthy();
    });

    expect(byTestId(container, 'entry-plain-hint-count')?.textContent).toBe('3 plain lifts');
    const actionBtn = byTestId(container, 'entry-plain-hint-action');
    expect(actionBtn?.textContent).toBe('ASSIGN SETUP');
    expect(actionBtn?.getAttribute('aria-label')).toBe('Assign setup to 3 plain lifts');
  });

  it('formats singular count as "1 plain lift" when only one plain lift exists', async () => {
    setSignedIn();
    const history = [
      makeSession({
        id: 'sess-2',
        startedAt: '2026-12-10T18:00:00.000Z',
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 190,
      }),
      makeSession({
        id: 'sess-1',
        startedAt: '2026-12-03T18:00:00.000Z',
        exerciseName: 'Lat Pulldown',
        setupLabel: null,
        weightLb: 165,
      }),
    ];
    const qc = makeQueryClient(history);

    const { container } = renderExerciseDetail(qc);

    await waitFor(() => {
      expect(byTestId(container, 'entry-plain-hint-count')?.textContent).toBe('1 plain lift');
    });
    expect(byTestId(container, 'entry-plain-hint-action')?.getAttribute('aria-label')).toBe(
      'Assign setup to 1 plain lift',
    );
  });

  it('shows nothing on a never-named (plain-only) lift', async () => {
    setSignedIn();
    vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'flat-barbell-bench-press' });
    const history = [
      makeSession({
        id: 'bp-2',
        startedAt: '2026-12-10T18:00:00.000Z',
        exerciseName: 'Flat Barbell Bench Press',
        setupLabel: null,
        weightLb: 225,
      }),
      makeSession({
        id: 'bp-1',
        startedAt: '2026-12-03T18:00:00.000Z',
        exerciseName: 'Flat Barbell Bench Press',
        setupLabel: null,
        weightLb: 215,
      }),
    ];
    const qc = makeQueryClient(history);

    const { container } = renderExerciseDetail(qc);

    await waitFor(() => {
      expect(byTestId(container, 'entry-trajectory')).toBeTruthy();
    });

    expect(byTestId(container, 'entry-plain-hint')).toBeNull();
    expect(byTestId(container, 'entry-plain-hint-action')).toBeNull();
  });

  it('shows nothing on a split lift whose setups are all named (no plain group)', async () => {
    setSignedIn();
    const history = [
      makeSession({
        id: 'dp-1',
        startedAt: '2026-12-10T18:00:00.000Z',
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 190,
      }),
      makeSession({
        id: 'sp-1',
        startedAt: '2026-12-03T18:00:00.000Z',
        exerciseName: 'Lat Pulldown',
        setupLabel: 'single pulley',
        weightLb: 170,
      }),
    ];
    const qc = makeQueryClient(history);

    const { container } = renderExerciseDetail(qc);

    await waitFor(() => {
      expect(byTestId(container, 'entry-trajectory')).toBeTruthy();
    });

    expect(byTestId(container, 'entry-plain-hint')).toBeNull();
  });

  it('shows nothing for a guest even if cached history holds a split lift', async () => {
    setGuest();
    const qc = makeQueryClient(makeSplitLatPulldownHistory());

    const { container, getByText } = renderExerciseDetail(qc);

    await waitFor(() => {
      expect(getByText('Lat Pulldown')).toBeTruthy();
    });

    expect(byTestId(container, 'entry-plain-hint')).toBeNull();
    expect(byTestId(container, 'entry-plain-hint-action')).toBeNull();
    expect(byTestId(document.body, 'entry-relabel-sheet-meta')).toBeNull();
  });

  it('carries the plus sign on the plain-lift count when at HISTORY_LIMIT (200 sessions)', async () => {
    setSignedIn();
    const baseMs = Date.parse('2026-12-10T18:00:00.000Z');
    const sessions: SessionWithDetails[] = [];

    // 1 named Lat Pulldown + 14 plain Lat Pulldowns + 185 filler sessions = 200 total
    sessions.push(
      makeSession({
        id: 'named-0',
        startedAt: new Date(baseMs).toISOString(),
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 195,
      }),
    );
    for (let i = 0; i < 14; i += 1) {
      sessions.push(
        makeSession({
          id: `plain-${i}`,
          startedAt: new Date(baseMs - (i + 1) * 86_400_000).toISOString(),
          exerciseName: 'Lat Pulldown',
          setupLabel: null,
          weightLb: 170,
        }),
      );
    }
    for (let i = sessions.length; i < HISTORY_LIMIT; i += 1) {
      sessions.push(
        makeSession({
          id: `other-${i}`,
          startedAt: new Date(baseMs - (i + 1) * 86_400_000).toISOString(),
          exerciseName: 'Bench Press',
          setupLabel: null,
          weightLb: 185,
        }),
      );
    }
    expect(sessions.length).toBe(HISTORY_LIMIT);

    const qc = makeQueryClient(sessions);
    const { container } = renderExerciseDetail(qc);

    await waitFor(() => {
      expect(byTestId(container, 'entry-plain-hint-count')?.textContent).toBe('14+ plain lifts');
    });
    expect(byTestId(container, 'entry-plain-hint-action')?.getAttribute('aria-label')).toBe(
      'Assign setup to 14+ plain lifts',
    );

    // Pure helper checks for exact edge cases
    expect(formatPlainLiftHintCount(14, false)).toBe('14 plain lifts');
    expect(formatPlainLiftHintCount(14, true)).toBe('14+ plain lifts');
    expect(formatPlainLiftHintCount(1, false)).toBe('1 plain lift');
    expect(formatPlainLiftHintCount(1, true)).toBe('1+ plain lifts');
    expect(formatPlainLiftHintAccessibilityLabel(14, false)).toBe(
      'Assign setup to 14 plain lifts',
    );
  });

  it('tapping ASSIGN SETUP opens SetupRelabelSheet in place with Plain setup selected (no trip to Settings)', async () => {
    setSignedIn();
    const countSpy = vi
      .spyOn(WorkoutService, 'countSetupRows')
      .mockResolvedValue(ok({ total: 14, liftsWithSets: 14 }));

    const qc = makeQueryClient(makeSplitLatPulldownHistory());
    const { container } = renderExerciseDetail(qc);

    await waitFor(() => {
      expect(byTestId(container, 'entry-plain-hint-action')).toBeTruthy();
    });
    expect(byTestId(document.body, 'entry-relabel-sheet-meta')).toBeNull();

    await act(async () => {
      fireEvent.click(byTestId(container, 'entry-plain-hint-action')!);
    });

    await waitFor(() => {
      const meta = byTestId(document.body, 'entry-relabel-sheet-meta');
      expect(meta?.textContent).toContain('Plain setup');
      expect(meta?.textContent).toContain('14 lifts');
    });

    expect(countSpy).toHaveBeenCalledWith('Lat Pulldown', null);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('refreshes chips, YOUR BEST, TRAJECTORY, WEEKLY WORK after merge and restores on inline UNDO', async () => {
    setSignedIn();

    const splitHistory = makeSplitLatPulldownHistory();
    const mergedHistory: SessionWithDetails[] = splitHistory.map((sess) => ({
      ...sess,
      exercises: sess.exercises.map((ex) => ({
        ...ex,
        setupLabel: 'dual pulley',
      })),
    }));

    let currentHistory = splitHistory;
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockImplementation(async () =>
      ok(currentHistory),
    );
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 3, liftsWithSets: 3 }),
    );

    const trackedResult: TrackedRelabelResult = {
      changed: [
        { id: 'row-plain-1', previousLabel: null },
        { id: 'row-plain-2', previousLabel: null },
        { id: 'row-plain-3', previousLabel: null },
      ],
      failed: [],
      complete: true,
      total: 3,
      liftsWithSets: 3,
    };
    const relabelSpy = vi
      .spyOn(WorkoutService, 'relabelSetupTracked')
      .mockImplementation(async () => {
        currentHistory = mergedHistory;
        return ok(trackedResult);
      });
    const restoreSpy = vi
      .spyOn(WorkoutService, 'restoreSetupLabels')
      .mockImplementation(async () => {
        currentHistory = splitHistory;
        return ok(3);
      });

    // Seed an active pinned slot on Plain for Lat Pulldown to confirm holder sync
    const latSlot = slotKey('twoADay', 2, 'pm', 1);
    useProgramOverrideStore.setState({
      overrides: {
        [latSlot]: { setupLabel: null },
      },
    });

    const qc = makeQueryClient(splitHistory);
    const { container, getByText, queryByText } = renderExerciseDetail(qc);

    // Before merge: 2 chips (dual pulley + Plain), dual pulley has 2 trajectory rows and 2 weekly rows
    await waitFor(() => {
      expect(byTestId(container, 'entry-plain-hint-count')?.textContent).toBe('3 plain lifts');
    });
    expect(getByText('Plain')).toBeTruthy();
    expect(byTestId(container, 'entry-last-line')?.textContent).toContain('190 × 10');
    expect(
      byTestId(container, 'entry-trajectory')?.querySelectorAll('[testid^="entry-trajectory-line-"]').length,
    ).toBe(2);
    expect(
      byTestId(container, 'entry-volume')?.querySelectorAll('[testid^="entry-volume-line-"]').length,
    ).toBe(2);

    // Tap ASSIGN SETUP -> pick 'dual pulley' merge target -> MERGE SETUPS
    await act(async () => {
      fireEvent.click(byTestId(container, 'entry-plain-hint-action')!);
    });
    await waitFor(() => {
      expect(byTestId(document.body, 'entry-relabel-sheet-merge-option-0')).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(byTestId(document.body, 'entry-relabel-sheet-merge-option-0')!);
    });
    await waitFor(() => {
      expect(byTestId(document.body, 'entry-relabel-sheet-merge-confirm')).toBeTruthy();
    });
    await act(async () => {
      fireEvent.click(byTestId(document.body, 'entry-relabel-sheet-merge-confirm')!);
    });

    expect(relabelSpy).toHaveBeenCalledWith('Lat Pulldown', null, 'dual pulley');

    // Page refreshes immediately: chips and plain hint are gone, trajectory now has all 5 rows,
    // weekly work now has all 5 weeks, YOUR BEST reflects merged history, pin moved, inline UNDO stays visible
    await waitFor(() => {
      expect(byTestId(container, 'entry-plain-hint')).toBeNull();
      expect(queryByText('Plain')).toBeNull();
      expect(
        byTestId(container, 'entry-trajectory')?.querySelectorAll('[testid^="entry-trajectory-line-"]').length,
      ).toBe(5);
      expect(
        byTestId(container, 'entry-volume')?.querySelectorAll('[testid^="entry-volume-line-"]').length,
      ).toBe(5);
    });
    expect(byTestId(container, 'entry-last-line')?.textContent).toContain('190 × 10');
    expect(useProgramOverrideStore.getState().overrides[latSlot]?.setupLabel).toBe('dual pulley');

    expect(byTestId(container, 'entry-relabel-result-text')?.textContent).toBe(
      'Merged Plain setup into dual pulley (3 lifts).',
    );
    expect(byTestId(container, 'entry-relabel-result-undo')).toBeTruthy();

    // Tap inline UNDO -> restores exact moved rows, holders, chips, hint, trajectory, weekly work
    await act(async () => {
      fireEvent.click(byTestId(container, 'entry-relabel-result-undo')!);
    });

    expect(restoreSpy).toHaveBeenCalledWith(trackedResult.changed);

    await waitFor(() => {
      expect(byTestId(container, 'entry-plain-hint-count')?.textContent).toBe('3 plain lifts');
      expect(getByText('Plain')).toBeTruthy();
      expect(
        byTestId(container, 'entry-trajectory')?.querySelectorAll('[testid^="entry-trajectory-line-"]').length,
      ).toBe(2);
      expect(
        byTestId(container, 'entry-volume')?.querySelectorAll('[testid^="entry-volume-line-"]').length,
      ).toBe(2);
    });
    expect(useProgramOverrideStore.getState().overrides[latSlot]?.setupLabel).toBeNull();
    expect(byTestId(container, 'entry-relabel-result')?.textContent).toBe(
      'Undid change (3 lifts restored).',
    );
  });

  it('refreshes chips and keeps selection on the newly named setup after a rename from Plain', async () => {
    setSignedIn();

    const splitHistory = makeSplitLatPulldownHistory();
    const renamedHistory: SessionWithDetails[] = splitHistory.map((sess) => ({
      ...sess,
      exercises: sess.exercises.map((ex) => ({
        ...ex,
        setupLabel: ex.setupLabel === null ? 'single pulley' : ex.setupLabel,
      })),
    }));

    let currentHistory = splitHistory;
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockImplementation(async () =>
      ok(currentHistory),
    );
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 3, liftsWithSets: 3 }),
    );
    vi.spyOn(WorkoutService, 'relabelSetupTracked').mockImplementation(async () => {
      currentHistory = renamedHistory;
      return ok({
        changed: [
          { id: 'row-plain-1', previousLabel: null },
          { id: 'row-plain-2', previousLabel: null },
          { id: 'row-plain-3', previousLabel: null },
        ],
        failed: [],
        complete: true,
        total: 3,
        liftsWithSets: 3,
      });
    });

    const qc = makeQueryClient(splitHistory);
    const { container, getByText, queryByText } = renderExerciseDetail(qc);

    await waitFor(() => {
      expect(getByText('Plain')).toBeTruthy();
    });

    // Switch to the Plain chip first, then rename Plain -> single pulley
    await act(async () => {
      fireEvent.click(getByText('Plain'));
    });
    expect(byTestId(container, 'entry-last-line')?.textContent).toContain('170 × 10');

    await act(async () => {
      fireEvent.click(byTestId(container, 'entry-plain-hint-action')!);
    });
    await waitFor(() => {
      expect(
        document.body.querySelector('[testid="entry-relabel-sheet-rename-input"] textinput'),
      ).toBeTruthy();
    });
    const renameInput = document.body.querySelector(
      '[testid="entry-relabel-sheet-rename-input"] textinput',
    )!;
    typeIntoTextInput(renameInput, 'single pulley');
    await act(async () => {
      fireEvent.click(byTestId(document.body, 'entry-relabel-sheet-rename-confirm')!);
    });

    await waitFor(() => {
      expect(byTestId(container, 'entry-plain-hint')).toBeNull();
      expect(queryByText('Plain')).toBeNull();
      const renamedChip = container.querySelector('[aria-label="Select setup single pulley"]');
      expect(renamedChip).toBeTruthy();
      expect(renamedChip?.getAttribute('accessibilitystate')).toBe('selected:true');
      expect(byTestId(container, 'entry-last-caption')?.textContent).toContain('single pulley');
    });
    expect(byTestId(container, 'entry-last-line')?.textContent).toContain('170 × 10');
    expect(byTestId(container, 'entry-relabel-result-text')?.textContent).toBe(
      'Renamed Plain setup to single pulley (3 lifts).',
    );
  });

  it('adds no new red mark on the exercise page (hint uses muted ink and ink only)', async () => {
    setSignedIn();

    // Render 1: two named setups (no plain hint) as red-count baseline
    const namedOnlyHistory = [
      makeSession({
        id: 'n-2',
        startedAt: '2026-12-10T18:00:00.000Z',
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 190,
      }),
      makeSession({
        id: 'n-1',
        startedAt: '2026-12-03T18:00:00.000Z',
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 180,
      }),
      makeSession({
        id: 'n-0',
        startedAt: '2026-11-26T18:00:00.000Z',
        exerciseName: 'Lat Pulldown',
        setupLabel: 'single pulley',
        weightLb: 170,
      }),
    ];
    const baselineRender = renderExerciseDetail(makeQueryClient(namedOnlyHistory));
    await waitFor(() => {
      expect(byTestId(baselineRender.container, 'entry-volume')).toBeTruthy();
    });
    const baselineRedCount = countRedElements(baselineRender.container);
    baselineRender.unmount();

    // Render 2: split lift with plain hint visible
    const splitRender = renderExerciseDetail(makeQueryClient(makeSplitLatPulldownHistory()));
    await waitFor(() => {
      expect(byTestId(splitRender.container, 'entry-plain-hint')).toBeTruthy();
    });

    const hintRow = byTestId(splitRender.container, 'entry-plain-hint')!;
    const countEl = byTestId(splitRender.container, 'entry-plain-hint-count')!;
    const actionBtn = byTestId(splitRender.container, 'entry-plain-hint-action')!;
    const actionText = splitRender.getByText('ASSIGN SETUP');

    // Hint text is muted ink; trigger word is full ink; zero red tokens inside the hint
    expect(flattenedStyle(countEl).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(actionText).color).toBe(theme.colors.light.text);
    expect(countRedElements(hintRow)).toBe(0);
    expect(countRedElements(actionBtn)).toBe(0);

    // Whole-page red mark count is unchanged vs baseline without the hint
    expect(countRedElements(splitRender.container)).toBe(baselineRedCount);
  });
});
