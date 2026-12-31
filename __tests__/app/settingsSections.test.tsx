// __tests__/app/settingsSections.test.tsx
// SETTINGS SECTIONS (Q7): the Settings home is four groups and eight
// rows in the index's row grammar; the values are facts (linked and not
// linked, no body weight, three setups), a loading value prints nothing,
// and the colophon and Sign out stay on the home. Each screen shows the
// control it owns.
//
// SETTINGS INLINE (Q8): the four one-line settings are controls ON
// their row (Rest days, Deload week, Theme, Weight unit - no chevron,
// no value text, the row is not a button; D1, D4) and their screens and
// routes are gone; the screen rows keep their value and the chevron.
// Each control works on the page through today's write. Q10: Program
// is a control row too (its screen and route are gone).

import React from 'react';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { theme } from '../../constants';
import { router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsScreen from '../../app/settings';
import BodyWeightSettingsScreen from '../../app/settings/body-weight';
import PartnerSettingsScreen from '../../app/settings/partner';
import SetupsSettingsScreen from '../../app/settings/setups';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { sessionSaveQueue } from '../../services';
import { NavigationPath } from '../../navigation/NavigationHelper';
import * as NavigationBarrel from '../../navigation';
import { getAiRouteMetadata } from '../../navigation/routeMetadata';
import { userProfileRepository } from '../../utils/supabase/repositories';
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
  dynamicRestDays: 0,
  daysOff: [],
  weightUnit: 'kg',
  programPreference: null,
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

/** A doubled top set (Bench Press close grip: 60, then 125): one
 *  History Doctor suspect. */
const DOCTOR_HISTORY: SessionWithDetails[] = [
  HISTORY[0],
  {
    ...HISTORY[0],
    id: 'sess-2',
    startedAt: '2026-12-12T18:00:00.000Z',
    exercises: [
      {
        ...loggedRow('row-4', 'Bench Press', 'close grip', 1),
        sessionId: 'sess-2',
        sets: [
          { id: 'set-row-4', loggedExerciseId: 'row-4', position: 1, reps: 10, weight: 125, note: null },
        ],
      },
    ],
  },
];

/** The RN mock forwards testID as a `testid` attribute. */
function byId(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector(`[testid="${id}"]`);
}

function monthDay(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** The flattened style prop of a rendered RN element. */
function flattenedStyle(el: Element | null | undefined): Record<string, unknown> {
  const key = el ? Object.keys(el).find((k) => k.startsWith('__reactProps')) : undefined;
  const raw = key ? ((el as unknown as Record<string, unknown>)[key] as { style?: unknown }).style : undefined;
  const out: Record<string, unknown> = {};
  const visit = (item: unknown) => {
    if (!item) return;
    if (Array.isArray(item)) {
      item.forEach(visit);
    } else if (typeof item === 'object') {
      Object.assign(out, item);
    }
  };
  visit(raw);
  return out;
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

/** A screen row: one button, a value, a chevron (the icon mock is a
 *  host tag named after the icon). A control row: none of the three. */
function isScreenRow(row: HTMLElement): boolean {
  return row.getAttribute('role') === 'button' && row.querySelector('chevronright') !== null;
}

const SCREEN_ROWS = [
  'settings-row-body-weight',
  'settings-row-partner',
  'settings-row-setups',
  'settings-row-history-doctor',
];
const CONTROL_ROWS = [
  'settings-row-program',
  'settings-row-rest-days',
  'settings-row-deload',
  'settings-row-appearance',
  'settings-row-weight-unit',
];

const ROW_ORDER = [
  'settings-row-program',
  'settings-row-rest-days',
  'settings-row-dynamic-rest-days',
  'settings-row-rest-days-week',
  'settings-row-deload',
  'settings-row-body-weight',
  'settings-row-partner',
  'settings-row-setups',
  'settings-row-history-doctor',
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
  it('Q7-1 - four groups and eleven rows in order; the screen rows carry a value and a chevron, the control rows carry their control and no chevron (Q8-1)', async () => {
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

    // The three screen rows: one button, the value, the chevron; the
    // a11y label reads title, value, "opens".
    expect(byId(container, 'settings-row-body-weight')?.textContent).toBe('Body weightNot logged yet');
    expect(byId(container, 'settings-row-partner')?.textContent).toBe('Training partnerNot linked');
    expect(byId(container, 'settings-row-setups')?.textContent).toBe('Setups3 setups');
    expect(byId(container, 'settings-row-history-doctor')?.textContent).toBe('History doctorClean');
    for (const id of SCREEN_ROWS) {
      const row = byId(container, id)!;
      expect(isScreenRow(row), `${id}: a button with a chevron`).toBe(true);
      expect(byId(container, `${id}-value`), `${id}: its value`).toBeTruthy();
    }

    // The five control rows (Q8): not a button, no chevron, no value
    // text - the control itself sits on the row, its cells are the
    // buttons, the words are D2's.
    expect(byId(container, 'settings-row-program')?.textContent).toBe('ProgramUpper focusLower focus');
    expect(byId(container, 'settings-row-rest-days')?.textContent).toBe('Rest weekdaysSMTWTFS');
    expect(byId(container, 'settings-row-dynamic-rest-days')?.textContent).toBe(
      'Dynamic rest days\u22120+',
    );
    // The read-only rest-days-a-week readout: the sum of static + dynamic.
    expect(byId(container, 'settings-row-rest-days-week')?.textContent).toBe('Rest days a week0');
    expect(byId(container, 'settings-row-deload')?.textContent).toBe('Deload weekOffOn');
    expect(byId(container, 'settings-row-appearance')?.textContent).toBe('ThemeLightDarkAuto');
    expect(byId(container, 'settings-row-weight-unit')?.textContent).toBe('Weight unitKilogramsPounds');
    for (const id of CONTROL_ROWS) {
      const row = byId(container, id)!;
      expect(row.tagName.toLowerCase()).toBe('view');
      expect(row.getAttribute('role')).toBeNull();
      expect(row.querySelector('chevronright'), `${id}: no chevron`).toBeNull();
      expect(byId(container, `${id}-value`), `${id}: no value text`).toBeNull();
      expect(row.querySelector('[role="radio"], [role="checkbox"]'), `${id}: its cells`).toBeTruthy();
    }
    // The controls' own a11y labels stay as they were on the screens.
    expect(byId(container, 'deload-tile-off')?.getAttribute('aria-label')).toBe('Deload week off');
    expect(byId(container, 'edition-tile-lower')?.getAttribute('aria-label')).toBe('Lower focus program');
    expect(byId(container, 'theme-tile-system')?.getAttribute('aria-label')).toBe('Theme Auto');
    expect(byId(container, 'unit-tile-lb')?.getAttribute('aria-label')).toBe('Weights in pounds');
    expect(byId(container, 'rest-day-3')?.getAttribute('aria-label')).toBe('Wednesday rest day');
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
    // The rest days and the deload flag read on their controls (Q8).
    expect(byId(container, 'rest-day-1')?.getAttribute('accessibilitystate')).toContain('checked:true');
    expect(byId(container, 'rest-day-4')?.getAttribute('accessibilitystate')).toContain('checked:true');
    expect(byId(container, 'rest-day-0')?.getAttribute('accessibilitystate')).toContain('checked:false');
    // Static Monday + Thursday, dynamic 0: the readout says 2.
    expect(byId(container, 'settings-row-rest-days-week-value')?.textContent).toBe('2');
    expect(byId(container, 'deload-tile-on')?.getAttribute('accessibilitystate')).toContain('selected:true');
    expect(byId(container, 'deload-tile-off')?.getAttribute('accessibilitystate')).toContain('selected:false');
  });

  it('Q7-1c - Rest weekdays is a one-line control row with its seven cells; the Dynamic rest days row is its title and stepper', async () => {
    const { container } = renderHome({ partner: null, profile: SIGNED_IN_PROFILE, history: HISTORY });
    await waitFor(() => expect(byId(container, 'settings-row-setups-value')?.textContent).toBe('3 setups'));

    const restRow = byId(container, 'settings-row-rest-days')!;
    expect(restRow.textContent).toBe('Rest weekdaysSMTWTFS');
    for (let d = 0; d < 7; d += 1) {
      const cell = byId(restRow, `rest-day-${d}`)!;
      expect(cell, `rest-day-${d} inside the row`).toBeTruthy();
      expect([28, 28]).toEqual([flattenedStyle(cell).width, flattenedStyle(cell).height]);
    }

    const dynamicRow = byId(container, 'settings-row-dynamic-rest-days')!;
    expect(dynamicRow.textContent).toBe(
      'Dynamic rest days\u22120+',
    );
    expect(byId(dynamicRow, 'dynamic-rest-day-dec')).toBeTruthy();
    expect(byId(dynamicRow, 'dynamic-rest-day-value')?.textContent).toBe('0');
    expect(byId(dynamicRow, 'dynamic-rest-day-inc')).toBeTruthy();
  });

  it('Q7-2 - each screen row navigates to its screen; a control row pushes no route', async () => {
    const { container } = renderHome({ partner: null, history: HISTORY });
    await waitFor(() => expect(byId(container, 'settings-row-setups')).toBeTruthy());

    const routes: Array<[string, string]> = [
      ['settings-row-body-weight', '/settings/body-weight'],
      ['settings-row-partner', '/settings/partner'],
      ['settings-row-setups', '/settings/setups'],
      ['settings-row-history-doctor', '/history-doctor'],
    ];
    for (const [id, route] of routes) {
      vi.mocked(router.push).mockClear();
      fireEvent.click(byId(container, id)!);
      expect(router.push).toHaveBeenCalledWith(route);
    }

    for (const id of CONTROL_ROWS) {
      vi.mocked(router.push).mockClear();
      fireEvent.click(byId(container, id)!);
      expect(router.push).not.toHaveBeenCalled();
    }
  });

  it('Q7-2b - each remaining screen shows the control it owns, under the desk heading treatment', async () => {
    const screens: Array<[string, React.ReactElement, string]> = [
      [
        'Body weight',
        <BodyWeightSettingsScreen key="body-weight" />,
        'weight-input',
      ],
      ['Training partner', <PartnerSettingsScreen key="partner" />, 'settings-partner-invite'],
      // The note line (settings-setups-note) renders only after a
      // relabel; the relabel tests own it.
      ['Setups', <SetupsSettingsScreen key="setups" />, 'settings-your-setups'],
    ];
    for (const [title, screen, id] of screens) {
      cleanup();
      const qc = makeQueryClient({
        history: HISTORY,
        weights: [{ id: 'w-1', weightKg: 79.3, recordedAt: '2026-12-22T08:00:00.000Z', note: null }],
      });
      const { container, getByText } = wrap(qc, screen);
      await waitFor(() => expect(byId(container, id)).toBeTruthy());
      expect(getByText(title)).toBeTruthy();
      // The title rides the header row on the chevron's line (Q9).
      expect(byId(container, 'desk-header-col')?.textContent).toBe(title);
    }
  });

  it('Q7-2a - the History doctor row: the suspect count as N to look at, Clean without one', async () => {
    const suspect = renderHome({ partner: null, history: DOCTOR_HISTORY });
    await waitFor(() =>
      expect(byId(suspect.container, 'settings-row-history-doctor-value')?.textContent).toBe('1 to look at'),
    );
  });

  it('Q7-3 - the Account block: the signed-in fact row, Sign out as the red ruled row, the version as the last line', async () => {
    // The global expo-constants mock carries no version; app.json says 1.0.0.
    Object.assign(Constants.expoConfig!, { version: '1.0.0' });
    const signOut = vi.spyOn(AuthService, 'signOut').mockResolvedValue(undefined);
    const { container, getByText, queryByText } = renderHome({
      partner: null,
      profile: SIGNED_IN_PROFILE,
      history: HISTORY,
    });
    await waitFor(() => expect(getByText('Account')).toBeTruthy());
    const account = byId(container, 'settings-account')!;
    expect(account.textContent?.startsWith('Account')).toBe(true);
    expect(getByText('Signed in as').textContent).toBe('Signed in as');
    expect(getByText('me@example.com').textContent).toBe('me@example.com');

    const signout = byId(container, 'settings-signout')!;
    expect(signout.textContent).toBe('Sign out');
    expect(signout.getAttribute('aria-label')).toBe('Sign out');
    expect(signout.getAttribute('role')).toBe('button');
    expect(flattenedStyle(signout).minHeight).toBe(56);
    expect(flattenedStyle(signout).justifyContent).toBe('center');
    expect(flattenedStyle(getByText('Sign out')).color).toBe(theme.colors.light.brandText);
    fireEvent.click(signout);
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));

    const version = byId(container, 'settings-version-line')!;
    expect(version.textContent).toBe('armandotfit 1.0.0');
    expect(flattenedStyle(version).color).toBe(theme.colors.light.textMuted);
    expect(container.textContent?.endsWith('armandotfit 1.0.0')).toBe(true);
    expect(queryByText('Version')).toBeNull();
    expect(queryByText('0.1.0')).toBeNull();
    expect(container.textContent).not.toContain('0.1.0');
    expect(byId(container, 'settings-colophon')).toBeTruthy();
  });

  it('Q7-3b - the version line ends with the build hash this phone loaded, when the page names one', async () => {
    Object.assign(Constants.expoConfig!, { version: '1.0.0' });
    const script = document.createElement('script');
    script.src = '/_expo/static/js/web/entry-abc123.js';
    document.head.appendChild(script);
    try {
      const { container } = renderHome({ partner: null, profile: SIGNED_IN_PROFILE, history: HISTORY });
      await waitFor(() =>
        expect(byId(container, 'settings-version-line')?.textContent).toBe('armandotfit 1.0.0 abc123'),
      );
      expect(container.textContent?.endsWith('armandotfit 1.0.0 abc123')).toBe(true);
    } finally {
      script.remove();
    }
  });

  it('Q7-4 - a loading value prints nothing, never a placeholder', () => {
    const { container } = renderHome();
    for (const id of [
      'settings-row-body-weight',
      'settings-row-partner',
      'settings-row-setups',
      'settings-row-history-doctor',
    ]) {
      expect(byId(container, `${id}-value`)?.textContent).toBe('');
    }
    expect(container.textContent).not.toContain('Not linked');
    expect(container.textContent).not.toContain('Not logged yet');
    expect(container.textContent).not.toContain('0 setups');
    expect(container.textContent).not.toContain('Clean');
    // A profile still loading: the rest-day cells sit unchecked and
    // disabled (the write waits for the read), nothing prints a word.
    expect(byId(container, 'rest-day-2')?.getAttribute('accessibilitystate')).toContain('disabled:true');
    // The a11y label of a row without a value reads title, "opens".
    expect(byId(container, 'settings-row-partner')?.getAttribute('aria-label')).toBe(
      'Training partner, opens',
    );
  });

  it("Q8-2 - each control works on the page through today's write", async () => {
    useAuthStore.getState().setSession({ userId: 'user-1', email: 'me@example.com' });
    const update = vi
      .spyOn(userProfileRepository, 'update')
      .mockResolvedValue({ success: true, data: SIGNED_IN_PROFILE });
    const { container } = renderHome({ partner: null, profile: SIGNED_IN_PROFILE, history: HISTORY });
    await waitFor(() => expect(byId(container, 'settings-row-setups-value')?.textContent).toBe('3 setups'));
    // Program: the edition writes the split preference (Q10).
    expect(byId(container, 'edition-tile-upper')?.getAttribute('accessibilitystate')).toContain('selected:true');
    fireEvent.click(byId(container, 'edition-tile-lower')!);
    expect(useSplitPreferenceStore.getState().edition).toBe('lower');
    await waitFor(() =>
      expect(byId(container, 'edition-tile-lower')?.getAttribute('accessibilitystate')).toContain('selected:true'),
    );

    // Deload week: the persisted UI flag.
    expect(useDeloadStore.getState().active).toBe(false);
    fireEvent.click(byId(container, 'deload-tile-on')!);
    expect(useDeloadStore.getState().active).toBe(true);
    await waitFor(() =>
      expect(byId(container, 'deload-tile-on')?.getAttribute('accessibilitystate')).toContain('selected:true'),
    );
    fireEvent.click(byId(container, 'deload-tile-off')!);
    expect(useDeloadStore.getState().active).toBe(false);

    // Theme: the theme context's preference (Auto by default).
    expect(byId(container, 'theme-tile-system')?.getAttribute('accessibilitystate')).toContain('selected:true');
    fireEvent.click(byId(container, 'theme-tile-dark')!);
    await waitFor(() =>
      expect(byId(container, 'theme-tile-dark')?.getAttribute('accessibilitystate')).toContain('selected:true'),
    );
    expect(byId(container, 'theme-tile-dark')?.getAttribute('aria-label')).toBe('Theme Dark');

    // Weight unit: the patch-profile mutation, skipped when unchanged.
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(byId(container, 'unit-tile-kg')!);
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(byId(container, 'unit-tile-lb')!);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith('user-1', { weightUnit: 'lb' });

    // Rest days: each weekday toggle patches the sorted list derived
    // from the cached profile (onSettled re-reads the server row, so
    // each tap is read off its own render).
    fireEvent.click(byId(container, 'rest-day-1')!);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update).toHaveBeenLastCalledWith('user-1', { restDays: [1] });
    cleanup();
    const second = renderHome({ partner: null, profile: { ...SIGNED_IN_PROFILE, restDays: [1] }, history: HISTORY });
    await waitFor(() => expect(byId(second.container, 'rest-day-1')?.getAttribute('accessibilitystate')).toContain('checked:true'));
    fireEvent.click(byId(second.container, 'rest-day-4')!);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(3));
    expect(update).toHaveBeenLastCalledWith('user-1', { restDays: [1, 4] });
    cleanup();
    const third = renderHome({ partner: null, profile: { ...SIGNED_IN_PROFILE, restDays: [1, 4] }, history: HISTORY });
    await waitFor(() => expect(byId(third.container, 'rest-day-4')?.getAttribute('accessibilitystate')).toContain('checked:true'));
    fireEvent.click(byId(third.container, 'rest-day-1')!);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(4));
    expect(update).toHaveBeenLastCalledWith('user-1', { restDays: [4] });
  });

  it('Q8-3 - the deleted screens answer nothing: no file, no path, no helper, no title; the registry resolves the path to Settings', () => {
    const root = join(__dirname, '../..');
    for (const file of ['deload', 'appearance', 'rest-days', 'program']) {
      expect(existsSync(join(root, `app/settings/${file}.tsx`)), file).toBe(false);
    }
    for (const path of ['settings/deload', 'settings/appearance', 'settings/rest-days', 'settings/program']) {
      expect(Object.values(NavigationPath).includes(path as NavigationPath), path).toBe(false);
      expect(getAiRouteMetadata(`/${path}`).title, path).toBe('Settings');
    }
    expect((NavigationBarrel as Record<string, unknown>).navigateToSettingsDeload).toBeUndefined();
    expect((NavigationBarrel as Record<string, unknown>).navigateToSettingsRestDays).toBeUndefined();
    expect((NavigationBarrel as Record<string, unknown>).navigateToSettingsAppearance).toBeUndefined();
    expect((NavigationBarrel as Record<string, unknown>).navigateToSettingsProgram).toBeUndefined();
    // The app's rule for an unknown route: expo-router renders
    // app/+not-found.tsx (THE DEAD END, "Nothing runs here.", a row back
    // home), mirrored to 404.html by the web export.
    expect(existsSync(join(root, 'app/+not-found.tsx'))).toBe(true);
  });

  it('Q8-4 - dynamic rest days: the stepper patches the count and the readout sums static + dynamic; a seventh static day clamps it', async () => {
    useAuthStore.getState().setSession({ userId: 'user-1', email: 'me@example.com' });
    const update = vi
      .spyOn(userProfileRepository, 'update')
      .mockResolvedValue({ success: true, data: SIGNED_IN_PROFILE });

    const two = renderHome({
      partner: null,
      profile: { ...SIGNED_IN_PROFILE, restDays: [1, 4], dynamicRestDays: 0 },
      history: HISTORY,
    });
    await waitFor(() =>
      expect(byId(two.container, 'settings-row-rest-days-week-value')?.textContent).toBe('2'),
    );
    fireEvent.click(byId(two.container, 'dynamic-rest-day-inc')!);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenLastCalledWith('user-1', { dynamicRestDays: 1 });
    cleanup();

    // Monday, Thursday, dynamic 1 → 3 rest days a week.
    const three = renderHome({
      partner: null,
      profile: { ...SIGNED_IN_PROFILE, restDays: [1, 4], dynamicRestDays: 1 },
      history: HISTORY,
    });
    await waitFor(() =>
      expect(byId(three.container, 'settings-row-rest-days-week-value')?.textContent).toBe('3'),
    );
    fireEvent.click(byId(three.container, 'dynamic-rest-day-dec')!);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update).toHaveBeenLastCalledWith('user-1', { dynamicRestDays: 0 });
    cleanup();

    // Six static days + dynamic 1 fills the week: the increment is
    // disabled, and adding the seventh static day clamps the dynamic count.
    const full = renderHome({
      partner: null,
      profile: {
        ...SIGNED_IN_PROFILE,
        restDays: [0, 1, 2, 3, 4, 5],
        dynamicRestDays: 1,
      },
      history: HISTORY,
    });
    await waitFor(() =>
      expect(byId(full.container, 'settings-row-rest-days-week-value')?.textContent).toBe('7'),
    );
    expect(byId(full.container, 'dynamic-rest-day-inc')?.getAttribute('accessibilitystate')).toContain(
      'disabled:true',
    );
    fireEvent.click(byId(full.container, 'rest-day-6')!);
    await waitFor(() => expect(update).toHaveBeenCalledTimes(3));
    expect(update).toHaveBeenLastCalledWith('user-1', {
      restDays: [0, 1, 2, 3, 4, 5, 6],
      dynamicRestDays: 0,
    });
  });
});
