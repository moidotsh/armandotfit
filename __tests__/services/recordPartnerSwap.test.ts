// __tests__/services/recordPartnerSwap.test.ts
// Q13 (owner, 2026-12-23): a swap made while training together is one
// tagged row in the partner's running session (no sets), written once;
// the tag reads back as the old lift's name.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkoutService, partnerSwapsToday } from '../../services/workoutService';
import { sessionSaveQueue } from '../../services/sessionSaveQueue';
import { useNetworkStore } from '../../stores/networkStore';
import {
  db_,
  installFakeClient,
  resetDb,
} from '../supabase/fakeTrainingTogetherClient';

const SESSION = 'sess-tina';
const SWAP = {
  position: 2,
  fromName: 'Cable Crunches',
  toName: 'Floor Crunches',
  setupLabel: 'rope',
  loadBasis: 'total' as const,
  loadUnit: 'lb' as const,
  eachSide: false,
};

describe('WorkoutService.recordPartnerSwap (Q13)', () => {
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

  it('writes one row for the new lift at the station, tagged with the old lift, logged by the caller, with no sets', async () => {
    const res = await WorkoutService.recordPartnerSwap(SESSION, SWAP);
    expect(res).toEqual({ success: true, data: expect.any(String) });
    expect(db_().lifts).toHaveLength(1);
    expect(db_().lifts[0]).toMatchObject({
      session_id: SESSION,
      position: 2,
      tags: ['swapped:cable crunches'],
      setup_label: 'rope',
      load_basis: 'total',
      load_unit: 'lb',
      each_side: false,
      logged_by: 'user-1',
    });
    expect(db_().sets).toEqual([]);
  });

  it('skips the duplicate: the same position, tag and new lift already in the session writes nothing', async () => {
    db_().exercises.push({ id: 'ex-floor-crunches', name: 'Floor Crunches', user_id: null });
    const first = await WorkoutService.recordPartnerSwap(SESSION, SWAP);
    const second = await WorkoutService.recordPartnerSwap(SESSION, SWAP);
    expect(second).toEqual({ success: true, data: null });
    expect(db_().lifts).toHaveLength(1);
    // The old lift's name is read back from the row the first write made.
    const session = await WorkoutService.getSessionDetail(SESSION);
    expect(partnerSwapsToday(session.success ? session.data : null)).toEqual([
      { rowId: expect.any(String), position: 2, fromName: 'cable crunches', toName: 'Floor Crunches' },
    ]);
  });

  it('a different new lift at the same position is another swap, and plain rows are not swaps', async () => {
    db_().exercises.push({ id: 'ex-incline-fly', name: 'Incline Dumbbell Fly', user_id: null });
    await WorkoutService.recordPartnerSwap(SESSION, SWAP);
    await WorkoutService.recordPartnerSwap(SESSION, { ...SWAP, fromName: 'Machine Chest Fly', toName: 'Incline Dumbbell Fly' });
    expect(db_().lifts).toHaveLength(2);
    expect(partnerSwapsToday(null)).toEqual([]);
  });
});
