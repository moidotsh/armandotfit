// __tests__/components/RegisterLine.test.tsx
// Tests for RegisterLine's sublabel prop (D2), non-shrinking figure (D1),
// and Floor's board row splitting helper (D3).

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { RegisterLine } from '../../components/composed';
import { floorBoardRowParts } from '../../components/composed/Floor';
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

describe('RegisterLine — sublabel and non-shrinking figure', () => {
  const LONG_SETUP = 'underhand, lat bar, dual pulley';

  it('renders without a sublabel exactly as a single row, with a non-shrinking figure', () => {
    const { container, getByText } = render(
      <Wrap>
        <RegisterLine
          label="Dumbbell Curl"
          figure="28 × 12"
          testID="plain-row"
          figureTestID="plain-fig"
        />
      </Wrap>,
    );

    const row = container.querySelector('[testid="plain-row"]')!;
    const texts = row.querySelectorAll('text');
    expect(texts).toHaveLength(2);
    expect(getByText('Dumbbell Curl')).toBeTruthy();

    const figEl = container.querySelector('[testid="plain-fig"]');
    expect(figEl?.textContent).toBe('28 × 12');
    const figStyle = flattenedStyle(figEl);
    expect(figStyle.flexShrink).toBe(0);
    expect(figStyle.flexGrow).toBe(0);
  });

  it('renders a long sublabel underneath in muted mobileLedger style with no line clamp', () => {
    const { container, getByText } = render(
      <Wrap>
        <RegisterLine
          label="Lat Pulldown"
          sublabel={LONG_SETUP}
          figure="300 → 300 · +0%"
          testID="setup-row"
          figureTestID="setup-fig"
        />
      </Wrap>,
    );

    const labelEl = getByText('Lat Pulldown');
    const sublabelEl = getByText(LONG_SETUP);
    const figEl = container.querySelector('[testid="setup-fig"]');

    // Sublabel is never clamped to one line.
    expect(sublabelEl.getAttribute('numberoflines')).toBeNull();
    const subStyle = flattenedStyle(sublabelEl);
    expect(subStyle.fontSize).toBe(theme.typography.mobileLedger.fontSize);
    expect(subStyle.lineHeight).toBe(theme.typography.mobileLedger.lineHeight);
    expect(subStyle.fontFamily).toBe(theme.typography.mobileLedger.fontFamily);
    expect(subStyle.color).toBe(theme.colors.light.textMuted);

    // Label stays separate from the setup and yields space; figure never shrinks.
    expect(labelEl.textContent).toBe('Lat Pulldown');
    expect(flattenedStyle(labelEl).flexShrink).toBe(1);
    expect(flattenedStyle(figEl).flexShrink).toBe(0);
    expect(flattenedStyle(figEl).flexGrow).toBe(0);
    expect(figEl?.textContent).toBe('300 → 300 · +0%');
  });

  it('renders monoPrefix, movement name, unclamped sublabel, and non-shrinking figure together', () => {
    const { container, getByText } = render(
      <Wrap>
        <RegisterLine
          monoPrefix="12-03"
          label="Lat Pulldown"
          sublabel={LONG_SETUP}
          figure="300 × 9"
          testID="pr-row"
          figureTestID="pr-fig"
        />
      </Wrap>,
    );

    const prefixEl = getByText('12-03');
    const labelEl = getByText('Lat Pulldown');
    const sublabelEl = getByText(LONG_SETUP);
    const figEl = container.querySelector('[testid="pr-fig"]');

    expect(flattenedStyle(prefixEl).flexShrink).toBe(0);
    expect(labelEl.textContent).toBe('Lat Pulldown');
    expect(sublabelEl.getAttribute('numberoflines')).toBeNull();
    expect(figEl?.textContent).toBe('300 × 9');
    expect(flattenedStyle(figEl).flexShrink).toBe(0);
  });

  it('keeps pressable rows interactive when sublabel is present', () => {
    const onPress = vi.fn();
    const { container, getByText } = render(
      <Wrap>
        <RegisterLine
          label="Lat Pulldown"
          sublabel={LONG_SETUP}
          figure="2/3"
          onPress={onPress}
          testID="board-row"
        />
      </Wrap>,
    );

    expect(getByText(LONG_SETUP).getAttribute('numberoflines')).toBeNull();
    const btn = container.querySelector('[testid="board-row"]') as HTMLElement;
    fireEvent.click(btn);
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('floorBoardRowParts — Floor board RegisterLine sublabel derivation', () => {
  it('omits sublabel for a single block and splits long setup labels for duplicate movements', () => {
    const blocks = [
      { exerciseName: 'Dumbbell Curl', setupLabel: 'seated' },
      { exerciseName: 'Lat Pulldown', setupLabel: 'underhand, lat bar, dual pulley' },
      { exerciseName: 'Lat Pulldown', setupLabel: null },
    ];

    expect(floorBoardRowParts(blocks, 0)).toEqual({
      label: 'Dumbbell Curl',
      sublabel: null,
      fullLabel: 'Dumbbell Curl',
    });

    expect(floorBoardRowParts(blocks, 1)).toEqual({
      label: 'Lat Pulldown',
      sublabel: 'underhand, lat bar, dual pulley',
      fullLabel: 'Lat Pulldown \u00B7 underhand, lat bar, dual pulley',
    });

    expect(floorBoardRowParts(blocks, 2)).toEqual({
      label: 'Lat Pulldown',
      sublabel: 'plain setup',
      fullLabel: 'Lat Pulldown \u00B7 plain setup',
    });
  });
});
