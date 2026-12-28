// __tests__/services/rescaleHistorySets.test.ts
// The History Doctor's write (owner decision 2026-12-28): the ticked
// sets rescaled to given weights in one call, the applied list the
// undo restores from, and the loop's edges - a null weight, a failed
// write, four at a time in the given order.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkoutService } from '../../services/workoutService';
import { doubleWeightKg } from '../../services/setupContinuity';
import { workoutRepository } from '../../utils/supabase/repositories';
import { db_, failNextWrite, installFakeClient, resetDb } from '../supabase/fakeTrainingTogetherClient';
import { useNetworkStore } from '../../stores/networkStore';

/** The owner's first case, per hand typed as the total (kg). */
const WEIGHTS = [25, 27.5, 25];

const weights = () => db_().sets.map((set) => set.weight);
const updateWrites = () => db_().writes.filter((write) => write === 'logged_sets.update');

function seedSets(previous: number[]): void {
  previous.forEach((weight, i) => {
    db_().sets.push({ id: `set-${i + 1}`, logged_exercise_id: 'le-1', position: i + 1, reps: 8, weight, note: null });
  });
}

/** Every seeded set doubled, in seed order. */
const doubled = (previous: number[]) =>
  previous.map((previousWeight, i) => ({
    setId: `set-${i + 1}`,
    weight: doubleWeightKg(previousWeight),
    previousWeight,
  }));

describe('WorkoutService.rescaleHistorySets and restoreHistorySets (2026-12-28)', () => {
  beforeEach(() => {
    resetDb();
    installFakeClient('user-1');
    useNetworkStore.getState().setOnline();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('three sets doubled land the doubled weights; the applied list carries the previous ones', async () => {
    seedSets(WEIGHTS);
    const changes = doubled(WEIGHTS);
    const res = await WorkoutService.rescaleHistorySets(changes);
    expect(res).toEqual({ success: true, data: { applied: changes } });
    expect(weights()).toEqual([50, 55, 50]);
  });

  it('restore writes the previous weights back', async () => {
    seedSets(WEIGHTS);
    const res = await WorkoutService.rescaleHistorySets(doubled(WEIGHTS));
    if (!res.success) throw new Error(res.error.message);
    expect(weights()).toEqual([50, 55, 50]);

    const undone = await WorkoutService.restoreHistorySets(res.data.applied);
    expect(undone.success).toBe(true);
    expect(weights()).toEqual(WEIGHTS);
  });

  it('a null weight is skipped, never written', async () => {
    seedSets(WEIGHTS);
    const res = await WorkoutService.rescaleHistorySets([
      { setId: 'set-1', weight: 50, previousWeight: 25 },
      { setId: 'set-2', weight: null, previousWeight: 27.5 },
      { setId: 'set-3', weight: 50, previousWeight: 25 },
    ]);
    expect(res).toEqual({
      success: true,
      data: {
        applied: [
          { setId: 'set-1', weight: 50, previousWeight: 25 },
          { setId: 'set-3', weight: 50, previousWeight: 25 },
        ],
      },
    });
    expect(weights()).toEqual([50, 27.5, 50]);
    expect(updateWrites()).toHaveLength(2);
  });

  it('a failing write stops the loop and returns the applied list so far', async () => {
    seedSets([25, 27.5, 25, 26, 28, 26]);
    failNextWrite('logged_sets', 'update', '42501');
    const res = await WorkoutService.rescaleHistorySets(doubled([25, 27.5, 25, 26, 28, 26]));
    expect(res.success).toBe(false);
    if (res.success) return;
    expect(res.error.message).toContain('updateSet');
    // The first write failed; its three batch mates landed and are
    // reported in the given order; the second batch never fired.
    expect(res.applied.map((change) => change.setId)).toEqual(['set-2', 'set-3', 'set-4']);
    expect(weights()).toEqual([25, 55, 50, 52, 28, 26]);
    expect(updateWrites()).toHaveLength(4);
  });

  it('four at a time never reorders the applied list', async () => {
    const previous = Array.from({ length: 9 }, (_, i) => 20 + i * 2.5);
    seedSets(previous);
    // set-1 answers last in its batch; count how many writes are in
    // flight at once.
    const real = workoutRepository.updateSet.bind(workoutRepository);
    let inFlight = 0;
    let peak = 0;
    vi.spyOn(workoutRepository, 'updateSet').mockImplementation(async (setId, patch) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      try {
        const written = await real(setId, patch);
        if (setId === 'set-1') await new Promise((resolve) => setTimeout(resolve, 5));
        return written;
      } finally {
        inFlight -= 1;
      }
    });

    const res = await WorkoutService.rescaleHistorySets(doubled(previous));
    expect(peak).toBe(4);
    if (!res.success) throw new Error(res.error.message);
    expect(res.data.applied.map((change) => change.setId)).toEqual(
      previous.map((_, i) => `set-${i + 1}`),
    );
    expect(weights()).toEqual(previous.map(doubleWeightKg));
  });
});
