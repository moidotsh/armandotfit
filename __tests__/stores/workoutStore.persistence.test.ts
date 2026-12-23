// __tests__/stores/workoutStore.persistence.test.ts
// The draft must survive a reload / OS kill / dead zone mid-gym (the
// constitutional SE2 claim). Pins: (1) draft actions reach storage
// under the session-draft key, (2) ONLY the session fields persist
// (never loading/error state), (3) a restored blob rehydrates into a
// live session the Floor can resume, (4) resetSession clears storage.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';

const KEY = 'armandotfit:session-draft';

const readStored = (): Record<string, unknown> => {
  const raw = window.localStorage.getItem(KEY);
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
};

const startAndLog = () => {
  useWorkoutStore.getState().startSession({
    program: { kind: 'edition', split: 'oneADay' },
    day: 1,
    sessionMode: 'am',
  });
  const draft = useWorkoutStore.getState().draft;
  if (!draft) throw new Error('draft missing after startSession');
  const exId = useWorkoutStore
    .getState()
    .addExerciseToDraft({ exerciseName: 'Incline Barbell Press' });
  useWorkoutStore.getState().addSetToDraft(exId, { reps: 8, weight: 60 });
  return exId;
};

describe('workoutStore draft persistence', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useWorkoutStore.getState().resetSession();
  });

  afterEach(() => {
    useWorkoutStore.getState().resetSession();
  });

  it('persists the live session under the session-draft key', async () => {
    startAndLog();
    await Promise.resolve(); // persist writes ride a microtask
    const stored = readStored();
    const state = stored.state as Record<string, unknown> | undefined;
    expect(state).toBeDefined();
    expect(state?.isSessionActive).toBe(true);
    const draft = state?.draft as { exercises: unknown[] } | null;
    expect(draft).not.toBeNull();
    expect(draft?.exercises).toHaveLength(1);
    expect(draft?.exercises[0]).toMatchObject({
      exerciseName: 'Incline Barbell Press',
      sets: [expect.objectContaining({ reps: 8, weight: 60 })],
    });
  });

  it('persists ONLY the session fields — never loading/error state', async () => {
    startAndLog();
    useWorkoutStore.getState().setSaving(true);
    useWorkoutStore.getState().setSessionError('boom');
    await Promise.resolve();
    const state = readStored().state as Record<string, unknown>;
    expect(Object.keys(state).sort()).toEqual(
      ['draft', 'isSessionActive', 'selectedExerciseLocalId', 'sessionStartedAt'].sort(),
    );
  });

  it('a fresh boot rehydrates the stored live session (new store instance)', async () => {
    startAndLog();
    // A real reload builds a NEW store instance from the same storage —
    // same-instance setState would just overwrite the blob. Simulate
    // the boot: reset the module registry, import the store fresh
    // (persist auto-rehydrates on creation), await the microtask.
    vi.resetModules();
    const { useWorkoutStore: freshStore } = await import(
      '../../stores/workoutStore'
    );
    await Promise.resolve();
    const s = freshStore.getState();
    expect(s.isSessionActive).toBe(true);
    expect(s.draft?.exercises[0]?.exerciseName).toBe('Incline Barbell Press');
    expect(s.draft?.exercises[0]?.sets[0]).toMatchObject({ reps: 8, weight: 60 });
  });

  it('a v0 blob (splitType) migrates into the program identity mid-session', async () => {
    // The pre-live-program draft: splitType rode bare on the draft. A
    // reload mid-session must lift it into {kind:'edition', split} —
    // the workout survives the upgrade, hydrated from the same edition.
    const legacy = {
      state: {
        draft: {
          date: '2026-10-06T08:00:00.000Z',
          splitType: 'twoADay',
          day: 2,
          adHoc: false,
          sessionMode: 'am',
          notes: null,
          exercises: [],
          cardio: [],
        },
        sessionStartedAt: '2026-10-06T08:00:00.000Z',
        isSessionActive: true,
        selectedExerciseLocalId: null,
      },
      version: 0,
    };
    window.localStorage.setItem(KEY, JSON.stringify(legacy));
    vi.resetModules();
    const { useWorkoutStore: freshStore } = await import(
      '../../stores/workoutStore'
    );
    await Promise.resolve();
    const s = freshStore.getState();
    expect(s.isSessionActive).toBe(true);
    expect(s.draft?.program).toEqual({ kind: 'edition', split: 'twoADay' });
    expect(s.draft?.day).toBe(2);
    expect(s.draft).not.toHaveProperty('splitType');
  });

  it('a v1 blob migrates to v2: per-arm + rope becomes label rope and per-side; untagged dumbbell stays total', async () => {
    const v1 = {
      state: {
        draft: {
          date: '2026-10-06T08:00:00.000Z',
          program: { kind: 'edition', split: 'twoADay' },
          day: 2,
          adHoc: false,
          sessionMode: 'pm',
          notes: null,
          exercises: [
            {
              localId: 'ex-cable',
              exerciseSlug: 'cable-triceps-pushdown',
              exerciseName: 'Cable Triceps Pushdown',
              position: 1,
              tags: ['per-arm', 'rope'],
              targetRx: '3 × 8–10',
              rating: null,
              note: null,
              sets: [{ localId: 's1', position: 1, reps: 10, weight: 20, note: null }],
            },
            {
              localId: 'ex-db',
              exerciseSlug: 'dumbbell-curl',
              exerciseName: 'Dumbbell Curl',
              position: 2,
              tags: [],
              targetRx: '3 × 8–10',
              rating: null,
              note: null,
              sets: [{ localId: 's2', position: 1, reps: 10, weight: 30, note: null }],
            },
          ],
          cardio: [],
        },
        sessionStartedAt: '2026-10-06T08:00:00.000Z',
        isSessionActive: true,
        selectedExerciseLocalId: 'ex-cable',
      },
      version: 1,
    };
    window.localStorage.setItem(KEY, JSON.stringify(v1));
    vi.resetModules();
    const { useWorkoutStore: freshStore } = await import(
      '../../stores/workoutStore'
    );
    await Promise.resolve();
    const s = freshStore.getState();
    expect(s.isSessionActive).toBe(true);
    expect(s.draft?.exercises[0]?.setupLabel).toBe('rope');
    expect(s.draft?.exercises[0]?.loadBasis).toBe('per-side');
    expect(s.draft?.exercises[0]?.authoredLabel).toBe('rope');
    expect(s.draft?.exercises[0]).not.toHaveProperty('tags');
    // Untagged dumbbell draft stays total (never doubles already-logged weights).
    expect(s.draft?.exercises[1]?.setupLabel).toBeNull();
    expect(s.draft?.exercises[1]?.loadBasis).toBe('total');
    expect(s.draft?.exercises[1]?.authoredLabel).toBeNull();
    expect(s.draft?.exercises[1]).not.toHaveProperty('tags');
  });

  it('a v2 blob migrates to v3: authoredLabel is lifted from tags and tags is deleted', async () => {
    const v2 = {
      state: {
        draft: {
          date: '2026-12-10T08:00:00.000Z',
          program: { kind: 'edition', split: 'twoADay' },
          day: 2,
          adHoc: false,
          sessionMode: 'pm',
          notes: null,
          exercises: [
            {
              localId: 'ex-lat',
              exerciseSlug: 'lat-pulldown',
              exerciseName: 'Lat Pulldown',
              position: 1,
              tags: ['underhand', 'lat-bar'],
              setupLabel: 'dual pulley',
              loadBasis: 'total',
              targetRx: '3 × 8–10',
              rating: null,
              note: null,
              sets: [],
            },
            {
              localId: 'ex-bss',
              exerciseSlug: 'bulgarian-split-squat',
              exerciseName: 'Bulgarian Split Squat',
              position: 2,
              tags: ['dumbbell', 'per-leg'],
              setupLabel: 'dumbbell',
              loadBasis: 'per-side',
              targetRx: '2 × 8–10',
              rating: null,
              note: null,
              sets: [],
            },
            {
              localId: 'ex-plain',
              exerciseSlug: 'leg-press',
              exerciseName: 'Leg Press',
              position: 3,
              tags: [],
              setupLabel: null,
              loadBasis: 'total',
              targetRx: '3 × 8–10',
              rating: null,
              note: null,
              sets: [],
            },
          ],
          cardio: [],
        },
        sessionStartedAt: '2026-12-10T08:00:00.000Z',
        isSessionActive: true,
        selectedExerciseLocalId: 'ex-lat',
      },
      version: 2,
    };
    window.localStorage.setItem(KEY, JSON.stringify(v2));
    vi.resetModules();
    const { useWorkoutStore: freshStore } = await import(
      '../../stores/workoutStore'
    );
    await Promise.resolve();
    const s = freshStore.getState();
    expect(s.isSessionActive).toBe(true);
    // setupLabel preserved; authoredLabel lifted from tags; tags deleted.
    expect(s.draft?.exercises[0]?.setupLabel).toBe('dual pulley');
    expect(s.draft?.exercises[0]?.authoredLabel).toBe('underhand, lat bar');
    expect(s.draft?.exercises[0]).not.toHaveProperty('tags');
    // SIDES tag stripped when lifting authoredLabel.
    expect(s.draft?.exercises[1]?.setupLabel).toBe('dumbbell');
    expect(s.draft?.exercises[1]?.loadBasis).toBe('per-side');
    expect(s.draft?.exercises[1]?.authoredLabel).toBe('dumbbell');
    expect(s.draft?.exercises[1]).not.toHaveProperty('tags');
    // Empty tags lift to null authoredLabel.
    expect(s.draft?.exercises[2]?.setupLabel).toBeNull();
    expect(s.draft?.exercises[2]?.authoredLabel).toBeNull();
    expect(s.draft?.exercises[2]).not.toHaveProperty('tags');
  });

  it('a v3 blob migrates to v4: every exercise gains loadUnit null and nothing else of it changes (17-units-data)', async () => {
    const v3Exercise = {
      localId: 'ex-lat',
      exerciseSlug: 'lat-pulldown',
      exerciseName: 'Lat Pulldown',
      position: 1,
      authoredLabel: 'underhand, lat bar',
      setupLabel: 'dual pulley',
      loadBasis: 'total',
      setupTouched: true,
      targetRx: '3 × 8–10',
      rating: 'light',
      note: 'pin 7',
      sets: [
        { localId: 'set-1', position: 1, reps: 10, weight: 61.235, note: null },
        { localId: 'set-2', position: 2, reps: 10, weight: 61.235, note: 'last one grindy' },
      ],
    };
    const v3 = {
      state: {
        draft: {
          date: '2026-12-22T08:00:00.000Z',
          program: { kind: 'edition', split: 'twoADay' },
          day: 2,
          adHoc: false,
          sessionMode: 'pm',
          notes: 'today felt strong',
          exercises: [v3Exercise, { ...v3Exercise, localId: 'ex-2', position: 2, setupLabel: null, loadBasis: 'per-side' }],
          cardio: [],
        },
        sessionStartedAt: '2026-12-22T08:00:00.000Z',
        isSessionActive: true,
        selectedExerciseLocalId: 'ex-lat',
      },
      version: 3,
    };
    window.localStorage.setItem(KEY, JSON.stringify(v3));
    vi.resetModules();
    const { useWorkoutStore: freshStore } = await import(
      '../../stores/workoutStore'
    );
    await Promise.resolve();
    const s = freshStore.getState();
    expect(s.isSessionActive).toBe(true);
    expect(s.draft?.exercises).toHaveLength(2);
    for (const [i, ex] of s.draft!.exercises.entries()) {
      // The two fields added since v3: null, not chosen.
      expect(ex.loadUnit).toBeNull();
      expect(ex.eachSide).toBeNull();
      // Nothing else of the exercise moved.
      const { loadUnit: _added, eachSide: _sides, ...rest } = ex;
      expect(rest).toEqual(v3.state.draft.exercises[i]);
    }
    // The rest of the draft is untouched, and the blob now reads the
    // latest version (v8: train together's trainTogetherWanted).
    expect(s.draft?.date).toBe(v3.state.draft.date);
    expect(s.draft?.notes).toBe('today felt strong');
    expect(s.draft?.day).toBe(2);
    expect(readStored().version).toBe(8);
  });

  it('a v4 blob migrates to v5: every exercise gains eachSide null and nothing else of it changes (20a-each-side-data)', async () => {
    const v4Exercise = {
      localId: 'ex-bss',
      exerciseSlug: 'bulgarian-split-squat',
      exerciseName: 'Bulgarian Split Squat',
      position: 1,
      authoredLabel: null,
      setupLabel: null,
      loadBasis: 'per-side',
      loadUnit: 'lb',
      setupTouched: true,
      targetRx: '2 × 8–10',
      rating: null,
      note: null,
      sets: [{ localId: 'set-1', position: 1, reps: 10, weight: 13.6078, note: null }],
    };
    const v4 = {
      state: {
        draft: {
          date: '2026-12-22T08:00:00.000Z',
          program: { kind: 'edition', split: 'twoADay' },
          day: 2,
          adHoc: false,
          sessionMode: 'pm',
          notes: null,
          exercises: [v4Exercise, { ...v4Exercise, localId: 'ex-2', position: 2, loadUnit: null, loadBasis: 'total' }],
          cardio: [],
        },
        sessionStartedAt: '2026-12-22T08:00:00.000Z',
        isSessionActive: true,
        selectedExerciseLocalId: 'ex-bss',
      },
      version: 4,
    };
    window.localStorage.setItem(KEY, JSON.stringify(v4));
    vi.resetModules();
    const { useWorkoutStore: freshStore } = await import(
      '../../stores/workoutStore'
    );
    await Promise.resolve();
    const s = freshStore.getState();
    expect(s.draft?.exercises).toHaveLength(2);
    for (const [i, ex] of s.draft!.exercises.entries()) {
      // The one new field: null, not chosen - even on a unilateral lift
      // (the station resolves the lift's default; the draft never does).
      expect(ex.eachSide).toBeNull();
      // Nothing else of the exercise moved: the chosen unit included.
      const { eachSide: _added, ...rest } = ex;
      expect(rest).toEqual(v4.state.draft.exercises[i]);
    }
    expect(readStored().version).toBe(8);
  });

  it('Q6-5. a v7 blob migrates to v8: the draft gains trainTogetherWanted false (the intent is never assumed) and nothing else of it changes', async () => {
    const v7 = {
      state: {
        draft: {
          date: '2026-12-22T08:00:00.000Z',
          program: { kind: 'edition', split: 'twoADay' },
          day: 1,
          adHoc: false,
          sessionMode: 'am',
          notes: null,
          exercises: [],
          cardio: [],
          serverSessionId: 'srv-1',
          partnerSessionId: 'sess-tina',
        },
        sessionStartedAt: '2026-12-22T08:00:00.000Z',
        isSessionActive: true,
        selectedExerciseLocalId: null,
      },
      version: 7,
    };
    window.localStorage.setItem(KEY, JSON.stringify(v7));
    vi.resetModules();
    const { useWorkoutStore: freshStore } = await import(
      '../../stores/workoutStore'
    );
    await Promise.resolve();
    const s = freshStore.getState();
    expect(s.isSessionActive).toBe(true);
    // The intent: false, never assumed by an old draft.
    expect(s.draft?.trainTogetherWanted).toBe(false);
    // The attach the old build held is kept; nothing else moved.
    const { trainTogetherWanted: _added, ...rest } = s.draft!;
    expect(rest).toEqual(v7.state.draft);
    expect(s.pendingTrainTogether).toBe(false);
    expect(readStored().version).toBe(8);
  });

  it('resetSession clears the persisted session', async () => {
    startAndLog();
    useWorkoutStore.getState().resetSession();
    await Promise.resolve();
    const state = readStored().state as Record<string, unknown>;
    expect(state.draft).toBeNull();
    expect(state.isSessionActive).toBe(false);
  });
});
