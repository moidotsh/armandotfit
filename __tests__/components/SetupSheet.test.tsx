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
import { act, render, fireEvent, waitFor, type RenderResult } from '@testing-library/react';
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
  setupSidesLabels,
  SIDES_META_BOTH,
  SIDES_META_EACH,
} from '../../components/composed/SetupSheet';
import { joinSetupSentenceParts } from '../../components/composed';
import { SYSTEM_EXERCISES_BY_SLUG } from '../../shared/exercises';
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
  type TrackedLoadBasisResult,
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
    fireEvent.click(getByText('Use new setup'));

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

  // ── d23: total is the default for every lift; per hand is chosen here.
  // The segment's option reads "Per hand" (the stored value stays
  // 'per-side'). run 16: the section is HOW YOU COUNT IT and each cell
  // carries the result in the lifter's own figures under its label; the
  // static sentence is gone.

  function renderBasisSheet(
    modality: string,
    currentLoadBasis: 'total' | 'per-side',
    extra: {
      armedWeight?: number | null;
      setups?: ReturnType<typeof deriveSetupList>;
      unit?: 'lb' | 'kg';
      currentLoadUnit?: 'lb' | 'kg';
      currentEachSide?: boolean;
      sideWord?: 'each leg' | 'each arm' | 'each side';
    } = {},
    onChangeLoadUnit?: (unit: 'lb' | 'kg') => void,
    onChangeEachSide?: (eachSide: boolean) => void,
  ) {
    return render(
      <Wrap>
        <SetupSheet
          open
          onOpenChange={() => {}}
          exerciseName={modality === 'barbell' ? 'Incline Barbell Press' : 'Bulgarian Split Squat'}
          modality={modality}
          currentSetupLabel={null}
          currentLoadBasis={currentLoadBasis}
          armedWeight={extra.armedWeight ?? null}
          currentLoadUnit={extra.currentLoadUnit}
          note={null}
          setups={extra.setups ?? []}
          unit={extra.unit ?? 'lb'}
          nowMs={NOW_MS}
          onSelectSetup={() => {}}
          onChangeLoadBasis={() => {}}
          onChangeLoadUnit={onChangeLoadUnit}
          currentEachSide={extra.currentEachSide}
          sideWord={extra.sideWord}
          onChangeEachSide={onChangeEachSide}
          onChangeNote={() => {}}
          testID="sheet"
        />
      </Wrap>,
    );
  }

  function container_or(root: Element, tid: string): Element | null {
    return root.querySelector(`[testid="${tid}"]`) ?? document.querySelector(`[testid="${tid}"]`);
  }

  function reactProps(el: Element): Record<string, unknown> {
    const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
    return key ? ((el as unknown as Record<string, Record<string, unknown>>)[key] ?? {}) : {};
  }

  it('run 16 — the section reads HOW YOU COUNT IT, the cells keep Total and Per hand, and the static sentence is gone', () => {
    const editable = renderBasisSheet('dumbbell', 'total');
    expect(editable.container.querySelector('[testid="sheet-basis-eyebrow"]')?.textContent).toBe('HOW YOU COUNT IT');
    expect(editable.container.textContent).not.toContain('LOAD BASIS');
    expect(editable.container.querySelector('[testid="sheet-basis-total-label"]')?.textContent).toBe('Total');
    expect(editable.container.querySelector('[testid="sheet-basis-per-side-label"]')?.textContent).toBe('Per hand');
    expect(editable.container.querySelector('[testid="stage-setup-sheet-basis-hint"]')).toBeNull();
    expect(editable.container.textContent).not.toContain('Total: the weight you carry');

    // On a barbell the segment shows locked beside its note, word for word.
    const locked = renderBasisSheet('barbell', 'total');
    expect(locked.container.querySelector('[testid="sheet-basis-eyebrow"]')?.textContent).toBe('HOW YOU COUNT IT');
    expect(locked.container.textContent).toContain('Barbell exercises always log total weight.');
  });

  it('run 16 — the cells carry their figure lines: from the typed figure without history, from the setup\'s latest figure with history, omitted with neither; through the formatter in the lifter\'s unit', () => {
    // Neither history nor a typed figure: nothing is said, never a zero.
    const bare = renderBasisSheet('dumbbell', 'total');
    expect(bare.container.querySelector('[testid="sheet-basis-total-figure"]')).toBeNull();
    expect(bare.container.querySelector('[testid="sheet-basis-per-side-figure"]')).toBeNull();
    expect(bare.container.textContent).not.toContain('0 lb');
    bare.unmount();

    // From the typed figure: 28 per hand reads as 56 total.
    const typed = renderBasisSheet('dumbbell', 'per-side', { armedWeight: 28 });
    expect(typed.container.querySelector('[testid="sheet-basis-total-figure"]')?.textContent).toBe('you carry 56 lb');
    expect(typed.container.querySelector('[testid="sheet-basis-per-side-figure"]')?.textContent).toBe('28 lb in each, 56 lb total');
    // The figure line is the sheet's sub-line type (mobileMeta), under the label inside the cell.
    const figureStyle = flattenedStyle(typed.container.querySelector('[testid="sheet-basis-total-figure"]'));
    expect(figureStyle.fontSize).toBe(theme.typography.mobileMeta.fontSize);
    expect(figureStyle.lineHeight).toBe(theme.typography.mobileMeta.lineHeight);
    expect(typed.container.querySelector('[testid="sheet-basis-total"]')!.contains(
      typed.container.querySelector('[testid="sheet-basis-total-figure"]'),
    )).toBe(true);
    typed.unmount();

    // From the typed figure in kg: 25 kg total.
    const kg = renderBasisSheet('dumbbell', 'total', { armedWeight: 25, unit: 'kg' });
    expect(kg.container.querySelector('[testid="sheet-basis-total-figure"]')?.textContent).toBe('you carry 25 kg');
    expect(kg.container.querySelector('[testid="sheet-basis-per-side-figure"]')?.textContent).toBe('12.5 kg in each, 25 kg total');
    kg.unmount();

    // From history: the setup's latest figure wins over the typed one.
    const setups = deriveSetupList(
      [
        {
          startedAt: TWO_DAYS_AGO,
          exercises: [
            {
              exerciseName: 'Bulgarian Split Squat',
              setupLabel: null,
              loadBasis: 'per-side',
              rating: 'right',
              sets: [{ weight: fromDisplayWeight(30, 'lb'), reps: 10 }],
            },
          ],
        },
      ],
      'Bulgarian Split Squat',
    );
    const withHistory = renderBasisSheet('dumbbell', 'per-side', { armedWeight: 28, setups });
    expect(withHistory.container.querySelector('[testid="sheet-basis-total-figure"]')?.textContent).toBe('you carry 60 lb');
    expect(withHistory.container.querySelector('[testid="sheet-basis-per-side-figure"]')?.textContent).toBe('30 lb in each, 60 lb total');
  });

  it('run 18 — WHAT THE EQUIPMENT SAYS sits under HOW YOU COUNT IT with the station\'s unit selected and its meta line; never locked; one call with the unit on tap', () => {
    // Nothing passed (D4): the section shows with the lifter\'s unit selected.
    const own = renderBasisSheet('cable', 'total');
    expect(own.container.querySelector('[testid="sheet-unit-eyebrow"]')?.textContent).toBe('WHAT THE EQUIPMENT SAYS');
    expect(own.container.querySelector('[testid="sheet-unit-switch"]')?.getAttribute('accessibilityrole')).toBe('radiogroup');
    expect(own.container.querySelector('[testid="sheet-unit-switch"]')?.getAttribute('accessibilitylabel')).toBe('Equipment unit');
    expect(own.container.querySelector('[testid="sheet-unit-kg-label"]')?.textContent).toBe('kg');
    expect(own.container.querySelector('[testid="sheet-unit-lb-label"]')?.textContent).toBe('lb');
    expect(own.container.querySelector('[testid="sheet-unit-lb"]')?.getAttribute('accessibilitystate')).toContain('selected:true');
    expect(own.container.querySelector('[testid="sheet-unit-kg"]')?.getAttribute('accessibilitystate')).toContain('selected:false');
    expect(own.container.querySelector('[testid="sheet-unit-lb"]')?.getAttribute('accessibilitylabel')).toBe('Equipment unit lb, selected');
    expect(own.container.querySelector('[testid="sheet-unit-kg"]')?.getAttribute('accessibilitylabel')).toBe('Equipment unit kg');
    expect(own.container.querySelector('[testid="sheet-unit-kg"]')?.getAttribute('accessibilityrole')).toBe('button');
    expect(own.container.querySelector('[testid="sheet-unit-meta"]')?.textContent).toBe(
      'The number you type is the one printed on the equipment.',
    );
    // The meta line is the sheet\'s meta type (mobileMeta), in the muted ink.
    const metaStyle = flattenedStyle(own.container.querySelector('[testid="sheet-unit-meta"]'));
    expect(metaStyle.fontSize).toBe(theme.typography.mobileMeta.fontSize);
    expect(metaStyle.color).toBe(theme.colors.light.textMuted);
    // Directly under the basis segment: eyebrow, then the segment, then the meta line, then the note.
    const scroll = own.container.querySelector('[testid="sheet-scroll"]')!;
    const order = ['sheet-basis-switch', 'sheet-unit-eyebrow', 'sheet-unit-switch', 'sheet-unit-meta', 'sheet-note-input'].map((tid) => {
      const el = container_or(scroll, tid);
      expect(el).not.toBeNull();
      expect(scroll.contains(el)).toBe(true);
      return Array.from(scroll.querySelectorAll('*')).indexOf(el!);
    });
    for (let i = 1; i < order.length; i += 1) expect(order[i - 1]).toBeLessThan(order[i]);
    // The segment is the basis segment\'s own component and style: the kit\'s 48 track.
    expect(flattenedStyle(own.container.querySelector('[testid="sheet-unit-switch"]')).minHeight).toBe(48);
    expect(flattenedStyle(own.container.querySelector('[testid="sheet-unit-switch"]')).borderWidth).toBe(1);
    own.unmount();

    // A kilogram lifter on a pound setup: lb is selected, and the tap calls once with lb\'s sibling.
    const onChangeLoadUnit = vi.fn();
    const pound = renderBasisSheet('dumbbell', 'total', { unit: 'kg', currentLoadUnit: 'lb' }, onChangeLoadUnit);
    expect(pound.container.querySelector('[testid="sheet-unit-lb"]')?.getAttribute('accessibilitystate')).toContain('selected:true');
    expect(pound.container.querySelector('[testid="sheet-unit-kg"]')?.getAttribute('accessibilitystate')).toContain('selected:false');
    fireEvent.click(pound.container.querySelector('[testid="sheet-unit-kg"]')!);
    expect(onChangeLoadUnit).toHaveBeenCalledTimes(1);
    expect(onChangeLoadUnit).toHaveBeenCalledWith('kg');
    fireEvent.click(pound.container.querySelector('[testid="sheet-unit-lb"]')!);
    expect(onChangeLoadUnit).toHaveBeenCalledTimes(1);
    pound.unmount();

    // Never locked: the barbell locks the basis and not the unit.
    const barbell = renderBasisSheet('barbell', 'total', {}, onChangeLoadUnit);
    expect(barbell.container.querySelector('[testid="sheet-basis-per-side"]')?.hasAttribute('disabled')).toBe(true);
    expect(barbell.container.querySelector('[testid="sheet-unit-lb"]')?.hasAttribute('disabled')).toBe(false);
    expect(barbell.container.querySelector('[testid="sheet-unit-kg"]')?.hasAttribute('disabled')).toBe(false);
    fireEvent.click(barbell.container.querySelector('[testid="sheet-unit-kg"]')!);
    expect(onChangeLoadUnit).toHaveBeenLastCalledWith('kg');
  });

  it('run 18b - the figure lines speak the station unit: 28 typed per hand on a pound setup for a kilogram lifter is "you carry 56 lb" and "28 lb in each, 56 lb total"; the same lines from a setup whose latest figure is 28 lb; the control with both units equal is the run 16 line', () => {
    // From the typed figure, in the station unit: no kilogram figure anywhere.
    const pound = renderBasisSheet('dumbbell', 'per-side', { unit: 'kg', currentLoadUnit: 'lb', armedWeight: 28 });
    expect(pound.container.querySelector('[testid="sheet-basis-total-figure"]')?.textContent).toBe('you carry 56 lb');
    expect(pound.container.querySelector('[testid="sheet-basis-per-side-figure"]')?.textContent).toBe('28 lb in each, 56 lb total');
    expect(pound.container.textContent).not.toContain('25.4');
    expect(pound.container.textContent).not.toContain('12.7');
    pound.unmount();
    // 60 typed: the dock's own figures, doubled and halved in pounds.
    const sixty = renderBasisSheet('dumbbell', 'per-side', { unit: 'kg', currentLoadUnit: 'lb', armedWeight: 60 });
    expect(sixty.container.querySelector('[testid="sheet-basis-total-figure"]')?.textContent).toBe('you carry 120 lb');
    expect(sixty.container.querySelector('[testid="sheet-basis-per-side-figure"]')?.textContent).toBe('60 lb in each, 120 lb total');
    sixty.unmount();
    // From history: the setup's latest top set, 28 lb per hand (stored in kg), converted once.
    const setups = deriveSetupList(
      [
        {
          startedAt: TWO_DAYS_AGO,
          exercises: [
            {
              exerciseName: 'Bulgarian Split Squat',
              setupLabel: null,
              loadBasis: 'per-side',
              rating: 'right',
              sets: [{ weight: fromDisplayWeight(28, 'lb'), reps: 12 }],
            },
          ],
        },
      ],
      'Bulgarian Split Squat',
    );
    const withHistory = renderBasisSheet('dumbbell', 'per-side', {
      unit: 'kg',
      currentLoadUnit: 'lb',
      setups,
    });
    expect(withHistory.container.querySelector('[testid="sheet-basis-total-figure"]')?.textContent).toBe('you carry 56 lb');
    expect(withHistory.container.querySelector('[testid="sheet-basis-per-side-figure"]')?.textContent).toBe('28 lb in each, 56 lb total');
    withHistory.unmount();
    // The two units agree: exactly the run 16 lines, byte for byte.
    const same = renderBasisSheet('dumbbell', 'per-side', { unit: 'kg', currentLoadUnit: 'kg', armedWeight: 25 });
    expect(same.container.querySelector('[testid="sheet-basis-total-figure"]')?.textContent).toBe('you carry 50 kg');
    expect(same.container.querySelector('[testid="sheet-basis-per-side-figure"]')?.textContent).toBe('25 kg in each, 50 kg total');
    same.unmount();
    const own = renderBasisSheet('dumbbell', 'per-side', { armedWeight: 28 });
    expect(own.container.querySelector('[testid="sheet-basis-total-figure"]')?.textContent).toBe('you carry 56 lb');
    expect(own.container.querySelector('[testid="sheet-basis-per-side-figure"]')?.textContent).toBe('28 lb in each, 56 lb total');
  });

  it('run 18b - the setup rows print their figures in the station unit: a setup whose latest top set is 28 lb reads "28 × 12" for a kilogram lifter on a pound setup, with no unit word; the control with both units equal prints the kilogram figure as before', () => {
    // Two setups of the lift: the latest rows 28 lb x 12 (per hand) and 60 lb x 10 (total), stored in kg.
    const setups = deriveSetupList(
      [
        {
          startedAt: TWO_DAYS_AGO,
          exercises: [
            {
              exerciseName: 'Bulgarian Split Squat',
              setupLabel: 'single pulley',
              loadBasis: 'total',
              rating: 'right',
              sets: [{ weight: fromDisplayWeight(60, 'lb'), reps: 10 }],
            },
            {
              exerciseName: 'Bulgarian Split Squat',
              setupLabel: 'dual pulley',
              loadBasis: 'per-side',
              rating: 'light',
              sets: [{ weight: fromDisplayWeight(28, 'lb'), reps: 12 }],
            },
          ],
        },
      ],
      'Bulgarian Split Squat',
    );
    const rowText = (el: RenderResult['container'], tid: string) =>
      el.querySelector(`[testid="${tid}"]`)?.textContent ?? '';
    const pound = renderBasisSheet('dumbbell', 'per-side', { unit: 'kg', currentLoadUnit: 'lb', setups });
    expect(rowText(pound.container, 'sheet-option-0')).toContain(`28 ${COPY_MULTIPLY} 12`);
    expect(rowText(pound.container, 'sheet-option-1')).toContain(`60 ${COPY_MULTIPLY} 10`);
    // The kilogram readings (12.7, 27.2) are nowhere on the sheet.
    expect(pound.container.textContent).not.toContain('12.7');
    expect(pound.container.textContent).not.toContain('27.2');
    // No unit word on the row (D1): the meta line is figure, verdict, day.
    expect(rowText(pound.container, 'sheet-option-0')).toContain(joinFacts([`28 ${COPY_MULTIPLY} 12`, 'too light', 'Thu']));
    pound.unmount();

    // The control: both units kilograms, the rows as before.
    const kgSetups = deriveSetupList(
      [
        {
          startedAt: TWO_DAYS_AGO,
          exercises: [
            {
              exerciseName: 'Bulgarian Split Squat',
              setupLabel: 'dual pulley',
              loadBasis: 'per-side',
              rating: 'light',
              sets: [{ weight: 12.7, reps: 12 }],
            },
          ],
        },
      ],
      'Bulgarian Split Squat',
    );
    const kg = renderBasisSheet('dumbbell', 'per-side', { unit: 'kg', currentLoadUnit: 'kg', setups: kgSetups });
    expect(rowText(kg.container, 'sheet-option-0')).toContain(joinFacts([`12.7 ${COPY_MULTIPLY} 12`, 'too light', 'Thu']));
    expect(rowText(kg.container, 'sheet-option-0')).not.toContain('lb');
  });

  it('run 20b - ONE SIDE AT A TIME sits under WHAT THE EQUIPMENT SAYS as the unit segment\'s own component and style: the first cell in the lift\'s own words (Each leg, Each arm, else Each side at a time), the second Both together; the station\'s effective value selected with its meta line; one call with the side on tap', () => {
    const onChangeEachSide = vi.fn();
    // Nothing passed (D3): a bilateral lift shows Both together selected, nothing else new.
    const bilateral = renderBasisSheet('cable', 'total', {}, undefined, onChangeEachSide);
    expect(bilateral.container.querySelector('[testid="sheet-sides-eyebrow"]')?.textContent).toBe('ONE SIDE AT A TIME');
    expect(bilateral.container.querySelector('[testid="sheet-sides-switch"]')?.getAttribute('accessibilityrole')).toBe('radiogroup');
    expect(bilateral.container.querySelector('[testid="sheet-sides-switch"]')?.getAttribute('accessibilitylabel')).toBe('Sides');
    expect(bilateral.container.querySelector('[testid="sheet-sides-each-label"]')?.textContent).toBe('Each side at a time');
    expect(bilateral.container.querySelector('[testid="sheet-sides-both-label"]')?.textContent).toBe('Both together');
    expect(bilateral.container.querySelector('[testid="sheet-sides-each"]')?.getAttribute('accessibilitystate')).toContain('selected:false');
    expect(bilateral.container.querySelector('[testid="sheet-sides-both"]')?.getAttribute('accessibilitystate')).toContain('selected:true');
    expect(bilateral.container.querySelector('[testid="sheet-sides-meta"]')?.textContent).toBe('Both sides work in every rep.');
    // Never locked: the barbell locks the basis and not the sides.
    for (const id of ['sheet-sides-each', 'sheet-sides-both']) {
      expect(bilateral.container.querySelector(`[testid="${id}"]`)?.getAttribute('accessibilityrole')).toBe('button');
      expect(bilateral.container.querySelector(`[testid="${id}"]`)?.hasAttribute('disabled')).toBe(false);
    }
    // D4: the unit segment's own component and style, the meta line the sheet's meta style.
    const track = flattenedStyle(bilateral.container.querySelector('[testid="sheet-sides-switch"]'));
    expect(track.minHeight).toBe(48);
    expect(track.borderWidth).toBe(1);
    expect(track.flexDirection).toBe('row');
    const cellStyle = flattenedStyle(bilateral.container.querySelector('[testid="sheet-sides-each"]'));
    const unitCellStyle = flattenedStyle(bilateral.container.querySelector('[testid="sheet-unit-kg"]'));
    expect(cellStyle.minHeight).toBe(unitCellStyle.minHeight);
    expect(cellStyle.borderRadius).toBe(unitCellStyle.borderRadius);
    const labelStyle = flattenedStyle(bilateral.container.querySelector('[testid="sheet-sides-each-label"]'));
    const unitLabelStyle = flattenedStyle(bilateral.container.querySelector('[testid="sheet-unit-kg-label"]'));
    expect(labelStyle.fontSize).toBe(unitLabelStyle.fontSize);
    expect(labelStyle.fontWeight).toBe(unitLabelStyle.fontWeight);
    expect(labelStyle.color).toBe(theme.colors.light.text);
    const selectedStyle = flattenedStyle(bilateral.container.querySelector('[testid="sheet-sides-both"]'));
    expect(selectedStyle.backgroundColor).toBe(theme.colors.light.brand);
    const metaStyle = flattenedStyle(bilateral.container.querySelector('[testid="sheet-sides-meta"]'));
    const unitMetaStyle = flattenedStyle(bilateral.container.querySelector('[testid="sheet-unit-meta"]'));
    expect(metaStyle.fontSize).toBe(unitMetaStyle.fontSize);
    expect(metaStyle.color).toBe(unitMetaStyle.color);
    expect(labelStyle.color).not.toBe(metaStyle.color);
    // Directly under the unit segment: the unit's meta line, then the eyebrow, the segment, its meta line, then the note.
    const scroll = bilateral.container.querySelector('[testid="sheet-scroll"]')!;
    const order = ['sheet-basis-switch', 'sheet-unit-eyebrow', 'sheet-unit-switch', 'sheet-unit-meta', 'sheet-sides-eyebrow', 'sheet-sides-switch', 'sheet-sides-meta', 'sheet-note-input'].map((tid) => {
      const el = bilateral.container.querySelector(`[testid="${tid}"]`);
      expect(el).not.toBeNull();
      expect(scroll.contains(el!)).toBe(true);
      return Array.from(scroll.querySelectorAll('*')).indexOf(el!);
    });
    for (let i = 1; i < order.length; i += 1) expect(order[i - 1]).toBeLessThan(order[i]);
    // Tapping the selected cell does nothing; the other calls once with its value.
    fireEvent.click(bilateral.container.querySelector('[testid="sheet-sides-both"]')!);
    expect(onChangeEachSide).not.toHaveBeenCalled();
    fireEvent.click(bilateral.container.querySelector('[testid="sheet-sides-each"]')!);
    expect(onChangeEachSide).toHaveBeenCalledTimes(1);
    expect(onChangeEachSide).toHaveBeenCalledWith(true);
    bilateral.unmount();

    // Bulgarian Split Squat: Each leg at a time selected, with its meta line (D5).
    const leg = renderBasisSheet('dumbbell', 'per-side', { currentEachSide: true, sideWord: 'each leg' }, undefined, onChangeEachSide);
    expect(leg.container.querySelector('[testid="sheet-sides-each-label"]')?.textContent).toBe('Each leg at a time');
    expect(leg.container.querySelector('[testid="sheet-sides-both-label"]')?.textContent).toBe('Both together');
    expect(leg.container.querySelector('[testid="sheet-sides-each"]')?.getAttribute('accessibilitystate')).toContain('selected:true');
    expect(leg.container.querySelector('[testid="sheet-sides-both"]')?.getAttribute('accessibilitystate')).toContain('selected:false');
    expect(leg.container.querySelector('[testid="sheet-sides-each"]')?.getAttribute('accessibilitylabel')).toBe('Sides each leg at a time, selected');
    expect(leg.container.querySelector('[testid="sheet-sides-both"]')?.getAttribute('accessibilitylabel')).toBe('Sides both together');
    expect(leg.container.querySelector('[testid="sheet-sides-meta"]')?.textContent).toBe('A rep is done on each side. Volume counts both.');
    fireEvent.click(leg.container.querySelector('[testid="sheet-sides-both"]')!);
    expect(onChangeEachSide).toHaveBeenCalledTimes(2);
    expect(onChangeEachSide).toHaveBeenLastCalledWith(false);
    leg.unmount();

    // The pure labels: the lift's own word plus `at a time`, else Each side.
    expect(setupSidesLabels('each leg')).toEqual({ each: 'Each leg at a time', both: 'Both together' });
    expect(setupSidesLabels('each arm')).toEqual({ each: 'Each arm at a time', both: 'Both together' });
    expect(setupSidesLabels('each side')).toEqual({ each: 'Each side at a time', both: 'Both together' });
    expect(SIDES_META_EACH).toBe('A rep is done on each side. Volume counts both.');
    expect(SIDES_META_BOTH).toBe('Both sides work in every rep.');
  });

  it('run 20b - at 375×667 and 390×844 the three sections and the station note scroll together inside the scroller (446 and 560), the small phone inside the 490 budget', () => {
    const measure = (width: number, height: number, expectedMax: number) => {
      const dims = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width, height, scale: 2, fontScale: 1 });
      try {
        const { container } = renderBasisSheet('dumbbell', 'per-side', { armedWeight: 30, currentEachSide: true, sideWord: 'each leg' });
        const scroll = container.querySelector('[testid="sheet-scroll"]')!;
        const scrollStyle = flattenedStyle(scroll);
        expect(scrollStyle.maxHeight).toBe(expectedMax);
        const order = [
          'sheet-basis-eyebrow', 'sheet-basis-switch',
          'sheet-unit-eyebrow', 'sheet-unit-switch', 'sheet-unit-meta',
          'sheet-sides-eyebrow', 'sheet-sides-switch', 'sheet-sides-meta',
          'sheet-note-input',
        ].map((tid) => {
          const el = container.querySelector(`[testid="${tid}"]`);
          expect(el).not.toBeNull();
          expect(scroll.contains(el!)).toBe(true);
          return Array.from(scroll.querySelectorAll('*')).indexOf(el!);
        });
        for (let i = 1; i < order.length; i += 1) expect(order[i - 1]).toBeLessThan(order[i]);
        // The three segments share one component: the same 48 track floor and 1px rule.
        for (const tid of ['sheet-basis-switch', 'sheet-unit-switch', 'sheet-sides-switch']) {
          expect(flattenedStyle(container.querySelector(`[testid="${tid}"]`)).minHeight).toBe(48);
          expect(flattenedStyle(container.querySelector(`[testid="${tid}"]`)).borderWidth).toBe(1);
        }
        // One scroller carries everything: no section sits outside it.
        for (const tid of ['sheet-basis-eyebrow', 'sheet-sides-meta', 'sheet-note-input']) {
          expect(scroll.contains(container.querySelector(`[testid="${tid}"]`)!)).toBe(true);
        }
      } finally {
        dims.mockRestore();
      }
    };
    // floor(667 × 0.85) − 120 = 446 (<= 490); floor(844 × 0.85) − 120 = 597, capped at 560.
    measure(375, 667, 446);
    expect(446).toBeLessThanOrEqual(490);
    measure(390, 844, 560);
  });

  it('run 16 — at 375×667 the eyebrow, the segment with its figure lines and the station note all scroll together inside the 446 scroller', () => {
    const dims = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    try {
      const { container } = renderBasisSheet('dumbbell', 'per-side', { armedWeight: 28 });
      const scroll = container.querySelector('[testid="sheet-scroll"]')!;
      const scrollStyle = flattenedStyle(scroll);
      // floor(667 × 0.85) − 120 = 446: the sheet's own scroll carries the body.
      expect(scrollStyle.maxHeight).toBe(446);
      expect(Number(scrollStyle.maxHeight)).toBeLessThanOrEqual(490);

      // In document order inside the scroller: the eyebrow, the segment
      // (its figure lines inside it), then the station note.
      const order = ['sheet-basis-eyebrow', 'sheet-basis-switch', 'sheet-basis-per-side-figure', 'sheet-note-input'].map((tid) => {
        const el = container.querySelector(`[testid="${tid}"]`)!;
        expect(el).not.toBeNull();
        expect(scroll.contains(el)).toBe(true);
        return Array.from(scroll.querySelectorAll('*')).indexOf(el);
      });
      expect(order[0]).toBeLessThan(order[1]);
      expect(order[1]).toBeLessThan(order[2]);
      expect(order[2]).toBeLessThan(order[3]);
      // The segment track's floor stays the kit's 48; the figure line sits inside the cell.
      expect(flattenedStyle(container.querySelector('[testid="sheet-basis-switch"]')).minHeight).toBe(48);
    } finally {
      dims.mockRestore();
    }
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
          loadUnit: null,
          eachSide: null,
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
    dynamicRestDays: 0,
    daysOff: [],
    weightUnit,
    programPreference: null,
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
    loadUnit: null,
    eachSide: null,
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
    fireEvent.click(getByText('Use new setup'));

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
    fireEvent.click(getByText('Use new setup'));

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
    fireEvent.click(view1.getByText('Use new setup'));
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
    fireEvent.click(view2.getByText('Use new setup'));
    await waitFor(() => expect(view2.container.querySelector('[testid="old-choice-name-old"]')).not.toBeNull());
    fireEvent.click(view2.container.querySelector('[testid="old-choice-name-old"]')!);
    expect(view2.container.querySelector('[testid="old-name-old-panel"]')).not.toBeNull();
    expect(view2.container.textContent).toContain('Old setup name');
    expect(view2.container.textContent).toContain('Save old name');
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
    fireEvent.click(view3.getByText('Use new setup'));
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
    fireEvent.click(view4.getByText('Use new setup'));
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
      fireEvent.click(view.getByText('Use new setup'));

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
    expect(formatLastPlainFact(perSidePlain, 'lb')).toBe(`Last plain: 45${COPY_MULTIPLY}10 lb per hand`);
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
    fireEvent.click(getByText('Use new setup'));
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
    fireEvent.click(getByText('Use new setup'));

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
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].setupLabel).toBe('dual pulley');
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
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].setupLabel).toBeNull();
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
    fireEvent.click(getByText('Use new setup'));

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
    fireEvent.click(getByText('Use new setup'));

    // No step, no DB writes, nothing queued
    expect(container.querySelector('[testid="stage-setup-sheet-earlier-step"]')).toBeNull();
    expect(countSpy).not.toHaveBeenCalled();
    expect(relabelSpy).not.toHaveBeenCalled();
    expect(sessionSaveQueue.saves()).toHaveLength(0);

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
    fireEvent.click(getByText('Use new setup'));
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
    fireEvent.click(view1.getByText('Use new setup'));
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
    fireEvent.click(view2.getByText('Use new setup'));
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
    fireEvent.click(getByText('Use new setup'));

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

// ── d22: "Fix past sets" — the way in from the gym floor ───────────────

describe('d22 — Fix past sets: the SetupSheet button and the Floor\'s shared sheet', () => {
  const bssHistory = (basis: 'per-side' | 'total', weightLb = 60): SessionWithDetails[] => {
    const out: SessionWithDetails[] = [];
    for (let i = 0; i < 4; i += 1) {
      const ts = new Date(NOW_MS - (5 - i) * 86_400_000).toISOString();
      out.push({
        id: `bss-sess-${i + 1}`,
        userId: 'user-1',
        startedAt: ts,
        splitDay: 1,
        note: null,
        exercises: [
          {
            id: `bss-le-${i + 1}`,
            sessionId: `bss-sess-${i + 1}`,
            exerciseId: 'ex-bss',
            exerciseName: 'Bulgarian Split Squat',
            position: 1,
            tags: [],
            setupLabel: null,
            loadBasis: basis,
            loadUnit: null,
            eachSide: null,
            rating: 'right',
            note: null,
            sets: [
              {
                id: `bss-set-${i + 1}`,
                loggedExerciseId: `bss-le-${i + 1}`,
                position: 1,
                reps: 10,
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
  };

  const bssDraft = (): DraftExercise => ({
    localId: 'ex-bss-1',
    exerciseSlug: 'bulgarian-split-squat',
    exerciseName: 'Bulgarian Split Squat',
    position: 1,
    authoredLabel: null,
    setupLabel: null,
    loadBasis: 'per-side',
    loadUnit: null,
    eachSide: null,
    setupTouched: true,
    targetRx: '2×8–10',
    rating: null,
    note: null,
    sets: [],
  });

  const setupsFrom = (history: SessionWithDetails[]) =>
    deriveSetupList(
      history.map((s) => ({
        startedAt: s.startedAt,
        exercises: s.exercises.map((e) => ({
          exerciseName: e.exerciseName,
          setupLabel: e.setupLabel,
          loadBasis: e.loadBasis,
          rating: e.rating,
          sets: e.sets.map((set) => ({ weight: set.weight, reps: set.reps })),
        })),
      })),
      'Bulgarian Split Squat',
    );

  beforeEach(() => {
    useAuthStore.setState({ status: 'authenticated', userId: 'user-1', email: 'lifter@example.com', error: null });
    useNetworkStore.setState({ isOnline: true });
    useDeloadStore.setState({ active: false });
    useRestStore.setState({ endsAt: null });
    useSplitPreferenceStore.setState({ edition: 'upper', liveProgram: { kind: 'starter', program: 'ppl' } });
    useProgramOverrideStore.setState({ overrides: {} });
    sessionSaveQueue.reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
    sessionSaveQueue.reset();
    useNetworkStore.setState({ isOnline: true });
    useAuthStore.setState({ status: 'idle', userId: null, email: null, error: null });
  });

  it('the button shows only for a per-hand setup with logged sets, under the LOAD BASIS segment, as the kit\'s text button', () => {
    const setups = setupsFrom(bssHistory('per-side'));
    const onFixPastSets = vi.fn();
    const renderSheet = (currentLoadBasis: 'per-side' | 'total', rows = setups) =>
      render(
        <Wrap>
          <SetupSheet
            open
            onOpenChange={() => {}}
            exerciseName="Bulgarian Split Squat"
            modality="dumbbell"
            currentSetupLabel={null}
            currentLoadBasis={currentLoadBasis}
            note={null}
            setups={rows}
            unit="lb"
            nowMs={NOW_MS}
            onSelectSetup={() => {}}
            onChangeLoadBasis={() => {}}
            onChangeNote={() => {}}
            onFixPastSets={onFixPastSets}
            testID="stage-setup-sheet"
          />
        </Wrap>,
      );

    const perHand = renderSheet('per-side');
    const fix = perHand.container.querySelector('[testid="stage-setup-sheet-basis-fix"]')!;
    expect(fix).not.toBeNull();
    expect(fix.textContent).toBe('Fix past sets');
    // The text button grammar: the eyebrow label style in ink, 44 tall.
    const word = fix.querySelector('text')!;
    const wordStyle = flattenedStyle(word);
    expect(wordStyle.fontSize).toBe(12);
    expect(wordStyle.textTransform).toBe('uppercase');
    expect(wordStyle.color).toBe(theme.colors.light.text);
    expect(flattenedStyle(fix).minHeight).toBe(44);
    // Under the LOAD BASIS segment, in document order.
    const segment = perHand.container.querySelector('[testid="stage-setup-sheet-basis-switch"]')!;
    expect(segment.compareDocumentPosition(fix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(fix);
    expect(onFixPastSets).toHaveBeenCalledTimes(1);
    perHand.unmount();

    // A total station: no button.
    const total = renderSheet('total');
    expect(total.container.querySelector('[testid="stage-setup-sheet-basis-fix"]')).toBeNull();
    total.unmount();

    // A per-hand setup with no logged sets in history: no button.
    const noHistory = renderSheet('per-side', []);
    expect(noHistory.container.querySelector('[testid="stage-setup-sheet-basis-fix"]')).toBeNull();
  });

  it('on the Floor: the button closes the setup sheet and opens the shared sheet on the LOAD BASIS section with the lifter\'s own figures', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } } });
    qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc.setQueryData(queryKeys.workouts.history(), bssHistory('per-side'));
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(ok({ total: 4, liftsWithSets: 4 }));
    vi.spyOn(WorkoutService, 'readSetupLoadBasis').mockResolvedValue(
      ok({ rows: 4, sessions: 4, sets: 4, bodyweightSets: 0 }),
    );
    seedFloorDraft([bssDraft()]);

    const { container } = renderFloor(qc);
    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    expect(container.querySelector('[testid="stage-setup-sheet-basis-fix"]')).not.toBeNull();

    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-fix"]')!);
    // The setup sheet closed; the shared sheet opened on its LOAD BASIS section.
    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-sheet-basis-basis-fact"]')).not.toBeNull();
    });
    expect(container.querySelector('[testid="stage-setup-sheet-new-input"]')).toBeNull();
    expect(container.querySelector('[testid="stage-setup-sheet-basis-basis-explain"]')).not.toBeNull();
    // run 20b: the split squat is each-side, so the fact line names the
    // leg and says the held load and the volume of one rep.
    expect(container.querySelector('[testid="stage-setup-sheet-basis-basis-fact"]')?.textContent).toBe(
      'Per hand, each leg. 4 sets in 4 sessions, the latest 60 lb per hand (120 lb held, 240 lb a rep).',
    );
    expect(container.querySelector('[testid="stage-setup-sheet-basis-basis-option-total"]')?.textContent).toContain(
      '60 lb stays 60 lb and now reads as 60 lb total. Same for all 4 sets.',
    );
  });

  it('on the Floor: the write mirrors the draft and the queued save, halves the armed figure when halving, re-reads history, and UNDO puts everything back', async () => {
    let serverHistory = bssHistory('per-side');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } } });
    qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc.setQueryData(queryKeys.workouts.history(), serverHistory);
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(ok({ total: 4, liftsWithSets: 4 }));
    vi.spyOn(WorkoutService, 'readSetupLoadBasis').mockResolvedValue(
      ok({ rows: 4, sessions: 4, sets: 4, bodyweightSets: 0 }),
    );
    const tracked = (mode: 'read-as-total' | 'halve-numbers' | 'read-as-per-side' | 'double-numbers') =>
      ok({
        mode,
        rows: 4,
        sessions: 4,
        sets: 4,
        bodyweightSets: 0,
        changedRows: ['bss-le-1', 'bss-le-2', 'bss-le-3', 'bss-le-4'].map((id) => ({ id, previousBasis: 'per-side' as const })),
        changedSets:
          mode === 'halve-numbers'
            ? ['bss-set-1', 'bss-set-2', 'bss-set-3', 'bss-set-4'].map((id) => ({ id, previousWeight: fromDisplayWeight(60, 'lb') }))
            : [],
        complete: true,
        failed: [],
      }) as RepositoryResult<TrackedLoadBasisResult>;
    const changeSpy = vi
      .spyOn(WorkoutService, 'changeSetupLoadBasisTracked')
      .mockImplementation(async (_n, _l, mode) => {
        serverHistory = mode === 'read-as-total' ? bssHistory('total', 60) : bssHistory('per-side', 30);
        qc.setQueryData(queryKeys.workouts.history(), serverHistory);
        return tracked(mode);
      });
    const restoreSpy = vi.spyOn(WorkoutService, 'restoreSetupLoadBasis').mockImplementation(async () => {
      serverHistory = bssHistory('per-side');
      qc.setQueryData(queryKeys.workouts.history(), serverHistory);
      return ok(8);
    });
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    const station = bssDraft();
    station.sets = [{ localId: 'd1', position: 1, reps: 10, weight: fromDisplayWeight(60, 'lb'), note: null }];
    seedFloorDraft([station]);
    sessionSaveQueue.enqueue({
      startedAt: '2026-12-11T12:00:00.000Z',
      splitDay: 1,
      exercises: [
        {
          exerciseName: 'Bulgarian Split Squat',
          position: 1,
          setupLabel: null,
          loadBasis: 'per-side',
          sets: [{ reps: 10, weight: fromDisplayWeight(60, 'lb') }],
        },
      ],
    });

    const { container } = renderFloor(qc);
    // The lifter typed a number of his own: one tap of the stepper makes
    // the armed figure explicit (55 lb, display units).
    fireEvent.click(container.querySelector('[testid="armed-set-weight-dec"]')!);
    expect(container.querySelector('[testid="armed-set-weight-tap"] text')?.textContent).toBe('55');
    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-fix"]')!);
    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-sheet-basis-basis-option-half"]')).not.toBeNull();
    });

    // Keep per hand, halve the numbers: arm, then write.
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-basis-option-half"]')!);
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-basis-confirm"]')!);
    expect(changeSpy).not.toHaveBeenCalled();
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-basis-confirm"]')!);

    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-sheet-basis-basis-result-text"]')?.textContent).toBe(
        'Halved 4 sets. 60 lb is now 30 lb per hand.',
      );
    });
    expect(changeSpy).toHaveBeenCalledWith('Bulgarian Split Squat', null, 'halve-numbers');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.workouts.all });
    // The draft's logged set halved (kg, 2 decimals — 30 lb reads back);
    // the queued save's entry halved; basis kept; the armed figure the
    // lifter typed halved through fromTotalLoadKg (55 → 27.5).
    expect(useWorkoutStore.getState().draft!.exercises[0].sets[0].weight).toBe(13.61);
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].sets[0].weight).toBe(13.61);
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].loadBasis).toBe('per-side');
    expect(container.querySelector('[testid="armed-set-weight-tap"] text')?.textContent).toBe('27.5');

    // UNDO: everything back.
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-undo"]')!);
    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-sheet-basis-basis-result-text"]')?.textContent).toBe('Restored.');
    });
    expect(restoreSpy).toHaveBeenCalledWith({
      mode: 'halve-numbers',
      changedRows: expect.arrayContaining([{ id: 'bss-le-1', previousBasis: 'per-side' }]),
      changedSets: expect.arrayContaining([{ id: 'bss-set-1', previousWeight: fromDisplayWeight(60, 'lb') }]),
    });
    expect(useWorkoutStore.getState().draft!.exercises[0].sets[0].weight).toBe(fromDisplayWeight(60, 'lb'));
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].sets[0].weight).toBe(fromDisplayWeight(60, 'lb'));
    expect(container.querySelector('[testid="armed-set-weight-tap"] text')?.textContent).toBe('55');
  });

  it('read as totals from the Floor: the draft block and the queued entry become total with the typed numbers kept', async () => {
    let serverHistory = bssHistory('per-side');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } } });
    qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
    qc.setQueryData(queryKeys.workouts.history(), serverHistory);
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(ok({ total: 4, liftsWithSets: 4 }));
    vi.spyOn(WorkoutService, 'readSetupLoadBasis').mockResolvedValue(ok({ rows: 4, sessions: 4, sets: 4, bodyweightSets: 0 }));
    vi.spyOn(WorkoutService, 'changeSetupLoadBasisTracked').mockImplementation(async () => {
      serverHistory = bssHistory('total', 60);
      qc.setQueryData(queryKeys.workouts.history(), serverHistory);
      return ok({
        mode: 'read-as-total',
        rows: 4,
        sessions: 4,
        sets: 4,
        bodyweightSets: 0,
        changedRows: ['bss-le-1', 'bss-le-2', 'bss-le-3', 'bss-le-4'].map((id) => ({ id, previousBasis: 'per-side' as const })),
        changedSets: [],
        complete: true,
        failed: [],
      });
    });
    const station = bssDraft();
    station.sets = [{ localId: 'd1', position: 1, reps: 10, weight: fromDisplayWeight(60, 'lb'), note: null }];
    seedFloorDraft([station]);
    sessionSaveQueue.enqueue({
      startedAt: '2026-12-11T12:00:00.000Z',
      splitDay: 1,
      exercises: [{ exerciseName: 'Bulgarian Split Squat', position: 1, setupLabel: null, loadBasis: 'per-side', sets: [{ reps: 10, weight: fromDisplayWeight(60, 'lb') }] }],
    });

    const { container } = renderFloor(qc);
    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-fix"]')!);
    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-sheet-basis-basis-option-total"]')).not.toBeNull();
    });
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-basis-option-total"]')!);
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-basis-confirm"]')!);
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-basis-basis-confirm"]')!);
    await waitFor(() => {
      expect(container.querySelector('[testid="stage-setup-sheet-basis-basis-result-text"]')?.textContent).toBe(
        'Read 4 sets as totals. 60 lb is now 60 lb total.',
      );
    });
    expect(useWorkoutStore.getState().draft!.exercises[0].loadBasis).toBe('total');
    expect(useWorkoutStore.getState().draft!.exercises[0].sets[0].weight).toBeCloseTo(fromDisplayWeight(60, 'lb'), 4);
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].loadBasis).toBe('total');
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].sets[0].weight).toBeCloseTo(fromDisplayWeight(60, 'lb'), 4);
    // The Floor now says the total out loud on the station — which reads total.
    expect(container.querySelector('[testid="armed-set-basis-caption"]')?.textContent).toBe('lb, each leg, 120 lb a rep');
  });
  // ── run 16: the dock's link — the other count, one tap, with UNDO ──

  describe('run 16 — the dock\'s link on the Floor', () => {
    const floorQueryClient = (hist: SessionWithDetails[]) => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } } });
      qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
      qc.setQueryData(queryKeys.workouts.history(), hist);
      return qc;
    };
    const weightShown = (container: HTMLElement) =>
      container.querySelector('[testid="armed-set-weight-tap"] text')?.textContent ?? null;

    it('a per-hand station: the line ends in "Count both hands instead" and the link converts the typed figure (28 per hand becomes 56 total), then the note with UNDO', async () => {
      vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(ok({ total: 4, liftsWithSets: 4 }));
      const historyWrite = vi.spyOn(WorkoutService, 'changeSetupLoadBasisTracked');
      seedFloorDraft([bssDraft()]);
      const { container } = renderFloor(floorQueryClient(bssHistory('per-side', 28)));

      // The row carries both links, the action first.
      const link = container.querySelector('[testid="stage-basis-hint-switch"]')!;
      expect(link).not.toBeNull();
      expect(link.getAttribute('accessibilityrole')).toBe('button');
      expect(link.getAttribute('accessibilitylabel')).toBe('Count both hands instead');
      // run 16b: the sentence is its own text node; the action's words are the link's.
      expect(container.querySelector('[testid="stage-basis-hint"]')?.textContent).toBe(
        "You type one hand's weight. Two are carried.",
      );
      expect(link.textContent).toBe('Count both hands instead');
      const fix = container.querySelector('[testid="stage-basis-hint-fix"]')!;
      expect(fix).not.toBeNull();
      expect(link.compareDocumentPosition(fix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // 28 per hand, said with its total.
      expect(weightShown(container)).toBe('28');
      expect(container.querySelector('[testid="armed-set-basis-caption"]')?.textContent).toBe('lb per hand, each leg, 112 lb a rep');
      expect(container.querySelector('[testid="stage-setup-continuity-note"]')).toBeNull();

      fireEvent.click(link);

      // The station now reads total and the typed number converted on the spot.
      await waitFor(() => expect(useWorkoutStore.getState().draft?.exercises[0].loadBasis).toBe('total'));
      expect(weightShown(container)).toBe('56');
      expect(container.querySelector('[testid="armed-set-basis-caption"]')?.textContent).toBe('lb, each leg, 112 lb a rep');
      // No history was written from the station: the setup's rows are untouched.
      expect(historyWrite).not.toHaveBeenCalled();
      // The Floor's note, with its UNDO.
      expect(container.querySelector('[testid="stage-setup-continuity-note-text"]')?.textContent).toBe('Now counting both hands.');
      expect(container.querySelector('[testid="stage-setup-continuity-undo"]')).not.toBeNull();
      // On a total station of a two-implement lift the line turns around.
      expect(container.querySelector('[testid="stage-basis-hint"]')?.textContent).toBe(
        'You type the weight both hands carry.',
      );
      expect(container.querySelector('[testid="stage-basis-hint-switch-word"]')?.textContent).toBe('Count one hand instead');
    });

    it('a total station of a two-dumbbell lift prints "You type the weight both hands carry." and "Count one hand instead"; a machine, a cable, a barbell and a single-implement lift print neither', () => {
      const cases: Array<{ slug: string; name: string; basis: 'total' | 'per-side'; line: string | null }> = [
        { slug: 'bulgarian-split-squat', name: 'Bulgarian Split Squat', basis: 'total', line: 'You type the weight both hands carry.' },
        { slug: 'lat-pulldown', name: 'Lat Pulldown', basis: 'total', line: null },
        { slug: 'incline-barbell-press', name: 'Incline Barbell Press', basis: 'total', line: null },
        { slug: 'dumbbell-goblet-squat', name: 'Dumbbell Goblet Squat', basis: 'total', line: null },
      ];
      for (const c of cases) {
        seedFloorDraft([
          {
            ...makeLatPulldownDraft(),
            exerciseSlug: c.slug,
            exerciseName: c.name,
            loadBasis: c.basis,
            setupTouched: true,
          },
        ]);
        const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } } });
        qc.setQueryData(queryKeys.profile.current(), makeProfile('lb'));
        qc.setQueryData(queryKeys.workouts.history(), []);
        const { container, unmount } = renderFloor(qc);
        expect(container.querySelector('[testid="stage-basis-hint"]')?.textContent ?? null).toBe(c.line);
        expect(container.querySelector('[testid="stage-basis-hint-switch"]')?.getAttribute('accessibilitylabel') ?? null).toBe(
          c.line ? 'Count one hand instead' : null,
        );
        unmount();
      }
    });

    it('with sets logged, the link starts a new station block: the old one keeps its basis and sets, the new one reads the other count', async () => {
      const logged: DraftExercise = {
        ...bssDraft(),
        sets: [{ localId: 'set-1', position: 1, reps: 10, weight: fromDisplayWeight(28, 'lb'), note: null }],
      };
      seedFloorDraft([logged]);
      const { container } = renderFloor(floorQueryClient(bssHistory('per-side', 28)));

      fireEvent.click(container.querySelector('[testid="stage-basis-hint-switch"]')!);

      await waitFor(() => expect(useWorkoutStore.getState().draft?.exercises).toHaveLength(2));
      const [oldBlock, newBlock] = useWorkoutStore.getState().draft!.exercises;
      expect(oldBlock.localId).toBe(logged.localId);
      expect(oldBlock.loadBasis).toBe('per-side');
      expect(oldBlock.sets).toHaveLength(1);
      expect(oldBlock.sets[0].weight).toBeCloseTo(fromDisplayWeight(28, 'lb'), 4);
      expect(newBlock.loadBasis).toBe('total');
      expect(newBlock.sets).toHaveLength(0);
      expect(newBlock.setupLabel).toBe(logged.setupLabel);
      // The Floor stands on the new block, reading total, with the note.
      expect(container.querySelector('[testid="armed-set-basis-caption"]')?.textContent).toBe('lb, each leg, 112 lb a rep');
      expect(container.querySelector('[testid="stage-setup-continuity-note-text"]')?.textContent).toBe('Now counting both hands.');
    });

    it('UNDO restores the basis and the figure: in place (56 total back to 28 per hand), and after a block (the empty block leaves, the old one returns with its sets)', async () => {
      // In place.
      seedFloorDraft([bssDraft()]);
      const inPlace = renderFloor(floorQueryClient(bssHistory('per-side', 28)));
      fireEvent.click(inPlace.container.querySelector('[testid="stage-basis-hint-switch"]')!);
      await waitFor(() => expect(weightShown(inPlace.container)).toBe('56'));
      fireEvent.click(inPlace.container.querySelector('[testid="stage-setup-continuity-undo"]')!);
      await waitFor(() => expect(useWorkoutStore.getState().draft?.exercises[0].loadBasis).toBe('per-side'));
      expect(weightShown(inPlace.container)).toBe('28');
      expect(inPlace.container.querySelector('[testid="armed-set-basis-caption"]')?.textContent).toBe('lb per hand, each leg, 112 lb a rep');
      expect(useWorkoutStore.getState().draft?.exercises).toHaveLength(1);
      expect(inPlace.container.querySelector('[testid="stage-setup-continuity-note"]')).toBeNull();
      inPlace.unmount();

      // After a block.
      const logged: DraftExercise = {
        ...bssDraft(),
        sets: [{ localId: 'set-2', position: 1, reps: 10, weight: fromDisplayWeight(28, 'lb'), note: null }],
      };
      seedFloorDraft([logged]);
      const viaBlock = renderFloor(floorQueryClient(bssHistory('per-side', 28)));
      fireEvent.click(viaBlock.container.querySelector('[testid="stage-basis-hint-switch"]')!);
      await waitFor(() => expect(useWorkoutStore.getState().draft?.exercises).toHaveLength(2));
      fireEvent.click(viaBlock.container.querySelector('[testid="stage-setup-continuity-undo"]')!);
      await waitFor(() => expect(useWorkoutStore.getState().draft?.exercises).toHaveLength(1));
      const [restored] = useWorkoutStore.getState().draft!.exercises;
      expect(restored.localId).toBe(logged.localId);
      expect(restored.loadBasis).toBe('per-side');
      expect(restored.sets).toHaveLength(1);
      expect(weightShown(viaBlock.container)).toBe('28');
      expect(viaBlock.container.querySelector('[testid="armed-set-basis-caption"]')?.textContent).toBe('lb per hand, each leg, 112 lb a rep');
      expect(viaBlock.container.querySelector('[testid="stage-setup-continuity-note"]')).toBeNull();
    });
  });
});

// ── run 18: the station works in the unit printed on the equipment ──────

describe('run 18 — the station works in the unit printed on the equipment, and says so', () => {
  /** History for one setup of Bulgarian Split Squat: `rows` sessions, each
   *  one lift of `weightLb` (stored in kg) read in `loadUnit`, rated right. */
  const unitHistory = (
    rows: number,
    loadUnit: 'lb' | 'kg',
    basis: 'per-side' | 'total',
    weight: number,
  ): SessionWithDetails[] => {
    const out: SessionWithDetails[] = [];
    for (let i = 0; i < rows; i += 1) {
      const ts = new Date(NOW_MS - (rows + 1 - i) * 86_400_000).toISOString();
      out.push({
        id: `u-sess-${i + 1}`,
        userId: 'user-1',
        startedAt: ts,
        splitDay: 1,
        note: null,
        exercises: [
          {
            id: `u-le-${i + 1}`,
            sessionId: `u-sess-${i + 1}`,
            exerciseId: 'ex-bss',
            exerciseName: 'Bulgarian Split Squat',
            position: 1,
            tags: [],
            setupLabel: null,
            loadBasis: basis,
            loadUnit,
            eachSide: null,
            rating: 'right',
            note: null,
            sets: [
              {
                id: `u-set-${i + 1}`,
                loggedExerciseId: `u-le-${i + 1}`,
                position: 1,
                reps: 10,
                weight: fromDisplayWeight(weight, loadUnit),
                note: null,
              },
            ],
          },
        ],
        cardio: [],
      });
    }
    return out;
  };

  const stationDraft = (basis: 'per-side' | 'total', sets: DraftExercise['sets'] = []): DraftExercise => ({
    ...bssDraftLike(),
    loadBasis: basis,
    sets,
  });

  function bssDraftLike(): DraftExercise {
    return {
      localId: 'ex-bss-1',
      exerciseSlug: 'bulgarian-split-squat',
      exerciseName: 'Bulgarian Split Squat',
      position: 1,
      authoredLabel: null,
      setupLabel: null,
      loadBasis: 'total',
      loadUnit: null,
      eachSide: null,
      setupTouched: true,
      targetRx: '2×8–10',
      rating: null,
      note: null,
      sets: [],
    };
  }

  const queryClient = (lifter: WeightUnit, hist: SessionWithDetails[]) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } } });
    qc.setQueryData(queryKeys.profile.current(), makeProfile(lifter));
    qc.setQueryData(queryKeys.workouts.history(), hist);
    return qc;
  };
  const shown = (container: HTMLElement, tid: string) =>
    container.querySelector(`[testid="${tid}"]`)?.textContent ?? null;
  const weightShown = (container: HTMLElement) =>
    container.querySelector('[testid="armed-set-weight-tap"] text')?.textContent ?? null;
  const dockText = (container: HTMLElement) => container.querySelector('[testid="armed-set"]')?.textContent ?? '';
  /** Type into the armed weight field and commit, as the keyboard does. */
  const typeWeight = (container: HTMLElement, text: string) => {
    fireEvent.click(container.querySelector('[testid="armed-set-weight-tap"]')!);
    const input = container.querySelector('[testid="armed-set-weight-tap-input"]')!;
    const props = reactPropsFloor(input);
    act(() => {
      (props.onChangeText as (v: string) => void)(text);
      (props.onSubmitEditing as () => void)();
    });
  };
  const reactPropsFloor = (el: Element): Record<string, unknown> => {
    const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'));
    return key ? ((el as unknown as Record<string, Record<string, unknown>>)[key] ?? {}) : {};
  };

  beforeEach(() => {
    useAuthStore.setState({ status: 'authenticated', userId: 'user-1', email: 'lifter@example.com', error: null });
    useNetworkStore.setState({ isOnline: true });
    useDeloadStore.setState({ active: false });
    useRestStore.setState({ endsAt: null });
    useSplitPreferenceStore.setState({ edition: 'upper', liveProgram: { kind: 'starter', program: 'ppl' } });
    useProgramOverrideStore.setState({ overrides: {} });
    sessionSaveQueue.reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
    sessionSaveQueue.reset();
    useNetworkStore.setState({ isOnline: true });
    useAuthStore.setState({ status: 'idle', userId: null, email: null, error: null });
  });

  it('a kilogram lifter on a setup in pounds: the dock says lb (field label, step plate, step caption, basis caption) and the caption carries "= 54.4 kg" per hand and "= 27.2 kg" on a total station', () => {
    const historyWrite = vi.spyOn(WorkoutService, 'changeSetupLoadBasisTracked');
    seedFloorDraft([stationDraft('per-side')]);
    const perHand = renderFloor(queryClient('kg', unitHistory(2, 'lb', 'per-side', 60)));
    expect(weightShown(perHand.container)).toBe('60');
    expect(shown(perHand.container, 'armed-set-weight-step-label')).toBe('5 lb');
    expect(shown(perHand.container, 'armed-set-step-hint')).toBe('Step 5 lb per hand');
    expect(shown(perHand.container, 'armed-set-basis-caption')).toBe('lb per hand, each leg, 240 lb a rep = 108.9 kg');
    expect(shown(perHand.container, 'armed-set-basis-caption-lifter')).toBe(' = 108.9 kg');
    expect(
      perHand.container.querySelector('[testid="armed-set-weight-tap"]')?.getAttribute('accessibilitylabel'),
    ).toBe('Weight, currently 60 pounds per hand — tap to arm weight');
    expect(historyWrite).not.toHaveBeenCalled();
    perHand.unmount();

    seedFloorDraft([stationDraft('total')]);
    const total = renderFloor(queryClient('kg', unitHistory(2, 'lb', 'total', 60)));
    expect(shown(total.container, 'armed-set-basis-caption')).toBe('lb, each leg, 120 lb a rep = 54.4 kg');
    expect(shown(total.container, 'armed-set-step-hint')).toBe('Step 5 lb');
    expect(shown(total.container, 'armed-set-weight-step-label')).toBe('5 lb');
  });

  it('StationLines already receive the station figures (run 17): a kilogram lifter on a pound setup reads Last time and Today in whole pounds', () => {
    seedFloorDraft([stationDraft('total')]);
    const { container } = renderFloor(queryClient('kg', unitHistory(2, 'lb', 'total', 60)));
    const last = shown(container, 'stage-station-lines-last');
    expect(last).toContain('Last time');
    expect(last).toContain('60 × 10');
    expect(last).not.toContain('27.2');
    const today = shown(container, 'stage-station-lines-plan');
    expect(today).toContain('Today');
    expect(today).toContain('60');
    expect(today).not.toContain('27.2');
    // The same history on a kilogram setup reads kilograms, as before.
    useWorkoutStore.getState().resetSession();
    seedFloorDraft([stationDraft('total')]);
    const kg = renderFloor(queryClient('kg', unitHistory(2, 'kg', 'total', 27.2)));
    expect(shown(kg.container, 'stage-station-lines-last')).toContain('27.2 × 10');
  });

  it('a lifter whose setup speaks the lifter unit sees no second figure and no new words on the dock', () => {
    seedFloorDraft([stationDraft('per-side')]);
    const lb = renderFloor(queryClient('lb', unitHistory(2, 'lb', 'per-side', 60)));
    expect(shown(lb.container, 'armed-set-basis-caption')).toBe('lb per hand, each leg, 240 lb a rep');
    expect(lb.container.querySelector('[testid="armed-set-basis-caption-lifter"]')).toBeNull();
    expect(dockText(lb.container)).not.toContain('=');
    expect(dockText(lb.container)).not.toContain('54');
    expect(shown(lb.container, 'armed-set-weight-step-label')).toBe('5 lb');
    lb.unmount();

    seedFloorDraft([stationDraft('total')]);
    const kg = renderFloor(queryClient('kg', unitHistory(2, 'kg', 'total', 27.2)));
    expect(shown(kg.container, 'armed-set-basis-caption')).toBe('kg, each leg, 54.4 kg a rep');
    expect(kg.container.querySelector('[testid="armed-set-basis-caption-lifter"]')).toBeNull();
    expect(dockText(kg.container)).not.toContain('=');
    // And nothing new on the station above the dock either.
    expect(shown(kg.container, 'stage-station-lines-last')).toContain('27.2 × 10');
  });

  it('choosing lb on a kilogram lifter station converts the typed figure (27.2 to 60), the plates (2.5 kg to 5 lb), restates Last time and Today in pounds, and writes no history', () => {
    const historyWrite = vi.spyOn(WorkoutService, 'changeSetupLoadBasisTracked');
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(ok({ total: 2, liftsWithSets: 2 }));
    seedFloorDraft([stationDraft('total')]);
    const { container } = renderFloor(queryClient('kg', unitHistory(2, 'kg', 'total', 27.2)));

    // Before: the station speaks kilograms.
    typeWeight(container, '27.2');
    expect(weightShown(container)).toBe('27.2');
    expect(shown(container, 'armed-set-weight-step-label')).toBe('2.5 kg');
    expect(shown(container, 'armed-set-step-hint')).toBe('Step 2.5 kg');
    expect(shown(container, 'armed-set-basis-caption')).toBe('kg, each leg, 54.4 kg a rep');
    expect(shown(container, 'stage-station-lines-last')).toContain('27.2 × 10');
    expect(shown(container, 'stage-station-lines-plan')).toContain('27.2');

    // The sheet\\'s section: kg selected, lb not.
    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    expect(shown(container, 'stage-setup-sheet-unit-eyebrow')).toBe('WHAT THE EQUIPMENT SAYS');
    expect(container.querySelector('[testid="stage-setup-sheet-unit-kg"]')!.getAttribute('accessibilitystate')).toContain('selected:true');
    expect(container.querySelector('[testid="stage-setup-sheet-unit-lb"]')!.getAttribute('accessibilitystate')).toContain('selected:false');

    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-unit-lb"]')!);

    // After, at once and in place.
    expect(weightShown(container)).toBe('60');
    expect(shown(container, 'armed-set-weight-step-label')).toBe('5 lb');
    expect(shown(container, 'armed-set-step-hint')).toBe('Step 5 lb');
    expect(shown(container, 'armed-set-basis-caption')).toBe('lb, each leg, 120 lb a rep = 54.4 kg');
    expect(shown(container, 'stage-station-lines-last')).toContain('60 × 10');
    expect(shown(container, 'stage-station-lines-plan')).toContain('60');
    expect(shown(container, 'stage-station-lines-plan')).not.toContain('27.2');
    // The sheet follows: lb selected.
    expect(container.querySelector('[testid="stage-setup-sheet-unit-kg"]')!.getAttribute('accessibilitystate')).toContain('selected:false');
    expect(container.querySelector('[testid="stage-setup-sheet-unit-lb"]')!.getAttribute('accessibilitystate')).toContain('selected:true');
    // The draft takes the unit like a basis chosen by hand; no new block, no note, no history.
    const station = useWorkoutStore.getState().draft!.exercises[0];
    expect(station.loadUnit).toBe('lb');
    expect(station.setupTouched).toBe(true);
    expect(station.loadBasis).toBe('total');
    expect(useWorkoutStore.getState().draft!.exercises).toHaveLength(1);
    expect(container.querySelector('[testid="stage-setup-continuity-note"]')).toBeNull();
    expect(historyWrite).not.toHaveBeenCalled();
  });

  it('choosing a unit keeps the sets already logged on the station and starts no new block; the basis switch after it carries the unit; the save writes lb by name (run 17 path)', () => {
    seedFloorDraft([
      stationDraft('per-side', [
        { localId: 'set-1', position: 1, reps: 10, weight: 27.2, note: null },
      ]),
    ]);
    const { container } = renderFloor(queryClient('kg', unitHistory(2, 'kg', 'per-side', 27.2)));
    fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    fireEvent.click(container.querySelector('[testid="stage-setup-sheet-unit-lb"]')!);

    // Still one block; its set is untouched, stored in kilograms.
    const draft = useWorkoutStore.getState().draft!;
    expect(draft.exercises).toHaveLength(1);
    expect(draft.exercises[0].localId).toBe('ex-bss-1');
    expect(draft.exercises[0].sets).toHaveLength(1);
    expect(draft.exercises[0].sets[0].weight).toBe(27.2);
    expect(draft.exercises[0].loadUnit).toBe('lb');
    // The set row and the figure speak the station unit now: 27.2 kg is 60 lb.
    expect(shown(container, 'armed-set-basis-caption')).toBe('lb per hand, each leg, 240 lb a rep = 108.9 kg');

    // The save (run 17 path) writes lb for this station, by name.
    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(dto!.exercises.map((e) => [e.exerciseName, e.loadUnit, e.loadBasis])).toEqual([
      ['Bulgarian Split Squat', 'lb', 'per-side'],
    ]);
    expect(dto!.exercises[0].sets[0].weight).toBe(27.2);

    // A basis switch after the unit, with a set logged, starts the new block IN the chosen unit.
    fireEvent.click(container.querySelector('[testid="stage-basis-hint-switch"]')!);
    const after = useWorkoutStore.getState().draft!;
    expect(after.exercises).toHaveLength(2);
    expect(after.exercises[0].sets).toHaveLength(1);
    expect(after.exercises[1].loadUnit).toBe('lb');
    expect(after.exercises[1].loadBasis).toBe('total');
    // The new block reads total: its figure is the Today figure in that count (120 lb), in the chosen unit.
    expect(shown(container, 'armed-set-basis-caption')).toBe('lb, each leg, 239.8 lb a rep = 108.8 kg');
  });

  it('run 18b - a logged set of 28 lb on a pound setup prints 28 in the set row, with no unit word and no kilogram figure; the remove summary names the station unit; the control in kilograms is unchanged', () => {
    // The set is stored in kilograms (28 lb); the station speaks pounds.
    seedFloorDraft([
      stationDraft('per-side', [
        { localId: 'set-1', position: 1, reps: 10, weight: fromDisplayWeight(28, 'lb'), note: null },
      ]),
    ]);
    const pound = renderFloor(queryClient('kg', unitHistory(2, 'lb', 'per-side', 28)));
    expect(shown(pound.container, 'stage-set-figure-1')).toBe('28');
    expect(shown(pound.container, 'stage-set-row-1')).toContain(`${COPY_MULTIPLY} 10`);
    // The kilogram figure (12.7) is gone from the station's set row.
    expect(shown(pound.container, 'stage-set-row-1')).not.toContain('12.7');
    // No unit word on the row (D1); the cell's accessibility label names the station unit.
    expect(shown(pound.container, 'stage-set-row-1')).not.toContain('lb');
    expect(
      pound.container.querySelector('[testid="stage-set-row-1"]')?.getAttribute('accessibilitylabel'),
    ).toBe(`Set 1, 28 lb ${COPY_MULTIPLY} 10`);
    // The remove confirmation speaks the same figure in the same unit.
    fireEvent.click(pound.container.querySelector('[testid="stage-set-remove-1"]')!);
    expect(shown(pound.container, 'stage-set-remove-message')).toBe(`28 lb ${COPY_MULTIPLY} 10`);
    pound.unmount();

    // The control: a kilogram lifter on a kilogram setup, byte-identical to before.
    useWorkoutStore.getState().resetSession();
    seedFloorDraft([
      stationDraft('per-side', [
        { localId: 'set-1', position: 1, reps: 10, weight: 27.2, note: null },
      ]),
    ]);
    const kg = renderFloor(queryClient('kg', unitHistory(2, 'kg', 'per-side', 27.2)));
    expect(shown(kg.container, 'stage-set-figure-1')).toBe('27.2');
    expect(shown(kg.container, 'stage-set-row-1')).toContain(`${COPY_MULTIPLY} 10`);
    expect(
      kg.container.querySelector('[testid="stage-set-row-1"]')?.getAttribute('accessibilitylabel'),
    ).toBe(`Set 1, 27.2 kg ${COPY_MULTIPLY} 10`);
  });

  describe('run 20b - the lifter can say whether a rep is done on each side, and the station follows at once', () => {
    const selected = (container: HTMLElement, tid: string) =>
      container.querySelector(`[testid="${tid}"]`)?.getAttribute('accessibilitystate') ?? '';
    const openSheet = (container: HTMLElement) =>
      fireEvent.click(container.querySelector('[testid="stage-station-lines-setup"]')!);
    const liftDraft = (slug: string, basis: 'per-side' | 'total', sets: DraftExercise['sets'] = []): DraftExercise => ({
      ...bssDraftLike(),
      exerciseSlug: slug,
      exerciseName: SYSTEM_EXERCISES_BY_SLUG[slug].name,
      loadBasis: basis,
      sets,
    });

    it('run 20b - the section speaks the lift\'s own words from the catalog: Each leg at a time selected on Bulgarian Split Squat with its meta line; Both together selected on Lat Pulldown (Each arm at a time: its lats are upper body) and on Back Extension (Each side at a time); Each arm at a time selected on one-arm-dumbbell-row', () => {
      // Bulgarian Split Squat (family -unilateral): each-side by default, Each leg selected.
      seedFloorDraft([stationDraft('per-side')]);
      const squat = renderFloor(queryClient('lb', unitHistory(2, 'lb', 'per-side', 30)));
      openSheet(squat.container);
      expect(shown(squat.container, 'stage-setup-sheet-sides-eyebrow')).toBe('ONE SIDE AT A TIME');
      expect(shown(squat.container, 'stage-setup-sheet-sides-each-label')).toBe('Each leg at a time');
      expect(shown(squat.container, 'stage-setup-sheet-sides-both-label')).toBe('Both together');
      expect(selected(squat.container, 'stage-setup-sheet-sides-each')).toContain('selected:true');
      expect(selected(squat.container, 'stage-setup-sheet-sides-both')).toContain('selected:false');
      expect(shown(squat.container, 'stage-setup-sheet-sides-meta')).toBe('A rep is done on each side. Volume counts both.');
      expect(shown(squat.container, 'armed-set-basis-caption')).toBe('lb per hand, each leg, 120 lb a rep');
      squat.unmount();

      // Lat Pulldown (bilateral): Both together selected; by the binding
      // word rule (run 20a: primary muscles all upper body) its cell says
      // Each arm at a time. Back Extension (Back, lower-back) says Each side at a time.
      useWorkoutStore.getState().resetSession();
      seedFloorDraft([liftDraft('lat-pulldown', 'total')]);
      const lat = renderFloor(queryClient('lb', []));
      openSheet(lat.container);
      expect(shown(lat.container, 'stage-setup-sheet-sides-each-label')).toBe('Each arm at a time');
      expect(shown(lat.container, 'stage-setup-sheet-sides-both-label')).toBe('Both together');
      expect(selected(lat.container, 'stage-setup-sheet-sides-each')).toContain('selected:false');
      expect(selected(lat.container, 'stage-setup-sheet-sides-both')).toContain('selected:true');
      expect(shown(lat.container, 'stage-setup-sheet-sides-meta')).toBe('Both sides work in every rep.');
      lat.unmount();

      useWorkoutStore.getState().resetSession();
      seedFloorDraft([liftDraft('back-extension', 'total')]);
      const back = renderFloor(queryClient('lb', []));
      openSheet(back.container);
      expect(shown(back.container, 'stage-setup-sheet-sides-each-label')).toBe('Each side at a time');
      expect(selected(back.container, 'stage-setup-sheet-sides-both')).toContain('selected:true');
      back.unmount();

      // one-arm-dumbbell-row (the slug says one arm): Each arm at a time selected.
      useWorkoutStore.getState().resetSession();
      seedFloorDraft([liftDraft('one-arm-dumbbell-row', 'per-side')]);
      const row = renderFloor(queryClient('lb', []));
      openSheet(row.container);
      expect(shown(row.container, 'stage-setup-sheet-sides-each-label')).toBe('Each arm at a time');
      expect(selected(row.container, 'stage-setup-sheet-sides-each')).toContain('selected:true');
      expect(shown(row.container, 'stage-setup-sheet-sides-meta')).toBe('A rep is done on each side. Volume counts both.');
    });

    it('run 20b - choosing Both together on the split squat changes the caption to 30 lb per hand, 60 lb total; the typed figure stays 30; the sets logged stay; no new block; no history; the save writes false', () => {
      const historyWrite = vi.spyOn(WorkoutService, 'changeSetupLoadBasisTracked');
      seedFloorDraft([
        stationDraft('per-side', [
          { localId: 'set-1', position: 1, reps: 10, weight: fromDisplayWeight(30, 'lb'), note: null },
        ]),
      ]);
      const { container } = renderFloor(queryClient('lb', unitHistory(2, 'lb', 'per-side', 30)));
      // Before: the station counts both legs, the caption says so.
      typeWeight(container, '30');
      expect(weightShown(container)).toBe('30');
      expect(shown(container, 'armed-set-basis-caption')).toBe('lb per hand, each leg, 120 lb a rep');

      openSheet(container);
      expect(selected(container, 'stage-setup-sheet-sides-each')).toContain('selected:true');
      fireEvent.click(container.querySelector('[testid="stage-setup-sheet-sides-both"]')!);

      // After, at once and in place.
      expect(shown(container, 'armed-set-basis-caption')).toBe('lb per hand, 60 lb total');
      expect(shown(container, 'armed-set-basis-caption')).not.toContain('each leg');
      expect(weightShown(container)).toBe('30');
      // The sheet follows: Both together selected, its meta line.
      expect(selected(container, 'stage-setup-sheet-sides-each')).toContain('selected:false');
      expect(selected(container, 'stage-setup-sheet-sides-both')).toContain('selected:true');
      expect(shown(container, 'stage-setup-sheet-sides-meta')).toBe('Both sides work in every rep.');
      // The draft takes the sides like a basis chosen by hand: one block, its set untouched.
      const draft = useWorkoutStore.getState().draft!;
      expect(draft.exercises).toHaveLength(1);
      expect(draft.exercises[0].localId).toBe('ex-bss-1');
      expect(draft.exercises[0].sets).toHaveLength(1);
      expect(draft.exercises[0].sets[0].weight).toBe(fromDisplayWeight(30, 'lb'));
      expect(draft.exercises[0].eachSide).toBe(false);
      expect(draft.exercises[0].setupTouched).toBe(true);
      expect(draft.exercises[0].loadBasis).toBe('per-side');
      expect(draft.exercises[0].loadUnit).toBeNull();
      expect(container.querySelector('[testid="stage-setup-continuity-note"]')).toBeNull();
      expect(historyWrite).not.toHaveBeenCalled();
      // The save writes the chosen value, by name, never null.
      const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'lb' });
      expect(dto!.exercises.map((e) => [e.exerciseName, e.eachSide, e.loadBasis])).toEqual([
        ['Bulgarian Split Squat', false, 'per-side'],
      ]);
      // And back again, in place too.
      fireEvent.click(container.querySelector('[testid="stage-setup-sheet-sides-each"]')!);
      expect(shown(container, 'armed-set-basis-caption')).toBe('lb per hand, each leg, 120 lb a rep');
      expect(useWorkoutStore.getState().draft!.exercises[0].eachSide).toBe(true);
      expect(useWorkoutStore.getState().draft!.exercises).toHaveLength(1);
    });

    it('run 20b - choosing Each leg at a time on a bilateral lift (Leg Press) sets true, the caption carries the words, and the save writes true', () => {
      const historyWrite = vi.spyOn(WorkoutService, 'changeSetupLoadBasisTracked');
      // The lift's own history, so the plan arms a figure the lifter can type over.
      const legPressHistory = unitHistory(2, 'lb', 'total', 120).map((s) => ({
        ...s,
        exercises: s.exercises.map((e) => ({ ...e, exerciseId: 'ex-leg-press', exerciseName: 'Leg Press' })),
      }));
      seedFloorDraft([liftDraft('leg-press', 'total')]);
      const { container } = renderFloor(queryClient('lb', legPressHistory));
      typeWeight(container, '120');
      expect(weightShown(container)).toBe('120');
      expect(shown(container, 'armed-set-basis-caption')).toBe('lb total');
      openSheet(container);
      expect(shown(container, 'stage-setup-sheet-sides-each-label')).toBe('Each leg at a time');
      expect(selected(container, 'stage-setup-sheet-sides-both')).toContain('selected:true');
      fireEvent.click(container.querySelector('[testid="stage-setup-sheet-sides-each"]')!);
      expect(shown(container, 'armed-set-basis-caption')).toBe('lb, each leg, 240 lb a rep');
      expect(weightShown(container)).toBe('120');
      const station = useWorkoutStore.getState().draft!.exercises[0];
      expect(station.eachSide).toBe(true);
      expect(station.setupTouched).toBe(true);
      expect(useWorkoutStore.getState().draft!.exercises).toHaveLength(1);
      expect(container.querySelector('[testid="stage-setup-continuity-note"]')).toBeNull();
      expect(historyWrite).not.toHaveBeenCalled();
      expect(useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'lb' })!.exercises[0].eachSide).toBe(true);
      // Tapping the selected cell again changes nothing.
      fireEvent.click(container.querySelector('[testid="stage-setup-sheet-sides-each"]')!);
      expect(shown(container, 'armed-set-basis-caption')).toBe('lb, each leg, 240 lb a rep');
    });
  });
});
