// __tests__/app/splitSelection.test.tsx
// Pins the split picker (app/split-selection.tsx) under THE TIMETABLE:
//   A. Head: picked day's title + muscles · date · window fact line (date alone
//      on rest picks, no window on one-a-day, wrapping without ellipsis).
//   B. Day tiles: seven 44px tiles with 1px hairline frames and 2px gap; red
//      picked field with textOnBrand, cardAlt rest tile with muted R, paper
//      other tiles with weekday letter + 17/700 day number, brand today number
//      when unpicked, unchanged a11y labels and override tap.
//   C. Segments & running row: 44px "One-a-day"/"Two-a-day" and
//      "Morning"/"Evening"; non-edition "Running {program} · change it in the
//      program" row in plain case.
//   D. Plan: "Plan" + "{n} stations · {m} sets" label row above the 2px ink
//      rule, 56px ruled RegisterLine rows with secondary-ink mobileMeta setup.
//   E. Plate: full-width 56px docked plate reading "Start session" / "Resume
//      session" with preserved testID and handlers.

import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ToastProvider } from '../../context';
import { theme } from '../../constants';
import { queryKeys } from '../../lib/react-query';
import { useAuthStore, useSplitPreferenceStore, useWorkoutStore } from '../../stores';
import { FACT_JOIN } from '../../utils';
import SplitSelectionScreen from '../../app/split-selection';
import type { Profile } from '../../shared/types';

function makeQueryClient(profile?: Profile) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  if (profile) {
    qc.setQueryData(queryKeys.profile.current(), profile);
  }
  return qc;
}

function renderPicker(qc = makeQueryClient()) {
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <SplitSelectionScreen />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

function flattenedStyle(el: Element | null | undefined): Record<string, unknown> {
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

describe('SplitSelectionScreen (THE TIMETABLE picker)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Saturday 12 December 2026, 10:00 local.
    vi.setSystemTime(new Date(2026, 11, 12, 10, 0, 0));
    useAuthStore.getState().reset();
    useWorkoutStore.getState().resetSession();
    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'am',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('A: renders muscles · picked date · window in the head fact, omits window for One-a-day, and shows date alone on a rest pick', () => {
    // Monday (1) is a rest day.
    const qc = makeQueryClient({
      id: 'u1',
      displayName: 'Lifter',
      restDays: [1],
      dynamicRestDays: 0,
      daysOff: [],
      weightUnit: 'lb',
      programPreference: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const { container, getByLabelText } = renderPicker(qc);

    const headline = container.querySelector('[testid="funnel-headline"]');
    expect(headline?.textContent).toBeTruthy();

    // Two-window non-rest pick includes muscles, Saturday 12 December, and Morning.
    const factEl = headline?.nextElementSibling;
    expect(factEl?.textContent).toContain(`Saturday 12 December${FACT_JOIN}Morning`);
    expect(factEl?.getAttribute('numberoflines')).toBeNull();
    expect(flattenedStyle(factEl).color).toBe(theme.colors.light.textSecondary);

    // Switching to Evening updates the window word in the fact line.
    act(() => {
      fireEvent.click(getByLabelText('Evening'));
    });
    expect(factEl?.textContent).toContain(`Saturday 12 December${FACT_JOIN}Evening`);

    // Switching to One-a-day drops the window word from the fact line.
    act(() => {
      fireEvent.click(getByLabelText('One-a-day'));
    });
    expect(factEl?.textContent).toContain('Saturday 12 December');
    expect(factEl?.textContent).not.toContain('Morning');
    expect(factEl?.textContent).not.toContain('Evening');

    // Picking the Monday rest tile sets statement to "Rest day" and fact to date alone.
    const mondayTile = container.querySelector('[testid="day-tile-2026-12-14"]');
    expect(mondayTile).not.toBeNull();
    act(() => {
      fireEvent.click(mondayTile!);
    });
    expect(headline?.textContent).toBe('Rest day');
    const restFactEl = headline?.nextElementSibling;
    expect(restFactEl?.textContent).toBe('Monday 14 December');
  });

  it('B: renders seven 44px framed day tiles with red picked state, cardAlt rest tile, brand today numeral when unpicked, and preserved a11y labels', () => {
    const qc = makeQueryClient({
      id: 'u1',
      displayName: 'Lifter',
      restDays: [1],
      dynamicRestDays: 0,
      daysOff: [],
      weightUnit: 'lb',
      programPreference: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const { container } = renderPicker(qc);
    const light = theme.colors.light;

    const measure = container.querySelector('[testid="funnel-day-measure"]');
    expect(flattenedStyle(measure).gap).toBe(2);

    const tiles = container.querySelectorAll('[testid^="day-tile-"]');
    expect(tiles.length).toBe(7);

    // Saturday 12 Dec (today) starts selected: red field, textOnBrand on both texts.
    const satTile = container.querySelector('[testid="day-tile-2026-12-12"]');
    expect(satTile?.getAttribute('aria-label')).toBe('SA, Day 1');
    const satStyle = flattenedStyle(satTile);
    expect(satStyle.height).toBe(44);
    expect(satStyle.borderWidth).toBe(1);
    expect(satStyle.borderColor).toBe(light.border);
    expect(satStyle.backgroundColor).toBe(light.brand);
    expect(satTile?.textContent).toBe('S1');
    const satChildren = Array.from(satTile?.children ?? []);
    expect(satChildren.length).toBe(2);
    expect(flattenedStyle(satChildren[0]).color).toBe(light.textOnBrand);
    expect(flattenedStyle(satChildren[1]).color).toBe(light.textOnBrand);

    // Sunday 13 Dec (unpicked non-rest, not today): paper field, textMuted weekday, 17/700 text numeral.
    const sunTile = container.querySelector('[testid="day-tile-2026-12-13"]');
    expect(sunTile?.getAttribute('aria-label')).toBe('SU, Day 2');
    expect(flattenedStyle(sunTile).backgroundColor).toBe(light.background);
    const sunChildren = Array.from(sunTile?.children ?? []);
    expect(sunChildren[0]?.textContent).toBe('S');
    expect(sunChildren[1]?.textContent).toBe('2');
    expect(flattenedStyle(sunChildren[0]).color).toBe(light.textMuted);
    expect(flattenedStyle(sunChildren[1]).color).toBe(light.text);
    expect(flattenedStyle(sunChildren[1]).fontSize).toBe(17);
    expect(flattenedStyle(sunChildren[1]).fontWeight).toBe('700');

    // Monday 14 Dec (unpicked rest tile): cardAlt field, muted R.
    const monTile = container.querySelector('[testid="day-tile-2026-12-14"]');
    expect(monTile?.getAttribute('aria-label')).toBe('MO, Rest');
    expect(flattenedStyle(monTile).backgroundColor).toBe(light.cardAlt);
    const monChildren = Array.from(monTile?.children ?? []);
    expect(monChildren[0]?.textContent).toBe('M');
    expect(monChildren[1]?.textContent).toBe('R');
    expect(flattenedStyle(monChildren[1]).color).toBe(light.textMuted);

    // Pick Sunday -> today (Saturday) is now unpicked non-rest, so its number wears colors.brand.
    act(() => {
      fireEvent.click(sunTile!);
    });
    expect(flattenedStyle(satTile).backgroundColor).toBe(light.background);
    const satChildrenUnpicked = Array.from(satTile?.children ?? []);
    expect(flattenedStyle(satChildrenUnpicked[0]).color).toBe(light.textMuted);
    expect(flattenedStyle(satChildrenUnpicked[1]).color).toBe(light.brand);
  });

  it('C: uses plain words on 44px segments and on the non-edition Running row', () => {
    const { container } = renderPicker();

    const archetype = container.querySelector('[testid="split-archetype"]');
    const sessionSeg = container.querySelector('[testid="split-session"]');
    expect(flattenedStyle(archetype).height).toBe(44);
    expect(flattenedStyle(sessionSeg).height).toBe(44);
    expect(archetype?.textContent).toContain('One-a-day');
    expect(archetype?.textContent).toContain('Two-a-day');
    expect(sessionSeg?.textContent).toContain('Morning');
    expect(sessionSeg?.textContent).toContain('Evening');

    // Non-edition starter program renders the plain-word Running row.
    useSplitPreferenceStore.setState({
      liveProgram: { kind: 'starter', program: 'ppl' },
    });
    const { container: starterContainer } = renderPicker();
    const running = starterContainer.querySelector('[testid="split-selection-running"]');
    expect(running).not.toBeNull();
    expect(running?.textContent).toContain('Running');
    expect(running?.textContent).not.toContain('RUNNING');
    expect(running?.textContent).toContain(`change it in the program`);
    expect(running?.textContent).not.toContain('THE PROGRAM');
    expect(running?.getAttribute('aria-label')).toContain('Running ');
    expect(running?.getAttribute('aria-label')).toContain(`${FACT_JOIN}change it in the program`);
  });

  it('D & E: renders Plan label row with station/set counts, 56px ruled rows with secondary meta, and docked 56px Start/Resume plate', () => {
    const { container } = renderPicker();
    const light = theme.colors.light;

    // Label row above the 2px rule.
    const panel = container.querySelector('[testid="funnel-preview-panel"]');
    expect(panel).not.toBeNull();
    expect(flattenedStyle(panel).borderTopWidth).toBe(2);
    expect(flattenedStyle(panel).borderTopColor).toBe(light.text);

    const labelRow = panel?.previousElementSibling;
    expect(labelRow?.textContent).toContain('Plan');
    expect(labelRow?.textContent).toContain(`4 stations${FACT_JOIN}`);
    expect(labelRow?.textContent).toContain('sets');

    // Ruled 56px rows and secondary-ink meta.
    const row0 = container.querySelector('[testid="funnel-row-0"]');
    expect(flattenedStyle(row0).minHeight).toBe(56);
    expect(flattenedStyle(row0).borderBottomWidth).toBe(1);
    expect(flattenedStyle(row0).borderBottomColor).toBe(light.border);
    expect(container.querySelector('[testid="funnel-figure-0"]')).not.toBeNull();

    // Slot 3 on Day 1 AM (leg-raise) has an authored setupLabel -> funnel-meta-3.
    const meta3 = container.querySelector('[testid="funnel-meta-3"]');
    expect(meta3?.textContent).toBe('captains chair');
    expect(flattenedStyle(meta3).color).toBe(light.textSecondary);
    expect(flattenedStyle(meta3).fontSize).toBe(theme.typography.mobileMeta.fontSize);

    // Docked 56px Start session plate when idle.
    const plate = container.querySelector('[testid="split-selection-start-session"]');
    expect(plate?.textContent).toBe('Start session');
    expect(flattenedStyle(plate).height).toBe(56);
    expect(flattenedStyle(plate).width).toBe('100%');

    // Resume session when a session is active.
    useWorkoutStore.setState({ isSessionActive: true });
    const { container: activeContainer } = renderPicker();
    const resumePlate = activeContainer.querySelector('[testid="split-selection-start-session"]');
    expect(resumePlate?.textContent).toBe('Resume session');
    expect(flattenedStyle(resumePlate).height).toBe(56);
  });
});
