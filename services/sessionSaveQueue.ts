// services/sessionSaveQueue.ts
// D4 made concrete for the one mutation that must survive network
// drops: the completed-session save. FINISH while offline enqueues
// the LogSessionDTO here and resets the draft (the stable per-session
// id makes double-enqueue a no-op; the only save paths are the
// online mutation and this queue, never both for the same session —
// the offline branch of Floor's handleSave never calls the mutation).
// Reconnect and boot flush in order; every success lands the session
// server-side and the caller invalidates the computed-at-read
// surfaces. Kept sessions stay queued across reloads (BaseQueueService
// persists to storage) — a mid-flight network death at FINISH retries
// on the next flush; a permanently-failing item (e.g. expired auth)
// stops the flush and waits for the condition to clear.
//
// TRAIN TOGETHER (P1, owner decision 2026-12-22): the same queue, in
// the same order, carries a session's start (written at Start Workout
// for a lifter with a linked partner), its end (written when that
// lifter finishes or discards) and a set the partner typed into the
// partner's running session. Order is the guarantee: a start lands
// before its save, an end after it, a partner's sets in the order she
// typed them.

import { BaseQueueService } from './base';
import {
  rebaseQueuedSessionLoadBasis,
  relabelQueuedSessionWithPositions,
  restoreQueuedSessionLoadBasis,
  restoreQueuedSessionPositions,
  type QueuedEntryPlace,
  type QueuedLoadBasisEntrySnapshot,
} from './setupContinuity';
import { WorkoutService, type PartnerSetLogArgs, type PartnerSwap } from './workoutService';
import { RepositoryErrorCode } from '../utils/supabase/repositories';
import { logger, type LogContext } from '../utils/logger';
import type { LogSessionDTO } from '../shared/types';
import type {
  LoadBasisChangeMode,
  RepositoryResult,
  SessionStartInput,
} from '../utils/supabase/repositories';

/** One completed session waiting for the network. */
export interface PendingSessionSave {
  kind: 'save';
  /** Stable per session — the dto's startedAt. Dedup key. */
  id: string;
  dto: LogSessionDTO;
  queuedAt: string;
}

/** TRAIN TOGETHER (P1): a session row to write at Start Workout. */
export interface PendingSessionStart {
  kind: 'start';
  /** `start:<session id>` - one entry per session. */
  id: string;
  input: SessionStartInput;
  queuedAt: string;
}

/** TRAIN TOGETHER (P1): the session's end to write. */
export interface PendingSessionEnd {
  kind: 'end';
  /** `end:<session id>` - one entry per session. */
  id: string;
  sessionId: string;
  queuedAt: string;
}

/** Q47c: the owner discarded a session while offline - delete the row
 *  when the network returns (never end it into history). */
export interface PendingSessionDiscard {
  kind: 'discard';
  /** `discard:<session id>` - one entry per session. */
  id: string;
  sessionId: string;
  queuedAt: string;
}

/** TRAIN TOGETHER (P1): a set the partner typed, to log in order. */
export interface PendingPartnerSet {
  kind: 'partner-set';
  id: string;
  args: PartnerSetLogArgs;
  queuedAt: string;
}

/** A Both of us swap the wire did not take: one tagged row waiting
 *  for her session (owner, 2026-12-28: it never vanishes silently). */
export interface PendingPartnerSwap {
  kind: 'partner-swap';
  id: string;
  partnerSessionId: string;
  swap: PartnerSwap;
  queuedAt: string;
}

export type PendingSessionItem =
  | PendingSessionSave
  | PendingSessionStart
  | PendingSessionEnd
  | PendingSessionDiscard
  | PendingPartnerSet
  | PendingPartnerSwap;

const startKey = (sessionId: string): string => `start:${sessionId}`;
const endKey = (sessionId: string): string => `end:${sessionId}`;
const discardKey = (sessionId: string): string => `discard:${sessionId}`;

/** A blob saved before the entry kinds existed is a session save. */
function normalizeItem(item: PendingSessionItem): PendingSessionItem {
  if ((item as { kind?: string }).kind) return item;
  return { ...item, kind: 'save' } as PendingSessionSave;
}

export interface FlushResult {
  /** Sessions landed server-side this flush. */
  synced: number;
  /** Sessions still queued after this flush. */
  remaining: number;
  /** True when the flush stopped on a failure (network/auth/etc). */
  stoppedOnError: boolean;
  /** Partner writes (a set, a swap) the database refused for good (her
   *  session ended) - dropped so the queue behind them still lands. */
  droppedPartnerSets: number;
}

class SessionSaveQueueService extends BaseQueueService<PendingSessionItem> {
  protected storageKey = 'armandotfit:session-save-queue';
  protected logContext: LogContext = 'offlineQueue';

  private flushing = false;

  /** Every pending entry, oldest first, each carrying its kind (a
   *  blob saved before the kinds existed reads as a session save). */
  getAll(): PendingSessionItem[] {
    return super.getAll().map(normalizeItem);
  }

  /** Only the completed sessions waiting here (the setup-continuity
   *  rewrites read and move these), oldest first. */
  saves(): PendingSessionSave[] {
    return this.getAll().filter(
      (item): item is PendingSessionSave => item.kind === 'save',
    );
  }

  /**
   * Enqueue a completed session. Returns false (and changes nothing)
   * when the session is already queued — idempotent by design.
   */
  enqueue(dto: LogSessionDTO): boolean {
    const id = dto.startedAt;
    if (this.hasItem(id)) return false;
    this.addToQueue({
      kind: 'save',
      id,
      dto,
      queuedAt: new Date().toISOString(),
    });
    logger.info(
      this.logContext,
      `Queued session save ${id} (${this.count()} pending)`,
    );
    return true;
  }

  /**
   * TRAIN TOGETHER (P1): queue a session's start. Returns false (and
   * changes nothing) when that session's start is already queued.
   */
  enqueueSessionStart(input: SessionStartInput): boolean {
    const id = startKey(input.id);
    if (this.hasItem(id)) return false;
    this.addToQueue({ kind: 'start', id, input, queuedAt: new Date().toISOString() });
    logger.info(this.logContext, `Queued session start ${input.id}`);
    return true;
  }

  /** True when that session's start is still waiting here. */
  hasSessionStart(sessionId: string): boolean {
    return this.hasItem(startKey(sessionId));
  }

  /**
   * Drop a queued start (a session discarded before its start
   * reached the server - nothing was written, nothing needs undoing).
   * Returns true when an entry was removed.
   */
  removeSessionStart(sessionId: string): boolean {
    return this.removeFromQueue(startKey(sessionId));
  }

  /**
   * TRAIN TOGETHER (P1): queue a session's end. Returns false (and
   * changes nothing) when that session's end is already queued.
   */
  enqueueSessionEnd(sessionId: string): boolean {
    const id = endKey(sessionId);
    if (this.hasItem(id)) return false;
    this.addToQueue({ kind: 'end', id, sessionId, queuedAt: new Date().toISOString() });
    logger.info(this.logContext, `Queued session end ${sessionId}`);
    return true;
  }

  /** Q47c: queue a discarded session's delete (offline discard). */
  enqueueSessionDiscard(sessionId: string): boolean {
    const id = discardKey(sessionId);
    if (this.hasItem(id)) return false;
    this.addToQueue({ kind: 'discard', id, sessionId, queuedAt: new Date().toISOString() });
    logger.info(this.logContext, `Queued session discard ${sessionId}`);
    return true;
  }

  /** TRAIN TOGETHER (P1): queue one set the partner typed - every set
   *  is its own write, retried in the order she typed them. */
  enqueuePartnerSet(args: PartnerSetLogArgs): void {
    const queuedAt = new Date().toISOString();
    this.addToQueue({
      kind: 'partner-set',
      id: `partner-set:${queuedAt}:${Math.random().toString(36).slice(2, 10)}`,
      args,
      queuedAt,
    });
    logger.info(this.logContext, `Queued a partner set for session ${args.sessionId}`);
  }

  /** Queue a Both of us swap the wire did not take - one tagged row
   *  in her session, landed when the network returns. */
  enqueuePartnerSwap(partnerSessionId: string, swap: PartnerSwap): void {
    const queuedAt = new Date().toISOString();
    this.addToQueue({
      kind: 'partner-swap',
      id: `partner-swap:${queuedAt}:${Math.random().toString(36).slice(2, 10)}`,
      partnerSessionId,
      swap,
      queuedAt,
    });
    logger.info(this.logContext, `Queued a partner swap for session ${partnerSessionId}`);
  }

  /** Drop one queued partner set (the partner's own X on a cell that is
   *  still waiting for the network: nothing reached the server, so
   *  nothing needs undoing). Returns true when an entry was removed. */
  removePartnerSet(entryId: string): boolean {
    return this.removeFromQueue(entryId);
  }

  /** Pending save count (reactive readers subscribe via onChange). */
  count(): number {
    return this.getAll().length;
  }

  /**
   * SETUP CONTINUITY (Run A / exact holders): every queued payload's
   * entries of one movement carrying the old setup label take the new
   * one so a save waiting for a connection never re-inserts the retired
   * setup. Returns the exact entry places (payloadId + position) that
   * moved so an UNDO restores only those entries.
   */
  relabelQueuedSetups(
    exerciseName: string,
    oldLabel: string | null,
    newLabel: string | null,
  ): QueuedEntryPlace[] {
    const moved: QueuedEntryPlace[] = [];
    let changed = false;
    for (const item of this.saves()) {
      const { dto: next, movedPositions } = relabelQueuedSessionWithPositions(
        item.dto,
        exerciseName,
        oldLabel,
        newLabel,
      );
      if (movedPositions.length > 0 && next !== item.dto) {
        this.queue = this.queue.map((q) => (q.id === item.id ? { ...q, dto: next } : q));
        for (const position of movedPositions) {
          moved.push({ payloadId: item.id, position });
        }
        changed = true;
      }
    }
    if (changed) {
      void this.persistQueue();
      this.notify();
    }
    return moved;
  }

  /**
   * Restore ONLY the queued entries identified by `places` back to
   * `label` (null = plain). Any payload that already flushed or entry
   * that no longer exists is skipped without error.
   */
  restoreQueuedSetups(
    places: ReadonlyArray<QueuedEntryPlace>,
    label: string | null,
  ): QueuedEntryPlace[] {
    if (places.length === 0) return [];
    const byPayload = new Map<string, number[]>();
    for (const place of places) {
      const list = byPayload.get(place.payloadId);
      if (list) list.push(place.position);
      else byPayload.set(place.payloadId, [place.position]);
    }
    const restored: QueuedEntryPlace[] = [];
    let changed = false;
    for (const item of this.saves()) {
      const positions = byPayload.get(item.id);
      if (!positions) continue;
      const { dto: next, restoredPositions } = restoreQueuedSessionPositions(
        item.dto,
        positions,
        label,
      );
      if (restoredPositions.length > 0 && next !== item.dto) {
        this.queue = this.queue.map((q) => (q.id === item.id ? { ...q, dto: next } : q));
        for (const position of restoredPositions) {
          restored.push({ payloadId: item.id, position });
        }
        changed = true;
      }
    }
    if (changed) {
      void this.persistQueue();
      this.notify();
    }
    return restored;
  }

  /**
   * LOAD BASIS (d22): every queued payload's entries of one movement
   * and label whose basis is per-side take the new reading (`total`
   * with the typed weights kept, or the weights halved), so a save
   * waiting for a connection never re-creates the misread history.
   * Returns the exact entry snapshots that moved (payloadId + position
   * + the previous values) so an UNDO restores only those.
   */
  rebaseQueuedSetupsLoadBasis(
    exerciseName: string,
    setupLabel: string | null,
    mode: LoadBasisChangeMode,
  ): QueuedLoadBasisEntrySnapshot[] {
    const moved: QueuedLoadBasisEntrySnapshot[] = [];
    let changed = false;
    for (const item of this.saves()) {
      const { dto: next, snapshot } = rebaseQueuedSessionLoadBasis(
        item.dto,
        exerciseName,
        setupLabel,
        mode,
      );
      if (snapshot.length > 0 && next !== item.dto) {
        this.queue = this.queue.map((q) => (q.id === item.id ? { ...q, dto: next } : q));
        for (const entry of snapshot) moved.push({ payloadId: item.id, ...entry });
        changed = true;
      }
    }
    if (changed) {
      void this.persistQueue();
      this.notify();
    }
    return moved;
  }

  /**
   * Restore ONLY the queued entries identified by `snapshot` (by
   * payload id + position) to the basis and set weights they carried.
   * Any payload that already flushed or entry that no longer exists is
   * skipped without error. Returns the entries restored.
   */
  restoreQueuedSetupsLoadBasis(
    snapshot: ReadonlyArray<QueuedLoadBasisEntrySnapshot>,
  ): QueuedLoadBasisEntrySnapshot[] {
    if (snapshot.length === 0) return [];
    const byPayload = new Map<string, QueuedLoadBasisEntrySnapshot[]>();
    for (const entry of snapshot) {
      const list = byPayload.get(entry.payloadId);
      if (list) list.push(entry);
      else byPayload.set(entry.payloadId, [entry]);
    }
    const restored: QueuedLoadBasisEntrySnapshot[] = [];
    let changed = false;
    for (const item of this.saves()) {
      const entries = byPayload.get(item.id);
      if (!entries) continue;
      const next = restoreQueuedSessionLoadBasis(item.dto, entries);
      if (next !== item.dto) {
        this.queue = this.queue.map((q) => (q.id === item.id ? { ...q, dto: next } : q));
        restored.push(...entries);
        changed = true;
      }
    }
    if (changed) {
      void this.persistQueue();
      this.notify();
    }
    return restored;
  }

  /**
   * Try to land every queued session, oldest first. Stops at the
   * first failure, keeping the failed item and everything behind it
   * for the next trigger (reconnect, boot, or the next enqueue).
   */
  async flush(): Promise<FlushResult> {
    if (this.flushing) {
      return { synced: 0, remaining: this.count(), stoppedOnError: false, droppedPartnerSets: 0 };
    }
    this.flushing = true;
    try {
      await this.ready();
      let synced = 0;
      let droppedPartnerSets = 0;
      for (;;) {
        const next = this.getAll()[0];
        if (!next) return { synced, remaining: 0, stoppedOnError: false, droppedPartnerSets };
        const res = await landEntry(next);
        if (!res.success && isDroppable(next, res)) {
          // A partner write the database refused for good never clears -
          // drop it or every save behind it waits forever.
          this.removeFromQueue(next.id);
          droppedPartnerSets += 1;
          logger.warn(
            this.logContext,
            `Dropped ${next.kind} ${next.id}: ${res.error.message}`,
          );
          continue;
        }
        if (!res.success) {
          logger.warn(
            this.logContext,
            `Flush stopped at ${next.id}: ${res.error.message}`,
          );
          return {
            synced,
            remaining: this.count(),
            stoppedOnError: true,
            droppedPartnerSets,
          };
        }
        this.removeFromQueue(next.id);
        // The count the sync toast reads: sessions saved. A start, an
        // end or a partner's set lands silently.
        if (next.kind === 'save') {
          synced += 1;
          logger.info(this.logContext, `Synced queued session ${next.id}`);
        }
      }
    } finally {
      this.flushing = false;
    }
  }
}

/** The same two names WorkoutService.isRetryable treats as worth a retry. */
const isRetryable = (res: { success: false; error: { code: RepositoryErrorCode } }): boolean =>
  res.error.code === RepositoryErrorCode.NETWORK_ERROR ||
  res.error.code === RepositoryErrorCode.UNKNOWN;

type FailedResult = { success: false; error: { code: RepositoryErrorCode; message: string } };

/** A refused partner write with nowhere to go: any partner set the
 *  database refused for good; a Both of us swap only when her session
 *  is gone or ended (42501, no row) - the wire and the unknown retry,
 *  anything else about a swap stops the flush. */
const isDroppable = (item: PendingSessionItem, res: FailedResult): boolean => {
  if (isRetryable(res)) return false;
  if (item.kind === 'partner-set') return true;
  return (
    item.kind === 'partner-swap' &&
    (res.error.code === RepositoryErrorCode.UNAUTHORIZED ||
      res.error.code === RepositoryErrorCode.NOT_FOUND)
  );
};

/** Land one queued entry through the service, in the queue's order. */
async function landEntry(
  item: PendingSessionItem,
): Promise<RepositoryResult<unknown>> {
  switch (item.kind) {
    case 'start':
      return WorkoutService.startSession(item.input);
    case 'end':
      return WorkoutService.endSession(item.sessionId);
    case 'discard':
      return WorkoutService.discardSession(item.sessionId);
    case 'partner-swap':
      return landPartnerSwap(item);
    case 'partner-set': {
      const a = item.args;
      return WorkoutService.logSetForPartner(
        a.sessionId,
        a.exercise,
        a.setup,
        a.set,
        a.rating ?? null,
        { queueOnFailure: false },
      );
    }
    default:
      return WorkoutService.logSession(item.dto);
  }
}

/** A queued Both of us swap: the same one-row write the Floor makes
 *  (idempotent - a landed row answers null). Her session gone or ended
 *  lands it as dropped (isDroppable, in the flush). */
async function landPartnerSwap(
  item: PendingPartnerSwap,
): Promise<RepositoryResult<unknown>> {
  return WorkoutService.recordPartnerSwap(item.partnerSessionId, item.swap);
}

export const sessionSaveQueue = new SessionSaveQueueService();
