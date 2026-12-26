// __tests__/app/program.test.tsx
// Pins the Program screen (app/program.tsx) under THE TIMETABLE:
//   A. Names never truncate: statement, card titles, side facts, strips,
//      day titles, slot names, and muscle share labels wrap (no numberOfLines).
//   B. Plain words: "Program · Version 1", "Live", "sessions a week",
//      "Morning"/"Evening" (omitted on single-window shapes), "Balance",
//      "Make live", "Other splits", "{n} starters · Generator", "DAY {n}".
//   C. Overview cards: 2px ink top rule, 22/700 title + brandText "Live",
//      mobileHero figure + "sessions a week", mobileMeta side facts & plain
//      day strip, 8px ink share bars; generated-board card & Other splits link.
//   D. Days as chapters: 40/700 title + 17/500 secondary-ink fact line,
//      2px ink rule per day, "DAY {n}" + 22/700 title + mobileFigure lifts,
//      Morning/Evening labels 4px above 56px hairline-ruled rows, Edit Mode
//      controls preserved, "Balance" closer.
//   E. Starter days and Other splits share the same card and chapter grammar.

import React from 'react';
import { fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ToastProvider } from '../../context';
import { theme } from '../../constants';
import { useProgramOverrideStore, useSplitPreferenceStore } from '../../stores';
import { FACT_JOIN } from '../../utils';
import ProgramScreen from '../../app/program';

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
}

function renderProgram(params: Record<string, string> = {}) {
  vi.mocked(useLocalSearchParams).mockReturnValue(params);
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <ThemeProvider>
        <ToastProvider>
          <ProgramScreen />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function byTestId(container: HTMLElement, id: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[testid="${id}"]`);
  if (!el) throw new Error(`Missing testid="${id}"`);
  return el;
}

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

describe('ProgramScreen (THE TIMETABLE program)', () => {
  beforeEach(() => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    useProgramOverrideStore.setState({ overrides: {} });
    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'am',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });
  });

  it('A/B/C: renders overview cards in plain words with 2px ink rules, 22/700 wrapping titles, and 8px bars', () => {
    const { container, getByText, queryByText } = renderProgram({});
    const overview = byTestId(container, 'program-overview');
    const text = overview.textContent ?? '';

    expect(text).toContain(`Program${FACT_JOIN}Version 1`);
    expect(text).toContain('Full body, 4 days, two ways.');
    expect(text).toContain('Live');
    expect(text).toContain('sessions a week');
    expect(text).toContain('Day 1');
    expect(text).toContain('Other splits');
    expect(text).toContain(`4 starters${FACT_JOIN}Generator`);

    expect(queryByText('THE PROGRAM')).toBeNull();
    expect(queryByText('LIVE')).toBeNull();
    expect(queryByText('SESSIONS/WK')).toBeNull();
    expect(queryByText('OTHER SPLITS')).toBeNull();

    // Statement at mobileHero (40/700), wrapping.
    const statement = getByText('Full body, 4 days, two ways.');
    expect(flattenedStyle(statement).fontSize).toBe(theme.typography.mobileHero.fontSize);
    expect(reactProps(statement).numberOfLines).toBeUndefined();

    // Both edition cards wear a 2px colors.text top rule.
    const twoCard = byTestId(container, 'program-card-twoADay');
    const oneCard = byTestId(container, 'program-card-oneADay');
    expect(flattenedStyle(twoCard).borderTopWidth).toBe(2);
    expect(flattenedStyle(twoCard).borderTopColor).toBe(theme.colors.light.text);
    expect(flattenedStyle(oneCard).borderTopWidth).toBe(2);
    expect(flattenedStyle(oneCard).borderTopColor).toBe(theme.colors.light.text);

    // Card title at 22/700, wrapping; Live in colors.brandText.
    const twoTitle = getByText('Full body, two-a-day');
    expect(flattenedStyle(twoTitle).fontSize).toBe(22);
    expect(flattenedStyle(twoTitle).fontWeight).toBe('700');
    expect(reactProps(twoTitle).numberOfLines).toBeUndefined();

    const liveBadge = getByText('Live');
    expect(flattenedStyle(liveBadge).color).toBe(theme.colors.light.brandText);

    // Share bar fill is 8 tall in colors.text.
    const views = Array.from(twoCard.querySelectorAll('view'));
    const barFill = views.find(
      (v) =>
        flattenedStyle(v).height === 8 &&
        flattenedStyle(v).backgroundColor === theme.colors.light.text,
    );
    expect(barFill).toBeTruthy();

    // Other splits link keeps its testID.
    expect(byTestId(container, 'program-other-splits-link')).toBeTruthy();
  });

  it('pins the Live edition card to the top (one-a-day live puts One-a-day first)', () => {
    useSplitPreferenceStore.setState({
      splitType: 'oneADay',
      liveProgram: { kind: 'edition', split: 'oneADay' },
    });
    const { container } = renderProgram({});
    const twoCard = byTestId(container, 'program-card-twoADay');
    const oneCard = byTestId(container, 'program-card-oneADay');
    expect(oneCard.compareDocumentPosition(twoCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(oneCard.textContent).toContain('Live');
    expect(twoCard.textContent).not.toContain('Live');
  });

  it('pins the generated-board live card above both edition cards', () => {
    useSplitPreferenceStore.setState({
      liveProgram: {
        kind: 'generated',
        program: 'pushPullLegs',
        seed: 42,
        edition: 'upper',
      },
    });
    const { container } = renderProgram({});
    const card = byTestId(container, 'program-card-generated-live');
    const twoCard = byTestId(container, 'program-card-twoADay');
    expect(card.compareDocumentPosition(twoCard) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('C3: renders the generated-board live card with the same card grammar when a Split Lab program is live', () => {
    useSplitPreferenceStore.setState({
      liveProgram: {
        kind: 'generated',
        program: 'pushPullLegs',
        seed: 42,
        edition: 'upper',
      },
    });
    const { container } = renderProgram({});
    const card = byTestId(container, 'program-card-generated-live');
    expect(flattenedStyle(card).borderTopWidth).toBe(2);
    expect(flattenedStyle(card).borderTopColor).toBe(theme.colors.light.text);
    expect(card.textContent).toContain('Live');
    expect(card.textContent).toContain('sessions a week');
    expect(card.textContent).toContain('Day 1');
  });

  it('A/B/D: renders two-a-day chapters with DAY {n}, Morning/Evening tables, 56px ruled rows, Edit Mode, and Balance', () => {
    const { container, getAllByText, getByText, queryByText } = renderProgram({
      edition: 'twoADay',
    });
    const page = byTestId(container, 'program-days');
    const text = page.textContent ?? '';

    expect(text).toContain('Full body, two-a-day');
    expect(text).toContain('8 sessions a week');
    expect(text).toContain('DAY 1');
    expect(text).toContain('DAY 4');
    expect(text).toContain('Balance');
    expect(queryByText('THE WORK')).toBeNull();
    expect(queryByText('AM')).toBeNull();
    expect(queryByText('PM')).toBeNull();

    // Head title 40/700, fact line 17/500 in secondary ink, wrapping.
    const heading = getByText('Full body, two-a-day');
    expect(flattenedStyle(heading).fontSize).toBe(40);
    expect(reactProps(heading).numberOfLines).toBeUndefined();

    const fact = getByText(/8 sessions a week/);
    expect(flattenedStyle(fact).fontSize).toBe(17);
    expect(flattenedStyle(fact).fontWeight).toBe('500');
    expect(flattenedStyle(fact).color).toBe(theme.colors.light.textSecondary);
    expect(reactProps(fact).numberOfLines).toBeUndefined();

    // Day chapter label, 2px ink top rule, and 22/700 wrapping title.
    const day1 = getByText('DAY 1');
    expect(flattenedStyle(day1).color).toBe(theme.colors.light.textMuted);
    const day1Chapter = day1.parentElement?.parentElement;
    expect(flattenedStyle(day1Chapter).borderTopWidth).toBe(2);
    expect(flattenedStyle(day1Chapter).borderTopColor).toBe(theme.colors.light.text);
    const day1Title = getByText('Workout Day 1');
    expect(flattenedStyle(day1Title).fontSize).toBe(22);
    expect(flattenedStyle(day1Title).fontWeight).toBe('700');
    expect(reactProps(day1Title).numberOfLines).toBeUndefined();

    // Morning and Evening labels appear once per day (4 days), 4px above rows.
    const mornings = getAllByText('Morning');
    const evenings = getAllByText('Evening');
    expect(mornings.length).toBe(4);
    expect(evenings.length).toBe(4);
    expect(flattenedStyle(mornings[0]).marginBottom).toBe(4);
    expect(flattenedStyle(mornings[0]).color).toBe(theme.colors.light.textMuted);

    // Slot row is 56 tall with hairline bottom and wrapping exercise name.
    const firstSlotPressable = page.querySelector('[testid^="program-slot-"]');
    expect(firstSlotPressable).not.toBeNull();
    const rowEl = firstSlotPressable?.parentElement;
    expect(flattenedStyle(rowEl).minHeight).toBe(56);
    expect(flattenedStyle(rowEl).borderBottomWidth).toBe(1);
    expect(flattenedStyle(rowEl).borderBottomColor).toBe(theme.colors.light.border);
    const slotText = firstSlotPressable?.querySelector('text');
    expect(reactProps(slotText).numberOfLines).toBeUndefined();

    // Edit Mode toggles on and exposes setup, remove, rx, and add controls.
    fireEvent.click(byTestId(container, 'program-edit-toggle'));
    expect(page.querySelector('[testid^="program-slot-setup-"]')).not.toBeNull();
    expect(page.querySelector('[testid^="program-slot-remove-"]')).not.toBeNull();
    expect(page.querySelector('[testid^="program-slot-rx-"]')).not.toBeNull();
    expect(page.querySelector('[testid="program-slot-add"]')).not.toBeNull();

    // Balance share block keeps program-share testID.
    const share = byTestId(container, 'program-share');
    expect(share.textContent).toContain('Balance');
  });

  it('B/D: omits Morning/Evening labels on one-a-day and shows plain "Make live" when not live', () => {
    const { container, queryByText } = renderProgram({ edition: 'oneADay' });
    const page = byTestId(container, 'program-days');
    expect(queryByText('Morning')).toBeNull();
    expect(queryByText('Evening')).toBeNull();

    const makeLive = byTestId(container, 'program-edition-make-live');
    expect(makeLive.textContent).toContain('Make live');
    expect(makeLive.textContent).not.toContain('MAKE LIVE');

    fireEvent.click(makeLive);
    expect(useSplitPreferenceStore.getState().liveProgram).toEqual({
      kind: 'edition',
      split: 'oneADay',
    });
    expect(page.textContent).toContain('Live');
  });

  it('E: renders Other splits and Starter days with the same card and chapter grammar', () => {
    const other = renderProgram({ view: 'other' });
    const shelf = byTestId(other.container, 'program-other-splits');
    expect(shelf.textContent).toContain('Other splits');
    expect(shelf.textContent).toContain('sessions a week');
    expect(shelf.textContent).toContain('Split Lab');
    const pplCard = byTestId(other.container, 'program-starter-card-ppl');
    expect(flattenedStyle(pplCard).borderTopWidth).toBe(2);
    expect(flattenedStyle(pplCard).borderTopColor).toBe(theme.colors.light.text);
    expect(byTestId(other.container, 'program-split-lab-link')).toBeTruthy();
    other.unmount();

    const starter = renderProgram({ program: 'ppl' });
    const starterPage = byTestId(starter.container, 'program-starter-days');
    expect(starterPage.textContent).toContain('DAY 1');
    expect(starterPage.textContent).toContain('Balance');
    expect(starter.queryByText('Morning')).toBeNull();
    expect(starter.queryByText('Evening')).toBeNull();
    const makeLive = byTestId(starter.container, 'program-starter-make-live');
    expect(makeLive.textContent).toContain('Make live');
    expect(byTestId(starter.container, 'program-starter-edit-toggle')).toBeTruthy();
    expect(byTestId(starter.container, 'program-share')).toBeTruthy();
  });
});
