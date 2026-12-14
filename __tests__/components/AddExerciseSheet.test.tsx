// __tests__/components/AddExerciseSheet.test.tsx
// Pins AddExerciseSheet (components/composed/ProgramEdit.tsx):
// sentence-case title, rule-field search with 22px glyph, wrapping
// 56px rows with plain-word zones, no coloured zone ticks, and the
// updated cap line (d16).

import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../context';
import { AddExerciseSheet } from '../../components/composed';
import { theme } from '../../constants';
import { SYSTEM_EXERCISES } from '../../shared/exercises';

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

describe('AddExerciseSheet (d16 search treatment and plain-word rows)', () => {
  it('renders "Add exercise" title, rule-field search, wrapping 56px rows with plain-word zones, no zone ticks, and updated cap line', () => {
    const onPick = vi.fn();
    const onOpenChange = vi.fn();

    const { container, getByText, queryByText } = render(
      <ThemeProvider>
        <AddExerciseSheet
          open
          onOpenChange={onOpenChange}
          excludeSlugs={new Set()}
          onPick={onPick}
          testID="program-add-picker"
        />
      </ThemeProvider>,
    );

    // Title reads "Add exercise" in muted label style.
    const title = getByText('Add exercise');
    expect(queryByText('ADD EXERCISE')).toBeNull();
    expect(flattenedStyle(title).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(title).fontSize).toBe(theme.typography.mobileEyebrow.fontSize);

    // Rule-field search with 22px glyph, muted when empty and unfocused.
    const searchInput = container.querySelector('[testid="program-add-picker-search"]');
    expect(searchInput).not.toBeNull();
    expect(reactProps(searchInput).placeholder).toBe('Search the catalog');
    expect(reactProps(searchInput).placeholderTextColor).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(searchInput).fontSize).toBe(theme.typography.mobileItemTitle.fontSize);

    const glyph = container.querySelector('search');
    expect(glyph).not.toBeNull();
    expect(reactProps(glyph).size).toBe(22);
    expect(reactProps(glyph).strokeWidth).toBe(2);
    expect(reactProps(glyph).color).toBe(theme.colors.light.textMuted);

    // First row: 56 tall, hairline bottom, wrapping name, plain-word zone, no zone tick.
    const firstLift = SYSTEM_EXERCISES[0];
    const firstRow = container.querySelector(`[testid="program-add-picker-pick-${firstLift.slug}"]`);
    expect(firstRow).not.toBeNull();
    expect(flattenedStyle(firstRow).minHeight).toBe(56);
    expect(flattenedStyle(firstRow).borderBottomWidth).toBe(1);
    expect(firstRow?.querySelectorAll('view').length).toBe(0);

    const texts = Array.from(firstRow!.querySelectorAll('text'));
    expect(texts).toHaveLength(2);
    expect(texts[0].textContent).toBe(firstLift.name);
    expect(reactProps(texts[0]).numberOfLines).toBeUndefined();
    expect(flattenedStyle(texts[0]).fontSize).toBe(theme.typography.mobileItemTitle.fontSize);
    expect(texts[1].textContent).toBe('Barbell');
    expect(flattenedStyle(texts[1]).fontSize).toBe(theme.typography.mobileMeta.fontSize);
    expect(flattenedStyle(texts[1]).color).toBe(theme.colors.light.textMuted);

    // Cap line uses colon grammar.
    const hiddenCount = SYSTEM_EXERCISES.length - 40;
    expect(getByText(`Narrow the search: ${hiddenCount} more hidden.`)).toBeTruthy();

    // Filtering and picking works; empty search shows honest line.
    setInputText(searchInput!, firstLift.name);
    expect(reactProps(glyph).color).toBe(theme.colors.light.text);
    fireEvent.click(container.querySelector(`[testid="program-add-picker-pick-${firstLift.slug}"]`)!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onPick).toHaveBeenCalledWith(firstLift.slug, firstLift.name);

    setInputText(searchInput!, 'zzzz-no-such-lift');
    expect(getByText('Nothing in the catalog matches.')).toBeTruthy();
  });
});
