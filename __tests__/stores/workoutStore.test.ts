// __tests__/stores/workoutStore.test.ts
// workoutStore behavior on the five-table model: split hydration,
// suggested-tag prefill, tag toggling, set CRUD, and the save-time DTO
// (half-filled sets dropped — a logged set is a done set).

import { describe, expect, it, beforeEach, vi } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import { getSlotsForDay } from '../../shared/exercises/splits';
import { rangeLabel, type PlanSession } from '../../services';

describe('workoutStore', () => {
  beforeEach(() => {
    useWorkoutStore.getState().resetSession();
  });

  it('hydrates from split slots: names, authoredLabel, Rx (armed-set model)', () => {
    const store = useWorkoutStore.getState();
    store.startSession({ program: { kind: 'edition', split: 'twoADay' }, day: 2, sessionMode: 'pm' });
    const draft = useWorkoutStore.getState().draft;
    expect(draft).not.toBeNull();

    const slots = getSlotsForDay('twoADay', 2, 'pm');
    useWorkoutStore.getState().hydrateFromSplit(slots);

    const exercises = useWorkoutStore.getState().draft!.exercises;
    expect(exercises.map((e) => e.exerciseName)).toEqual([
      'Lat Pulldown',
      'Floor Crunch',
      'Dumbbell Curl',
      'Face Pull',
    ]);
    // Authored setup labels carried from the program slot.
    expect(exercises[0].authoredLabel).toBe('underhand, lat bar');
    expect(exercises[0].setupLabel).toBe('underhand, lat bar');
    // The Floor Crunch is the plain floor setup: no authored label.
    expect(exercises[1].authoredLabel).toBeNull();
    expect(exercises[1].setupLabel).toBeNull();
    expect(exercises[0]).not.toHaveProperty('tags');
    // The armed-set model (signal-thesis §7): draft rows exist ONLY
    // once logged — the stage's armed slab commits rows; it never
    // pre-creates them. The programmed count rides targetRx.
    expect(exercises[0].sets).toHaveLength(0);
    expect(exercises[0].targetRx).toBe('3 × 8–10');
  });

  it('appendDraftSlots appends the other window without disturbing the current station', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'twoADay' }, day: 1, sessionMode: 'am' });
    useWorkoutStore.getState().hydrateFromSplit([
      { exercise: 'leg-press', sets: [3, 3], reps: [8, 10] },
      { exercise: 'leg-press-calf-raise', sets: [3, 3], reps: [15, 20] },
    ]);
    const before = useWorkoutStore.getState().draft!.exercises;
    expect(before.length).toBeGreaterThan(0);
    const selected = useWorkoutStore.getState().selectedExerciseLocalId;
    const pmSlots = [
      { exercise: 'machine-incline-press' as const, sets: [3, 3] as [number, number], reps: [8, 10] as [number, number] },
      { exercise: 'cable-lateral-raise' as const, setupLabel: 'handle, egyptian', sets: [3, 3] as [number, number], reps: [15, 20] as [number, number] },
    ];
    useWorkoutStore.getState().appendDraftSlots(pmSlots);
    const after = useWorkoutStore.getState().draft!.exercises;
    expect(after.length).toBe(before.length + 2);
    // Positions continue the sequence; the tail carries the appended.
    expect(after[after.length - 1].position).toBe(after.length);
    expect(after[after.length - 1].authoredLabel).toBe('handle, egyptian');
    expect(after[after.length - 2].targetRx).not.toBeNull();
    // The current station STAYS selected — appending is not a jump.
    expect(useWorkoutStore.getState().selectedExerciseLocalId).toBe(selected);
  });

  it('the rating is single-choice on the draft and threads into the DTO', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    const localId = useWorkoutStore.getState().addExerciseToDraft({ exerciseName: 'Leg Press' });
    useWorkoutStore.getState().setDraftExerciseRating(localId, 'light');
    expect(useWorkoutStore.getState().draft!.exercises[0].rating).toBe('light');
    // Re-tapping the same rating clears it (the verdict is retractable).
    useWorkoutStore.getState().setDraftExerciseRating(localId, 'light');
    expect(useWorkoutStore.getState().draft!.exercises[0].rating).toBeNull();
    useWorkoutStore.getState().setDraftExerciseRating(localId, 'heavy');
    useWorkoutStore.getState().addSetToDraft(localId, { reps: 8, weight: 180 });
    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(dto!.exercises[0].rating).toBe('heavy');
  });

  it('Q33 - the save DTO carries targetRange: the range the station printed, from the same replay', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    const localId = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Lat Pulldown',
      exerciseSlug: 'lat-pulldown',
    });
    useWorkoutStore.getState().addSetToDraft(localId, { reps: 10, weight: 60 });
    // First time: the slot's Rx (or the 8-10 fallback for an ad-hoc station).
    const first = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' })!;
    expect(first.exercises[0].targetRange).toBe('8–10');
    // Last session rated light at the same weight: the replay climbs a rung.
    const sessions = [
      {
        startedAt: '2026-12-20T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Lat Pulldown', setupLabel: null, loadBasis: 'total', tags: [], rating: 'light',
            sets: [{ weight: 60, reps: 10 }],
          },
        ],
      },
    ];
    const climbed = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg', sessions })!;
    expect(climbed.exercises[0].targetRange).toBe('10–12');
    // A deload week prints the origin range.
    const deloaded = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg', sessions, deload: true })!;
    expect(deloaded.exercises[0].targetRange).toBe('8–10');
  });

  it('the save DTO reads the slot repsCap, so the remembered range is the printed range', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    const localId = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Lat Pulldown',
      exerciseSlug: 'lat-pulldown',
    });
    useWorkoutStore.getState().addSetToDraft(localId, { reps: 12, weight: 60 });
    // Three too-light sessions at one weight: 8, 10 and 12 reps.
    const sessions: PlanSession[] = [8, 10, 12].map((reps, i) => ({
      startedAt: `2026-12-${18 + i}T10:00:00Z`,
      exercises: [
        {
          exerciseName: 'Lat Pulldown', setupLabel: null, loadBasis: 'total', tags: [], rating: 'light',
          sets: [{ weight: 60, reps }],
        },
      ],
    }));
    // Control (today): no slot cap, so the catalog band cap stops the climb
    // after two rungs and the third too-light verdict steps the weight.
    const control = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg', sessions })!;
    expect(control.exercises[0].targetRange).toBe(rangeLabel([8, 10]));
    // With the slot's cap the replay lands where the station printed.
    const capped = useWorkoutStore.getState().toLogSessionDTO({
      lifterUnit: 'kg',
      sessions,
      slotCaps: { 'lat-pulldown': [15, 20] },
    })!;
    expect(capped.exercises[0].targetRange).toBe(rangeLabel([15, 20]));
  });

  it('toLogSessionDTO drops half-filled sets and sends setupLabel and loadBasis with no tags', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    const localId = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Leg Press',
      setupLabel: 'window machine',
      loadBasis: 'per-side',
    });
    useWorkoutStore.getState().addSetToDraft(localId, { reps: 8, weight: 180 });
    useWorkoutStore.getState().addSetToDraft(localId, { reps: 8, weight: null });

    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(dto).not.toBeNull();
    expect(dto!.splitDay).toBe(1);
    expect(dto!.exercises).toHaveLength(1);
    expect(dto!.exercises[0].setupLabel).toBe('window machine');
    expect(dto!.exercises[0].loadBasis).toBe('per-side');
    expect(dto!.exercises[0].tags).toBeUndefined();
    expect(dto!.exercises[0].sets).toEqual([{ reps: 8, weight: 180, note: null }]);
  });

  it('toLogSessionDTO writes the resolved unit - the lifter\'s when none was chosen, the chosen one otherwise, never null (17-units-data)', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    // A station with no unit anywhere: plain Leg Press.
    useWorkoutStore.getState().addExerciseToDraft({ exerciseName: 'Leg Press' });
    // A station whose setup's rows are in pounds (the lifter chose nothing here).
    useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Dumbbell Curl',
      setupLabel: 'incline bench',
      loadBasis: 'per-side',
    });
    // A station where the lifter chose the unit by hand.
    const chosen = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Lat Pulldown',
      setupLabel: 'dual pulley',
    });
    useWorkoutStore.setState((s) => ({
      draft: s.draft
        ? {
            ...s.draft,
            exercises: s.draft.exercises.map((e) =>
              e.localId === chosen ? { ...e, loadUnit: 'lb' as const } : e,
            ),
          }
        : s.draft,
    }));

    // History: the incline-bench curl was last typed in pounds.
    const sessions: ReadonlyArray<PlanSession> = [
      {
        startedAt: '2026-12-01T10:00:00Z',
        exercises: [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: 'incline bench',
            loadBasis: 'per-side',
            loadUnit: 'lb',
            rating: 'right',
            sets: [{ weight: 11.3398, reps: 10 }],
          },
        ],
      },
    ];

    // A kilogram lifter: plain -> kg (the lifter's), pound setup -> lb
    // (the setup's), chosen -> lb (the chosen one).
    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg', sessions });
    expect(dto!.exercises.map((e) => [e.exerciseName, e.loadUnit])).toEqual([
      ['Leg Press', 'kg'],
      ['Dumbbell Curl', 'lb'],
      ['Lat Pulldown', 'lb'],
    ]);

    // A pound lifter with no history: every un-chosen station is lb.
    const lbDto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'lb' });
    expect(lbDto!.exercises.every((e) => e.loadUnit === 'lb')).toBe(true);

    // Never null, on either lifter.
    const kgDto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(kgDto!.exercises.every((e) => e.loadUnit === 'kg' || e.loadUnit === 'lb')).toBe(true);
    expect(kgDto!.exercises.some((e) => e.loadUnit == null)).toBe(false);
  });

  it('toLogSessionDTO writes the effective sides - the lift\'s default, else the setup\'s stored fact, else the station\'s own; never null (20a-each-side-data)', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    // A unilateral lift with no history: the lift's default (each side).
    useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Bulgarian Split Squat',
      exerciseSlug: 'bulgarian-split-squat',
    });
    // A bilateral lift: not each side.
    useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Lat Pulldown',
      exerciseSlug: 'lat-pulldown',
    });
    // An imported unilateral lift the catalog knows only by slug.
    useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Dumbbell Seated One-Leg Calf Raise',
      exerciseSlug: 'dumbbell-seated-one-leg-calf-raise',
    });

    // No history: the defaults.
    const fresh = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(fresh!.exercises.map((e) => [e.exerciseName, e.eachSide])).toEqual([
      ['Bulgarian Split Squat', true],
      ['Lat Pulldown', false],
      ['Dumbbell Seated One-Leg Calf Raise', true],
    ]);
    expect(fresh!.exercises.some((e) => e.eachSide == null)).toBe(false);

    // History: the split squat's setup was last logged NOT each side, and
    // the pulldown's each side. The setup's stored fact wins over the default.
    const sessions: ReadonlyArray<PlanSession> = [
      {
        startedAt: '2026-12-01T10:00:00Z',
        exercises: [
          { exerciseName: 'Bulgarian Split Squat', setupLabel: null, loadBasis: 'per-side', eachSide: false, sets: [{ weight: 13.6, reps: 10 }] },
          { exerciseName: 'Lat Pulldown', setupLabel: null, loadBasis: 'total', eachSide: true, sets: [{ weight: 50, reps: 8 }] },
        ],
      },
    ];
    const withHistory = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg', sessions });
    expect(withHistory!.exercises.map((e) => [e.exerciseName, e.eachSide])).toEqual([
      ['Bulgarian Split Squat', false],
      ['Lat Pulldown', true],
      ['Dumbbell Seated One-Leg Calf Raise', true],
    ]);
  });

  it('setDraftExerciseSetup updates label and load basis in place on an empty station', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    const localId = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Lat Pulldown',
      exerciseSlug: 'lat-pulldown',
    });
    useWorkoutStore.getState().setDraftExerciseSetup(localId, {
      setupLabel: '  dual   pulley  ',
      loadBasis: 'per-side',
    });
    const ex = useWorkoutStore.getState().draft!.exercises[0];
    expect(ex.setupLabel).toBe('dual pulley');
    expect(ex.loadBasis).toBe('per-side');
    expect(useWorkoutStore.getState().draft!.exercises).toHaveLength(1);

    // Clearing to plain normalizes whitespace to null.
    useWorkoutStore.getState().setDraftExerciseSetup(localId, {
      setupLabel: '   ',
      loadBasis: 'total',
    });
    const plain = useWorkoutStore.getState().draft!.exercises[0];
    expect(plain.setupLabel).toBeNull();
    expect(plain.loadBasis).toBe('total');
  });

  it('insertSetupBlockAfter inserts a fresh block right after the station and renumbers positions', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'twoADay' }, day: 2, sessionMode: 'pm' });
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'pm'));
    const first = useWorkoutStore.getState().draft!.exercises[0]; // Lat Pulldown
    useWorkoutStore.getState().addSetToDraft(first.localId, { reps: 10, weight: 136 });
    useWorkoutStore.getState().setDraftExerciseRating(first.localId, 'light');

    const insertedId = useWorkoutStore.getState().insertSetupBlockAfter(first.localId, {
      setupLabel: 'single pulley',
      loadBasis: 'total',
    });

    const exercises = useWorkoutStore.getState().draft!.exercises;
    expect(exercises).toHaveLength(5);
    expect(exercises.map((e) => e.position)).toEqual([1, 2, 3, 4, 5]);
    // Original station keeps its sets and rating.
    expect(exercises[0].localId).toBe(first.localId);
    expect(exercises[0].sets).toHaveLength(1);
    expect(exercises[0].rating).toBe('light');
    // Inserted station sits right after it with empty sets, no rating, same movement & Rx.
    expect(exercises[1].localId).toBe(insertedId);
    expect(exercises[1].exerciseName).toBe(first.exerciseName);
    expect(exercises[1].exerciseSlug).toBe(first.exerciseSlug);
    expect(exercises[1].targetRx).toBe(first.targetRx);
    expect(exercises[1].setupLabel).toBe('single pulley');
    expect(exercises[1].loadBasis).toBe('total');
    expect(exercises[1].sets).toEqual([]);
    expect(exercises[1].rating).toBeNull();
    expect(useWorkoutStore.getState().selectedExerciseLocalId).toBe(insertedId);
  });

  it('run 18 - setDraftExerciseSetup and insertSetupBlockAfter accept and keep loadUnit; reconcileUntouchedSetups leaves a chosen unit alone and null on untouched stations', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    const chosen = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Lat Pulldown',
      exerciseSlug: 'lat-pulldown',
    });
    const untouched = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Dumbbell Curl',
      exerciseSlug: 'dumbbell-curl',
    });

    // Choosing a unit on the station: kept with the setup, and the station is touched.
    useWorkoutStore.getState().setDraftExerciseSetup(chosen, {
      setupLabel: 'dual pulley',
      loadBasis: 'per-side',
      loadUnit: 'lb',
    });
    let [a, b] = useWorkoutStore.getState().draft!.exercises;
    expect(a.loadUnit).toBe('lb');
    expect(a.setupTouched).toBe(true);
    expect(b.loadUnit).toBeNull();
    // A later setup change without a unit keeps the chosen one; with one, it takes it.
    useWorkoutStore.getState().setDraftExerciseSetup(chosen, { setupLabel: 'dual pulley', loadBasis: 'total' });
    expect(useWorkoutStore.getState().draft!.exercises[0].loadUnit).toBe('lb');
    useWorkoutStore.getState().setDraftExerciseSetup(chosen, { setupLabel: 'dual pulley', loadBasis: 'total', loadUnit: 'kg' });
    expect(useWorkoutStore.getState().draft!.exercises[0].loadUnit).toBe('kg');
    useWorkoutStore.getState().setDraftExerciseSetup(chosen, { setupLabel: 'dual pulley', loadBasis: 'per-side', loadUnit: 'lb' });

    // The block after a switch takes the unit it is given, else null.
    useWorkoutStore.getState().addSetToDraft(chosen, { reps: 10, weight: 27.2 });
    const block = useWorkoutStore.getState().insertSetupBlockAfter(chosen, {
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      loadUnit: 'lb',
    });
    const bare = useWorkoutStore.getState().insertSetupBlockAfter(block, {
      setupLabel: 'dual pulley',
      loadBasis: 'total',
    });
    const byId = Object.fromEntries(
      useWorkoutStore.getState().draft!.exercises.map((e) => [e.localId, e]),
    );
    expect(byId[block].loadUnit).toBe('lb');
    expect(byId[block].setupTouched).toBe(true);
    expect(byId[bare].loadUnit).toBeNull();

    // History arrives late: the chosen unit is never overwritten (the station is
    // touched), and an untouched station keeps null - it resolves its unit at
    // read - even when the setup in history speaks pounds.
    const sessions: PlanSession[] = [
      {
        startedAt: '2026-12-10T12:00:00.000Z',
        exercises: [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: 'rope',
            loadBasis: 'total',
            loadUnit: 'lb',
            rating: 'right',
            sets: [{ weight: 27.2, reps: 10 }],
          },
        ],
      },
    ];
    useWorkoutStore.getState().reconcileUntouchedSetups({ sessions });
    a = useWorkoutStore.getState().draft!.exercises.find((e) => e.localId === chosen)!;
    b = useWorkoutStore.getState().draft!.exercises.find((e) => e.localId === untouched)!;
    expect(a.localId).toBe(chosen);
    expect(a.loadUnit).toBe('lb');
    expect(a.loadBasis).toBe('per-side');
    expect(a.setupLabel).toBe('dual pulley');
    expect(b.localId).toBe(untouched);
    // The untouched station took the setup history resolved for it (label and
    // basis) and still carries no chosen unit.
    expect(b.setupLabel).toBe('rope');
    expect(b.loadUnit).toBeNull();
    expect(b.setupTouched).toBeFalsy();
    // A stale unit on an untouched station is cleared, never filled from history.
    useWorkoutStore.getState().reconcileUntouchedSetups({ sessions: [] });
    expect(useWorkoutStore.getState().draft!.exercises.find((e) => e.localId === untouched)!.loadUnit).toBeNull();
  });

  it('run 20b - setDraftExerciseSetup and insertSetupBlockAfter take eachSide; reconcileUntouchedSetups leaves a chosen eachSide alone and null on untouched stations', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    const chosen = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Bulgarian Split Squat',
      exerciseSlug: 'bulgarian-split-squat',
    });
    const untouched = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Leg Press',
      exerciseSlug: 'leg-press',
    });

    // Choosing the sides on the station: kept with the setup, and the station is touched.
    useWorkoutStore.getState().setDraftExerciseSetup(chosen, {
      setupLabel: null,
      loadBasis: 'per-side',
      eachSide: false,
    });
    let [a, b] = useWorkoutStore.getState().draft!.exercises;
    expect(a.eachSide).toBe(false);
    expect(a.setupTouched).toBe(true);
    expect(a.loadBasis).toBe('per-side');
    expect(b.eachSide).toBeNull();
    expect(b.setupTouched).toBeFalsy();
    // A later setup change without the sides fact keeps the chosen one; with one, it takes it.
    useWorkoutStore.getState().setDraftExerciseSetup(chosen, { setupLabel: null, loadBasis: 'total' });
    expect(useWorkoutStore.getState().draft!.exercises[0].eachSide).toBe(false);
    useWorkoutStore.getState().setDraftExerciseSetup(chosen, { setupLabel: null, loadBasis: 'per-side', eachSide: true });
    expect(useWorkoutStore.getState().draft!.exercises[0].eachSide).toBe(true);
    useWorkoutStore.getState().setDraftExerciseSetup(chosen, { setupLabel: null, loadBasis: 'per-side', eachSide: false });

    // The block after a switch takes the sides fact it is given, else null (it resolves it at read).
    useWorkoutStore.getState().addSetToDraft(chosen, { reps: 10, weight: 13.6 });
    const block = useWorkoutStore.getState().insertSetupBlockAfter(chosen, {
      setupLabel: null,
      loadBasis: 'total',
      eachSide: false,
    });
    const bare = useWorkoutStore.getState().insertSetupBlockAfter(block, {
      setupLabel: null,
      loadBasis: 'total',
    });
    const byId = Object.fromEntries(
      useWorkoutStore.getState().draft!.exercises.map((e) => [e.localId, e]),
    );
    expect(byId[block].eachSide).toBe(false);
    expect(byId[block].setupTouched).toBe(true);
    expect(byId[bare].eachSide).toBeNull();

    // History arrives late: the chosen sides are never overwritten (the station is
    // touched), and an untouched station keeps null - it resolves its sides at
    // read - whatever the setup in history says.
    const sessions: PlanSession[] = [
      {
        startedAt: '2026-12-10T12:00:00.000Z',
        exercises: [
          {
            exerciseName: 'Leg Press',
            setupLabel: 'wide',
            loadBasis: 'total',
            eachSide: true,
            rating: 'right',
            sets: [{ weight: 135, reps: 10 }],
          },
        ],
      },
    ];
    useWorkoutStore.getState().reconcileUntouchedSetups({ sessions });
    a = useWorkoutStore.getState().draft!.exercises.find((e) => e.localId === chosen)!;
    b = useWorkoutStore.getState().draft!.exercises.find((e) => e.localId === untouched)!;
    expect(a.eachSide).toBe(false);
    expect(a.setupTouched).toBe(true);
    expect(a.sets).toHaveLength(1);
    expect(b.setupLabel).toBe('wide');
    expect(b.loadBasis).toBe('total');
    expect(b.eachSide).toBeNull();
    expect(b.setupTouched).toBeFalsy();
    // An untouched station never takes a sides fact from history, empty or not.
    useWorkoutStore.getState().reconcileUntouchedSetups({ sessions: [] });
    expect(useWorkoutStore.getState().draft!.exercises.find((e) => e.localId === untouched)!.eachSide).toBeNull();
    expect(useWorkoutStore.getState().draft!.exercises.find((e) => e.localId === chosen)!.eachSide).toBe(false);
  });

  it('hydrateFromSplit resolves defaults in order: pinned override > recent history > authored > plain', () => {
    useWorkoutStore.getState().startSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 2,
      sessionMode: 'pm',
    });
    const slots = [
      // Slot 1: pinned via override -> 'far column' (wins over history 'dual pulley' & authored)
      { exercise: 'lat-pulldown' as const, setupLabel: 'underhand, lat bar', sets: [3, 3] as [number, number], reps: [8, 10] as [number, number], position: 1 },
      // Slot 2: no override -> history has 'rope kneel' (wins over authored 'eccentric')
      { exercise: 'machine-ab-crunch' as const, setupLabel: 'eccentric', sets: [3, 3] as [number, number], reps: [10, 12] as [number, number], position: 2 },
      // Slot 3: no override, no history, no authored -> plain + the d23 default (total) for Dumbbell Curl
      { exercise: 'dumbbell-curl' as const, sets: [3, 3] as [number, number], reps: [8, 10] as [number, number], position: 3 },
      // Slot 4: no override, no history -> authored 'rope' + catalog total
      { exercise: 'face-pull' as const, setupLabel: 'rope', sets: [3, 3] as [number, number], reps: [12, 15] as [number, number], position: 4 },
    ];
    useWorkoutStore.getState().hydrateFromSplit(slots, {
      overrides: {
        'twoADay:2:pm:1': { setupLabel: 'far column' },
      },
      sessions: [
        {
          startedAt: '2026-12-10T10:00:00.000Z',
          exercises: [
            {
              exerciseName: 'Lat Pulldown',
              setupLabel: 'dual pulley',
              loadBasis: 'total',
              sets: [{ weight: 100, reps: 10 }],
            },
            {
              exerciseName: 'Machine Ab Crunch',
              setupLabel: 'rope kneel',
              loadBasis: 'total',
              sets: [{ weight: 50, reps: 12 }],
            },
          ],
        },
      ],
    });
    const exercises = useWorkoutStore.getState().draft!.exercises;
    expect(exercises[0].setupLabel).toBe('far column');
    expect(exercises[0].loadBasis).toBe('total');
    expect(exercises[1].setupLabel).toBe('rope kneel');
    expect(exercises[2].setupLabel).toBeNull();
    expect(exercises[2].loadBasis).toBe('total');
    expect(exercises[3].setupLabel).toBe('rope');
    expect(exercises[3].loadBasis).toBe('total');
  });

  it('continueSession preserves exact setupLabel and loadBasis', () => {
    useWorkoutStore.getState().continueSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 2,
      sessionMode: 'pm',
      exercises: [
        {
          exerciseName: 'Lat Pulldown',
          exerciseSlug: 'lat-pulldown',
          setupLabel: 'dual pulley',
          loadBasis: 'total',
          targetRx: '3 × 8–10',
        },
        {
          exerciseName: 'Dumbbell Curl',
          exerciseSlug: 'dumbbell-curl',
          setupLabel: null,
          loadBasis: 'per-side',
          targetRx: '3 × 8–10',
        },
      ],
      cardio: [],
    });
    const exercises = useWorkoutStore.getState().draft!.exercises;
    expect(exercises[0].setupLabel).toBe('dual pulley');
    expect(exercises[0].loadBasis).toBe('total');
    expect(exercises[1].setupLabel).toBeNull();
    expect(exercises[1].loadBasis).toBe('per-side');
  });

  it('continuation blocks: adHoc opens empty, a null day saves ad-hoc', () => {
    // CONTINUE THE DAY on an ad-hoc receipt — the day continues as a
    // NEW block with fresh stations (never split-hydrated) and no
    // day-of-split asserted.
    useWorkoutStore.getState().startSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: null,
      sessionMode: 'pm',
      adHoc: true,
    });
    const draft = useWorkoutStore.getState().draft!;
    expect(draft.adHoc).toBe(true);
    expect(draft.exercises).toHaveLength(0);

    const localId = useWorkoutStore.getState().addExerciseToDraft({
      exerciseName: 'Cable Wood Chop',
    });
    useWorkoutStore.getState().addSetToDraft(localId, { reps: 15, weight: 20 });

    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(dto).not.toBeNull();
    expect(dto!.splitDay).toBeNull();
    expect(dto!.exercises[0].exerciseName).toBe('Cable Wood Chop');
  });

  it('continueSession seeds the continued session’s stations with fresh rows', () => {
    // The receipt's CONTINUE verb: the new block carries the settled
    // session's exercises (names + setup + the recovered Rx) and cardio
    // stations, with ZERO set rows — the old block's history stays on
    // its receipt.
    useWorkoutStore.getState().continueSession({
      program: { kind: 'edition', split: 'twoADay' },
      day: 3,
      sessionMode: 'am',
      exercises: [
        { exerciseName: 'Incline Barbell Press', exerciseSlug: 'incline-barbell-press', setupLabel: 'pause', targetRx: '3 × 8–10' },
        { exerciseName: 'Custom Move', exerciseSlug: '', setupLabel: null, targetRx: null },
      ],
      cardio: ['treadmill'],
    });

    const draft = useWorkoutStore.getState().draft!;
    expect(draft.adHoc).toBe(true);
    expect(draft.day).toBe(3);
    expect(draft.exercises.map((e) => e.exerciseName)).toEqual([
      'Incline Barbell Press',
      'Custom Move',
    ]);
    expect(draft.exercises[0].setupLabel).toBe('pause');
    expect(draft.exercises[0].authoredLabel).toBeNull();
    expect(draft.exercises[0]).not.toHaveProperty('tags');
    expect(draft.exercises[0].targetRx).toBe('3 × 8–10');
    expect(draft.exercises.every((e) => e.sets.length === 0)).toBe(true);
    expect(draft.cardio.map((c) => c.station)).toEqual(['treadmill']);
    expect(draft.cardio[0].rows).toHaveLength(0);
    expect(useWorkoutStore.getState().isSessionActive).toBe(true);
  });

  it('cardio stations: commit carries values, laps derive meters, DTO flattens', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'twoADay' }, day: 2, sessionMode: 'am' });

    // A treadmill sitting: arm time + speed + incline + outcomes, commit.
    const treadmill = useWorkoutStore.getState().addCardioToDraft('treadmill');
    useWorkoutStore.getState().updateCardioArmed(treadmill, {
      durationSec: 1800,
      speedKmh: 9.5,
      level: 2,
      distanceM: 4800,
      kcal: 320,
    });
    useWorkoutStore.getState().commitCardioRow(treadmill);

    // The walk loop: laps derive the distance (one loop is 100 m).
    const loop = useWorkoutStore.getState().addCardioToDraft('walk-loop');
    useWorkoutStore.getState().updateCardioArmed(loop, { durationSec: 1500, laps: 12 });
    useWorkoutStore.getState().commitCardioRow(loop);

    const draft = useWorkoutStore.getState().draft!;
    expect(draft.cardio).toHaveLength(2);
    expect(draft.cardio[0].rows[0].distanceM).toBe(4800);
    expect(draft.cardio[1].rows[0].distanceM).toBe(1200);

    // Committed time without duration set: no row, no crash.
    const bike = useWorkoutStore.getState().addCardioToDraft('bike');
    useWorkoutStore.getState().updateCardioArmed(bike, { level: 8 });
    useWorkoutStore.getState().commitCardioRow(bike);
    expect(useWorkoutStore.getState().draft!.cardio[2].rows).toHaveLength(0);

    // A mis-log gets its undo.
    useWorkoutStore.getState().removeCardioRow(loop, draft.cardio[1].rows[0].localId);
    expect(useWorkoutStore.getState().draft!.cardio[1].rows).toHaveLength(0);

    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(dto!.cardio).toHaveLength(1);
    expect(dto!.cardio![0]).toEqual({
      station: 'treadmill',
      durationSec: 1800,
      level: 2,
      speedKmh: 9.5,
      distanceM: 4800,
      kcal: 320,
      note: null,
    });
  });

  it('swapDraftExercise swaps identity in place — position, Rx, and set rows survive; setup resolves for new movement', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'twoADay' }, day: 2, sessionMode: 'pm' });
    useWorkoutStore.getState().hydrateFromSplit(
      getSlotsForDay('twoADay', 2, 'pm'),
    );
    const target = useWorkoutStore.getState().draft!.exercises[0]; // Lat Pulldown
    useWorkoutStore.getState().addSetToDraft(target.localId, { reps: 8, weight: 100 });
    useWorkoutStore.getState().setDraftExerciseSetup(target.localId, {
      setupLabel: 'dual pulley',
      loadBasis: 'total',
    });

    useWorkoutStore.getState().swapDraftExercise(target.localId, {
      exerciseName: 'Pull-up',
      exerciseSlug: 'pull-up-bar',
    });

    const swapped = useWorkoutStore.getState().draft!.exercises[0];
    expect(swapped.exerciseName).toBe('Pull-up');
    expect(swapped.position).toBe(1);
    expect(swapped.targetRx).toBe(target.targetRx);
    expect(swapped.sets).toHaveLength(1); // the logged row survives the identity swap
    expect(swapped.sets.some((set) => set.reps === 8 && set.weight === 100)).toBe(true);
    expect(swapped).not.toHaveProperty('tags');
    expect(swapped.authoredLabel).toBeNull();
    expect(swapped.setupLabel).toBeNull();
    expect(swapped.loadBasis).toBe('total');
  });

  it('resetSession clears the draft', () => {
    useWorkoutStore.getState().startSession({ program: { kind: 'edition', split: 'oneADay' }, day: 1 });
    useWorkoutStore.getState().resetSession();
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(useWorkoutStore.getState().isSessionActive).toBe(false);
  });

  it('a session started at 23:40 keeps its start date when it saves after midnight', () => {
    vi.useFakeTimers();
    try {
      const startAt = new Date(2026, 11, 12, 23, 40, 0); // Saturday 12 December, 23:40 local
      vi.setSystemTime(startAt);

      useWorkoutStore.getState().startSession({
        program: { kind: 'edition', split: 'twoADay' },
        day: 2,
        sessionMode: 'pm',
      });
      const localId = useWorkoutStore.getState().addExerciseToDraft({
        exerciseName: 'Lat Pulldown',
      });
      useWorkoutStore.getState().addSetToDraft(localId, { reps: 10, weight: 80 });

      // Clock crosses midnight to Sunday 13 December, 00:25 local before saving.
      vi.setSystemTime(new Date(2026, 11, 13, 0, 25, 0));

      const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
      expect(dto).not.toBeNull();
      const savedAt = new Date(dto!.startedAt);
      expect(savedAt.getFullYear()).toBe(2026);
      expect(savedAt.getMonth()).toBe(11);
      expect(savedAt.getDate()).toBe(12);
      expect(savedAt.getHours()).toBe(23);
      expect(savedAt.getMinutes()).toBe(40);
      expect(dto!.startedAt).toBe(startAt.toISOString());
    } finally {
      vi.useRealTimers();
    }
  });
});
