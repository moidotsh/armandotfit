// __tests__/components/InkRail.test.tsx
// Pins the swap bench (InkRail) search treatment, full-catalog search,
// ranked-first ordering, non-ranked why-lines, and wrapping rows (d16).

import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../context';
import { InkRail } from '../../components/composed';
import { theme } from '../../constants';
import { rankAlternatives } from '../../services';
import {
  EQUIPMENT_DISPLAY_NAMES,
  MUSCLE_DISPLAY_NAMES,
  SYSTEM_EXERCISES_BY_SLUG,
  equipmentSlugs,
  type EquipmentSlug,
  type MuscleSlug,
} from '../../shared/exercises';
import { joinFacts } from '../../utils';

function reactProps(el: Element | null | undefined): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  return ((el as unknown as Record<string, unknown>)[key] ?? {}) as Record<string, unknown>;
}

function flattenedStyle(el: Element | null | undefined): Record<string, unknown> {
  const raw = reactProps(el).style;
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

function setInputText(el: Element, text: string) {
  const onChangeText = reactProps(el).onChangeText;
  if (typeof onChangeText !== 'function') {
    throw new Error('TextInput element has no onChangeText prop');
  }
  act(() => {
    (onChangeText as (value: string) => void)(text);
  });
}

function triggerInputFocus(el: Element, focused: boolean) {
  const handler = reactProps(el)[focused ? 'onFocus' : 'onBlur'];
  if (typeof handler !== 'function') {
    throw new Error(`TextInput element has no ${focused ? 'onFocus' : 'onBlur'} prop`);
  }
  act(() => {
    (handler as () => void)();
  });
}

describe('InkRail (swap bench search and wrapping)', () => {
  it('renders the ranked list with CURRENT and DEFAULT marks when query is empty, with no line caps', () => {
    const current = SYSTEM_EXERCISES_BY_SLUG['incline-barbell-press'];
    const programmed = SYSTEM_EXERCISES_BY_SLUG['flat-dumbbell-bench-press'];
    const ranked = rankAlternatives(current, 6);
    const onSwap = vi.fn();
    const onOpenChange = vi.fn();

    const { container, getByText } = render(
      <ThemeProvider>
        <InkRail
          currentSlug={current.slug}
          programmed={{ slug: programmed.slug, name: programmed.name }}
          open
          onOpenChange={onOpenChange}
          onSwap={onSwap}
          testID="live-swap-picker"
        />
      </ThemeProvider>,
    );

    const searchInput = container.querySelector('[testid="live-swap-picker-search"]');
    expect(searchInput).not.toBeNull();
    expect(searchInput?.getAttribute('accessibilitylabel')).toBe('Search all lifts');
    expect(reactProps(searchInput).placeholder).toBe('Search the catalog');
    expect(reactProps(searchInput).placeholderTextColor).toBe(theme.colors.light.textMuted);

    // Search glyph starts muted when empty and unfocused, turns ink on focus.
    const glyph = container.querySelector('search');
    expect(glyph).not.toBeNull();
    expect(reactProps(glyph).size).toBe(22);
    expect(reactProps(glyph).strokeWidth).toBe(2);
    expect(reactProps(glyph).color).toBe(theme.colors.light.textMuted);

    triggerInputFocus(searchInput!, true);
    expect(reactProps(glyph).color).toBe(theme.colors.light.text);
    triggerInputFocus(searchInput!, false);
    expect(reactProps(glyph).color).toBe(theme.colors.light.textMuted);

    // Current, Default, and every ranked alternative render.
    expect(getByText(current.name)).toBeTruthy();
    expect(getByText('CURRENT')).toBeTruthy();
    expect(getByText(`↺ ${programmed.name}`)).toBeTruthy();
    expect(getByText('DEFAULT')).toBeTruthy();
    for (const alt of ranked) {
      if (alt.exercise.slug === programmed.slug) continue;
      const nameNode = getByText(alt.exercise.name);
      expect(reactProps(nameNode).numberOfLines).toBeUndefined();
    }

    // No text node inside the rows carries a line cap, and no coloured zone ticks render.
    expect(container.querySelectorAll('[testid*="-tick-"]')).toHaveLength(0);
    const rowPressables = Array.from(container.querySelectorAll('scrollview pressable'));
    expect(rowPressables.length).toBeGreaterThan(1);
    for (const row of rowPressables) {
      expect(row.querySelectorAll('view')).toHaveLength(1);
      for (const textNode of Array.from(row.querySelectorAll('text'))) {
        expect(reactProps(textNode).numberOfLines).toBeUndefined();
      }
    }
  });

  it('searches the full catalog (ranked first, rest after, excluding current), prints muscles/equipment why-line for non-ranked lifts, and calls onSwap on pick', () => {
    const current = SYSTEM_EXERCISES_BY_SLUG['incline-barbell-press'];
    const nonRankedTarget = SYSTEM_EXERCISES_BY_SLUG['standing-machine-calf-raise'];
    const rankedSlugs = new Set(rankAlternatives(current, 6).map((r) => r.exercise.slug));
    expect(rankedSlugs.has(nonRankedTarget.slug)).toBe(false);

    const onSwap = vi.fn();
    const onOpenChange = vi.fn();

    const { container, getByText, queryByText } = render(
      <ThemeProvider>
        <InkRail
          currentSlug={current.slug}
          open
          onOpenChange={onOpenChange}
          onSwap={onSwap}
          testID="live-swap-picker"
        />
      </ThemeProvider>,
    );

    const searchInput = container.querySelector('[testid="live-swap-picker-search"]');
    expect(searchInput).not.toBeNull();

    // Query for a non-ranked catalog lift.
    setInputText(searchInput!, nonRankedTarget.name.toLowerCase());
    const glyph = container.querySelector('search');
    expect(reactProps(glyph).color).toBe(theme.colors.light.text);

    // Current lift is excluded; Standing Calf Raise renders with its muscles + equipment why-line.
    expect(queryByText(current.name)).toBeNull();
    const matchName = getByText(nonRankedTarget.name);
    expect(matchName).toBeTruthy();

    const expectedWhy = joinFacts(
      [
        ...nonRankedTarget.primaryMuscles
          .map((m) => MUSCLE_DISPLAY_NAMES[m as MuscleSlug])
          .filter(Boolean)
          .slice(0, 2),
        ...equipmentSlugs(nonRankedTarget)
          .map((e) => EQUIPMENT_DISPLAY_NAMES[e as EquipmentSlug])
          .filter(Boolean)
          .slice(0, 1),
      ].map((s) => s.toLowerCase()),
    );
    expect(expectedWhy.length).toBeGreaterThan(0);
    expect(container.textContent).toContain(expectedWhy);

    // Picking the non-ranked lift calls onSwap with the exact bench payload and closes the sheet.
    const row = matchName.closest('pressable');
    expect(row).not.toBeNull();
    fireEvent.click(row!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSwap).toHaveBeenCalledWith({
      exerciseName: nonRankedTarget.name,
      exerciseSlug: nonRankedTarget.slug,
    });
  });

  it('orders ranked matches ahead of non-ranked catalog matches and excludes current exercise', () => {
    const current = SYSTEM_EXERCISES_BY_SLUG['incline-barbell-press'];
    const rankedMatches = rankAlternatives(current, 6).filter((a) =>
      a.exercise.name.toLowerCase().includes('barbell'),
    );
    expect(rankedMatches.length).toBeGreaterThan(0);

    const { container, queryByText } = render(
      <ThemeProvider>
        <InkRail
          currentSlug={current.slug}
          open
          onOpenChange={vi.fn()}
          onSwap={vi.fn()}
          testID="live-swap-picker"
        />
      </ThemeProvider>,
    );

    const searchInput = container.querySelector('[testid="live-swap-picker-search"]')!;
    setInputText(searchInput, 'barbell');

    // Current exercise is excluded from search results.
    expect(queryByText(current.name)).toBeNull();

    const rowPressables = Array.from(container.querySelectorAll('scrollview pressable'));
    const labels = rowPressables.map((el) => el.getAttribute('accessibilitylabel') ?? '');
    expect(labels.length).toBeGreaterThan(rankedMatches.length);
    for (let i = 0; i < rankedMatches.length; i += 1) {
      expect(labels[i]).toBe(`Swap to ${rankedMatches[i].exercise.name}`);
    }

    // Empty query result prints the honest miss line.
    setInputText(searchInput, 'zzzz-no-such-lift');
    expect(container.textContent).toContain('Nothing in the catalog matches.');

    // Rule field has no box, suppresses platform focus ring on web, and is at least 44px tall.
    expect(flattenedStyle(searchInput).minHeight).toBeGreaterThanOrEqual(44);
    expect(flattenedStyle(searchInput).borderWidth).toBe(0);
    expect(flattenedStyle(searchInput).outlineWidth).toBe(0);
    expect(flattenedStyle(searchInput).outlineStyle).toBe('none');
  });
});
