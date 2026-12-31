// __tests__/stores/workoutStore.trainingTogether.test.ts
// TRAIN TOGETHER (P1, owner decision 2026-12-22) at the store: a
// lifter with a linked partner opens the session on the server at
// Start Workout (queued when offline, retried with the save) and ends
// it when the phone lets the session go; a lifter without a partner
// sees nothing change (no row until the save - today's behaviour, pinned
// by name); the previous draft version loads with the new field
// defaulted. The client is the in-memory fake (spied - T2).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildLiveDraftSnapshot,
  draftPlan,
  useWorkoutStore,
} from '../../stores/workoutStore';
import { getSlotsForDay } from '../../shared/exercises/splits';
import { useAuthStore } from '../../stores/authStore';
import { useNetworkStore } from '../../stores/networkStore';
import { WorkoutService } from '../../services/workoutService';
import { sessionSaveQueue } from '../../services/sessionSaveQueue';
import { RepositoryErrorCode } from '../../utils/supabase/repositories';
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
    // The service spies a test installs never leak into the next one.
    vi.restoreAllMocks();
  });

  it('a partnered lifter\'s start writes the session row at once, the save carries its id, and the finish writes ended_at after the save', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    start();
    // Q15: the split hydrates on the Floor before the open lands - the
    // plan published at the start is the hydrated draft's stations.
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    await flushMicrotasks();

    // The row is on the server at once, with the draft's start and day -
    // and (Q15) its plan: position, exerciseName and setupLabel, in
    // order - plus (Q47b) the live draft the start put on the new row.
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
        live_draft: expect.anything(),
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

  it('the plan rides IN the insert: with the follow-up publishes refused, the row still lands with the hydrated plan, and the live draft went for the new row', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    const refused = { success: false, error: { code: 'NETWORK_ERROR', message: 'refused' } } as never;
    const liveDraft = vi.spyOn(WorkoutService, 'publishLiveDraft').mockResolvedValue(refused);
    vi.spyOn(WorkoutService, 'publishSessionPlan').mockResolvedValue(refused);
    start();
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    await flushMicrotasks();

    const draft = useWorkoutStore.getState().draft!;
    expect(db_().sessions).toHaveLength(1);
    expect(db_().sessions[0].id).toBe(draft.serverSessionId);
    // Not the second write's doing: it was refused. The insert carried it.
    expect(db_().sessions[0].plan).toEqual(draftPlan(draft));
    expect(draftPlan(draft)).toHaveLength(4);
    expect(liveDraft).toHaveBeenCalledWith(draft.serverSessionId, buildLiveDraftSnapshot(draft.exercises));
    expect(buildLiveDraftSnapshot(draft.exercises).stations.map((s) => s.exerciseName)).toEqual(
      draft.exercises.map((e) => e.exerciseName),
    );
  });

  it('a draft that lost its server id rejoins MY running row instead of opening a second one: the plan and the live draft are republished on it, nothing is inserted, the save goes into it', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    // The row the phone wrote earlier on the draft's day; the sets the
    // partner typed into it sit there. The draft below has no server id.
    db_().sessions.push({
      id: 's-run',
      user_id: 'user-1',
      started_at: '2027-05-03T10:00:00.000Z',
      note: null,
      split_day: 2,
      ended_at: null,
      plan: [{ position: 1, exerciseName: 'Old Lift', setupLabel: null }],
    });
    const startSpy = vi.spyOn(WorkoutService, 'startSession');
    start();
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    const exId = useWorkoutStore.getState().addExerciseToDraft({ exerciseName: 'Lat Pulldown' });
    useWorkoutStore.getState().addSetToDraft(exId, { reps: 10, weight: 50 });
    await flushMicrotasks();

    const draft = useWorkoutStore.getState().draft!;
    expect(draft.serverSessionId).toBe('s-run');
    expect(startSpy).not.toHaveBeenCalled();
    expect(db_().sessions).toHaveLength(1);
    expect(db_().writes).not.toContain('sessions.upsert');
    expect(db_().writes).not.toContain('sessions.insert');
    // The plan is the draft's (the stale one on the row is replaced);
    // the live draft carries the set typed on this phone.
    expect(db_().sessions[0].plan).toEqual(draftPlan(draft));
    expect(db_().sessions[0].live_draft).toEqual(buildLiveDraftSnapshot(draft.exercises));
    expect(db_().sessions[0].live_draft).toMatchObject({
      stations: expect.arrayContaining([
        expect.objectContaining({
          exerciseName: 'Lat Pulldown',
          sets: [{ reps: 10, weight: 50, note: null }],
        }),
      ]),
    });
    // The save upserts into THAT row - the partner's sets stay with it.
    expect(useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' })?.id).toBe('s-run');
  });

  it('a running row from an earlier day is never taken over: it is ended (best effort), then the start inserts a new row with the plan and the live draft', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    // Yesterday's session: its save landed, its end did not.
    db_().sessions.push({
      id: 's-stale',
      user_id: 'user-1',
      started_at: '2027-05-02T10:00:00.000Z',
      note: null,
      split_day: 1,
      ended_at: null,
      plan: [{ position: 1, exerciseName: 'Old Lift', setupLabel: null }],
    });
    const endSpy = vi.spyOn(WorkoutService, 'endSession');
    start();
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    await flushMicrotasks();

    // Ended first, then the insert: today's session never saves into
    // yesterday's row.
    expect(endSpy).toHaveBeenCalledTimes(1);
    expect(endSpy).toHaveBeenCalledWith('s-stale');
    expect(db_().writes.indexOf('sessions.update')).toBeLessThan(db_().writes.indexOf('sessions.upsert'));
    expect(typeof db_().sessions.find((s) => s.id === 's-stale')!.ended_at).toBe('string');
    const draft = useWorkoutStore.getState().draft!;
    expect(draft.serverSessionId).not.toBe('s-stale');
    const row = db_().sessions.find((s) => s.id === draft.serverSessionId)!;
    expect(row).toMatchObject({ started_at: '2027-05-03T10:00:00.000Z', split_day: 2 });
    expect(row.plan).toEqual(draftPlan(draft));
    expect(row.live_draft).toEqual(buildLiveDraftSnapshot(draft.exercises));
    expect(useWorkoutStore.getState().toLogSessionDTO({ lifterUnit: 'kg' })?.id).toBe(draft.serverSessionId);
  });

  it('a running row that is not mine is never rejoined: the start inserts its own row', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    db_().sessions.push({
      id: 's-hers',
      user_id: 'user-2',
      started_at: new Date().toISOString(),
      note: null,
      split_day: 2,
      ended_at: null,
    });
    start();
    await flushMicrotasks();
    const serverSessionId = useWorkoutStore.getState().draft?.serverSessionId;
    expect(serverSessionId).toBeTruthy();
    expect(serverSessionId).not.toBe('s-hers');
    expect(db_().sessions.map((s) => s.id).sort()).toEqual(['s-hers', serverSessionId].sort());
    expect(db_().writes).toContain('sessions.upsert');
  });

  it('an offline start carries its plan in the queue: the flushed row lands with it', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    // The link was read once while online (the phone keeps it).
    expect(
      await WorkoutService.resolveTrainingPartner({ online: true, userId: 'user-1' }),
    ).toBe('user-2');

    useNetworkStore.getState().setOffline();
    start('2027-05-03T10:00:00.000Z');
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    await flushMicrotasks();
    const draft = useWorkoutStore.getState().draft!;
    expect(db_().sessions).toEqual([]);
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['start']);

    // Back online: the flush lands the row with the plan it left with.
    useNetworkStore.getState().setOnline();
    const result = await sessionSaveQueue.flush();
    expect(result.stoppedOnError).toBe(false);
    expect(sessionSaveQueue.getAll()).toEqual([]);
    expect(db_().sessions).toHaveLength(1);
    expect(db_().sessions[0]).toMatchObject({ id: draft.serverSessionId, split_day: 2 });
    expect(db_().sessions[0].plan).toEqual(draftPlan(draft));
  });

  it('republishSessionPlan publishes the draft\'s plan on its server session again, and nothing without one', async () => {
    const pub = vi
      .spyOn(WorkoutService, 'publishSessionPlan')
      .mockResolvedValue({ success: true, data: undefined } as never);
    start();
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    useWorkoutStore.getState().republishSessionPlan();
    expect(pub).not.toHaveBeenCalled();

    useWorkoutStore.setState((s) => ({
      draft: s.draft ? { ...s.draft, serverSessionId: 's-mine' } : null,
    }));
    useWorkoutStore.getState().republishSessionPlan();
    const draft = useWorkoutStore.getState().draft!;
    expect(pub).toHaveBeenCalledTimes(1);
    expect(pub).toHaveBeenCalledWith('s-mine', draftPlan(draft));
    expect(draftPlan(draft)).toHaveLength(4);
    await flushMicrotasks();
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

  // Owner, 2026-12-28: Finish saved, but the end of the row was refused
  // online (a policy, not the network). The end is queued as an offline
  // one is - the next flush retries it - and the reset stands.
  it('an end the server refuses while online (not the network) is queued for the retry with its session id, and the reset stands', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    start();
    await flushMicrotasks();
    const sessionId = useWorkoutStore.getState().draft?.serverSessionId;
    expect(sessionId).toBeTruthy();
    expect(db_().sessions).toHaveLength(1);
    const enqueueEnd = vi.spyOn(sessionSaveQueue, 'enqueueSessionEnd');
    const refused = {
      success: false,
      error: { code: RepositoryErrorCode.UNAUTHORIZED, message: 'refused by policy' },
    } as never;
    vi.spyOn(WorkoutService, 'closeSession').mockResolvedValue(refused);

    useWorkoutStore.getState().resetSession();
    await flushMicrotasks();
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(enqueueEnd).toHaveBeenCalledTimes(1);
    expect(enqueueEnd).toHaveBeenCalledWith(sessionId);
    expect(sessionSaveQueue.getAll()).toEqual([
      { kind: 'end', id: `end:${sessionId}`, sessionId, queuedAt: expect.any(String) },
    ]);
    expect(db_().sessions[0].ended_at).toBeFalsy();

    // The next flush lands it: the row is closed on the partner's phone.
    const result = await sessionSaveQueue.flush();
    expect(result.stoppedOnError).toBe(false);
    expect(sessionSaveQueue.getAll()).toEqual([]);
    expect(typeof db_().sessions[0].ended_at).toBe('string');
  });

  it('an offline end is queued exactly once, as before', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    start();
    await flushMicrotasks();
    const sessionId = useWorkoutStore.getState().draft?.serverSessionId;
    expect(sessionId).toBeTruthy();
    const enqueueEnd = vi.spyOn(sessionSaveQueue, 'enqueueSessionEnd');

    useNetworkStore.getState().setOffline();
    useWorkoutStore.getState().resetSession();
    await flushMicrotasks();
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(enqueueEnd).toHaveBeenCalledTimes(1);
    expect(sessionSaveQueue.getAll()).toEqual([
      { kind: 'end', id: `end:${sessionId}`, sessionId, queuedAt: expect.any(String) },
    ]);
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

  // Owner, 2026-12-28: "Share this station anyway" on a station out of
  // sync. The lift is shared by hand for this session - lowercased,
  // added once, persisted with the draft, and gone with the next session.
  it('forceShareStation keeps the lift on the draft for this session: lowercased, added once, persisted with the draft, emptied by the reset', () => {
    start();
    useWorkoutStore.getState().forceShareStation(' Lat Pulldown ');
    useWorkoutStore.getState().forceShareStation('lat pulldown');
    useWorkoutStore.getState().forceShareStation('Row');
    expect(useWorkoutStore.getState().draft?.forcedSharedMovements).toEqual(['lat pulldown', 'row']);
    // Persisted with the draft (a reload keeps the station shared).
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as {
      state: { draft: { forcedSharedMovements?: string[] } };
    };
    expect(stored.state.draft.forcedSharedMovements).toEqual(['lat pulldown', 'row']);

    // Every reset empties it: the next session starts without it.
    useWorkoutStore.getState().resetSession();
    expect(useWorkoutStore.getState().draft).toBeNull();
    start();
    expect(useWorkoutStore.getState().draft?.forcedSharedMovements).toEqual([]);
    // Nothing to share without a draft.
    useWorkoutStore.getState().resetSession();
    useWorkoutStore.getState().forceShareStation('Row');
    expect(useWorkoutStore.getState().draft).toBeNull();
  });

  // Owner, 2026-12-28: the adopt-your-day step (Q16) never fires
  // mid-session. The first logged set spends the intent; a plan that
  // lands after it finds a draft that is not rebuilt.
  it('a logged set clears adoptPartnerDayWanted; the step on a draft with a set leaves it untouched and clears the intent', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    useWorkoutStore.getState().requestAdoptPartnerDay();
    start();
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    const exId = useWorkoutStore.getState().addExerciseToDraft({ exerciseName: 'Lat Pulldown' });
    expect(useWorkoutStore.getState().draft?.adoptPartnerDayWanted).toBe(true);
    useWorkoutStore.getState().addSetToDraft(exId, { reps: 10, weight: 50 });
    expect(useWorkoutStore.getState().draft?.adoptPartnerDayWanted).toBe(false);

    // The step still arrives late: nothing is rebuilt, and it never
    // tries again this session.
    useWorkoutStore.setState((s) => ({ draft: { ...s.draft!, adoptPartnerDayWanted: true } }));
    const before = useWorkoutStore.getState().draft!;
    useWorkoutStore.getState().adoptPartnerDay([{ position: 1, exerciseName: 'Bench Press', setupLabel: null }]);
    const after = useWorkoutStore.getState().draft!;
    expect(after.exercises).toBe(before.exercises);
    expect(after.adoptPartnerDayWanted).toBe(false);
    expect(after.adoptedPartnerDay).toBeUndefined();
    await flushMicrotasks();
  });

  it('adoptPartnerDay with a plan of no stations does nothing and clears the intent', async () => {
    useAuthStore.setState({ userId: 'user-1' });
    useWorkoutStore.getState().requestAdoptPartnerDay();
    start();
    useWorkoutStore.getState().hydrateFromSplit(getSlotsForDay('twoADay', 2, 'am'));
    const before = useWorkoutStore.getState().draft!;
    useWorkoutStore.getState().adoptPartnerDay([]);
    const after = useWorkoutStore.getState().draft!;
    expect(after.exercises).toBe(before.exercises);
    expect(after.adoptPartnerDayWanted).toBe(false);
    expect(after.adoptedPartnerDay).toBeUndefined();
    await flushMicrotasks();
  });
});
