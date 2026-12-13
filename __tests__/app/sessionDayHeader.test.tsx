// __tests__/app/sessionDayHeader.test.tsx
// Pins the session-day header agreement after midnight (Run 13):
//   - When an active draft is filed for yesterday 23:59 while the real clock is
//     today 00:30, the day header reads yesterday's date and Evening while the
//     elapsed clock (SessionStrip and Floor stage header) reads 00:00.
//   - When both draft.date and the real clock share the same calendar day
//     (before midnight at 14:00, or after midnight when Today is chosen), the
//     day header reads that day and preserves the picker window unchanged.
//   - Choosing Yesterday in Run 07's after-midnight dialog immediately aligns
//     the header line with the filed day.

import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ToastProvider } from '../../context';
import { useAuthStore, useSplitPreferenceStore, useWorkoutStore } from '../../stores';
import { resolveLiveSlots } from '../../services';
import { joinFacts } from '../../utils';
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

  it('keeps the same-day header and picker window unchanged when draft.date and real clock are on the same day', () => {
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
      joinFacts(['Wednesday 16 December', 'Morning']),
    );
    expect(factLine?.textContent).not.toContain('Tuesday 15 December');

    const strip = container.querySelector('[testid="session-strip"]');
    expect(strip?.textContent).toContain(joinFacts(['LIVE', '00:00']));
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
