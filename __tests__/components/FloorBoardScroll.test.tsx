// __tests__/components/FloorBoardScroll.test.tsx
// The board's scroll-fold rule: a downward drag INSIDE the board (y
// past 40 but still under the board's measured height) keeps the
// board open — scrolling through the board never exits the board.
// Scrolling past the board's bottom still folds it (the board never
// lingers as ambient content), and the MAP chip still folds it at
// the top.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ThemeProvider, ToastProvider } from '../../context';
import { Floor } from '../../components/composed';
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

function makeFloorQueryClient() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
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
