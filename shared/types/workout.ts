// shared/types/workout.ts
// Domain types for the logging chain:
//   sessions → logged_exercises → logged_sets
//            → logged_cardio (duration-first work — pass C1)
// Owned by WorkoutRepository. SessionWithDetails is the composite view
// the UI consumes (detail screen, history list, progression reads).
//
// Design rules:
//   - Raw facts only. No derived values (duration, PRs, streaks are
//     computed at read time), no target/planning columns, no completion
//     flags — a logged_sets row IS a completed set, a logged_cardio row
//     IS a machine sitting.
//   - Realization context (grip, attachment, machine, stance, execution
//     style) is captured as free-form tags on logged_exercises.

import type { ID } from './api';
import type { CardioStationKey } from '../exercises/cardio';
import type { WeightUnit } from './profile';

/** Training session header. AM and PM are two separate rows. */
export interface TrainingSession {
  id: ID;
  userId: ID;
  startedAt: string;
  note: string | null;
  /** Day-of-split (1..4) this session realized; null for ad-hoc sessions. */
  splitDay: number | null;
  /** Q15: the planned stations of a running session as its owner published
   *  them (sessions.plan) - null when none was published, absent on a
   *  project where the migration is not applied yet. */
  plan?: SessionPlanStation[] | null;
  /** Q47b: the owner's running draft snapshot (sessions.live_draft) -
   *  the partner's live read of the owner's own sets and rating. */
  liveDraft?: LiveDraftSnapshot | null;
}

/** One committed set of a live draft snapshot (kg, as stored). */
export interface LiveDraftSet {
  reps: number;
  weight: number;
  note?: string | null;
}

/** One station of the running draft as the partner reads it live. */
export interface LiveDraftStation {
  exerciseName: string;
  setupLabel: string | null;
  loadBasis: LoadBasis;
  loadUnit: WeightUnit | null;
  eachSide: boolean | null;
  rating: EffortRating | null;
  sets: LiveDraftSet[];
}

/** Q47b: the running draft on the session row. */
export interface LiveDraftSnapshot {
  stations: LiveDraftStation[];
  /** The build that published it (`appBuildId`: the hash of the entry
   *  script the phone loaded), so the partner's phone can compare
   *  builds. Optional: the store's builder publishes without it and
   *  rows written before it carry none - null when unknown. */
  build?: string | null;
}

/** One planned station of a running session (Q15, sessions.plan). */
export interface SessionPlanStation {
  position: number;
  exerciseName: string;
  setupLabel: string | null;
}

/**
 * Exercise entry within a session. `tags` is the ONLY context mechanism —
 * normalized free-form strings (e.g. 'rope', 'captains-chair',
 * 'eccentric', 'column-3'), autocomplete-sourced from the user's own
 * history + the program's suggested tags.
 */
export interface LoggedExercise {
  id: ID;
  sessionId: ID;
  exerciseId: ID;
  position: number; // 1-indexed
  tags: string[];
  /** Per-setup label (null on legacy rows -> derive from tags; '' = explicitly plain). */
  setupLabel: string | null;
  /** Stored load basis ('total' | 'per-side'; null on legacy rows -> derive from tags). */
  loadBasis: LoadBasis | null;
  /** The unit printed on the equipment, the one the lifter typed in
   *  ('lb' | 'kg'; null on rows saved before the unit was carried, and
   *  the station then reads in the lifter's own unit). Storage stays kg. */
  loadUnit: WeightUnit | null;
  /** EACH SIDE (run 20a): true when a rep of this lift is done on each
   *  side (each leg, each arm), so its volume counts both sides. Null on
   *  rows saved before the column: the lift's default decides
   *  (`defaultEachSide`), and no row is rewritten. Strength never reads
   *  it - only volume does. */
  eachSide: boolean | null;
  note: string | null;
  /** THE PROGRESSION RATING — the station's verdict on its weight
   *  (light / right / heavy; the notebook's + ✓ −). Drives the
   *  progression engine's ladder replay; null = unrated (pre-engine
   *  history, or the lifter skipped the prompt). */
  rating: EffortRating | null;
  /** TRAIN TOGETHER (P1): who typed the row - the linked partner's
   *  id when the partner logged it into the owner's running session,
   *  null for the owner's own rows and every row saved before the
   *  column. Optional only so fixtures built before it stay valid;
   *  the repository always fills it. */
  loggedBy?: ID | null;
  /** Q33: the Today range the station printed when the row was saved
   *  (`rangeLabel` text, e.g. '10–12'); null on rows saved before the
   *  column. A note on a range move, never an input to the plan.
   *  Optional only so fixtures built before it stay valid. */
  targetRange?: string | null;
}

/** How a logged set's weight is entered: combined total load or per-side
 * (one limb / one dumbbell). Vocabulary lives in TS, never a DB CHECK. */
export type LoadBasis = 'total' | 'per-side';

/** The station's verdict on its weight — the progression rating
 * (the notebook's + ✓ −). Vocabulary lives here with the rest of the
 * raw-fact shapes; the engine consumes it. */
export type EffortRating = 'light' | 'right' | 'heavy';

/** A completed set. Reps + weight + optional note; nothing else. */
export interface LoggedSet {
  id: ID;
  loggedExerciseId: ID;
  position: number; // 1-indexed
  reps: number;
  weight: number;
  note: string | null;
}

// ──────────────────────────────────────────────────────────────────────
// Composite views (UI-facing)
// ──────────────────────────────────────────────────────────────────────

/** Logged exercise with the parent exercise name + its sets expanded. */
export interface LoggedExerciseWithSets extends LoggedExercise {
  exerciseName: string;
  sets: LoggedSet[];
}

/** Full session for the detail screen: header + nested exercises + cardio. */
export interface SessionWithDetails extends TrainingSession {
  exercises: LoggedExerciseWithSets[];
  cardio: LoggedCardio[];
}

/**
 * A cardio machine sitting — one row per sitting (treadmill run, bike
 * block, stair climb, loop walk). Duration is the one required
 * quantity; the rest are what the machine told you. Stations/fields
 * vocabulary lives in shared/exercises/cardio.ts, never the schema.
 */
export interface LoggedCardio {
  id: ID;
  sessionId: ID;
  station: CardioStationKey;
  durationSec: number;
  /** The machine's intensity dial (incline % / resistance / level). */
  level: number | null;
  speedKmh: number | null;
  distanceM: number | null;
  kcal: number | null;
  note: string | null;
}

// ──────────────────────────────────────────────────────────────────────
// DTOs
// ──────────────────────────────────────────────────────────────────────

/** Payload for a single set in a logSession call. */
export interface LoggedSetInputDTO {
  reps: number;
  weight: number;
  note?: string | null;
}

/**
 * Payload for a single exercise entry. The exercise is referenced by
 * NAME — the repository resolves it to an exercises row, creating one on
 * first log (identity is coarse; name is the join key).
 */
export interface LoggedExerciseInputDTO {
  exerciseName: string;
  position: number;
  tags?: string[];
  setupLabel?: string | null;
  loadBasis?: LoadBasis | null;
  /** The unit the lifter typed in; null when the caller does not know it. */
  loadUnit?: WeightUnit | null;
  /** Run 20a - the station's resolved sides (true: a rep on each side,
   *  volume counts both). The save writes the effective value, never
   *  null; null only when the caller does not know it. */
  eachSide?: boolean | null;
  note?: string | null;
  /** The progression rating (light / right / heavy); omit when unrated. */
  rating?: EffortRating | null;
  /** Q33: the Today range the station printed for this session
   *  (`rangeLabel` text); omit when the caller does not know it. */
  targetRange?: string | null;
  sets: LoggedSetInputDTO[];
}

/** One cardio sitting's payload (station key + machine values). */
export interface CardioInputDTO {
  station: CardioStationKey;
  durationSec: number;
  level?: number | null;
  speedKmh?: number | null;
  distanceM?: number | null;
  kcal?: number | null;
  note?: string | null;
}

/** Composite payload for logging a complete session. */
export interface LogSessionDTO {
  /** TRAIN TOGETHER (P1): the server row's id when the session was
   *  started on the server (a lifter with a linked partner) - the save
   *  upserts into that row and ignores the duplicate. Absent on the
   *  plain path: the database generates the id, as before. */
  id?: ID;
  startedAt: string;
  splitDay?: number | null;
  note?: string | null;
  exercises: LoggedExerciseInputDTO[];
  /** Cardio sittings in this session (order preserved). */
  cardio?: CardioInputDTO[];
}

/** Payload for updating a session header post-completion. */
export interface SessionUpdateDTO {
  note?: string | null;
}
