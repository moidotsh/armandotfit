// __tests__/app/settingsPartnerStatus.test.tsx
// Q26: the Training partner screen's status block (settings-partner-status) -
// four plain lines from what the phone holds: the draft's server session
// (with and without serverSessionId), the auth store, the partner context
// (not linked; linked, not running; linked, running; read failed).

import React from 'react';
import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { WorkoutService } from '../../services';
import { err, ok, RepositoryErrorCode } from '../../utils/supabase/repositories';
import { useAuthStore, useNetworkStore, useWorkoutStore } from '../../stores';
import { AuthService } from '../../utils/supabase';
import SettingsScreen from '../../app/settings/partner';
import type { SessionWithDetails } from '../../shared/types';

function byId(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector(`[testid="${id}"]`);
}

const session = (startedAt: string): SessionWithDetails =>
  ({ id: 's-run', startedAt, exercises: [], plan: null }) as unknown as SessionWithDetails;

function renderStatus() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.partner.myCode(), 'pc_KOBA_2026');
  qc.setQueryData(queryKeys.workouts.history(), []);
  qc.setQueryData(queryKeys.bodyWeight.history(), []);
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsScreen />
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const lines = (container: HTMLElement) =>
  Array.from(byId(container, 'settings-partner-status')?.children ?? []).map((n) => n.textContent);

const STARTED = new Date('2026-12-23T09:12:00').toString();
const clock = new Date(STARTED).toLocaleTimeString(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

beforeEach(() => {
  vi.clearAllMocks();
  cleanup();
  useAuthStore.getState().reset();
  useNetworkStore.getState().setOnline();
  useWorkoutStore.getState().resetSession();
  useAuthStore.getState().setSession({ userId: 'user-1-abcd-efgh', email: 'me@example.com' });
  vi.spyOn(AuthService, 'onAuthStateChange').mockReturnValue(() => {});
  vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
    userId: 'user-1-abcd-efgh',
    email: 'me@example.com',
    accessToken: 'tok',
    refreshToken: 'ref',
  });
});


afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Settings, Training partner status block (Q26)', () => {
  it('not linked, no draft on the server: says so line by line', async () => {
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    const { container } = renderStatus();
    await waitFor(() => expect(lines(container)).toHaveLength(4));
    expect(lines(container)).toEqual([
      'Your session: not on the server',
      'Signed in: yes, user-1-a',
      "Partner's session: not started",
      'Link: not linked · Last read: never',
    ]);
  });

  it('linked, not running, draft with serverSessionId: the draft time and the last read', async () => {
    useWorkoutStore.getState().startSession({
      startedAt: STARTED,
      program: { kind: 'edition', split: 'twoADay' },
      day: 1,
    });
    useWorkoutStore.setState((s) => ({
      draft: s.draft ? { ...s.draft, serverSessionId: 'srv-1' } : null,
    }));
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(null));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' } as never),
    );
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { container } = renderStatus();
    await waitFor(() => expect(lines(container)[2]).toBe("Tina's session: not started"));
    expect(lines(container)).toEqual([
      `Your session: started ${clock} on the server`,
      'Signed in: yes, user-1-a',
      "Tina's session: not started",
      expect.stringMatching(/^Link: linked · Last read: \d\d:\d\d$/),
    ]);
  });

  it('linked, running: since the start; a failed read prints its message', async () => {
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(session(STARTED)));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' } as never),
    );
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { container } = renderStatus();
    await waitFor(() => expect(lines(container)[2]).toBe(`Tina's session: running since ${clock}`));
    expect(lines(container)[0]).toBe('Your session: not on the server');
    expect(lines(container)[3]).toMatch(/^Link: linked · Last read: \d\d:\d\d$/);

  });

  it('linked, the read fails: the message under the partner line', async () => {
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(
      err('Network down', RepositoryErrorCode.NETWORK_ERROR),
    );
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' } as never),
    );
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { container } = renderStatus();
    await waitFor(() =>
      expect(lines(container)[2]).toBe("Tina's session: read failed: Network down"),
    );
    expect(lines(container)[3]).toBe('Link: linked · Last read: never');
  });
});
