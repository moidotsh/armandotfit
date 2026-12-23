// __tests__/app/settingsSections.test.tsx
// SETTINGS SECTIONS (Q7): the Settings home is four groups and eight
// rows in the index's row grammar, each opening one screen; the values
// are facts (linked and not linked, no body weight, no rest days, three
// setups), a loading value prints nothing, and the colophon and Sign
// out stay on the home. Each screen shows the control it owns.

import React from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsScreen from '../../app/settings';
import ProgramSettingsScreen from '../../app/settings/program';
import RestDaysSettingsScreen from '../../app/settings/rest-days';
import DeloadSettingsScreen from '../../app/settings/deload';
import BodyWeightSettingsScreen from '../../app/settings/body-weight';
import PartnerSettingsScreen from '../../app/settings/partner';
import SetupsSettingsScreen from '../../app/settings/setups';
import AppearanceSettingsScreen from '../../app/settings/appearance';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { sessionSaveQueue } from '../../services';
import {
  useAuthStore,
  useDeloadStore,
  useNetworkStore,
  useSplitPreferenceStore,
  useWorkoutStore,
} from '../../stores';
import { AuthService } from '../../utils/supabase';
import { fromDisplayWeight, joinFacts } from '../../utils';
import type { Profile, SessionWithDetails } from '../../shared/types';

const MY_CODE = 'pc_KOBA_2026';
const LINKED_AT = '2026-12-22T10:00:00.000Z';

const SIGNED_IN_PROFILE: Profile = {
  id: 'user-1',
  displayName: 'Koba',
  restDays: [],
  sickDays: [],
  weightUnit: 'kg',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function loggedRow(id: string, exerciseName: string, setupLabel: string, position: number) {
  return {
    id,
    sessionId: 'sess-1',
    exerciseId: exerciseName.toLowerCase(),
    exerciseName,
    position,
    tags: [],
    setupLabel,
    loadBasis: 'total' as const,
    loadUnit: null,
    eachSide: null,
    note: null,
    rating: 'right' as const,
    sets: [
      {
        id: `set-${id}`,
        loggedExerciseId: id,
        position: 1,
        reps: 10,
        weight: fromDisplayWeight(60, 'kg'),
        note: null,
      },
    ],
  };
}

/** Two movements, three named setups between them. */
const HISTORY: SessionWithDetails[] = [
  {
    id: 'sess-1',
    userId: 'user-1',
    startedAt: '2026-12-10T18:00:00.000Z',
    note: null,
    splitDay: 2,
    exercises: [
      loggedRow('row-1', 'Lat Pulldown', 'dual pulley', 1),
      loggedRow('row-2', 'Lat Pulldown', 'single pulley', 2),
      loggedRow('row-3', 'Bench Press', 'close grip', 1),
    ],
    cardio: [],
  },
];

/** The RN mock forwards testID as a `testid` attribute. */
function byId(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector(`[testid="${id}"]`);
}

function monthDay(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

type Facts = {
  partner?: { partnerDisplayName: string; connectedAt: string } | null;
  weights?: Array<{ id: string; weightKg: number; recordedAt: string; note: string | null }>;
  profile?: Profile | undefined;
  history?: SessionWithDetails[] | undefined;
};

function makeQueryClient(facts: Facts = {}) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  // No fact set: the query stays loading (it prints nothing).
  if (facts.partner !== undefined) {
    qc.setQueryData(queryKeys.partner.current(), facts.partner);
  }
  if (facts.weights !== undefined) {
    qc.setQueryData(queryKeys.bodyWeight.history(), facts.weights);
  }
  if (facts.profile !== undefined) {
    qc.setQueryData(queryKeys.profile.current(), facts.profile ?? SIGNED_IN_PROFILE);
  }
  if (facts.history !== undefined) {
    qc.setQueryData(queryKeys.workouts.history(), facts.history);
  }
  qc.setQueryData(queryKeys.partner.myCode(), MY_CODE);
  return qc;
}

function wrap(qc: QueryClient, screen: React.ReactElement) {
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>{screen}</ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

function renderHome(facts: Facts = {}) {
  return wrap(makeQueryClient(facts), <SettingsScreen />);
}

const ROW_ORDER = [
  'settings-row-program',
  'settings-row-rest-days',
  'settings-row-deload',
  'settings-row-body-weight',
  'settings-row-partner',
  'settings-row-setups',
  'settings-row-appearance',
  'settings-row-weight-unit',
];

beforeEach(() => {
  vi.clearAllMocks();
  cleanup();
  useAuthStore.getState().reset();
  useAuthStore.getState().setStatus('authenticated');
  useNetworkStore.getState().setOnline();
  useWorkoutStore.getState().resetSession();
  useDeloadStore.getState().setActive(false);
  useSplitPreferenceStore.setState({
    splitType: 'twoADay',
    sessionMode: 'am',
    edition: 'upper',
    liveProgram: { kind: 'edition', split: 'twoADay' },
  });
  sessionSaveQueue.reset();
  vi.spyOn(AuthService, 'onAuthStateChange').mockReturnValue(() => {});
  vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
    userId: 'user-1',
    email: 'me@example.com',
    accessToken: 'tok',
    refreshToken: 'ref',
  });
});

afterEach(() => {
  cleanup();
  sessionSaveQueue.reset();
  vi.restoreAllMocks();
});

describe('Settings home, the sections (Q7)', () => {
  it('Q7-1 - four groups and eight rows in order, the values are facts (not linked, no body weight, no rest days, three setups)', async () => {
    const { container } = renderHome({
      partner: null,
      weights: [],
      profile: SIGNED_IN_PROFILE,
      history: HISTORY,
    });

    await waitFor(() => expect(byId(container, 'settings-row-setups-value')?.textContent).toBe('3 setups'));

    const groups = Array.from(container.querySelectorAll('[testid^="settings-group-"]')).map(
      (el) => el.getAttribute('testid'),
    );
    expect(groups).toEqual([
      'settings-group-training',
      'settings-group-partner',
      'settings-group-setups',
      'settings-group-appearance',
    ]);
    expect(byId(container, 'settings-group-training')?.textContent?.startsWith('Training')).toBe(true);
    expect(byId(container, 'settings-group-partner')?.textContent?.startsWith('Partner')).toBe(true);
    expect(byId(container, 'settings-group-setups')?.textContent?.startsWith('Your setups')).toBe(true);
    expect(byId(container, 'settings-group-appearance')?.textContent?.startsWith('Appearance')).toBe(true);

    const rows = Array.from(container.querySelectorAll('[testid^="settings-row-"]'))
      .filter((el) => !el.getAttribute('testid')?.endsWith('-value'))
      .map((el) => el.getAttribute('testid'));
    expect(rows).toEqual(ROW_ORDER);

    expect(byId(container, 'settings-row-program')?.textContent).toBe('ProgramUpper focus, Lower focus');
    expect(byId(container, 'settings-row-rest-days')?.textContent).toBe('Rest daysNone');
    expect(byId(container, 'settings-row-deload')?.textContent).toBe('Deload weekOff');
    expect(byId(container, 'settings-row-body-weight')?.textContent).toBe('Body weightNot logged yet');
    expect(byId(container, 'settings-row-partner')?.textContent).toBe('Training partnerNot linked');
    expect(byId(container, 'settings-row-setups')?.textContent).toBe('Setups3 setups');
    expect(byId(container, 'settings-row-appearance')?.textContent).toBe('ThemeAuto');
    expect(byId(container, 'settings-row-weight-unit')?.textContent).toBe('Weight unitKilograms');

    // The a11y label reads title, value, "opens".
    expect(byId(container, 'settings-row-program')?.getAttribute('aria-label')).toBe(
      'Program, Upper focus, Lower focus, opens',
    );
  });

  it('Q7-1b - linked: the partner row names her and the month-day of the link; the latest weight with its unit and date; rest days as short names; deload on', async () => {
    const { container } = renderHome({
      partner: { partnerDisplayName: 'Tina', connectedAt: LINKED_AT },
      weights: [
        { id: 'w-2', weightKg: 79.3, recordedAt: '2026-12-22T08:00:00.000Z', note: null },
        { id: 'w-1', weightKg: 78.9, recordedAt: '2026-12-15T08:00:00.000Z', note: null },
      ],
      profile: { ...SIGNED_IN_PROFILE, restDays: [1, 4] },
      history: HISTORY,
    });
    useDeloadStore.getState().setActive(true);

    await waitFor(() =>
      expect(byId(container, 'settings-row-partner-value')?.textContent).toBe(
        joinFacts(['Tina', `linked ${monthDay(LINKED_AT)}`]),
      ),
    );
    expect(byId(container, 'settings-row-body-weight-value')?.textContent).toBe(
      joinFacts(['79.3 kg', monthDay('2026-12-22T08:00:00.000Z')]),
    );
    expect(byId(container, 'settings-row-rest-days-value')?.textContent).toBe('Mon Thu');
    expect(byId(container, 'settings-row-deload-value')?.textContent).toBe('On');
  });

  it('Q7-2 - each row navigates to its screen', async () => {
    const { container } = renderHome({ partner: null, history: HISTORY });
    await waitFor(() => expect(byId(container, 'settings-row-setups')).toBeTruthy());

    const routes: Array<[string, string]> = [
      ['settings-row-program', '/settings/program'],
      ['settings-row-rest-days', '/settings/rest-days'],
      ['settings-row-deload', '/settings/deload'],
      ['settings-row-body-weight', '/settings/body-weight'],
      ['settings-row-partner', '/settings/partner'],
      ['settings-row-setups', '/settings/setups'],
      ['settings-row-appearance', '/settings/appearance'],
    ];
    for (const [id, route] of routes) {
      vi.mocked(router.push).mockClear();
      fireEvent.click(byId(container, id)!);
      expect(router.push).toHaveBeenCalledWith(route);
    }

    // The Weight unit row opens the same Appearance screen. The seam's
    // double-tap guard drops a second push of one href inside its
    // window, so this row is tapped first in a fresh render.
    cleanup();
    const second = renderHome({ partner: null, profile: SIGNED_IN_PROFILE, history: HISTORY });
    await waitFor(() => expect(byId(second.container, 'settings-row-weight-unit')).toBeTruthy());
    fireEvent.click(byId(second.container, 'settings-row-weight-unit')!);
    expect(router.push).toHaveBeenCalledWith('/settings/appearance');
  });

  it('Q7-2b - each screen shows the control it owns', async () => {
    const screens: Array<[string, React.ReactElement, string[]]> = [
      ['Program', <ProgramSettingsScreen />, ['edition-tile-upper', 'edition-tile-lower']],
      ['Rest days', <RestDaysSettingsScreen />, ['rest-day-0', 'rest-day-6']],
      ['Deload week', <DeloadSettingsScreen />, ['deload-tile-off', 'deload-tile-on']],
      [
        'Body weight',
        <BodyWeightSettingsScreen />,
        ['weight-input', 'weight-log', 'weight-delete-w-1'],
      ],
      [
        'Training partner',
        <PartnerSettingsScreen />,
        ['settings-partner-invite', 'settings-partner-qr', 'settings-partner-share', 'settings-partner-email', 'settings-partner-code'],
      ],
      [
        'Setups',
        <SetupsSettingsScreen />,
        // The note line (settings-setups-note) renders only after a
        // relabel; the relabel tests own it.
        ['settings-your-setups', 'settings-setup-row-0-0'],
      ],
      [
        'Appearance',
        <AppearanceSettingsScreen />,
        ['theme-tile-light', 'theme-tile-dark', 'theme-tile-system', 'unit-tile-kg', 'unit-tile-lb'],
      ],
    ];
    for (const [title, screen, ids] of screens) {
      cleanup();
      const qc = makeQueryClient({
        history: HISTORY,
        weights: [{ id: 'w-1', weightKg: 79.3, recordedAt: '2026-12-22T08:00:00.000Z', note: null }],
      });
      const { container, getByText } = wrap(qc, screen);
      await waitFor(() => expect(byId(container, ids[0])).toBeTruthy());
      expect(getByText(title)).toBeTruthy();
      for (const id of ids) {
        expect(byId(container, id), `${title}: ${id}`).toBeTruthy();
      }
    }
  });

  it('Q7-3 - the colophon and Sign out stay on the home, the signed-in line reads the session', async () => {
    const { container, getByText } = renderHome({ partner: null, profile: SIGNED_IN_PROFILE, history: HISTORY });
    await waitFor(() => expect(getByText('Version')).toBeTruthy());
    expect(getByText('0.1.0')).toBeTruthy();
    expect(byId(container, 'settings-colophon')).toBeTruthy();
    expect(byId(container, 'settings-account')).toBeTruthy();
    expect(byId(container, 'settings-signout')?.textContent).toBe('Sign out');
    expect(container.textContent).toContain('Signed in as me@example.com');
  });

  it('Q7-4 - a loading value prints nothing, never a placeholder', () => {
    const { container } = renderHome();
    for (const id of [
      'settings-row-rest-days',
      'settings-row-body-weight',
      'settings-row-partner',
      'settings-row-setups',
      'settings-row-weight-unit',
    ]) {
      expect(byId(container, `${id}-value`)?.textContent).toBe('');
    }
    expect(container.textContent).not.toContain('Not linked');
    expect(container.textContent).not.toContain('Not logged yet');
    expect(container.textContent).not.toContain('None');
    expect(container.textContent).not.toContain('0 setups');
    // The a11y label of a row without a value reads title, "opens".
    expect(byId(container, 'settings-row-partner')?.getAttribute('aria-label')).toBe(
      'Training partner, opens',
    );
  });
});
