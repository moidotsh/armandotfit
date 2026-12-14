// __tests__/components/FloorBoardScroll.test.tsx
// Floor interaction tests:
// - The board's scroll-fold rule: a downward drag INSIDE the board (y
//   past 40 but still under the board's measured height) keeps the
//   board open — scrolling through the board never exits the board.
//   Scrolling past the board's bottom still folds it (the board never
//   lingers as ambient content), and the MAP chip still folds it at
//   the top.
// - Station and set removal confirmation dialogs (stage-remove-dialog,
//   stage-set-remove-dialog), copy by logged set count and load type,
//   400 ms double-tap confirm guard, cancel/scrim dismissal, and
//   auto-close when the session ends or the station changes.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, ToastProvider } from '../../context';
import { Floor } from '../../components/composed';
import { queryKeys } from '../../lib/react-query';
import { COPY_MULTIPLY } from '../../services';
import {
  useAuthStore,
  useDeloadStore,
  useProgramOverrideStore,
  useRestStore,
  useWorkoutStore,
  type DraftExercise,
} from '../../stores';
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';

const BOARD_HEIGHT = 300;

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

function makeFloorQueryClient(weightUnit: WeightUnit = 'lb') {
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

function seedDraft(exercises: DraftExercise[]) {
  useWorkoutStore.setState({
    draft: {
      date: '2026-12-13',
      day: 1,
      sessionMode: 'am',
      program: { kind: 'starter', program: 'ppl' },
      adHoc: true,
      notes: '',
      exercises,
      cardio: [],
    },
    isSaving: false,
    sessionError: null,
    selectedExerciseLocalId: exercises[0]?.localId ?? null,
  });
}

// React attaches the reconciled props on the DOM node under a
// __reactProps$ key; reading them lets the test drive the RN-mocked
// ScrollView's onScroll/onLayout the way the real surface would.
function propsOf(el: Element): Record<string, unknown> {
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
  if (!key) throw new Error('no react props on element');
  return (el as unknown as Record<string, Record<string, unknown>>)[key];
}

function scrollBy(container: HTMLElement, y: number) {
  const scroller = container.querySelector('[testid="floor-scroll"]')!;
  // A hand drag always begins the scroll (clears the reveal flight).
  // act() wraps the raw RN-mock prop calls so the state updates they
  // trigger flush before the assertions read the DOM.
  act(() => {
    (propsOf(scroller).onScrollBeginDrag as () => void)();
    (propsOf(scroller).onScroll as (e: unknown) => void)({
      nativeEvent: { contentOffset: { y } },
    });
  });
}

describe('Floor board scroll-fold (scroll down stays on the board)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    useAuthStore.getState().setSession({
      userId: 'u1',
      email: 'lifter@example.com',
    });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    useWorkoutStore.getState().resetSession();
  });

  it('keeps the board open while scrolling inside it, and folds it only past its bottom', () => {
    const qc = makeFloorQueryClient();
    seedDraft([
      {
        localId: 'ex-1',
        exerciseSlug: 'lat-pulldown',
        exerciseName: 'Lat Pulldown',
        position: 1,
        authoredLabel: 'dual pulley',
        setupLabel: 'dual pulley',
        loadBasis: 'total',
        setupTouched: true,
        targetRx: '3×8–10',
        note: null,
        rating: null,
        sets: [],
      },
    ]);

    const { container } = renderFloor(qc);

    // The board starts folded (asked for, never ambient).
    expect(container.querySelector('[testid="floor-map-summary"]')).toBeNull();

    // The mocked ScrollView has no scrollTo; stub it so the MAP
    // reveal's animated scroll-to-top is a no-op instead of a crash.
    const scroller = container.querySelector('[testid="floor-scroll"]')!;
  (scroller as unknown as { scrollTo: () => void }).scrollTo = () => {};

    // Reveal the board via the MAP chip.
    fireEvent.click(container.querySelector('[testid="stage-map"]')!);

    // Lay the open board out at its measured height.
    const map = container.querySelector('[testid="floor-map"]')!;
    act(() => {
      (propsOf(map).onLayout as (e: unknown) => void)({
        nativeEvent: { layout: { height: BOARD_HEIGHT } },
      });
    });

    // The reveal flight has landed at the top; the board is open.
    scrollBy(container, 0);
    expect(container.querySelector('[testid="floor-map-summary"]')).not.toBeNull();

    // THE HOTFIX CASE: scrolling down INSIDE the board (past the old
    // fold line of 40, still under the board's height) keeps it open.
    scrollBy(container, 150);
    expect(container.querySelector('[testid="floor-map-summary"]')).not.toBeNull();

    // Scrolling past the board's bottom still folds it.
    scrollBy(container, BOARD_HEIGHT + 100);
    expect(container.querySelector('[testid="floor-map-summary"]')).toBeNull();
  });
});

function makeDraftExercise(overrides: Partial<DraftExercise> = {}): DraftExercise {
  return {
    localId: 'ex-1',
    exerciseSlug: 'lat-pulldown',
    exerciseName: 'Lat Pulldown',
    position: 1,
    authoredLabel: null,
    setupLabel: null,
    loadBasis: 'total',
    setupTouched: true,
    targetRx: '3×8–10',
    note: null,
    rating: null,
    sets: [],
    ...overrides,
  };
}

describe('Floor remove confirmation dialogs (station & set)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-13T12:00:00.000Z'));
    useAuthStore.getState().setSession({
      userId: 'u1',
      email: 'lifter@example.com',
    });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    useWorkoutStore.getState().resetSession();
  });

  it('asks before removing a station, ignores confirm inside 400 ms, cancels via Keep it, and removes after 400 ms', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([
      makeDraftExercise({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1 }),
      makeDraftExercise({
        localId: 'ex-2',
        exerciseSlug: 'barbell-bench-press',
        exerciseName: 'Barbell Bench Press',
        position: 2,
      }),
    ]);

    const { container } = renderFloor(qc);
    const removeBtn = container.querySelector(
      '[accessibilitylabel="Remove Lat Pulldown from session"]',
    ) as HTMLElement;
    expect(removeBtn).not.toBeNull();

    // Pressing Remove opens stage-remove-dialog and does not remove anything yet.
    fireEvent.click(removeBtn);
    expect(container.querySelector('[testid="stage-remove-dialog"]')).not.toBeNull();
    expect(container.querySelector('[testid="stage-remove-title"]')?.textContent).toBe(
      'Remove Lat Pulldown?',
    );
    expect(container.querySelector('[testid="stage-remove-message"]')?.textContent).toBe(
      'Nothing is logged on it yet.',
    );
    expect(useWorkoutStore.getState().draft?.exercises.map((e) => e.localId)).toEqual([
      'ex-1',
      'ex-2',
    ]);

    // Double-tap guard: pressing confirm inside 400 ms is ignored.
    fireEvent.click(container.querySelector('[testid="stage-remove-confirm"]')!);
    expect(container.querySelector('[testid="stage-remove-dialog"]')).not.toBeNull();
    expect(useWorkoutStore.getState().draft?.exercises.map((e) => e.localId)).toEqual([
      'ex-1',
      'ex-2',
    ]);

    // Keep it answers immediately (inside 400 ms) and leaves the station intact.
    fireEvent.click(container.querySelector('[testid="stage-remove-cancel"]')!);
    expect(container.querySelector('[testid="stage-remove-dialog"]')).toBeNull();
    expect(useWorkoutStore.getState().draft?.exercises.map((e) => e.localId)).toEqual([
      'ex-1',
      'ex-2',
    ]);

    // Re-open, wait 400 ms, then confirm: station is removed.
    fireEvent.click(removeBtn);
    expect(container.querySelector('[testid="stage-remove-dialog"]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.click(container.querySelector('[testid="stage-remove-confirm"]')!);

    expect(container.querySelector('[testid="stage-remove-dialog"]')).toBeNull();
    expect(useWorkoutStore.getState().draft?.exercises.map((e) => e.localId)).toEqual(['ex-2']);
    expect(container.querySelector('[testid="stage-station-name"]')?.textContent).toBe(
      'Barbell Bench Press',
    );
  });

  it('prints singular and plural logged-set copy on station remove, and closes on scrim tap, station change, or session end', () => {
    const qc = makeFloorQueryClient('kg');
    seedDraft([
      makeDraftExercise({
        localId: 'ex-1',
        exerciseName: 'Lat Pulldown',
        position: 1,
        sets: [{ localId: 's-1', position: 1, weight: 60, reps: 10, note: null }],
      }),
      makeDraftExercise({
        localId: 'ex-2',
        exerciseSlug: 'barbell-bench-press',
        exerciseName: 'Barbell Bench Press',
        position: 2,
        sets: [
          { localId: 's-2', position: 1, weight: 80, reps: 8, note: null },
          { localId: 's-3', position: 2, weight: 80, reps: 8, note: null },
        ],
      }),
    ]);

    const { container } = renderFloor(qc);

    // 1 logged set copy + scrim dismissal.
    fireEvent.click(
      container.querySelector('[accessibilitylabel="Remove Lat Pulldown from session"]')!,
    );
    expect(container.querySelector('[testid="stage-remove-message"]')?.textContent).toBe(
      '1 set logged on it goes with it.',
    );
    fireEvent.click(container.querySelector('[accessibilitylabel="Close dialog"]')!);
    expect(container.querySelector('[testid="stage-remove-dialog"]')).toBeNull();
    expect(useWorkoutStore.getState().draft?.exercises.length).toBe(2);

    // Switching to another station closes an open station remove dialog.
    fireEvent.click(
      container.querySelector('[accessibilitylabel="Remove Lat Pulldown from session"]')!,
    );
    expect(container.querySelector('[testid="stage-remove-dialog"]')).not.toBeNull();
    fireEvent.click(container.querySelector('[testid="stage-next-station"]')!);
    expect(container.querySelector('[testid="stage-remove-dialog"]')).toBeNull();
    expect(container.querySelector('[testid="stage-station-name"]')?.textContent).toBe(
      'Barbell Bench Press',
    );

    // 2 logged sets copy + session end closes the dialog.
    fireEvent.click(
      container.querySelector('[accessibilitylabel="Remove Barbell Bench Press from session"]')!,
    );
    expect(container.querySelector('[testid="stage-remove-message"]')?.textContent).toBe(
      '2 sets logged on them go with it.',
    );
    act(() => {
      useWorkoutStore.getState().resetSession();
    });
    expect(container.querySelector('[testid="stage-remove-dialog"]')).toBeNull();
  });

  it('asks before removing a logged set (loaded), respects the 400 ms guard, cancels via Keep it, and removes on confirm', () => {
    const qc = makeFloorQueryClient('kg');
    seedDraft([
      makeDraftExercise({
        localId: 'ex-1',
        exerciseName: 'Lat Pulldown',
        position: 1,
        sets: [
          { localId: 's-1', position: 1, weight: 60, reps: 10, note: null },
          { localId: 's-2', position: 2, weight: 65, reps: 8, note: null },
        ],
      }),
    ]);

    const { container } = renderFloor(qc);
    const cross1 = container.querySelector('[testid="stage-set-remove-1"]') as HTMLElement;
    expect(cross1).not.toBeNull();

    // Pressing the cross opens stage-set-remove-dialog and removes nothing yet.
    fireEvent.click(cross1);
    expect(container.querySelector('[testid="stage-set-remove-dialog"]')).not.toBeNull();
    expect(container.querySelector('[testid="stage-set-remove-title"]')?.textContent).toBe(
      'Remove set 1?',
    );
    expect(container.querySelector('[testid="stage-set-remove-message"]')?.textContent).toBe(
      `60 kg ${COPY_MULTIPLY} 10`,
    );
    expect(useWorkoutStore.getState().draft?.exercises[0]?.sets.map((s) => s.localId)).toEqual([
      's-1',
      's-2',
    ]);

    // Confirm within 400 ms is ignored.
    fireEvent.click(container.querySelector('[testid="stage-set-remove-confirm"]')!);
    expect(container.querySelector('[testid="stage-set-remove-dialog"]')).not.toBeNull();
    expect(useWorkoutStore.getState().draft?.exercises[0]?.sets.map((s) => s.localId)).toEqual([
      's-1',
      's-2',
    ]);

    // Keep it closes immediately and leaves both sets intact.
    fireEvent.click(container.querySelector('[testid="stage-set-remove-cancel"]')!);
    expect(container.querySelector('[testid="stage-set-remove-dialog"]')).toBeNull();
    expect(useWorkoutStore.getState().draft?.exercises[0]?.sets.map((s) => s.localId)).toEqual([
      's-1',
      's-2',
    ]);

    // Re-open, wait 400 ms, then confirm: set 1 is removed and remaining set re-numbers to 1.
    fireEvent.click(cross1);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    fireEvent.click(container.querySelector('[testid="stage-set-remove-confirm"]')!);

    expect(container.querySelector('[testid="stage-set-remove-dialog"]')).toBeNull();
    const remaining = useWorkoutStore.getState().draft?.exercises[0]?.sets ?? [];
    expect(remaining.map((s) => ({ id: s.localId, pos: s.position }))).toEqual([
      { id: 's-2', pos: 1 },
    ]);
  });

  it('formats bodyweight set removal copy as "{reps} reps"', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([
      makeDraftExercise({
        localId: 'ex-bw',
        exerciseSlug: 'push-up',
        exerciseName: 'Push-Up',
        position: 1,
        sets: [{ localId: 'bw-1', position: 1, weight: 0, reps: 12, note: null }],
      }),
    ]);

    const { container } = renderFloor(qc);
    fireEvent.click(container.querySelector('[testid="stage-set-remove-1"]')!);

    expect(container.querySelector('[testid="stage-set-remove-dialog"]')).not.toBeNull();
    expect(container.querySelector('[testid="stage-set-remove-title"]')?.textContent).toBe(
      'Remove set 1?',
    );
    expect(container.querySelector('[testid="stage-set-remove-message"]')?.textContent).toBe(
      '12 reps',
    );
  });
});
