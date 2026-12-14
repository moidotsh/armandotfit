// services/workoutService.ts
// Session-logging orchestration. Wraps WorkoutRepository; hooks never
// touch the repository directly (S9). Progression + analytics are
// computed from these reads at query time — nothing is aggregated or
// stored server-side.

import {
  workoutRepository,
  ok,
  type LoadBasisChangeMode,
  type LoadBasisSnapshot,
  type RelabelCounts,
  type LoadBasisResolver,
  type RelabelLabelResolver,
  type RelabelRowSnapshot,
  type RepositoryResult,
  type SetupLoadBasisRead,
  type SetupLoadBasisScope,
  type TrackedLoadBasisResult,
  type TrackedRelabelResult,
} from '../utils/supabase/repositories';
import { SYSTEM_EXERCISES } from '../shared/exercises/data';
import { isLoadBasisLocked } from './loadBasis';
import { rowLoadBasis, rowSetupLabel } from './setupPlan';
import type {
  ID,
  LogSessionDTO,
  SessionUpdateDTO,
  SessionWithDetails,
  TrainingSession,
} from '../shared/types';

export class WorkoutService {
  /** Log a complete session in one call. */
  static async logSession(
    dto: LogSessionDTO,
  ): Promise<RepositoryResult<SessionWithDetails>> {
    return workoutRepository.create(dto);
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

export default WorkoutService;
