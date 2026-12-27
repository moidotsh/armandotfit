// __tests__/services/deleteSessionSet.test.ts
// TRAIN TOGETHER (owner report 2026-12-27): taking a set back off a
// running session. The service deletes the logged set, renumbers its
// siblings, drops the lift row when that set was the only one (a lift
// the partner's single set created must not stand empty), pings the
// session's watchers over Broadcast (`at-live:<sessionId>`), and reports
// a refusal without pinging.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkoutService } from '../../services/workoutService';
import { supabase } from '../../utils/supabase/client';
import {
  db_,
  failNextWrite,
  installFakeClient,
  resetDb,
} from '../supabase/fakeTrainingTogetherClient';
import { useNetworkStore } from '../../stores/networkStore';

const SESSION = 'sess-tina';
const LIFT = 'le-partner';

function seedLift(setIds: string[]): void {
  db_().sessions.push({
    id: SESSION,
    user_id: 'user-2',
    started_at: '2026-12-27T10:00:00.000Z',
    note: null,
    split_day: 1,
    ended_at: null,
  });
  db_().lifts.push({
    id: LIFT,
    session_id: SESSION,
    exercise_id: 'ex-lat',
    position: 1,
    tags: [],
    setup_label: null,
    load_basis: 'total',
    load_unit: 'kg',
    each_side: null,
    note: null,
    rating: null,
    logged_by: 'user-1',
  });
  setIds.forEach((id, i) => {
    db_().sets.push({
      id,
      logged_exercise_id: LIFT,
      position: i + 1,
      reps: 10,
      weight: 61.5,
      note: null,
    });
  });
}

describe('WorkoutService.deleteSessionSet (2026-12-27)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetDb();
    installFakeClient('user-1');
    useNetworkStore.getState().setOnline();
    // The Realtime channel mock of the test client has no send: the ping
    // is observed through the channel the ping asks for.
    vi.spyOn(supabase, 'channel').mockReturnValue({
      on: vi.fn(() => ({ subscribe: vi.fn() })),
    } as never);
    // The test client's channel is a shared vi.fn whose history outlives
    // one test: start each case from an empty call list.
    (supabase.channel as unknown as { mockClear: () => void }).mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deletes the set, renumbers the sibling left behind, keeps the lift, and pings her session', async () => {
    seedLift(['set-1', 'set-2']);
    const res = await WorkoutService.deleteSessionSet('set-1', SESSION);
    expect(res).toEqual({ success: true, data: undefined });
    expect(db_().sets.map((s) => [s.id, s.position])).toEqual([['set-2', 1]]);
    expect(db_().lifts).toHaveLength(1);
    expect(supabase.channel).toHaveBeenCalledWith('at-live:sess-tina', expect.anything());
  });

  it('drops the lift row when the deleted set was its only one (no empty station left behind)', async () => {
    seedLift(['set-1']);
    const res = await WorkoutService.deleteSessionSet('set-1', SESSION);
    expect(res).toEqual({ success: true, data: undefined });
    expect(db_().sets).toEqual([]);
    expect(db_().lifts).toEqual([]);
  });

  it('reports a refused delete (the policy) without pinging the session', async () => {
    seedLift(['set-1']);
    failNextWrite('logged_sets', 'delete', '42501');
    const res = await WorkoutService.deleteSessionSet('set-1', SESSION);
    expect(res.success).toBe(false);
    expect(db_().sets).toHaveLength(1);
    expect(db_().lifts).toHaveLength(1);
    expect(supabase.channel).not.toHaveBeenCalled();
  });
});
