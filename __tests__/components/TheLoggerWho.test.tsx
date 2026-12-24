// __tests__/components/TheLoggerWho.test.tsx
// TRAIN TOGETHER (P2): the switch at the top of the dock - `You` and the
// partner, the kit's segment style, role radio, the selected cell marked,
// one tap flips - and the dock's height with the switch at both phone
// sizes (the 490 budget on the small phone still holds).

import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import * as RN from 'react-native';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { theme } from '../../constants';
import {
  TheLogger,
  loggerDockHeight,
  WHO_SWITCH_HEIGHT,
  type LoggerWho,
} from '../../components/composed/TheLogger';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

function flattenedStyle(el: Element | null): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  const raw = (el as unknown as Record<string, { style?: unknown }>)[key]?.style;
  const out: Record<string, unknown> = {};
  const visit = (s: unknown) => {
    if (!s) return;
    if (Array.isArray(s)) s.forEach(visit);
    else if (typeof s === 'object') Object.assign(out, s);
  };
  visit(raw);
  return out;
}

const base = {
  setNumber: 1,
  weight: 100,
  reps: 10,
  unit: 'lb' as const,
  onLog: () => {},
  onChangeWeight: () => {},
  onChangeReps: () => {},
};

afterEach(() => vi.restoreAllMocks());

describe('TheLogger - the switch (train together, P2)', () => {
  it('renders nothing of the switch without a partner attached', () => {
    const { container } = render(
      <Wrap>
        <TheLogger {...base} testID="w" />
      </Wrap>,
    );
    expect(container.querySelector('[testid="logger-who"]')).toBeNull();
  });

  it('renders You and the partner as a radiogroup, the selected cell marked, and one tap flips', () => {
    const onSelect = vi.fn();
    const who: LoggerWho = { partner: 'Tina', selected: 'you', onSelect };
    const { container } = render(
      <Wrap>
        <TheLogger {...base} who={who} testID="w" />
      </Wrap>,
    );
    const group = container.querySelector('[testid="logger-who"]')!;
    expect(group.getAttribute('accessibilityrole')).toBe('radiogroup');
    expect(container.querySelector('[testid="logger-who-you"]')?.getAttribute('accessibilityrole')).toBe('radio');
    expect(container.querySelector('[testid="logger-who-you"] text')?.textContent).toBe('You');
    expect(container.querySelector('[testid="logger-who-partner"] text')?.textContent).toBe('Tina');
    // P4 - the cell itself says so: a radio is checked, never selected.
    // accessibilityState is the native read; RN-web 0.21 renders nothing
    // for it, so the hyphenated aria prop is what reaches the DOM
    // (createDOMProps: aria-checked <- props['aria-checked']).
    expect(container.querySelector('[testid="logger-who-you"]')?.getAttribute('aria-checked')).toBe('true');
    expect(container.querySelector('[testid="logger-who-partner"]')?.getAttribute('aria-checked')).toBe('false');
    expect(container.querySelector('[testid="logger-who-you"]')?.getAttribute('aria-selected')).toBeNull();
    expect(container.querySelector('[testid="logger-who-you"]')?.getAttribute('accessibilitystate')).toBe('checked:true');
    expect(container.querySelector('[testid="logger-who-partner"]')?.getAttribute('accessibilitystate')).toBe('checked:false');
    // No `selected` is left on the DOM (the radio's state is `checked`;
    // accessibilityState is the native read, Q30: selected there too, the
    // kit segment's grammar).
    expect(container.querySelector('[testid="logger-who"] [aria-selected]')).toBeNull();
    // The kit's segment in ink (Q30): a 40 tall hairline-framed track,
    // the chosen cell the BLACK plate, the other the paper - no red.
    const groupStyle = flattenedStyle(group);
    expect(groupStyle.height).toBe(WHO_SWITCH_HEIGHT);
    expect(groupStyle.borderWidth).toBe(1);
    expect(flattenedStyle(container.querySelector('[testid="logger-who-you"]')).backgroundColor).toBe(theme.colors.light.text);
    expect(flattenedStyle(container.querySelector('[testid="logger-who-partner"]')).backgroundColor).toBe('transparent');
    expect(flattenedStyle(container.querySelector('[testid="logger-who-you"] text')).color).toBe(theme.colors.light.textOnBrand);
    expect(flattenedStyle(container.querySelector('[testid="logger-who-partner"] text')).color).toBe(theme.colors.light.textMuted);
    // The switch sits above the exchange slot (the rest band's home).
    const plate = container.querySelector('[testid="w"]')!;
    expect(plate.firstElementChild?.getAttribute('testid')).toBe('logger-who');

    fireEvent.click(container.querySelector('[testid="logger-who-partner"]')!);
    expect(onSelect).toHaveBeenCalledWith('partner');
    // The selected cell is not re-selectable (it is already the side).
    onSelect.mockClear();
    fireEvent.click(container.querySelector('[testid="logger-who-you"]')!);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('the dock grows by exactly the switch row at both phone sizes, and the small phone stays inside the 490 budget', () => {
    expect(WHO_SWITCH_HEIGHT).toBe(40);
    // The plain dock: 347 / 377.
    expect(loggerDockHeight(667, 'total').dock).toBe(347);
    expect(loggerDockHeight(844, 'total').dock).toBe(377);
    // With the switch: 387 / 417.
    expect(loggerDockHeight(667, 'total', false, false, false, 1, true)).toEqual({ compact: true, dock: 387 });
    expect(loggerDockHeight(844, 'total', false, false, false, 1, true)).toEqual({ compact: false, dock: 417 });
    // The tallest dock with the switch (per hand, both links, a two-line
    // sentence): 429 + 40 = 469 on the small phone - inside 490.
    const tall = loggerDockHeight(667, 'per-side', true, false, true, 2, true);
    expect(tall.dock).toBe(469);
    expect(tall.dock).toBeLessThanOrEqual(490);
    expect(loggerDockHeight(844, 'per-side', true, false, true, 2, true).dock).toBe(499);

    // The rendered dock at 375x667: the switch row is 40 tall and the
    // slot keeps its compact height below it.
    vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width: 375, height: 667, scale: 2, fontScale: 1 });
    const { container } = render(
      <Wrap>
        <TheLogger {...base} who={{ partner: 'Tina', selected: 'you', onSelect: () => {} }} testID="w" />
      </Wrap>,
    );
    expect(flattenedStyle(container.querySelector('[testid="logger-who"]')).height).toBe(40);
    expect(flattenedStyle(container.querySelector('[testid="w-exchange-slot"]')).height).toBe(213);
  });
});
