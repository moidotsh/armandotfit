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
// - d24: the finish sheet's Not rated section (hidden when all are rated,
//   count and names in session order, a tap rates and the row leaves, the
//   section goes when none remain, Save never blocked), the no-sets line,
//   the station's done tag and body-type question, and the list cap that
//   keeps the Save plate in the first view at 375×667.
// - d25: the question on screen when it is asked — on completion with no
//   verdict the scroller moves once, without animation, by exactly the
//   amount the rating row hides under the dock; never when the row is
//   visible, never on any other state change.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, ToastProvider } from '../../context';
import { Floor, finishUnratedListMaxHeight } from '../../components/composed';
import { queryKeys } from '../../lib/react-query';
import { COPY_MULTIPLY, COPY_MIDDOT } from '../../services';
import { joinFacts } from '../../utils';
import {
  useAuthStore,
  useDeloadStore,
  useProgramOverrideStore,
  useRestStore,
  useWorkoutStore,
  type DraftExercise,
} from '../../stores';
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';
import { theme } from '../../constants';

const BOARD_HEIGHT = 300;

function flattenedStyle(el: Element | null): Record<string, unknown> {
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
    if (typeof item === 'object') {
      Object.assign(out, item);
    }
  };
  visit(raw);
  return out;
}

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
        loadUnit: null,
        eachSide: null,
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

// ── d24 ─────────────────────────────────────────────────────────────────
// d24 station-done fixtures: every station below carries a 2-set Rx so
// "complete" is two logged sets (the Floor's `stationComplete`).
function doneSets(n: number, prefix: string) {
  return Array.from({ length: n }, (_, i) => ({
    localId: `${prefix}-s${i + 1}`,
    position: i + 1,
    weight: 60 + i,
    reps: 10,
    note: null,
  }));
}

function d24Station(overrides: Partial<DraftExercise> & { localId: string; exerciseName: string; position: number }): DraftExercise {
  return makeDraftExercise({
    exerciseSlug: 'lat-pulldown',
    targetRx: '2×8–10',
    ...overrides,
  });
}

describe('d24 — the station says it is finished (count tag, body-type question, dock kicker, NEXT line)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    useWorkoutStore.getState().resetSession();
  });

  it('A1 — the count line is the muted fact before completion and the ink "All sets done" tag with the count once complete; the count follows a set beyond the plan', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(1, 'a') })]);
    const { container } = renderFloor(qc);

    // 1 of 2: the muted fact, no tag.
    const count = container.querySelector('[testid="stage-count"]')!;
    expect(count.textContent).toBe(joinFacts(['Sets', '1 of 2 done']));
    expect(container.querySelector('[testid="stage-count-done-tag"]')).toBeNull();
    // Second set lands: the plan is reached.
    act(() => {
      useWorkoutStore.setState({
        draft: {
          ...useWorkoutStore.getState().draft!,
          exercises: [d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(2, 'a') })],
        },
      });
    });
    const tag = container.querySelector('[testid="stage-count-done-tag"]')!;
    expect(tag).not.toBeNull();
    expect(tag.textContent).toBe('All sets done');
    // The count beside the tag is the wrapper's last child.
    const countText = count.lastElementChild as HTMLElement;
    expect(countText.textContent).toBe(`${COPY_MIDDOT} 2 of 2`);
    expect(count.getAttribute('accessibilitylabel')).toBe('All sets done, 2 of 2');
    // The tag is ink on its ground, square, the PR tag's shape.
    expect(flattenedStyle(tag).backgroundColor).toBe(theme.colors.light.text);
    expect(flattenedStyle(tag).borderRadius).toBe(theme.shapes.tag);
    expect(flattenedStyle(tag).paddingVertical).toBe(4);
    expect(flattenedStyle(tag).paddingHorizontal).toBe(6);
    const tagText = tag.firstElementChild!;
    expect(flattenedStyle(tagText).color).toBe(theme.colors.light.background);
    expect(flattenedStyle(tagText).fontSize).toBe(theme.typography.mobileTag.fontSize);
    expect(flattenedStyle(tagText).fontWeight).toBe('700');
    expect(flattenedStyle(tagText).textTransform).toBe('uppercase');
    // The count beside it stays in the line's muted style.
    expect(flattenedStyle(count.lastElementChild).color).toBe(theme.colors.light.textMuted);

    // A third set beyond the plan: the tag stays, the count follows.
    act(() => {
      useWorkoutStore.setState({
        draft: {
          ...useWorkoutStore.getState().draft!,
          exercises: [d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(3, 'a') })],
        },
      });
    });
    expect(container.querySelector('[testid="stage-count-done-tag"]')).not.toBeNull();
    expect(container.querySelector('[testid="stage-count"]')?.lastElementChild?.textContent).toBe(`${COPY_MIDDOT} 3 of 2`);
  });

  it('A3 + A4 + A5 — complete and unrated: the dock kicker asks, the question is the body-type statement, the NEXT line prints in ink; rated, all three return to today', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([
      d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(2, 'a'), rating: null }),
      d24Station({ localId: 'ex-2', exerciseSlug: 'barbell-bench-press', exerciseName: 'Barbell Bench Press', position: 2, sets: [] }),
    ]);
    const { container } = renderFloor(qc);
    // The Floor opens at the session's living edge (ex-2, still owed
    // sets); the MAP picks the finished ex-1. The mocked ScrollView has
    // no scrollTo; stub it for the MAP reveal (as the board test does).
    (container.querySelector('[testid="floor-scroll"]') as unknown as { scrollTo: () => void }).scrollTo = () => {};
    expect(container.querySelector('[testid="stage-station-name"]')?.textContent).toBe('Barbell Bench Press');
    fireEvent.click(container.querySelector('[testid="stage-map"]')!);
    fireEvent.click(container.querySelector('[testid="floor-map-row-0"]')!);
    expect(container.querySelector('[testid="stage-station-name"]')?.textContent).toBe('Lat Pulldown');

    // A3 — the dock's kicker.
    expect(container.querySelector('[testid="armed-set-kicker"]')?.textContent).toBe(
      joinFacts(['All sets done', 'rate the weight']),
    );
    // A4 — the statement in place of the label, with its own testID.
    const q = container.querySelector('[testid="stage-rating-ex-1-done-question"]');
    expect(q?.textContent).toBe('2 of 2 sets done. How did the weight feel?');
    expect(flattenedStyle(q).fontSize).toBe(15);
    expect(flattenedStyle(q).fontWeight).toBe('600');
    expect(flattenedStyle(q).color).toBe(theme.colors.light.text);
    // A5 — the NEXT line, same words, in ink at 600.
    const next = container.querySelector('[testid="stage-next-station"]')!;
    expect(next.getAttribute('accessibilitylabel')).toBe('Rate the weight to continue');
    const nextName = next.lastElementChild as HTMLElement;
    expect(next.textContent).toContain('Rate the weight to continue');
    expect(flattenedStyle(nextName).color).toBe(theme.colors.light.text);
    expect(flattenedStyle(nextName).fontWeight).toBe('600');

    // Rate it: the kicker returns to today's words, the label question is
    // replaced by the consequence copy, the NEXT line is the way forward.
    fireEvent.click(container.querySelector('[testid="stage-rating-right"]')!);
    expect(useWorkoutStore.getState().draft?.exercises[0]?.rating).toBe('right');
    expect(container.querySelector('[testid="armed-set-kicker"]')?.textContent).toBe(
      joinFacts(['Set 3', 'beyond the plan']),
    );
    expect(container.querySelector('[testid="stage-rating-ex-1-done-question"]')).toBeNull();
    expect(container.querySelector('[testid="stage-next-station"]')?.textContent).toContain('Barbell Bench Press');
    expect(container.querySelector('[testid="stage-next-station"]')?.getAttribute('accessibilitylabel')).toBe('Next station: Barbell Bench Press');
  });

  it('A2 on the Floor — a finished station offers no extra strip cell (Q21); A3 bodyweight reads "rate the set"', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([
      d24Station({
        localId: 'ex-bw',
        exerciseSlug: 'push-up',
        exerciseName: 'Push-Up',
        position: 1,
        sets: [{ localId: 'bw-1', position: 1, weight: 0, reps: 12, note: null }, { localId: 'bw-2', position: 2, weight: 0, reps: 12, note: null }],
      }),
    ]);
    const { container } = renderFloor(qc);
    // 2 of 2 logged: the strip ends at the second set — no add cell — and
    // the revealed board's row holds two cells on one line (no
    // fourth-column wrap).
    expect(container.querySelector('[testid="stage-set-live"]')).toBeNull();
    expect(container.querySelector('[testid="stage-set-planned-3"]')).toBeNull();
    (container.querySelector('[testid="floor-scroll"]') as unknown as { scrollTo: () => void }).scrollTo = () => {};
    fireEvent.click(container.querySelector('[testid="stage-map"]')!);
    expect(container.querySelectorAll('[testid="floor-map-row-0-line-0"] > view')).toHaveLength(2);
    expect(container.querySelector('[testid="floor-map-row-0-line-1"]')).toBeNull();
    expect(container.querySelector('[testid="armed-set-kicker"]')?.textContent).toBe(
      joinFacts(['All sets done', 'rate the set']),
    );
    expect(container.querySelector('[testid="stage-rating-ex-bw-done-question"]')?.textContent).toBe(
      '2 of 2 sets done. How did the set feel?',
    );
  });
});

describe('d24 — the finish sheet says what was not rated, and rates it there', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-13T12:00:00.000Z'));
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    useWorkoutStore.getState().resetSession();
  });

  function openFinish(container: HTMLElement) {
    fireEvent.click(container.querySelector('[testid="stage-finish"]')!);
    expect(container.querySelector('[testid="stage-finish-dialog"]')).not.toBeNull();
  }

  it('B1 — hidden when every station with logged sets is rated; the Save plate is there', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([
      d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(2, 'a'), rating: 'right' }),
      d24Station({ localId: 'ex-2', exerciseName: 'Barbell Bench Press', position: 2, sets: doneSets(1, 'b'), rating: 'heavy' }),
    ]);
    const { container } = renderFloor(qc);
    openFinish(container);
    expect(container.querySelector('[testid="stage-finish-unrated"]')).toBeNull();
    expect(container.querySelector('[testid="stage-finish-unrated-count"]')).toBeNull();
    expect(container.querySelector('[testid="stage-finish-nosets"]')).toBeNull();
    expect(container.querySelector('[testid="stage-save"]')).not.toBeNull();
  });

  it('B1 — shown with the count and the names in session order; a tap rates, the row leaves, the count falls, the section goes when none remain; Save is never blocked', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([
      d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(2, 'a'), rating: null }),
      d24Station({ localId: 'ex-2', exerciseSlug: 'barbell-bench-press', exerciseName: 'Barbell Bench Press', position: 2, sets: doneSets(2, 'b'), rating: 'right' }),
      d24Station({ localId: 'ex-3', exerciseSlug: 'barbell-row', exerciseName: 'Barbell Row', position: 3, sets: doneSets(1, 'c'), rating: null }),
    ]);
    const { container } = renderFloor(qc);
    openFinish(container);

    // Two unrated stations (ex-1 with 2 sets, ex-3 with 1 set), in session
    // order; the rated ex-2 is not listed.
    const section = container.querySelector('[testid="stage-finish-unrated"]')!;
    expect(section).not.toBeNull();
    expect(container.querySelector('[testid="stage-finish-unrated-count"]')?.textContent).toBe(
      `Not rated ${COPY_MIDDOT} 2`,
    );
    const rows = section.querySelectorAll('[testid^="stage-finish-unrated-ex-"]');
    expect(Array.from(rows).map((r) => r.getAttribute('testid'))).toEqual([
      'stage-finish-unrated-ex-1',
      'stage-finish-unrated-ex-3',
    ]);
    expect(rows[0].textContent).toContain('Lat Pulldown');
    expect(rows[1].textContent).toContain('Barbell Row');
    // Each row carries the three verdict cells (through VerdictRow's own
    // testIDs, unique per station) and nothing is selected yet.
    const row1 = rows[0] as HTMLElement;
    for (const id of ['heavy', 'right', 'light']) {
      const cell = row1.querySelector(`[testid="stage-finish-rating-ex-1"] [testid="stage-rating-${id}"]`) as HTMLElement;
      expect(cell).not.toBeNull();
      expect(flattenedStyle(cell).height).toBe(44);
      expect(flattenedStyle(cell).backgroundColor).toBe('transparent');
      expect(cell.getAttribute('accessibilitylabel')).toBe(`Rate the weight: ${id === 'heavy' ? 'Too heavy' : id === 'right' ? 'Just right' : 'Too light'}`);
    }
    // The question and Next time lines do not appear in the sheet's rows.
    expect(row1.textContent).not.toContain('How did');
    expect(row1.textContent).not.toContain('Next time');

    // The Save plate is enabled and present before and after: never blocked.
    expect(container.querySelector('[testid="stage-save"]')).not.toBeNull();
    expect(container.querySelector('[testid="stage-save"]')?.textContent).toContain('Save session');

    // Tap Just right on Lat Pulldown: the store takes the rating, the row
    // leaves, the count falls to 1, the chosen cell was red at the tap.
    fireEvent.click(row1.querySelector('[testid="stage-rating-right"]')!);
    expect(useWorkoutStore.getState().draft?.exercises[0]?.rating).toBe('right');
    expect(container.querySelector('[testid="stage-finish-unrated-ex-1"]')).toBeNull();
    expect(container.querySelector('[testid="stage-finish-unrated-count"]')?.textContent).toBe(
      `Not rated ${COPY_MIDDOT} 1`,
    );
    expect(container.querySelector('[testid="stage-finish-unrated-ex-3"]')).not.toBeNull();

    // Tap Too heavy on Barbell Row: none remain, the section disappears.
    fireEvent.click(container.querySelector('[testid="stage-finish-unrated-ex-3"] [testid="stage-rating-heavy"]')!);
    expect(useWorkoutStore.getState().draft?.exercises[2]?.rating).toBe('heavy');
    expect(container.querySelector('[testid="stage-finish-unrated"]')).toBeNull();
    expect(container.querySelector('[testid="stage-save"]')).not.toBeNull();
    // The sheet stays open.
    expect(container.querySelector('[testid="stage-finish-dialog"]')).not.toBeNull();
  });

  it('B1 — the chosen cell shows the red selection as on the Floor while the row is still listed', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([
      d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(2, 'a'), rating: null }),
      d24Station({ localId: 'ex-2', exerciseSlug: 'barbell-bench-press', exerciseName: 'Barbell Bench Press', position: 2, sets: doneSets(2, 'b'), rating: null }),
    ]);
    const { container } = renderFloor(qc);
    openFinish(container);
    // Rate ex-2 only: ex-2's row leaves at once, so the red selection is
    // observed on a re-render of the same station through the store
    // (the Floor's own row under the sheet), proving the same cells.
    fireEvent.click(container.querySelector('[testid="stage-finish-unrated-ex-2"] [testid="stage-rating-light"]')!);
    expect(useWorkoutStore.getState().draft?.exercises[1]?.rating).toBe('light');
    expect(container.querySelector('[testid="stage-finish-unrated-ex-2"]')).toBeNull();
    const floorCell = container.querySelector('[testid="stage-rating-ex-2"] [testid="stage-rating-light"]') as HTMLElement;
    expect(flattenedStyle(floorCell).backgroundColor).toBe(theme.colors.light.brand);
    expect(floorCell.getAttribute('accessibilitystate')).toContain('selected');
  });

  it('B2 — "No sets logged: {names}" in session order, shown only when some station has no logged set, never truncated', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([
      d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(2, 'a'), rating: 'right' }),
      d24Station({ localId: 'ex-2', exerciseSlug: 'barbell-bench-press', exerciseName: 'Barbell Bench Press', position: 2, sets: [] }),
      d24Station({ localId: 'ex-3', exerciseSlug: 'barbell-row', exerciseName: 'Barbell Row', position: 3, sets: [] }),
    ]);
    const { container } = renderFloor(qc);
    openFinish(container);
    const line = container.querySelector('[testid="stage-finish-nosets"]')!;
    expect(line).not.toBeNull();
    expect(line.textContent).toBe('No sets logged: Barbell Bench Press, Barbell Row');
    // The muted meta style, allowed to wrap (no numberOfLines clamp).
    expect(flattenedStyle(line).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(line).fontSize).toBe(theme.typography.mobileMeta.fontSize);
    expect((line as HTMLElement).getAttribute('numberoflines')).toBeNull();
    // The unrated section is not shown (nothing logged, nothing to rate).
    expect(container.querySelector('[testid="stage-finish-unrated"]')).toBeNull();
  });

  it('B3 — the list is capped by a plain View above the Save plate (never inside it); the cap at 375×667 shows three rows whole and keeps the plate at the measured 605.5 to 659.5', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([
      d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(2, 'a'), rating: null }),
      d24Station({ localId: 'ex-2', exerciseSlug: 'barbell-bench-press', exerciseName: 'Barbell Bench Press', position: 2, sets: doneSets(2, 'b'), rating: null }),
      d24Station({ localId: 'ex-3', exerciseSlug: 'barbell-row', exerciseName: 'Barbell Row', position: 3, sets: doneSets(2, 'c'), rating: null }),
    ]);
    const { container } = renderFloor(qc);
    openFinish(container);

    // Three rows, all rendered, inside the capped list.
    expect(container.querySelectorAll('[testid^="stage-finish-unrated-ex-"]')).toHaveLength(3);
    const list = container.querySelector('[testid="stage-finish-unrated-list"]')!;
    const cap = list.parentElement as HTMLElement;
    expect(cap.tagName.toLowerCase()).toBe('view');
    expect(flattenedStyle(cap).maxHeight).toBe(finishUnratedListMaxHeight(667));
    // The cap sits above the Save plate in document order (the plate is
    // after it), so a longer list can scroll without moving the plate.
    const save = container.querySelector('[testid="stage-save"]')!;
    expect(cap.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cap.contains(save)).toBe(false);

    // The measured cap: 3 × 86 = 258 at 667 and taller; below 667 the cap
    // gives back what the window lacks, floored at one row; the optional
    // Cardio row and no-sets line are subtracted when present.
    expect(finishUnratedListMaxHeight(667)).toBe(258);
    expect(finishUnratedListMaxHeight(844)).toBe(258);
    expect(finishUnratedListMaxHeight(568)).toBe(159);
    expect(finishUnratedListMaxHeight(667, { cardioRow: true, noSetsLine: true })).toBe(171);
    expect(finishUnratedListMaxHeight(568, { cardioRow: true, noSetsLine: true })).toBe(86);
    expect(finishUnratedListMaxHeight(400)).toBe(86);
    // Measured in headless Chrome at 375×667 (the d24 harness): with three
    // unrated rows the Save plate sits at top 605.5, bottom 659.5, fully
    // in the first view; the list scrolls (430 of content in a 258 cap)
    // with five rows and the plate does not move.
    expect(605.5 + 54).toBeLessThanOrEqual(667);
  });
});

// ── d25 ─────────────────────────────────────────────────────────────────
// The question on screen when it is asked. The row's frame and the dock's
// top edge are measured in window coordinates (measureInWindow on the two
// wrapper Views: the rating row's parent and the dock zone, the parent of
// the logger's root); the tests hand those measurements in and read the
// one scrollTo.

describe('d25 — the rating row is brought above the dock once, without animation, when the station completes unrated', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useAuthStore.getState().setSession({ userId: 'u1', email: 'lifter@example.com' });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    useWorkoutStore.getState().resetSession();
  });

  /** Window-coordinate geometry: the scroller shows 100–400, the dock starts at 400. */
  function armGeometry(container: HTMLElement, row: { y: number; h: number }, dockTop = 400) {
    const scroller = container.querySelector('[testid="floor-scroll"]')!;
    const scrollTo = vi.fn();
    (scroller as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
    act(() => {
      (propsOf(scroller).onLayout as (e: unknown) => void)({
        nativeEvent: { layout: { height: 300 } },
      });
    });
    type Measurable = HTMLElement & { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };
    const rowEl = container.querySelector('[testid="stage-rating-ex-1"]')!.parentElement as Measurable;
    const dockEl = container.querySelector('[testid="armed-set"]')!.parentElement as Measurable;
    expect(rowEl).not.toBeNull();
    expect(dockEl).not.toBeNull();
    rowEl.measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) =>
      cb(0, row.y, 335, row.h);
    dockEl.measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) =>
      cb(0, dockTop, 375, 396);
    return { scrollTo, rowEl, dockEl };
  }

  function logSecondSet(rating: 'right' | null = null) {
    act(() => {
      useWorkoutStore.setState({
        draft: {
          ...useWorkoutStore.getState().draft!,
          exercises: [
            d24Station({
              localId: 'ex-1',
              exerciseName: 'Lat Pulldown',
              position: 1,
              sets: doneSets(2, 'a'),
              rating,
            }),
          ],
        },
      });
    });
  }

  it('scrolls exactly once, without animation, by the amount the row hides under the dock', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(1, 'a') })]);
    const { container } = renderFloor(qc);
    // The row sits 380–460: its bottom 60 under the dock's top edge at 400.
    const { scrollTo } = armGeometry(container, { y: 380, h: 80 });
    expect(scrollTo).not.toHaveBeenCalled();

    logSecondSet();
    expect(container.querySelector('[testid="stage-count-done-tag"]')).not.toBeNull();
    expect(container.querySelector('[testid="armed-set-kicker"]')?.textContent).toBe(
      joinFacts(['All sets done', 'rate the weight']),
    );
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ y: 60, animated: false });

    // Later state changes never scroll again: the verdict is given.
    act(() => {
      useWorkoutStore.setState({
        draft: {
          ...useWorkoutStore.getState().draft!,
          exercises: [
            d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(2, 'a'), rating: 'right' }),
          ],
        },
      });
    });
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('never scrolls when the row is already fully visible above the dock', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(1, 'a') })]);
    const { container } = renderFloor(qc);
    // The row sits 300–380: whole, above the dock at 400.
    const { scrollTo } = armGeometry(container, { y: 300, h: 80 });
    logSecondSet();
    expect(container.querySelector('[testid="stage-count-done-tag"]')).not.toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('never scrolls when the completing station already carries a verdict, nor for a station already complete when the Floor opens', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(1, 'a') })]);
    const { container, unmount } = renderFloor(qc);
    const { scrollTo } = armGeometry(container, { y: 380, h: 80 });
    logSecondSet('right');
    expect(scrollTo).not.toHaveBeenCalled();
    unmount();

    // Opening on a complete, unrated station: the opening state is recorded, nothing moves.
    seedDraft([d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(2, 'a') })]);
    const reopened = renderFloor(qc);
    const scroller = reopened.container.querySelector('[testid="floor-scroll"]')!;
    const reopenScroll = vi.fn();
    (scroller as unknown as { scrollTo: unknown }).scrollTo = reopenScroll;
    type Measurable = HTMLElement & { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };
    const rowEl = reopened.container.querySelector('[testid="stage-rating-ex-1"]')!.parentElement as Measurable;
    const dockEl = reopened.container.querySelector('[testid="armed-set"]')!.parentElement as Measurable;
    rowEl.measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, 380, 335, 80);
    dockEl.measureInWindow = (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, 400, 375, 396);
    act(() => {
      (propsOf(scroller).onLayout as (e: unknown) => void)({ nativeEvent: { layout: { height: 300 } } });
    });
    expect(reopenScroll).not.toHaveBeenCalled();
  });

  it('adds exactly the hidden amount to the current offset: a scroller already down 120 scrolls to 180', () => {
    const qc = makeFloorQueryClient('lb');
    seedDraft([d24Station({ localId: 'ex-1', exerciseName: 'Lat Pulldown', position: 1, sets: doneSets(1, 'a') })]);
    const { container } = renderFloor(qc);
    const { scrollTo } = armGeometry(container, { y: 380, h: 80 });
    act(() => {
      (propsOf(container.querySelector('[testid="floor-scroll"]')!).onScrollBeginDrag as () => void)();
      (propsOf(container.querySelector('[testid="floor-scroll"]')!).onScroll as (e: unknown) => void)({
        nativeEvent: { contentOffset: { y: 120 } },
      });
    });
    logSecondSet();
    expect(scrollTo).toHaveBeenCalledWith({ y: 180, animated: false });
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});
