// __tests__/components/SetupSheet.test.tsx
// Tests for SetupSheet and Floor first-setup transition step (Run D):
// - movement setups list with last weight/reps/verdict/recency, current marker,
//   choosing a setup, plain choice, new setup input (48-char cap + normalization),
//   load basis switch (locked on barbell), and editable station note
// - first-setup transition step (EARLIER LIFTS): exact D1 trigger condition,
//   no pre-selection / equal weight choices, SAME SETUP, NAME OLD LIFTS,
//   LEAVE PLAIN, backdrop dismiss, >=1 logged sets, existing named setup,
//   offline honest line, Floor holder sync + history refresh + inline UNDO,
//   and Floor interactive cap + 490px SE height budget.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, fireEvent, waitFor } from '@testing-library/react';
import * as RN from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ThemeProvider, ToastProvider } from '../../context';
import { Floor, SetupSheet } from '../../components/composed';
import {
  OFFLINE_FIRST_SETUP_MESSAGE,
  formatEarlierLiftsPrompt,
  formatFirstSetupFloorNote,
  formatLastPlainFact,
  shouldNotifyOfflineFirstSetup,
  shouldPromptFirstSetupTransition,
} from '../../components/composed/SetupSheet';
import { joinSetupSentenceParts } from '../../components/composed';
import { queryKeys } from '../../lib/react-query';
import {
  COPY_MULTIPLY,
  WorkoutService,
  deriveSetupList,
  liveSlotKey,
  sessionSaveQueue,
  type PlanSession,
} from '../../services';
import {
  useAuthStore,
  useDeloadStore,
  useNetworkStore,
  useProgramOverrideStore,
  useRestStore,
  useSplitPreferenceStore,
  useWorkoutStore,
  type DraftExercise,
} from '../../stores';
import { fromDisplayWeight, joinFacts } from '../../utils';
import {
  RepositoryErrorCode,
  err,
  ok,
  type RelabelCounts,
  type RepositoryResult,
  type TrackedRelabelResult,
} from '../../utils/supabase/repositories';
import { theme } from '../../constants';
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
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

/** Invoke React Native TextInput's `onChangeText` prop on a mocked `<textinput>` element. */
function typeIntoTextInput(element: Element, text: string) {
  const propsKey = Object.keys(element).find((k) => k.startsWith('__reactProps$'));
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

const NOW_MS = Date.parse('2026-12-12T12:00:00.000Z');
const TWO_DAYS_AGO = '2026-12-10T12:00:00.000Z';

const CABLE_HISTORY: PlanSession[] = [
  {
    startedAt: TWO_DAYS_AGO,
    exercises: [
      {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        rating: 'light',
        sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
      },
      {
        exerciseName: 'Lat Pulldown',
        setupLabel: 'single pulley',
        loadBasis: 'total',
        rating: 'right',
        sets: [{ weight: fromDisplayWeight(120, 'lb'), reps: 10 }],
      },
    ],
  },
];

describe('SetupSheet', () => {
  it('lists setups with plain-word meta lines, 2px brand outline on current, and selects on tap', () => {
    const setups = deriveSetupList(CABLE_HISTORY, 'Lat Pulldown');
    const onSelectSetup = vi.fn();
    const onOpenChange = vi.fn();

    const { getByText, container } = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={onOpenChange}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel="dual pulley"
          currentLoadBasis="total"
          note={null}
          setups={setups}
          unit="lb"
          nowMs={NOW_MS}
          onSelectSetup={onSelectSetup}
          onChangeLoadBasis={() => {}}
          onChangeNote={() => {}}
          testID="sheet"
        />
      </Wrap>,
    );

    expect(getByText('dual pulley')).toBeTruthy();
    expect(getByText('single pulley')).toBeTruthy();
    expect(container.querySelector('[testid="sheet-current-mark"]')).not.toBeNull();
    expect(container.textContent).toContain(
      joinFacts([`300 ${COPY_MULTIPLY} 10`, 'too light', 'Thu']),
    );
    expect(container.textContent).toContain(
      joinFacts([`120 ${COPY_MULTIPLY} 10`, 'just right', 'Thu']),
    );

    // Current setup row (index 1: dual pulley) wears a 2px brand outline on all 4 sides + 12 inner padding.
    const currentRow = container.querySelector('[testid="sheet-option-1"]');
    const currentStyle = flattenedStyle(currentRow);
    expect(currentStyle.borderWidth).toBe(2);
    expect(currentStyle.borderColor).toBe(theme.colors.light.brand);
    expect(currentStyle.padding).toBe(12);

    // Choose single pulley (index 0 because it was the second block in the session -> newest seq).
    fireEvent.click(getByText('single pulley'));
    expect(onSelectSetup).toHaveBeenCalledWith({
      setupLabel: 'single pulley',
      loadBasis: 'total',
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('offers a plain choice and creates a normalized new setup (48-char cap)', () => {
    const setups = deriveSetupList(CABLE_HISTORY, 'Lat Pulldown');
    const onSelectSetup = vi.fn();
    const onOpenChange = vi.fn();

    const { getByText, container } = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={onOpenChange}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel="dual pulley"
          currentLoadBasis="total"
          note={null}
          setups={setups}
          unit="lb"
          nowMs={NOW_MS}
          onSelectSetup={onSelectSetup}
          onChangeLoadBasis={() => {}}
          onChangeNote={() => {}}
          testID="sheet"
        />
      </Wrap>,
    );

    // Plain choice
    fireEvent.click(getByText('Plain'));
    expect(onSelectSetup).toHaveBeenCalledWith({
      setupLabel: null,
      loadBasis: 'total',
    });

    // New setup with extra whitespace and > 48 chars
    const input = container.querySelector('[testid="sheet-new-input"] textinput');
    expect(input).not.toBeNull();
    typeIntoTextInput(
      input!,
      '   far   corner   cable   tower   with   wide   handle   extra   text   ',
    );
    fireEvent.click(getByText('USE NEW SETUP'));

    const lastCall = onSelectSetup.mock.calls[onSelectSetup.mock.calls.length - 1][0];
    expect(lastCall.setupLabel.length).toBeLessThanOrEqual(48);
    expect(lastCall.setupLabel).toBe('far corner cable tower with wide handle extra te');
    expect(lastCall.loadBasis).toBe('total');
  });

  it('toggles load basis on cable/dumbbell and locks it on barbell', () => {
    const onChangeLoadBasis = vi.fn();

    const { container, rerender } = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={() => {}}
          exerciseName="Cable Row"
          modality="cable"
          currentSetupLabel={null}
          currentLoadBasis="total"
          note={null}
          setups={[]}
          unit="lb"
          nowMs={NOW_MS}
          onSelectSetup={() => {}}
          onChangeLoadBasis={onChangeLoadBasis}
          onChangeNote={() => {}}
          testID="sheet"
        />
      </Wrap>,
    );

    const perSideBtn = container.querySelector('[testid="sheet-basis-per-side"]')!;
    fireEvent.click(perSideBtn);
    expect(onChangeLoadBasis).toHaveBeenCalledWith('per-side');

    onChangeLoadBasis.mockClear();

    // Barbell locks load basis to total — tapping PER SIDE does nothing.
    rerender(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={() => {}}
          exerciseName="Incline Barbell Press"
          modality="barbell"
          currentSetupLabel={null}
          currentLoadBasis="total"
          note={null}
          setups={[]}
          unit="lb"
          nowMs={NOW_MS}
          onSelectSetup={() => {}}
          onChangeLoadBasis={onChangeLoadBasis}
          onChangeNote={() => {}}
          testID="sheet"
        />
      </Wrap>,
    );

    const lockedPerSideBtn = container.querySelector('[testid="sheet-basis-per-side"]')!;
    expect(lockedPerSideBtn.hasAttribute('disabled')).toBe(true);
    expect(lockedPerSideBtn.getAttribute('accessibilitystate')).toContain('disabled:true');
    fireEvent.click(lockedPerSideBtn);
    expect(onChangeLoadBasis).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Barbell exercises always log total weight.');
  });

  it('edits the station free note inside the sheet (D10)', () => {
    const onChangeNote = vi.fn();
    const { container } = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={() => {}}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel="dual pulley"
          currentLoadBasis="total"
          note="Pin hole 4"
          setups={[]}
          unit="lb"
          nowMs={NOW_MS}
          onSelectSetup={() => {}}
          onChangeLoadBasis={() => {}}
          onChangeNote={onChangeNote}
          testID="sheet"
        />
      </Wrap>,
    );

    const noteInput = container.querySelector('[testid="sheet-note-input"] textinput');
    expect(noteInput).not.toBeNull();
    expect(noteInput!.getAttribute('value')).toBe('Pin hole 4');
    typeIntoTextInput(noteInput!, 'Pin hole 5, lean back');
    expect(onChangeNote).toHaveBeenCalledWith('Pin hole 5, lean back');
    typeIntoTextInput(noteInput!, '');
    expect(onChangeNote).toHaveBeenCalledWith(null);
  });
});

// ──────────────────────────────────────────────────────────────────────
// Run D: SetupSheet first-setup transition step + Floor end-to-end
// ──────────────────────────────────────────────────────────────────────

function makePlainOnlyHistory(
  count = 14,
  weightLb = 175,
  reps = 10,
  basis: 'total' | 'per-side' = 'total',
): PlanSession[] {
  const sessions: PlanSession[] = [];
  for (let i = 0; i < count; i += 1) {
    const ts = new Date(NOW_MS - (count - i + 1) * 86_400_000).toISOString();
    sessions.push({
      startedAt: ts,
      exercises: [
        {
          exerciseName: 'Lat Pulldown',
          setupLabel: null,
          loadBasis: basis,
          rating: 'right',
          sets: [{ weight: fromDisplayWeight(weightLb, 'lb'), reps }],
        },
      ],
    });
  }
  return sessions;
}

function makeSessionDetailsHistory(
  setupLabel: string | null,
  count = 14,
  weightLb = 175,
  reps = 10,
): SessionWithDetails[] {
  const out: SessionWithDetails[] = [];
  for (let i = 0; i < count; i += 1) {
    const ts = new Date(NOW_MS - (count - i + 1) * 86_400_000).toISOString();
    out.push({
      id: `sess-${i + 1}`,
      userId: 'user-1',
      startedAt: ts,
      splitDay: 1,
      note: null,
      exercises: [
        {
          id: `le-${i + 1}`,
          sessionId: `sess-${i + 1}`,
          exerciseId: 'ex-lat-pulldown',
          exerciseName: 'Lat Pulldown',
          position: 1,
          tags: [],
          setupLabel,
          loadBasis: 'total',
          rating: 'right',
          note: null,
          sets: [
            {
              id: `set-${i + 1}`,
              loggedExerciseId: `le-${i + 1}`,
              position: 1,
              reps,
              weight: fromDisplayWeight(weightLb, 'lb'),
              note: null,
            },
          ],
        },
      ],
      cardio: [],
    });
  }
  return out;
}

function makeTrackedResult(
  count: number,
  overrides?: Partial<TrackedRelabelResult>,
): TrackedRelabelResult {
  const changed = Array.from({ length: count }, (_, idx) => ({
    id: `row-${idx + 1}`,
    previousLabel: null as string | null,
  }));
  return {
    total: count,
    liftsWithSets: count,
    changed,
    complete: true,
    failed: [],
    ...overrides,
  };
}

function makeProfile(weightUnit: WeightUnit = 'lb'): Profile {
  return {
    id: 'user-1',
    displayName: 'Lifter',
    restDays: [],
    sickDays: [],
    weightUnit,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeLatPulldownDraft(sets: DraftExercise['sets'] = []): DraftExercise {
  return {
    localId: 'ex-local-1',
    exerciseSlug: 'lat-pulldown',
    exerciseName: 'Lat Pulldown',
    position: 1,
    authoredLabel: null,
    setupLabel: null,
    loadBasis: 'total',
    setupTouched: false,
    targetRx: '4×8–10',
    rating: null,
    note: null,
    sets,
  };
}

function seedFloorDraft(exercises: DraftExercise[]) {
  useWorkoutStore.setState({
    draft: {
      date: '2026-12-12',
      day: 1,
      sessionMode: 'am',
      program: { kind: 'starter', program: 'ppl' },
      adHoc: true,
      notes: '',
      exercises,
      cardio: [],
    },
    isSessionActive: true,
    sessionStartedAt: '2026-12-12T12:00:00.000Z',
    isSaving: false,
    sessionError: null,
    selectedExerciseLocalId: exercises[0]?.localId ?? null,
  });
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

describe('SetupSheet first-setup transition step (Run D)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useNetworkStore.setState({ isOnline: true });
    useAuthStore.setState({ status: 'idle', userId: null, email: null, error: null });
  });

  it('shows the step in the owner situation and in no other (pure guard + silent loading)', async () => {
    const plainOnly = deriveSetupList(makePlainOnlyHistory(14, 175, 10), 'Lat Pulldown');
    const splitHistory = deriveSetupList(
      [...makePlainOnlyHistory(14, 175, 10), ...CABLE_HISTORY],
      'Lat Pulldown',
    );
    const namedOnly = deriveSetupList(CABLE_HISTORY, 'Lat Pulldown');

    // Pure guard pins every clause of D1
    expect(
      shouldPromptFirstSetupTransition({
        isAuthenticated: true,
        isOnline: true,
        loggedSetsCount: 0,
        setups: plainOnly,
        newSetupLabel: 'dual pulley',
      }),
    ).toBe(true);
    expect(
      shouldPromptFirstSetupTransition({
        isAuthenticated: false,
        isOnline: true,
        loggedSetsCount: 0,
        setups: plainOnly,
        newSetupLabel: 'dual pulley',
      }),
    ).toBe(false);
    expect(
      shouldPromptFirstSetupTransition({
        isAuthenticated: true,
        isOnline: false,
        loggedSetsCount: 0,
        setups: plainOnly,
        newSetupLabel: 'dual pulley',
      }),
    ).toBe(false);
    expect(
      shouldPromptFirstSetupTransition({
        isAuthenticated: true,
        isOnline: true,
        loggedSetsCount: 1,
        setups: plainOnly,
        newSetupLabel: 'dual pulley',
      }),
    ).toBe(false);
    expect(
      shouldPromptFirstSetupTransition({
        isAuthenticated: true,
        isOnline: true,
        loggedSetsCount: 0,
        setups: splitHistory,
        newSetupLabel: 'dual pulley',
      }),
    ).toBe(false);
    expect(
      shouldPromptFirstSetupTransition({
        isAuthenticated: true,
        isOnline: true,
        loggedSetsCount: 0,
        setups: namedOnly,
        newSetupLabel: 'dual pulley',
      }),
    ).toBe(false);
    expect(
      shouldPromptFirstSetupTransition({
        isAuthenticated: true,
        isOnline: true,
        loggedSetsCount: 0,
        setups: [],
        newSetupLabel: 'dual pulley',
      }),
    ).toBe(false);
    expect(
      shouldNotifyOfflineFirstSetup({
        isAuthenticated: true,
        isOnline: false,
        loggedSetsCount: 0,
        setups: plainOnly,
        newSetupLabel: 'dual pulley',
      }),
    ).toBe(true);

    // Deferred count resolution proves the count prints nothing while loading
    let resolveCount!: (value: RepositoryResult<RelabelCounts>) => void;
    const countSpy = vi.spyOn(WorkoutService, 'countSetupRows').mockImplementation(
      () => new Promise<RepositoryResult<RelabelCounts>>((res) => { resolveCount = res; }),
    );
    const onSelectSetup = vi.fn();
    const onOpenChange = vi.fn();

    const { container, getByText } = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={onOpenChange}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel={null}
          currentLoadBasis="total"
          note={null}
          setups={plainOnly}
          unit="lb"
          nowMs={NOW_MS}
          loggedSetsCount={0}
          isAuthenticated
          isOnline
          onSelectSetup={onSelectSetup}
          onChangeLoadBasis={() => {}}
          onChangeNote={() => {}}
          testID="sheet"
        />
      </Wrap>,
    );

    const input = container.querySelector('[testid="sheet-new-input"] textinput')!;
    typeIntoTextInput(input, 'dual pulley');
    fireEvent.click(getByText('USE NEW SETUP'));

    // Sheet swapped to EARLIER LIFTS without closing or selecting yet
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onSelectSetup).not.toHaveBeenCalled();
    expect(container.querySelector('[testid="sheet-earlier-step"]')).not.toBeNull();
    expect(container.textContent).toContain('EARLIER LIFTS');
    expect(container.textContent).toContain(`Last plain: 175${COPY_MULTIPLY}10 lb`);
    // Count omitted while loading
    expect(container.querySelector('[testid="sheet-earlier-count"]')).toBeNull();
    expect(countSpy).toHaveBeenCalledWith('Lat Pulldown', null);

    await act(async () => {
      resolveCount(ok({ total: 14, liftsWithSets: 14 }));
    });

    await waitFor(() => {
      expect(container.querySelector('[testid="sheet-earlier-count"]')?.textContent).toBe(
        '14 earlier lifts have no setup.',
      );
    });
  });

  it('gives all three choices equal visual weight and pre-selects none (D2, D3)', async () => {
    const plainOnly = deriveSetupList(makePlainOnlyHistory(14, 175, 10), 'Lat Pulldown');
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 14, liftsWithSets: 14 }),
    );

    const { container, getByText } = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={() => {}}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel={null}
          currentLoadBasis="total"
          note={null}
          setups={plainOnly}
          unit="lb"
          nowMs={NOW_MS}
          loggedSetsCount={0}
          isAuthenticated
          isOnline
          onSelectSetup={() => {}}
          onChangeLoadBasis={() => {}}
          onChangeNote={() => {}}
          testID="sheet"
        />
      </Wrap>,
    );

    typeIntoTextInput(container.querySelector('[testid="sheet-new-input"] textinput')!, 'dual pulley');
    fireEvent.click(getByText('USE NEW SETUP'));

    await waitFor(() => {
      expect(container.querySelector('[testid="sheet-earlier-count"]')).not.toBeNull();
    });

    const sameBtn = container.querySelector('[testid="sheet-choice-same"]');
    const nameOldBtn = container.querySelector('[testid="sheet-choice-name-old"]');
    const leavePlainBtn = container.querySelector('[testid="sheet-choice-leave-plain"]');
    expect(sameBtn).not.toBeNull();
    expect(nameOldBtn).not.toBeNull();
    expect(leavePlainBtn).not.toBeNull();

    // None pre-selected; name-old input collapsed
    expect(sameBtn!.getAttribute('accessibilitystate') ?? '').not.toContain('selected:true');
    expect(nameOldBtn!.getAttribute('accessibilitystate') ?? '').not.toContain('selected:true');
    expect(leavePlainBtn!.getAttribute('accessibilitystate') ?? '').not.toContain('selected:true');
    expect(container.querySelector('[testid="sheet-name-old-panel"]')).toBeNull();

    // Equal visual weight across all three choices: 1px neutral border, transparent ground, no red/brand
    const styles = [sameBtn, nameOldBtn, leavePlainBtn].map((el) => flattenedStyle(el));
    for (const style of styles) {
      expect(style.borderWidth).toBe(1);
      expect(style.borderColor).toBe(theme.colors.light.border);
      expect(style.backgroundColor).toBe('transparent');
      expect(style.minHeight).toBe(56);
    }

    // Same-setup sub-line tints the setup name without quotation marks
    const subline = container.querySelector('[testid="sheet-choice-same-subline"]');
    expect(subline?.textContent).toBe(
      'Earlier plain lifts count as dual pulley. Plan and graph continue.',
    );
    expect(
      container.querySelector('[testid="sheet-choice-same-subline-name-0"]')?.textContent,
    ).toBe('dual pulley');
  });

  it('runs SAME SETUP, NAME OLD LIFTS, LEAVE PLAIN, and backdrop dismiss as specified', async () => {
    const plainOnly = deriveSetupList(makePlainOnlyHistory(14, 175, 10), 'Lat Pulldown');
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 14, liftsWithSets: 14 }),
    );
    const relabelSpy = vi
      .spyOn(WorkoutService, 'relabelSetupTracked')
      .mockResolvedValue(ok(makeTrackedResult(14)));

    // 1) SAME SETUP
    const onRelabeledSame = vi.fn();
    const onOpenChangeSame = vi.fn();
    const view1 = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={onOpenChangeSame}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel={null}
          currentLoadBasis="total"
          note={null}
          setups={plainOnly}
          unit="lb"
          nowMs={NOW_MS}
          loggedSetsCount={0}
          isAuthenticated
          isOnline
          onSelectSetup={() => {}}
          onFirstSetupRelabeled={onRelabeledSame}
          onChangeLoadBasis={() => {}}
          onChangeNote={() => {}}
          testID="same"
        />
      </Wrap>,
    );
    typeIntoTextInput(view1.container.querySelector('[testid="same-new-input"] textinput')!, 'dual pulley');
    fireEvent.click(view1.getByText('USE NEW SETUP'));
    await waitFor(() => expect(view1.container.querySelector('[testid="same-choice-same"]')).not.toBeNull());
    fireEvent.click(view1.container.querySelector('[testid="same-choice-same"]')!);
    await waitFor(() => expect(onRelabeledSame).toHaveBeenCalledTimes(1));
    expect(relabelSpy).toHaveBeenCalledWith('Lat Pulldown', null, 'dual pulley');
    expect(onRelabeledSame.mock.calls[0][0]).toMatchObject({
      choice: 'same_setup',
      exerciseName: 'Lat Pulldown',
      newSetup: { setupLabel: 'dual pulley', loadBasis: 'total' },
      relabelTarget: 'dual pulley',
    });
    expect(onOpenChangeSame).toHaveBeenCalledWith(false);
    view1.unmount();

    // 2) NAME OLD LIFTS
    relabelSpy.mockClear();
    const onRelabeledOld = vi.fn();
    const onOpenChangeOld = vi.fn();
    const view2 = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={onOpenChangeOld}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel={null}
          currentLoadBasis="total"
          note={null}
          setups={plainOnly}
          unit="lb"
          nowMs={NOW_MS}
          loggedSetsCount={0}
          isAuthenticated
          isOnline
          onSelectSetup={() => {}}
          onFirstSetupRelabeled={onRelabeledOld}
          onChangeLoadBasis={() => {}}
          onChangeNote={() => {}}
          testID="old"
        />
      </Wrap>,
    );
    typeIntoTextInput(view2.container.querySelector('[testid="old-new-input"] textinput')!, 'dual pulley');
    fireEvent.click(view2.getByText('USE NEW SETUP'));
    await waitFor(() => expect(view2.container.querySelector('[testid="old-choice-name-old"]')).not.toBeNull());
    fireEvent.click(view2.container.querySelector('[testid="old-choice-name-old"]')!);
    expect(view2.container.querySelector('[testid="old-name-old-panel"]')).not.toBeNull();
    expect(view2.container.textContent).toContain('Old setup name');
    expect(view2.container.textContent).toContain('SAVE OLD NAME');
    typeIntoTextInput(
      view2.container.querySelector('[testid="old-old-name-input"] textinput')!,
      'single pulley',
    );
    fireEvent.click(view2.container.querySelector('[testid="old-old-name-submit"]')!);
    await waitFor(() => expect(onRelabeledOld).toHaveBeenCalledTimes(1));
    expect(relabelSpy).toHaveBeenCalledWith('Lat Pulldown', null, 'single pulley');
    expect(onRelabeledOld.mock.calls[0][0]).toMatchObject({
      choice: 'name_old',
      exerciseName: 'Lat Pulldown',
      newSetup: { setupLabel: 'dual pulley', loadBasis: 'total' },
      relabelTarget: 'single pulley',
    });
    expect(onOpenChangeOld).toHaveBeenCalledWith(false);
    view2.unmount();

    // 3) LEAVE PLAIN
    relabelSpy.mockClear();
    const onSelectLeave = vi.fn();
    const onRelabeledLeave = vi.fn();
    const onOpenChangeLeave = vi.fn();
    const view3 = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={onOpenChangeLeave}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel={null}
          currentLoadBasis="total"
          note={null}
          setups={plainOnly}
          unit="lb"
          nowMs={NOW_MS}
          loggedSetsCount={0}
          isAuthenticated
          isOnline
          onSelectSetup={onSelectLeave}
          onFirstSetupRelabeled={onRelabeledLeave}
          onChangeLoadBasis={() => {}}
          onChangeNote={() => {}}
          testID="leave"
        />
      </Wrap>,
    );
    typeIntoTextInput(view3.container.querySelector('[testid="leave-new-input"] textinput')!, 'dual pulley');
    fireEvent.click(view3.getByText('USE NEW SETUP'));
    await waitFor(() => expect(view3.container.querySelector('[testid="leave-choice-leave-plain"]')).not.toBeNull());
    fireEvent.click(view3.container.querySelector('[testid="leave-choice-leave-plain"]')!);
    expect(relabelSpy).not.toHaveBeenCalled();
    expect(onRelabeledLeave).not.toHaveBeenCalled();
    expect(onSelectLeave).toHaveBeenCalledWith({ setupLabel: 'dual pulley', loadBasis: 'total' });
    expect(onOpenChangeLeave).toHaveBeenCalledWith(false);
    view3.unmount();

    // 4) Dismissing the sheet changes nothing in history (same as LEAVE PLAIN)
    relabelSpy.mockClear();
    const onSelectDismiss = vi.fn();
    const onRelabeledDismiss = vi.fn();
    const onOpenChangeDismiss = vi.fn();
    const view4 = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={onOpenChangeDismiss}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel={null}
          currentLoadBasis="total"
          note={null}
          setups={plainOnly}
          unit="lb"
          nowMs={NOW_MS}
          loggedSetsCount={0}
          isAuthenticated
          isOnline
          onSelectSetup={onSelectDismiss}
          onFirstSetupRelabeled={onRelabeledDismiss}
          onChangeLoadBasis={() => {}}
          onChangeNote={() => {}}
          testID="dismiss"
        />
      </Wrap>,
    );
    typeIntoTextInput(view4.container.querySelector('[testid="dismiss-new-input"] textinput')!, 'dual pulley');
    fireEvent.click(view4.getByText('USE NEW SETUP'));
    await waitFor(() => expect(view4.container.querySelector('[testid="dismiss-earlier-step"]')).not.toBeNull());
    const backdrop = view4.container.querySelector('[accessibilitylabel="Close sheet"]');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(relabelSpy).not.toHaveBeenCalled();
    expect(onRelabeledDismiss).not.toHaveBeenCalled();
    expect(onSelectDismiss).toHaveBeenCalledWith({ setupLabel: 'dual pulley', loadBasis: 'total' });
    expect(onOpenChangeDismiss).toHaveBeenCalledWith(false);
    view4.unmount();
  });

  it('skips the step at one or more logged sets, with an existing named setup, for guests, or offline', () => {
    const plainOnly = deriveSetupList(makePlainOnlyHistory(14, 175, 10), 'Lat Pulldown');
    const splitHistory = deriveSetupList(
      [...makePlainOnlyHistory(14, 175, 10), ...CABLE_HISTORY],
      'Lat Pulldown',
    );
    const countSpy = vi.spyOn(WorkoutService, 'countSetupRows');
    const relabelSpy = vi.spyOn(WorkoutService, 'relabelSetupTracked');

    const cases: Array<{
      name: string;
      loggedSetsCount: number;
      setups: typeof plainOnly;
      isAuthenticated: boolean;
      isOnline: boolean;
      expectOfflineNotice: boolean;
    }> = [
      {
        name: 'logged sets >= 1',
        loggedSetsCount: 1,
        setups: plainOnly,
        isAuthenticated: true,
        isOnline: true,
        expectOfflineNotice: false,
      },
      {
        name: 'named setup already in history',
        loggedSetsCount: 0,
        setups: splitHistory,
        isAuthenticated: true,
        isOnline: true,
        expectOfflineNotice: false,
      },
      {
        name: 'guest (unauthenticated)',
        loggedSetsCount: 0,
        setups: plainOnly,
        isAuthenticated: false,
        isOnline: true,
        expectOfflineNotice: false,
      },
      {
        name: 'offline on plain-only lift',
        loggedSetsCount: 0,
        setups: plainOnly,
        isAuthenticated: true,
        isOnline: false,
        expectOfflineNotice: true,
      },
    ];

    for (const c of cases) {
      const onSelectSetup = vi.fn();
      const onOpenChange = vi.fn();
      const onOfflineFirstSetup = vi.fn();
      const view = render(
        <Wrap>
          <SetupSheet
            open
            onOpenChange={onOpenChange}
            exerciseName="Lat Pulldown"
            modality="cable"
            currentSetupLabel={null}
            currentLoadBasis="total"
            note={null}
            setups={c.setups}
            unit="lb"
            nowMs={NOW_MS}
            loggedSetsCount={c.loggedSetsCount}
            isAuthenticated={c.isAuthenticated}
            isOnline={c.isOnline}
            onSelectSetup={onSelectSetup}
            onOfflineFirstSetup={onOfflineFirstSetup}
            onChangeLoadBasis={() => {}}
            onChangeNote={() => {}}
            testID="guard"
          />
        </Wrap>,
      );

      typeIntoTextInput(view.container.querySelector('[testid="guard-new-input"] textinput')!, 'dual pulley');
      fireEvent.click(view.getByText('USE NEW SETUP'));

      expect(view.container.querySelector('[testid="guard-earlier-step"]'), c.name).toBeNull();
      expect(onSelectSetup, c.name).toHaveBeenCalledWith({
        setupLabel: 'dual pulley',
        loadBasis: 'total',
      });
      expect(onOpenChange, c.name).toHaveBeenCalledWith(false);
      if (c.expectOfflineNotice) {
        expect(onOfflineFirstSetup, c.name).toHaveBeenCalledTimes(1);
      } else {
        expect(onOfflineFirstSetup, c.name).not.toHaveBeenCalled();
      }
      view.unmount();
    }

    expect(countSpy).not.toHaveBeenCalled();
    expect(relabelSpy).not.toHaveBeenCalled();
  });

  it('keeps the step open with an honest error when relabel fails and formats singular/per-side/partial copy', async () => {
    expect(formatEarlierLiftsPrompt(1)).toBe('1 earlier lift has no setup.');
    expect(formatEarlierLiftsPrompt(14)).toBe('14 earlier lifts have no setup.');
    const perSidePlain = deriveSetupList(makePlainOnlyHistory(1, 45, 10, 'per-side'), 'Lat Pulldown')[0];
    expect(formatLastPlainFact(perSidePlain, 'lb')).toBe(`Last plain: 45${COPY_MULTIPLY}10 lb per side`);
    expect(
      joinSetupSentenceParts(
        formatFirstSetupFloorNote({
          choice: 'same_setup',
          exerciseName: 'Lat Pulldown',
          newSetup: { setupLabel: 'dual pulley', loadBasis: 'total' },
          relabelTarget: 'dual pulley',
          result: makeTrackedResult(1),
        }).parts,
      ),
    ).toBe('Moved 1 plain lift to dual pulley.');
    expect(
      joinSetupSentenceParts(
        formatFirstSetupFloorNote({
          choice: 'name_old',
          exerciseName: 'Lat Pulldown',
          newSetup: { setupLabel: 'dual pulley', loadBasis: 'total' },
          relabelTarget: 'single pulley',
          result: makeTrackedResult(1),
        }).parts,
      ),
    ).toBe('Named 1 earlier lift single pulley.');
    const partial = formatFirstSetupFloorNote({
      choice: 'same_setup',
      exerciseName: 'Lat Pulldown',
      newSetup: { setupLabel: 'dual pulley', loadBasis: 'total' },
      relabelTarget: 'dual pulley',
      result: {
        total: 3,
        liftsWithSets: 3,
        changed: [{ id: 'row-1', previousLabel: null }],
        complete: false,
        failed: ['row-2', 'row-3'],
      },
    });
    expect(partial.isPartial).toBe(true);
    expect(partial.canUndo).toBe(true);
    expect(joinSetupSentenceParts(partial.parts)).toBe(
      'Partially moved 1 plain lift to dual pulley (2 left).',
    );

    const plainOnly = deriveSetupList(makePlainOnlyHistory(3, 175, 10), 'Lat Pulldown');
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 3, liftsWithSets: 3 }),
    );
    vi.spyOn(WorkoutService, 'relabelSetupTracked').mockResolvedValue(
      err('timeout', RepositoryErrorCode.NETWORK_ERROR),
    );
    const onOpenChange = vi.fn();
    const { container, getByText } = render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={onOpenChange}
          exerciseName="Lat Pulldown"
          modality="cable"
          currentSetupLabel={null}
          currentLoadBasis="total"
          note={null}
          setups={plainOnly}
          unit="lb"
          nowMs={NOW_MS}
          loggedSetsCount={0}
          isAuthenticated
          isOnline
          onSelectSetup={() => {}}
          onChangeLoadBasis={() => {}}
          onChangeNote={() => {}}
          testID="err-sheet"
        />
      </Wrap>,
    );

    typeIntoTextInput(container.querySelector('[testid="err-sheet-new-input"] textinput')!, 'dual pulley');
    fireEvent.click(getByText('USE NEW SETUP'));
    await waitFor(() => expect(container.querySelector('[testid="err-sheet-choice-same"]')).not.toBeNull());
    fireEvent.click(container.querySelector('[testid="err-sheet-choice-same"]')!);

    await waitFor(() => {
      expect(container.querySelector('[testid="err-sheet-earlier-error"]')?.textContent).toBe(
        'Could not update earlier lifts. Please try again.',
      );
    });
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe('Floor first-setup transition, holder sync, inline UNDO, and budgets (Run D)', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      userId: 'user-1',
      email: 'lifter@example.com',
      error: null,
    });
    useNetworkStore.setState({ isOnline: true });
    useDeloadStore.setState({ active: false });
    useRestStore.setState({ endsAt: null });
    useSplitPreferenceStore.setState({
      edition: 'upper',
      liveProgram: { kind: 'starter', program: 'ppl' },
    });
    useProgramOverrideStore.setState({ overrides: {} });
    sessionSaveQueue.reset();
    seedFloorDraft([makeLatPulldownDraft()]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
    useProgramOverrideStore.setState({ overrides: {} });
    sessionSaveQueue.reset();
    useNetworkStore.setState({ isOnline: true });
    useAuthStore.setState({ status: 'idle', userId: null, email: null, error: null });
  });

  it('SAME SETUP on Floor updates station, syncs holders, refreshes plan/Last time, and UNDO restores exact rows and holders', async () => {
    let serverHistory = makeSessionDetailsHistory(null, 14, 175, 10);
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
    });
    qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc.setQueryData(queryKeys.workouts.history(), serverHistory);

    // Pin a Lat Pulldown slot to Plain + enqueue an offline plain Lat Pulldown save
    const latPinKey = liveSlotKey({ kind: 'starter', program: 'ppl' }, 1, 'am', 2);
    useProgramOverrideStore.setState({
      overrides: {
        [latPinKey]: {
          slug: 'lat-pulldown',
          name: 'Lat Pulldown',
          setupLabel: null,
        },
      },
    });
    sessionSaveQueue.enqueue({
      startedAt: '2026-12-11T12:00:00.000Z',
      splitDay: 1,
      exercises: [
        {
          exerciseName: 'Lat Pulldown',
          position: 1,
          setupLabel: null,
          loadBasis: 'total',
          rating: 'right',
          sets: [{ weight: fromDisplayWeight(175, 'lb'), reps: 10 }],
        },
      ],
    });

    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 14, liftsWithSets: 14 }),
    );
    const tracked = makeTrackedResult(14);
    const relabelSpy = vi
      .spyOn(WorkoutService, 'relabelSetupTracked')
      .mockImplementation(async (_name, _old, target) => {
        serverHistory = makeSessionDetailsHistory(target, 14, 175, 10);
        qc.setQueryData(queryKeys.workouts.history(), serverHistory);
        return ok(tracked);
      });
    const restoreSpy = vi
      .spyOn(WorkoutService, 'restoreSetupLabels')
      .mockImplementation(async () => {
        serverHistory = makeSessionDetailsHistory(null, 14, 175, 10);
        qc.setQueryData(queryKeys.workouts.history(), serverHistory);
        return ok(14);
      });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const { container, getByText } = renderFloor(qc);

    // Open SetupSheet from StationLines, type dual pulley, tap USE NEW SETUP
    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    typeIntoTextInput(
      container.querySelector('[testid="stage-setup-sheet-new-input"] textinput')!,
      'dual pulley',
    );
    fireEvent.click(getByText('USE NEW SETUP'));

    await waitFor(() => {
      expect(
        container.querySelector('[testid="stage-setup-sheet-earlier-count"]')?.textContent,
      ).toBe('14 earlier lifts have no setup.');
    });
    expect(
      container.querySelector('[testid="stage-setup-sheet-earlier-last"]')?.textContent,
    ).toBe(`Last plain: 175${COPY_MULTIPLY}10 lb`);

    // Tap SAME SETUP
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-choice-same"]')!);

    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-continuity-note"]')).not.toBeNull();
    });

    expect(relabelSpy).toHaveBeenCalledWith('Lat Pulldown', null, 'dual pulley');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.workouts.all });

    // D5: today's station carries dual pulley, pin and queued save follow, Last time continues
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('dual pulley');
    expect(useProgramOverrideStore.getState().overrides[latPinKey].setupLabel).toBe('dual pulley');
    expect(sessionSaveQueue.getAll()[0].dto.exercises[0].setupLabel).toBe('dual pulley');
    expect(container.querySelector('[testid="stage-station-lines-setup"]')?.textContent).toContain(
      'dual pulley',
    );
    expect(container.querySelector('[testid="stage-station-lines-last"]')?.textContent).toContain(
      `175 ${COPY_MULTIPLY} 10`,
    );

    // Floor note with inline UNDO
    expect(
      container.querySelector('[testid="stage-setup-continuity-note-text"]')?.textContent,
    ).toBe('Moved 14 plain lifts to dual pulley.');
    const undoBtn = container.querySelector('[testid="stage-setup-continuity-undo"]');
    expect(undoBtn).not.toBeNull();
    expect(undoBtn!.textContent).toBe('Undo');

    // Tap UNDO -> restores exact changed rows and moved holders, refreshes history
    fireEvent.click(undoBtn!);

    await waitFor(() => {
      expect(
        container.querySelector('[testid="stage-setup-continuity-note-text"]')?.textContent,
      ).toBe('Undid change (14 lifts restored).');
    });

    expect(restoreSpy).toHaveBeenCalledWith(tracked.changed);
    expect(useProgramOverrideStore.getState().overrides[latPinKey].setupLabel).toBeNull();
    expect(sessionSaveQueue.getAll()[0].dto.exercises[0].setupLabel).toBeNull();
    // Today's station stays on dual pulley and now reads no history yet
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('dual pulley');
    expect(container.querySelector('[testid="stage-station-lines-last"]')?.textContent).toContain(
      'No history yet',
    );
  });

  it('NAME OLD LIFTS on Floor names earlier lifts, starts today on new setup, and UNDO keeps today on new setup', async () => {
    let serverHistory = makeSessionDetailsHistory(null, 14, 175, 10);
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
    });
    qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc.setQueryData(queryKeys.workouts.history(), serverHistory);

    const latPinKey = liveSlotKey({ kind: 'starter', program: 'ppl' }, 1, 'am', 2);
    useProgramOverrideStore.setState({
      overrides: {
        [latPinKey]: {
          slug: 'lat-pulldown',
          name: 'Lat Pulldown',
          setupLabel: null,
        },
      },
    });

    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 14, liftsWithSets: 14 }),
    );
    const tracked = makeTrackedResult(14);
    const relabelSpy = vi
      .spyOn(WorkoutService, 'relabelSetupTracked')
      .mockImplementation(async (_name, _old, target) => {
        serverHistory = makeSessionDetailsHistory(target, 14, 175, 10);
        qc.setQueryData(queryKeys.workouts.history(), serverHistory);
        return ok(tracked);
      });
    const restoreSpy = vi
      .spyOn(WorkoutService, 'restoreSetupLabels')
      .mockImplementation(async () => {
        serverHistory = makeSessionDetailsHistory(null, 14, 175, 10);
        qc.setQueryData(queryKeys.workouts.history(), serverHistory);
        return ok(14);
      });

    const { container, getByText } = renderFloor(qc);

    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    typeIntoTextInput(
      container.querySelector('[testid="stage-setup-sheet-new-input"] textinput')!,
      'dual pulley',
    );
    fireEvent.click(getByText('USE NEW SETUP'));

    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-sheet-choice-name-old"]')).not.toBeNull();
    });

    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-choice-name-old"]')!);
    typeIntoTextInput(
      container.querySelector('[testid="stage-setup-sheet-old-name-input"] textinput')!,
      'single pulley',
    );
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-old-name-submit"]')!);

    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-continuity-note"]')).not.toBeNull();
    });

    expect(relabelSpy).toHaveBeenCalledWith('Lat Pulldown', null, 'single pulley');
    // Today starts on the new setup (dual pulley); pin moved to single pulley
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('dual pulley');
    expect(useProgramOverrideStore.getState().overrides[latPinKey].setupLabel).toBe('single pulley');
    expect(
      container.querySelector('[testid="stage-setup-continuity-note-text"]')?.textContent,
    ).toBe('Named 14 earlier lifts single pulley.');
    expect(container.querySelector('[testid="stage-station-lines-last"]')?.textContent).toContain(
      'No history yet',
    );

    // UNDO restores earlier lifts + pin back to Plain while today stays dual pulley
    fireEvent.click(container.querySelector('[testid="stage-setup-continuity-undo"]')!);
    await waitFor(() => {
      expect(
        container.querySelector('[testid="stage-setup-continuity-note-text"]')?.textContent,
      ).toBe('Undid change (14 lifts restored).');
    });
    expect(restoreSpy).toHaveBeenCalledWith(tracked.changed);
    expect(useProgramOverrideStore.getState().overrides[latPinKey].setupLabel).toBeNull();
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('dual pulley');
  });

  it('offline there is no step, nothing is queued, and the honest line prints on the Floor (D4)', () => {
    useNetworkStore.setState({ isOnline: false });
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
    });
    qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc.setQueryData(queryKeys.workouts.history(), makeSessionDetailsHistory(null, 14, 175, 10));

    const countSpy = vi.spyOn(WorkoutService, 'countSetupRows');
    const relabelSpy = vi.spyOn(WorkoutService, 'relabelSetupTracked');

    const { container, getByText } = renderFloor(qc);

    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    typeIntoTextInput(
      container.querySelector('[testid="stage-setup-sheet-new-input"] textinput')!,
      'dual pulley',
    );
    fireEvent.click(getByText('USE NEW SETUP'));

    // No step, no DB writes, nothing queued
    expect(container.querySelector('[testid="stage-setup-sheet-earlier-step"]')).toBeNull();
    expect(countSpy).not.toHaveBeenCalled();
    expect(relabelSpy).not.toHaveBeenCalled();
    expect(sessionSaveQueue.getAll()).toHaveLength(0);

    // Today's station switches as today and the Floor prints the honest offline line
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('dual pulley');
    expect(
      container.querySelector('[testid="stage-setup-continuity-note-text"]')?.textContent,
    ).toBe(OFFLINE_FIRST_SETUP_MESSAGE);
    expect(container.querySelector('[testid="stage-setup-continuity-undo"]')).toBeNull();
  });

  it('keeps the Floor note and UNDO button in place when undo fails', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
    });
    qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc.setQueryData(queryKeys.workouts.history(), makeSessionDetailsHistory(null, 14, 175, 10));

    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 14, liftsWithSets: 14 }),
    );
    vi.spyOn(WorkoutService, 'relabelSetupTracked').mockResolvedValue(
      ok(makeTrackedResult(14)),
    );
    vi.spyOn(WorkoutService, 'restoreSetupLabels').mockResolvedValue(
      err('offline', RepositoryErrorCode.NETWORK_ERROR),
    );

    const { container, getByText } = renderFloor(qc);

    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    typeIntoTextInput(
      container.querySelector('[testid="stage-setup-sheet-new-input"] textinput')!,
      'dual pulley',
    );
    fireEvent.click(getByText('USE NEW SETUP'));
    await waitFor(() => expect(container.querySelector('[testid="stage-setup-sheet-choice-same"]')).not.toBeNull());
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-choice-same"]')!);
    await waitFor(() => expect(container.querySelector('[testid="stage-setup-continuity-undo"]')).not.toBeNull());

    fireEvent.click(container.querySelector('[testid="stage-setup-continuity-undo"]')!);
    await waitFor(() => {
      expect(
        container.querySelector('[testid="stage-setup-continuity-undo-error"]')?.textContent,
      ).toBe('Could not undo. Please try again.');
    });
    expect(container.querySelector('[testid="stage-setup-continuity-undo"]')).not.toBeNull();
  });

  it('skips the step on Floor when >= 1 set is logged or when a named setup already exists', () => {
    const countSpy = vi.spyOn(WorkoutService, 'countSetupRows');
    const relabelSpy = vi.spyOn(WorkoutService, 'relabelSetupTracked');

    // Case 1: >= 1 set logged on the station -> splits a new block with no step
    seedFloorDraft([
      makeLatPulldownDraft([
        { localId: 's1', position: 1, weight: fromDisplayWeight(175, 'lb'), reps: 10, note: null },
      ]),
    ]);
    const qc1 = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
    });
    qc1.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc1.setQueryData(queryKeys.workouts.history(), makeSessionDetailsHistory(null, 14, 175, 10));

    const view1 = renderFloor(qc1);
    fireEvent.click(view1.container.querySelector('[testid="stage-station-lines-setup"]')!);
    typeIntoTextInput(
      view1.container.querySelector('[testid="stage-setup-sheet-new-input"] textinput')!,
      'dual pulley',
    );
    fireEvent.click(view1.getByText('USE NEW SETUP'));
    expect(view1.container.querySelector('[testid="stage-setup-sheet-earlier-step"]')).toBeNull();
    expect(useWorkoutStore.getState().draft?.exercises).toHaveLength(2);
    expect(useWorkoutStore.getState().draft?.exercises[1].setupLabel).toBe('dual pulley');
    view1.unmount();

    // Case 2: named setup already in history -> switches immediately with no step
    seedFloorDraft([makeLatPulldownDraft()]);
    const qc2 = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
    });
    qc2.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc2.setQueryData(queryKeys.workouts.history(), [
      ...makeSessionDetailsHistory(null, 5, 175, 10),
      ...makeSessionDetailsHistory('single pulley', 2, 120, 10),
    ]);

    const view2 = renderFloor(qc2);
    fireEvent.click(view2.container.querySelector('[testid="stage-station-lines-setup"]')!);
    typeIntoTextInput(
      view2.container.querySelector('[testid="stage-setup-sheet-new-input"] textinput')!,
      'dual pulley',
    );
    fireEvent.click(view2.getByText('USE NEW SETUP'));
    expect(view2.container.querySelector('[testid="stage-setup-sheet-earlier-step"]')).toBeNull();
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('dual pulley');
    view2.unmount();

    expect(countSpy).not.toHaveBeenCalled();
    expect(relabelSpy).not.toHaveBeenCalled();
  });

  it('keeps the Floor interactive cap (<= 12) and the 490px SE height budget intact', async () => {
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 14, liftsWithSets: 14 }),
    );

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
    });
    qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc.setQueryData(queryKeys.workouts.history(), makeSessionDetailsHistory(null, 14, 175, 10));

    const { container, getByText } = renderFloor(qc);

    // Idle Floor: continuity note renders nothing (zero added height, zero added interactives)
    expect(container.querySelector('[testid="stage-setup-continuity-note"]')).toBeNull();
    expect(container.querySelector('[testid="stage-setup-continuity-undo"]')).toBeNull();

    // Count distinct interactive families on the idle Floor (<= 12 per interval-thesis Floor cap;
    // the stepper's -/+ pair counts once as a paired affordance family).
    const buttons = Array.from(container.querySelectorAll('[accessibilityrole="button"]'));
    const families = new Set(
      buttons.map((btn, idx) => {
        const tid = btn.getAttribute('testid') ?? btn.getAttribute('accessibilitylabel') ?? `btn-${idx}`;
        if (tid.endsWith('-dec') || tid.endsWith('-inc')) return 'armed-set-stepper-pair';
        return tid;
      }),
    );
    expect(families.size).toBeLessThanOrEqual(12);

    // Open SetupSheet and enter EARLIER LIFTS step on 375x667 iPhone SE:
    // ScrollView maxHeight stays within the 490px compact height budget (446px <= 490px)
    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    typeIntoTextInput(
      container.querySelector('[testid="stage-setup-sheet-new-input"] textinput')!,
      'dual pulley',
    );
    fireEvent.click(getByText('USE NEW SETUP'));

    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-sheet-earlier-step"]')).not.toBeNull();
    });

    const scrollStyle = flattenedStyle(
      container.querySelector('[testid="stage-setup-sheet-scroll"]'),
    );
    expect(scrollStyle.maxHeight).toBe(446);
    expect(Number(scrollStyle.maxHeight)).toBeLessThanOrEqual(490);
  });
});
