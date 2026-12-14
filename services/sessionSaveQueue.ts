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

import { BaseQueueService } from './base';
import {
  rebaseQueuedSessionLoadBasis,
  relabelQueuedSessionWithPositions,
  restoreQueuedSessionLoadBasis,
  restoreQueuedSessionPositions,
  type QueuedEntryPlace,
  type QueuedLoadBasisEntrySnapshot,
} from './setupContinuity';
import { WorkoutService } from './workoutService';
import { logger, type LogContext } from '../utils/logger';
import type { LogSessionDTO } from '../shared/types';
import type { LoadBasisChangeMode } from '../utils/supabase/repositories';

/** One completed session waiting for the network. */
export interface PendingSessionSave {
  /** Stable per session — the dto's startedAt. Dedup key. */
  id: string;
  dto: LogSessionDTO;
  queuedAt: string;
}

export interface FlushResult {
  /** Sessions landed server-side this flush. */
  synced: number;
  /** Sessions still queued after this flush. */
  remaining: number;
  /** True when the flush stopped on a failure (network/auth/etc). */
  stoppedOnError: boolean;
}

class SessionSaveQueueService extends BaseQueueService<PendingSessionSave> {
  protected storageKey = 'armandotfit:session-save-queue';
  protected logContext: LogContext = 'offlineQueue';

  private flushing = false;

  /**
   * Enqueue a completed session. Returns false (and changes nothing)
   * when the session is already queued — idempotent by design.
   */
  enqueue(dto: LogSessionDTO): boolean {
    const id = dto.startedAt;
    if (this.hasItem(id)) return false;
    this.addToQueue({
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
    for (const item of this.getAll()) {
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
    for (const item of this.getAll()) {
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
    for (const item of this.getAll()) {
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
    for (const item of this.getAll()) {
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
      return { synced: 0, remaining: this.count(), stoppedOnError: false };
    }
    this.flushing = true;
    try {
      await this.ready();
      let synced = 0;
      for (;;) {
        const next = this.getAll()[0];
        if (!next) return { synced, remaining: 0, stoppedOnError: false };
        const res = await WorkoutService.logSession(next.dto);
        if (!res.success) {
          logger.warn(
            this.logContext,
            `Flush stopped at ${next.id}: ${res.error.message}`,
          );
          return {
            synced,
            remaining: this.count(),
            stoppedOnError: true,
          };
        }
        this.removeFromQueue(next.id);
        synced += 1;
        logger.info(this.logContext, `Synced queued session ${next.id}`);
      }
    } finally {
      this.flushing = false;
    }
  }
}

export const sessionSaveQueue = new SessionSaveQueueService();
