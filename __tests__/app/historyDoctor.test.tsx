// __tests__/app/historyDoctor.test.tsx
// The History Doctor's list (owner, 2026-12-28): the suspect exercises
// first under their count, each with its note; every other exercise with
// a history under the search; a row opens the exercise's Doctor screen
// with its name and setup; no history is the one note.

import React from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HistoryDoctorScreen from '../../app/history-doctor';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { useAuthStore, useNetworkStore, useWorkoutStore } from '../../stores';
import { AuthService } from '../../utils/supabase';
import type { SessionWithDetails } from '../../shared/types';

type Lift = { exerciseName: string; setupLabel?: string; sets: number[] };

/** A session of lifts: one logged row per lift, one set per weight (kg, 8 reps). */
function session(id: string, startedAt: string, lifts: Lift[]): SessionWithDetails {
  return {
    id,
    userId: 'user-1',
    startedAt,
    note: null,
    splitDay: null,
    exercises: lifts.map((lift, i) => ({
      id: `${id}-row-${i}`,
      sessionId: id,
      exerciseId: lift.exerciseName.toLowerCase(),
      exerciseName: lift.exerciseName,
      position: i + 1,
      tags: [],
      setupLabel: lift.setupLabel ?? '',
      loadBasis: 'total',
      loadUnit: 'kg',
      eachSide: null,
      note: null,
      rating: null,
      sets: lift.sets.map((weight, j) => ({
        id: `${id}-row-${i}-set-${j}`,
        loggedExerciseId: `${id}-row-${i}`,
        position: j + 1,
        reps: 8,
        weight,
        note: null,
      })),
    })),
    cardio: [],
  };
}

/** A movement's history: one session per weight, a day apart. */
const history = (exerciseName: string, weights: number[], setupLabel?: string): SessionWithDetails[] =>
  weights.map((weight, i) =>
    session(
      `${exerciseName} ${i}`,
      `2026-11-${String(i + 1).padStart(2, '0')}T07:00:00.000Z`,
      [{ exerciseName, setupLabel, sets: [weight] }],
    ),
  );

/** Two suspect series (the owner's first case: about 27.5 typed as the total
 *  for three sessions, then about 59; a pulley setup that halved) and one
 *  clean lift. */
const HISTORY: SessionWithDetails[] = [
  ...history('Incline Dumbbell Press', [27.5, 27.5, 28, 59, 60]),
  ...history('Lat Pulldown', [50, 50, 25, 25], 'dual pulley'),
  ...history('Bench Press', [60, 62.5, 65]),
];

/** The RN mock forwards testID as a `testid` attribute. */
function byId(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector(`[testid="${id}"]`);
}

function typeIntoTextInput(element: Element, text: string) {
  const propsKey = Object.keys(element).find((key) => key.startsWith('__reactProps'));
  const onChangeText = propsKey
    ? (element as unknown as Record<string, Record<string, unknown>>)[propsKey]?.onChangeText
    : undefined;
  if (typeof onChangeText !== 'function') {
    throw new Error('TextInput element has no onChangeText prop');
  }
  act(() => {
    onChangeText(text);
  });
}

function renderDoctor(historyData: SessionWithDetails[]) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.workouts.history(), historyData);
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <HistoryDoctorScreen />
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

const search = (container: HTMLElement) =>
  container.querySelector('[testid="history-doctor-search"] textinput')!;

beforeEach(() => {
  vi.clearAllMocks();
  cleanup();
  useAuthStore.getState().reset();
  useAuthStore.getState().setStatus('authenticated');
  useNetworkStore.getState().setOnline();
  useWorkoutStore.getState().resetSession();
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
  vi.restoreAllMocks();
});

describe('History doctor - the list', () => {
  it('reads 2 to look at over both suspect rows with their notes, then the clean exercise under the search', async () => {
    const { container } = renderDoctor(HISTORY);
    await waitFor(() => expect(byId(container, 'history-doctor-suspects')).toBeTruthy());

    expect(byId(container, 'history-doctor-suspects')?.textContent?.startsWith('2 to look at')).toBe(true);
    expect(byId(container, 'history-doctor-suspect-incline dumbbell press|')?.textContent).toBe(
      'Incline Dumbbell Press3 of 5 sessions',
    );
    expect(byId(container, 'history-doctor-suspect-lat pulldown|dual pulley')?.textContent).toBe(
      'Lat Pulldown2 of 4 sessions',
    );
    expect(byId(container, 'history-doctor-row-bench press|')?.textContent).toBe('Bench Press3 sessions');
    expect(byId(container, 'history-doctor-row-incline dumbbell press|')).toBeNull();

    // The suspects come first; the search heads the rest.
    const text = container.textContent ?? '';
    expect(text.indexOf('2 to look at')).toBeLessThan(text.indexOf('Everything with a history'));
    expect(text.indexOf('Everything with a history')).toBeLessThan(text.indexOf('Bench Press'));
    expect(search(container)).toBeTruthy();
    expect(container.textContent).not.toContain('Nothing matches.');
  });

  it('typing in the search filters by name; an empty result is the one note', async () => {
    const { container } = renderDoctor(HISTORY);
    await waitFor(() => expect(byId(container, 'history-doctor-row-bench press|')).toBeTruthy());

    typeIntoTextInput(search(container), 'BENCH');
    expect(byId(container, 'history-doctor-row-bench press|')).toBeTruthy();

    typeIntoTextInput(search(container), 'zzz');
    expect(container.querySelector('[testid^="history-doctor-row-"]')).toBeNull();
    expect(container.textContent).toContain('Nothing matches.');
    // The suspects stay above the search.
    expect(byId(container, 'history-doctor-suspect-lat pulldown|dual pulley')).toBeTruthy();
  });

  it('a row press opens the exercise with its name and setup; a plain setup passes the empty string', async () => {
    const { container } = renderDoctor(HISTORY);
    await waitFor(() => expect(byId(container, 'history-doctor-suspects')).toBeTruthy());

    fireEvent.click(byId(container, 'history-doctor-suspect-lat pulldown|dual pulley')!);
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/history-doctor/exercise',
      params: { name: 'Lat Pulldown', setup: 'dual pulley' },
    });

    vi.mocked(router.push).mockClear();
    fireEvent.click(byId(container, 'history-doctor-row-bench press|')!);
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/history-doctor/exercise',
      params: { name: 'Bench Press', setup: '' },
    });
  });

  it('no history reads No sessions yet, and nothing else', async () => {
    const { container } = renderDoctor([]);
    await waitFor(() => expect(container.textContent).toContain('No sessions yet.'));
    expect(container.textContent).not.toContain('Everything with a history');
    expect(
      container.querySelector(
        '[testid^="history-doctor-suspect-"], [testid^="history-doctor-row-"], [testid="history-doctor-search"]',
      ),
    ).toBeNull();
  });
});
