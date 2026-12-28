// __tests__/components/VerdictRow.test.tsx
// Tests for VerdictRow and Floor's Next time verdict projection:
// - question vs ruled Next time line vs fallback sentence (weight & bodyweight)
// - 60px three-cell segment geometry, red selection state, testIDs, callbacks
// - projected figure and reason after Too light, Too heavy (lb & kg), Just right
// - no-second-ladder parity with derivePlanWithCurrentBlock + buildStationCopy
// - accessibility label, colours, hairline rule, single-line baseline layout

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ThemeProvider, ToastProvider } from '../../context';
import { Floor } from '../../components/composed';
import { VerdictRow } from '../../components/composed/VerdictRow';
import { theme } from '../../constants';
import { queryKeys } from '../../lib/react-query';
import {
  COPY_MULTIPLY,
  COPY_RANGE_DASH,
  applyDeloadToPlan,
  buildStationCopy,
  derivePlanWithCurrentBlock,
  type PlanSession,
} from '../../services';
import {
  useAuthStore,
  useDeloadStore,
  useProgramOverrideStore,
  useRestStore,
  useWorkoutStore,
  type DraftExercise,
} from '../../stores';
import {
  FACT_JOIN,
  fromDisplayWeight,
  roundDisplayWeight,
  toDisplayWeight,
  weightStep,
} from '../../utils';
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

const X = COPY_MULTIPLY;
const R = COPY_RANGE_DASH;
const NOW_MS = Date.parse('2026-12-13T12:00:00.000Z');
const TWO_DAYS_AGO = '2026-12-11T12:00:00.000Z';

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

function makeFloorQueryClient(opts: {
  weightUnit?: WeightUnit;
  history?: SessionWithDetails[];
}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.profile.current(), makeProfile(opts.weightUnit ?? 'lb'));
  qc.setQueryData(queryKeys.workouts.history(), opts.history ?? []);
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

function expectedNextCopy(args: {
  history: ReadonlyArray<PlanSession>;
  exerciseName: string;
  setupLabel: string | null;
  loadBasis: 'total' | 'per-side';
  originRange: readonly [number, number];
  rating: 'light' | 'right' | 'heavy';
  sets: ReadonlyArray<{ weight: number | null; reps: number | null }>;
  unit: WeightUnit;
  targetSets: number | null;
  deload?: boolean;
}) {
  const stepKg = fromDisplayWeight(weightStep(args.unit), args.unit);
  const deload = args.deload ?? false;
  const raw = derivePlanWithCurrentBlock({
    sessions: args.history,
    currentBlock: {
      exerciseName: args.exerciseName,
      setupLabel: args.setupLabel,
      loadBasis: args.loadBasis,
      rating: args.rating,
      sets: args.sets,
    },
    exerciseName: args.exerciseName,
    setupLabel: args.setupLabel,
    loadBasis: args.loadBasis,
    originRange: args.originRange,
    stepKg,
    deload,
  });
  const plan = applyDeloadToPlan(raw, args.originRange, deload);
  const fmt = (kg: number | null) =>
    kg == null ? null : String(roundDisplayWeight(toDisplayWeight(kg, args.unit)));
  return buildStationCopy({
    setupLabel: args.setupLabel,
    last: plan.last
      ? {
          weightDisplay: fmt(plan.last.weightKg) ?? '-',
          reps: plan.last.reps,
          range: plan.last.range,
          rating: plan.last.rating,
          at: plan.last.at,
        }
      : null,
    today: {
      weightDisplay: fmt(plan.today.weightKg),
      range: plan.today.range,
      reason: plan.today.reason,
      prevRange: plan.today.prevRange,
    },
    stepDisplay: String(weightStep(args.unit)),
    unit: args.unit,
    targetSets: args.targetSets,
    loadBasis: args.loadBasis,
    nowMs: NOW_MS,
  });
}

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

describe('VerdictRow', () => {
  it('Q32 - a stall nudge replaces Holding (and the Same as last time sentence) on Just right only; other verdicts are as before', () => {
    const holding = buildStationCopy({
      setupLabel: null,
      last: null,
      today: { weightDisplay: '130', range: [8, 10], reason: 'holding', prevRange: null },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
    });
    const nudge = `10${R}12 at 130 lb${FACT_JOIN}REPS UP`;
    const { container, rerender } = render(
      <Wrap>
        <VerdictRow rating="right" nextCopy={null} nudge={nudge} onRate={() => {}} />
      </Wrap>,
    );
    expect(container.querySelector('[testid="stage-next-time"]')?.textContent).toBe(nudge);
    expect(container.querySelector('[testid="stage-rating-next"]')?.getAttribute('accessibilitylabel')).toBe(
      `Next time: ${nudge}`,
    );
    rerender(
      <Wrap>
        <VerdictRow rating="right" nextCopy={holding} nudge={nudge} onRate={() => {}} />
      </Wrap>,
    );
    expect(container.querySelector('[testid="stage-next-time"]')?.textContent).toBe(nudge);
    rerender(
      <Wrap>
        <VerdictRow rating="heavy" nextCopy={null} nudge={nudge} onRate={() => {}} />
      </Wrap>,
    );
    expect(container.querySelector('[testid="stage-next-time"]')).toBeNull();
    expect(container.querySelector('[testid="stage-rating-next"]')?.textContent).toBe('Noted. The weight drops next time.');
  });

  it('renders the weight question and 60px three-cell segment before a verdict', () => {
    const onRate = vi.fn();
    const { container, getByText, queryByText } = render(
      <Wrap>
        <VerdictRow rating={null} onRate={onRate} testID="stage-rating-ex1" />
      </Wrap>,
    );

    expect(container.querySelector('[testid="stage-rating-ex1"]')).not.toBeNull();
    const question = getByText('How did the weight feel?');
    expect(flattenedStyle(question).fontSize).toBe(theme.typography.mobileEyebrow.fontSize);
    expect(flattenedStyle(question).color).toBe(theme.colors.light.textMuted);
    expect(container.querySelector('[testid="stage-rating-next"]')).toBeNull();
    expect(queryByText(/Noted\./)).toBeNull();

    const heavy = container.querySelector('[testid="stage-rating-heavy"]') as HTMLElement;
    const right = container.querySelector('[testid="stage-rating-right"]') as HTMLElement;
    const light = container.querySelector('[testid="stage-rating-light"]') as HTMLElement;

    expect(heavy.getAttribute('accessibilitylabel')).toBe('Rate the weight: Too heavy');
    expect(right.getAttribute('accessibilitylabel')).toBe('Rate the weight: Just right');
    expect(light.getAttribute('accessibilitylabel')).toBe('Rate the weight: Too light');

    for (const cell of [heavy, right, light]) {
      expect(flattenedStyle(cell).height).toBe(60);
      expect(flattenedStyle(cell).backgroundColor).toBe('transparent');
    }
    expect(flattenedStyle(right).borderLeftWidth).toBe(1);
    expect(flattenedStyle(light).borderLeftWidth).toBe(1);

    expect(flattenedStyle(getByText('\u2212')).fontSize).toBe(22);
    expect(flattenedStyle(getByText('Too heavy')).fontSize).toBe(11);
    expect(getByText('Just right')).toBeTruthy();
    expect(getByText('Too light')).toBeTruthy();

    fireEvent.click(heavy);
    fireEvent.click(right);
    fireEvent.click(light);
    expect(onRate).toHaveBeenNthCalledWith(1, 'heavy');
    expect(onRate).toHaveBeenNthCalledWith(2, 'right');
    expect(onRate).toHaveBeenNthCalledWith(3, 'light');
  });

  // d24 — the question in body type when the station is complete and the
  // verdict is the one thing left; the row is exactly as before otherwise.
  it('d24 — complete and unrated: the label gives way to the body-type statement "2 of 2 sets done. How did the weight feel?" in ink', () => {
    const onRate = vi.fn();
    const { container, getByText, queryByText } = render(
      <Wrap>
        <VerdictRow
          rating={null}
          complete
          plannedSets={2}
          onRate={onRate}
          testID="stage-rating-ex1"
        />
      </Wrap>,
    );

    const statement = container.querySelector('[testid="stage-rating-ex1-done-question"]');
    expect(statement).not.toBeNull();
    expect(statement?.textContent).toBe('2 of 2 sets done. How did the weight feel?');
    // Body style: 15px, weight 600, ink — a sentence, not a label.
    const style = flattenedStyle(statement);
    expect(style.fontSize).toBe(15);
    expect(style.fontWeight).toBe('600');
    expect(style.color).toBe(theme.colors.light.text);
    expect(style.textTransform).toBeUndefined();
    // The label question is gone; the three cells are unchanged.
    expect(queryByText('How did the weight feel?')).toBeNull();
    expect(container.querySelector('[testid="stage-rating-next"]')).toBeNull();
    for (const id of ['heavy', 'right', 'light']) {
      const cell = container.querySelector(`[testid="stage-rating-${id}"]`) as HTMLElement;
      expect(flattenedStyle(cell).height).toBe(60);
      expect(flattenedStyle(cell).backgroundColor).toBe('transparent');
      expect(cell.getAttribute('accessibilitylabel')).toBe(`Rate the weight: ${id === 'heavy' ? 'Too heavy' : id === 'right' ? 'Just right' : 'Too light'}`);
    }
    fireEvent.click(container.querySelector('[testid="stage-rating-light"]')!);
    expect(onRate).toHaveBeenCalledWith('light');
  });

  it('d24 — complete and unrated on a bodyweight station: "... How did the set feel?"', () => {
    const { container } = render(
      <Wrap>
        <VerdictRow rating={null} bodyweight complete plannedSets={3} onRate={() => {}} testID="stage-rating-bw" />
      </Wrap>,
    );
    expect(
      container.querySelector('[testid="stage-rating-bw-done-question"]')?.textContent,
    ).toBe('3 of 3 sets done. How did the set feel?');
  });

  it('d24 — the row is exactly as before when not complete, when rated, or when the plan count is missing', () => {
    // Not complete: the muted label question, no statement.
    const notComplete = render(
      <Wrap>
        <VerdictRow rating={null} plannedSets={3} onRate={() => {}} testID="nc" />
      </Wrap>,
    );
    expect(notComplete.container.querySelector('[testid="nc-done-question"]')).toBeNull();
    expect(notComplete.getByText('How did the weight feel?')).toBeTruthy();
    notComplete.unmount();

    // Complete but rated: the consequence copy, no statement.
    const rated = render(
      <Wrap>
        <VerdictRow rating="right" complete plannedSets={3} onRate={() => {}} testID="r" />
      </Wrap>,
    );
    expect(rated.container.querySelector('[testid="r-done-question"]')).toBeNull();
    expect(rated.getByText('Noted. Same as last time.')).toBeTruthy();
    rated.unmount();

    // Complete but no planned count to state: falls back to the label.
    const noPlan = render(
      <Wrap>
        <VerdictRow rating={null} complete onRate={() => {}} testID="np" />
      </Wrap>,
    );
    expect(noPlan.container.querySelector('[testid="np-done-question"]')).toBeNull();
    expect(noPlan.getByText('How did the weight feel?')).toBeTruthy();
  });

  it('d24 — compact mode: no question line, no Next time line, 44px cells, same three Pressables and callbacks', () => {
    const onRate = vi.fn();
    const { container, queryByText } = render(
      <Wrap>
        <VerdictRow rating={null} compact complete plannedSets={2} onRate={onRate} testID="fx" />
      </Wrap>,
    );

    expect(container.querySelector('[testid="fx-done-question"]')).toBeNull();
    expect(queryByText('How did the weight feel?')).toBeNull();
    expect(container.querySelector('[testid="stage-rating-next"]')).toBeNull();
    for (const id of ['heavy', 'right', 'light']) {
      const cell = container.querySelector(`[testid="stage-rating-${id}"]`) as HTMLElement;
      expect(flattenedStyle(cell).height).toBe(44);
      expect(cell.getAttribute('accessibilitylabel')).toBeTruthy();
    }
    fireEvent.click(container.querySelector('[testid="stage-rating-right"]')!);
    expect(onRate).toHaveBeenCalledWith('right');

    // Compact with a rating: still no Next time line, the chosen cell red.
    const rated = render(
      <Wrap>
        <VerdictRow rating="heavy" compact nextCopy={{ todayFigure: '100', todayReason: 'Weight down', todayChanged: true }} onRate={() => {}} testID="fr" />
      </Wrap>,
    );
    expect(rated.container.querySelector('[testid="stage-rating-next"]')).toBeNull();
    expect(rated.queryByText('Noted.')).toBeNull();
    expect(flattenedStyle(rated.container.querySelector('[testid="stage-rating-heavy"]')).backgroundColor).toBe(theme.colors.light.brand);
  });

  it('replaces the question with consequence copy and highlights the chosen cell in brand red', () => {
    const cases = [
      { rating: 'light' as const, copy: 'Noted. The reps climb next time.' },
      { rating: 'heavy' as const, copy: 'Noted. The weight drops next time.' },
      { rating: 'right' as const, copy: 'Noted. Same as last time.' },
    ];

    for (const c of cases) {
      const { container, queryByText, unmount } = render(
        <Wrap>
          <VerdictRow rating={c.rating} onRate={() => {}} testID="stage-rating-ex1" />
        </Wrap>,
      );

      expect(queryByText('How did the weight feel?')).toBeNull();
      const next = container.querySelector('[testid="stage-rating-next"]');
      expect(next?.textContent).toBe(c.copy);
      expect(flattenedStyle(next).fontSize).toBe(14);
      expect(flattenedStyle(next).fontWeight).toBe('600');
      expect(flattenedStyle(next).color).toBe(theme.colors.light.textSecondary);

      const chosen = container.querySelector(`[testid="stage-rating-${c.rating}"]`);
      expect(flattenedStyle(chosen).backgroundColor).toBe(theme.colors.light.brand);
      expect(flattenedStyle(chosen?.querySelector('text') ?? null).color).toBe(
        theme.colors.light.textOnBrand,
      );
      unmount();
    }
  });

  it('uses bodyweight copy for the question and heavy consequence', () => {
    const { getByText, rerender, container } = render(
      <Wrap>
        <VerdictRow rating={null} bodyweight onRate={() => {}} />
      </Wrap>,
    );
    expect(getByText('How did the set feel?')).toBeTruthy();

    rerender(
      <Wrap>
        <VerdictRow rating="heavy" bodyweight onRate={() => {}} />
      </Wrap>,
    );
    expect(container.querySelector('[testid="stage-rating-next"]')?.textContent).toBe(
      'Noted. One rep fewer next time.',
    );
  });

  it('shows the question and no Next time line before a rating even when nextCopy is supplied', () => {
    const projected = buildStationCopy({
      setupLabel: 'dual pulley',
      last: null,
      today: {
        weightDisplay: '300',
        range: [12, 15],
        reason: 'reps_climbed',
        prevRange: [10, 12],
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
    });

    const { container, getByText } = render(
      <Wrap>
        <VerdictRow
          rating={null}
          nextCopy={projected}
          onRate={() => {}}
          testID="stage-rating-ex1"
        />
      </Wrap>,
    );

    expect(getByText('How did the weight feel?')).toBeTruthy();
    expect(container.querySelector('[testid="stage-rating-next"]')).toBeNull();
    expect(container.querySelector('[testid="stage-rating-next-figure"]')).toBeNull();
    expect(container.querySelector('[testid="stage-rating-next-reason"]')).toBeNull();
  });

  it('renders the ruled Next time line after Too light with figure, Reps climb in red, and accessibility label', () => {
    const projected = buildStationCopy({
      setupLabel: 'dual pulley',
      last: null,
      today: {
        weightDisplay: '300',
        range: [12, 15],
        reason: 'reps_climbed',
        prevRange: [10, 12],
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
    });

    const { container, getByText, queryByText } = render(
      <Wrap>
        <VerdictRow
          rating="light"
          nextCopy={projected}
          onRate={() => {}}
          testID="stage-rating-ex1"
        />
      </Wrap>,
    );

    expect(queryByText('Noted. The reps climb next time.')).toBeNull();

    const line = container.querySelector('[testid="stage-rating-next"]');
    const fig = container.querySelector('[testid="stage-rating-next-figure"]');
    const reason = container.querySelector('[testid="stage-rating-next-reason"]');
    const label = getByText('Next');

    expect(line).not.toBeNull();
    expect(line?.getAttribute('accessibilitylabel')).toBe(
      `Next time: 300 ${X} 12${R}15, reps climb`,
    );
    expect(flattenedStyle(line).borderTopWidth).toBe(1);
    expect(flattenedStyle(line).borderTopColor).toBe(theme.colors.light.border);
    expect(flattenedStyle(line).alignItems).toBe('baseline');

    expect(flattenedStyle(label).fontSize).toBe(theme.typography.mobileEyebrow.fontSize);
    expect(flattenedStyle(label).textTransform).toBe('uppercase');
    expect(flattenedStyle(label).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(label).flexShrink).toBe(0);

    expect(fig?.textContent).toBe(`300 ${X} 12${R}15`);
    expect(flattenedStyle(fig).fontSize).toBe(theme.typography.mobileFigure.fontSize);
    expect(flattenedStyle(fig).fontVariant).toEqual(['tabular-nums']);
    expect(flattenedStyle(fig).color).toBe(theme.colors.light.text);

    expect(reason?.textContent).toBe('Reps climb');
    expect(flattenedStyle(reason).fontSize).toBe(theme.typography.mobileMeta.fontSize);
    expect(flattenedStyle(reason).color).toBe(theme.colors.light.brandText);
  });

  it('renders Holding in secondary ink after Just right and Weight down with unit in red after Too heavy', () => {
    const holding = buildStationCopy({
      setupLabel: 'dual pulley',
      last: null,
      today: {
        weightDisplay: '300',
        range: [10, 12],
        reason: 'holding',
        prevRange: null,
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
    });

    const { container, rerender } = render(
      <Wrap>
        <VerdictRow rating="right" nextCopy={holding} onRate={() => {}} />
      </Wrap>,
    );

    const holdLine = container.querySelector('[testid="stage-rating-next"]');
    expect(holdLine?.getAttribute('accessibilitylabel')).toBe(
      `Next time: 300 ${X} 10${R}12, holding`,
    );
    expect(container.querySelector('[testid="stage-rating-next-figure"]')?.textContent).toBe(
      `300 ${X} 10${R}12`,
    );
    const holdReason = container.querySelector('[testid="stage-rating-next-reason"]');
    expect(holdReason?.textContent).toBe('Holding');
    expect(flattenedStyle(holdReason).color).toBe(theme.colors.light.textSecondary);

    const heavy = buildStationCopy({
      setupLabel: 'dual pulley',
      last: null,
      today: {
        weightDisplay: '295',
        range: [8, 10],
        reason: 'weight_down',
        prevRange: null,
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
    });

    rerender(
      <Wrap>
        <VerdictRow rating="heavy" nextCopy={heavy} onRate={() => {}} />
      </Wrap>,
    );

    const heavyLine = container.querySelector('[testid="stage-rating-next"]');
    expect(heavyLine?.getAttribute('accessibilitylabel')).toBe(
      `Next time: 295 ${X} 8${R}10, weight down 5 lb`,
    );
    expect(container.querySelector('[testid="stage-rating-next-figure"]')?.textContent).toBe(
      `295 ${X} 8${R}10`,
    );
    const heavyReason = container.querySelector('[testid="stage-rating-next-reason"]');
    expect(heavyReason?.textContent).toBe('Weight down 5 lb');
    expect(flattenedStyle(heavyReason).color).toBe(theme.colors.light.brandText);
  });

  it('prints a bodyweight figure without a weight on the Next time line', () => {
    const bwNext = buildStationCopy({
      setupLabel: null,
      last: null,
      today: {
        weightDisplay: '0',
        range: [10, 12],
        reason: 'reps_climbed',
        prevRange: [8, 10],
      },
      stepDisplay: '5',
      unit: 'lb',
      targetSets: 3,
      loadBasis: 'total',
      nowMs: NOW_MS,
    });

    const { container } = render(
      <Wrap>
        <VerdictRow rating="light" bodyweight nextCopy={bwNext} onRate={() => {}} />
      </Wrap>,
    );

    expect(container.querySelector('[testid="stage-rating-next-figure"]')?.textContent).toBe(
      `${X} 10${R}12`,
    );
    expect(container.querySelector('[testid="stage-rating-next-reason"]')?.textContent).toBe(
      'Reps climb',
    );
    expect(
      container.querySelector('[testid="stage-rating-next"]')?.getAttribute('accessibilitylabel'),
    ).toBe(`Next time: ${X} 10${R}12, reps climb`);
  });
});

describe('Floor verdict Next time projection (no second ladder)', () => {
  beforeEach(() => {
    useAuthStore.getState().setSession({
      userId: 'u1',
      email: 'lifter@example.com',
    });
    useDeloadStore.setState({ active: false });
    useProgramOverrideStore.setState({ overrides: {} });
    useRestStore.setState({ endsAt: null });
  });

  afterEach(() => {
    useWorkoutStore.getState().resetSession();
  });

  it('Q32 - two sessions at the same weight rated right at the high end print the stall line under Today, and Just right takes the REPS UP nudge on the Next time line', () => {
    const weightKg = fromDisplayWeight(130, 'lb');
    const session = (n: number, startedAt: string): SessionWithDetails => ({
      id: `sess-${n}`,
      userId: 'u1',
      startedAt,
      note: null,
      splitDay: 1,
      cardio: [],
      exercises: [
        {
          id: `le-${n}`,
          sessionId: `sess-${n}`,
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
    });
    const qc = makeFloorQueryClient({
      weightUnit: 'lb',
      history: [session(1, TWO_DAYS_AGO), session(2, '2026-12-12T12:00:00.000Z')],
    });
    seedDraft([
      {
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
        sets: [{ localId: 's-1', position: 1, weight: weightKg, reps: 10, note: null }],
      },
    ]);
    const { container } = renderFloor(qc);
    expect(container.querySelector('[testid="stage-stall-line"]')?.textContent).toBe(
      `2nd session at 130 ${X} 8${R}10`,
    );
    // Q34 - nothing rated yet: the ruled Next time line on the station is
    // the nudge, before any set is rated (one line, not two).
    expect(container.querySelector('[testid="stage-next-time"]')?.textContent).toBe(
      `130 lb ${X} 10${R}12${FACT_JOIN}reps up`,
    );
    expect(container.querySelectorAll('[testid="stage-next-time"]')).toHaveLength(1);
    // Just right: the station's line steps aside, the VerdictRow carries it.
    fireEvent.click(container.querySelector('[testid="stage-rating-right"]')!);
    expect(container.querySelector('[testid="stage-next-time"]')?.textContent).toBe(
      `130 lb ${X} 10${R}12${FACT_JOIN}reps up`,
    );
    expect(container.querySelectorAll('[testid="stage-next-time"]')).toHaveLength(1);
    expect(container.querySelector('[testid="stage-rating-next-figure"]')).toBeNull();
    // Q34 - Too light: today's words (Reps climb) on the VerdictRow, the
    // station's line gone.
    fireEvent.click(container.querySelector('[testid="stage-rating-light"]')!);
    expect(container.querySelectorAll('[testid="stage-next-time"]')).toHaveLength(0);
    expect(container.querySelector('[testid="stage-rating-next-figure"]')).not.toBeNull();
  });

  it('Q34 - stalled, nothing rated, no set logged: the station prints the nudge on its ruled Next time line', () => {
    const weightKg = fromDisplayWeight(130, 'lb');
    const session = (n: number): SessionWithDetails => ({
      id: `sess-${n}`,
      userId: 'u1',
      startedAt: '2026-12-12T12:00:00.000Z',
      note: null,
      splitDay: 1,
      cardio: [],
      exercises: [
        {
          id: `le-${n}`,
          sessionId: `sess-${n}`,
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
    });
    const qc = makeFloorQueryClient({ weightUnit: 'lb', history: [session(1), session(2)] });
    seedDraft([
      {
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
      },
    ]);
    const { container } = renderFloor(qc);
    expect(container.querySelector('[testid="stage-rating-ex-1"]')).toBeNull();
    expect(container.querySelector('[testid="stage-stall-line"]')?.textContent).toBe(
      `2nd session at 130 ${X} 8${R}10`,
    );
    expect(container.querySelector('[testid="stage-next-time"]')?.textContent).toBe(
      `130 lb ${X} 10${R}12${FACT_JOIN}reps up`,
    );
  });

  it('before a rating shows the question and no Next time line on Floor', () => {
    const qc = makeFloorQueryClient({ weightUnit: 'lb', history: [] });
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
        sets: [
          {
            localId: 's-1',
            position: 1,
            weight: fromDisplayWeight(300, 'lb'),
            reps: 10,
            note: null,
          },
        ],
      },
    ]);

    const { container, getByText } = renderFloor(qc);
    expect(getByText('How did the weight feel?')).toBeTruthy();
    expect(container.querySelector('[testid="stage-rating-next"]')).toBeNull();
  });

  it('after Too light carries the projected figure, Reps climb, accessibility label, and matches derivePlanWithCurrentBlock + buildStationCopy verbatim', () => {
    const priorWeightKg = fromDisplayWeight(300, 'lb');
    const history: SessionWithDetails[] = [
      {
        id: 'sess-1',
        userId: 'u1',
        startedAt: TWO_DAYS_AGO,
        note: null,
        splitDay: 1,
        cardio: [],
        exercises: [
          {
            id: 'le-1',
            sessionId: 'sess-1',
            exerciseId: 'cat-1',
            exerciseName: 'Lat Pulldown',
            position: 1,
            tags: [],
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            loadUnit: null,
            eachSide: null,
            note: null,
            rating: 'light',
            sets: [
              {
                id: 'ls-1',
                loggedExerciseId: 'le-1',
                position: 1,
                reps: 10,
                weight: priorWeightKg,
                note: null,
              },
            ],
          },
        ],
      },
    ];
    const qc = makeFloorQueryClient({ weightUnit: 'lb', history });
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
        sets: [
          {
            localId: 's-1',
            position: 1,
            weight: priorWeightKg,
            reps: 12,
            note: null,
          },
        ],
      },
    ]);

    const { container } = renderFloor(qc);
    fireEvent.click(container.querySelector('[testid="stage-rating-light"]')!);

    const expected = expectedNextCopy({
      history,
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      rating: 'light',
      sets: [{ weight: priorWeightKg, reps: 12 }],
      unit: 'lb',
      targetSets: 3,
    });

    const line = container.querySelector('[testid="stage-rating-next"]');
    const fig = container.querySelector('[testid="stage-rating-next-figure"]');
    const reason = container.querySelector('[testid="stage-rating-next-reason"]');

    expect(expected.todayFigure).toBe(`300 ${X} 12${R}15`);
    expect(expected.todayReason).toBe('Reps climb');
    expect(fig?.textContent).toBe(expected.todayFigure);
    expect(reason?.textContent).toBe(expected.todayReason);
    expect(flattenedStyle(reason).color).toBe(theme.colors.light.brandText);
    expect(line?.getAttribute('accessibilitylabel')).toBe(
      `Next time: ${expected.todayFigure}, ${expected.todayReason.toLowerCase()}`,
    );
  });

  it('after Too heavy carries the figure one step down and Weight down with the lifter unit (lb and kg)', () => {
    const lbWeightKg = fromDisplayWeight(300, 'lb');
    const qcLb = makeFloorQueryClient({ weightUnit: 'lb', history: [] });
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
        sets: [
          {
            localId: 's-1',
            position: 1,
            weight: lbWeightKg,
            reps: 8,
            note: null,
          },
        ],
      },
    ]);

    const { container, unmount } = renderFloor(qcLb);
    fireEvent.click(container.querySelector('[testid="stage-rating-heavy"]')!);

    const expectedLb = expectedNextCopy({
      history: [],
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      rating: 'heavy',
      sets: [{ weight: lbWeightKg, reps: 8 }],
      unit: 'lb',
      targetSets: 3,
    });

    expect(container.querySelector('[testid="stage-rating-next-figure"]')?.textContent).toBe(
      `295 ${X} 8${R}10`,
    );
    expect(container.querySelector('[testid="stage-rating-next-figure"]')?.textContent).toBe(
      expectedLb.todayFigure,
    );
    expect(container.querySelector('[testid="stage-rating-next-reason"]')?.textContent).toBe(
      'Weight down 5 lb',
    );
    expect(
      container.querySelector('[testid="stage-rating-next"]')?.getAttribute('accessibilitylabel'),
    ).toBe(`Next time: 295 ${X} 8${R}10, weight down 5 lb`);
    unmount();

    const kgWeight = 100;
    const qcKg = makeFloorQueryClient({ weightUnit: 'kg', history: [] });
    seedDraft([
      {
        localId: 'ex-2',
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
        rating: 'heavy',
        sets: [
          {
            localId: 's-2',
            position: 1,
            weight: kgWeight,
            reps: 8,
            note: null,
          },
        ],
      },
    ]);

    const { container: kgContainer } = renderFloor(qcKg);
    expect(kgContainer.querySelector('[testid="stage-rating-next-figure"]')?.textContent).toBe(
      `97.5 ${X} 8${R}10`,
    );
    expect(kgContainer.querySelector('[testid="stage-rating-next-reason"]')?.textContent).toBe(
      'Weight down 2.5 kg',
    );
  });

  it('after Just right carries the held figure and Holding in secondary ink matching derivePlanWithCurrentBlock + buildStationCopy', () => {
    const priorWeightKg = fromDisplayWeight(300, 'lb');
    const history: SessionWithDetails[] = [
      {
        id: 'sess-1',
        userId: 'u1',
        startedAt: TWO_DAYS_AGO,
        note: null,
        splitDay: 1,
        cardio: [],
        exercises: [
          {
            id: 'le-1',
            sessionId: 'sess-1',
            exerciseId: 'cat-1',
            exerciseName: 'Lat Pulldown',
            position: 1,
            tags: [],
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            loadUnit: null,
            eachSide: null,
            note: null,
            rating: 'light',
            sets: [
              {
                id: 'ls-1',
                loggedExerciseId: 'le-1',
                position: 1,
                reps: 10,
                weight: priorWeightKg,
                note: null,
              },
            ],
          },
        ],
      },
    ];
    const qc = makeFloorQueryClient({ weightUnit: 'lb', history });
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
        sets: [
          {
            localId: 's-1',
            position: 1,
            weight: priorWeightKg,
            reps: 11,
            note: null,
          },
        ],
      },
    ]);

    const { container } = renderFloor(qc);
    fireEvent.click(container.querySelector('[testid="stage-rating-right"]')!);

    const expected = expectedNextCopy({
      history,
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      originRange: [8, 10],
      rating: 'right',
      sets: [{ weight: priorWeightKg, reps: 11 }],
      unit: 'lb',
      targetSets: 3,
    });

    expect(expected.todayFigure).toBe(`300 ${X} 10${R}12`);
    expect(expected.todayReason).toBe('Holding');
    expect(container.querySelector('[testid="stage-rating-next-figure"]')?.textContent).toBe(
      expected.todayFigure,
    );
    const reason = container.querySelector('[testid="stage-rating-next-reason"]');
    expect(reason?.textContent).toBe('Holding');
    expect(flattenedStyle(reason).color).toBe(theme.colors.light.textSecondary);
    expect(
      container.querySelector('[testid="stage-rating-next"]')?.getAttribute('accessibilitylabel'),
    ).toBe(`Next time: 300 ${X} 10${R}12, holding`);
  });

  it('with no filled set falls back to the plain-word sentence on Floor', () => {
    const qc = makeFloorQueryClient({ weightUnit: 'lb', history: [] });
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
        rating: 'light',
        sets: [
          {
            localId: 's-1',
            position: 1,
            weight: null,
            reps: null,
            note: null,
          },
        ],
      },
    ]);

    const { container } = renderFloor(qc);
    const next = container.querySelector('[testid="stage-rating-next"]');
    expect(next?.textContent).toBe('Noted. The reps climb next time.');
    expect(container.querySelector('[testid="stage-rating-next-figure"]')).toBeNull();
    expect(container.querySelector('[testid="stage-rating-next-reason"]')).toBeNull();
  });

  it('prints a bodyweight station projection without weight on Floor', () => {
    const qc = makeFloorQueryClient({ weightUnit: 'lb', history: [] });
    seedDraft([
      {
        localId: 'ex-bw',
        exerciseSlug: 'pull-up',
        exerciseName: 'Pull-Up',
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
        sets: [
          {
            localId: 's-1',
            position: 1,
            weight: 0,
            reps: 10,
            note: null,
          },
        ],
      },
    ]);

    const { container } = renderFloor(qc);
    fireEvent.click(container.querySelector('[testid="stage-rating-light"]')!);

    const expected = expectedNextCopy({
      history: [],
      exerciseName: 'Pull-Up',
      setupLabel: null,
      loadBasis: 'total',
      originRange: [8, 10],
      rating: 'light',
      sets: [{ weight: 0, reps: 10 }],
      unit: 'lb',
      targetSets: 3,
    });

    expect(expected.todayFigure).toBe(`${X} 10${R}12`);
    expect(container.querySelector('[testid="stage-rating-next-figure"]')?.textContent).toBe(
      expected.todayFigure,
    );
    expect(container.querySelector('[testid="stage-rating-next-reason"]')?.textContent).toBe(
      'Reps climb',
    );
  });
});
