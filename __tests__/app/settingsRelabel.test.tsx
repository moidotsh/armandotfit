// __tests__/app/settingsRelabel.test.tsx
// End-to-end tests on the Setups screen (app/settings/setups.tsx, Q7) for Run B:
// - D9: holders (active draft, pinned program slot, queued offline save)
//   follow a relabel and revert on inline UNDO
// - D10: partial failure (complete: false) surfaces honestly on Settings'
//   result line with inline UNDO restoring only landed rows + holders
// - Guest gate: an unauthenticated visitor redirects to /login and never
//   reaches SetupRelabelSheet

import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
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
import { ok, type TrackedLoadBasisResult, type TrackedRelabelResult } from '../../utils/supabase/repositories';
import { fromDisplayWeight } from '../../utils';
// Q7: the list moved with its section to app/settings/setups.tsx.
import SettingsScreen from '../../app/settings/setups';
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

const HISTORY: SessionWithDetails[] = [
  {
    id: 'sess-1',
    userId: 'user-1',
    startedAt: '2026-12-10T18:00:00.000Z',
    note: null,
    splitDay: 2,
    exercises: [
      {
        id: 'row-dp-1',
        sessionId: 'sess-1',
        exerciseId: 'lat-pulldown',
        exerciseName: 'Lat Pulldown',
        position: 1,
        tags: [],
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        loadUnit: null,
        eachSide: null,
        note: null,
        rating: 'right',
        sets: [
          {
            id: 'set-dp-1',
            loggedExerciseId: 'row-dp-1',
            position: 1,
            reps: 10,
            weight: fromDisplayWeight(300, 'lb'),
            note: null,
          },
        ],
      },
      {
        id: 'row-st2-1',
        sessionId: 'sess-1',
        exerciseId: 'lat-pulldown',
        exerciseName: 'Lat Pulldown',
        position: 2,
        tags: [],
        setupLabel: 'station 2',
        loadBasis: 'total',
        loadUnit: null,
        eachSide: null,
        note: null,
        rating: 'right',
        sets: [
          {
            id: 'set-st2-1',
            loggedExerciseId: 'row-st2-1',
            position: 1,
            reps: 10,
            weight: fromDisplayWeight(165, 'lb'),
            note: null,
          },
        ],
      },
    ],
    cardio: [],
  },
];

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

function makeQueryClient(history: SessionWithDetails[] = HISTORY) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: Infinity },
    },
  });
  qc.setQueryData(queryKeys.profile.current(), SIGNED_IN_PROFILE);
  qc.setQueryData(queryKeys.workouts.history(), history);
  qc.setQueryData(queryKeys.bodyWeight.history(), []);
  qc.setQueryData(queryKeys.partner.myCode(), 'CODE-1');
  qc.setQueryData(queryKeys.partner.current(), null);
  return qc;
}

function renderSettings(qc = makeQueryClient()) {
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsScreen />
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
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
  useWorkoutStore.getState().resetSession();
  useProgramOverrideStore.setState({ overrides: {} });
  sessionSaveQueue.reset();
});

describe('SettingsScreen setup relabel continuity (D9, D10, guest gate)', () => {
  it('D9 — holders (draft, pinned slots, queued saves) follow a merge and revert on inline UNDO', async () => {
    vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
      userId: 'user-1',
      email: 'lifter@example.com',
      accessToken: 'tok',
      refreshToken: 'ref',
    });
    useAuthStore.getState().setStatus('authenticated');

    // Seed all three holders with 'station 2', plus pre-existing 'dual pulley'
    // holders (must survive UNDO untouched), another lift's 'station 2' pin
    // (must never follow), and an unresolvable pin key (must never move).
    const latPulldownSlot = slotKey('twoADay', 2, 'pm', 1); // authored Lat Pulldown
    const latPulldownOneADaySlot = slotKey('oneADay', 2, 'single', 5); // authored Lat Pulldown
    const otherLiftSlot = slotKey('twoADay', 2, 'am', 3); // authored Tibia Raise
    const unknownSlot = 'unknown:99:am:1';

    useWorkoutStore.setState({
      draft: {
        date: '2026-12-12',
        program: { kind: 'edition', split: 'twoADay' },
        day: 2,
        adHoc: false,
        sessionMode: 'pm',
        notes: null,
        exercises: [
          {
            localId: 'draft-ex-1',
            exerciseSlug: 'lat-pulldown',
            exerciseName: 'Lat Pulldown',
            position: 1,
            authoredLabel: null,
            setupLabel: 'station 2',
            loadBasis: 'total',
            loadUnit: null,
            eachSide: null,
            setupTouched: true,
            targetRx: '3 × 8–10',
            rating: null,
            note: null,
            sets: [],
          },
          {
            localId: 'draft-ex-2',
            exerciseSlug: 'lat-pulldown',
            exerciseName: 'Lat Pulldown',
            position: 2,
            authoredLabel: null,
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            loadUnit: null,
            eachSide: null,
            setupTouched: true,
            targetRx: '3 × 8–10',
            rating: null,
            note: null,
            sets: [],
          },
        ],
        cardio: [],
      },
    });
    useProgramOverrideStore.setState({
      overrides: {
        [latPulldownSlot]: { setupLabel: 'station 2' },
        [latPulldownOneADaySlot]: { setupLabel: 'dual pulley' },
        [otherLiftSlot]: { setupLabel: 'station 2' },
        [unknownSlot]: { setupLabel: 'station 2' },
      },
    });
    sessionSaveQueue.enqueue({
      startedAt: '2026-12-11T10:00:00.000Z',
      splitDay: 2,
      exercises: [
        {
          exerciseName: 'Lat Pulldown',
          position: 1,
          setupLabel: 'station 2',
          loadBasis: 'total',
          sets: [{ reps: 10, weight: 75 }],
        },
        {
          exerciseName: 'Lat Pulldown',
          position: 2,
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          sets: [{ reps: 10, weight: 100 }],
        },
      ],
    });

    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 2, liftsWithSets: 2 }),
    );
    const movedRows = [
      { id: 'row-st2-1', previousLabel: 'station 2' },
      { id: 'row-st2-2', previousLabel: 'station 2' },
    ];
    const trackedResult: TrackedRelabelResult = {
      total: 2,
      liftsWithSets: 2,
      changed: movedRows,
      complete: true,
      failed: [],
    };
    const relabelSpy = vi
      .spyOn(WorkoutService, 'relabelSetupTracked')
      .mockResolvedValue(ok(trackedResult));
    const restoreSpy = vi
      .spyOn(WorkoutService, 'restoreSetupLabels')
      .mockResolvedValue(ok(2));

    const { container } = renderSettings();

    // Wait for AuthProvider mount restore so authStatus becomes 'authenticated'.
    await waitFor(() => {
      expect(useAuthStore.getState().status).toBe('authenticated');
    });

    const rows = Array.from(container.querySelectorAll('[testid^="settings-setup-row-"]'));
    const station2Row = rows.find((el) => el.textContent?.includes('station 2'));
    expect(station2Row).toBeTruthy();

    await act(async () => {
      fireEvent.click(station2Row!);
    });

    await waitFor(() => {
      expect(
        container.querySelector('[testid="settings-setup-sheet-meta"]')?.textContent,
      ).toContain('2 lifts');
    });

    // Pick "dual pulley" as merge target and confirm.
    const mergeOption0 = container.querySelector('[testid="settings-setup-sheet-merge-option-0"]')!;
    fireEvent.click(mergeOption0);

    // Weight gap (165 lb vs 300 lb) is visible before confirming.
    expect(
      container.querySelector('[testid="settings-setup-sheet-merge-weight-gap"]')?.textContent,
    ).toBe('Last weights differ (165 lb vs 300 lb). Merging combines their graph and plan.');

    await act(async () => {
      fireEvent.click(container.querySelector('[testid="settings-setup-sheet-merge-confirm"]')!);
    });

    expect(relabelSpy).toHaveBeenCalledWith('Lat Pulldown', 'station 2', 'dual pulley');

    // Moved Lat Pulldown holders now carry "dual pulley"; other lift and unknown pins never moved.
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('dual pulley');
    expect(useWorkoutStore.getState().draft?.exercises[1].setupLabel).toBe('dual pulley');
    expect(useProgramOverrideStore.getState().overrides[latPulldownSlot].setupLabel).toBe('dual pulley');
    expect(useProgramOverrideStore.getState().overrides[latPulldownOneADaySlot].setupLabel).toBe('dual pulley');
    expect(useProgramOverrideStore.getState().overrides[otherLiftSlot].setupLabel).toBe('station 2');
    expect(useProgramOverrideStore.getState().overrides[unknownSlot].setupLabel).toBe('station 2');
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].setupLabel).toBe('dual pulley');
    expect(sessionSaveQueue.saves()[0].dto.exercises[1].setupLabel).toBe('dual pulley');

    // Inline result line shows exact count (no quotes, tinted name spans) + UNDO button.
    const noteText = container.querySelector('[testid="settings-setups-note-text"]');
    expect(noteText?.textContent).toBe('Merged station 2 into dual pulley (2 lifts).');
    expect(noteText?.getAttribute('aria-label')).toBe(
      'Merged station 2 into dual pulley (2 lifts).',
    );
    expect(
      Array.from(noteText?.querySelectorAll('[testid^="settings-setups-note-text-name-"]') ?? []).map(
        (node) => node.textContent,
      ),
    ).toEqual(['station 2', 'dual pulley']);
    const undoBtn = container.querySelector('[testid="settings-setups-note-undo"]')!;
    expect(undoBtn.textContent).toBe('Undo');

    // Tap inline UNDO -> restores ONLY the moved rows and ONLY the moved holders;
    // holders that already carried "dual pulley" keep "dual pulley".
    await act(async () => {
      fireEvent.click(undoBtn);
    });

    expect(restoreSpy).toHaveBeenCalledWith(movedRows);
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('station 2');
    expect(useWorkoutStore.getState().draft?.exercises[1].setupLabel).toBe('dual pulley');
    expect(useProgramOverrideStore.getState().overrides[latPulldownSlot].setupLabel).toBe('station 2');
    expect(useProgramOverrideStore.getState().overrides[latPulldownOneADaySlot].setupLabel).toBe('dual pulley');
    expect(useProgramOverrideStore.getState().overrides[otherLiftSlot].setupLabel).toBe('station 2');
    expect(useProgramOverrideStore.getState().overrides[unknownSlot].setupLabel).toBe('station 2');
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].setupLabel).toBe('station 2');
    expect(sessionSaveQueue.saves()[0].dto.exercises[1].setupLabel).toBe('dual pulley');
    expect(container.querySelector('[testid="settings-setups-note"]')?.textContent).toBe(
      'Undid change (2 lifts restored).',
    );
  });

  it('rename (no merge) moves its holders and UNDO brings them back through Settings', async () => {
    vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
      userId: 'user-1',
      email: 'lifter@example.com',
      accessToken: 'tok',
      refreshToken: 'ref',
    });
    useAuthStore.getState().setStatus('authenticated');

    const latPulldownSlot = slotKey('twoADay', 2, 'pm', 1);
    useWorkoutStore.setState({
      draft: {
        date: '2026-12-12',
        program: { kind: 'edition', split: 'twoADay' },
        day: 2,
        adHoc: false,
        sessionMode: 'pm',
        notes: null,
        exercises: [
          {
            localId: 'draft-ex-1',
            exerciseSlug: 'lat-pulldown',
            exerciseName: 'Lat Pulldown',
            position: 1,
            authoredLabel: null,
            setupLabel: 'station 2',
            loadBasis: 'total',
            loadUnit: null,
            eachSide: null,
            setupTouched: true,
            targetRx: '3 × 8–10',
            rating: null,
            note: null,
            sets: [],
          },
        ],
        cardio: [],
      },
    });
    useProgramOverrideStore.setState({
      overrides: { [latPulldownSlot]: { setupLabel: 'station 2' } },
    });
    sessionSaveQueue.enqueue({
      startedAt: '2026-12-11T10:00:00.000Z',
      splitDay: 2,
      exercises: [
        {
          exerciseName: 'Lat Pulldown',
          position: 1,
          setupLabel: 'station 2',
          loadBasis: 'total',
          sets: [{ reps: 10, weight: 75 }],
        },
      ],
    });

    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 1, liftsWithSets: 1 }),
    );
    const movedRows = [{ id: 'row-st2-1', previousLabel: 'station 2' }];
    vi.spyOn(WorkoutService, 'relabelSetupTracked').mockResolvedValue(
      ok({
        total: 1,
        liftsWithSets: 1,
        changed: movedRows,
        complete: true,
        failed: [],
      }),
    );
    const restoreSpy = vi
      .spyOn(WorkoutService, 'restoreSetupLabels')
      .mockResolvedValue(ok(1));

    const { container } = renderSettings();
    await waitFor(() => {
      expect(useAuthStore.getState().status).toBe('authenticated');
    });

    const rows = Array.from(container.querySelectorAll('[testid^="settings-setup-row-"]'));
    const station2Row = rows.find((el) => el.textContent?.includes('station 2'))!;
    await act(async () => {
      fireEvent.click(station2Row);
    });

    const input = container.querySelector('[testid="settings-setup-sheet-rename-input"] textinput')!;
    typeIntoTextInput(input, 'far column');
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="settings-setup-sheet-rename-confirm"]')!);
    });

    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('far column');
    expect(useProgramOverrideStore.getState().overrides[latPulldownSlot].setupLabel).toBe('far column');
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].setupLabel).toBe('far column');

    await act(async () => {
      fireEvent.click(container.querySelector('[testid="settings-setups-note-undo"]')!);
    });

    expect(restoreSpy).toHaveBeenCalledWith(movedRows);
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('station 2');
    expect(useProgramOverrideStore.getState().overrides[latPulldownSlot].setupLabel).toBe('station 2');
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].setupLabel).toBe('station 2');
  });

  it('a queued save that flushed before UNDO is skipped without error on Settings', async () => {
    vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
      userId: 'user-1',
      email: 'lifter@example.com',
      accessToken: 'tok',
      refreshToken: 'ref',
    });
    useAuthStore.getState().setStatus('authenticated');

    const latPulldownSlot = slotKey('twoADay', 2, 'pm', 1);
    useProgramOverrideStore.setState({
      overrides: { [latPulldownSlot]: { setupLabel: 'station 2' } },
    });
    sessionSaveQueue.enqueue({
      startedAt: '2026-12-11T10:00:00.000Z',
      splitDay: 2,
      exercises: [
        {
          exerciseName: 'Lat Pulldown',
          position: 1,
          setupLabel: 'station 2',
          loadBasis: 'total',
          sets: [{ reps: 10, weight: 75 }],
        },
      ],
    });

    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 1, liftsWithSets: 1 }),
    );
    const movedRows = [{ id: 'row-st2-1', previousLabel: 'station 2' }];
    vi.spyOn(WorkoutService, 'relabelSetupTracked').mockResolvedValue(
      ok({
        total: 1,
        liftsWithSets: 1,
        changed: movedRows,
        complete: true,
        failed: [],
      }),
    );
    vi.spyOn(WorkoutService, 'restoreSetupLabels').mockResolvedValue(ok(1));

    const { container } = renderSettings();
    await waitFor(() => {
      expect(useAuthStore.getState().status).toBe('authenticated');
    });

    const rows = Array.from(container.querySelectorAll('[testid^="settings-setup-row-"]'));
    const station2Row = rows.find((el) => el.textContent?.includes('station 2'))!;
    await act(async () => {
      fireEvent.click(station2Row);
    });
    fireEvent.click(container.querySelector('[testid="settings-setup-sheet-merge-option-0"]')!);
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="settings-setup-sheet-merge-confirm"]')!);
    });

    // Queue flushes before the lifter taps UNDO.
    sessionSaveQueue.reset();

    await act(async () => {
      fireEvent.click(container.querySelector('[testid="settings-setups-note-undo"]')!);
    });

    expect(useProgramOverrideStore.getState().overrides[latPulldownSlot].setupLabel).toBe('station 2');
    expect(sessionSaveQueue.saves()).toEqual([]);
    expect(container.querySelector('[testid="settings-setups-note"]')?.textContent).toBe(
      'Undid change (1 lift restored).',
    );
  });

  it('D10 — shows partial failure (complete: false) on Settings and undoes only the rows that landed', async () => {
    vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
      userId: 'user-1',
      email: 'lifter@example.com',
      accessToken: 'tok',
      refreshToken: 'ref',
    });
    useAuthStore.getState().setStatus('authenticated');

    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 150, liftsWithSets: 150 }),
    );
    const landed = Array.from({ length: 100 }, (_, i) => ({
      id: `p-${i}`,
      previousLabel: 'station 2',
    }));
    const failed = Array.from({ length: 50 }, (_, i) => `p-${i + 100}`);
    vi.spyOn(WorkoutService, 'relabelSetupTracked').mockResolvedValue(
      ok({
        total: 150,
        liftsWithSets: 150,
        changed: landed,
        complete: false,
        failed,
      }),
    );
    const restoreSpy = vi
      .spyOn(WorkoutService, 'restoreSetupLabels')
      .mockResolvedValue(ok(100));

    const { container } = renderSettings();
    await waitFor(() => {
      expect(useAuthStore.getState().status).toBe('authenticated');
    });
    const rows = Array.from(container.querySelectorAll('[testid^="settings-setup-row-"]'));
    const station2Row = rows.find((el) => el.textContent?.includes('station 2'))!;

    await act(async () => {
      fireEvent.click(station2Row);
    });
    await waitFor(() => {
      expect(
        container.querySelector('[testid="settings-setup-sheet-meta"]')?.textContent,
      ).toContain('150 lifts');
    });

    fireEvent.click(container.querySelector('[testid="settings-setup-sheet-merge-option-0"]')!);
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="settings-setup-sheet-merge-confirm"]')!);
    });

    const partialNoteText = container.querySelector('[testid="settings-setups-note-text"]');
    expect(partialNoteText?.textContent).toBe(
      'Partially merged station 2 into dual pulley (100 lifts updated, 50 left).',
    );
    expect(partialNoteText?.getAttribute('aria-label')).toBe(
      'Partially merged station 2 into dual pulley (100 lifts updated, 50 left).',
    );
    expect(
      Array.from(
        partialNoteText?.querySelectorAll('[testid^="settings-setups-note-text-name-"]') ?? [],
      ).map((node) => node.textContent),
    ).toEqual(['station 2', 'dual pulley']);

    await act(async () => {
      fireEvent.click(container.querySelector('[testid="settings-setups-note-undo"]')!);
    });

    expect(restoreSpy).toHaveBeenCalledWith(landed);
    expect(container.querySelector('[testid="settings-setups-note"]')?.textContent).toBe(
      'Undid change (100 lifts restored).',
    );
  });

  it('guest never reaches the sheet: redirects to login and blocks opening the sheet', async () => {
    vi.spyOn(AuthService, 'restoreSession').mockResolvedValue(null);
    useAuthStore.getState().setStatus('unauthenticated');
    const countSpy = vi.spyOn(WorkoutService, 'countSetupRows');

    const { container } = renderSettings();

    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith('/login');
    });

    // Even if a setup row were present in cache and tapped before unmount, the sheet never opens.
    const row = container.querySelector('[testid="settings-setup-row-0-0"]');
    if (row) {
      fireEvent.click(row);
    }
    expect(container.querySelector('[testid="settings-setup-sheet"]')).toBeNull();
    expect(countSpy).not.toHaveBeenCalled();
  });
});

describe('d22 — Settings: the LOAD BASIS section writes, mirrors the holders, re-reads, and UNDOs exactly', () => {
  it('read as totals from Settings moves the draft block and the queued save to total, invalidates workouts.all, and UNDO puts both back', async () => {
    vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
      userId: 'user-1',
      email: 'lifter@example.com',
      accessToken: 'tok',
      refreshToken: 'ref',
    });
    useAuthStore.getState().setStatus('authenticated');

    const bssHistory: SessionWithDetails[] = [
      {
        ...HISTORY[0],
        id: 'sess-bss',
        exercises: [
          {
            id: 'bss-le-1',
            sessionId: 'sess-bss',
            exerciseId: 'bulgarian-split-squat',
            exerciseName: 'Bulgarian Split Squat',
            position: 1,
            tags: [],
            setupLabel: 'rear foot elevated',
            loadBasis: 'per-side',
            loadUnit: null,
            eachSide: null,
            note: null,
            rating: 'right',
            sets: [
              { id: 'bss-set-1', loggedExerciseId: 'bss-le-1', position: 1, reps: 10, weight: fromDisplayWeight(60, 'lb'), note: null },
            ],
          },
        ],
      },
    ];
    const qc = makeQueryClient([...HISTORY, ...bssHistory]);
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    useWorkoutStore.setState({
      draft: {
        date: '2026-12-12',
        program: { kind: 'edition', split: 'twoADay' },
        day: 2,
        adHoc: false,
        sessionMode: 'pm',
        notes: null,
        exercises: [
          {
            localId: 'draft-bss',
            exerciseSlug: 'bulgarian-split-squat',
            exerciseName: 'Bulgarian Split Squat',
            position: 1,
            authoredLabel: null,
            setupLabel: 'rear foot elevated',
            loadBasis: 'per-side',
            loadUnit: null,
            eachSide: null,
            setupTouched: true,
            targetRx: null,
            rating: null,
            note: null,
            sets: [{ localId: 'ds-1', position: 1, reps: 10, weight: fromDisplayWeight(60, 'lb'), note: null }],
          },
        ],
        cardio: [],
      },
    });
    sessionSaveQueue.enqueue({
      startedAt: '2026-12-11T12:00:00.000Z',
      splitDay: 1,
      exercises: [
        { exerciseName: 'Bulgarian Split Squat', position: 1, setupLabel: 'rear foot elevated', loadBasis: 'per-side', sets: [{ reps: 10, weight: fromDisplayWeight(60, 'lb') }] },
      ],
    });

    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(ok({ total: 1, liftsWithSets: 1 }));
    vi.spyOn(WorkoutService, 'readSetupLoadBasis').mockResolvedValue(
      ok({ rows: 1, sessions: 1, sets: 1, bodyweightSets: 0 }),
    );
    const result: TrackedLoadBasisResult = {
      mode: 'read-as-total',
      rows: 1,
      sessions: 1,
      sets: 1,
      bodyweightSets: 0,
      changedRows: [{ id: 'bss-le-1', previousBasis: 'per-side' }],
      changedSets: [],
      complete: true,
      failed: [],
    };
    const changeSpy = vi.spyOn(WorkoutService, 'changeSetupLoadBasisTracked').mockResolvedValue(ok(result));
    const restoreSpy = vi.spyOn(WorkoutService, 'restoreSetupLoadBasis').mockResolvedValue(ok(1));

    const { container } = renderSettings(qc);
    await waitFor(() => {
      expect(useAuthStore.getState().status).toBe('authenticated');
    });

    const rows = Array.from(container.querySelectorAll('[testid^="settings-setup-row-"]'));
    const bssRow = rows.find((el) => el.textContent?.includes('rear foot elevated'))!;
    await act(async () => {
      fireEvent.click(bssRow);
    });
    await waitFor(() => {
      expect(container.querySelector('[testid="settings-setup-sheet-basis-fact"]')).not.toBeNull();
    });
    expect(container.querySelector('[testid="settings-setup-sheet-basis-fact"]')?.textContent).toBe(
      'Per hand, each leg. 1 set in 1 session, the latest 60 lb per hand (120 lb held, 240 lb a rep).',
    );

    // Read as totals: arm, then write.
    fireEvent.click(container.querySelector('[testid="settings-setup-sheet-basis-option-total"]')!);
    fireEvent.click(container.querySelector('[testid="settings-setup-sheet-basis-confirm"]')!);
    expect(changeSpy).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="settings-setup-sheet-basis-confirm"]')!);
    });

    expect(changeSpy).toHaveBeenCalledWith('Bulgarian Split Squat', 'rear foot elevated', 'read-as-total');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.workouts.all });
    expect(useWorkoutStore.getState().draft?.exercises[0].loadBasis).toBe('total');
    expect(useWorkoutStore.getState().draft?.exercises[0].sets[0].weight).toBe(fromDisplayWeight(60, 'lb'));
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].loadBasis).toBe('total');
    await waitFor(() => {
      expect(container.querySelector('[testid="settings-setup-sheet-basis-result-text"]')?.textContent).toBe(
        'Read 1 set as totals. 60 lb is now 60 lb total.',
      );
    });

    await act(async () => {
      fireEvent.click(container.querySelector('[testid="settings-setup-sheet-undo"]')!);
    });
    expect(restoreSpy).toHaveBeenCalledWith({
      mode: 'read-as-total',
      changedRows: [{ id: 'bss-le-1', previousBasis: 'per-side' }],
      changedSets: [],
    });
    expect(useWorkoutStore.getState().draft?.exercises[0].loadBasis).toBe('per-side');
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].loadBasis).toBe('per-side');
    expect(container.querySelector('[testid="settings-setup-sheet-basis-result-text"]')?.textContent).toBe('Restored.');
  });
});
