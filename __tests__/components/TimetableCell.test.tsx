// __tests__/components/TimetableCell.test.tsx
// State and layout tests for the TimetableCell primitive.

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { TimetableCell } from '../../components/primitives';
import { theme } from '../../constants';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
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

describe('TimetableCell', () => {
  it('renders done state with cardAlt background, ink text, and optional PR tag', () => {
    const { container, getByText } = render(
      <Wrap>
        <TimetableCell state="done" primary="300" secondary="× 12" record testID="cell-done" />
      </Wrap>,
    );

    const cell = container.querySelector('[testid="cell-done"]');
    const style = flattenedStyle(cell);
    expect(style.minHeight).toBe(64);
    expect(style.backgroundColor).toBe(theme.colors.light.cardAlt);
    expect(style.borderWidth).toBe(1);
    expect(style.borderColor).toBe(theme.colors.light.border);
    expect(style.borderRadius).toBe(0);

    const primary = getByText('300');
    expect(flattenedStyle(primary).color).toBe(theme.colors.light.text);
    expect(flattenedStyle(primary).fontSize).toBe(16);
    expect(flattenedStyle(primary).fontWeight).toBe('700');

    const secondary = getByText('× 12');
    expect(flattenedStyle(secondary).fontSize).toBe(theme.typography.mobileLedger.fontSize);

    expect(getByText('PR')).toBeTruthy();
  });

  it('renders live state with 2px brand border and brand text', () => {
    const { container, getByText } = render(
      <Wrap>
        <TimetableCell state="live" primary="215" secondary="× 15" testID="cell-live" />
      </Wrap>,
    );

    const cell = container.querySelector('[testid="cell-live"]');
    const style = flattenedStyle(cell);
    expect(style.backgroundColor).toBe('transparent');
    expect(style.borderWidth).toBe(2);
    expect(style.borderColor).toBe(theme.colors.light.brand);
    expect(flattenedStyle(getByText('215')).color).toBe(theme.colors.light.brand);
    expect(flattenedStyle(getByText('× 15')).color).toBe(theme.colors.light.brand);
  });

  // d24 — the add cell (a set beyond the plan, optional) goes quiet: a 1px
  // hairline and muted ink on both lines. Red stays the live cell's alone.
  it('renders add state quiet: 1px hairline border and muted text on both lines (d24)', () => {
    const { container, getByText } = render(
      <Wrap>
        <TimetableCell state="add" primary="× 10–12" secondary="Add set" testID="cell-add" />
      </Wrap>,
    );

    const cell = container.querySelector('[testid="cell-add"]');
    const style = flattenedStyle(cell);
    expect(style.backgroundColor).toBe('transparent');
    expect(style.borderWidth).toBe(1);
    expect(style.borderColor).toBe(theme.colors.light.border);
    expect(flattenedStyle(getByText('× 10–12')).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(getByText('Add set')).color).toBe(theme.colors.light.textMuted);
    expect(style.borderColor).not.toBe(theme.colors.light.brand);
    expect(flattenedStyle(getByText('Add set')).color).not.toBe(theme.colors.light.brand);
  });

  it('renders planned state with transparent ground and muted text', () => {
    const { container, getByText, queryByText } = render(
      <Wrap>
        <TimetableCell state="planned" primary="Set 3" secondary="× 8–10" testID="cell-planned" />
      </Wrap>,
    );

    const cell = container.querySelector('[testid="cell-planned"]');
    const style = flattenedStyle(cell);
    expect(style.backgroundColor).toBe('transparent');
    expect(style.borderWidth).toBe(1);
    expect(flattenedStyle(getByText('Set 3')).color).toBe(theme.colors.light.textMuted);
    expect(queryByText('PR')).toBeNull();
  });

  it('renders empty state with transparent ground and no text', () => {
    const { container, queryByText } = render(
      <Wrap>
        <TimetableCell state="empty" primary="300" secondary="× 10" record testID="cell-empty" />
      </Wrap>,
    );

    const cell = container.querySelector('[testid="cell-empty"]');
    const style = flattenedStyle(cell);
    expect(style.backgroundColor).toBe('transparent');
    expect(queryByText('300')).toBeNull();
    expect(queryByText('× 10')).toBeNull();
    expect(queryByText('PR')).toBeNull();
  });
});
