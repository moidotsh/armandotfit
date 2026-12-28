// __tests__/app/historyDoctorExercise.test.tsx
// The History Doctor's exercise screen (owner, 2026-12-28): the proposal's
// sentence with both counts over the rows, the suspects ticked; Apply
// writes exactly the ticked sessions' sets in one call and leaves Done and
// Undo; Undo restores the applied list; the reference toggle flips the
// proposal; the manual path's three cells; an unknown exercise is the one
// note. The services are mocked at their boundary.

import React from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HistoryDoctorExerciseScreen from '../../app/history-doctor/exercise';
import { AuthProvider, ThemeProvider, ToastProvider, useToast } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { COPY_MULTIPLY, WorkoutService } from '../../services';
import { useAuthStore, useNetworkStore, useWorkoutStore } from '../../stores';
import { AuthService, RepositoryError, RepositoryErrorCode } from '../../utils/supabase';
import { joinFacts } from '../../utils';
import type { Profile, SessionWithDetails, WeightUnit } from '../../shared/types';

const ARROW = '\u2192';
const CHECK = '\u2713';
const PRESS = 'Incline Dumbbell Press';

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

/** A movement's plain history: one session per list of set weights, two days apart from Nov 1. */
const history = (prefix: string, exerciseName: string, sets: number[][]): SessionWithDetails[] =>
  sets.map((weights, i) =>
    session(
      `${prefix}${i + 1}`,
      `2026-11-${String(2 * i + 1).padStart(2, '0')}T07:00:00.000Z`,
      [{ exerciseName, sets: weights }],
    ),
  );

/** The owner's first case: three sessions near 27.5 kg typed as the total,
 *  then two near 59 kg; three sets each. */
const HISTORY = history('p', PRESS, [
  [27.5, 25, 22.5],
  [27.5, 25, 22.5],
  [28, 25, 22.5],
  [59, 55, 50],
  [60, 55, 50],
]);

/** A clean lift (nothing doubled or halved), two sets each: the manual path. */
const CLEAN = history('b', 'Bench Press', [[60, 55], [62.5, 55], [65, 55]]);

/** The three ticked sessions' sets, doubled, each with the weight it carried. */
const DOUBLED = [
  { setId: 'p1-row-0-set-0', weight: 55, previousWeight: 27.5 },
  { setId: 'p1-row-0-set-1', weight: 50, previousWeight: 25 },
  { setId: 'p1-row-0-set-2', weight: 45, previousWeight: 22.5 },
  { setId: 'p2-row-0-set-0', weight: 55, previousWeight: 27.5 },
  { setId: 'p2-row-0-set-1', weight: 50, previousWeight: 25 },
  { setId: 'p2-row-0-set-2', weight: 45, previousWeight: 22.5 },
  { setId: 'p3-row-0-set-0', weight: 56, previousWeight: 28 },
  { setId: 'p3-row-0-set-1', weight: 50, previousWeight: 25 },
  { setId: 'p3-row-0-set-2', weight: 45, previousWeight: 22.5 },
];

const profile = (weightUnit: WeightUnit): Profile => ({
  id: 'u1',
  displayName: 'Lifter',
  restDays: [],
  dynamicRestDays: 0,
  daysOff: [],
  weightUnit,
  programPreference: null,
  createdAt: '2026-01-01T00:00:00.000Z',
});

/** The RN mock forwards testID as a `testid` attribute. */
function byId(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector(`[testid="${id}"]`);
}

const text = (container: HTMLElement) => container.textContent ?? '';
const row = (container: HTMLElement, sessionId: string) =>
  byId(container, `history-doctor-tick-${sessionId}`)?.textContent;
const checked = (container: HTMLElement, sessionId: string) =>
  byId(container, `history-doctor-tick-${sessionId}`)?.getAttribute('accessibilitystate');

function typeIntoTextInput(element: Element, value: string) {
  const propsKey = Object.keys(element).find((key) => key.startsWith('__reactProps'));
  const onChangeText = propsKey
    ? (element as unknown as Record<string, Record<string, unknown>>)[propsKey]?.onChangeText
    : undefined;
  if (typeof onChangeText !== 'function') {
    throw new Error('TextInput element has no onChangeText prop');
  }
  act(() => {
    onChangeText(value);
  });
}

/** The kit's cells carry no testID: a cell is found by its word. */
function cell(container: HTMLElement, track: string, word: string): Element {
  const found = [...(byId(container, track)?.querySelectorAll('pressable') ?? [])].find(
    (element) => element.textContent === word,
  );
  if (!found) throw new Error(`No cell ${word} in ${track}`);
  return found;
}

/** The toast stack as text: `type message`, one per toast. */
function ToastProbe() {
  const { toasts } = useToast();
  return <Text testID="toast-probe">{toasts.map((t) => `${t.type} ${t.message}`).join(' | ')}</Text>;
}

function renderDoctor(
  historyData: SessionWithDetails[],
  params: { name: string; setup: string },
  weightUnit: WeightUnit = 'kg',
) {
  vi.mocked(useLocalSearchParams).mockReturnValue(params);
  // The refetch a write triggers lands the same history.
  vi.mocked(WorkoutService.getRecentWithDetails).mockResolvedValue({ success: true, data: historyData });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.workouts.history(), historyData);
  qc.setQueryData(queryKeys.profile.current(), profile(weightUnit));
  const invalidate = vi.spyOn(qc, 'invalidateQueries');
  const view = render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <HistoryDoctorExerciseScreen />
            <ToastProbe />
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
  return { ...view, invalidate };
}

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
  // The services at their boundary: the write answers with what it was
  // given, the undo with the weights the sets carried.
  vi.spyOn(WorkoutService, 'getRecentWithDetails').mockResolvedValue({ success: true, data: [] });
  vi.spyOn(WorkoutService, 'rescaleHistorySets').mockImplementation(async (changes) => ({
    success: true,
    data: { applied: [...changes] },
  }));
  vi.spyOn(WorkoutService, 'restoreHistorySets').mockImplementation(async (applied) => ({
    success: true,
    data: { applied: applied.map((set) => ({ ...set, weight: set.previousWeight })) },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('History doctor - the exercise', () => {
  it('prints the proposal: the figure and the sentence with both counts, the suspects ticked with their after-weights, the reference rows worded, under the header note', async () => {
    const { container } = renderDoctor(HISTORY, { name: PRESS, setup: '' });
    await waitFor(() => expect(byId(container, 'history-doctor-apply')).toBeTruthy());

    expect(text(container)).toContain(
      'The last 2 sessions run at 60 kg. The 3 before them run at about half that.',
    );
    expect(text(container)).toContain(joinFacts(['plain', '5 sessions since Nov 1']));
    expect(row(container, 'p1')).toBe(`${CHECK}Nov 127.5${COPY_MULTIPLY}8 with 3 sets${ARROW} 55`);
    expect(row(container, 'p3')).toBe(`${CHECK}Nov 528${COPY_MULTIPLY}8 with 3 sets${ARROW} 56`);
    expect(row(container, 'p5')).toBe(`Nov 960${COPY_MULTIPLY}8 with 3 setsreference`);
    expect(checked(container, 'p1')).toBe('checked:true');
    expect(checked(container, 'p4')).toBe('checked:false');
    expect(byId(container, 'history-doctor-apply')?.textContent).toBe('Double the 3 ticked sessions');
    expect(byId(container, 'history-doctor-reference')?.textContent).toBe('Use the oldest as reference');
    expect(byId(container, 'history-doctor-mode')).toBeNull();
  });

  it('Apply calls rescaleHistorySets once with exactly the three ticked sessions sets, doubled with their previous weights; Done and Undo follow, the toast names the count, the workouts refetch, nothing stays ticked', async () => {
    const { container, invalidate } = renderDoctor(HISTORY, { name: PRESS, setup: '' });
    await waitFor(() => expect(byId(container, 'history-doctor-apply')).toBeTruthy());

    fireEvent.click(byId(container, 'history-doctor-apply')!);
    await waitFor(() => expect(text(container)).toContain('Done. 3 sessions doubled.'));

    expect(WorkoutService.rescaleHistorySets).toHaveBeenCalledTimes(1);
    expect(WorkoutService.rescaleHistorySets).toHaveBeenCalledWith(DOUBLED);
    expect(byId(container, 'history-doctor-undo')).toBeTruthy();
    expect(text(container)).toContain('success 3 sessions doubled');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.workouts.all });
    expect(checked(container, 'p1')).toBe('checked:false');
    expect(WorkoutService.getRecentWithDetails).toHaveBeenCalled();
  });

  it('Undo calls restoreHistorySets with the applied list, toasts Restored, refetches, and clears the line', async () => {
    const { container, invalidate } = renderDoctor(HISTORY, { name: PRESS, setup: '' });
    await waitFor(() => expect(byId(container, 'history-doctor-apply')).toBeTruthy());
    fireEvent.click(byId(container, 'history-doctor-apply')!);
    await waitFor(() =>
      expect(byId(container, 'history-doctor-apply')?.textContent).toBe('Double the 0 ticked sessions'),
    );
    invalidate.mockClear();

    fireEvent.click(byId(container, 'history-doctor-undo')!);
    await waitFor(() => expect(text(container)).toContain('success Restored'));

    expect(WorkoutService.restoreHistorySets).toHaveBeenCalledTimes(1);
    expect(WorkoutService.restoreHistorySets).toHaveBeenCalledWith(DOUBLED);
    expect(byId(container, 'history-doctor-undo')).toBeNull();
    expect(text(container)).not.toContain('Done.');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.workouts.all });
  });

  it('a refused write toasts the message and keeps what landed for Undo', async () => {
    vi.mocked(WorkoutService.rescaleHistorySets).mockResolvedValue({
      success: false,
      error: new RepositoryError('Refused', RepositoryErrorCode.VALIDATION_ERROR),
      applied: DOUBLED.slice(0, 3),
    });
    const { container } = renderDoctor(HISTORY, { name: PRESS, setup: '' });
    await waitFor(() => expect(byId(container, 'history-doctor-apply')).toBeTruthy());

    fireEvent.click(byId(container, 'history-doctor-apply')!);
    await waitFor(() => expect(text(container)).toContain('Done. 1 sessions doubled.'));

    expect(text(container)).toContain('error Refused');
    expect(text(container)).not.toContain('success');
    expect(checked(container, 'p1')).toBe('checked:false');
    expect(WorkoutService.restoreHistorySets).not.toHaveBeenCalled();
  });

  it('the reference toggle flips the proposal: the oldest stretch the reference, the two recent sessions halved and ticked', async () => {
    const { container } = renderDoctor(HISTORY, { name: PRESS, setup: '' });
    await waitFor(() => expect(byId(container, 'history-doctor-reference')).toBeTruthy());

    fireEvent.click(byId(container, 'history-doctor-reference')!);

    expect(text(container)).toContain(
      'The first 3 sessions run at 28 kg. The 2 after them run at about double that.',
    );
    expect(row(container, 'p1')).toBe(`Nov 127.5${COPY_MULTIPLY}8 with 3 setsreference`);
    expect(row(container, 'p5')).toBe(`${CHECK}Nov 960${COPY_MULTIPLY}8 with 3 sets${ARROW} 30`);
    expect(byId(container, 'history-doctor-apply')?.textContent).toBe('Halve the 2 ticked sessions');
    expect(byId(container, 'history-doctor-reference')?.textContent).toBe('Use the newest as reference');

    fireEvent.click(byId(container, 'history-doctor-apply')!);
    await waitFor(() => expect(WorkoutService.rescaleHistorySets).toHaveBeenCalledTimes(1));
    expect(vi.mocked(WorkoutService.rescaleHistorySets).mock.calls[0][0]).toEqual([
      { setId: 'p4-row-0-set-0', weight: 29.5, previousWeight: 59 },
      { setId: 'p4-row-0-set-1', weight: 27.5, previousWeight: 55 },
      { setId: 'p4-row-0-set-2', weight: 25, previousWeight: 50 },
      { setId: 'p5-row-0-set-0', weight: 30, previousWeight: 60 },
      { setId: 'p5-row-0-set-1', weight: 27.5, previousWeight: 55 },
      { setId: 'p5-row-0-set-2', weight: 25, previousWeight: 50 },
    ]);
  });

  it('a series nothing doubled or halved is the manual path: nothing ticked and Apply disabled; the three cells give x2, /2 and the typed weight, written in kg for a pound lifter', async () => {
    const { container } = renderDoctor(CLEAN, { name: 'Bench Press', setup: '' }, 'lb');
    await waitFor(() => expect(byId(container, 'history-doctor-mode')).toBeTruthy());

    expect(text(container)).toContain('132.3');
    expect(checked(container, 'b1')).toBe('checked:false');
    expect(byId(container, 'history-doctor-apply')?.hasAttribute('disabled')).toBe(true);
    expect(byId(container, 'history-doctor-set-weight')).toBeNull();

    // x2 is the standing mode: the ticked session's sets double in storage.
    fireEvent.click(byId(container, 'history-doctor-tick-b1')!);
    expect(row(container, 'b1')).toBe(`${CHECK}Nov 1132.3${COPY_MULTIPLY}8 with 2 sets${ARROW} 264.6`);
    expect(byId(container, 'history-doctor-apply')?.textContent).toBe('Double the 1 ticked sessions');
    fireEvent.click(byId(container, 'history-doctor-apply')!);
    await waitFor(() =>
      expect(byId(container, 'history-doctor-apply')?.textContent).toBe('Double the 0 ticked sessions'),
    );
    expect(text(container)).toContain('Done. 1 sessions doubled.');
    expect(vi.mocked(WorkoutService.rescaleHistorySets).mock.calls[0][0]).toEqual([
      { setId: 'b1-row-0-set-0', weight: 120, previousWeight: 60 },
      { setId: 'b1-row-0-set-1', weight: 110, previousWeight: 55 },
    ]);

    // /2 halves.
    fireEvent.click(byId(container, 'history-doctor-tick-b1')!);
    fireEvent.click(cell(container, 'history-doctor-mode', '/2'));
    expect(byId(container, 'history-doctor-apply')?.textContent).toBe('Halve the 1 ticked sessions');
    fireEvent.click(byId(container, 'history-doctor-apply')!);
    await waitFor(() =>
      expect(byId(container, 'history-doctor-apply')?.textContent).toBe('Double the 0 ticked sessions'),
    );
    expect(text(container)).toContain('Done. 1 sessions halved.');
    expect(vi.mocked(WorkoutService.rescaleHistorySets).mock.calls[1][0]).toEqual([
      { setId: 'b1-row-0-set-0', weight: 30, previousWeight: 60 },
      { setId: 'b1-row-0-set-1', weight: 27.5, previousWeight: 55 },
    ]);

    // Set to: the typed pounds land as kg, to 2 decimals.
    fireEvent.click(byId(container, 'history-doctor-tick-b1')!);
    fireEvent.click(cell(container, 'history-doctor-mode', 'Set to'));
    typeIntoTextInput(byId(container, 'history-doctor-set-weight')!.querySelector('textinput')!, '100');
    expect(byId(container, 'history-doctor-apply')?.textContent).toBe('Set the 1 ticked sessions to 100 lb');
    fireEvent.click(byId(container, 'history-doctor-apply')!);
    await waitFor(() =>
      expect(byId(container, 'history-doctor-apply')?.textContent).toBe('Set the 0 ticked sessions to 100 lb'),
    );
    expect(text(container)).toContain('Done. 1 sessions set.');
    expect(vi.mocked(WorkoutService.rescaleHistorySets).mock.calls[2][0]).toEqual([
      { setId: 'b1-row-0-set-0', weight: 45.36, previousWeight: 60 },
      { setId: 'b1-row-0-set-1', weight: 45.36, previousWeight: 55 },
    ]);
  });

  it('an unknown exercise prints the one note and nothing else', async () => {
    const { container } = renderDoctor(HISTORY, { name: 'Nothing Here', setup: '' });
    await waitFor(() => expect(text(container)).toContain('No history for this exercise'));

    expect(text(container)).not.toContain('sessions since');
    expect(
      container.querySelector(
        '[testid="history-doctor-apply"], [testid="history-doctor-reference"], [testid^="history-doctor-tick-"], [testid="history-doctor-mode"]',
      ),
    ).toBeNull();
  });
});
