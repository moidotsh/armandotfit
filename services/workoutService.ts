// services/workoutService.ts
// Session-logging orchestration. Wraps WorkoutRepository; hooks never
// touch the repository directly (S9). Progression + analytics are
// computed from these reads at query time — nothing is aggregated or
// stored server-side.
//
// TRAIN TOGETHER (P1, owner decision 2026-12-22): the data half of one
// station, two lifters. A session runs on the server (start and end
// are writes), the linked partner reads the running session and the
// partner's facts, and logs sets into the partner's running session
// through `logSetForPartner` - offline, queued like a save and retried
// in order. Only the owner starts and ends a session; the partner
// writes nowhere but the partner's running session (the policies).

import {
  workoutRepository,
  getPartner,
  ok,
  err,
  RepositoryErrorCode,
  type LoadBasisChangeMode,
  type LoadBasisSnapshot,
  type LoggedExerciseFields,
  type RelabelCounts,
  type LoadBasisResolver,
  type RelabelLabelResolver,
  type RelabelRowSnapshot,
  type RepositoryError,
  type RepositoryResult,
  type SessionStartInput,
  type SetupLoadBasisRead,
  type SetupLoadBasisScope,
  type TrackedLoadBasisResult,
  type TrackedRelabelResult,
  type UserFacts,
} from '../utils/supabase/repositories';
import { SYSTEM_EXERCISES } from '../shared/exercises/data';
import { publishMyUserLive, publishSessionLive, publishUserLive } from '../utils/supabase';
import { isLoadBasisLocked } from './loadBasis';
import { rowLoadBasis, rowSetupLabel } from './setupPlan';
import { sessionSaveQueue } from './sessionSaveQueue';
import { zustandStorage } from '../utils/storage';
import { logger } from '../utils/logger';
import type {
  EffortRating,
  ID,
  LiveDraftSnapshot,
  LoadBasis,
  LoggedExerciseInputDTO,
  LoggedExerciseWithSets,
  LogSessionDTO,
  SessionUpdateDTO,
  SessionPlanStation,
  SessionWithDetails,
  TrainingSession,
  WeightUnit,
} from '../shared/types';

/** The station's partner side, as the switch hands it over (P2): the
 *  movement by name and the setup facts the partner's row must carry -
 *  HER setup's (from the partner's own rows), never the signed-in
 *  lifter's settings. */
export interface PartnerExercise {
  exerciseName: string;
}

export interface PartnerSetupFacts {
  setupLabel: string | null;
  loadBasis?: LoadBasis | null;
  loadUnit?: WeightUnit | null;
  eachSide?: boolean | null;
}

/** One set as the partner typed it (kg, as every stored weight). */
export interface PartnerSetInput {
  weight: number | null;
  reps: number;
  note?: string | null;
}

/** Everything one partner-set write needs - the queue's retry payload. */
export interface PartnerSetLogArgs {
  sessionId: ID;
  exercise: PartnerExercise;
  setup: PartnerSetupFacts;
  set: PartnerSetInput;
  rating?: EffortRating | null;
}

export interface PartnerSetLog {
  /** The lift the set went under (null when the write is queued). */
  loggedExerciseId: ID | null;
  /** True when a network failure put the set in the offline queue. */
  queued: boolean;
}

/** A swap made on one phone, to carry to the partner's session (Q13). */
export interface PartnerSwap {
  position: number;
  fromName: string;
  toName: string;
  setupLabel: string | null;
  loadBasis: LoadBasis | null;
  loadUnit: WeightUnit | null;
  eachSide: boolean | null;
}

/** A swap read back from a session's rows: the station and the change. */
export interface PartnerSwapRead {
  /** The swap row's id - the key the other phone remembers (Q14). */
  rowId: ID;
  position: number;
  fromName: string;
  toName: string;
}

/** The marker on a swap row's tag: `swapped:<the old lift, lowercased and trimmed>`. */
export const SWAP_TAG_PREFIX = 'swapped:';

/** The old lift's name as the tag carries it: lowercased and trimmed. */
export function swapTagName(fromName: string): string {
  return fromName.toLowerCase().trim();
}

/** The old lift's name from a row's tags, verbatim; null when the row is not a swap. */
export function swapTagFromName(tags: ReadonlyArray<string>): string | null {
  const tag = tags.find((item) => item.startsWith(SWAP_TAG_PREFIX));
  return tag ? tag.slice(SWAP_TAG_PREFIX.length) : null;
}

/** Every swap recorded in a session, in row order (the Floor's read side). */
export function partnerSwapsToday(
  partnerSession: Pick<SessionWithDetails, 'exercises'> | null | undefined,
): PartnerSwapRead[] {
  return (partnerSession?.exercises ?? []).flatMap((lift) => {
    const fromName = swapTagFromName(lift.tags);
    return fromName == null
        ? []
        : [{ rowId: lift.id, position: lift.position, fromName, toName: lift.exerciseName }];
  });
}

/** The partner link as the phone last read it, per lifter. */
interface PartnerLinkCache {
  userId: string;
  partnerId: string | null;
}

const PARTNER_LINK_KEY = 'armandotfit:training-partner';

/** The History Doctor's writes land four at a time. */
const HISTORY_WRITE_CONCURRENCY = 4;

/** One set the History Doctor moves: the weight (kg) to land - null
 *  writes nothing - and the weight it carried, the undo's input. */
export interface HistorySetChange {
  setId: ID;
  weight: number | null;
  previousWeight: number;
}

/** The History Doctor's write and undo answer alike: `applied` is on
 *  both paths, so what landed is never lost (D8). */
export type HistorySetsWriteResult =
  | { success: true; data: { applied: HistorySetChange[] } }
  | { success: false; error: RepositoryError; applied: HistorySetChange[] };

/** A write the network refused is queued; a write the database
 *  refused (RLS, an ended session, an unknown row, a bad value) is
 *  reported and never retried into the same refusal. */
function isRetryable(result: { success: false; error: { code: RepositoryErrorCode } }): boolean {
  return (
    result.error.code === RepositoryErrorCode.NETWORK_ERROR ||
    result.error.code === RepositoryErrorCode.UNKNOWN
  );
}

export class WorkoutService {
  /** Log a complete session in one call. */
  static async logSession(
    dto: LogSessionDTO,
  ): Promise<RepositoryResult<SessionWithDetails>> {
    const res = await workoutRepository.create(dto);
    if (res.success) publishSessionLive(res.data.id);
    return res;
  }

  /** Update a session header (note) post-completion. */
  static async updateSession(
    id: ID,
    dto: SessionUpdateDTO,
  ): Promise<RepositoryResult<TrainingSession>> {
    return workoutRepository.update(id, dto);
  }

  /** Delete a session. Cascade clears logged_exercises + logged_sets. */
  static async deleteSession(id: ID): Promise<RepositoryResult<void>> {
    return workoutRepository.delete(id);
  }

  // ── SET-LEVEL EDITING (the receipt's edit affordances) ────────────

  /** Update a logged set's weight/reps/note (typo corrections). */
  static async updateSet(
    setId: ID,
    patch: { weight?: number | null; reps?: number; note?: string | null },
  ): Promise<RepositoryResult<void>> {
    return workoutRepository.updateSet(setId, patch);
  }

  /** Delete a logged set (accidental double-log, retried set). */
  static async deleteSet(setId: ID): Promise<RepositoryResult<void>> {
    return workoutRepository.deleteSet(setId);
  }

  /**
   * Remove a set from a RUNNING session the signed-in lifter watches -
   * their own session or the attached partner's (TRAIN TOGETHER, owner
   * report 2026-12-27: a set typed for the other lifter could not be
   * taken back). Deletes the row, renumbers its siblings, drops the
   * lift row when that set was its only one, and pings the session's
   * watchers so both phones re-read at once (the writer's own ping is
   * not delivered back to it, so the writer reloads its own read).
   */
  static async deleteSessionSet(
    setId: ID,
    sessionId: ID | null,
  ): Promise<RepositoryResult<void>> {
    const res = await workoutRepository.deleteSet(setId, { pruneEmptyLift: true });
    if (res.success) publishSessionLive(sessionId);
    return res;
  }

  /** Add a set to an existing logged exercise (the missed set). */
  static async addSet(
    loggedExerciseId: ID,
    data: { weight: number | null; reps: number },
  ): Promise<RepositoryResult<void>> {
    return workoutRepository.addSet(loggedExerciseId, data);
  }

  /** Delete a logged exercise (cascade clears its sets). */
  static async deleteLoggedExercise(
    loggedExerciseId: ID,
  ): Promise<RepositoryResult<void>> {
    return workoutRepository.deleteLoggedExercise(loggedExerciseId);
  }

  /**
   * Relabel (or merge) all logged instances of one setup for an exercise.
   * Resolves legacy rows through the one pure `rowSetupLabel` mapper.
   */
  static async relabelSetup(
    exerciseName: string,
    oldLabel: string | null,
    newLabel: string | null,
  ): Promise<RepositoryResult<number>> {
    return workoutRepository.relabelSetup(
      exerciseName,
      oldLabel,
      newLabel,
      WorkoutService.rowLabelResolver(exerciseName),
    );
  }

  /** The one resolver every relabel path shares: legacy rows resolve
   * through the pure `rowSetupLabel` mapper, so a row is never silently
   * read as plain. */
  private static rowLabelResolver(exerciseName: string): RelabelLabelResolver {
    return (row) =>
      rowSetupLabel({
        exerciseName,
        setupLabel: row.setup_label,
        tags: row.tags,
        sets: [],
      });
  }

  /** The app's one basis resolver (`rowLoadBasis`: the stored column,
   * else the legacy sides tag) handed to the repository, which may not
   * import from services (D2). A tagged row with no column resolves
   * per side here, so it is a candidate for the load-basis paths. */
  private static rowBasisResolver(exerciseName: string): LoadBasisResolver {
    return (row) =>
      rowLoadBasis({
        exerciseName,
        setupLabel: row.setup_label,
        loadBasis: row.load_basis,
        tags: row.tags,
        sets: [],
      });
  }

  // ── SETUP CONTINUITY (Run A, owner decision 2026-12-12) ────────────
  // New names, new capability; `relabelSetup` above is untouched.

  /**
   * The exact count (D4): the lifter's own rows of one movement whose
   * resolved setup label equals `label`, ALL TIME, paged past the
   * database's 1,000-row response cap. `total` is every matching row (a
   * row with no sets included); `liftsWithSets` is the matching rows
   * that have at least one set.
   */
  static async countSetupRows(
    exerciseName: string,
    label: string | null,
  ): Promise<RepositoryResult<RelabelCounts>> {
    return workoutRepository.countSetupRows(
      exerciseName,
      label,
      WorkoutService.rowLabelResolver(exerciseName),
    );
  }

  /**
   * The lossless relabel (D5): the same write `relabelSetup` makes, and
   * the report keeps every row it changed with the label that row
   * resolved to BEFORE the change. Pass that `changed` list to
   * `restoreSetupLabels` for an exact UNDO — after a merge it restores
   * only the rows that were moved. A chunk that fails reports what
   * landed (`complete: false`, D8).
   */
  static async relabelSetupTracked(
    exerciseName: string,
    oldLabel: string | null,
    newLabel: string | null,
  ): Promise<RepositoryResult<TrackedRelabelResult>> {
    return workoutRepository.relabelSetupTracked(
      exerciseName,
      oldLabel,
      newLabel,
      WorkoutService.rowLabelResolver(exerciseName),
    );
  }

  /**
   * Write `setup_label` back BY ROW ID for the lifter's own rows (D5):
   * the restore behind an UNDO. Plain is written as '' (never NULL).
   * Returns how many rows were restored.
   */
  static async restoreSetupLabels(
    rows: ReadonlyArray<RelabelRowSnapshot>,
  ): Promise<RepositoryResult<number>> {
    return workoutRepository.restoreSetupLabels(rows);
  }

  // ── LOAD BASIS (d22) — one setup's history re-read, with an exact undo ──

  /** The LOAD BASIS section's pre-write read: the setup's per-side rows
   * all time (rows, sessions, weighted sets, bodyweight sets) plus the
   * SESSIONS list, newest first, the sheet scopes the fix to (d26). */
  static async readSetupLoadBasis(
    exerciseName: string,
    label: string | null,
  ): Promise<RepositoryResult<SetupLoadBasisRead>> {
    return workoutRepository.readSetupLoadBasis(
      exerciseName,
      label,
      WorkoutService.rowLabelResolver(exerciseName),
      WorkoutService.rowBasisResolver(exerciseName),
    );
  }

  /**
   * Re-read a setup's history in the other basis (d22), with the exact
   * undo snapshot in the report. A barbell (`isLoadBasisLocked`) has
   * no per-side rows by law: the empty result comes back without a
   * repository call. Otherwise the same write the repository makes,
   * legacy rows resolved through the one pure `rowSetupLabel` mapper.
   * `scope` (d26) narrows the write to the sessions it lists; absent
   * or null means every matched session. Legacy rows with no stored
   * basis resolve through the one `rowLoadBasis` mapper (a sides tag
   * reads per hand), handed to the repository as `resolveBasis`.
   */
  static async changeSetupLoadBasisTracked(
    exerciseName: string,
    setupLabel: string | null,
    mode: LoadBasisChangeMode,
    scope?: SetupLoadBasisScope | null,
  ): Promise<RepositoryResult<TrackedLoadBasisResult>> {
    const target = exerciseName.trim().toLowerCase();
    const catalog = SYSTEM_EXERCISES.find((e) => e.name.trim().toLowerCase() === target);
    if (catalog && isLoadBasisLocked(catalog.modality ?? '')) {
      return ok({
        mode,
        rows: 0,
        sessions: 0,
        sets: 0,
        bodyweightSets: 0,
        changedRows: [],
        changedSets: [],
        complete: true,
        failed: [],
      });
    }
    return workoutRepository.changeSetupLoadBasisTracked(
      exerciseName,
      setupLabel,
      mode,
      WorkoutService.rowLabelResolver(exerciseName),
      scope ?? null,
      WorkoutService.rowBasisResolver(exerciseName),
    );
  }

  /**
   * Write every previous value back BY ID for the lifter's own rows
   * and sets: the restore behind the LOAD BASIS result line's UNDO.
   * Returns how many values were restored.
   */
  static async restoreSetupLoadBasis(
    snapshot: LoadBasisSnapshot,
  ): Promise<RepositoryResult<number>> {
    return workoutRepository.restoreSetupLoadBasis(snapshot);
  }

  // -- HISTORY DOCTOR (owner decision 2026-12-28) ----------------------
  // One bulk write for the ticked sets, and the undo behind it. The
  // screen computes the weights and owns the invalidation and toast.

  /**
   * Rescale chosen logged sets to given weights (kg) in one call and
   * report what landed, for the UNDO (`restoreHistorySets`). Only
   * weights change: each set's weight goes through `updateSet`, four
   * at a time, in the order given; a null weight is skipped, never
   * written. The first failed write stops the loop: the result is the
   * error with every set that landed so far, in the given order (the
   * failed write's batch mates that landed included).
   */
  static async rescaleHistorySets(
    changes: ReadonlyArray<HistorySetChange>,
  ): Promise<HistorySetsWriteResult> {
    return WorkoutService.writeHistorySets(changes);
  }

  /** Write every set back to its previous weight - the UNDO behind
   *  `rescaleHistorySets`, the same loop and the same result. */
  static async restoreHistorySets(
    applied: ReadonlyArray<Pick<HistorySetChange, 'setId' | 'previousWeight'>>,
  ): Promise<HistorySetsWriteResult> {
    return WorkoutService.writeHistorySets(
      applied.map((set) => ({ ...set, weight: set.previousWeight })),
    );
  }

  private static async writeHistorySets(
    changes: ReadonlyArray<HistorySetChange>,
  ): Promise<HistorySetsWriteResult> {
    const writes = changes.filter((change) => change.weight != null);
    const applied: HistorySetChange[] = [];
    for (let i = 0; i < writes.length; i += HISTORY_WRITE_CONCURRENCY) {
      const batch = writes.slice(i, i + HISTORY_WRITE_CONCURRENCY);
      const results = await Promise.all(
        batch.map((change) => workoutRepository.updateSet(change.setId, { weight: change.weight })),
      );
      // The batch is written concurrently; the list keeps the given order.
      applied.push(...batch.filter((_, j) => results[j].success));
      const failed = results.find((result) => !result.success);
      if (failed) return { success: false, error: failed.error, applied };
    }
    return { success: true, data: { applied } };
  }

  // ── TRAIN TOGETHER (P1, owner decision 2026-12-22) ────────────────
  // A session runs on the server; the partner logs into it while it
  // runs. Only the owner starts and ends a session - no method here
  // writes sessions for another user.

  /**
   * The signed-in lifter's linked partner, or null without one. Online
   * the link is read fresh (and kept per lifter for a start that
   * happens offline); offline it is the last read, for this lifter
   * only. A guest (no userId) has no partner.
   */
  static async resolveTrainingPartner(args: {
    online: boolean;
    userId: ID | null;
  }): Promise<ID | null> {
    if (!args.userId) return null;
    const cached = await readPartnerLink(args.userId);
    if (!args.online) return cached;
    const res = await getPartner();
    if (!res.success) return cached;
    const partnerId = res.data?.partnerId ?? null;
    await writePartnerLink({ userId: args.userId, partnerId });
    return partnerId;
  }

  /** Write the session row at Start Workout (the signed-in lifter's
   *  own row, the id the phone generated) - the plan rides IN the
   *  insert. A live draft on the input goes on the new row in the
   *  same start, so her stations are there from the first second. */
  static async startSession(
    input: SessionStartInput & { liveDraft?: LiveDraftSnapshot | null },
  ): Promise<RepositoryResult<TrainingSession>> {
    const res = await workoutRepository.startSession(input);
    if (!res.success) return res;
    // Q47c: the partner's Home sees the running session without waiting
    // for the 20s read.
    publishUserLive(res.data.userId);
    if (input.liveDraft !== undefined) {
      void WorkoutService.publishLiveDraft(res.data.id, input.liveDraft);
    }
    return res;
  }

  /** Q47c: the owner discarded the session - delete the server row
   *  (cascade clears its lifts; a discarded session never reaches
   *  history). The partner's read stops seeing it, and both live
   *  channels are pinged. */
  static async discardSession(sessionId: ID): Promise<RepositoryResult<void>> {
    const res = await workoutRepository.delete(sessionId);
    if (res.success) {
      publishSessionLive(sessionId);
      void publishMyUserLive();
    }
    return res;
  }

  /** End the signed-in lifter's session (writes `ended_at`, once). */
  static async endSession(sessionId: ID): Promise<RepositoryResult<void>> {
    const res = await workoutRepository.endSession(sessionId);
    if (res.success) void publishMyUserLive();
    return res;
  }

  /** Q15: publish the draft's stations on the lifter's own running
   *  session (sessions.plan), for the partner's same-day check. */
  static async publishSessionPlan(
    sessionId: ID,
    plan: SessionPlanStation[],
  ): Promise<RepositoryResult<void>> {
    const res = await workoutRepository.publishSessionPlan(sessionId, plan);
    if (res.success) publishSessionLive(sessionId);
    return res;
  }

  /** Q47b: publish the owner's running draft snapshot (live sets and
   *  rating) on the session row; the linked partner's read picks it up,
   *  and watchers get a ping. */
  static async publishLiveDraft(
    sessionId: ID,
    liveDraft: LiveDraftSnapshot | null,
  ): Promise<RepositoryResult<void>> {
    const res = await workoutRepository.publishLiveDraft(sessionId, liveDraft);
    if (res.success) publishSessionLive(sessionId);
    return res;
  }

  /**
   * Close a session the phone is done with. A finished session is
   * ended. A discarded session with nothing of the owner's own is
   * deleted when nothing was typed into it by anyone, and ended when
   * the partner typed into it (the partner's rows are never destroyed
   * by the owner's discard) - the server never keeps a running session
   * the phone has dropped.
   */
  static async closeSession(
    sessionId: ID,
    opts: { discarded: boolean },
  ): Promise<RepositoryResult<void>> {
    if (!opts.discarded) {
      const res = await workoutRepository.endSession(sessionId);
      if (res.success) {
        publishSessionLive(sessionId);
        void publishMyUserLive();
      }
      return res;
    }
    const detail = await workoutRepository.findByIdWithDetails(sessionId);
    if (!detail.success) return detail;
    const typedInto =
      (detail.data?.exercises.length ?? 0) > 0 ||
      (detail.data?.cardio.length ?? 0) > 0;
    const res = typedInto
      ? await workoutRepository.endSession(sessionId)
      : await workoutRepository.delete(sessionId);
    if (res.success) {
      publishSessionLive(sessionId);
      void publishMyUserLive();
    }
    return res;
  }

  /** The latest running session of a lifter (the partner's, through
   *  `sessions_partner_read`), with lifts and sets - or null. */
  static async getRunningSession(
    userId: ID,
  ): Promise<RepositoryResult<SessionWithDetails | null>> {
    return workoutRepository.getRunningSession(userId);
  }

  /** The partner's facts (display name, weight unit) from the
   *  partner's own row. */
  static async getUserFacts(userId: ID): Promise<RepositoryResult<UserFacts>> {
    return workoutRepository.getUserFacts(userId);
  }

  /** Insert lifts with their sets at the end of a session - the
   *  partner's running session when `loggedByPartner` (every row
   *  carries the caller as `logged_by`). */
  static async appendLifts(
    sessionId: ID,
    lifts: ReadonlyArray<LoggedExerciseInputDTO>,
    loggedByPartner: boolean,
    keepPosition = false,
  ): Promise<RepositoryResult<LoggedExerciseWithSets[]>> {
    return workoutRepository.appendLifts(sessionId, lifts, loggedByPartner, keepPosition);
  }

  /** Write rating / tags / note / setup facts on an existing lift. */
  static async updateLiftFields(
    loggedExerciseId: ID,
    fields: LoggedExerciseFields,
    sessionId?: ID | null,
  ): Promise<RepositoryResult<void>> {
    const res = await workoutRepository.updateLiftFields(loggedExerciseId, fields);
    if (res.success && sessionId) publishSessionLive(sessionId);
    return res;
  }

  /**
   * Log one set the partner typed into the partner's running session.
   * The first set of a lift on her side creates the lift row with that
   * set (`appendLifts`, `logged_by` = the caller); a later set appends
   * to that lift (`addSet`); a rating updates the lift
   * (`updateLiftFields`). The lift is found by movement + setup among
   * the rows the caller typed, so a queued retry finds the row the
   * earlier set created. A network failure queues the write like a
   * save (retried in order) and answers `queued`; a refusal from the
   * database is reported as the failure it is.
   */
  static async logSetForPartner(
    sessionId: ID,
    exercise: PartnerExercise,
    setup: PartnerSetupFacts,
    set: PartnerSetInput,
    rating: EffortRating | null = null,
    options: { queueOnFailure?: boolean } = {},
  ): Promise<RepositoryResult<PartnerSetLog>> {
    const args: PartnerSetLogArgs = { sessionId, exercise, setup, set, rating };
    const queueOnFailure = options.queueOnFailure !== false;
    const failed = (res: { success: false; error: { code: RepositoryErrorCode; message: string } }) => {
      if (queueOnFailure && isRetryable(res)) {
        sessionSaveQueue.enqueuePartnerSet(args);
        logger.info('offlineQueue', `Queued a partner set for session ${sessionId}`);
        return ok({ loggedExerciseId: null, queued: true });
      }
      return err(res.error.message, res.error.code);
    };

    const found = await workoutRepository.findPartnerLift(
      sessionId,
      exercise.exerciseName,
      setup.setupLabel,
    );
    if (!found.success) return failed(found);

    if (found.data) {
      const added = await workoutRepository.addSet(found.data.id, {
        weight: set.weight,
        reps: set.reps,
        ...(set.note != null ? { note: set.note } : {}),
      });
      if (!added.success) return failed(added);
      if (rating) {
        const rated = await workoutRepository.updateLiftFields(found.data.id, { rating });
        if (!rated.success) return failed(rated);
      }
      publishSessionLive(sessionId);
      return ok({ loggedExerciseId: found.data.id, queued: false });
    }

    const created = await workoutRepository.appendLifts(
      sessionId,
      [
        {
          exerciseName: exercise.exerciseName,
          position: 1,
          setupLabel: setup.setupLabel,
          loadBasis: setup.loadBasis ?? null,
          loadUnit: setup.loadUnit ?? null,
          eachSide: setup.eachSide ?? null,
          rating: rating ?? null,
          sets: [{ reps: set.reps, weight: set.weight ?? 0, note: set.note ?? null }],
        },
      ],
      true,
    );
    if (!created.success) return failed(created);
    publishSessionLive(sessionId);
    return ok({ loggedExerciseId: created.data[0]?.id ?? null, queued: false });
  }

  /**
   * Record a swap made while training together (Q13) as ONE row in
   * the partner's running session - the same `appendLifts` path a
   * missing partner lift takes - marked by its tag, with no sets.
   * Idempotent: a row already at this position with the same tag and
   * the same new lift writes nothing (answers null).
   */
  static async recordPartnerSwap(
    partnerSessionId: ID,
    swap: PartnerSwap,
  ): Promise<RepositoryResult<ID | null>> {
    const found = await workoutRepository.findByIdWithDetails(partnerSessionId);
    if (!found.success) return err(found.error.message, found.error.code);
    const duplicate = found.data?.exercises.some(
      (lift) =>
        lift.position === swap.position &&
        lift.exerciseName === swap.toName &&
        swapTagFromName(lift.tags) === swapTagName(swap.fromName),
    );
    if (duplicate) return ok(null);

    const created = await workoutRepository.appendLifts(
      partnerSessionId,
      [
        {
          exerciseName: swap.toName,
          position: swap.position,
          setupLabel: swap.setupLabel,
          loadBasis: swap.loadBasis,
          loadUnit: swap.loadUnit,
          eachSide: swap.eachSide,
          tags: [SWAP_TAG_PREFIX + swapTagName(swap.fromName)],
          sets: [],
        },
      ],
      true,
      true,
    );
    if (!created.success) return err(created.error.message, created.error.code);
    publishSessionLive(partnerSessionId);
    return ok(created.data[0]?.id ?? null);
  }

  /** Recent sessions for the home dashboard (headers only). */
  static async getRecentSessions(
    userId: ID,
    limit = 10,
  ): Promise<RepositoryResult<TrainingSession[]>> {
    return workoutRepository.findAll({ userId, limit });
  }

  /** Full session detail for the read-only screen. */
  static async getSessionDetail(
    id: ID,
  ): Promise<RepositoryResult<SessionWithDetails | null>> {
    return workoutRepository.findByIdWithDetails(id);
  }

  /**
   * Recent sessions with full nesting — the read path for
   * progression + analytics, which compute everything client-side.
   */
  static async getRecentWithDetails(
    userId: ID,
    limit = 50,
  ): Promise<RepositoryResult<SessionWithDetails[]>> {
    return workoutRepository.findRecentWithDetails(userId, limit);
  }
}

async function readPartnerLink(userId: ID): Promise<ID | null> {
  try {
    const raw = await zustandStorage.getItem(PARTNER_LINK_KEY);
    const cached = raw ? (JSON.parse(raw) as PartnerLinkCache) : null;
    return cached && cached.userId === userId ? cached.partnerId : null;
  } catch {
    return null;
  }
}

async function writePartnerLink(cache: PartnerLinkCache): Promise<void> {
  try {
    await zustandStorage.setItem(PARTNER_LINK_KEY, JSON.stringify(cache));
  } catch {
    // Storage refused: the next online start reads the link again.
  }
}

export default WorkoutService;
