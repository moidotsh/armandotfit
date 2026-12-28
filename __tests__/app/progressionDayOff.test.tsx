// __tests__/app/progressionDayOff.test.tsx
// Days off with kinds (owner, 2026-12-26): the Progress screen declares
// a day off (up to today) with its kind — sick, gym closed, unplanned
// rest - in profile.daysOff; the streak reads through sick and closed
// marks, an unplanned rest breaks it.
// Picking a marked date loads its kind; same kind removes it, another
// kind saves the change. The old one-tap today row still marks today as
// sick.

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { sessionSaveQueue } from '../../services';
import { useAuthStore, useNetworkStore, useProgramOverrideStore, useWorkoutStore } from '../../stores';
import { AuthService } from '../../utils/supabase';
import { userProfileRepository } from '../../utils/supabase/repositories';
import ProgressionScreen from '../../app/progression';
import type { DayOffMark, Profile } from '../../shared/types';

function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function yesterday(): Date {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d;
}

/** CalendarGrid's day-cell accessibility label (date-fns EEEE, MMMM d, yyyy). */
function dayLabel(d: Date): string {
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' });
  const month = d.toLocaleDateString('en-US', { month: 'long' });
  return `${weekday}, ${month} ${d.getDate()}, ${d.getFullYear()}`;
}

function makeProfile(daysOff: DayOffMark[]): Profile {
  return {
    id: 'user-1',
    displayName: 'Lifter',
    restDays: [],
    dynamicRestDays: 0,
    daysOff,
    weightUnit: 'lb',
    programPreference: null,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeQueryClient(profile: Profile) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.profile.current(), profile);
  qc.setQueryData(queryKeys.workouts.history(), []);
  const threeDaysAgo = new Date();
  threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
  qc.setQueryData(queryKeys.workouts.activity(), [
    {
      id: 's-1',
      userId: 'user-1',
      startedAt: threeDaysAgo.toISOString(),
      splitDay: 1,
      note: null,
    },
  ]);
  qc.setQueryData(queryKeys.bodyWeight.history(), []);
  return qc;
}

function renderProgression(qc: QueryClient) {
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <ProgressionScreen />
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const byAttr = (container: HTMLElement, attr: string, value: string) =>
  container.querySelector(`[${attr}="${value}"]`);

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.getState().reset();
  useNetworkStore.getState().setOnline();
  useWorkoutStore.getState().resetSession();
  useProgramOverrideStore.setState({ overrides: {} });
  sessionSaveQueue.reset();
  vi.spyOn(AuthService, 'onAuthStateChange').mockReturnValue(() => {});
  vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
    userId: 'user-1',
    email: 'lifter@example.com',
    accessToken: 'tok',
    refreshToken: 'ref',
  });
  useAuthStore.getState().setSession({ userId: 'user-1', email: 'lifter@example.com' });
});

afterEach(() => {
  vi.restoreAllMocks();
  useWorkoutStore.getState().resetSession();
  useProgramOverrideStore.setState({ overrides: {} });
  sessionSaveQueue.reset();
});

describe('Progress screen — days off carry their kind', () => {
  it('picks yesterday and Gym closed, then writes the typed mark', async () => {
    const yest = yesterday();
    const yestYmd = ymd(yest);
    const profile = makeProfile([]);
    const update = vi
      .spyOn(userProfileRepository, 'update')
      .mockResolvedValue({ success: true, data: profile });
    const qc = makeQueryClient(profile);
    const { container } = renderProgression(qc);

    await waitFor(() => expect(byAttr(container, 'testid', 'day-off-mark')).toBeTruthy());
    fireEvent.click(byAttr(container, 'testid', 'day-off-mark')!);

    const sheet = byAttr(container, 'testid', 'day-off-sheet');
    expect(sheet).toBeTruthy();
    const cell = byAttr(container, 'accessibilitylabel', dayLabel(yest));
    expect(cell).toBeTruthy();
    fireEvent.click(cell!);
    fireEvent.click(byAttr(container, 'accessibilitylabel', 'Gym closed')!);

    const confirm = byAttr(container, 'testid', 'day-off-confirm') as HTMLElement | null;
    expect(confirm).toBeTruthy();
    expect(confirm!.textContent).toMatch(/^Mark .* · Gym closed$/);
    fireEvent.click(confirm!);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith('user-1', {
      daysOff: [{ date: yestYmd, kind: 'closed' }],
    });
  });

  it('a marked day loads its kind; the same kind offers Remove', async () => {
    const yest = yesterday();
    const yestYmd = ymd(yest);
    const profile = makeProfile([{ date: yestYmd, kind: 'closed' }]);
    const update = vi
      .spyOn(userProfileRepository, 'update')
      .mockResolvedValue({ success: true, data: profile });
    const qc = makeQueryClient(profile);
    const { container } = renderProgression(qc);

    await waitFor(() => expect(byAttr(container, 'testid', 'day-off-mark')).toBeTruthy());
    fireEvent.click(byAttr(container, 'testid', 'day-off-mark')!);
    expect(byAttr(container, 'testid', 'day-off-marked')?.textContent).toContain('Marked: ');
    expect(byAttr(container, 'testid', 'day-off-marked')?.textContent).toContain('Gym closed');

    fireEvent.click(byAttr(container, 'accessibilitylabel', dayLabel(yest))!);
    expect(
      byAttr(container, 'accessibilitylabel', 'Gym closed')?.getAttribute('accessibilitystate'),
    ).toContain('checked:true');
    const confirm = byAttr(container, 'testid', 'day-off-confirm') as HTMLElement | null;
    expect(confirm!.textContent).toMatch(/^Remove /);
    fireEvent.click(confirm!);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith('user-1', { daysOff: [] });
  });

  it('another kind on a marked day saves the change', async () => {
    const yest = yesterday();
    const yestYmd = ymd(yest);
    const profile = makeProfile([{ date: yestYmd, kind: 'closed' }]);
    const update = vi
      .spyOn(userProfileRepository, 'update')
      .mockResolvedValue({ success: true, data: profile });
    const qc = makeQueryClient(profile);
    const { container } = renderProgression(qc);

    await waitFor(() => expect(byAttr(container, 'testid', 'day-off-mark')).toBeTruthy());
    fireEvent.click(byAttr(container, 'testid', 'day-off-mark')!);
    fireEvent.click(byAttr(container, 'accessibilitylabel', dayLabel(yest))!);
    fireEvent.click(byAttr(container, 'accessibilitylabel', 'Sick')!);
    const confirm = byAttr(container, 'testid', 'day-off-confirm') as HTMLElement | null;
    expect(confirm!.textContent).toMatch(/^Save .* · Sick$/);
    fireEvent.click(confirm!);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith('user-1', {
      daysOff: [{ date: yestYmd, kind: 'sick' }],
    });
  });

  it("the sheet's lead sentence says an unplanned rest breaks the streak", async () => {
    const qc = makeQueryClient(makeProfile([]));
    const { container } = renderProgression(qc);

    await waitFor(() => expect(byAttr(container, 'testid', 'day-off-mark')).toBeTruthy());
    fireEvent.click(byAttr(container, 'testid', 'day-off-mark')!);

    const sheet = byAttr(container, 'testid', 'day-off-sheet');
    expect(sheet!.textContent!.replace(/\s+/g, ' ')).toContain(
      'Pick the date and why: sick, the gym closed, or an unplanned rest. ' +
        'The streak reads through sick and closed days; an unplanned rest breaks it.',
    );
  });

  it('the one-tap today row still marks today as sick', async () => {
    const today = ymd(new Date());
    const profile = makeProfile([]);
    const update = vi
      .spyOn(userProfileRepository, 'update')
      .mockResolvedValue({ success: true, data: profile });
    const qc = makeQueryClient(profile);
    const { container } = renderProgression(qc);

    await waitFor(() => expect(byAttr(container, 'testid', 'sick-mark')).toBeTruthy());
    expect(byAttr(container, 'testid', 'sick-mark')?.textContent).toBe('Out sick today?');
    fireEvent.click(byAttr(container, 'testid', 'sick-mark')!);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith('user-1', {
      daysOff: [{ date: today, kind: 'sick' }],
    });
  });

  it('the History doctor link sits under the Analytics row and opens the list', async () => {
    const qc = makeQueryClient(makeProfile([]));
    const { container } = renderProgression(qc);

    await waitFor(() => expect(byAttr(container, 'testid', 'progression-analytics-link')).toBeTruthy());
    const link = byAttr(container, 'testid', 'progression-history-doctor-link')!;
    expect(link.textContent).toBe('History doctorDoubled or halved sessions');
    const text = container.textContent ?? '';
    expect(text.indexOf('Analytics')).toBeLessThan(text.indexOf('History doctor'));

    fireEvent.click(link);
    expect(router.push).toHaveBeenCalledWith('/history-doctor');
  });
});
