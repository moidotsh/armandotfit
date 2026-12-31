// __tests__/app/settingsPartnerStatus.test.tsx
// Q26: the Training partner screen's status block (settings-partner-status) -
// plain lines from what the phone holds: the draft's server session (with
// and without serverSessionId), the auth store, the partner context (not
// linked; linked, not running; linked, running; read failed), and - the
// reads (owner, 2026-12-28) - her session id, her plan, her lifts, both
// builds, and the Reads list (settings-partner-reads), newest first.

import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as RN from 'react-native';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { WorkoutService } from '../../services';
import { err, ok, RepositoryErrorCode } from '../../utils/supabase/repositories';
import { useAuthStore, useNetworkStore, useWorkoutStore } from '../../stores';
import { AuthService } from '../../utils/supabase';
import SettingsScreen, { partnerStatusLines } from '../../app/settings/partner';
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

/** The Reads list: its label, then one line per read, newest first. */
const reads = (container: HTMLElement) =>
  Array.from(byId(container, 'settings-partner-reads')?.children ?? []).map((n) => n.textContent);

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
  it('not linked, no draft on the server: says so line by line; her build is not read', async () => {
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
    const { container } = renderStatus();
    await waitFor(() => expect(lines(container)).toHaveLength(5));
    expect(lines(container)).toEqual([
      'Your session: not on the server',
      'Signed in: yes, user-1-a',
      "Partner's session: not started",
      'Build not read yet',
      'Link: not linked · Last read: never',
    ]);
    expect(byId(container, 'settings-partner-reads')).toBeNull();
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
      'Build not read yet',
      expect.stringMatching(/^Link: linked · Last read: \d\d:\d\d$/),
    ]);
  });

  it('linked, running: since the start, then her session id, her plan and her lifts on one line; the build line; a failed read prints its message', async () => {
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    vi.spyOn(WorkoutService, 'getRunningSession').mockResolvedValue(ok(session(STARTED)));
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' } as never),
    );
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { container } = renderStatus();
    await waitFor(() => expect(lines(container)[2]).toBe(`Tina's session: running since ${clock}`));
    expect(lines(container)[0]).toBe('Your session: not on the server');
    // Her session as the read left it: the id's last 6, no plan published, no live draft read.
    expect(lines(container)[3]).toBe("Tina's session s-run: plan missing, lifts not read yet");
    expect(lines(container)[4]).toBe('Build not read yet');
    expect(lines(container)[5]).toMatch(/^Link: linked · Last read: \d\d:\d\d$/);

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
    expect(lines(container)[4]).toBe('Link: linked · Last read: never');
  });

  it('the Reads list: one line per read, newest first - the time, then what it returned or its error', async () => {
    // The front-return listener, captured so the test can drive a second read.
    let onAppState: ((state: string) => void) | null = null;
    vi.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, handler) => {
      onAppState = handler as (state: string) => void;
      return { remove: () => {} };
    });
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue('user-2');
    let fail = false;
    vi.spyOn(WorkoutService, 'getRunningSession').mockImplementation(async () =>
      fail
        ? err('Network down', RepositoryErrorCode.NETWORK_ERROR)
        : ok({ ...session(STARTED), id: 'sess-abcdef1234' }),
    );
    vi.spyOn(WorkoutService, 'getUserFacts').mockResolvedValue(
      ok({ displayName: 'Tina', weightUnit: 'kg' } as never),
    );
    vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue(ok([]));
    const { container } = renderStatus();
    await waitFor(() => expect(reads(container)).toHaveLength(2));
    expect(reads(container)[0]).toBe('Reads');
    expect(reads(container)[1]).toMatch(/^\d\d:\d\d:\d\d ok ef1234 plan missing lifts not read yet$/);

    // Back to the front: the read fails; its entry is the newest, so it prints first.
    fail = true;
    await act(async () => { onAppState?.('active'); });
    await waitFor(() => expect(reads(container)).toHaveLength(3));
    expect(reads(container)[1]).toMatch(/^\d\d:\d\d:\d\d failed Network down$/);
    expect(reads(container)[2]).toMatch(/^\d\d:\d\d:\d\d ok ef1234 plan missing lifts not read yet$/);
  });
});

describe('partnerStatusLines (the session, plan, lifts and build lines)', () => {
  const base = {
    userId: 'user-1-abcd-efgh',
    draft: null,
    sessionStartedAt: null,
    partnerName: 'Tina',
    running: true,
    startedAt: STARTED,
    lastError: null,
    lastReadAt: STARTED,
    sessionId: 'sess-abcdef1234',
    planStations: null,
    lifts: null,
    myBuild: null,
    partnerBuild: null,
  };

  it('her session line names the id\'s last 6 characters; a plan that is not there reads plan missing', () => {
    const lines = partnerStatusLines(base);
    expect(lines).toContain("Tina's session ef1234: plan missing, lifts not read yet");
    expect(partnerStatusLines({ ...base, planStations: 4, lifts: 3 })).toContain(
      "Tina's session ef1234: plan 4 stations, 3 lifts logged",
    );
    // No session read: no session line at all.
    expect(partnerStatusLines({ ...base, sessionId: null }).some((l) => l.includes('ef1234'))).toBe(false);
  });

  it('the build line: equal builds match, different builds mean one is older, hers absent is not read yet', () => {
    expect(partnerStatusLines({ ...base, myBuild: 'abc123', partnerBuild: 'abc123' })).toContain(
      'Builds match (abc123)',
    );
    expect(partnerStatusLines({ ...base, myBuild: 'abc123', partnerBuild: 'def456' })).toContain(
      "Tina's build def456 is older or newer than yours abc123",
    );
    expect(partnerStatusLines({ ...base, myBuild: 'abc123' })).toContain('Build not read yet');
    expect(partnerStatusLines({ ...base, partnerBuild: 'def456' })).toContain(
      "Tina's build def456; yours not read yet",
    );
  });
});
