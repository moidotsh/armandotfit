// __tests__/stores/workoutStore.partnerDay.test.ts
// Q16 (do my partner's day): requestAdoptPartnerDay sets the intent - on
// the open draft, else pending until the next startSession /
// continueSession takes it. adoptPartnerDay replaces the unlogged
// stations with her plan in order (her setup label, else the lift's
// default; my basis default) and keeps a station I logged a set on; the
// intent clears once applied.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkoutStore, type DraftExercise } from '../../stores/workoutStore';
import { WorkoutService } from '../../services/workoutService';

const PROGRAM = { kind: 'edition', split: 'twoADay' } as const;
const PLAN = [
  { position: 1, exerciseName: 'Bench Press', setupLabel: 'wide grip' },
  { position: 2, exerciseName: 'Romanian Deadlift', setupLabel: null },
];

function station(overrides: Partial<DraftExercise>): DraftExercise {
  return {
    localId: 'local-x',
    exerciseSlug: 'squat',
    exerciseName: 'Squat',
    position: 1,
    authoredLabel: null,
    setupLabel: null,
    loadBasis: 'total',
    loadUnit: null,
    eachSide: null,
    targetRx: null,
    rating: null,
    note: null,
    sets: [],
    ...overrides,
  };
}

describe('workoutStore - do my partner\'s day (Q16)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useWorkoutStore.getState().resetSession();
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  it('Q16-1. the intent: pending without a draft, on the draft with one; the next session takes it once', () => {
    useWorkoutStore.getState().requestAdoptPartnerDay();
    expect(useWorkoutStore.getState().pendingAdoptPartnerDay).toBe(true);
    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    expect(useWorkoutStore.getState().draft?.adoptPartnerDayWanted).toBe(true);
    expect(useWorkoutStore.getState().pendingAdoptPartnerDay).toBe(false);

    useWorkoutStore.getState().resetSession();
    useWorkoutStore.getState().requestAdoptPartnerDay();
    useWorkoutStore.getState().continueSession({
      program: PROGRAM,
      day: 2,
      sessionMode: 'pm',
      exercises: [],
      cardio: [],
    });
    expect(useWorkoutStore.getState().draft?.adoptPartnerDayWanted).toBe(true);
    expect(useWorkoutStore.getState().pendingAdoptPartnerDay).toBe(false);

    useWorkoutStore.getState().requestAdoptPartnerDay();
    expect(useWorkoutStore.getState().draft?.adoptPartnerDayWanted).toBe(true);
  });

  it('Q16-2. adoptPartnerDay replaces the unlogged stations with her plan in order and clears the intent', () => {
    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    const draft = useWorkoutStore.getState().draft!;
    useWorkoutStore.setState({
      draft: {
        ...draft,
        exercises: [station({ localId: 'a', exerciseName: 'Squat' }), station({ localId: 'b', exerciseName: 'Curl' })],
        adoptPartnerDayWanted: true,
      },
    });
    useWorkoutStore.getState().adoptPartnerDay(PLAN);
    const next = useWorkoutStore.getState().draft!;
    expect(next.exercises.map((e) => [e.exerciseName, e.position])).toEqual([
      ['Bench Press', 1],
      ['Romanian Deadlift', 2],
    ]);
    expect(next.exercises[0].setupLabel).toBe('wide grip');
    expect(next.exercises[0].setupTouched).toBe(true);
    expect(next.exercises[1].setupLabel).toBeNull();
    expect(next.exercises[1].loadBasis).toBe('total');
    expect(next.exercises[1].sets).toEqual([]);
    expect(next.adoptPartnerDayWanted).toBe(false);
    expect(next.adoptedPartnerDay).toBe(true);
    expect(useWorkoutStore.getState().pendingAdoptPartnerDay).toBe(false);
  });

  it('Q16-3. a station I already logged a set on stays, at her position; one of mine she lacks goes last', () => {
    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    const draft = useWorkoutStore.getState().draft!;
    const logged = station({
      localId: 'logged',
      exerciseName: 'Bench Press',
      setupLabel: 'close grip',
      sets: [{ localId: 's1', position: 1, weight: 60, reps: 8, note: null }],
    });
    const mine = station({
      localId: 'mine',
      exerciseName: 'Squat',
      sets: [{ localId: 's2', position: 1, weight: 100, reps: 5, note: null }],
    });
    useWorkoutStore.setState({
      draft: { ...draft, exercises: [mine, logged, station({ localId: 'c' })], adoptPartnerDayWanted: true },
    });
    useWorkoutStore.getState().adoptPartnerDay(PLAN);
    const next = useWorkoutStore.getState().draft!;
    expect(next.exercises.map((e) => [e.localId, e.exerciseName, e.position])).toEqual([
      ['logged', 'Bench Press', 1],
      [expect.any(String), 'Romanian Deadlift', 2],
      ['mine', 'Squat', 3],
    ]);
    // Kept, not rebuilt: my label and my sets are intact.
    expect(next.exercises[0].setupLabel).toBe('close grip');
    expect(next.exercises[0].sets).toHaveLength(1);
    expect(next.exercises[2].sets).toHaveLength(1);
  });

  it('Q16-4. detach clears the pending intent', () => {
    useWorkoutStore.getState().requestAdoptPartnerDay();
    useWorkoutStore.getState().detachPartnerSession();
    expect(useWorkoutStore.getState().pendingAdoptPartnerDay).toBe(false);
  });
});
