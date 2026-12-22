// __tests__/app/sessionDayDialog.test.tsx
// Pins the after-midnight session-day dialog (00:00 to 04:59 local time)
// on the split picker (app/split-selection.tsx + SessionDayDialog):
//   - opens at 00:00, 00:30, and 04:59; does not open at 05:00 nor 23:59
//   - exact title and two full-width ruled rows (Yesterday first, Today second)
//   - choosing Yesterday saves started_at on the previous calendar day at hour 23
//   - choosing Today saves started_at as now
//   - closing the dialog starts nothing and leaves the picker unchanged

import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider, ToastProvider } from '../../context';
import { useAuthStore, useSplitPreferenceStore, useWorkoutStore } from '../../stores';
import SplitSelectionScreen from '../../app/split-selection';
import { SESSION_DAY_DIALOG_TITLE } from '../../components/composed';

function renderPickerAt(fixedNow: Date) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <SplitSelectionScreen getNow={() => fixedNow} />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('SplitSelectionScreen — after-midnight session day dialog', () => {
  let monotonicStep = 0;
  const advanceSystemClock = () => {
    monotonicStep += 1;
    vi.setSystemTime(new Date(2026, 11, 13, 10, monotonicStep, 0));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    // Advance system clock monotonically between tests so NavigationHelper's
    // 400ms duplicate-push guard never suppresses an expected router.push.
    advanceSystemClock();
    vi.mocked(router.push).mockClear();
    vi.mocked(router.replace).mockClear();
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
    useWorkoutStore.getState().resetSession();
  });

  it('opens the dialog at 00:00, at 00:30, and at 04:59 local time with exact copy and order', () => {
    const times = [
      new Date(2026, 11, 13, 0, 0, 0),
      new Date(2026, 11, 13, 0, 30, 0),
      new Date(2026, 11, 13, 4, 59, 59),
    ];

    for (const fixedNow of times) {
      useWorkoutStore.getState().resetSession();
      vi.mocked(router.push).mockClear();

      const { container, unmount } = renderPickerAt(fixedNow);

      expect(container.querySelector('[testid="session-day-dialog"]')).toBeNull();

      const startButton = container.querySelector('[testid="split-selection-start-session"]');
      expect(startButton).not.toBeNull();
      act(() => {
        fireEvent.click(startButton!);
      });

      const dialog = container.querySelector('[testid="session-day-dialog"]');
      expect(dialog).not.toBeNull();
      expect(dialog?.textContent).toContain(SESSION_DAY_DIALOG_TITLE);
      expect(dialog?.textContent).toContain('Which day is this session for?');

      const yesterdayRow = dialog?.querySelector('[testid="session-day-yesterday"]');
      const todayRow = dialog?.querySelector('[testid="session-day-today"]');
      expect(yesterdayRow).not.toBeNull();
      expect(todayRow).not.toBeNull();

      // Yesterday appears before Today in document order.
      expect(
        Boolean(yesterdayRow!.compareDocumentPosition(todayRow!) & Node.DOCUMENT_POSITION_FOLLOWING),
      ).toBe(true);

      expect(yesterdayRow?.textContent).toContain('Yesterday, Saturday 12 December');
      expect(yesterdayRow?.textContent).toContain("Counts as Saturday's evening session.");

      expect(todayRow?.textContent).toContain('Today, Sunday 13 December');
      expect(todayRow?.textContent).toContain("Counts as Sunday's morning session.");

      // Nothing is chosen in advance: no active session, no navigation yet.
      expect(useWorkoutStore.getState().isSessionActive).toBe(false);
      expect(useWorkoutStore.getState().draft).toBeNull();
      expect(router.push).not.toHaveBeenCalled();

      unmount();
    }
  });

  it('does not open the dialog at 05:00 nor at 23:59 local time', () => {
    const outsideTimes = [
      new Date(2026, 11, 13, 5, 0, 0),
      new Date(2026, 11, 12, 23, 59, 59),
    ];

    for (const fixedNow of outsideTimes) {
      advanceSystemClock();
      useWorkoutStore.getState().resetSession();
      vi.mocked(router.push).mockClear();

      const { container, unmount } = renderPickerAt(fixedNow);
      const startButton = container.querySelector('[testid="split-selection-start-session"]');
      act(() => {
        fireEvent.click(startButton!);
      });

      expect(container.querySelector('[testid="session-day-dialog"]')).toBeNull();
      expect(useWorkoutStore.getState().isSessionActive).toBe(true);
      expect(useWorkoutStore.getState().draft?.date).toBe(fixedNow.toISOString());
      expect(useWorkoutStore.getState().sessionStartedAt).toBe(fixedNow.toISOString());
      expect(router.push).toHaveBeenCalledWith('/workout-detail');

      unmount();
    }
  });

  it('choosing Yesterday makes the saved started_at the previous calendar day with hour 23 and keeps real sessionStartedAt', () => {
    const fixedNow = new Date(2026, 11, 13, 0, 30, 0); // Sunday 13 December, 00:30 local
    const { container, getByLabelText } = renderPickerAt(fixedNow);

    // Pick Evening in the picker to confirm sessionMode still rides the picker choice.
    act(() => {
      fireEvent.click(getByLabelText('Evening'));
    });

    act(() => {
      fireEvent.click(container.querySelector('[testid="split-selection-start-session"]')!);
    });

    const yesterdayRow = container.querySelector('[testid="session-day-yesterday"]');
    expect(yesterdayRow).not.toBeNull();

    act(() => {
      fireEvent.click(yesterdayRow!);
    });

    // Dialog closes, session starts, navigation triggers.
    expect(container.querySelector('[testid="session-day-dialog"]')).toBeNull();
    expect(useWorkoutStore.getState().isSessionActive).toBe(true);
    expect(router.push).toHaveBeenCalledWith('/workout-detail');

    // Saved started_at is Saturday 12 December at 23:59 local time (hour 23 -> Evening).
    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(dto).not.toBeNull();
    const savedAt = new Date(dto!.startedAt);
    expect(savedAt.getFullYear()).toBe(2026);
    expect(savedAt.getMonth()).toBe(11);
    expect(savedAt.getDate()).toBe(12);
    expect(savedAt.getHours()).toBe(23);
    expect(savedAt.getMinutes()).toBe(59);

    // Real start instant never moves; picker sessionMode stays preserved.
    expect(useWorkoutStore.getState().sessionStartedAt).toBe(fixedNow.toISOString());
    expect(useWorkoutStore.getState().draft?.sessionMode).toBe('pm');
  });

  it('choosing Today saves started_at as now and navigates to the workout screen', () => {
    const fixedNow = new Date(2026, 11, 13, 0, 30, 0); // Sunday 13 December, 00:30 local
    const { container } = renderPickerAt(fixedNow);

    act(() => {
      fireEvent.click(container.querySelector('[testid="split-selection-start-session"]')!);
    });

    const todayRow = container.querySelector('[testid="session-day-today"]');
    expect(todayRow).not.toBeNull();

    act(() => {
      fireEvent.click(todayRow!);
    });

    expect(container.querySelector('[testid="session-day-dialog"]')).toBeNull();
    expect(useWorkoutStore.getState().isSessionActive).toBe(true);
    expect(router.push).toHaveBeenCalledWith('/workout-detail');

    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(dto?.startedAt).toBe(fixedNow.toISOString());
    expect(useWorkoutStore.getState().sessionStartedAt).toBe(fixedNow.toISOString());
  });

  it('closing the dialog starts nothing and leaves the picker unchanged', () => {
    const fixedNow = new Date(2026, 11, 13, 0, 30, 0);
    const { container, getByLabelText } = renderPickerAt(fixedNow);

    // Change picker state before opening the dialog so we can verify it stays intact.
    act(() => {
      fireEvent.click(getByLabelText('Evening'));
    });

    // Open dialog, then close via the header Dismiss button.
    act(() => {
      fireEvent.click(container.querySelector('[testid="split-selection-start-session"]')!);
    });
    expect(container.querySelector('[testid="session-day-dialog"]')).not.toBeNull();

    act(() => {
      fireEvent.click(getByLabelText('Dismiss'));
    });

    expect(container.querySelector('[testid="session-day-dialog"]')).toBeNull();
    expect(useWorkoutStore.getState().isSessionActive).toBe(false);
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(useWorkoutStore.getState().sessionStartedAt).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
    // Preference was not rewritten by an abandoned dialog; picker still shows Evening selected.
    expect(useSplitPreferenceStore.getState().sessionMode).toBe('am');
    expect(container.querySelector('[testid="funnel-headline"]')?.nextElementSibling?.textContent).toContain(
      'Evening',
    );

    // Open dialog again, then close via backdrop tap.
    act(() => {
      fireEvent.click(container.querySelector('[testid="split-selection-start-session"]')!);
    });
    expect(container.querySelector('[testid="session-day-dialog"]')).not.toBeNull();

    act(() => {
      fireEvent.click(getByLabelText('Close dialog'));
    });

    expect(container.querySelector('[testid="session-day-dialog"]')).toBeNull();
    expect(useWorkoutStore.getState().isSessionActive).toBe(false);
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('handles year rollover cleanly when choosing Yesterday on 1 January after midnight', () => {
    const janFirst = new Date(2027, 0, 1, 0, 15, 0); // Friday 1 January 2027, 00:15 local
    const { container } = renderPickerAt(janFirst);

    act(() => {
      fireEvent.click(container.querySelector('[testid="split-selection-start-session"]')!);
    });

    const yesterdayRow = container.querySelector('[testid="session-day-yesterday"]');
    expect(yesterdayRow?.textContent).toContain('Yesterday, Thursday 31 December');
    expect(yesterdayRow?.textContent).toContain("Counts as Thursday's evening session.");

    act(() => {
      fireEvent.click(yesterdayRow!);
    });

    const savedAt = new Date(useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' })!.startedAt);
    expect(savedAt.getFullYear()).toBe(2026);
    expect(savedAt.getMonth()).toBe(11);
    expect(savedAt.getDate()).toBe(31);
    expect(savedAt.getHours()).toBe(23);
    expect(savedAt.getMinutes()).toBe(59);
  });
});
