// __tests__/components/SetupSheet.test.tsx
// Tests for SetupSheet: movement setups list with last weight/reps/verdict/
// recency, current marker, choosing a setup, plain choice, new setup input
// (48-char cap + normalization), load basis switch (locked on barbell), and
// editable station note.

import { describe, it, expect, vi } from 'vitest';
import { act, render, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { SetupSheet } from '../../components/composed';
import { COPY_MULTIPLY, deriveSetupList, type PlanSession } from '../../services';
import { fromDisplayWeight, joinFacts } from '../../utils';
import { theme } from '../../constants';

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
