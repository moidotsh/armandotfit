// __tests__/supabase/workout-repository-training-together.test.ts
// TRAIN TOGETHER (P1, owner decision 2026-12-22) at the repository:
// the session row written at Start Workout, the tolerant save into it,
// the end, the running-session read, the partner's facts, and the
// partner write path (append lifts with logged_by, lift fields, the
// caller's own lift). The client is the in-memory fake (spied, never
// vi.mock'd - T2); nothing here touches a database. The policies
// themselves only the live database can confirm (the report names
// them); these tests pin the SHAPE of every write the client makes.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  workoutRepository,
  type LoggedExerciseFields,
} from '../../utils/supabase/repositories';
import type { LogSessionDTO } from '../../shared/types';
import {
  db_,
  failNextWrite,
  installFakeClient,
  resetDb,
} from './fakeTrainingTogetherClient';

const START = '2027-05-03T10:00:00.000Z';

const saveDto = (overrides: Partial<LogSessionDTO> = {}): LogSessionDTO => ({
  startedAt: START,
  splitDay: 2,
  note: 'felt good',
  exercises: [
    {
      exerciseName: 'Lat Pulldown',
      position: 1,
      setupLabel: 'underhand, lat bar',
      loadBasis: 'total',
      loadUnit: 'lb',
      eachSide: false,
      sets: [{ reps: 10, weight: 50 }],
    },
  ],
  ...overrides,
});

describe('WorkoutRepository - train together (P1)', () => {
  beforeEach(() => {
    resetDb();
    installFakeClient('user-1');
  });

  afterEach(() => {
    resetDb();
  });

  it('startSession inserts the row with the given id, start and split day, for the signed-in lifter', async () => {
    const res = await workoutRepository.startSession({
      id: 'sess-1',
      startedAt: START,
      splitDay: 2,
    });
    expect(res.success).toBe(true);
    expect(res.success && res.data.id).toBe('sess-1');
    expect(db_().sessions).toEqual([
      {
        id: 'sess-1',
        user_id: 'user-1',
        started_at: START,
        note: null,
        split_day: 2,
      },
    ]);
    // A retried start after a write that landed unacknowledged reads
    // the row back: never a duplicate, never a rewrite.
    const again = await workoutRepository.startSession({
      id: 'sess-1',
      startedAt: START,
      splitDay: 9,
    });
    expect(again.success).toBe(true);
    expect(db_().sessions).toHaveLength(1);
    expect(db_().sessions[0].split_day).toBe(2);
  });

  it('startSession carries the plan IN the insert when the input has one - one write, the row and its plan together', async () => {
    const plan = [
      { position: 1, exerciseName: 'Lat Pulldown', setupLabel: 'underhand, lat bar' },
      { position: 2, exerciseName: 'Pull-up', setupLabel: null },
    ];
    const res = await workoutRepository.startSession({
      id: 'sess-plan',
      startedAt: START,
      splitDay: 2,
      plan,
    });
    expect(res.success).toBe(true);
    expect(db_().sessions).toEqual([
      { id: 'sess-plan', user_id: 'user-1', started_at: START, note: null, split_day: 2, plan },
    ]);
    // No second update: the plan cannot die on its own write.
    expect(db_().writes).toEqual(['sessions.upsert']);
  });

  it('startSession refuses a guest (UNAUTHORIZED) and writes nothing', async () => {
    installFakeClient(null);
    const res = await workoutRepository.startSession({
      id: 'sess-1',
      startedAt: START,
      splitDay: 2,
    });
    expect(res.success).toBe(false);
    expect(!res.success && res.error.code).toBe('UNAUTHORIZED');
    expect(db_().writes).toEqual([]);
  });

  it('create on a session whose row already exists does not fail: the upsert on id is taken, the duplicate ignored, the header kept up to date', async () => {
    resetDb().sessions.push({
      id: 'sess-1',
      user_id: 'user-1',
      started_at: START,
      note: null,
      split_day: 2,
      ended_at: null,
    });
    const res = await workoutRepository.create(saveDto({ id: 'sess-1' }));
    expect(res.success).toBe(true);
    expect(res.success && res.data.id).toBe('sess-1');
    // One session, not two; the save's note reached the existing row.
    expect(db_().sessions).toHaveLength(1);
    expect(db_().sessions[0]).toMatchObject({ id: 'sess-1', note: 'felt good' });
    // The path: an upsert (never a plain insert) then the header update.
    expect(db_().writes).toContain('sessions.upsert');
    expect(db_().writes).not.toContain('sessions.insert');
    expect(db_().writes).toContain('sessions.update');
    // The lifts went under THAT session, as the owner's own rows.
    expect(db_().lifts).toHaveLength(1);
    expect(db_().lifts[0]).toMatchObject({ session_id: 'sess-1', position: 1 });
    expect(db_().lifts[0].logged_by ?? null).toBeNull();
    expect(db_().sets).toHaveLength(1);
  });

  it('create without an id saves exactly as before: a plain insert, the database generating the id', async () => {
    const res = await workoutRepository.create(saveDto());
    expect(res.success).toBe(true);
    expect(db_().writes).toContain('sessions.insert');
    expect(db_().writes).not.toContain('sessions.upsert');
    expect(db_().sessions).toHaveLength(1);
    expect(db_().sessions[0].id).toBe(res.success ? res.data.id : 'no-id');
  });

  it('create into a server-started session that fails downstream removes only what the save landed, never the session', async () => {
    resetDb().sessions.push({
      id: 'sess-1',
      user_id: 'user-1',
      started_at: START,
      note: null,
      split_day: 2,
      ended_at: null,
    });
    // The sets insert under the lift fails.
    failNextWrite('logged_sets', 'insert', '08006');
    const res = await workoutRepository.create(saveDto({ id: 'sess-1' }));
    expect(res.success).toBe(false);
    // The session stays (the partner may have typed into it); the
    // lift this call inserted is gone.
    expect(db_().sessions).toHaveLength(1);
    expect(db_().lifts).toHaveLength(0);
    expect(db_().writes).toContain('logged_exercises.delete');
    expect(db_().writes).not.toContain('sessions.delete');
  });

  it('endSession writes ended_at once: a second end changes nothing', async () => {
    resetDb().sessions.push({
      id: 'sess-1',
      user_id: 'user-1',
      started_at: START,
      note: null,
      split_day: 2,
      ended_at: null,
    });
    const first = await workoutRepository.endSession('sess-1');
    expect(first.success).toBe(true);
    const endedAt = db_().sessions[0].ended_at;
    expect(typeof endedAt).toBe('string');
    expect(Date.parse(endedAt as string)).not.toBeNaN();
    expect(db_().writes).toEqual(['sessions.update']);

    const second = await workoutRepository.endSession('sess-1');
    expect(second.success).toBe(true);
    expect(db_().sessions[0].ended_at).toBe(endedAt);
  });

  it('endSession of a row the policy hides (another lifter\'s session) writes nothing to it', async () => {
    resetDb().sessions.push({
      id: 'sess-other',
      user_id: 'user-2',
      started_at: START,
      note: null,
      split_day: null,
      ended_at: null,
    });
    // RLS filters the other lifter's row out of the update: nothing
    // matches. The end is a no-op for a row the policy hides - the
    // owner's own flow can only end its own row.
    const res = await workoutRepository.endSession('sess-other');
    expect(res.success).toBe(true);
    expect(db_().sessions[0].ended_at).toBeNull();
    expect(db_().sessions[0].user_id).toBe('user-2');
  });

  it('getRunningSession returns the latest session with ended_at null started within the running window, and nothing when every open row is older or ended', async () => {
    // The clock sits at the fixture's "now"; the 16-hour window is measured from it.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-05-03T18:00:00.000Z'));
    try {
    const db = resetDb();
    db.sessions.push(
      // Open since before `ended_at` existed: history, never "running".
      { id: 's-stale', user_id: 'user-2', started_at: '2027-05-02T01:00:00.000Z', note: null, split_day: 1, ended_at: null },
      { id: 's-run', user_id: 'user-2', started_at: '2027-05-03T03:00:00.000Z', note: null, split_day: 2, ended_at: null },
      { id: 's-new-ended', user_id: 'user-2', started_at: '2027-05-03T10:00:00.000Z', note: null, split_day: 3, ended_at: '2027-05-03T11:00:00.000Z' },
      { id: 's-mine', user_id: 'user-1', started_at: '2027-05-03T09:00:00.000Z', note: null, split_day: 1, ended_at: null },
    );
    db.lifts.push({ id: 'le-1', session_id: 's-run', exercise_id: 'ex-lat', position: 1, tags: [], setup_label: null, load_basis: 'total', load_unit: 'kg', each_side: null, logged_by: null, note: null, rating: 'right' });
    db.sets.push({ id: 'set-1', logged_exercise_id: 'le-1', position: 1, reps: 10, weight: 50, note: null });

    const res = await workoutRepository.getRunningSession('user-2');
    expect(res.success).toBe(true);
    expect(res.success && res.data?.id).toBe('s-run');
    expect(res.success && res.data?.exercises).toEqual([
      expect.objectContaining({
        id: 'le-1',
        exerciseName: 'Lat Pulldown',
        rating: 'right',
        loggedBy: null,
        sets: [expect.objectContaining({ id: 'set-1', reps: 10, weight: 50 })],
      }),
    ]);

    // End the running one: nothing is left running (the stale row never was).
    db.sessions[1].ended_at = '2027-05-03T11:00:00.000Z';
    const none = await workoutRepository.getRunningSession('user-2');
    expect(none.success && none.data).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('getUserFacts reads the partner\'s own row: display name and weight unit', async () => {
    const res = await workoutRepository.getUserFacts('user-2');
    expect(res).toEqual({ success: true, data: { displayName: 'Tina', weightUnit: 'kg' } });
    resetDb().users[0].weight_unit = 'lb';
    const lb = await workoutRepository.getUserFacts('user-2');
    expect(lb.success && lb.data.weightUnit).toBe('lb');
  });

  it('appendLifts with the partner flag writes logged_by as the caller and the sets under the lift; without the flag writes null', async () => {
    const db = resetDb();
    db.sessions.push({ id: 'sess-1', user_id: 'user-2', started_at: START, note: null, split_day: 2, ended_at: null });
    db.lifts.push({ id: 'le-owner', session_id: 'sess-1', exercise_id: 'ex-lat', position: 1, tags: [], setup_label: 'underhand, lat bar', load_basis: 'total', load_unit: 'kg', each_side: null, logged_by: null, note: null, rating: null });

    const lift = {
      exerciseName: 'Lat Pulldown',
      position: 1,
      setupLabel: 'underhand, lat bar',
      loadBasis: 'per-side' as const,
      loadUnit: 'lb' as const,
      eachSide: false,
      sets: [
        { reps: 10, weight: 20, note: 'first' },
        { reps: 8, weight: 20 },
      ],
    };

    const asPartner = await workoutRepository.appendLifts('sess-1', [lift], true);
    expect(asPartner.success).toBe(true);
    const created = asPartner.success ? asPartner.data[0] : null;
    expect(created?.id).toBeTruthy();
    expect(created?.exerciseName).toBe('Lat Pulldown');
    expect(created?.sets.map((s) => s.reps)).toEqual([10, 8]);
    expect(db.lifts).toHaveLength(2);
    expect(db.lifts[1]).toMatchObject({
      id: created?.id,
      session_id: 'sess-1',
      exercise_id: 'ex-lat',
      // The position continues after the session's last lift.
      position: 2,
      logged_by: 'user-1',
      setup_label: 'underhand, lat bar',
      load_basis: 'per-side',
      load_unit: 'lb',
      each_side: false,
    });
    expect(db.sets.map((s) => [s.logged_exercise_id, s.position, s.reps, s.weight])).toEqual([
      [created?.id, 1, 10, 20],
      [created?.id, 2, 8, 20],
    ]);

    const asOwner = await workoutRepository.appendLifts('sess-1', [{ ...lift, sets: [{ reps: 12, weight: 15 }] }], false);
    expect(asOwner.success).toBe(true);
    expect(db.lifts).toHaveLength(3);
    expect(db.lifts[2].logged_by).toBeNull();
    expect(db.lifts[2].position).toBe(3);
  });

  it('findPartnerLift finds the latest lift the CALLER typed for the movement and setup - never the owner\'s block', async () => {
    const db = resetDb();
    db.lifts.push(
      { id: 'le-owner', session_id: 'sess-1', exercise_id: 'ex-lat', position: 1, tags: [], setup_label: 'underhand, lat bar', load_basis: 'total', load_unit: 'kg', each_side: null, logged_by: null, note: null, rating: null },
      { id: 'le-mine', session_id: 'sess-1', exercise_id: 'ex-lat', position: 2, tags: [], setup_label: 'underhand, lat bar', load_basis: 'total', load_unit: 'lb', each_side: null, logged_by: 'user-1', note: null, rating: null },
    );
    db.sets.push({ id: 'set-1', logged_exercise_id: 'le-mine', position: 1, reps: 10, weight: 20, note: null });

    const res = await workoutRepository.findPartnerLift('sess-1', 'lat pulldown', 'underhand, lat bar');
    expect(res.success).toBe(true);
    expect(res.success && res.data?.id).toBe('le-mine');
    expect(res.success && res.data?.loggedBy).toBe('user-1');
    expect(res.success && res.data?.sets).toHaveLength(1);

    // Another setup, or the plain setup: nothing of the caller's there.
    const other = await workoutRepository.findPartnerLift('sess-1', 'Lat Pulldown', 'straight bar');
    expect(other.success && other.data).toBeNull();
    const plain = await workoutRepository.findPartnerLift('sess-1', 'Lat Pulldown', null);
    expect(plain.success && plain.data).toBeNull();
  });

  it('updateLiftFields writes only the keys present, and reports a row the policy refuses instead of dropping it', async () => {
    const db = resetDb();
    db.lifts.push({ id: 'le-mine', session_id: 'sess-1', exercise_id: 'ex-lat', position: 1, tags: [], setup_label: null, load_basis: null, load_unit: null, each_side: null, logged_by: 'user-1', note: null, rating: null });

    const fields: LoggedExerciseFields = { rating: 'heavy', note: 'grip slipped', loadUnit: 'kg', eachSide: true };
    const res = await workoutRepository.updateLiftFields('le-mine', fields);
    expect(res.success).toBe(true);
    expect(db.lifts[0]).toMatchObject({ rating: 'heavy', note: 'grip slipped', load_unit: 'kg', each_side: true });
    // setup_label / load_basis / tags untouched.
    expect(db.lifts[0].setup_label).toBeNull();
    expect(db.lifts[0].load_basis).toBeNull();

    // Nothing given: nothing written.
    db.writes.length = 0;
    const empty = await workoutRepository.updateLiftFields('le-mine', {});
    expect(empty.success).toBe(true);
    expect(db.writes).toEqual([]);

    // An unknown or refused id: the update matches nothing and the
    // repository answers NOT_FOUND - never a silent drop.
    const refused = await workoutRepository.updateLiftFields('le-gone', { rating: 'light' });
    expect(refused.success).toBe(false);
    expect(!refused.success && refused.error.code).toBe('NOT_FOUND');
  });
});
