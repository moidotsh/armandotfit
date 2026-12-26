// __tests__/app/progressionDayOff.test.tsx
// Retroactive day off (owner, 2026-12-26): the Progress screen's
// "Mark a past day off" row opens a calendar sheet up to today; picking
// a day writes it into profile.sickDays (the same list the streak reads
// through), and picking a marked day removes it.

import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { sessionSaveQueue } from '../../services';
import { useAuthStore, useNetworkStore, useProgramOverrideStore, useWorkoutStore } from '../../stores';
import { AuthService } from '../../utils/supabase';
import { userProfileRepository } from '../../utils/supabase/repositories';
import ProgressionScreen from '../../app/progression';
import type { Profile } from '../../shared/types';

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

function makeProfile(sickDays: string[]): Profile {
  return {
    id: 'user-1',
    displayName: 'Lifter',
    restDays: [],
    sickDays,
    weightUnit: 'lb',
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

describe('Progress screen — a past day off can be declared', () => {
  it('picks yesterday in the calendar sheet and writes it to sickDays', async () => {
    const yest = yesterday();
    const yestYmd = ymd(yest);
    const profile = makeProfile([]);
    const update = vi
      .spyOn(userProfileRepository, 'update')
      .mockResolvedValue({ success: true, data: { ...profile, sickDays: [yestYmd] } });
    const qc = makeQueryClient(profile);
    const { container } = renderProgression(qc);

    await waitFor(() => expect(container.querySelector('[testid="day-off-mark"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[testid="day-off-mark"]')!);

    const sheet = container.querySelector('[testid="day-off-sheet"]');
    expect(sheet).toBeTruthy();
    const cell = container.querySelector(`[accessibilitylabel="${dayLabel(yest)}"]`);
    expect(cell).toBeTruthy();
    fireEvent.click(cell!);

    const confirm = container.querySelector('[testid="day-off-confirm"]') as HTMLElement | null;
    expect(confirm).toBeTruthy();
    expect(confirm!.textContent).toMatch(/Mark .* off/);
    fireEvent.click(confirm!);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith('user-1', { sickDays: [yestYmd] });
  });

  it('a marked past day can be removed from the same sheet', async () => {
    const yest = yesterday();
    const yestYmd = ymd(yest);
    const profile = makeProfile([yestYmd]);
    const update = vi
      .spyOn(userProfileRepository, 'update')
      .mockResolvedValue({ success: true, data: { ...profile, sickDays: [] } });
    const qc = makeQueryClient(profile);
    const { container } = renderProgression(qc);

    await waitFor(() => expect(container.querySelector('[testid="day-off-mark"]')).toBeTruthy());
    fireEvent.click(container.querySelector('[testid="day-off-mark"]')!);
    expect(container.querySelector('[testid="day-off-marked"]')?.textContent).toContain('Marked:');

    const cell = container.querySelector(`[accessibilitylabel="${dayLabel(yest)}"]`);
    fireEvent.click(cell!);
    const confirm = container.querySelector('[testid="day-off-confirm"]') as HTMLElement | null;
    expect(confirm!.textContent).toMatch(/^Remove /);
    fireEvent.click(confirm!);

    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith('user-1', { sickDays: [] });
  });
});
