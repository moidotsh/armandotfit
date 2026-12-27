// __tests__/stores/workoutStore.trainingTogether.test.ts
// TRAIN TOGETHER (P1, owner decision 2026-12-22) at the store: a
// lifter with a linked partner opens the session on the server at
// Start Workout (queued when offline, retried with the save) and ends
// it when the phone lets the session go; a lifter without a partner
// sees nothing change (no row until the save - today's behaviour, pinned
// by name); the previous draft version loads with the new field
// defaulted. The client is the in-memory fake (spied - T2).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import { getSlotsForDay } from '../../shared/exercises/splits';
import { useAuthStore } from '../../stores/authStore';
import { useNetworkStore } from '../../stores/networkStore';
import { WorkoutService } from '../../services/workoutService';
import { sessionSaveQueue } from '../../services/sessionSaveQueue';
import {
  db_,
  failNextWrite,
  flushMicrotasks,
  installFakeClient,
  resetDb,
} from '../supabase/fakeTrainingTogetherClient';

const KEY = 'armandotfit:session-draft';

const PROGRAM = { kind: 'edition', split: 'twoADay' } as const;

const start = (startedAt = '2027-05-03T10:00:00.000Z') =>
  useWorkoutStore.getState().startSession({
    date: startedAt,
    startedAt,
    program: PROGRAM,
    day: 2,
    sessionMode: 'am',
  });

describe('workoutStore - train together (P1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    sessionSaveQueue.reset();
    resetDb();
    installFakeClient('user-1');
    useNetworkStore.getState().setOnline();
    useWorkoutStore.getState().resetSession();
    useAuthStore.setState({ userId: null });
  });

  afterEach(() => {
    useWorkoutStore.getState().resetSession();
    sessionSaveQueue.reset();
    useAuthStore.setState({ userId: null });
  });

  it('a partnered lifter\'s start writes the session row at once, the save carries its id, and the finish writes ended_at after the save', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    start();
    // Q15: the split hydrates on the Floor before the open lands - the
    // plan published at the start is the hydrated draft's stations.
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    await flushMicrotasks();

    // The row is on the server at once, with the draft's start and day -
    // and (Q15) its plan: position, exerciseName and setupLabel, in order.
    const serverSessionId = useWorkoutStore.getState().draft?.serverSessionId;
    expect(serverSessionId).toBeTruthy();
    expect(db_().sessions).toEqual([
      {
        id: serverSessionId,
        user_id: 'user-1',
        started_at: '2027-05-03T10:00:00.000Z',
        note: null,
        split_day: 2,
        plan: expect.any(Array),
      },
    ]);
    // The plan is exactly the draft's stations: position, exerciseName,
    // setupLabel - in order, nothing else.
    const plan = db_().sessions[0].plan as Array<Record<string, unknown>>;
    expect(plan).toHaveLength(4);
    expect(plan![0]).toEqual({ position: 1, exerciseName: 'Machine Shrug', setupLabel: null });
    expect(plan).toEqual(
      useWorkoutStore.getState().draft!.exercises.map((e) => ({
        position: e.position,
        exerciseName: e.exerciseName,
        setupLabel: e.setupLabel,
      })),
    );
    expect(sessionSaveQueue.getAll()).toEqual([]);

    // The save payload upserts into that row.
    const exId = useWorkoutStore.getState().addExerciseToDraft({ exerciseName: 'Lat Pulldown' });
    useWorkoutStore.getState().addSetToDraft(exId, { reps: 10, weight: 50 });
    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(dto?.id).toBe(serverSessionId);
    expect(dto?.startedAt).toBe('2027-05-03T10:00:00.000Z');

    // The save landed (the Floor resets after success): the reset ends
    // the session on the server.
    useWorkoutStore.getState().resetSession();
    await flushMicrotasks();
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(db_().writes).toContain('sessions.update');
    expect(typeof db_().sessions[0].ended_at).toBe('string');
    expect(sessionSaveQueue.getAll()).toEqual([]);
  });

  it('an offline start is queued and retried with the save, in order', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    // The link was read once while online (the phone keeps it).
    expect(
      await WorkoutService.resolveTrainingPartner({ online: true, userId: 'user-1' }),
    ).toBe('user-2');

    useNetworkStore.getState().setOffline();
    start('2027-05-03T10:00:00.000Z');
    await flushMicrotasks();
    const serverSessionId = useWorkoutStore.getState().draft?.serverSessionId;
    expect(serverSessionId).toBeTruthy();
    // Nothing reached the server; the start waits in the queue.
    expect(db_().sessions).toEqual([]);
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['start']);

    // FINISH offline: the save queues behind the start, the end behind it.
    const exId = useWorkoutStore.getState().addExerciseToDraft({ exerciseName: 'Lat Pulldown' });
    useWorkoutStore.getState().addSetToDraft(exId, { reps: 10, weight: 50 });
    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' })!;
    sessionSaveQueue.enqueue(dto);
    useWorkoutStore.getState().resetSession();
    await flushMicrotasks();
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['start', 'save', 'end']);

    // Back online: the flush lands them in order - the row, its lifts,
    // then the end.
    useNetworkStore.getState().setOnline();
    const result = await sessionSaveQueue.flush();
    expect(result.stoppedOnError).toBe(false);
    expect(result.synced).toBe(1);
    expect(sessionSaveQueue.getAll()).toEqual([]);
    expect(db_().sessions).toHaveLength(1);
    expect(db_().sessions[0]).toMatchObject({ id: serverSessionId, split_day: 2 });
    expect(typeof db_().sessions[0].ended_at).toBe('string');
    expect(db_().lifts).toHaveLength(1);
    expect(db_().sets).toHaveLength(1);
    expect(db_().writes.indexOf('sessions.upsert')).toBeLessThan(db_().writes.indexOf('sessions.update'));
  });

  it('a discarded empty session never stays running on the server: a queued start is dropped, a written one is removed', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    // Offline: the start is still queued when the lifter discards.
    await WorkoutService.resolveTrainingPartner({ online: true, userId: 'user-1' });
    useNetworkStore.getState().setOffline();
    start();
    await flushMicrotasks();
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['start']);
    useWorkoutStore.getState().discardSession();
    await flushMicrotasks();
    expect(sessionSaveQueue.getAll()).toEqual([]);

    // Online: the row was written, nothing typed into it - it goes.
    useNetworkStore.getState().setOnline();
    start('2027-05-03T12:00:00.000Z');
    await flushMicrotasks();
    expect(db_().sessions).toHaveLength(1);
    useWorkoutStore.getState().discardSession();
    await flushMicrotasks();
    expect(db_().sessions).toEqual([]);
    expect(db_().writes).toContain('sessions.delete');
  });

  it('Q47c: discarding a session with my draft sets and the partner\'s rows DELETES the server row - never ends it into history', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    await WorkoutService.resolveTrainingPartner({ online: true, userId: 'user-1' });
    useNetworkStore.getState().setOnline();
    start('2027-05-03T14:00:00.000Z');
    await flushMicrotasks();
    const sessionId = useWorkoutStore.getState().draft?.serverSessionId;
    expect(sessionId).toBeTruthy();

    // My own sets sit in the draft; the partner typed a set into my session.
    const exId = useWorkoutStore.getState().addExerciseToDraft({ exerciseName: 'Lat Pulldown' });
    useWorkoutStore.getState().addSetToDraft(exId, { reps: 10, weight: 40 });
    const partnerWrote = await WorkoutService.logSetForPartner(
      sessionId!,
      { exerciseName: 'Lat Pulldown' },
      { setupLabel: null, loadBasis: 'total', loadUnit: 'kg', eachSide: null },
      { weight: 50, reps: 10 },
    );
    expect(partnerWrote.success).toBe(true);
    expect(db_().sessions).toHaveLength(1);

    useWorkoutStore.getState().discardSession();
    await flushMicrotasks();
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(db_().sessions).toEqual([]);
    expect(db_().writes).toContain('sessions.delete');
  });

  it('Q47c: an offline discard queues a delete (not an end) and removes the row when back online', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    await WorkoutService.resolveTrainingPartner({ online: true, userId: 'user-1' });
    useNetworkStore.getState().setOnline();
    start('2027-05-03T15:00:00.000Z');
    await flushMicrotasks();
    expect(db_().sessions).toHaveLength(1);
    useNetworkStore.getState().setOffline();
    useWorkoutStore.getState().discardSession();
    await flushMicrotasks();
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['discard']);
    useNetworkStore.getState().setOnline();
    const result = await sessionSaveQueue.flush();
    expect(result.stoppedOnError).toBe(false);
    expect(db_().sessions).toEqual([]);
    expect(db_().writes).toContain('sessions.delete');
  });

  it('a lifter without a partner: no write at start and no row until the save - today\'s behaviour, unchanged', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    resetDb().partner = null;
    start();
    await flushMicrotasks();
    // No session write, no queue entry, no id on the draft or the payload.
    expect(db_().writes).toEqual([]);
    expect(sessionSaveQueue.getAll()).toEqual([]);
    expect(useWorkoutStore.getState().draft?.serverSessionId).toBeNull();
    const exId = useWorkoutStore.getState().addExerciseToDraft({ exerciseName: 'Lat Pulldown' });
    useWorkoutStore.getState().addSetToDraft(exId, { reps: 10, weight: 50 });
    const dto = useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' });
    expect(dto).not.toHaveProperty('id');
    // The reset writes nothing either.
    useWorkoutStore.getState().resetSession();
    await flushMicrotasks();
    expect(db_().writes).toEqual([]);
    expect(sessionSaveQueue.getAll()).toEqual([]);
  });

  it('Q23: a start before the auth restore lands opens on the server once setSession arrives - exactly once, with the draft', async () => {
    useAuthStore.setState({ userId: null });
    start();
    await flushMicrotasks();
    // Nothing read or written while signed out.
    expect(db_().writes).toEqual([]);
    expect(useWorkoutStore.getState().draft?.serverSessionId).toBeNull();

    const startSpy = vi.spyOn(WorkoutService, 'startSession');
    useAuthStore.getState().setSession({ userId: 'user-1', email: 'u@example.com' });
    await flushMicrotasks();
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(db_().sessions.map((s) => s.id)).toEqual([
      useWorkoutStore.getState().draft?.serverSessionId,
    ]);
    expect(startSpy.mock.calls[0]![0].id).toBe(useWorkoutStore.getState().draft?.serverSessionId);
    startSpy.mockRestore();
  });

  it('a guest (no signed-in lifter) has no partner to resolve: nothing is read or written at start', async () => {
    useAuthStore.setState({ userId: null });
    start();
    await flushMicrotasks();
    expect(db_().writes).toEqual([]);
    expect(useWorkoutStore.getState().draft?.serverSessionId).toBeNull();
  });

  it('a start the server refuses while online is not queued: the session saves as today', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    failNextWrite('sessions', 'upsert', '42703');
    start();
    await flushMicrotasks();
    // The id is cleared again so the save takes the plain path, and
    // nothing sits in the queue holding saves back.
    expect(useWorkoutStore.getState().draft?.serverSessionId).toBeNull();
    expect(sessionSaveQueue.getAll()).toEqual([]);
    expect(db_().sessions).toEqual([]);
    // The reset writes nothing either: only the one refused attempt.
    useWorkoutStore.getState().resetSession();
    await flushMicrotasks();
    expect(db_().writes).toEqual(['sessions.upsert']);
  });

  it('Q15: a swap republishes the plan on the open server session - the new lift at its position, setup included; nothing is written without a server session', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    start();
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    await flushMicrotasks();
    const station = useWorkoutStore.getState().draft!.exercises[0];
    useWorkoutStore.getState().setDraftExerciseSetup(station.localId, {
      setupLabel: 'underhand, lat bar, dual pulley',
      loadBasis: 'total',
    });
    useWorkoutStore.getState().swapDraftExercise(station.localId, {
      exerciseName: 'Pull-up',
      exerciseSlug: 'pull-up-bar',
    });
    await flushMicrotasks();

    const plan = db_().sessions[0].plan as Array<Record<string, unknown>>;
    expect(plan).toHaveLength(4);
    expect(plan![0]).toEqual({ position: 1, exerciseName: 'Pull-up', setupLabel: null });
    expect(plan![2]).toMatchObject({ position: 3, setupLabel: 'machine' });

    // Before the open lands (no server session yet) a swap writes nothing.
    resetDb();
    useWorkoutStore.getState().resetSession();
    useAuthStore.setState({ userId: null });
    start();
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    useWorkoutStore.getState().swapDraftExercise(useWorkoutStore.getState().draft!.exercises[0].localId, {
      exerciseName: 'Pull-up',
      exerciseSlug: 'pull-up-bar',
    });
    expect(db_().sessions).toEqual([]);
  });

  it('the persisted draft of the previous version (v5) loads with serverSessionId defaulted to null, and the blob reads v6', async () => {
    const v5 = {
      state: {
        draft: {
          date: '2027-05-03T10:00:00.000Z',
          program: PROGRAM,
          day: 2,
          adHoc: false,
          sessionMode: 'am',
          notes: 'today felt strong',
          exercises: [],
          cardio: [],
        },
        sessionStartedAt: '2027-05-03T10:00:00.000Z',
        isSessionActive: true,
        selectedExerciseLocalId: null,
      },
      version: 5,
    };
    window.localStorage.setItem(KEY, JSON.stringify(v5));
    vi.resetModules();
    const { useWorkoutStore: freshStore } = await import('../../stores/workoutStore');
    await Promise.resolve();
    const draft = freshStore.getState().draft;
    expect(draft?.serverSessionId).toBeNull();
    expect(draft).toHaveProperty('serverSessionId');
    // Nothing else of the draft moved (partnerSessionId, P2's field,
    // defaults null the same way and is read by its own test).
    expect(draft?.partnerSessionId).toBeNull();
    // Q6's trainTogetherWanted defaults false the same way and is read
    // by its own test (workoutStore.persistence.test.ts).
    expect(draft?.trainTogetherWanted).toBe(false);
    const { serverSessionId: _added, partnerSessionId: _p2, trainTogetherWanted: _q6, ...rest } = draft!;
    expect(rest).toEqual(v5.state.draft);
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as { version?: number };
    expect(stored.version).toBe(8);
  });
});
