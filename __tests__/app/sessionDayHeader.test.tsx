// __tests__/app/sessionDayHeader.test.tsx
// Pins session-day and window-word agreement while a session runs (Runs 13 & 14):
//   - When an active draft is filed for yesterday 23:59 while the real clock is
//     today 00:30, both Home's day line and the workout header read yesterday's
//     date and Evening while the elapsed clock reads 00:00.
//   - When an active draft is filed for today 00:30 with the picker on Evening,
//     the workout header reads today's date and Morning (matching the receipt)
//     while the picker stays on Evening.
//   - When an active draft is on the same calendar day in the afternoon (14:00)
//     with the Morning plan picked, the header window follows draft.date
//     (Evening, matching the receipt).
//   - Choosing Yesterday in Run 07's after-midnight dialog immediately aligns
//     the header line with the filed day.
//   - With no active draft, Home and the workout header read as before.

import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ToastProvider } from '../../context';
import { useAuthStore, useSplitPreferenceStore, useWorkoutStore } from '../../stores';
import { resolveLiveSlots } from '../../services';
import { joinFacts } from '../../utils';
import HomeScreen from '../../app/index';
import SplitSelectionScreen from '../../app/split-selection';
import WorkoutDetailScreen from '../../app/workout-detail';

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
}

function renderWithProviders(node: React.ReactElement) {
  return render(
    <QueryClientProvider client={makeQueryClient()}>
      <ThemeProvider>
        <ToastProvider>{node}</ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('Session day header agrees with draft.date while elapsed stays on real clock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    useAuthStore.getState().reset();
    useWorkoutStore.getState().resetSession();
    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'pm',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    useWorkoutStore.getState().resetSession();
  });

  it('shows yesterday date and Evening in the day line while the elapsed clock reads 00:00 when draft.date is yesterday 23:59 and real clock is today 00:30', () => {
    const realNow = new Date(2026, 11, 16, 0, 30, 0); // Wednesday 16 December 2026, 00:30 local
    const yesterdayEvening = new Date(2026, 11, 15, 23, 59, 0); // Tuesday 15 December 2026, 23:59 local
    vi.setSystemTime(realNow);

    const program = { kind: 'edition' as const, split: 'twoADay' as const };
    useWorkoutStore.getState().startSession({
      date: yesterdayEvening.toISOString(),
      startedAt: realNow.toISOString(),
      program,
      day: 2,
      sessionMode: 'pm',
    });
    useWorkoutStore.getState().hydrateFromSplit(
      resolveLiveSlots(program, 2, 'pm', {}, 'upper'),
    );

    const { container } = renderWithProviders(
      <SplitSelectionScreen getNow={() => realNow} />,
    );

    const headline = container.querySelector('[testid="funnel-headline"]');
    const factLine = headline?.nextElementSibling;
    expect(factLine?.textContent).toContain(
      joinFacts(['Tuesday 15 December', 'Evening']),
    );
    expect(factLine?.textContent).not.toContain('Wednesday 16 December');

    const strip = container.querySelector('[testid="session-strip"]');
    expect(strip?.textContent).toContain(joinFacts(['LIVE', '00:00', 'Set 0 of 3']));

    const floor = renderWithProviders(<WorkoutDetailScreen />);
    const stageHeader = floor.container.querySelector('[testid="stage-header"]');
    expect(stageHeader?.textContent).toContain('00:00');
  });

  it('derives the same-day active header window from draft.date so an afternoon Morning-plan session agrees with the receipt', () => {
    const afternoonNow = new Date(2026, 11, 16, 14, 0, 0); // Wednesday 16 December 2026, 14:00 local
    vi.setSystemTime(afternoonNow);

    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'am',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });

    const program = { kind: 'edition' as const, split: 'twoADay' as const };
    useWorkoutStore.getState().startSession({
      date: afternoonNow.toISOString(),
      startedAt: afternoonNow.toISOString(),
      program,
      day: 2,
      sessionMode: 'am',
    });

    const { container } = renderWithProviders(
      <SplitSelectionScreen getNow={() => afternoonNow} />,
    );

    const headline = container.querySelector('[testid="funnel-headline"]');
    const factLine = headline?.nextElementSibling;
    expect(factLine?.textContent).toContain(
      joinFacts(['Wednesday 16 December', 'Evening']),
    );
    expect(factLine?.textContent).not.toContain('Tuesday 15 December');

    const strip = container.querySelector('[testid="session-strip"]');
    expect(strip?.textContent).toContain(joinFacts(['LIVE', '00:00']));
  });

  it('shows yesterday date and Evening on Home when an active draft is filed yesterday 23:59 and real clock is today 00:30', () => {
    const realNow = new Date(2026, 11, 16, 0, 30, 0); // Wednesday 16 December 2026, 00:30 local
    const yesterdayEvening = new Date(2026, 11, 15, 23, 59, 0); // Tuesday 15 December 2026, 23:59 local
    vi.setSystemTime(realNow);

    const program = { kind: 'edition' as const, split: 'twoADay' as const };
    useWorkoutStore.getState().startSession({
      date: yesterdayEvening.toISOString(),
      startedAt: realNow.toISOString(),
      program,
      day: 2,
      sessionMode: 'pm',
    });

    const { container } = renderWithProviders(<HomeScreen />);

    const homeTitle = container.querySelector('[testid="home-day-title"]');
    const dateLine = homeTitle?.parentElement?.nextElementSibling;
    expect(dateLine?.textContent).toBe(
      joinFacts(['Tuesday 15 December', 'Evening']),
    );
    expect(dateLine?.textContent).not.toContain('Wednesday 16 December');
    expect(dateLine?.textContent).not.toContain('Morning');
  });

  it('shows Morning in the workout header when an active draft is filed today 00:30 and the picker is on Evening', () => {
    const realNow = new Date(2026, 11, 16, 0, 30, 0); // Wednesday 16 December 2026, 00:30 local
    vi.setSystemTime(realNow);

    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'pm',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });

    const program = { kind: 'edition' as const, split: 'twoADay' as const };
    useWorkoutStore.getState().startSession({
      date: realNow.toISOString(),
      startedAt: realNow.toISOString(),
      program,
      day: 2,
      sessionMode: 'pm',
    });

    const { container } = renderWithProviders(
      <SplitSelectionScreen getNow={() => realNow} />,
    );

    const headline = container.querySelector('[testid="funnel-headline"]');
    const factLine = headline?.nextElementSibling;
    expect(factLine?.textContent).toContain(
      joinFacts(['Wednesday 16 December', 'Morning']),
    );
    expect(factLine?.textContent).not.toContain('Evening');

    const eveningRadio = container.querySelector(
      '[testid="split-session"] [aria-label="Evening"]',
    );
    expect(eveningRadio?.getAttribute('accessibilitystate')).toContain('checked:true');
  });

  it('keeps Home and the workout header reading as before when no session draft is active', () => {
    const realNow = new Date(2026, 11, 16, 0, 30, 0); // Wednesday 16 December 2026, 00:30 local
    vi.setSystemTime(realNow);

    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'pm',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });

    const home = renderWithProviders(<HomeScreen />);
    const homeTitle = home.container.querySelector('[testid="home-day-title"]');
    const homeDateLine = homeTitle?.parentElement?.nextElementSibling;
    expect(homeDateLine?.textContent).toBe(
      joinFacts(['Wednesday 16 December', 'Morning']),
    );

    const picker = renderWithProviders(
      <SplitSelectionScreen getNow={() => realNow} />,
    );
    const pickerHeadline = picker.container.querySelector('[testid="funnel-headline"]');
    const pickerFactLine = pickerHeadline?.nextElementSibling;
    expect(pickerFactLine?.textContent).toContain(
      joinFacts(['Wednesday 16 December', 'Evening']),
    );
  });

  it('updates the header day line from Wednesday to Tuesday Evening after choosing Yesterday in the after-midnight dialog', () => {
    const realNow = new Date(2026, 11, 16, 0, 30, 0); // Wednesday 16 December 2026, 00:30 local
    vi.setSystemTime(realNow);

    const { container } = renderWithProviders(
      <SplitSelectionScreen getNow={() => realNow} />,
    );

    const headline = container.querySelector('[testid="funnel-headline"]');
    const factLineBefore = headline?.nextElementSibling;
    expect(factLineBefore?.textContent).toContain(
      joinFacts(['Wednesday 16 December', 'Evening']),
    );

    act(() => {
      fireEvent.click(container.querySelector('[testid="split-selection-start-session"]')!);
    });
    act(() => {
      fireEvent.click(container.querySelector('[testid="session-day-yesterday"]')!);
    });

    const factLineAfter = container.querySelector('[testid="funnel-headline"]')?.nextElementSibling;
    expect(factLineAfter?.textContent).toContain(
      joinFacts(['Tuesday 15 December', 'Evening']),
    );
    expect(factLineAfter?.textContent).not.toContain('Wednesday 16 December');

    const strip = container.querySelector('[testid="session-strip"]');
    expect(strip?.textContent).toContain(joinFacts(['LIVE', '00:00']));
  });
});
