// __tests__/components/InkRail.test.tsx
// Pins the swap bench (InkRail) search treatment, full-catalog search,
// ranked-first ordering, non-ranked why-lines, and wrapping rows (d16);
// and the body-part chips (d21): Same muscles first and selected on every
// open, the seven regions in order, a region's lifts ranked by the one
// scorer with WHY lines, a query narrowed inside the region, the honest
// miss line, the reset on reopen, the swap payload, and the 44px chip
// touch box.

import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../context';
import { InkRail } from '../../components/composed';
import { theme } from '../../constants';
import { rankAlternatives, rankCandidates } from '../../services';
import {
  EQUIPMENT_DISPLAY_NAMES,
  MUSCLE_DISPLAY_NAMES,
  MUSCLE_TO_REGION,
  REGION_MUSCLES,
  SYSTEM_EXERCISES,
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

/** The bench ROWS — the pressables inside the scroll that are not chips. */
function benchRows(container: HTMLElement): Element[] {
  return Array.from(container.querySelectorAll('scrollview pressable')).filter(
    (el) => !(el.getAttribute('testid') ?? '').includes('-chip-'),
  );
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
    const rowPressables = benchRows(container);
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

    const rowPressables = benchRows(container);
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

describe('InkRail (body-part chips, d21)', () => {
  const CHEST_KEYS = REGION_MUSCLES.Chest;

  function chip(container: HTMLElement, testID: string): HTMLElement {
    const el = container.querySelector(`[testid="live-swap-picker-${testID}"]`);
    if (!el) throw new Error(`no chip ${testID}`);
    return el as HTMLElement;
  }

  it('opens on Same muscles: that chip is selected, and the default list is exactly the old bench', () => {
    const current = SYSTEM_EXERCISES_BY_SLUG['incline-barbell-press'];
    const ranked = rankAlternatives(current, 6);
    const { container, getByText } = render(
      <ThemeProvider>
        <InkRail currentSlug={current.slug} open onOpenChange={vi.fn()} onSwap={vi.fn()} testID="live-swap-picker" />
      </ThemeProvider>,
    );

    const same = chip(container, 'chip-same');
    expect(same.getAttribute('accessibilitylabel')).toBe('Show same-muscle lifts');
    expect(same.getAttribute('accessibilitystate')).toBe('selected:true');
    expect(same.textContent).toBe('Same muscles');
    // No region chip is selected.
    for (const el of Array.from(container.querySelectorAll('[testid^="live-swap-picker-chip-"]'))) {
      if (el === same) continue;
      expect(el.getAttribute('accessibilitystate')).toBe('selected:false');
    }

    // The default list is unchanged: current row, six ranked alternatives,
    // no default row without a strayed slot, no region lifts.
    const rows = benchRows(container);
    expect(rows.map((el) => el.getAttribute('accessibilitylabel'))).toEqual([
      `${current.name}, current`,
      ...ranked.map((r) => `Swap to ${r.exercise.name}`),
    ]);
    expect(getByText('CURRENT')).toBeTruthy();
    expect(container.querySelectorAll('[testid="live-swap-picker-chip-"]')).toHaveLength(0);
  });

  it('prints the seven region chips in order, with the regions\' whole words, each naming a REGION_MUSCLES key', () => {
    const current = SYSTEM_EXERCISES_BY_SLUG['incline-barbell-press'];
    const { container } = render(
      <ThemeProvider>
        <InkRail currentSlug={current.slug} open onOpenChange={vi.fn()} onSwap={vi.fn()} testID="live-swap-picker" />
      </ThemeProvider>,
    );

    const chips = Array.from(
      container.querySelectorAll('[testid^="live-swap-picker-chip-"]'),
    ) as HTMLElement[];
    expect(
      chips.map((el) => [
        el.getAttribute('testid'),
        el.textContent,
        el.getAttribute('accessibilitylabel'),
      ]),
    ).toEqual([
      ['live-swap-picker-chip-same', 'Same muscles', 'Show same-muscle lifts'],
      ['live-swap-picker-chip-chest', 'Chest', 'Show Chest lifts'],
      ['live-swap-picker-chip-back', 'Back', 'Show Back lifts'],
      ['live-swap-picker-chip-delt', 'Shoulders', 'Show Shoulders lifts'],
      ['live-swap-picker-chip-arm', 'Arms', 'Show Arms lifts'],
      ['live-swap-picker-chip-upper-leg', 'Legs', 'Show Legs lifts'],
      ['live-swap-picker-chip-lower-leg', 'Calves', 'Show Calves lifts'],
      ['live-swap-picker-chip-core', 'Core', 'Show Core lifts'],
    ]);
    // The slug table names real regions: the seven keys REGION_MUSCLES holds, no more, no less.
    const keyFor = { chest: 'Chest', back: 'Back', delt: 'Delt', arm: 'Arm', 'upper-leg': 'Upper Leg', 'lower-leg': 'Lower Leg', core: 'Core' };
    const named = chips.slice(1).map((el) => keyFor[el.getAttribute('testid')!.replace('live-swap-picker-chip-', '') as keyof typeof keyFor]);
    expect(new Set(named)).toEqual(new Set(Object.keys(REGION_MUSCLES)));

    // The chip row wraps and never scrolls; each chip is 32 tall with a 44px touch box.
    const chipRow = container.querySelector('[testid="live-swap-picker-chips"]');
    expect(flattenedStyle(chipRow).flexWrap).toBe('wrap');
    expect(reactProps(chipRow).horizontal).toBeUndefined();
    for (const el of chips) {
      const style = flattenedStyle(el);
      const hitSlop = reactProps(el).hitSlop as { top: number; bottom: number } | undefined;
      expect(Number(style.minHeight)).toBe(32);
      expect(Number(style.borderRadius)).toBe(0);
      expect(Number(style.borderWidth)).toBe(1);
      expect(style.flexDirection).toBeUndefined();
      expect(hitSlop).toEqual({ top: 6, bottom: 6 });
      // The touch box: visual 32 + 6 + 6 = 44 (design law 3).
      expect(Number(style.minHeight) + hitSlop!.top + hitSlop!.bottom).toBeGreaterThanOrEqual(44);
      // The chosen chip is an ink field with paper text; the rest are hairline-framed on the ground.
      const selected = el.getAttribute('accessibilitystate') === 'selected:true';
      expect(style.backgroundColor).toBe(selected ? theme.colors.light.text : theme.colors.light.card);
      expect(style.borderColor).toBe(selected ? theme.colors.light.text : theme.colors.light.border);
      const textStyle = flattenedStyle(el.querySelector('text'));
      expect(textStyle.color).toBe(selected ? theme.colors.light.background : theme.colors.light.textSecondary);
      expect(textStyle.fontSize).toBe(theme.typography.mobileEyebrow.fontSize);
    }
    expect(Number(flattenedStyle(chipRow).columnGap)).toBe(8);
    expect(Number(flattenedStyle(chipRow).rowGap)).toBe(8);
  });

  it('choosing Chest from Bulgarian Split Squat lists only lifts with a chest-region primary muscle, ranked by the one scorer, each with a WHY line; the current row stays on top', () => {
    const current = SYSTEM_EXERCISES_BY_SLUG['bulgarian-split-squat'];
    expect(current.primaryMuscles.some((m) => CHEST_KEYS.includes(m))).toBe(false);
    const { container, getByText, queryByText } = render(
      <ThemeProvider>
        <InkRail currentSlug={current.slug} open onOpenChange={vi.fn()} onSwap={vi.fn()} testID="live-swap-picker" />
      </ThemeProvider>,
    );

    fireEvent.click(chip(container, 'chip-chest'));
    expect(chip(container, 'chip-chest').getAttribute('accessibilitystate')).toBe('selected:true');
    expect(chip(container, 'chip-same').getAttribute('accessibilitystate')).toBe('selected:false');

    const rows = benchRows(container);
    // The current exercise's row stays on top and is not offered as a swap.
    expect(rows[0].getAttribute('accessibilitylabel')).toBe(`${current.name}, current`);
    expect(getByText('CURRENT')).toBeTruthy();
    expect(queryByText('DEFAULT')).toBeNull();

    // Every other row is a Chest lift, in the scorer's order.
    const chestLifts = SYSTEM_EXERCISES.filter((e) =>
      e.primaryMuscles.some((m) => MUSCLE_TO_REGION[m] === 'Chest'),
    );
    const expected = rankCandidates(chestLifts, current).map((r) => r.exercise);
    const swapRows = rows.slice(1);
    expect(swapRows.length).toBe(chestLifts.length);
    expect(swapRows.map((el) => el.getAttribute('accessibilitylabel'))).toEqual(
      expected.map((e) => `Swap to ${e.name}`),
    );
    for (const row of swapRows) {
      const texts = Array.from(row.querySelectorAll('text')).map((t) => t.textContent ?? '');
      // Name + WHY line, and the line is the lift's own catalog line.
      expect(texts).toHaveLength(2);
      const name = (row.getAttribute('accessibilitylabel') ?? '').replace('Swap to ', '');
      const lift = SYSTEM_EXERCISES.find((e) => e.name === name)!;
      expect(texts[0]).toBe(lift.name);
      const why = joinFacts(
        [
          ...lift.primaryMuscles.map((m) => MUSCLE_DISPLAY_NAMES[m as MuscleSlug]).filter(Boolean).slice(0, 2),
          ...equipmentSlugs(lift).map((e) => EQUIPMENT_DISPLAY_NAMES[e as EquipmentSlug]).filter(Boolean).slice(0, 1),
        ].map((w) => w.toLowerCase()),
      );
      expect(texts[1]).toBe(why);
      expect(texts[1].length).toBeGreaterThan(0);
    }
    // The current exercise is absent from the swaps.
    expect(swapRows.some((el) => el.getAttribute('accessibilitylabel') === `Swap to ${current.name}`)).toBe(false);
  });

  it('narrows a query to name matches inside the chosen region, and prints one honest line when nothing matches', () => {
    const current = SYSTEM_EXERCISES_BY_SLUG['bulgarian-split-squat'];
    const { container, queryByText, getByText } = render(
      <ThemeProvider>
        <InkRail currentSlug={current.slug} open onOpenChange={vi.fn()} onSwap={vi.fn()} testID="live-swap-picker" />
      </ThemeProvider>,
    );
    const searchInput = container.querySelector('[testid="live-swap-picker-search"]')!;

    fireEvent.click(chip(container, 'chip-chest'));
    setInputText(searchInput, 'fly');
    const labels = benchRows(container).slice(1).map((el) => el.getAttribute('accessibilitylabel') ?? '');
    expect(labels.length).toBeGreaterThan(0);
    const chestFly = SYSTEM_EXERCISES.filter(
      (e) => e.name.toLowerCase().includes('fly') && e.primaryMuscles.some((m) => MUSCLE_TO_REGION[m] === 'Chest'),
    );
    // Ranked by the one scorer inside the region, not by catalog order.
    expect(labels).toEqual(rankCandidates(chestFly, current).map((r) => `Swap to ${r.exercise.name}`));
    // A non-chest fly (a back or shoulder fly) never shows under the region.
    for (const label of labels) {
      const lift = SYSTEM_EXERCISES.find((e) => `Swap to ${e.name}` === label)!;
      expect(lift.primaryMuscles.some((m) => CHEST_KEYS.includes(m))).toBe(true);
    }
    // The current row stays on top regardless of the query.
    expect(benchRows(container)[0].getAttribute('accessibilitylabel')).toBe(`${current.name}, current`);

    // Nothing matches: one honest line, never a blank list.
    setInputText(searchInput, 'zzzz-no-such-lift');
    expect(benchRows(container)).toHaveLength(1);
    const miss = getByText('No Chest lifts match "zzzz-no-such-lift".');
    expect(miss.getAttribute('testid')).toBe('live-swap-picker-region-miss');
    expect(queryByText('Nothing in the catalog matches.')).toBeNull();

    // Back on Same muscles, the same miss is the catalog's line.
    fireEvent.click(chip(container, 'chip-same'));
    expect(getByText('Nothing in the catalog matches.')).toBeTruthy();
    expect(queryByText('No Chest lifts match "zzzz-no-such-lift".')).toBeNull();
  });

  it('resets to Same muscles (with the query) every time the bench opens', () => {
    const current = SYSTEM_EXERCISES_BY_SLUG['bulgarian-split-squat'];
    const props = { currentSlug: current.slug, onOpenChange: vi.fn(), onSwap: vi.fn(), testID: 'live-swap-picker' };
    const { container, rerender } = render(
      <ThemeProvider><InkRail {...props} open /></ThemeProvider>,
    );
    const searchInput = container.querySelector('[testid="live-swap-picker-search"]')!;
    fireEvent.click(chip(container, 'chip-back'));
    setInputText(searchInput, 'row');
    expect(chip(container, 'chip-back').getAttribute('accessibilitystate')).toBe('selected:true');

    rerender(<ThemeProvider><InkRail {...props} open={false} /></ThemeProvider>);
    rerender(<ThemeProvider><InkRail {...props} open /></ThemeProvider>);

    expect(chip(container, 'chip-same').getAttribute('accessibilitystate')).toBe('selected:true');
    expect(chip(container, 'chip-back').getAttribute('accessibilitystate')).toBe('selected:false');
    expect(reactProps(container.querySelector('[testid="live-swap-picker-search"]')).value).toBe('');
    // And the default list is back: the ranked same-muscle alternatives.
    const ranked = rankAlternatives(current, 6);
    expect(benchRows(container).map((el) => el.getAttribute('accessibilitylabel'))).toEqual([
      `${current.name}, current`,
      ...ranked.map((r) => `Swap to ${r.exercise.name}`),
    ]);
  });

  it('swaps in place from a region: the callback carries the tapped lift\'s name and slug and the bench closes', () => {
    const current = SYSTEM_EXERCISES_BY_SLUG['bulgarian-split-squat'];
    const onSwap = vi.fn();
    const onOpenChange = vi.fn();
    const onRestore = vi.fn();
    const { container, getByText, queryByText } = render(
      <ThemeProvider>
        <InkRail
          currentSlug={current.slug}
          programmed={{ slug: 'front-squat', name: 'Front Squat' }}
          onRestore={onRestore}
          open
          onOpenChange={onOpenChange}
          onSwap={onSwap}
          testID="live-swap-picker"
        />
      </ThemeProvider>,
    );

    fireEvent.click(chip(container, 'chip-chest'));
    // The default row is a Same-muscles offer: not under a region.
    expect(queryByText('DEFAULT')).toBeNull();
    expect(queryByText('↺ Front Squat')).toBeNull();

    const target = rankCandidates(
      SYSTEM_EXERCISES.filter((e) => e.primaryMuscles.some((m) => MUSCLE_TO_REGION[m] === 'Chest')),
      current,
    )[0].exercise;
    const row = getByText(target.name).closest('pressable');
    expect(row).not.toBeNull();
    fireEvent.click(row!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSwap).toHaveBeenCalledWith({ exerciseName: target.name, exerciseSlug: target.slug });
    expect(onRestore).not.toHaveBeenCalled();
  });

  it('offers no chips for a custom-named lift (no slug): the bench stays empty, the library is the path', () => {
    const { container } = render(
      <ThemeProvider>
        <InkRail currentSlug="" open onOpenChange={vi.fn()} onSwap={vi.fn()} testID="live-swap-picker" />
      </ThemeProvider>,
    );
    expect(container.querySelector('[testid="live-swap-picker-chips"]')).toBeNull();
    expect(benchRows(container)).toHaveLength(0);
    expect(reactProps(container.querySelector('[testid="live-swap-picker-search"]')).placeholder).toBe('Search the catalog');
    expect(container.querySelector('[testid="live-swap-picker-search"]')?.getAttribute('accessibilitylabel')).toBe('Search all lifts');
  });
});

