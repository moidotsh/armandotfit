// utils/supabase/repositories/WorkoutRepository.ts
// Repository over the five-table logging chain:
//   sessions → logged_exercises → logged_sets
//
// The create path resolves each exercise NAME to an exercises row
// (find-or-create — pool exercises get their row on first log), then does
// a sequential multi-insert: session row, logged_exercises, logged_sets.
// The chain is wrapped so any downstream failure deletes the session row
// (cascade clears children) — the DB never lands a half-state.

import { supabase } from '../client';
import { BaseRepository } from './BaseRepository';
import {
  type FindOptions,
  type IRepository,
  type RepositoryResult,
  RepositoryErrorCode,
  err,
  ok,
} from './types';
import type {
  ID,
  LoadBasis,
  LoggedCardio,
  LoggedExercise,
  LoggedExerciseInputDTO,
  LoggedExerciseWithSets,
  LoggedSet,
  LiveDraftSnapshot,
  LogSessionDTO,
  SessionPlanStation,
  SessionUpdateDTO,
  SessionWithDetails,
  TrainingSession,
  WeightUnit,
} from '../../../shared/types';
import type { CardioStationKey } from '../../../shared/exercises/cardio';
import { normalizeSetupLabel } from '../../../shared/utils';
import { logger } from '../../logger';

export { normalizeSetupLabel };

// ──────────────────────────────────────────────────────────────────────
// Row shapes
// ──────────────────────────────────────────────────────────────────────

interface SessionRow {
  id: string;
  user_id: string;
  started_at: string;
  note: string | null;
  split_day: number | null;
  /** TRAIN TOGETHER (P1) - null while the session runs; absent on a
   *  project where the migration is not applied yet. */
  ended_at?: string | null;
  /** Q15 (20270503000006) - the owner's published plan; absent before
   *  the migration. */
  plan?: SessionPlanStation[] | null;
  /** Q47b (20270503000012) - the owner's running draft snapshot; absent
   *  before the migration. */
  live_draft?: unknown;
}

export interface LoggedExerciseRow {
  id: string;
  session_id: string;
  exercise_id: string;
  position: number;
  tags: string[] | null;
  setup_label?: string | null;
  load_basis?: string | null;
  load_unit?: string | null;
  /** Q33 - the Today range the station printed at save; null on older rows. */
  target_range?: string | null;
  /** Run 20a - true when a rep is done on each side; null on older rows. */
  each_side?: boolean | null;
  /** TRAIN TOGETHER (P1) - who typed the row: the partner's id, or
   *  null for the owner's own rows and every row saved before the
   *  column. */
  logged_by?: string | null;
  note: string | null;
  rating: string | null;
  /** Embedded join from the nested select (exercises.name). */
  exercise?: { name: string } | null;
}

export interface LoggedExerciseInsertRow {
  session_id: string;
  exercise_id: string;
  position: number;
  tags: string[];
  setup_label: string | null;
  load_basis: LoadBasis | null;
  load_unit: WeightUnit | null;
  each_side: boolean | null;
  note: string | null;
  rating?: LoggedExercise['rating'];
  /** Q33 - spread-omitted when the caller does not know the printed range. */
  target_range?: string | null;
  /** TRAIN TOGETHER (P1) - the caller's id when the partner typed the
   *  row; omitted (null) for the owner's own save. */
  logged_by?: string | null;
}

/** TRAIN TOGETHER (P1): the partner's facts the station's partner side
 *  needs - the partner's name and the partner's weight unit, read from
 *  the partner's own users row (never the signed-in lifter's). */
export interface UserFacts {
  displayName: string;
  weightUnit: WeightUnit;
}

/** The header fields a lift may take after it exists (TRAIN TOGETHER,
 *  P1: a rating or a setup fact that follows a set on the partner's
 *  side). Every key is optional; only the keys present are written. */
export interface LoggedExerciseFields {
  rating?: LoggedExercise['rating'] | null;
  tags?: string[];
  note?: string | null;
  setupLabel?: string | null;
  loadBasis?: LoadBasis | null;
  loadUnit?: WeightUnit | null;
  eachSide?: boolean | null;
}

/** The start of a session on the server (TRAIN TOGETHER, P1): the row
 *  is written at Start Workout for a lifter with a linked partner, so
 *  the partner can log into it while it runs. */
export interface SessionStartInput {
  id: string;
  startedAt: string;
  splitDay: number | null;
  /** Q15: the planned stations, written WITH the row - one insert,
   *  never a second fire-and-forget update that may die. Absent: the
   *  row is written exactly as before. */
  plan?: SessionPlanStation[];
}

export interface RelabelCandidateRow {
  id: string;
  setup_label: string | null;
  tags: string[] | null;
}

/** A candidate row as the tracked relabel reads it: the columns
 * `selectRelabelRowIds` needs plus whether the row has any set. */
export interface RelabelSnapshotRow extends RelabelCandidateRow {
  hasSets: boolean;
}

/** The raw shape of one paged candidate row (the sets ride as a LEFT
 * join — an empty array is a row with no sets). */
export interface RawSnapshotRow {
  id: string;
  setup_label: string | null;
  tags: string[] | null;
  logged_sets: Array<{ id: string }> | null;
}

/** A matched candidate row with the label it RESOLVED to — what an
 * exact restore writes back. */
export interface MatchedRelabelRow extends RelabelSnapshotRow {
  previousLabel: string | null;
}

/** One row a tracked relabel changed, with the label it resolved to
 * BEFORE the write (null = plain). This is what an exact restore needs:
 * a merge moves only the rows that were moved, never the rows that
 * already belonged to the target. */
export interface RelabelRowSnapshot {
  id: string;
  previousLabel: string | null;
}

/** The two counts every relabel reports (D4 / D9): every matching row,
 * and the matching rows that have at least one set. */
export interface RelabelCounts {
  total: number;
  liftsWithSets: number;
}

/** The tracked relabel's report. `changed` lists every row written in
 * this call; `complete` is false when a chunk failed part-way (D8), in
 * which case `changed` is exactly what DID land and `failed` the rows
 * still carrying the old label — a retry or a restore knows the state. */
export interface TrackedRelabelResult extends RelabelCounts {
  changed: RelabelRowSnapshot[];
  complete: boolean;
  failed: string[];
}

export type RelabelLabelResolver = (row: RelabelCandidateRow) => string | null;

// ──────────────────────────────────────────────────────────────────────
// Load basis change (d22) — one setup's whole history re-read in the
// other basis, with an exact undo
// ──────────────────────────────────────────────────────────────────────

/**
 * The two forms the owner named (2026-12-14):
 * - `'read-as-total'` — the typed numbers stay; every per-side row of
 *   the setup becomes `'total'` (60 stays 60 and reads as 60 total).
 * - `'halve-numbers'` — the rows keep `'per-side'`; every logged set's
 *   stored weight is halved (60 becomes 30 per hand, 60 total).
 */
export type LoadBasisChangeMode =
  | 'read-as-total'
  | 'halve-numbers'
  | 'read-as-per-side'
  | 'double-numbers';

/** One candidate row as the load-basis paths read it: the columns the
 * label resolution needs, the stored basis, the session it belongs to,
 * and its sets' ids and weights (a LEFT join — empty = no sets). The
 * session's start (`sessions.started_at`, an embedded join) and each
 * set's reps ride along for the per-session list (d26); they are
 * optional so a row built without them still resolves. */
export interface LoadBasisCandidateRow {
  id: string;
  session_id: string;
  setup_label: string | null;
  tags: string[] | null;
  load_basis: string | null;
  logged_sets: Array<{ id: string; weight: number | string | null; reps?: number | null }> | null;
  sessions?: { started_at: string | null } | null;
}

/** A matched row with the basis its COLUMN carried before any write:
 * `'per-side'` for a row that has it stored, `null` for a legacy row
 * whose basis lives only in a sides tag (kept explicitly so a restore
 * writes back what WAS there, never an assumption). */
export interface MatchedLoadBasisRow extends LoadBasisCandidateRow {
  previousBasis: LoadBasis | null;
}

/** One logged-exercise row the write changed, with the basis its
 * column carried BEFORE (what the undo writes back by row id; `null`
 * puts a legacy row back to deriving its basis from its tags). */
export interface LoadBasisRowSnapshot {
  id: string;
  previousBasis: LoadBasis | null;
}

/** One logged set the halve write changed, with the weight (kg) it
 * carried BEFORE — the undo writes it back by set id. */
export interface LoadBasisSetSnapshot {
  id: string;
  previousWeight: number;
}

/** The exact undo's input: every value the write replaced. */
export interface LoadBasisSnapshot {
  mode: LoadBasisChangeMode;
  changedRows: LoadBasisRowSnapshot[];
  changedSets: LoadBasisSetSnapshot[];
}

/** The pre-write read the sheet's fact line and plate print (computed
 * at read from the setup's per-side rows — nothing stored). */
export interface SetupLoadBasisSummary {
  /** Matching per-side rows of the setup, all time. */
  rows: number;
  /** Distinct sessions those rows belong to. */
  sessions: number;
  /** Logged sets under those rows that carry a weight. */
  sets: number;
  /** Logged sets under those rows with no weight (skipped, counted). */
  bodyweightSets: number;
}

/** One session the matched per-side rows belong to (d26), as the
 * sheet's SESSIONS list prints it. `sets` is every logged set under
 * the session's matched rows; `weightedSets` the ones carrying a
 * weight (the sets a change writes); `latestWeightKg`/`latestReps` the
 * session's top set by the trajectory's rule (the heaviest set, its
 * reps), kg, or null when the session logged no weighted set. */
export interface SetupLoadBasisSession {
  sessionId: string;
  /** The session's `started_at` as stored (ISO string; '' when absent). */
  startedAt: string;
  sets: number;
  weightedSets: number;
  latestWeightKg: number | null;
  latestReps: number | null;
}

/** The pre-write read (d26): the summary plus `sessionList`, the
 * sessions the summary was computed over, newest first — the list the
 * sheet lets the lifter scope the fix to. Optional so a summary built
 * elsewhere (a write's report, a caller's fixture) stays valid; the
 * repository always fills it. */
export interface SetupLoadBasisRead extends SetupLoadBasisSummary {
  sessionList?: SetupLoadBasisSession[];
  /** Q47: the setup's TOTAL-basis history (rows entered as a total
   *  before the station was read per hand) — the same computed summary
   *  and SESSIONS list as the per-side side above. */
  totalSummary?: SetupLoadBasisSummary;
  totalSessionList?: SetupLoadBasisSession[];
}

/** The per-session scope of a tracked change (d26): only rows whose
 * `session_id` is listed are written or counted. Absent or null means
 * every matched session. */
export interface SetupLoadBasisScope {
  sessionIds: readonly string[];
}

/** How a candidate row's basis is RESOLVED (d26): the column's stored
 * value, else the legacy basis its tags carry. Nothing under
 * `utils/supabase` may import from `services` (D2, pinned by
 * `schema-truth`), so the service injects the app's one resolver —
 * built on `legacyBasisFromTags` through `rowLoadBasis` — the same way
 * it injects `resolveLabel`. Absent, a row resolves by its column
 * alone (d22's rule). */
export type LoadBasisResolver = (row: LoadBasisCandidateRow) => LoadBasis | null;

const columnLoadBasis: LoadBasisResolver = (row) => toLoadBasis(row.load_basis);

/** The tracked write's report: the summary of what it matched plus
 * `changedRows`/`changedSets` — exactly what landed, the undo's
 * snapshot. `complete` is false when a chunk failed part-way (D8),
 * `failed` naming the rows left untouched. */
export interface TrackedLoadBasisResult extends SetupLoadBasisSummary, LoadBasisSnapshot {
  complete: boolean;
  failed: string[];
}

function emptyLoadBasisResult(mode: LoadBasisChangeMode): TrackedLoadBasisResult {
  return {
    mode,
    rows: 0,
    sessions: 0,
    sets: 0,
    bodyweightSets: 0,
    changedRows: [],
    changedSets: [],
    complete: true,
    failed: [],
  };
}

interface LoggedSetRow {
  id: string;
  logged_exercise_id: string;
  position: number;
  reps: number;
  weight: number | string;
  note: string | null;
}

interface LoggedCardioRow {
  id: string;
  session_id: string;
  station: string;
  duration_sec: number;
  level: number | string | null;
  speed_kmh: number | string | null;
  distance_m: number | null;
  kcal: number | null;
  note: string | null;
}

// ──────────────────────────────────────────────────────────────────────
// Schema-skew guard (the cardio rollout window)
// ──────────────────────────────────────────────────────────────────────

const DETAIL_SELECT_WITH_CARDIO =
  '*, logged_exercises(*, exercise:exercises(name), logged_sets(*)), logged_cardio(*)';
const DETAIL_SELECT_PLAIN =
  '*, logged_exercises(*, exercise:exercises(name), logged_sets(*))';

/** PostgREST 400s an embedded select over a relation the schema cache
 *  doesn't know — the deploy window where the client ships the cardio
 *  read before the migration is applied on the project. Detect that one
 *  skew (never a real query error) so the read can degrade instead of
 *  failing the whole sessions query. */
function isMissingCardioTable(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  return msg.includes('logged_cardio');
}

/** A session is "running" only while it is recent: a workout never spans
 * longer, and the midnight filing still counts a post-midnight session
 * toward its day. Older open rows predate `ended_at` and are history. */
const RUNNING_WINDOW_HOURS = 16;

// ──────────────────────────────────────────────────────────────────────
// Repository
// ──────────────────────────────────────────────────────────────────────

export class WorkoutRepository
  extends BaseRepository<TrainingSession, LogSessionDTO, SessionUpdateDTO>
  implements IRepository<TrainingSession, LogSessionDTO, SessionUpdateDTO>
{
  private static SESSIONS = 'sessions';
  private static LOGGED_EXERCISES = 'logged_exercises';
  private static LOGGED_SETS = 'logged_sets';
  private static LOGGED_CARDIO = 'logged_cardio';
  private static RELABEL_CHUNK_SIZE = 100;
  /** PostgREST caps one response at 1,000 rows; the relabel reads in
   * pages under that so a lift with more history is never cut short. */
  private static RELABEL_PAGE_SIZE = 500;
  private static MAX_RELABEL_PAGES = 10_000;

  /** List recent sessions (headers) for the home / history screens. */
  async findAll(
    options?: FindOptions & { userId?: ID },
  ): Promise<RepositoryResult<TrainingSession[]>> {
    try {
      let query = supabase.from(WorkoutRepository.SESSIONS).select('*');
      if (options?.userId) query = query.eq('user_id', options.userId);
      query = query.order('started_at', { ascending: false });
      if (options?.limit) query = query.limit(options.limit);
      if (options?.offset) {
        query = query.range(
          options.offset,
          options.offset + (options.limit ?? 50) - 1,
        );
      }
      const { data, error } = await query;
      if (error) throw error;
      return ok((data as SessionRow[]).map(toSession));
    } catch (e) {
      return this.handleError('findAll', e);
    }
  }

  /** Find a session header by id. */
  async findById(id: string): Promise<RepositoryResult<TrainingSession | null>> {
    try {
      const { data, error } = await supabase
        .from(WorkoutRepository.SESSIONS)
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      return ok(data ? toSession(data as SessionRow) : null);
    } catch (e) {
      return this.handleError('findById', e);
    }
  }

  /**
   * Recent sessions with full nesting (exercises + sets). The read path
   * for progression + analytics, which are computed client-side from
   * raw history — never stored.
   */
  async findRecentWithDetails(
    userId: ID,
    limit = 50,
  ): Promise<RepositoryResult<SessionWithDetails[]>> {
    try {
      type DetailRows = Array<SessionRow & {
        logged_exercises: Array<LoggedExerciseRow & { logged_sets: LoggedSetRow[] }>;
        logged_cardio?: LoggedCardioRow[] | null;
      }>;
      const run = (select: string) =>
        supabase
          .from(WorkoutRepository.SESSIONS)
          .select(select)
          .eq('user_id', userId)
          .order('started_at', { ascending: false })
          .limit(limit);
      let { data: rows, error } = await run(DETAIL_SELECT_WITH_CARDIO);
      if (error && isMissingCardioTable(error)) {
        // Schema-skew window (the cardio migration is not applied on
        // this project yet): retry without the arm — cardio reads
        // empty until the table exists; the session history must not
        // fail over a relation it can live without.
        ({ data: rows, error } = await run(DETAIL_SELECT_PLAIN));
      }
      if (error) throw error;
      return ok((rows as unknown as DetailRows).map(toSessionWithDetails));
    } catch (e) {
      return this.handleError('findRecentWithDetails', e);
    }
  }

  /** Find a session with its exercises + sets expanded (detail screen). */
  async findByIdWithDetails(
    id: string,
  ): Promise<RepositoryResult<SessionWithDetails | null>> {
    try {
      const run = (select: string) =>
        supabase
          .from(WorkoutRepository.SESSIONS)
          .select(select)
          .eq('id', id)
          .maybeSingle();
      let { data, error } = await run(DETAIL_SELECT_WITH_CARDIO);
      if (error && isMissingCardioTable(error)) {
        // The skew window (see findRecentWithDetails) — degrade, never
        // strand the receipt.
        ({ data, error } = await run(DETAIL_SELECT_PLAIN));
      }
      if (error) throw error;
      if (!data) return ok(null);
      return ok(
        toSessionWithDetails(
          data as unknown as SessionRow & {
            logged_exercises: Array<LoggedExerciseRow & { logged_sets: LoggedSetRow[] }>;
            logged_cardio?: LoggedCardioRow[] | null;
          },
        ),
      );
    } catch (e) {
      return this.handleError('findByIdWithDetails', e);
    }
  }

  /**
   * Log a complete session in one call. Sequential insert: session →
   * logged_exercises → logged_sets. On any downstream failure the session
   * row is deleted (cascade clears partial children).
   */
  async create(data: LogSessionDTO): Promise<RepositoryResult<SessionWithDetails>> {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        return err('Not authenticated', RepositoryErrorCode.UNAUTHORIZED);
      }
      const userId = userData.user.id;

      // 1. Insert session header. TRAIN TOGETHER (P1): a session
      //    started at Start Workout already has its row and the dto
      //    carries its id, so that insert is an upsert on id that
      //    IGNORES duplicates (the row, and anything the partner typed
      //    into it, stays); when nothing came back the row pre-existed
      //    and is read by id, its header taking the save's values. A
      //    dto without an id saves exactly as before: a plain insert.
      const header = {
        started_at: data.startedAt,
        note: data.note ?? null,
        split_day: data.splitDay ?? null,
      };
      let sessionRow: SessionRow;
      let sessionPreExisting = false;
      if (data.id) {
        const { data: inserted, error: upsertErr } = await supabase
          .from(WorkoutRepository.SESSIONS)
          .upsert(
            { id: data.id, user_id: userId, ...header },
            { onConflict: 'id', ignoreDuplicates: true },
          )
          .select('*');
        if (upsertErr) throw upsertErr;
        const first = (inserted as SessionRow[] | null)?.[0];
        if (first) {
          sessionRow = first;
        } else {
          sessionPreExisting = true;
          const { data: existing, error: readErr } = await supabase
            .from(WorkoutRepository.SESSIONS)
            .update(header)
            .eq('id', data.id)
            .select('*')
            .single();
          if (readErr) throw readErr;
          sessionRow = existing as SessionRow;
        }
      } else {
        const { data: inserted, error: sessionErr } = await supabase
          .from(WorkoutRepository.SESSIONS)
          .insert({ user_id: userId, ...header })
          .select('*')
          .single();
        if (sessionErr) throw sessionErr;
        sessionRow = inserted as SessionRow;
      }
      const session = toSession(sessionRow);

      // What THIS call landed under the session: when the row was
      // started on the server (the partner may have typed into it) a
      // downstream failure removes exactly these, never the session.
      const insertedLiftIds: string[] = [];
      const insertedCardioIds: string[] = [];
      try {
        // 2. Per exercise: resolve identity by name (find-or-create),
        //    insert the logged_exercises row, then its sets.
        const builtExercises: LoggedExerciseWithSets[] = [];
        for (const input of data.exercises) {
          const exerciseIdRes = await this.resolveExerciseId(input.exerciseName, userId);
          if (!exerciseIdRes.success) throw exerciseIdRes.error;

          const { data: exRow, error: exErr } = await supabase
            .from(WorkoutRepository.LOGGED_EXERCISES)
            .insert(toLoggedExerciseInsert(session.id, exerciseIdRes.data, input))
            .select('*')
            .single();
          if (exErr) throw exErr;
          const exerciseEntry = toLoggedExercise(exRow as LoggedExerciseRow);
          insertedLiftIds.push(exerciseEntry.id);

          const sets: LoggedSet[] = [];
          if (input.sets.length > 0) {
            const setRows = input.sets.map((s, i) => ({
              logged_exercise_id: exerciseEntry.id,
              position: i + 1,
              reps: s.reps,
              weight: s.weight,
              note: s.note ?? null,
            }));
            const { data: insertedSets, error: setErr } = await supabase
              .from(WorkoutRepository.LOGGED_SETS)
              .insert(setRows)
              .select('*');
            if (setErr) throw setErr;
            for (const row of insertedSets as LoggedSetRow[]) {
              sets.push(toSet(row));
            }
          }

          const nameRes = await this.getExerciseName(exerciseEntry.exerciseId);
          builtExercises.push({
            ...exerciseEntry,
            exerciseName: nameRes ?? input.exerciseName,
            sets,
          });
        }

        // 3. Cardio sittings (duration-first work — pass C1): one row
        //    each, order preserved. Values are what the machine told
        //    you; nulls ride through as nulls.
        const builtCardio: LoggedCardio[] = [];
        for (const c of data.cardio ?? []) {
          const { data: cardioRow, error: cardioErr } = await supabase
            .from(WorkoutRepository.LOGGED_CARDIO)
            // The skew window reads clearly at the write too: the
            // session is rolled back (the catch below) and the owner
            // is told which migration to apply, not "Unknown error".
            .insert({
              session_id: session.id,
              station: c.station,
              duration_sec: c.durationSec,
              level: c.level ?? null,
              speed_kmh: c.speedKmh ?? null,
              distance_m: c.distanceM ?? null,
              kcal: c.kcal ?? null,
              note: c.note ?? null,
            })
            .select('*')
            .single();
          if (cardioErr) {
            if (isMissingCardioTable(cardioErr)) {
              cardioErr.message =
                'Cardio is not live on this project yet — apply migration 20270326000000_logged_cardio.sql, then log the sitting again.';
            }
            throw cardioErr;
          }
          builtCardio.push(toCardio(cardioRow as LoggedCardioRow));
          insertedCardioIds.push(cardioRow.id);
        }

        return ok({ ...session, exercises: builtExercises, cardio: builtCardio });
      } catch (downstream) {
        // Best-effort cleanup so the DB never lands a half-state. A
        // session that was started on the server keeps its row (the
        // partner may have typed into it): only what this call landed
        // goes; a session this call created is deleted whole (cascade
        // clears the rest), as before.
        if (sessionPreExisting) {
          if (insertedLiftIds.length > 0) {
            await supabase
              .from(WorkoutRepository.LOGGED_EXERCISES)
              .delete()
              .in('id', insertedLiftIds);
          }
          if (insertedCardioIds.length > 0) {
            await supabase
              .from(WorkoutRepository.LOGGED_CARDIO)
              .delete()
              .in('id', insertedCardioIds);
          }
        } else {
          await supabase.from(WorkoutRepository.SESSIONS).delete().eq('id', session.id);
        }
        throw downstream;
      }
    } catch (e) {
      return this.handleError('create', e);
    }
  }

  /** Update a session header (note) post-completion. */
  async update(
    id: string,
    data: SessionUpdateDTO,
  ): Promise<RepositoryResult<TrainingSession>> {
    try {
      const snake: Record<string, unknown> = {};
      if (data.note !== undefined) snake.note = data.note;

      const { data: row, error } = await supabase
        .from(WorkoutRepository.SESSIONS)
        .update(snake)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      return ok(toSession(row as SessionRow));
    } catch (e) {
      return this.handleError('update', e);
    }
  }

  /** Delete a session. Cascade clears logged_exercises + logged_sets. */
  async delete(id: string): Promise<RepositoryResult<void>> {
    try {
      const { error } = await supabase
        .from(WorkoutRepository.SESSIONS)
        .delete()
        .eq('id', id);
      if (error) throw error;
      return ok(undefined);
    } catch (e) {
      return this.handleError('delete', e);
    }
  }

  async deleteMany(ids: string[]): Promise<RepositoryResult<void>> {
    try {
      const { error } = await supabase
        .from(WorkoutRepository.SESSIONS)
        .delete()
        .in('id', ids);
      if (error) throw error;
      return ok(undefined);
    } catch (e) {
      return this.handleError('deleteMany', e);
    }
  }

  // ────────────────────────────────────────────────────────────────────
  // TRAIN TOGETHER (P1, owner decision 2026-12-22) - a session runs on
  // the server (sessions.ended_at) and the linked partner logs into it.
  // Every write here goes through RLS: the owner's own policies cover
  // the owner, the partner policies (migration 20270503000002) admit
  // the partner only into the partner's RUNNING session. A refused
  // write comes back as a failure (0 rows or 42501) - never a silent
  // drop.
  // ────────────────────────────────────────────────────────────────────

  /** The signed-in lifter's id, or UNAUTHORIZED (the create path's
   *  check, shared by the training-together writes). */
  private async signedInUserId(): Promise<RepositoryResult<ID>> {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      return err('Not authenticated', RepositoryErrorCode.UNAUTHORIZED);
    }
    return ok(userData.user.id);
  }

  /**
   * Write the session row at Start Workout for the signed-in lifter
   * (a lifter with a linked partner), with the id the phone generated
   * so the save upserts into it. The plan rides in the same insert
   * (`input.plan`). Tolerant of a retry after a write that landed
   * unacknowledged: an existing row is read back, never duplicated
   * and never rewritten.
   */
  async startSession(
    input: SessionStartInput,
  ): Promise<RepositoryResult<TrainingSession>> {
    try {
      const who = await this.signedInUserId();
      if (!who.success) return who;
      const { data: inserted, error: upsertErr } = await supabase
        .from(WorkoutRepository.SESSIONS)
        .upsert(
          {
            id: input.id,
            user_id: who.data,
            started_at: input.startedAt,
            note: null,
            split_day: input.splitDay,
            ...(input.plan ? { plan: input.plan } : {}),
          },
          { onConflict: 'id', ignoreDuplicates: true },
        )
        .select('*');
      if (upsertErr) throw upsertErr;
      let row = (inserted as SessionRow[] | null)?.[0] ?? null;
      if (!row) {
        const { data: existing, error: readErr } = await supabase
          .from(WorkoutRepository.SESSIONS)
          .select('*')
          .eq('id', input.id)
          .maybeSingle();
        if (readErr) throw readErr;
        row = existing as SessionRow | null;
      }
      if (!row) {
        return err(
          `Session ${input.id} was not written`,
          RepositoryErrorCode.UNKNOWN,
        );
      }
      return ok(toSession(row));
    } catch (e) {
      return this.handleError('startSession', e);
    }
  }

  /**
   * Q15: publish the plan on the signed-in lifter's own running session
   * - the planned stations, rewritten after a swap. Only the owner's
   * policy admits the write; a row that is not the lifter's own (or no
   * row) reads back as not found.
   */
  async publishSessionPlan(
    sessionId: string,
    plan: SessionPlanStation[],
  ): Promise<RepositoryResult<void>> {
    try {
      const { data, error } = await supabase
        .from(WorkoutRepository.SESSIONS)
        .update({ plan })
        .eq('id', sessionId)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        return err('No session with that id', RepositoryErrorCode.NOT_FOUND);
      }
      return ok(undefined);
    } catch (e) {
      return this.handleError('publishSessionPlan', e);
    }
  }

  /**
   * Q47b: publish the owner's running draft snapshot on the session
   * row (one small jsonb write, rewritten as the owner logs) so the
   * linked partner reads the owner's live sets and rating from the
   * running-session read. Only the owner's policy admits the write.
   */
  async publishLiveDraft(
    sessionId: string,
    liveDraft: LiveDraftSnapshot | null,
  ): Promise<RepositoryResult<void>> {
    try {
      const { data, error } = await supabase
        .from(WorkoutRepository.SESSIONS)
        .update({ live_draft: liveDraft })
        .eq('id', sessionId)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        return err('No session with that id', RepositoryErrorCode.NOT_FOUND);
      }
      return ok(undefined);
    } catch (e) {
      return this.handleError('publishLiveDraft', e);
    }
  }

  /**
   * End the signed-in lifter's session: `ended_at` is written once
   * (the first end wins; a second end changes nothing) - only the
   * owner's policy admits it. Null back = already ended. Q47b: the
   * live draft snapshot is cleared with the end - the saved rows are
   * the truth once the session is closed.
   */
  async endSession(sessionId: string): Promise<RepositoryResult<void>> {
    try {
      const { error } = await supabase
        .from(WorkoutRepository.SESSIONS)
        .update({ ended_at: new Date().toISOString(), live_draft: null })
        .eq('id', sessionId)
        .is('ended_at', null)
        .select('id')
        .maybeSingle();
      if (error) throw error;
      return ok(undefined);
    } catch (e) {
      return this.handleError('endSession', e);
    }
  }

  /**
   * The latest session of `userId` that is still running (ended_at
   * null) with its lifts and sets - the shape `findByIdWithDetails`
   * returns - or null when every session is ended. The partner read
   * admits the linked partner; the owner policy admits the owner.
   */
  async getRunningSession(
    userId: ID,
  ): Promise<RepositoryResult<SessionWithDetails | null>> {
    try {
      const run = (select: string) =>
        supabase
          .from(WorkoutRepository.SESSIONS)
          .select(select)
          .eq('user_id', userId)
          .is('ended_at', null)
          .gte(
            'started_at',
            new Date(
              Date.now() - RUNNING_WINDOW_HOURS * 3600_000,
            ).toISOString(),
          )
          .order('started_at', { ascending: false })
          .limit(1)
          .maybeSingle();
      let { data, error } = await run(DETAIL_SELECT_WITH_CARDIO);
      if (error && isMissingCardioTable(error)) {
        // The skew window (see findByIdWithDetails).
        ({ data, error } = await run(DETAIL_SELECT_PLAIN));
      }
      if (error) throw error;
      if (!data) return ok(null);
      return ok(
        toSessionWithDetails(
          data as unknown as SessionRow & {
            logged_exercises: Array<LoggedExerciseRow & { logged_sets: LoggedSetRow[] }>;
            logged_cardio?: LoggedCardioRow[] | null;
          },
        ),
      );
    } catch (e) {
      return this.handleError('getRunningSession', e);
    }
  }

  /** The partner's facts (display name, weight unit) from the
   *  partner's own users row - `users_partner_read` admits the linked
   *  partner, `users_owner` the lifter's own. */
  async getUserFacts(userId: ID): Promise<RepositoryResult<UserFacts>> {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('display_name, weight_unit')
        .eq('id', userId)
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        return err('No lifter with that id', RepositoryErrorCode.NOT_FOUND);
      }
      const row = data as { display_name: string | null; weight_unit: string | null };
      return ok({
        displayName: row.display_name ?? '',
        weightUnit: row.weight_unit === 'lb' ? 'lb' : 'kg',
      });
    } catch (e) {
      return this.handleError('getUserFacts', e);
    }
  }

  /**
   * Insert lifts (each with its sets) at the end of a session. With
   * `loggedByPartner` the caller is the linked partner typing into the
   * partner's running session: every lift row carries `logged_by` =
   * the caller. Without it the rows are the owner's own (`logged_by`
   * null). Positions continue after the session's last lift. Returns
   * the created rows with their ids.
   */
  async appendLifts(
    sessionId: string,
    lifts: ReadonlyArray<LoggedExerciseInputDTO>,
    loggedByPartner: boolean,
    /** Keep each DTO's own `position` instead of numbering after the
     *  session's last row (the partner swap row sits at its station). */
    keepPosition = false,
  ): Promise<RepositoryResult<LoggedExerciseWithSets[]>> {
    try {
      const who = await this.signedInUserId();
      if (!who.success) return who;
      const userId = who.data;

      const { data: existing, error: posErr } = await supabase
        .from(WorkoutRepository.LOGGED_EXERCISES)
        .select('position')
        .eq('session_id', sessionId)
        .order('position');
      if (posErr) throw posErr;
      let position = ((existing as Array<{ position: number }> | null) ?? []).length;

      const built: LoggedExerciseWithSets[] = [];
      for (const input of lifts) {
        position += 1;
        const atPosition = keepPosition ? input.position : position;
        const exerciseIdRes = await this.resolveExerciseId(input.exerciseName, userId);
        if (!exerciseIdRes.success) throw exerciseIdRes.error;

        const { data: exRow, error: exErr } = await supabase
          .from(WorkoutRepository.LOGGED_EXERCISES)
          .insert({
            ...toLoggedExerciseInsert(sessionId, exerciseIdRes.data, { ...input, position: atPosition }),
            logged_by: loggedByPartner ? userId : null,
          })
          .select('*')
          .single();
        if (exErr) throw exErr;
        const lift = toLoggedExercise(exRow as LoggedExerciseRow);

        const sets: LoggedSet[] = [];
        if (input.sets.length > 0) {
          const setRows = input.sets.map((s, i) => ({
            logged_exercise_id: lift.id,
            position: i + 1,
            reps: s.reps,
            weight: s.weight,
            note: s.note ?? null,
          }));
          const { data: insertedSets, error: setErr } = await supabase
            .from(WorkoutRepository.LOGGED_SETS)
            .insert(setRows)
            .select('*');
          if (setErr) throw setErr;
          for (const row of insertedSets as LoggedSetRow[]) sets.push(toSet(row));
        }

        built.push({
          ...lift,
          exerciseName: (await this.getExerciseName(lift.exerciseId)) ?? input.exerciseName,
          sets,
        });
      }
      return ok(built);
    } catch (e) {
      return this.handleError('appendLifts', e);
    }
  }

  /**
   * The lift the CALLER typed into `sessionId` for one movement and
   * setup (the latest such block), with its sets - or null when the
   * caller has none there yet. Only rows with `logged_by` = the caller
   * match, so the owner's own blocks are never the partner's target.
   */
  async findPartnerLift(
    sessionId: string,
    exerciseName: string,
    setupLabel: string | null,
  ): Promise<RepositoryResult<LoggedExerciseWithSets | null>> {
    try {
      const who = await this.signedInUserId();
      if (!who.success) return who;
      const { data, error } = await supabase
        .from(WorkoutRepository.LOGGED_EXERCISES)
        .select('*, exercise:exercises(name), logged_sets(*)')
        .eq('session_id', sessionId)
        .eq('logged_by', who.data)
        .order('position');
      if (error) throw error;
      const rows = (data ?? []) as Array<
        LoggedExerciseRow & { logged_sets: LoggedSetRow[] }
      >;
      const targetName = exerciseName.trim().toLowerCase();
      const targetLabel = normalizeSetupLabel(setupLabel)?.toLowerCase() ?? null;
      const matches = rows.filter((row) => {
        const name = (row.exercise?.name ?? '').trim().toLowerCase();
        const label = normalizeSetupLabel(row.setup_label)?.toLowerCase() ?? null;
        return name === targetName && label === targetLabel;
      });
      const match = matches[matches.length - 1];
      if (!match) return ok(null);
      return ok(toLiftWithSets(match));
    } catch (e) {
      return this.handleError('findPartnerLift', e);
    }
  }

  /**
   * Write rating / tags / note / basis / unit / each-side on an
   * existing lift - the rating that follows a set on the partner's
   * side. Only the keys present are written. A row the policy refuses
   * (not the owner's, or the partner's session already ended) comes
   * back as a failure, never a silent drop.
   */
  async updateLiftFields(
    loggedExerciseId: string,
    fields: LoggedExerciseFields,
  ): Promise<RepositoryResult<void>> {
    try {
      const snake: Record<string, unknown> = {};
      if (fields.rating !== undefined) snake.rating = fields.rating;
      if (fields.tags !== undefined) snake.tags = fields.tags;
      if (fields.note !== undefined) snake.note = fields.note;
      if (fields.setupLabel !== undefined) {
        snake.setup_label = normalizeSetupLabel(fields.setupLabel);
      }
      if (fields.loadBasis !== undefined) snake.load_basis = toLoadBasis(fields.loadBasis);
      if (fields.loadUnit !== undefined) snake.load_unit = toLoadUnit(fields.loadUnit);
      if (fields.eachSide !== undefined) snake.each_side = fields.eachSide;
      if (Object.keys(snake).length === 0) return ok(undefined);
      const { error } = await supabase
        .from(WorkoutRepository.LOGGED_EXERCISES)
        .update(snake)
        .eq('id', loggedExerciseId)
        .select('id')
        .single();
      if (error) throw error;
      return ok(undefined);
    } catch (e) {
      return this.handleError('updateLiftFields', e);
    }
  }

  // ────────────────────────────────────────────────────────────────────
  // Identity resolution
  // ────────────────────────────────────────────────────────────────────

  /**
   * Resolve an exercise NAME to an exercises row id, creating a user-
   * owned row on first log. System seed rows (user_id NULL) and the
   * user's own rows both match. The name goes through .eq() (a typed
   * filter — spaces and quotes are safe); only the user_id disjunction
   * rides the .or() string. Race-safe via retry-on-conflict.
   */
  private async resolveExerciseId(
    name: string,
    userId: ID,
  ): Promise<RepositoryResult<ID>> {
    try {
      const find = () =>
        supabase
          .from('exercises')
          .select('id')
          .eq('name', name)
          .or(`user_id.is.null,user_id.eq.${userId}`)
          .limit(1);
      const { data: existing, error: findErr } = await find();
      if (findErr) throw findErr;
      if (existing && existing.length > 0) {
        return ok(existing[0].id as ID);
      }
      const { data: created, error: insertErr } = await supabase
        .from('exercises')
        .insert({ user_id: userId, name })
        .select('id')
        .single();
      if (insertErr) {
        // Unique violation → a concurrent create won the race; re-read.
        const { data: reread, error: rereadErr } = await find();
        if (rereadErr || !reread || reread.length === 0) throw insertErr;
        return ok(reread[0].id as ID);
      }
      return ok(created.id as ID);
    } catch (e) {
      return this.handleError('resolveExerciseId', e);
    }
  }

  /** Fetch an exercise's display name by id (null when unreadable). */
  private async getExerciseName(exerciseId: ID): Promise<string | null> {
    const { data } = await supabase
      .from('exercises')
      .select('name')
      .eq('id', exerciseId)
      .maybeSingle();
    return data?.name ?? null;
  }
  // ── SET-LEVEL EDITING (the receipt's edit affordances) ────────────

  /** Update a logged set's weight/reps/note (typo corrections). */
  async updateSet(
    setId: string,
    patch: { weight?: number | null; reps?: number; note?: string | null },
  ): Promise<RepositoryResult<void>> {
    try {
      const snake: Record<string, unknown> = {};
      if (patch.weight !== undefined) snake.weight = patch.weight;
      if (patch.reps !== undefined) snake.reps = patch.reps;
      if (patch.note !== undefined) snake.note = patch.note;
      const { error } = await supabase
        .from(WorkoutRepository.LOGGED_SETS)
        .update(snake)
        .eq('id', setId);
      if (error) throw error;
      return ok(undefined);
    } catch (e) {
      return this.handleError('updateSet', e);
    }
  }

  /** Delete a logged set + renumber the siblings (position stays
   * contiguous — deleting set 1 of 3 promotes 2,3 to 1,2). With
   * `pruneEmptyLift` a lift left with no sets is removed too: a lift
   * row created by the partner's one set must not stand empty in the
   * session once that set is taken back (TRAIN TOGETHER, 2026-12-27). */
  async deleteSet(
    setId: string,
    opts: { pruneEmptyLift?: boolean } = {},
  ): Promise<RepositoryResult<void>> {
    try {
      // Find the set's exercise and position before deleting.
      const { data: target, error: findErr } = await supabase
        .from(WorkoutRepository.LOGGED_SETS)
        .select('logged_exercise_id, position')
        .eq('id', setId)
        .single();
      if (findErr) throw findErr;

      const { error } = await supabase
        .from(WorkoutRepository.LOGGED_SETS)
        .delete()
        .eq('id', setId);
      if (error) throw error;

      // Renumber: read remaining siblings, rewrite positions contiguously.
      if (target) {
        const { data: remaining } = await supabase
          .from(WorkoutRepository.LOGGED_SETS)
          .select('id, position')
          .eq('logged_exercise_id', target.logged_exercise_id)
          .order('position');
        if (remaining) {
          for (let i = 0; i < remaining.length; i++) {
            if (remaining[i].position !== i + 1) {
              await supabase
                .from(WorkoutRepository.LOGGED_SETS)
                .update({ position: i + 1 })
                .eq('id', remaining[i].id);
            }
          }
          if (opts.pruneEmptyLift && remaining.length === 0) {
            const { error: liftErr } = await supabase
              .from(WorkoutRepository.LOGGED_EXERCISES)
              .delete()
              .eq('id', target.logged_exercise_id);
            if (liftErr) {
              logger.warn('repository', `prune empty lift ${target.logged_exercise_id}: ${liftErr.message}`);
            }
          }
        }
      }
      return ok(undefined);
    } catch (e) {
      return this.handleError('deleteSet', e);
    }
  }

  /** Add a set to an existing logged exercise (the missed set). */
  async addSet(
    loggedExerciseId: string,
    data: { weight: number | null; reps: number; note?: string },
  ): Promise<RepositoryResult<void>> {
    try {
      // Position is NOT NULL (CHECK >= 1): compute max + 1.
      const { data: existing, error: posErr } = await supabase
        .from(WorkoutRepository.LOGGED_SETS)
        .select('id')
        .eq('logged_exercise_id', loggedExerciseId);
      if (posErr) throw posErr;
      // Normalize: count + 1 (not max + 1 — stored positions may
      // have gaps from earlier deletes before the renumber fix).
      const nextPosition = (existing?.length ?? 0) + 1;

      const { error } = await supabase
        .from(WorkoutRepository.LOGGED_SETS)
        .insert({
          logged_exercise_id: loggedExerciseId,
          position: nextPosition,
          weight: data.weight,
          reps: data.reps,
          note: data.note ?? null,
        });
      if (error) throw error;

      // Normalize ALL positions (heal any gaps from old data).
      const { data: all } = await supabase
        .from(WorkoutRepository.LOGGED_SETS)
        .select('id, position')
        .eq('logged_exercise_id', loggedExerciseId)
        .order('position');
      if (all) {
        for (let i = 0; i < all.length; i++) {
          if (all[i].position !== i + 1) {
            await supabase
              .from(WorkoutRepository.LOGGED_SETS)
              .update({ position: i + 1 })
              .eq('id', all[i].id);
          }
        }
      }
      return ok(undefined);
    } catch (e) {
      return this.handleError('addSet', e);
    }
  }

  /** Delete a logged exercise (cascade clears its sets). */
  async deleteLoggedExercise(
    loggedExerciseId: string,
  ): Promise<RepositoryResult<void>> {
    try {
      const { error } = await supabase
        .from(WorkoutRepository.LOGGED_EXERCISES)
        .delete()
        .eq('id', loggedExerciseId);
      if (error) throw error;
      return ok(undefined);
    } catch (e) {
      return this.handleError('deleteLoggedExercise', e);
    }
  }

  /**
   * Relabel (or merge) all logged instances of one setup for an exercise.
   * Selects id, setup_label, tags for the caller's own logged exercises of
   * that exercise name, chooses matching rows in TypeScript via
   * `selectRelabelRowIds`, and updates `setup_label` by id in chunks.
   * When `newLabel` normalizes to null, writes '' (never NULL, so legacy
   * tags never spring back).
   *
   * The count-only surface the present caller (Settings) reads. Left
   * EXACTLY as it was (its own select, unpaged): its call site and its
   * tests are untouched. The lossless, paged path is the NEW method
   * `relabelSetupTracked` below.
   */
  async relabelSetup(
    exerciseName: string,
    oldLabel: string | null,
    newLabel: string | null,
    resolveLabel: RelabelLabelResolver,
  ): Promise<RepositoryResult<number>> {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        return err('Not authenticated', RepositoryErrorCode.UNAUTHORIZED);
      }
      const userId = userData.user.id;
      const targetName = exerciseName.trim().toLowerCase();
      if (targetName.length === 0) return ok(0);

      const { data: exerciseRows, error: exErr } = await supabase
        .from('exercises')
        .select('id, name')
        .or(`user_id.is.null,user_id.eq.${userId}`);
      if (exErr) throw exErr;

      const exerciseIds = (
        (exerciseRows as Array<{ id: string; name: string }> | null) ?? []
      )
        .filter((r) => r.name.trim().toLowerCase() === targetName)
        .map((r) => r.id);
      if (exerciseIds.length === 0) return ok(0);

      const { data: rows, error: selectErr } = await supabase
        .from(WorkoutRepository.LOGGED_EXERCISES)
        .select('id, setup_label, tags, sessions!inner(user_id)')
        .in('exercise_id', exerciseIds)
        .eq('sessions.user_id', userId);
      if (selectErr) throw selectErr;

      const matchedIds = selectRelabelRowIds(
        (rows as unknown as RelabelCandidateRow[] | null) ?? [],
        oldLabel,
        resolveLabel,
      );
      if (matchedIds.length === 0) return ok(0);

      const storedLabel = formatRelabelTarget(newLabel);
      for (let i = 0; i < matchedIds.length; i += WorkoutRepository.RELABEL_CHUNK_SIZE) {
        const chunk = matchedIds.slice(i, i + WorkoutRepository.RELABEL_CHUNK_SIZE);
        const { error: updateErr } = await supabase
          .from(WorkoutRepository.LOGGED_EXERCISES)
          .update({ setup_label: storedLabel })
          .in('id', chunk);
        if (updateErr) throw updateErr;
      }

      return ok(matchedIds.length);
    } catch (e) {
      return this.handleError('relabelSetup', e);
    }
  }

  /**
   * The lossless relabel (setup continuity, Run A). Same selection and
   * same chunked write as `relabelSetup`, and in addition:
   *
   * - the select is PAGED past the database's 1,000-row response cap, so
   *   every matching row is found all time;
   * - the label every changed row resolved to BEFORE the write is kept
   *   (null for plain, a legacy row with a NULL column included), so a
   *   restore can write it back BY ROW ID — an undo after a merge moves
   *   only the rows that were moved, never the rows that already
   *   belonged to the target;
   * - a chunk that fails does not throw the knowledge away (D8): the
   *   result still reports every row that DID change and the rows left
   *   behind, with `complete: false`.
   */
  async relabelSetupTracked(
    exerciseName: string,
    oldLabel: string | null,
    newLabel: string | null,
    resolveLabel: RelabelLabelResolver,
  ): Promise<RepositoryResult<TrackedRelabelResult>> {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        return err('Not authenticated', RepositoryErrorCode.UNAUTHORIZED);
      }
      const userId = userData.user.id;
      const targetName = exerciseName.trim().toLowerCase();
      if (targetName.length === 0) {
        return ok({ total: 0, liftsWithSets: 0, changed: [], complete: true, failed: [] });
      }

      const exerciseIds = await this.resolveExerciseIdsByName(targetName, userId);
      if (exerciseIds.length === 0) {
        return ok({ total: 0, liftsWithSets: 0, changed: [], complete: true, failed: [] });
      }

      const rows = await this.selectRelabelCandidatesPaged(exerciseIds, userId);
      const matched = selectRelabelSnapshotRows(rows, oldLabel, resolveLabel);

      const storedLabel = formatRelabelTarget(newLabel);
      const changed: RelabelRowSnapshot[] = [];
      const failed: string[] = [];
      let complete = true;
      for (let i = 0; i < matched.length; i += WorkoutRepository.RELABEL_CHUNK_SIZE) {
        const chunk = matched.slice(i, i + WorkoutRepository.RELABEL_CHUNK_SIZE);
        try {
          await this.writeSetupLabelByRows(chunk, storedLabel);
        } catch (e) {
          // D8: stop at the first failed chunk — later rows still carry
          // the old label and a retry would re-find them. The knowledge
          // of what DID land is not thrown away: the result is a
          // success carrying `complete: false`, the rows that changed,
          // and the ids left behind, so a retry or a restore knows the
          // state.
          complete = false;
          for (const row of matched.slice(i)) failed.push(row.id);
          break;
        }
        for (const row of chunk) {
          changed.push({ id: row.id, previousLabel: row.previousLabel });
        }
      }

      const counts = countMatchedRows(matched);
      return ok({ ...counts, changed, complete, failed });
    } catch (e) {
      return this.handleError('relabelSetupTracked', e);
    }
  }

  /**
   * Write `setup_label` back BY ROW ID for the lifter's own rows — the
   * restore behind an UNDO. Each entry carries the label its row resolved
   * to before the relabel; plain is written as '' (never NULL, exactly
   * as `formatRelabelTarget` does) so legacy tags cannot resurface. A
   * legacy row whose column was NULL is restored as plain the same way.
   * Only rows whose id is in the list are touched. Returns how many rows
   * were restored; a chunk that fails stops the loop and the count says
   * how many landed (D8).
   */
  async restoreSetupLabels(
    rows: ReadonlyArray<RelabelRowSnapshot>,
  ): Promise<RepositoryResult<number>> {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        return err('Not authenticated', RepositoryErrorCode.UNAUTHORIZED);
      }
      if (rows.length === 0) return ok(0);
      const userId = userData.user.id;

      // The restore is BY ROW ID and for the lifter's OWN rows only.
      const owned = new Set(
        await this.selectOwnedRowIds(
          rows.map((r) => r.id),
          userId,
        ),
      );
      const scoped = rows.filter((r) => owned.has(r.id));

      // Rows are written in their given order, chunked; each chunk is
      // one label so a restore spanning several previous labels writes
      // each row its own. A failed chunk stops the loop and the count
      // says how many rows landed before it (D8).
      let restored = 0;
      for (let i = 0; i < scoped.length; i += WorkoutRepository.RELABEL_CHUNK_SIZE) {
        const chunk = scoped.slice(i, i + WorkoutRepository.RELABEL_CHUNK_SIZE);
        const byLabel = new Map<string, string[]>();
        for (const row of chunk) {
          const stored = formatRelabelTarget(row.previousLabel);
          const ids = byLabel.get(stored) ?? [];
          ids.push(row.id);
          byLabel.set(stored, ids);
        }
        for (const [storedLabel, ids] of byLabel) {
          const { error: updateErr } = await supabase
            .from(WorkoutRepository.LOGGED_EXERCISES)
            .update({ setup_label: storedLabel })
            .in('id', ids);
          if (updateErr) throw updateErr;
          restored += ids.length;
        }
      }
      return ok(restored);
    } catch (e) {
      return this.handleError('restoreSetupLabels', e);
    }
  }

  // ── LOAD BASIS (d22) — beside the relabel pair, same shape ──────────

  /**
   * The pre-write read the LOAD BASIS section prints: the setup's
   * per-side rows all time (the relabel's paged candidate read, plus
   * `load_basis`, the session id and start, and each set's id, weight
   * and reps), summarised — rows, distinct sessions, weighted sets,
   * bodyweight sets (skipped and counted) — plus the SESSIONS list
   * (`summarizeLoadBasisSessions`, newest first) the sheet scopes the
   * fix to. Computed at read; nothing is stored (design law 13).
   */
  async readSetupLoadBasis(
    exerciseName: string,
    setupLabel: string | null,
    resolveLabel: RelabelLabelResolver,
    resolveBasis: LoadBasisResolver = columnLoadBasis,
  ): Promise<RepositoryResult<SetupLoadBasisRead>> {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        return err('Not authenticated', RepositoryErrorCode.UNAUTHORIZED);
      }
      const userId = userData.user.id;
      const targetName = exerciseName.trim().toLowerCase();
      if (targetName.length === 0) {
        return ok({ ...summarizeLoadBasisRows([]), sessionList: [] });
      }
      const exerciseIds = await this.resolveExerciseIdsByName(targetName, userId);
      if (exerciseIds.length === 0) return ok({ ...summarizeLoadBasisRows([]), sessionList: [] });

      const rows = await this.selectLoadBasisCandidatesPaged(exerciseIds, userId);
      const matched = selectLoadBasisRows(rows, setupLabel, resolveLabel, resolveBasis, 'per-side');
      const matchedTotal = selectLoadBasisRows(rows, setupLabel, resolveLabel, resolveBasis, 'total');
      return ok({
        ...summarizeLoadBasisRows(matched),
        sessionList: summarizeLoadBasisSessions(matched),
        totalSummary: summarizeLoadBasisRows(matchedTotal),
        totalSessionList: summarizeLoadBasisSessions(matchedTotal),
      });
    } catch (e) {
      return this.handleError('readSetupLoadBasis', e);
    }
  }

  /**
   * Re-read one setup's history in the other load basis (d22), scoped
   * to sessions (d26), modelled line by line on `relabelSetupTracked`:
   * the same auth check, the same exercise-id lookup, the same
   * `sessions!inner(user_id)` ownership join, the same label
   * resolution, the same page and chunk sizes. Only rows whose
   * RESOLVED basis is `per-side` are candidates (the column says so, or
   * the column is absent and `resolveBasis` — the service's
   * `legacyBasisFromTags` — finds a sides tag; `selectLoadBasisRows`);
   * rows on `total` are never touched. `scope` narrows the candidates
   * to the rows whose `session_id` it lists; absent or null means every
   * matched session. By `mode`:
   * - `'read-as-total'`: `load_basis` becomes `'total'` on those row
   *   ids, chunked; the sets are not written.
   * - `'halve-numbers'`: the rows keep their basis; every logged set
   *   under them is written at half its stored weight (kg, rounded to
   *   2 decimals) BY SET ID, chunked and grouped by the written value;
   *   a set with no weight (bodyweight) is skipped and counted.
   * The report carries, per written row and per written set, the id
   * and the previous value — the exact undo's snapshot — and counts
   * only the rows in scope. A chunk that fails stops the loop: what
   * DID land is reported, `complete: false`, and `failed` names the
   * rows left untouched (D8). A barbell never has per-side rows, so it
   * lands here as an empty result with no write.
   */
  async changeSetupLoadBasisTracked(
    exerciseName: string,
    setupLabel: string | null,
    mode: LoadBasisChangeMode,
    resolveLabel: RelabelLabelResolver,
    scope?: SetupLoadBasisScope | null,
    resolveBasis: LoadBasisResolver = columnLoadBasis,
  ): Promise<RepositoryResult<TrackedLoadBasisResult>> {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        return err('Not authenticated', RepositoryErrorCode.UNAUTHORIZED);
      }
      const userId = userData.user.id;
      const targetName = exerciseName.trim().toLowerCase();
      if (targetName.length === 0) return ok(emptyLoadBasisResult(mode));

      const exerciseIds = await this.resolveExerciseIdsByName(targetName, userId);
      if (exerciseIds.length === 0) return ok(emptyLoadBasisResult(mode));

      const sourceBasis: LoadBasis =
        mode === 'read-as-per-side' || mode === 'double-numbers' ? 'total' : 'per-side';
      const rows = await this.selectLoadBasisCandidatesPaged(exerciseIds, userId);
      const matched = scopeLoadBasisRows(
        selectLoadBasisRows(rows, setupLabel, resolveLabel, resolveBasis, sourceBasis),
        scope,
      );
      const summary = summarizeLoadBasisRows(matched);

      const changedRows: LoadBasisRowSnapshot[] = [];
      const changedSets: LoadBasisSetSnapshot[] = [];
      const failed: string[] = [];
      let complete = true;
      for (let i = 0; i < matched.length; i += WorkoutRepository.RELABEL_CHUNK_SIZE) {
        const chunk = matched.slice(i, i + WorkoutRepository.RELABEL_CHUNK_SIZE);
        try {
          if (mode === 'read-as-total' || mode === 'read-as-per-side') {
            const target: LoadBasis = mode === 'read-as-total' ? 'total' : 'per-side';
            await this.writeLoadBasisByRows(chunk.map((row) => row.id), target);
            changedRows.push(...chunk.map((row) => ({ id: row.id, previousBasis: row.previousBasis })));
          } else {
            // Sets land value by value; a row counts as changed once
            // every one of its weighted sets landed.
            const landed =
              mode === 'double-numbers'
                ? await this.doubleSetsOfRows(chunk, changedSets)
                : await this.halveSetsOfRows(chunk, changedSets);
            changedRows.push(
              ...chunk
                .filter((row) => landed.has(row.id))
                .map((row) => ({ id: row.id, previousBasis: row.previousBasis })),
            );
          }
        } catch (e) {
          // D8: stop at the first failed write — the rows from this
          // chunk on still carry what they carried; a retry re-finds
          // them. What DID land is reported, never thrown away. (A row
          // with no weighted set is neither changed nor failed in the
          // halving mode: nothing was to be written for it.)
          complete = false;
          const landedIds = new Set(changedRows.map((row) => row.id));
          const pendingRows = matched
            .slice(i)
            .filter(
              (row) =>
                mode === 'read-as-total' ||
                mode === 'read-as-per-side' ||
                hasWeightedSets(row),
            );
          for (const row of pendingRows) if (!landedIds.has(row.id)) failed.push(row.id);
          break;
        }
      }

      return ok({ mode, ...summary, changedRows, changedSets, complete, failed });
    } catch (e) {
      return this.handleError('changeSetupLoadBasisTracked', e);
    }
  }

  /**
   * The exact undo behind UNDO on the LOAD BASIS result line: write
   * every previous value back BY ID, for the lifter's OWN rows only —
   * `load_basis` per logged-exercise row (chunked, one value per
   * write, `null` its own group: a legacy row goes back to having no
   * column and deriving its basis from its tags), then `weight` per
   * logged set (chunked, one value per write, ownership cut through
   * the parent row's session). Modelled on `restoreSetupLabels`.
   * Returns how many values landed; a failed chunk stops the loop and
   * the count says how many landed (D8).
   */
  async restoreSetupLoadBasis(
    snapshot: LoadBasisSnapshot,
  ): Promise<RepositoryResult<number>> {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        return err('Not authenticated', RepositoryErrorCode.UNAUTHORIZED);
      }
      const userId = userData.user.id;
      const ownedRows = new Set(
        await this.selectOwnedRowIds(
          snapshot.changedRows.map((row) => row.id),
          userId,
        ),
      );
      const rows = snapshot.changedRows.filter((row) => ownedRows.has(row.id));
      const ownedSets = new Set(
        await this.selectOwnedSetIds(
          snapshot.changedSets.map((set) => set.id),
          userId,
        ),
      );
      const sets = snapshot.changedSets.filter((set) => ownedSets.has(set.id));
      if (rows.length === 0 && sets.length === 0) return ok(0);

      let restored = 0;
      for (let i = 0; i < rows.length; i += WorkoutRepository.RELABEL_CHUNK_SIZE) {
        const chunk = rows.slice(i, i + WorkoutRepository.RELABEL_CHUNK_SIZE);
        const byBasis = new Map<LoadBasis | null, string[]>();
        for (const row of chunk) {
          const ids = byBasis.get(row.previousBasis) ?? [];
          ids.push(row.id);
          byBasis.set(row.previousBasis, ids);
        }
        for (const [basis, ids] of byBasis) {
          await this.writeLoadBasisByRows(ids, basis);
          restored += ids.length;
        }
      }
      for (let i = 0; i < sets.length; i += WorkoutRepository.RELABEL_CHUNK_SIZE) {
        const chunk = sets.slice(i, i + WorkoutRepository.RELABEL_CHUNK_SIZE);
        const byWeight = new Map<number, string[]>();
        for (const set of chunk) {
          const ids = byWeight.get(set.previousWeight) ?? [];
          ids.push(set.id);
          byWeight.set(set.previousWeight, ids);
        }
        for (const [weight, ids] of byWeight) {
          await this.writeSetWeightByIds(ids, weight);
          restored += ids.length;
        }
      }
      return ok(restored);
    } catch (e) {
      return this.handleError('restoreSetupLoadBasis', e);
    }
  }

  /** Every candidate row for the load-basis paths, paged past the
   * 1,000-row response cap exactly like the relabel's candidate read. */
  private async selectLoadBasisCandidatesPaged(
    exerciseIds: string[],
    userId: string,
  ): Promise<LoadBasisCandidateRow[]> {
    const pageSize = WorkoutRepository.RELABEL_PAGE_SIZE;
    const all: LoadBasisCandidateRow[] = [];
    for (let page = 0; page < WorkoutRepository.MAX_RELABEL_PAGES; page++) {
      const from = page * pageSize;
      const { data, error } = await supabase
        .from(WorkoutRepository.LOGGED_EXERCISES)
        .select(
          'id, session_id, setup_label, tags, load_basis, logged_sets(id, weight, reps), sessions!inner(user_id, started_at)',
        )
        .in('exercise_id', exerciseIds)
        .eq('sessions.user_id', userId)
        .order('id')
        .range(from, from + pageSize - 1);
      if (error) throw error;
      const rows = (data as unknown as LoadBasisCandidateRow[] | null) ?? [];
      all.push(...rows);
      if (rows.length < pageSize) break;
    }
    return all;
  }

  /** The lifter's OWN logged sets among `ids`, cut through their
   * parent row's session — the ownership scope every by-id set write
   * is cut to (RLS enforces it too; the explicit read keeps the
   * restore from ever naming a set the lifter does not own). Sent in
   * request-sized batches like `selectOwnedRowIds`. */
  private async selectOwnedSetIds(ids: string[], userId: string): Promise<string[]> {
    const owned: string[] = [];
    const batchSize = WorkoutRepository.RELABEL_CHUNK_SIZE;
    const pageSize = WorkoutRepository.RELABEL_PAGE_SIZE;
    for (let i = 0; i < ids.length; i += batchSize) {
      const batch = ids.slice(i, i + batchSize);
      for (let page = 0; page < WorkoutRepository.MAX_RELABEL_PAGES; page++) {
        const from = page * pageSize;
        const { data, error } = await supabase
          .from(WorkoutRepository.LOGGED_SETS)
          .select('id, logged_exercises!inner(sessions!inner(user_id))')
          .in('id', batch)
          .eq('logged_exercises.sessions.user_id', userId)
          .order('id')
          .range(from, from + pageSize - 1);
        if (error) throw error;
        const rows = (data as Array<{ id: string }> | null) ?? [];
        owned.push(...rows.map((r) => r.id));
        if (rows.length < pageSize) break;
      }
    }
    return owned;
  }

  /** One chunk's write: `load_basis` by row id (`null` clears the
   * column, so a legacy row derives its basis from its tags again).
   * Throws on error so the caller can account for exactly which rows
   * did not land. */
  private async writeLoadBasisByRows(ids: string[], basis: LoadBasis | null): Promise<void> {
    const { error } = await supabase
      .from(WorkoutRepository.LOGGED_EXERCISES)
      .update({ load_basis: basis })
      .in('id', ids);
    if (error) throw error;
  }

  /** One chunk's write: `weight` by set id, one value per write. */
  private async writeSetWeightByIds(ids: string[], weight: number): Promise<void> {
    const { error } = await supabase
      .from(WorkoutRepository.LOGGED_SETS)
      .update({ weight })
      .in('id', ids);
    if (error) throw error;
  }

  /**
   * Halve every weighted set under `rows` by set id (kg, 2 decimals),
   * chunked and grouped by the written value; sets with no weight are
   * skipped. Each landed set is pushed onto `landedSets` with its
   * previous weight. Returns the row ids whose weighted sets ALL
   * landed. Throws on the first failed write — the sets that landed
   * before it are already on `landedSets`.
   */
  private async halveSetsOfRows(
    rows: ReadonlyArray<MatchedLoadBasisRow>,
    landedSets: LoadBasisSetSnapshot[],
  ): Promise<Set<string>> {
    const pending: Array<{ rowId: string; id: string; previousWeight: number }> = [];
    for (const row of rows) {
      for (const set of row.logged_sets ?? []) {
        if (set.weight == null) continue;
        pending.push({ rowId: row.id, id: set.id, previousWeight: Number(set.weight) });
      }
    }
    const chunkSize = WorkoutRepository.RELABEL_CHUNK_SIZE;
    for (let i = 0; i < pending.length; i += chunkSize) {
      const chunk = pending.slice(i, i + chunkSize);
      const byHalf = new Map<number, string[]>();
      for (const set of chunk) {
        const half = halfWeightKg(set.previousWeight);
        const ids = byHalf.get(half) ?? [];
        ids.push(set.id);
        byHalf.set(half, ids);
      }
      for (const [half, ids] of byHalf) {
        await this.writeSetWeightByIds(ids, half);
      }
      for (const set of chunk) landedSets.push({ id: set.id, previousWeight: set.previousWeight });
    }
    const landedIds = new Set(landedSets.map((set) => set.id));
    const landedRows = new Set<string>();
    for (const row of rows) {
      if (!hasWeightedSets(row)) continue;
      const mine = (row.logged_sets ?? []).filter((set) => set.weight != null);
      if (mine.every((set) => landedIds.has(set.id))) landedRows.add(row.id);
    }
    return landedRows;
  }

  /** The double-numbers write (Q47): every weighted set under the rows
   *  is written at twice its stored weight (kg, 2 decimals), same shape
   *  as the halving write and the same exact snapshot. */
  private async doubleSetsOfRows(
    rows: ReadonlyArray<MatchedLoadBasisRow>,
    landedSets: LoadBasisSetSnapshot[],
  ): Promise<Set<string>> {
    const pending: Array<{ rowId: string; id: string; previousWeight: number }> = [];
    for (const row of rows) {
      for (const set of row.logged_sets ?? []) {
        if (set.weight == null) continue;
        pending.push({ rowId: row.id, id: set.id, previousWeight: Number(set.weight) });
      }
    }
    const chunkSize = WorkoutRepository.RELABEL_CHUNK_SIZE;
    for (let i = 0; i < pending.length; i += chunkSize) {
      const chunk = pending.slice(i, i + chunkSize);
      const byDouble = new Map<number, string[]>();
      for (const set of chunk) {
        const doubled = doubleWeightKg(set.previousWeight);
        const ids = byDouble.get(doubled) ?? [];
        ids.push(set.id);
        byDouble.set(doubled, ids);
      }
      for (const [weight, ids] of byDouble) {
        await this.writeSetWeightByIds(ids, weight);
      }
      for (const set of chunk) landedSets.push({ id: set.id, previousWeight: set.previousWeight });
    }
    const landedIds = new Set(landedSets.map((set) => set.id));
    const landedRows = new Set<string>();
    for (const row of rows) {
      if (!hasWeightedSets(row)) continue;
      const mine = (row.logged_sets ?? []).filter((set) => set.weight != null);
      if (mine.every((set) => landedIds.has(set.id))) landedRows.add(row.id);
    }
    return landedRows;
  }

  /**
   * The exact count (D4): the lifter's own rows of one movement whose
   * resolved setup label equals `label`, ALL TIME, paged past the
   * database's 1,000-row response cap. Returns every matching row and
   * the matching rows that have at least one set — the two numbers a
   * later screen shows before and after a relabel (D9).
   */
  async countSetupRows(
    exerciseName: string,
    label: string | null,
    resolveLabel: RelabelLabelResolver,
  ): Promise<RepositoryResult<RelabelCounts>> {
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        return err('Not authenticated', RepositoryErrorCode.UNAUTHORIZED);
      }
      const userId = userData.user.id;
      const targetName = exerciseName.trim().toLowerCase();
      if (targetName.length === 0) {
        return ok({ total: 0, liftsWithSets: 0 });
      }

      const exerciseIds = await this.resolveExerciseIdsByName(targetName, userId);
      if (exerciseIds.length === 0) return ok({ total: 0, liftsWithSets: 0 });

      const rows = await this.selectRelabelCandidatesPaged(exerciseIds, userId);
      const matched = selectRelabelSnapshotRows(rows, label, resolveLabel);
      return ok(countMatchedRows(matched));
    } catch (e) {
      return this.handleError('countSetupRows', e);
    }
  }

  /** The exercises rows (system seed + the lifter's own) whose name
   * matches, case-insensitively — the identity join (by NAME). */
  private async resolveExerciseIdsByName(targetName: string, userId: string): Promise<string[]> {
    const { data: exerciseRows, error: exErr } = await supabase
      .from('exercises')
      .select('id, name')
      .or(`user_id.is.null,user_id.eq.${userId}`);
    if (exErr) throw exErr;
    return (
      (exerciseRows as Array<{ id: string; name: string }> | null) ?? []
    )
      .filter((r) => r.name.trim().toLowerCase() === targetName)
      .map((r) => r.id);
  }

  /** One page of the lifter's candidate rows for these exercises. The
   * sets ride as a LEFT join on `logged_sets(id)`: an empty array is a
   * row with no sets (still a matching row — D9), a non-empty one is a
   * lift with sets. */
  private selectRelabelCandidatesPage(
    exerciseIds: string[],
    userId: string,
    from: number,
    to: number,
  ) {
    return supabase
      .from(WorkoutRepository.LOGGED_EXERCISES)
      .select('id, setup_label, tags, logged_sets(id), sessions!inner(user_id)')
      .in('exercise_id', exerciseIds)
      .eq('sessions.user_id', userId)
      .order('id')
      .range(from, to);
  }

  /**
   * Every candidate row, paged. PostgREST caps a response at 1,000 rows
   * and silently truncates past it — pages under the cap are walked
   * until a page comes back short. A stable order on `id` keeps a page
   * boundary from skipping or repeating a row.
   */
  private async selectRelabelCandidatesPaged(
    exerciseIds: string[],
    userId: string,
  ): Promise<RelabelSnapshotRow[]> {
    const pageSize = WorkoutRepository.RELABEL_PAGE_SIZE;
    const all: RelabelSnapshotRow[] = [];
    for (let page = 0; page < WorkoutRepository.MAX_RELABEL_PAGES; page++) {
      const from = page * pageSize;
      const { data, error } = await this.selectRelabelCandidatesPage(
        exerciseIds,
        userId,
        from,
        from + pageSize - 1,
      );
      if (error) throw error;
      const rows = ((data as unknown as RawSnapshotRow[] | null) ?? []).map(toSnapshotRow);
      all.push(...rows);
      if (rows.length < pageSize) break;
    }
    return all;
  }

  /**
   * The lifter's OWN logged-exercise rows among `ids` — the ownership
   * scope every by-id write is cut to. RLS already enforces this; the
   * explicit read keeps the restore from ever naming a row the lifter
   * does not own (D5) and bounds the write to what was read.
   *
   * Sent in request-sized batches (`RELABEL_CHUNK_SIZE = 100`, matching
   * the writes) so a bulk restore never exceeds the gateway URL limit on
   * `.in('id', ...)`, with each batch's response paged as before (D0).
   */
  private async selectOwnedRowIds(ids: string[], userId: string): Promise<string[]> {
    const owned: string[] = [];
    const batchSize = WorkoutRepository.RELABEL_CHUNK_SIZE;
    const pageSize = WorkoutRepository.RELABEL_PAGE_SIZE;
    for (let i = 0; i < ids.length; i += batchSize) {
      const batch = ids.slice(i, i + batchSize);
      for (let page = 0; page < WorkoutRepository.MAX_RELABEL_PAGES; page++) {
        const from = page * pageSize;
        const { data, error } = await supabase
          .from(WorkoutRepository.LOGGED_EXERCISES)
          .select('id, sessions!inner(user_id)')
          .in('id', batch)
          .eq('sessions.user_id', userId)
          .order('id')
          .range(from, from + pageSize - 1);
        if (error) throw error;
        const rows = (data as Array<{ id: string }> | null) ?? [];
        owned.push(...rows.map((r) => r.id));
        if (rows.length < pageSize) break;
      }
    }
    return owned;
  }

  /** One chunk's write: `setup_label` by row id. Throws on error so the
   * caller can account for exactly which rows did not land. */
  private async writeSetupLabelByRows(
    chunk: ReadonlyArray<RelabelRowSnapshot & { id: string }>,
    storedLabel: string,
  ): Promise<void> {
    const { error } = await supabase
      .from(WorkoutRepository.LOGGED_EXERCISES)
      .update({ setup_label: storedLabel })
      .in('id', chunk.map((r) => r.id));
    if (error) throw error;
  }
}

// ──────────────────────────────────────────────────────────────────────
// Mappers
// ──────────────────────────────────────────────────────────────────────

function toLoadBasis(raw: string | null | undefined): LoadBasis | null {
  if (raw === 'total' || raw === 'per-side') return raw;
  return null;
}

/** The stored equipment unit: 'lb' or 'kg', else null (a row saved
 *  before the column, or anything but the vocabulary). Vocabulary lives
 *  in TS (WeightUnit), never a CHECK constraint. */
export function toLoadUnit(raw: string | null | undefined): WeightUnit | null {
  if (raw === 'lb' || raw === 'kg') return raw;
  return null;
}

/** Run 20a - the stored sides fact: true or false exactly as the column
 *  has it, else null (a row saved before the column). The lift's default
 *  is resolved in the service layer (`defaultEachSide`), never here. */
export function toEachSide(raw: boolean | null | undefined): boolean | null {
  return typeof raw === 'boolean' ? raw : null;
}

/**
 * Pure row-selection helper for `relabelSetup` (unit-tested without a DB).
 * Compares each row's resolved setup label against normalized `oldLabel`
 * case-insensitively after whitespace collapse. `oldLabel` normalizing to
 * null targets plain setups. `resolveLabel` is required so legacy rows
 * with `setup_label = null` and non-empty `tags` are never silently read
 * as plain.
 */
export function selectRelabelRowIds(
  rows: ReadonlyArray<RelabelCandidateRow>,
  oldLabel: string | null,
  resolveLabel: RelabelLabelResolver,
): string[] {
  const target = normalizeSetupLabel(oldLabel)?.toLowerCase() ?? null;
  const matched: string[] = [];
  for (const row of rows) {
    const current = normalizeSetupLabel(resolveLabel(row))?.toLowerCase() ?? null;
    if (current === target) {
      matched.push(row.id);
    }
  }
  return matched;
}

  /**
   * Pure target value written to `logged_exercises.setup_label` during
   * relabel. When `newLabel` normalizes to null, returns `''` (never NULL,
   * because NULL means "derive from tags" and legacy rows would spring back).
   */
  export function formatRelabelTarget(newLabel: string | null): string {
    return normalizeSetupLabel(newLabel) ?? '';
  }

  /** The two counts of a matched set of rows: every row, and the rows
   * that have at least one set. */
  export function countMatchedRows(
    matched: ReadonlyArray<{ hasSets: boolean }>,
  ): RelabelCounts {
    return {
      total: matched.length,
      liftsWithSets: matched.filter((row) => row.hasSets).length,
    };
  }

  /** The exact undo's input cut out of a tracked result: the mode and
 * every value the write replaced, nothing else. */
export function loadBasisSnapshotOf(result: LoadBasisSnapshot): LoadBasisSnapshot {
  return { mode: result.mode, changedRows: result.changedRows, changedSets: result.changedSets };
}

/** The stored weight halved for the `halve-numbers` write (kg, kept
   * to 2 decimals — the precision the column already carries; the
   * nudge keeps a stored 2.53 at 1.27, not 1.26). */
  export function halfWeightKg(weightKg: number): number {
    return Math.round(weightKg * 50 + 1e-9) / 100;
  }

/** The stored weight doubled for the `double-numbers` write (Q47; kg, 2
 *  decimals). */
export function doubleWeightKg(weightKg: number): number {
  return Math.round(weightKg * 200 + 1e-9) / 100;
}

  function hasWeightedSets(row: Pick<LoadBasisCandidateRow, 'logged_sets'>): boolean {
    return (row.logged_sets ?? []).some((set) => set.weight != null);
  }

  /**
   * Pure selection for the load-basis paths (d22, d26): every row whose
   * resolved label equals `setupLabel` (the same comparison
   * `selectRelabelSnapshotRows` makes) AND whose RESOLVED basis is
   * `per-side` — the column says so, OR the column is absent and
   * `resolveBasis` (the service's `legacyBasisFromTags`, the one
   * resolver the app reads by) finds a sides tag. A row on `total`, or
   * with neither a column nor a sides tag, is never a candidate —
   * total rows are never touched. Each match carries the basis its
   * COLUMN carried (`previousBasis`: 'per-side', or null for a tagged
   * legacy row), for the undo.
   */
  export function selectLoadBasisRows(
    rows: ReadonlyArray<LoadBasisCandidateRow>,
    setupLabel: string | null,
    resolveLabel: RelabelLabelResolver,
    resolveBasis: LoadBasisResolver = columnLoadBasis,
    basis: LoadBasis = 'per-side',
  ): MatchedLoadBasisRow[] {
    const target = normalizeSetupLabel(setupLabel)?.toLowerCase() ?? null;
    const matched: MatchedLoadBasisRow[] = [];
    for (const row of rows) {
      const resolved = normalizeSetupLabel(resolveLabel(row)) ?? null;
      if ((resolved?.toLowerCase() ?? null) !== target) continue;
      if (resolveBasis(row) !== basis) continue;
      matched.push({ ...row, previousBasis: toLoadBasis(row.load_basis) });
    }
    return matched;
  }

  /** Pure scoping for the tracked change (d26): the matched rows whose
   * `session_id` the scope lists, in the matched order. An absent or
   * null scope keeps every matched row (today's behaviour); a scope
   * naming no session keeps none (nothing is written, nothing counted). */
  export function scopeLoadBasisRows(
    matched: ReadonlyArray<MatchedLoadBasisRow>,
    scope: SetupLoadBasisScope | null | undefined,
  ): MatchedLoadBasisRow[] {
    if (scope == null) return [...matched];
    const ids = new Set(scope.sessionIds);
    return matched.filter((row) => ids.has(row.session_id));
  }

  /** The fact line's counts from the matched per-side rows, computed
   * at read: rows, distinct sessions, weighted sets, and bodyweight
   * sets. (The latest figure itself comes from `summarizeLoadBasisSessions`
   * below, or from the setup row the screen already holds.) */
  export function summarizeLoadBasisRows(
    matched: ReadonlyArray<LoadBasisCandidateRow>,
  ): SetupLoadBasisSummary {
    const sessions = new Set<string>();
    let sets = 0;
    let bodyweightSets = 0;
    for (const row of matched) {
      sessions.add(row.session_id);
      for (const set of row.logged_sets ?? []) {
        if (set.weight == null) {
          bodyweightSets += 1;
          continue;
        }
        sets += 1;
      }
    }
    return {
      rows: matched.length,
      sessions: sessions.size,
      sets,
      bodyweightSets,
    };
  }

  /** The SESSIONS list (d26) from the matched per-side rows, computed
   * at read: one entry per session, NEWEST FIRST (by the session's
   * stored start; a session with no parseable start sorts last, in
   * meeting order), each with its set counts and its top set by the
   * trajectory's rule (`topSetOf` in setupPlan: the heaviest set, its
   * reps; equal weight, more reps wins). */
  export function summarizeLoadBasisSessions(
    matched: ReadonlyArray<LoadBasisCandidateRow>,
  ): SetupLoadBasisSession[] {
    const bySession = new Map<string, SetupLoadBasisSession>();
    for (const row of matched) {
      const startedAt = row.sessions?.started_at ?? '';
      let entry = bySession.get(row.session_id);
      if (!entry) {
        entry = { sessionId: row.session_id, startedAt, sets: 0, weightedSets: 0, latestWeightKg: null, latestReps: null };
        bySession.set(row.session_id, entry);
      }
      for (const set of row.logged_sets ?? []) {
        entry.sets += 1;
        if (set.weight == null) continue;
        entry.weightedSets += 1;
        const weight = Number(set.weight);
        const reps = set.reps ?? 0;
        if (
          entry.latestWeightKg == null ||
          weight > entry.latestWeightKg ||
          (weight === entry.latestWeightKg && reps > (entry.latestReps ?? 0))
        ) {
          entry.latestWeightKg = weight;
          entry.latestReps = set.reps ?? null;
        }
      }
    }
    const ms = (startedAt: string): number => {
      const parsed = Date.parse(startedAt);
      return Number.isFinite(parsed) ? parsed : NaN;
    };
    return [...bySession.values()]
      .map((session, index) => ({ session, index, ms: ms(session.startedAt) }))
      .sort((a, b) => {
        if (Number.isFinite(a.ms) && Number.isFinite(b.ms) && a.ms !== b.ms) return b.ms - a.ms;
        if (Number.isFinite(a.ms) !== Number.isFinite(b.ms)) return Number.isFinite(a.ms) ? -1 : 1;
        return a.index - b.index;
      })
      .map((entry) => entry.session);
  }

  /** Raw paged row -> snapshot row: `hasSets` is simply "any set rode along". */
  export function toSnapshotRow(row: RawSnapshotRow): RelabelSnapshotRow {
    return {
      id: row.id,
      setup_label: row.setup_label,
      tags: row.tags,
      hasSets: (row.logged_sets?.length ?? 0) > 0,
    };
  }

  /**
   * Pure selection for the TRACKED relabel: every row whose resolved label
   * equals `oldLabel` (the same comparison `selectRelabelRowIds` makes),
   * each carrying the label it resolved to — `null` for plain, including
   * a legacy row whose column is NULL. That resolved label is what the
   * restore writes back, so an undo is lossless.
   */
  export function selectRelabelSnapshotRows(
    rows: ReadonlyArray<RelabelSnapshotRow>,
    oldLabel: string | null,
    resolveLabel: RelabelLabelResolver,
  ): MatchedRelabelRow[] {
    const target = normalizeSetupLabel(oldLabel)?.toLowerCase() ?? null;
    const matched: MatchedRelabelRow[] = [];
    for (const row of rows) {
      const resolved = normalizeSetupLabel(resolveLabel(row)) ?? null;
      if ((resolved?.toLowerCase() ?? null) === target) {
        matched.push({ ...row, previousLabel: resolved });
      }
    }
    return matched;
  }

function toSession(row: SessionRow): TrainingSession {
  return {
    id: row.id,
    userId: row.user_id,
    startedAt: row.started_at,
    note: row.note,
    splitDay: row.split_day,
    ...(row.plan !== undefined ? { plan: row.plan } : {}),
    ...(row.live_draft !== undefined
      ? { liveDraft: (row.live_draft as LiveDraftSnapshot | null) ?? null }
      : {}),
  };
}

/**
 * Raw row -> domain mapping (D2: dumb about legacy rows — no tag mapping;
 * preserves '' verbatim so explicitly-plain relabeled rows never fall back
 * to legacy tags in the pure layer).
 */
export function toLoggedExercise(row: LoggedExerciseRow): LoggedExercise {
  // The rating rides as raw text; the vocabulary owns itself in TS.
  return {
    id: row.id,
    sessionId: row.session_id,
    exerciseId: row.exercise_id,
    position: row.position,
    tags: row.tags ?? [],
    setupLabel: row.setup_label ?? null,
    loadBasis: toLoadBasis(row.load_basis),
    loadUnit: toLoadUnit(row.load_unit),
    eachSide: toEachSide(row.each_side),
    note: row.note,
    rating: (row.rating as LoggedExercise['rating']) ?? null,
    // TRAIN TOGETHER (P1): who typed the row (null = the owner).
    loggedBy: row.logged_by ?? null,
    targetRange: row.target_range ?? null,
  };
}

/** One lift row with its sets expanded (the shape both the session
 *  detail and `findPartnerLift` return). */
function toLiftWithSets(
  row: LoggedExerciseRow & { logged_sets: LoggedSetRow[] },
): LoggedExerciseWithSets {
  return {
    ...toLoggedExercise(row),
    exerciseName: row.exercise?.name ?? '',
    sets: (row.logged_sets ?? [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map(toSet),
  };
}

/**
 * DTO -> wire insert mapping (D4 + D5).
 * - Old-shape DTO (neither `setupLabel` nor `loadBasis` present): saves
 *   NULL for both columns and preserves `tags` so it reads as a legacy row.
 * - New-shape DTO: writes normalized `setup_label` (null when absent or
 *   empty), `load_basis` ('total' when absent), `load_unit` (the DTO's
 *   unit, or null for a caller that does not know it), `each_side` (the
 *   DTO's resolved sides, run 20a; null for a caller that does not know
 *   it), and `tags: []`.
 */
export function toLoggedExerciseInsert(
  sessionId: string,
  exerciseId: string,
  input: LoggedExerciseInputDTO,
): LoggedExerciseInsertRow {
  const isLegacyDto =
    input.setupLabel === undefined && input.loadBasis === undefined;

  return {
    session_id: sessionId,
    exercise_id: exerciseId,
    position: input.position,
    // A new-shape row keeps the tags a caller sends on purpose (Q13: the
    // partner swap marker); the save path sends none and writes [].
    tags: input.tags ?? [],
    setup_label: isLegacyDto ? null : normalizeSetupLabel(input.setupLabel),
    load_basis: isLegacyDto ? null : (toLoadBasis(input.loadBasis) ?? 'total'),
    load_unit: isLegacyDto ? null : toLoadUnit(input.loadUnit),
    each_side: isLegacyDto ? null : (input.eachSide ?? null),
    note: input.note ?? null,
    // Spread-omitted when unrated: the column rides the
    // 20270410000000 migration and only rated rows touch it.
    ...(input.rating ? { rating: input.rating } : {}),
    ...(input.targetRange != null ? { target_range: input.targetRange } : {}),
  };
}

function toSet(row: LoggedSetRow): LoggedSet {
  return {
    id: row.id,
    loggedExerciseId: row.logged_exercise_id,
    position: row.position,
    reps: row.reps,
    weight: Number(row.weight),
    note: row.note,
  };
}

function toCardio(row: LoggedCardioRow): LoggedCardio {
  return {
    id: row.id,
    sessionId: row.session_id,
    station: row.station as CardioStationKey,
    durationSec: row.duration_sec,
    level: row.level == null ? null : Number(row.level),
    speedKmh: row.speed_kmh == null ? null : Number(row.speed_kmh),
    distanceM: row.distance_m,
    kcal: row.kcal,
    note: row.note,
  };
}

function toSessionWithDetails(row: SessionRow & {
  logged_exercises: Array<LoggedExerciseRow & { logged_sets: LoggedSetRow[] }>;
  logged_cardio?: LoggedCardioRow[] | null;
}): SessionWithDetails {
  return {
    ...toSession(row),
    cardio: (row.logged_cardio ?? []).map(toCardio),
    exercises: (row.logged_exercises ?? [])
      .slice()
      .sort((a, b) => a.position - b.position)
      .map(toLiftWithSets),
  };
}

// Singleton — the daily-driver access path.
export const workoutRepository = new WorkoutRepository();