// __tests__/services/logSetForPartner.test.ts
// TRAIN TOGETHER (P1, owner decision 2026-12-22): the partner write
// path at the service. The first set of a lift on her side creates the
// lift row with that set (logged_by = the caller), a later set appends,
// a rating updates the lift; a write the network drops is queued like
// a save and retried IN ORDER; a write the database refuses is reported
// and never queued. The client is the in-memory fake (spied - T2).

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkoutService } from '../../services/workoutService';
import { sessionSaveQueue } from '../../services/sessionSaveQueue';
import { useNetworkStore } from '../../stores/networkStore';
import {
  db_,
  failNextWrite,
  installFakeClient,
  resetDb,
} from '../supabase/fakeTrainingTogetherClient';

const SESSION = 'sess-1';
const EXERCISE = { exerciseName: 'Lat Pulldown' };
const SETUP = {
  setupLabel: 'underhand, lat bar',
  loadBasis: 'total' as const,
  loadUnit: 'lb' as const,
  eachSide: false,
};

describe('WorkoutService.logSetForPartner (P1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    sessionSaveQueue.reset();
    resetDb().sessions.push({
      id: SESSION,
      user_id: 'user-2',
      started_at: '2027-05-03T10:00:00.000Z',
      note: null,
      split_day: 2,
      ended_at: null,
    });
    installFakeClient('user-1');
    useNetworkStore.getState().setOnline();
  });

  afterEach(() => {
    sessionSaveQueue.reset();
  });

  it('the first set of a lift on her side creates the lift with that set, logged by the caller', async () => {
    const res = await WorkoutService.logSetForPartner(SESSION, EXERCISE, SETUP, { weight: 20, reps: 10 }, null, {
      queueOnFailure: false,
    });
    expect(res).toEqual({ success: true, data: { loggedExerciseId: expect.any(String), queued: false } });
    expect(db_().lifts).toHaveLength(1);
    expect(db_().lifts[0]).toMatchObject({
      session_id: SESSION,
      exercise_id: 'ex-lat',
      position: 1,
      logged_by: 'user-1',
      setup_label: 'underhand, lat bar',
      load_basis: 'total',
      load_unit: 'lb',
      each_side: false,
    });
    expect(db_().sets).toEqual([
      expect.objectContaining({
        logged_exercise_id: res.success ? res.data.loggedExerciseId : 'none',
        position: 1,
        reps: 10,
        weight: 20,
      }),
    ]);
  });

  it('a second set appends to that lift, and a rating updates the lift', async () => {
    const first = await WorkoutService.logSetForPartner(SESSION, EXERCISE, SETUP, { weight: 20, reps: 10 });
    const liftId = first.success ? first.data.loggedExerciseId : 'none';

    const second = await WorkoutService.logSetForPartner(SESSION, EXERCISE, SETUP, { weight: 20, reps: 8 }, null, {
      queueOnFailure: false,
    });
    expect(second).toEqual({ success: true, data: { loggedExerciseId: liftId, queued: false } });
    expect(db_().lifts).toHaveLength(1);
    expect(db_().sets.map((s) => [s.position, s.reps])).toEqual([[1, 10], [2, 8]]);

    const rated = await WorkoutService.logSetForPartner(SESSION, EXERCISE, SETUP, { weight: 20, reps: 6 }, 'heavy', {
      queueOnFailure: false,
    });
    expect(rated.success && rated.data.loggedExerciseId).toBe(liftId);
    expect(db_().lifts).toHaveLength(1);
    expect(db_().lifts[0].rating).toBe('heavy');
    expect(db_().sets.map((s) => s.reps)).toEqual([10, 8, 6]);
  });

  it('the owner\'s own block of the same movement and setup is never the target: the partner\'s set opens its own lift', async () => {
    resetDb().lifts.push({
      id: 'le-owner',
      session_id: SESSION,
      exercise_id: 'ex-lat',
      position: 1,
      tags: [],
      setup_label: 'underhand, lat bar',
      load_basis: 'total',
      load_unit: 'kg',
      each_side: null,
      logged_by: null,
      note: null,
      rating: null,
    });
    const res = await WorkoutService.logSetForPartner(SESSION, EXERCISE, SETUP, { weight: 20, reps: 10 }, null, {
      queueOnFailure: false,
    });
    expect(res.success && res.data.loggedExerciseId).not.toBe('le-owner');
    expect(db_().lifts).toHaveLength(2);
    expect(db_().lifts[1]).toMatchObject({ logged_by: 'user-1', position: 2 });
    expect(db_().sets.every((s) => s.logged_exercise_id !== 'le-owner')).toBe(true);
  });

  it('a write the network drops is queued like a save and retried in order - the earlier set\'s lift is found by the later one', async () => {
    // Offline: set 1 and set 2 both queue; nothing reached the server.
    useNetworkStore.getState().setOffline();
    const one = await WorkoutService.logSetForPartner(SESSION, EXERCISE, SETUP, { weight: 20, reps: 10 });
    const two = await WorkoutService.logSetForPartner(SESSION, EXERCISE, SETUP, { weight: 20, reps: 8 }, 'right');
    expect(one).toEqual({ success: true, data: { loggedExerciseId: null, queued: true } });
    expect(two).toEqual({ success: true, data: { loggedExerciseId: null, queued: true } });
    expect(db_().lifts).toEqual([]);
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['partner-set', 'partner-set']);

    // Back online: the flush lands them in order - the first creates
    // the lift with its set, the second appends and carries the rating.
    useNetworkStore.getState().setOnline();
    const result = await sessionSaveQueue.flush();
    expect(result.stoppedOnError).toBe(false);
    expect(result.synced).toBe(0);
    expect(sessionSaveQueue.getAll()).toEqual([]);
    expect(db_().lifts).toHaveLength(1);
    expect(db_().lifts[0].rating).toBe('right');
    expect(db_().sets.map((s) => [s.position, s.reps])).toEqual([[1, 10], [2, 8]]);
  });

  it('a write the database refuses (the session ended, the policy) is reported, never queued', async () => {
    // The policy hides the ended session from the partner: the lift
    // insert matches nothing / is refused (42501) at the database.
    db_().sessions[0].ended_at = '2027-05-03T11:00:00.000Z';
    failNextWrite('logged_exercises', 'insert', '42501');
    const res = await WorkoutService.logSetForPartner(SESSION, EXERCISE, SETUP, { weight: 20, reps: 10 });
    expect(res.success).toBe(false);
    expect(!res.success && res.error.code).toBe('UNAUTHORIZED');
    expect(sessionSaveQueue.getAll()).toEqual([]);
    expect(db_().lifts).toEqual([]);
    expect(db_().sets).toEqual([]);
  });

  it('a refused write during the flush stops it and keeps the entry (the queue\'s contract), never dropping it', async () => {
    useNetworkStore.getState().setOffline();
    await WorkoutService.logSetForPartner(SESSION, EXERCISE, SETUP, { weight: 20, reps: 10 });
    useNetworkStore.getState().setOnline();
    failNextWrite('logged_exercises', 'insert', '42501');
    const result = await sessionSaveQueue.flush();
    expect(result.stoppedOnError).toBe(true);
    expect(result.remaining).toBe(1);
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['partner-set']);
    // The condition clears: the next flush lands it.
    const next = await sessionSaveQueue.flush();
    expect(next.stoppedOnError).toBe(false);
    expect(db_().sets).toHaveLength(1);
  });

  it('resolveTrainingPartner reads the link fresh online and keeps it per lifter for an offline start', async () => {
    expect(await WorkoutService.resolveTrainingPartner({ online: true, userId: 'user-1' })).toBe('user-2');
    expect(await WorkoutService.resolveTrainingPartner({ online: false, userId: 'user-1' })).toBe('user-2');
    // Another lifter on the same phone inherits nothing.
    expect(await WorkoutService.resolveTrainingPartner({ online: false, userId: 'user-9' })).toBeNull();
    // A guest has no partner; a lifter without a link reads null.
    expect(await WorkoutService.resolveTrainingPartner({ online: true, userId: null })).toBeNull();
    resetDb().partner = null;
    expect(await WorkoutService.resolveTrainingPartner({ online: true, userId: 'user-1' })).toBeNull();
    expect(await WorkoutService.resolveTrainingPartner({ online: false, userId: 'user-1' })).toBeNull();
  });

  it('getUserFacts hands the screen the partner\'s own name and unit', async () => {
    const res = await WorkoutService.getUserFacts('user-2');
    expect(res).toEqual({ success: true, data: { displayName: 'Tina', weightUnit: 'kg' } });
  });
});
