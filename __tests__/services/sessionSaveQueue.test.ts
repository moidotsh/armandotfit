// __tests__/services/sessionSaveQueue.test.ts
// D4's concrete queue: enqueue dedup, FIFO flush, stop-on-failure,
// persistence across reload, and the concurrency guard. WorkoutService
// is spied (not vi.mock'd — T2) because the queue's contract is with
// the service's RESULT shape, not its transport.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkoutService } from '../../services/workoutService';
import {
  sessionSaveQueue,
  type PendingSessionSave,
} from '../../services/sessionSaveQueue';
import type { LogSessionDTO, SessionWithDetails } from '../../shared/types';
import { useNetworkStore } from '../../stores/networkStore';
import {
  db_,
  failNextWrite,
  installFakeClient,
  resetDb,
} from '../supabase/fakeTrainingTogetherClient';
import {
  ok,
  err,
  RepositoryErrorCode,
  type RepositoryResult,
} from '../../utils/supabase/repositories';

const dto = (startedAt: string): LogSessionDTO => ({
  startedAt,
  splitDay: 1,
  note: null,
  exercises: [
    { exerciseName: 'Squat', position: 1, tags: [], sets: [{ reps: 5, weight: 100 }] },
  ],
});

const okResult = (d: LogSessionDTO) =>
  ok({ id: d.startedAt, userId: 'u', startedAt: d.startedAt, note: null, splitDay: 1, exercises: [] }) as RepositoryResult<SessionWithDetails>;

describe('sessionSaveQueue', () => {
  beforeEach(() => {
    window.localStorage.clear();
    sessionSaveQueue.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sessionSaveQueue.reset();
  });

  it('enqueues FIFO and dedups by the stable session id', () => {
    expect(sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'))).toBe(true);
    expect(sessionSaveQueue.enqueue(dto('2027-01-01T11:00:00Z'))).toBe(true);
    expect(sessionSaveQueue.count()).toBe(2);
    // Same startedAt — already queued, no double save.
    expect(sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'))).toBe(false);
    expect(sessionSaveQueue.count()).toBe(2);
    const ids = sessionSaveQueue.saves().map((i: PendingSessionSave) => i.id);
    expect(ids).toEqual(['2027-01-01T10:00:00Z', '2027-01-01T11:00:00Z']);
  });

  it('flush lands every queued session oldest-first and empties the queue', async () => {
    const spy = vi
      .spyOn(WorkoutService, 'logSession')
      .mockImplementation(async (d: LogSessionDTO) => okResult(d));
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));
    sessionSaveQueue.enqueue(dto('2027-01-01T11:00:00Z'));

    const result = await sessionSaveQueue.flush();

    expect(result).toEqual({ synced: 2, remaining: 0, stoppedOnError: false, droppedPartnerSets: 0 });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0][0].startedAt).toBe('2027-01-01T10:00:00Z');
    expect(sessionSaveQueue.count()).toBe(0);
  });

  it('stops at the first failure, keeping the failed item and the rest', async () => {
    const spy = vi
      .spyOn(WorkoutService, 'logSession')
      .mockImplementation(async (d: LogSessionDTO) =>
        d.startedAt === '2027-01-01T10:00:00Z'
          ? (err('network gone', RepositoryErrorCode.NETWORK_ERROR) as RepositoryResult<SessionWithDetails>)
          : okResult(d),
      );
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));
    sessionSaveQueue.enqueue(dto('2027-01-01T11:00:00Z'));

    const result = await sessionSaveQueue.flush();

    expect(result).toEqual({ synced: 0, remaining: 2, stoppedOnError: true, droppedPartnerSets: 0 });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(sessionSaveQueue.count()).toBe(2);

    // Recovery: the next flush retries the failed head first.
    spy.mockRestore();
    const spy2 = vi
      .spyOn(WorkoutService, 'logSession')
      .mockImplementation(async (d: LogSessionDTO) => okResult(d));
    const second = await sessionSaveQueue.flush();
    expect(second).toEqual({ synced: 2, remaining: 0, stoppedOnError: false, droppedPartnerSets: 0 });
    expect(spy2.mock.calls[0][0].startedAt).toBe('2027-01-01T10:00:00Z');
  });

  it('Q25: drops a partner set refused for good (UNAUTHORIZED) and lands my save behind it', async () => {
    const partnerSet = {
      exerciseName: 'Lat Pulldown',
    } as Parameters<typeof WorkoutService.logSetForPartner>[1];
    vi.spyOn(WorkoutService, 'logSetForPartner').mockResolvedValue(
      err('policy refused', RepositoryErrorCode.UNAUTHORIZED) as never,
    );
    vi.spyOn(WorkoutService, 'logSession').mockImplementation(async (d: LogSessionDTO) => okResult(d));
    sessionSaveQueue.enqueuePartnerSet({ sessionId: 's', exercise: partnerSet, setup: {} as never, set: { weight: 1, reps: 1 } });
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));

    const result = await sessionSaveQueue.flush();

    expect(result).toEqual({ synced: 1, remaining: 0, stoppedOnError: false, droppedPartnerSets: 1 });
    expect(sessionSaveQueue.count()).toBe(0);
  });

  it('Q25: keeps a partner set refused with NETWORK_ERROR queued and stops there', async () => {
    const partnerSet = { exerciseName: 'Lat Pulldown' } as Parameters<typeof WorkoutService.logSetForPartner>[1];
    vi.spyOn(WorkoutService, 'logSetForPartner').mockResolvedValue(
      err('network gone', RepositoryErrorCode.NETWORK_ERROR) as never,
    );
    sessionSaveQueue.enqueuePartnerSet({ sessionId: 's', exercise: partnerSet, setup: {} as never, set: { weight: 1, reps: 1 } });
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));

    const result = await sessionSaveQueue.flush();

    expect(result).toEqual({ synced: 0, remaining: 2, stoppedOnError: true, droppedPartnerSets: 0 });
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['partner-set', 'save']);
  });

  it('Q25: my own save refused non-retryably still stops the flush', async () => {
    vi.spyOn(WorkoutService, 'logSession').mockResolvedValue(
      err('policy refused', RepositoryErrorCode.UNAUTHORIZED) as RepositoryResult<SessionWithDetails>,
    );
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));
    sessionSaveQueue.enqueue(dto('2027-01-01T11:00:00Z'));

    const result = await sessionSaveQueue.flush();

    expect(result).toEqual({ synced: 0, remaining: 2, stoppedOnError: true, droppedPartnerSets: 0 });
  });

  it('persists the queue across a reload', async () => {
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));
    await Promise.resolve();
    const raw = window.localStorage.getItem('armandotfit:session-save-queue');
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw as string) as PendingSessionSave[];
    expect(parsed).toHaveLength(1);
    expect(parsed[0].dto.startedAt).toBe('2027-01-01T10:00:00Z');
  });

  it('guards against concurrent flushes', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(WorkoutService, 'logSession').mockImplementation(
      async (d: LogSessionDTO) => {
        await gate;
        return okResult(d);
      },
    );
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));

    const first = sessionSaveQueue.flush();
    const second = await sessionSaveQueue.flush();
    expect(second).toEqual({ synced: 0, remaining: 1, stoppedOnError: false, droppedPartnerSets: 0 });

    release();
    const firstResult = await first;
    expect(firstResult).toEqual({ synced: 1, remaining: 0, stoppedOnError: false, droppedPartnerSets: 0 });
  });
});

// ── d22: the queued saves follow a load-basis change ───────────────────
describe('sessionSaveQueue — d22 load basis', () => {
  beforeEach(() => {
    window.localStorage.clear();
    sessionSaveQueue.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sessionSaveQueue.reset();
  });

  const bssDto = (startedAt: string, basis: 'total' | 'per-side'): LogSessionDTO => ({
    startedAt,
    splitDay: 1,
    note: null,
    exercises: [
      { exerciseName: 'Bulgarian Split Squat', position: 1, setupLabel: null, loadBasis: basis, sets: [{ reps: 10, weight: 27.2155 }, { reps: 10, weight: 27.2155 }] },
      { exerciseName: 'Lat Pulldown', position: 2, setupLabel: null, loadBasis: 'per-side', sets: [{ reps: 10, weight: 20 }] },
    ],
  });

  it('rebaseQueuedSetupsLoadBasis moves only the matching per-side entries, persists, and restoreQueuedSetupsLoadBasis puts them back exactly', async () => {
    sessionSaveQueue.enqueue(bssDto('2027-01-01T10:00:00Z', 'per-side'));
    sessionSaveQueue.enqueue(bssDto('2027-01-01T11:00:00Z', 'total'));

    const moved = sessionSaveQueue.rebaseQueuedSetupsLoadBasis('Bulgarian Split Squat', null, 'halve-numbers');
    expect(moved).toEqual([
      {
        payloadId: '2027-01-01T10:00:00Z',
        position: 1,
        previousBasis: 'per-side',
        sets: [
          { index: 0, previousWeight: 27.2155 },
          { index: 1, previousWeight: 27.2155 },
        ],
      },
    ]);
    const [first, second] = sessionSaveQueue.saves().map((i: PendingSessionSave) => i.dto);
    expect(first.exercises[0].sets.map((s) => s.weight)).toEqual([13.61, 13.61]);
    expect(first.exercises[0].loadBasis).toBe('per-side');
    expect(first.exercises[1].exerciseName).toBe('Lat Pulldown');
    expect(first.exercises[1].loadBasis).toBe('per-side');
    expect(first.exercises[1].sets[0].weight).toBe(20);
    expect(second.exercises[0].sets[0].weight).toBe(27.2155);
    await Promise.resolve();
    expect(window.localStorage.getItem('armandotfit:session-save-queue')).toContain('13.61');

    const restored = sessionSaveQueue.restoreQueuedSetupsLoadBasis(moved);
    expect(restored).toEqual(moved);
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].sets.map((s) => s.weight)).toEqual([27.2155, 27.2155]);
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].loadBasis).toBe('per-side');

    // read-as-total flips the basis and keeps the weights.
    const read = sessionSaveQueue.rebaseQueuedSetupsLoadBasis('bulgarian split squat', null, 'read-as-total');
    expect(read[0].sets).toEqual([]);
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].loadBasis).toBe('total');
    expect(sessionSaveQueue.saves()[0].dto.exercises[0].sets[0].weight).toBe(27.2155);
  });

  it('a payload that flushed before the restore is skipped without error; nothing matching moves nothing', () => {
    sessionSaveQueue.enqueue(bssDto('2027-01-01T10:00:00Z', 'per-side'));
    const moved = sessionSaveQueue.rebaseQueuedSetupsLoadBasis('Bulgarian Split Squat', null, 'read-as-total');
    sessionSaveQueue.removeFromQueue('2027-01-01T10:00:00Z');
    expect(sessionSaveQueue.restoreQueuedSetupsLoadBasis(moved)).toEqual([]);

    sessionSaveQueue.enqueue(bssDto('2027-01-01T11:00:00Z', 'per-side'));
    expect(sessionSaveQueue.rebaseQueuedSetupsLoadBasis('Dumbbell Lunge', null, 'read-as-total')).toEqual([]);
    expect(sessionSaveQueue.rebaseQueuedSetupsLoadBasis('Bulgarian Split Squat', 'other setup', 'halve-numbers')).toEqual([]);
    expect(sessionSaveQueue.restoreQueuedSetupsLoadBasis([])).toEqual([]);
  });

  it('removePartnerSet drops one queued partner set by its entry id and leaves the others (2026-12-27)', () => {
    const args = {
      sessionId: 'sess-tina',
      exercise: { exerciseName: 'Lat Pulldown' },
      setup: { setupLabel: null, loadBasis: 'total' as const, loadUnit: 'kg' as const, eachSide: false },
      set: { weight: 61.5, reps: 10 },
    };
    sessionSaveQueue.enqueuePartnerSet(args);
    sessionSaveQueue.enqueuePartnerSet({ ...args, set: { weight: 61.5, reps: 8 } });
    const [first, second] = sessionSaveQueue.getAll();
    expect(first.kind).toBe('partner-set');
    expect(sessionSaveQueue.removePartnerSet(first.id)).toBe(true);
    expect(sessionSaveQueue.getAll().map((i) => i.id)).toEqual([second.id]);
    expect(sessionSaveQueue.removePartnerSet('no-such-entry')).toBe(false);
    expect(sessionSaveQueue.getAll().map((i) => i.id)).toEqual([second.id]);
  });
});

// Owner, 2026-12-28: a Both of us swap the wire did not take rides the
// same queue - it lands as one tagged row in her session, her ended
// session drops it, the wire keeps it, anything else stops on it.
describe('sessionSaveQueue - a Both of us swap', () => {
  const SWAP = {
    position: 1,
    fromName: 'Lat Pulldown',
    toName: 'Flat Barbell Bench Press',
    setupLabel: null,
    loadBasis: 'total' as const,
    loadUnit: 'kg' as const,
    eachSide: null,
  };
  const TinaRow = {
    id: 'sess-tina',
    user_id: 'user-2',
    started_at: '2027-05-03T10:00:00.000Z',
    note: null,
    split_day: 2,
    ended_at: null,
  };

  beforeEach(() => {
    window.localStorage.clear();
    sessionSaveQueue.reset();
    resetDb().sessions.push(TinaRow);
    installFakeClient('user-1');
    useNetworkStore.getState().setOnline();
    vi.spyOn(WorkoutService, 'logSession').mockImplementation(async (d: LogSessionDTO) => okResult(d));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sessionSaveQueue.reset();
  });

  it('lands through the fake client as one tagged row in her session, silently in the synced count; my save behind it lands', async () => {
    sessionSaveQueue.enqueuePartnerSwap('sess-tina', SWAP);
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));

    const result = await sessionSaveQueue.flush();

    expect(result).toEqual({ synced: 1, remaining: 0, stoppedOnError: false, droppedPartnerSets: 0 });
    expect(db_().lifts).toHaveLength(1);
    expect(db_().lifts[0]).toMatchObject({
      session_id: 'sess-tina',
      position: 1,
      tags: ['swapped:lat pulldown'],
      logged_by: 'user-1',
    });
    expect(sessionSaveQueue.count()).toBe(0);
  });

  it('a 42501 (her session ended) drops it without a stop: the save behind it lands', async () => {
    failNextWrite('logged_exercises', 'insert', '42501');
    sessionSaveQueue.enqueuePartnerSwap('sess-tina', SWAP);
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));

    const result = await sessionSaveQueue.flush();

    expect(result).toEqual({ synced: 1, remaining: 0, stoppedOnError: false, droppedPartnerSets: 1 });
    expect(db_().lifts).toEqual([]);
    expect(sessionSaveQueue.count()).toBe(0);
  });

  it('a network error keeps it queued and stops the flush there; any other refusal stops on it too', async () => {
    const swapSpy = vi
      .spyOn(WorkoutService, 'recordPartnerSwap')
      .mockResolvedValue(err('network gone', RepositoryErrorCode.NETWORK_ERROR) as never);
    sessionSaveQueue.enqueuePartnerSwap('sess-tina', SWAP);
    sessionSaveQueue.enqueue(dto('2027-01-01T10:00:00Z'));

    expect(await sessionSaveQueue.flush()).toEqual({
      synced: 0,
      remaining: 2,
      stoppedOnError: true,
      droppedPartnerSets: 0,
    });
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['partner-swap', 'save']);

    swapSpy.mockResolvedValue(err('refused', RepositoryErrorCode.CONFLICT) as never);
    expect(await sessionSaveQueue.flush()).toEqual({
      synced: 0,
      remaining: 2,
      stoppedOnError: true,
      droppedPartnerSets: 0,
    });
    expect(sessionSaveQueue.getAll().map((i) => i.kind)).toEqual(['partner-swap', 'save']);
  });
});
