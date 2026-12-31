// stores/workoutStore.ts
// Active session state. The draft PERSISTS locally (SE2: non-secret
// ephemeral workout state) so a reload, an OS kill, or a dead zone
// mid-gym never loses a live session — the constitutional SE2 claim,
// now true. On completion, the useLogSession mutation flushes it to
// the DB (offline FINISH rides the session save queue). The 5 SECTION
// markers below are load-bearing: audit-state (D10) flags any Zustand
// store missing them.

// =============================================================================
// SECTION: Loading
// isSaving — true while the logSession mutation is in flight.
// =============================================================================

// =============================================================================
// SECTION: Error
// sessionError — last in-session error (save failure, set-add failure).
// =============================================================================

// =============================================================================
// SECTION: Modals
// (No modal state — session UI doesn't use modals.)
// =============================================================================

// =============================================================================
// SECTION: Selection
// selectedExerciseLocalId — which exercise the user is currently logging.
// =============================================================================

// =============================================================================
// SECTION: UI
// draft — the in-progress session (header + exercises + sets). Reset to
// null after a successful save. sessionStartedAt drives the live timer.
// =============================================================================

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { zustandStorage } from '../utils/storage';
import { fromDisplayWeight, getDaysBetween, weightStep } from '../utils';
import type { SessionMode } from '../constants';
import type {
  EffortRating,
  LiveDraftSnapshot,
  LiveProgram,
  LoadBasis,
  LoggedExerciseInputDTO,
  LogSessionDTO,
  PreferredSplit,
  ProgramSlotOverride,
  SessionPlanStation,
  WeightUnit,
} from '../shared/types';
import type { ProgramEdition, ResolvedSlot, SessionWindow } from '../shared/exercises/splits';
import { RepositoryErrorCode, type LoadBasisChangeMode } from '../utils/supabase/repositories';
import { SYSTEM_EXERCISES, SYSTEM_EXERCISES_BY_SLUG } from '../shared/exercises/data';
import { CARDIO_STATIONS, type CardioStationKey } from '../shared/exercises/cardio';
import { WorkoutService, sessionSaveQueue, swapTagName } from '../services';
import { useAuthStore } from './authStore';
import { useNetworkStore } from './networkStore';
import {
  applyDeloadToPlan,
  defaultLoadBasis,
  derivePlan,
  deriveSetupList,
  legacyBasisFromTags,
  legacySetupFromTags,
  liveSlotKey,
  normalizeLoadBasis,
  normalizeSetupLabel,
  programWindows,
  rangeLabel,
  resolveDefaultSetup,
  resolveEachSide,
  resolveLiveSlots,
  resolveStationUnit,
  setupKey,
  relabelDraftSetupWithIds,
  restoreDraftSetupByIds,
  rebaseDraftSetupLoadBasis,
  restoreDraftSetupLoadBasis,
  type DraftLoadBasisBlockSnapshot,
  type PlanSession,
  type SetupSummary,
} from '../services';

/** Client-only draft set (no server id yet). */
export interface DraftSet {
  localId: string;
  position: number;
  reps: number | null;
  weight: number | null;
  note: string | null;
}

/** Client-only draft exercise (no server id yet). */
export interface DraftExercise {
  localId: string;
  /** data.ts catalog slug — display lookup key ('' for ad-hoc adds).
   *  Plain string: swaps can bring in any catalog entry, not just the
   *  26 split keys the ExerciseKey union covers. */
  exerciseSlug: string;
  /** Coarse identity name — the join key used at save time. */
  exerciseName: string;
  position: number;
  /** Authored setup label from the program slot (null = plain or ad-hoc). */
  authoredLabel: string | null;
  /** Per-setup label (null = plain setup). */
  setupLabel: string | null;
  /** Stored load basis ('total' or 'per-side'). */
  loadBasis: LoadBasis;
  /** The unit printed on the equipment ('lb' or 'kg'). Null until the
   *  lifter chooses one on the station: the station then reads in the
   *  setup's own unit, else the lifter's, and the save writes that
   *  resolved unit - a new row never saves null. */
  loadUnit: WeightUnit | null;
  /** EACH SIDE (run 20a): true when a rep is done on each side and the
   *  volume counts both. Null: not chosen (no control until run 20b) -
   *  the station resolves it (the setup's most recent row's stored
   *  fact, else the lift's default), and the save writes that resolved
   *  value - a new row never saves null. */
  eachSide: boolean | null;
  /** True once the lifter chose setup/basis by hand (or seeded from a
   *  continued session), so late-arriving history never overwrites it. */
  setupTouched?: boolean;
  /** Programmed Rx label (e.g. '3 × 8–10') — display only, never saved. */
  targetRx: string | null;
  /** THE PROGRESSION RATING — the station's verdict (light/right/heavy);
   *  one choice, set from the station's rating row after the work. */
  rating: EffortRating | null;
  note: string | null;
  sets: DraftSet[];
}

/** Optional synchronous context for resolving default setup & basis. */
export interface SetupResolutionContext {
  sessions?: ReadonlyArray<PlanSession>;
  overrides?: Readonly<Record<string, ProgramSlotOverride>>;
  /** Optional window override when appending the other window's slots. */
  window?: SessionWindow;
}

/** Client-only draft session (no server id yet). */
export interface DraftSession {
  date: string;
  /**
   * THE LIVE PROGRAM the session runs under — the editions, an authored
   * starter, or a generated board (by seed). Client-side picker
   * context — not persisted to the DB; only `day` survives a save.
   */
  program: LiveProgram;
  /**
   * Day-of-split 1..rotation — persisted as sessions.split_day. Null =
   * the ad-hoc continuation of an ad-hoc day (the receipt's CONTINUE
   * verb: the day continues as a NEW block; a settled session never
   * reopens).
   */
  day: number | null;
  /**
   * True = the draft NEVER hydrates from the program (useFloorSession
   * auto-fills empty drafts from the split; a continuation block opens
   * with fresh stations instead — the wood-chops case).
   */
  adHoc: boolean;
  /** AM vs PM — planning-time context for twoADay; not persisted. */
  sessionMode: SessionMode;
  notes: string | null;
  exercises: DraftExercise[];
  /** Cardio stations in this session (duration-first work — pass C1). */
  cardio: DraftCardioStation[];
  /**
   * TRAIN TOGETHER (P1, owner decision 2026-12-22): the server row's
   * id once the session was started ON THE SERVER - which happens at
   * Start Workout for a lifter with a linked partner, so the partner
   * can log into it while it runs. The save upserts into that row and
   * the reset ends it. Null = today's path (no row until the save):
   * a lifter without a partner, a guest, a start the server refused.
   * Optional only so fixtures built before it stay valid; the store
   * always writes it.
   */
  serverSessionId?: string | null;
  /**
   * TRAIN TOGETHER (P2, owner decision 2026-12-22): the partner's
   * RUNNING session attached to the workout screen - the one the dock's
   * switch logs into on the partner's side. Set by the way in (P3),
   * cleared when the partner's session ends (after the typed sets are
   * flushed). Null = no switch on the Floor. Optional only so fixtures
   * built before it stay valid; the store always writes it.
   */
  partnerSessionId?: string | null;
  /** Q14: the partner's swap rows already applied to this draft, so a
   *  swap carries over once. Optional only so older fixtures stay valid. */
  appliedPartnerSwapIds?: string[];
  /**
   * TRAIN TOGETHER (Q6, the switch appears by itself): the intent to
   * train together, set by the way in on Home whether or not the
   * partner's session runs yet. While it is set and the draft holds no
   * partner session, the Floor attaches the partner's session the
   * moment it runs (Q5's re-read brings the news) and prints one muted
   * line while it does not. Cleared when the partner's session ends
   * and by detachPartnerSession. False = nothing waits. Optional only
   * so fixtures built before it stay valid; the store always writes it.
   */
  trainTogetherWanted?: boolean;
  /** Q16: the intent to do the partner's day, set by Home's row - on
   *  the open draft, else pending until the next session opens. The
   *  Floor applies it the moment the partner's plan is known. */
  adoptPartnerDayWanted?: boolean;
  /** Q16: the partner's day was adopted into this draft - the stations
   *  are hers; a new session starts without it. */
  adoptedPartnerDay?: boolean;
  /** A station out of sync (owner, 2026-12-28): the lifts shared by hand
   *  - "Share this station anyway" - lowercased names. The Floor reads
   *  them as shared whatever her session says, for this session.
   *  Optional only so fixtures built before it stay valid; the store
   *  always writes it. */
  forcedSharedMovements?: string[];
}

/** True when the draft holds no logged work (no set, no cardio
 *  sitting): the reset of such a draft is a DISCARD, never a finish
 *  (the save refuses an empty session). */
/** One committed cardio sitting (armed expression → row at LOG). */
export interface DraftCardioRow {
  localId: string;
  durationSec: number;
  level: number | null;
  speedKmh: number | null;
  distanceM: number | null;
  kcal: number | null;
}

/** A cardio station's draft: the armed expression + committed rows. */
export interface DraftCardioStation {
  localId: string;
  station: CardioStationKey;
  /** The dock's armed fields — one armed at a time (the one-field law). */
  armed: {
    durationSec: number | null;
    level: number | null;
    speedKmh: number | null;
    laps: number | null;
    distanceM: number | null;
    kcal: number | null;
  };
  rows: DraftCardioRow[];
}

interface WorkoutState {
  // SECTION: Loading
  isSaving: boolean;
  setSaving: (saving: boolean) => void;

  // SECTION: Error
  sessionError: string | null;
  setSessionError: (error: string | null) => void;

  // SECTION: Modals
  // (intentionally empty)

  // SECTION: Selection
  selectedExerciseLocalId: string | null;
  selectExercise: (localId: string | null) => void;

  // SECTION: UI
  draft: DraftSession | null;
  sessionStartedAt: string | null;
  isSessionActive: boolean;
  startSession: (init: {
    date?: string;
    /** Optional real start instant override for deterministic clock injection. */
    startedAt?: string;
    program: LiveProgram;
    day: number | null;
    sessionMode?: SessionMode;
    /** Open with fresh stations — no split hydration (continuations). */
    adHoc?: boolean;
  }) => void;
  /**
   * CONTINUE THE DAY (the receipt's verb): a NEW block seeded with the
   * continued session's OWN stations — names + setup + the program's Rx
   * where the slot resolves — with FRESH set rows (the settled block's
   * history stays on its receipt). Cardio stations seed as machines.
   */
  continueSession: (init: {
    program: LiveProgram;
    day: number | null;
    sessionMode: SessionMode;
    exercises: Array<{
      exerciseName: string;
      exerciseSlug: string;
      setupLabel?: string | null;
      loadBasis?: LoadBasis;
      loadUnit?: WeightUnit | null;
      /** Run 20a - the continued station's sides carry with its unit. */
      eachSide?: boolean | null;
      targetRx: string | null;
      sets?: Array<{ weight: number | null; reps: number }>;
    }>;
    cardio: CardioStationKey[];
  }) => void;
  addExerciseToDraft: (
    exercise: {
      exerciseName: string;
      exerciseSlug?: string;
      targetRx?: string | null;
      setupLabel?: string | null;
      loadBasis?: LoadBasis;
    },
    sessions?: ReadonlyArray<PlanSession>,
  ) => string;
  /**
   * Bulk-populate the draft from the program's split slots. Resolves each
   * station's default setup label and load basis synchronously from the
   * cached history and program overrides. The caller MUST guard with
   * `draft.exercises.length === 0` — this overwrites unconditionally.
   */
  hydrateFromSplit: (
    slots: ResolvedSlot[],
    context?: SetupResolutionContext,
  ) => void;
  /** Append the other window's slots to the RUNNING session (the
   *  Floor's ADD PM/AM EXERCISES link — one big session). */
  appendDraftSlots: (
    slots: ResolvedSlot[],
    context?: SetupResolutionContext,
  ) => void;
  removeExerciseFromDraft: (localId: string) => void;
  /** CARDIO (pass C1): add a machine station to the draft. */
  addCardioToDraft: (station: CardioStationKey) => string;
  /** Patch the station's armed fields (the dock's steppers/keyboard). */
  updateCardioArmed: (
    localId: string,
    patch: Partial<DraftCardioStation['armed']>,
  ) => void;
  /** Commit the armed expression as a sitting row (LOG CARDIO). */
  commitCardioRow: (localId: string) => void;
  removeCardioRow: (stationLocalId: string, rowLocalId: string) => void;
  removeCardioStation: (localId: string) => void;
  addSetToDraft: (exerciseLocalId: string, partial?: Partial<DraftSet>) => string;
  updateSetInDraft: (exerciseLocalId: string, setLocalId: string, patch: Partial<DraftSet>) => void;
  removeSetFromDraft: (exerciseLocalId: string, setLocalId: string) => void;
  setDraftNotes: (notes: string | null) => void;
  /** Update a station's setup label and load basis in place (used when 0 sets are logged or basis toggles).
   *  run 18: `setup.loadUnit`, when given, is kept with them (the unit printed
   *  on the equipment, chosen by hand); absent, the station keeps its own.
   *  run 20a: the same for `setup.eachSide`. */
  setDraftExerciseSetup: (
    exerciseLocalId: string,
    setup: {
      setupLabel: string | null;
      loadBasis: LoadBasis;
      loadUnit?: WeightUnit | null;
      eachSide?: boolean | null;
    },
  ) => void;
  /** Insert a fresh station block for the same movement directly after
   *  the given station (used when switching setup after >=1 set is logged),
   *  renumbering positions and selecting the new block. Returns its localId.
   *  run 18: the block takes `setup.loadUnit` when given (the station's
   *  chosen unit carries across a basis switch), else null. run 20a: the
   *  same for `setup.eachSide`. */
  insertSetupBlockAfter: (
    exerciseLocalId: string,
    setup: {
      setupLabel: string | null;
      loadBasis: LoadBasis;
      loadUnit?: WeightUnit | null;
      eachSide?: boolean | null;
    },
  ) => string;
  /** Re-resolve default setup and load basis from late-arriving history
   *  for every station the lifter has not touched (0 sets and not chosen
   *  by hand). Touched stations keep their choice, the chosen unit included
   *  (run 18); an untouched station keeps `loadUnit` null and resolves its
   *  unit at read, so no unit is ever written here. */
  reconcileUntouchedSetups: (context: {
    sessions: ReadonlyArray<PlanSession>;
    overrides?: Readonly<Record<string, ProgramSlotOverride>>;
    edition?: ProgramEdition;
  }) => void;
  /** SETUP CONTINUITY (Run A / exact holders): blocks of one movement
   *  whose setup label is the old one take the new one so an open
   *  workout never saves the retired setup back. Returns the `localId`s
   *  that moved so an UNDO restores only those blocks. */
  relabelDraftSetups: (
    exerciseName: string,
    oldLabel: string | null,
    newLabel: string | null,
  ) => string[];
  /** Restore ONLY the draft blocks named by `localIds` to `label`
   *  (null = plain). Removed blocks are skipped without error. */
  restoreDraftSetups: (
    localIds: ReadonlyArray<string>,
    label: string | null,
  ) => string[];
  /** LOAD BASIS (d22): blocks of one movement and label whose basis is
   *  per-side take the new reading (`total` with the typed weights
   *  kept, or the weights halved) so an open workout never saves the
   *  misread basis back. Returns the exact snapshot of what moved so an
   *  UNDO restores only those blocks and sets. */
  rebaseDraftSetupLoadBasis: (
    exerciseName: string,
    setupLabel: string | null,
    mode: LoadBasisChangeMode,
  ) => DraftLoadBasisBlockSnapshot[];
  /** Restore ONLY the draft blocks and sets named by `snapshot` to the
   *  basis and weights they carried. Removed blocks are skipped. */
  restoreDraftSetupLoadBasis: (
    snapshot: ReadonlyArray<DraftLoadBasisBlockSnapshot>,
  ) => string[];
  /** Set the station's progression rating (single choice). */
  setDraftExerciseRating: (exerciseLocalId: string, rating: EffortRating) => void;
  /**
   * Swap a draft exercise's IDENTITY in place (session-time
   * substitution): position, Rx label, and logged set rows survive;
   * the name/slug swap and setup/basis resolve for the new movement.
   * Ephemeral by design — the program itself never changes.
   */
  swapDraftExercise: (
    exerciseLocalId: string,
    next: { exerciseName: string; exerciseSlug: string },
    sessions?: ReadonlyArray<PlanSession>,
  ) => void;
  setDraftExerciseNote: (exerciseLocalId: string, note: string | null) => void;
  /** Q14: carry the partner's swap onto my station: the lift is the
   *  catalog entry named `toName` (nothing when the catalog has none).
   *  My setup stays when the new lift has that label, else the new
   *  lift's default; position and sets stay. Remembers `swapRowId`. */
  applyPartnerSwap: (
    exerciseLocalId: string,
    toName: string,
    swapRowId: string,
    sessions?: ReadonlyArray<PlanSession>,
  ) => void;
  /** The draft as a save payload. The lifter's unit resolves every
   *  station that carries no chosen one; the cached history gives each
   *  of those the unit of its setup's most recent row. */
  toLogSessionDTO: (args: {
    lifterUnit: WeightUnit;
    sessions?: ReadonlyArray<PlanSession>;
    /** Q33: a deload week prints the origin range's low end. */
    deload?: boolean;
    /** The slot's `repsCap` pair per exercise slug: the remembered range
     *  is the range the station printed, which resolves the slot's cap. */
    slotCaps?: Readonly<Record<string, readonly [number, number]>>;
  }) => LogSessionDTO | null;
  resetSession: () => void;
  /** Q47c: the owner tapped Discard - the server row goes too (never
   *  lands in history). Queued start dropped; offline discard queued. */
  discardSession: () => void;
  /**
   * TRAIN TOGETHER (P1): write the running draft's session row on the
   * server - for a lifter with a linked partner only. Resolves the
   * partner link (online: fresh; offline: the last read for this
   * lifter), and without one does nothing at all: no row until the
   * save, as today. Offline, the start is queued like a save and
   * retried with it; a refusal from the server clears the id again so
   * the session saves as today. A running row of MINE (a draft that
   * lost its server id) is rejoined, never doubled: the draft takes
   * that row's id and nothing is inserted. The plan rides in the
   * insert; the live draft follows on the new row.
   */
  openSessionOnServer: () => Promise<void>;
  /** Q15: publish the plan on the draft's server session again - the
   *  Floor calls it on every return to the front, so a publish that
   *  died (offline, refused) heals without a tap. Nothing without a
   *  server session. Fire and forget. */
  republishSessionPlan: () => void;
  /**
   * TRAIN TOGETHER (P1): the phone is done with a session that has a
   * server row. A finished session is ended (after the save landed, or
   * queued behind it); an explicit discard deletes it (Q47c). A
   * failure offline is queued.
   */
  closeServerSession: (draft: DraftSession, opts?: { discard?: boolean }) => Promise<void>;
  /**
   * TRAIN TOGETHER (P2): attach the partner's running session to the
   * draft - the Floor shows the switch while it is set and the
   * partner's session runs. The partner's session is never written
   * from here; only lifts, sets and lift fields go through P1's
   * methods.
   */
  attachPartnerSession: (sessionId: string) => void;
  /** TRAIN TOGETHER (P2): the switch leaves (the partner's session
   *  ended, or the lifter let go of it). The intent to train together
   *  goes with it (Q6), so nothing re-attaches on its own. */
  detachPartnerSession: () => void;
  /** TRAIN TOGETHER (P3, the way in): the partner's running session
   *  attached from Home or the couple page before a session of the
   *  lifter's own is open. The next session opened (startSession,
   *  continueSession) opens attached to it and the pending is consumed.
   *  Never persisted: it is an intent between two screens, and the Floor
   *  lets go of a partner session that is no longer running. */
  pendingPartnerSessionId: string | null;
  /**
   * TRAIN TOGETHER (Q6): the intent to train together, set by the way
   * in on Home (requestTrainTogether) - on the open draft when there is
   * one (DraftSession.trainTogetherWanted, persisted), else here until
   * the next startSession / continueSession takes it. The Floor turns
   * it into an attach the moment the partner's session runs.
   */
  pendingTrainTogether: boolean;
  /** Q6: say that the lifter wants to train together. */
  requestTrainTogether: () => void;
  /** Q6: the intent goes (the partner's session ended, the lifter let
   *  go); the pending and the draft's flag both clear. */
  clearTrainTogether: () => void;
  /** Q16: the intent to do the partner's day - on the open draft, else
   *  pending until the next startSession / continueSession takes it. */
  pendingAdoptPartnerDay: boolean;
  /** Q16: say that the lifter wants to do the partner's day. */
  requestAdoptPartnerDay: () => void;
  /** Q16: the draft's unlogged stations become the partner's plan, in
   *  order; a station with my sets stays. Clears the intent. */
  adoptPartnerDay: (plan: ReadonlyArray<SessionPlanStation>) => void;
  /** Share this station anyway: the station counts as shared whatever
   *  her session says, for the rest of this session. */
  forceShareStation: (name: string) => void;
}

const newLocalId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Q15: the draft's stations as the plan a running session publishes
 *  (sessions.plan) - position, name and setup, in order. */
export function draftPlan(draft: DraftSession): SessionPlanStation[] {
  return draft.exercises.map((e) => ({
    position: e.position,
    exerciseName: e.exerciseName,
    setupLabel: e.setupLabel,
  }));
}

/** Q15: publish the plan once the draft has a server session; nothing
 *  to publish without one. Fire and forget - the Floor never waits. */
function publishPlan(draft: DraftSession | null): void {
  if (!draft?.serverSessionId) return;
  void WorkoutService.publishSessionPlan(draft.serverSessionId, draftPlan(draft));
}

/** Q47b: the draft's stations as the live snapshot a session row
 *  publishes - the completed sets, kg as stored. The Floor's debounce
 *  and the server open build the one shape. */
export function buildLiveDraftSnapshot(
  exercises: ReadonlyArray<DraftExercise> | undefined,
): LiveDraftSnapshot {
  return {
    stations: (exercises ?? []).map((e) => ({
      exerciseName: e.exerciseName,
      setupLabel: e.setupLabel,
      loadBasis: e.loadBasis,
      loadUnit: e.loadUnit,
      eachSide: e.eachSide,
      rating: e.rating,
      sets: (e.sets ?? [])
        .filter((set) => set.reps !== null && set.weight !== null)
        .map((set) => ({
          reps: set.reps as number,
          weight: set.weight as number,
          note: set.note,
        })),
    })),
  };
}

function catalogBasisFor(exerciseSlug: string, exerciseName: string): LoadBasis {
  const catalog = exerciseSlug
    ? SYSTEM_EXERCISES_BY_SLUG[exerciseSlug]
    : SYSTEM_EXERCISES.find(
        (e) => e.name.toLowerCase() === exerciseName.trim().toLowerCase(),
      );
  return defaultLoadBasis({
    slug: catalog?.slug ?? exerciseSlug,
    name: catalog?.name ?? exerciseName,
    modality: catalog?.modality ?? '',
  });
}

function resolvePinnedLabelForSlot(
  draft: DraftSession,
  slot: ResolvedSlot,
  slotIndex: number,
  context?: SetupResolutionContext,
): string | null | undefined {
  if (!context?.overrides || draft.day == null) return undefined;
  const win = context.window ?? draft.sessionMode;
  const key = liveSlotKey(draft.program, draft.day, win, slot.position ?? slotIndex + 1);
  const ov = context.overrides[key];
  if (!ov || ov.setupLabel === undefined) return undefined;
  return normalizeSetupLabel(ov.setupLabel);
}

/** Rx label from a programmed slot: '3 × 8–10' (uses sets max). */
export function rxLabel(slot: ResolvedSlot): string {
  const sets = slot.sets[1] > 0 ? slot.sets[1] : slot.sets[0];
  return `${sets} × ${slot.reps[0]}–${slot.reps[1]}`;
}

/** The rep range of an Rx label ('3 × 8–10' -> [8, 10]); null when it
 *  carries none (an ad-hoc station). */
export function rxRepRange(rx: string | null): [number, number] | null {
  const [low, high] = (rx?.split('×')[1] ?? '').split(/[\u2013\u2014-]/).map((n) => parseInt(n.trim(), 10));
  return low && high ? [low, high] : null;
}

export const useWorkoutStore = create<WorkoutState>()(
  persist(
    (set, get) => ({
      // SECTION: Loading
      isSaving: false,
      setSaving: (saving) => set({ isSaving: saving }),

      // SECTION: Error
      sessionError: null,
      setSessionError: (error) => set({ sessionError: error }),

      // SECTION: Modals
      // (intentionally empty)

      // SECTION: Selection
      selectedExerciseLocalId: null,
      selectExercise: (localId) => set({ selectedExerciseLocalId: localId }),

      // SECTION: UI
      draft: null,
      sessionStartedAt: null,
      isSessionActive: false,
      pendingPartnerSessionId: null,
      pendingTrainTogether: false,
      pendingAdoptPartnerDay: false,

      startSession: ({ date, startedAt: startedAtInput, program, day, sessionMode = 'am', adHoc = false }) => {
        const startedAt = startedAtInput ?? new Date().toISOString();
        const draft: DraftSession = {
          date: date ?? startedAt,
          program,
          day,
          adHoc,
          sessionMode,
          notes: null,
          exercises: [],
          cardio: [],
          serverSessionId: null,
          partnerSessionId: get().pendingPartnerSessionId,
          trainTogetherWanted: get().pendingTrainTogether,
          adoptPartnerDayWanted: get().pendingAdoptPartnerDay,
          forcedSharedMovements: [],
        };
        set({
          draft,
          sessionStartedAt: startedAt,
          isSessionActive: true,
          selectedExerciseLocalId: null,
          sessionError: null,
          pendingPartnerSessionId: null,
          pendingTrainTogether: false,
          pendingAdoptPartnerDay: false,
        });
        // TRAIN TOGETHER (P1): a lifter with a linked partner opens
        // the session on the server at once. Fire and forget - the
        // Floor never waits on it.
        void get().openSessionOnServer();
      },

      continueSession: ({ program, day, sessionMode, exercises, cardio }) => {
        const startedAt = new Date().toISOString();
        const draft: DraftSession = {
          date: startedAt,
          program,
          day,
          // Seeded, not hydrated: even with every station removed the
          // split never auto-fills a continuation.
          adHoc: true,
          sessionMode,
          notes: null,
          exercises: exercises.map((e, i) => ({
            localId: newLocalId(),
            exerciseSlug: e.exerciseSlug,
            exerciseName: e.exerciseName,
            position: i + 1,
            authoredLabel: null,
            setupLabel: normalizeSetupLabel(e.setupLabel),
            loadBasis: normalizeLoadBasis(e.loadBasis),
            // The continued station is the same equipment: its unit and
            // its sides carry.
            loadUnit: e.loadUnit ?? null,
            eachSide: e.eachSide ?? null,
            setupTouched: true,
            targetRx: e.targetRx,
            rating: null,
            note: null,
            // The continued session's sets carry — the map populates.
            sets: (e.sets ?? []).map((set, si) => ({
              localId: newLocalId(),
              position: si + 1,
              weight: set.weight,
              reps: set.reps,
              note: null,
            })),
          })),
          cardio: cardio.map((station) => ({
            localId: newLocalId(),
            station,
            armed: {
              durationSec: null,
              level: null,
              speedKmh: null,
              laps: null,
              distanceM: null,
              kcal: null,
            },
            rows: [],
          })),
          serverSessionId: null,
          partnerSessionId: get().pendingPartnerSessionId,
          trainTogetherWanted: get().pendingTrainTogether,
          adoptPartnerDayWanted: get().pendingAdoptPartnerDay,
          forcedSharedMovements: [],
        };
        set({
          draft,
          sessionStartedAt: startedAt,
          isSessionActive: true,
          selectedExerciseLocalId: draft.exercises[0]?.localId ?? null,
          sessionError: null,
          pendingPartnerSessionId: null,
          pendingTrainTogether: false,
          pendingAdoptPartnerDay: false,
        });
        // TRAIN TOGETHER (P1): a continuation is a new session on the
        // server too, for a lifter with a linked partner.
        void get().openSessionOnServer();
      },

      addExerciseToDraft: (exercise, sessions) => {
        const draft = get().draft;
        if (!draft) return '';
        const localId = newLocalId();
        const slug = exercise.exerciseSlug ?? '';
        const resolved = resolveDefaultSetup({
          sessions: sessions ?? [],
          exerciseName: exercise.exerciseName,
          catalogBasis: catalogBasisFor(slug, exercise.exerciseName),
        });
        const next: DraftExercise = {
          localId,
          exerciseSlug: slug,
          exerciseName: exercise.exerciseName,
          position: draft.exercises.length + 1,
          authoredLabel: null,
          setupLabel:
            exercise.setupLabel !== undefined
              ? normalizeSetupLabel(exercise.setupLabel)
              : resolved.label,
          loadBasis:
            exercise.loadBasis !== undefined
              ? normalizeLoadBasis(exercise.loadBasis)
              : resolved.loadBasis,
          loadUnit: null,
          eachSide: null,
          ...(exercise.setupLabel !== undefined || exercise.loadBasis !== undefined
            ? { setupTouched: true }
            : {}),
          targetRx: exercise.targetRx ?? null,
          rating: null,
          note: null,
          sets: [],
        };
        set({
          draft: { ...draft, exercises: [...draft.exercises, next] },
          selectedExerciseLocalId: localId,
        });
        return localId;
      },

      addCardioToDraft: (station) => {
        const draft = get().draft;
        if (!draft) return '';
        const localId = newLocalId();
        const next: DraftCardioStation = {
          localId,
          station,
          armed: {
            durationSec: null,
            level: null,
            speedKmh: null,
            laps: null,
            distanceM: null,
            kcal: null,
          },
          rows: [],
        };
        set({
          draft: { ...draft, cardio: [...draft.cardio, next] },
          selectedExerciseLocalId: null,
        });
        return localId;
      },

      updateCardioArmed: (localId, patch) => {
        const draft = get().draft;
        if (!draft) return;
        set({
          draft: {
            ...draft,
            cardio: draft.cardio.map((c) =>
              c.localId === localId ? { ...c, armed: { ...c.armed, ...patch } } : c,
            ),
          },
        });
      },

      commitCardioRow: (localId) => {
        const draft = get().draft;
        if (!draft) return;
        const station = draft.cardio.find((c) => c.localId === localId);
        if (!station) return;
        const a = station.armed;
        if (a.durationSec == null || a.durationSec <= 0) return;
        // The walk loop's distance derives from its laps (one loop is
        // 100 m — the registry owns the length).
        const derivedDistance =
          a.distanceM ?? (a.laps != null && a.laps > 0
            ? a.laps * (CARDIO_STATIONS[station.station].loopMeters ?? 100)
            : null);
        const row: DraftCardioRow = {
          localId: newLocalId(),
          durationSec: a.durationSec,
          level: a.level,
          speedKmh: a.speedKmh,
          distanceM: derivedDistance,
          kcal: a.kcal,
        };
        // The armed values CARRY (the next sitting defaults to what
        // just worked — the same carry-forward law as the barbell).
        set({
          draft: {
            ...draft,
            cardio: draft.cardio.map((c) =>
              c.localId === localId ? { ...c, rows: [...c.rows, row] } : c,
            ),
          },
        });
      },

      removeCardioRow: (stationLocalId, rowLocalId) => {
        const draft = get().draft;
        if (!draft) return;
        set({
          draft: {
            ...draft,
            cardio: draft.cardio.map((c) =>
              c.localId === stationLocalId
                ? { ...c, rows: c.rows.filter((r) => r.localId !== rowLocalId) }
                : c,
            ),
          },
        });
      },

      removeCardioStation: (localId) => {
        const draft = get().draft;
        if (!draft) return;
        set({
          draft: { ...draft, cardio: draft.cardio.filter((c) => c.localId !== localId) },
        });
      },

      hydrateFromSplit: (slots, context) => {
        const draft = get().draft;
        if (!draft) return;
        const sessions = context?.sessions ?? [];
        const exercises: DraftExercise[] = slots.map((slot, i) => {
          const catalog = SYSTEM_EXERCISES_BY_SLUG[slot.exercise];
          const exerciseName = catalog?.name ?? slot.exercise;
          const pinnedLabel = resolvePinnedLabelForSlot(draft, slot, i, context);
          const authoredLabel = normalizeSetupLabel(slot.setupLabel);
          const resolved = resolveDefaultSetup({
            sessions,
            exerciseName,
            pinnedLabel,
            authoredLabel,
            catalogBasis: catalogBasisFor(slot.exercise, exerciseName),
          });
          return {
            localId: newLocalId(),
            exerciseSlug: slot.exercise,
            exerciseName,
            position: i + 1,
            authoredLabel,
            setupLabel: resolved.label,
            loadBasis: resolved.loadBasis,
            loadUnit: null,
            eachSide: null,
            targetRx: rxLabel(slot),
            rating: null,
            note: null,
            // The armed-set model: a draft set row exists ONLY once logged
            // (the stage's armed slab is the "next set" — it commits rows,
            // it does not pre-create them). The programmed count rides
            // targetRx for progress reads.
            sets: [],
          };
        });
        set({
          draft: { ...draft, exercises },
          selectedExerciseLocalId: exercises[0]?.localId ?? null,
        });
      },

      appendDraftSlots: (slots, context) => {
        const draft = get().draft;
        if (!draft) return;
        const base = draft.exercises.length;
        const sessions = context?.sessions ?? [];
        const added: DraftExercise[] = slots.map((slot, i) => {
          const catalog = SYSTEM_EXERCISES_BY_SLUG[slot.exercise];
          const exerciseName = catalog?.name ?? slot.exercise;
          const pinnedLabel = resolvePinnedLabelForSlot(draft, slot, i, context);
          const authoredLabel = normalizeSetupLabel(slot.setupLabel);
          const resolved = resolveDefaultSetup({
            sessions,
            exerciseName,
            pinnedLabel,
            authoredLabel,
            catalogBasis: catalogBasisFor(slot.exercise, exerciseName),
          });
          return {
            localId: newLocalId(),
            exerciseSlug: slot.exercise,
            exerciseName,
            position: base + i + 1,
            authoredLabel,
            setupLabel: resolved.label,
            loadBasis: resolved.loadBasis,
            loadUnit: null,
            eachSide: null,
            targetRx: rxLabel(slot),
            rating: null,
            note: null,
            sets: [],
          };
        });
        // The current station STAYS selected — appending is not a jump.
        set({ draft: { ...draft, exercises: [...draft.exercises, ...added] } });
      },

      removeExerciseFromDraft: (localId) => {
        const draft = get().draft;
        if (!draft) return;
        const filtered = draft.exercises
          .filter((e) => e.localId !== localId)
          .map((e, i) => ({ ...e, position: i + 1 }));
        set({
          draft: { ...draft, exercises: filtered },
          selectedExerciseLocalId:
            get().selectedExerciseLocalId === localId
              ? (filtered[0]?.localId ?? null)
              : get().selectedExerciseLocalId,
        });
      },

      addSetToDraft: (exerciseLocalId, partial) => {
        const draft = get().draft;
        if (!draft) return '';
        const exercise = draft.exercises.find((e) => e.localId === exerciseLocalId);
        if (!exercise) return '';
        const localId = newLocalId();
        const nextSet: DraftSet = {
          localId,
          position: exercise.sets.length + 1,
          reps: partial?.reps ?? null,
          weight: partial?.weight ?? null,
          note: partial?.note ?? null,
        };
        set({
          draft: {
            ...draft,
            exercises: draft.exercises.map((e) =>
              e.localId === exerciseLocalId ? { ...e, sets: [...e.sets, nextSet] } : e
            ),
            // The first logged set ends the wait for her day (Q16): the
            // step never rebuilds a draft someone is training on.
            ...(draft.adoptPartnerDayWanted ? { adoptPartnerDayWanted: false } : {}),
          },
        });
        return localId;
      },

      updateSetInDraft: (exerciseLocalId, setLocalId, patch) => {
        const draft = get().draft;
        if (!draft) return;
        set({
          draft: {
            ...draft,
            exercises: draft.exercises.map((e) =>
              e.localId === exerciseLocalId
                ? {
                    ...e,
                    sets: e.sets.map((s) => (s.localId === setLocalId ? { ...s, ...patch } : s)),
                  }
                : e
            ),
          },
        });
      },

      removeSetFromDraft: (exerciseLocalId, setLocalId) => {
        const draft = get().draft;
        if (!draft) return;
        set({
          draft: {
            ...draft,
            exercises: draft.exercises.map((e) =>
              e.localId === exerciseLocalId
                ? {
                    ...e,
                    sets: e.sets
                      .filter((s) => s.localId !== setLocalId)
                      .map((s, i) => ({ ...s, position: i + 1 })),
                  }
                : e
            ),
          },
        });
      },

      setDraftNotes: (notes) => {
        const draft = get().draft;
        if (!draft) return;
        set({ draft: { ...draft, notes } });
      },

      setDraftExerciseSetup: (exerciseLocalId, setup) => {
        const draft = get().draft;
        if (!draft) return;
        const setupLabel = normalizeSetupLabel(setup.setupLabel);
        const loadBasis = normalizeLoadBasis(setup.loadBasis);
        set({
          draft: {
            ...draft,
            exercises: draft.exercises.map((e) =>
              e.localId === exerciseLocalId
                ? {
                    ...e,
                    setupLabel,
                    loadBasis,
                    // run 18 - a unit chosen by hand is kept; absent, the
                    // station keeps the one it had (null = it resolves it).
                    ...(setup.loadUnit !== undefined ? { loadUnit: setup.loadUnit } : {}),
                    // run 20a - the same for the sides fact (the control
                    // itself is run 20b).
                    ...(setup.eachSide !== undefined ? { eachSide: setup.eachSide } : {}),
                    setupTouched: true,
                  }
                : e,
            ),
          },
        });
      },

      insertSetupBlockAfter: (exerciseLocalId, setup) => {
        const draft = get().draft;
        if (!draft) return '';
        const idx = draft.exercises.findIndex((e) => e.localId === exerciseLocalId);
        if (idx === -1) return '';
        const source = draft.exercises[idx];
        const localId = newLocalId();
        const block: DraftExercise = {
          localId,
          exerciseSlug: source.exerciseSlug,
          exerciseName: source.exerciseName,
          position: idx + 2,
          authoredLabel: source.authoredLabel,
          setupLabel: normalizeSetupLabel(setup.setupLabel),
          loadBasis: normalizeLoadBasis(setup.loadBasis),
          loadUnit: setup.loadUnit ?? null,
          eachSide: setup.eachSide ?? null,
          setupTouched: true,
          targetRx: source.targetRx,
          rating: null,
          note: null,
          sets: [],
        };
        const nextExercises = [
          ...draft.exercises.slice(0, idx + 1),
          block,
          ...draft.exercises.slice(idx + 1),
        ].map((e, i) => ({ ...e, position: i + 1 }));
        set({
          draft: { ...draft, exercises: nextExercises },
          selectedExerciseLocalId: localId,
        });
        return localId;
      },

      reconcileUntouchedSetups: (context) => {
        const draft = get().draft;
        if (!draft || draft.exercises.length === 0) return;

        const overrides = context.overrides;
        const edition = context.edition ?? 'upper';
        const hasProgramSlots = !draft.adHoc && draft.day != null && overrides != null;
        const primaryWindow = draft.sessionMode;
        const primarySlots = hasProgramSlots
          ? resolveLiveSlots(draft.program, draft.day!, primaryWindow, overrides, edition)
          : [];
        const otherWindow: SessionWindow | null =
          hasProgramSlots && programWindows(draft.program).length === 2
            ? primaryWindow === 'am'
              ? 'pm'
              : 'am'
            : null;
        const otherSlots = otherWindow
          ? resolveLiveSlots(draft.program, draft.day!, otherWindow, overrides!, edition)
          : [];

        const pinnedFor = (ex: DraftExercise, index: number): string | null | undefined => {
          if (!hasProgramSlots || !overrides) return undefined;
          const primaryAtIndex = primarySlots[index];
          if (primaryAtIndex && primaryAtIndex.exercise === ex.exerciseSlug) {
            const key = liveSlotKey(
              draft.program,
              draft.day!,
              primaryWindow,
              primaryAtIndex.position ?? index + 1,
            );
            const ov = overrides[key];
            return ov && ov.setupLabel !== undefined
              ? normalizeSetupLabel(ov.setupLabel)
              : undefined;
          }
          const primaryMatchIdx = primarySlots.findIndex((s) => s.exercise === ex.exerciseSlug);
          if (primaryMatchIdx !== -1) {
            const slot = primarySlots[primaryMatchIdx];
            const key = liveSlotKey(
              draft.program,
              draft.day!,
              primaryWindow,
              slot.position ?? primaryMatchIdx + 1,
            );
            const ov = overrides[key];
            return ov && ov.setupLabel !== undefined
              ? normalizeSetupLabel(ov.setupLabel)
              : undefined;
          }
          if (otherWindow) {
            const otherMatchIdx = otherSlots.findIndex((s) => s.exercise === ex.exerciseSlug);
            if (otherMatchIdx !== -1) {
              const slot = otherSlots[otherMatchIdx];
              const key = liveSlotKey(
                draft.program,
                draft.day!,
                otherWindow,
                slot.position ?? otherMatchIdx + 1,
              );
              const ov = overrides[key];
              return ov && ov.setupLabel !== undefined
                ? normalizeSetupLabel(ov.setupLabel)
                : undefined;
            }
          }
          return undefined;
        };

        let changed = false;
        const nextExercises = draft.exercises.map((ex, index) => {
          if (ex.sets.length > 0 || ex.setupTouched) return ex;
          const resolved = resolveDefaultSetup({
            sessions: context.sessions,
            exerciseName: ex.exerciseName,
            pinnedLabel: pinnedFor(ex, index),
            authoredLabel: ex.authoredLabel,
            catalogBasis: catalogBasisFor(ex.exerciseSlug, ex.exerciseName),
          });
          // run 18 - an untouched station carries no chosen unit: it
          // resolves its unit at read (the setup's, else the lifter's), so
          // a stale unit on it is cleared here, never filled from history.
          if (
            resolved.label === ex.setupLabel &&
            resolved.loadBasis === ex.loadBasis &&
            ex.loadUnit == null
          ) {
            return ex;
          }
          changed = true;
          return {
            ...ex,
            setupLabel: resolved.label,
            loadBasis: resolved.loadBasis,
            loadUnit: null,
            eachSide: null,
          };
        });

        if (changed) {
          set({ draft: { ...draft, exercises: nextExercises } });
        }
      },

      swapDraftExercise: (exerciseLocalId, next, sessions) => {
        const draft = get().draft;
        if (!draft) return;
        const resolved = resolveDefaultSetup({
          sessions: sessions ?? [],
          exerciseName: next.exerciseName,
          catalogBasis: catalogBasisFor(next.exerciseSlug, next.exerciseName),
        });
        set({
          draft: {
            ...draft,
            exercises: draft.exercises.map((e) =>
              e.localId === exerciseLocalId
                ? {
                    ...e,
                    exerciseName: next.exerciseName,
                    exerciseSlug: next.exerciseSlug,
                    authoredLabel: null,
                    setupLabel: resolved.label,
                    loadBasis: resolved.loadBasis,
                    // The sides are the lift's: a swapped station resolves
                    // the new lift's default (run 20a).
                    eachSide: null,
                    setupTouched: false,
                  }
                : e
            ),
          },
        });
        // Q15: a swap changes the plan the partner reads.
        publishPlan(get().draft);
      },

      applyPartnerSwap: (exerciseLocalId, toName, swapRowId, sessions) => {
        const draft = get().draft;
        const station = draft?.exercises.find((e) => e.localId === exerciseLocalId);
        if (!draft || !station) return;
        const wanted = swapTagName(toName);
        const catalog = SYSTEM_EXERCISES.find((lift) => swapTagName(lift.name) === wanted);
        if (!catalog) return;
        const history = sessions ?? [];
        const keepsSetup =
          station.setupLabel != null &&
          deriveSetupList(history, catalog.name).some(
            (item) => item.key === setupKey(catalog.name, station.setupLabel as string),
          );
        const resolved = keepsSetup
          ? null
          : resolveDefaultSetup({
              sessions: history,
              exerciseName: catalog.name,
              catalogBasis: catalogBasisFor(catalog.slug, catalog.name),
            });
        set({
          draft: {
            ...draft,
            appliedPartnerSwapIds: [...(draft.appliedPartnerSwapIds ?? []), swapRowId],
            exercises: draft.exercises.map((e) =>
              e.localId === exerciseLocalId
                ? {
                    ...e,
                    exerciseName: catalog.name,
                    exerciseSlug: catalog.slug,
                    authoredLabel: null,
                    ...(keepsSetup
                      ? { setupTouched: true }
                      : {
                          setupLabel: resolved?.label ?? null,
                          loadBasis: resolved?.loadBasis ?? e.loadBasis,
                          eachSide: null,
                          setupTouched: false,
                        }),
                  }
                : e,
            ),
          },
        });
        // Q15: a swap changes the plan the partner reads.
        publishPlan(get().draft);
      },

      relabelDraftSetups: (exerciseName, oldLabel, newLabel) => {
        const draft = get().draft;
        if (!draft) return [];
        const { draft: next, movedLocalIds } = relabelDraftSetupWithIds(
          draft,
          exerciseName,
          oldLabel,
          newLabel,
        );
        if (movedLocalIds.length > 0 && next && next !== draft) {
          set({ draft: next });
        }
        return movedLocalIds;
      },

      restoreDraftSetups: (localIds, label) => {
        const draft = get().draft;
        if (!draft || localIds.length === 0) return [];
        const { draft: next, restoredLocalIds } = restoreDraftSetupByIds(
          draft,
          localIds,
          label,
        );
        if (restoredLocalIds.length > 0 && next && next !== draft) {
          set({ draft: next });
        }
        return restoredLocalIds;
      },

      rebaseDraftSetupLoadBasis: (exerciseName, setupLabel, mode) => {
        const draft = get().draft;
        if (!draft) return [];
        const { draft: next, snapshot } = rebaseDraftSetupLoadBasis(
          draft,
          exerciseName,
          setupLabel,
          mode,
        );
        if (snapshot.length > 0 && next && next !== draft) {
          set({ draft: next });
        }
        return snapshot;
      },

      restoreDraftSetupLoadBasis: (snapshot) => {
        const draft = get().draft;
        if (!draft || snapshot.length === 0) return [];
        const { draft: next, restoredLocalIds } = restoreDraftSetupLoadBasis(draft, snapshot);
        if (restoredLocalIds.length > 0 && next && next !== draft) {
          set({ draft: next });
        }
        return restoredLocalIds;
      },

      setDraftExerciseRating: (exerciseLocalId, rating) => {
        const draft = get().draft;
        if (!draft) return;
        set({
          draft: {
            ...draft,
            exercises: draft.exercises.map((e) =>
              e.localId === exerciseLocalId
                ? { ...e, rating: e.rating === rating ? null : rating }
                : e,
            ),
          },
        });
      },

      setDraftExerciseNote: (exerciseLocalId, note) => {
        const draft = get().draft;
        if (!draft) return;
        set({
          draft: {
            ...draft,
            exercises: draft.exercises.map((e) =>
              e.localId === exerciseLocalId ? { ...e, note } : e
            ),
          },
        });
      },

      toLogSessionDTO: ({ lifterUnit, sessions, deload = false, slotCaps }) => {
        const draft = get().draft;
        if (!draft) return null;
        // Only sets with both reps + weight filled are logged — a row IS a
        // completed set, so half-filled rows are dropped, not saved as nulls.
        // Setup label and load basis carry; no legacy tags are sent.
        // THE UNIT: the one the lifter chose on the station, else the
        // station's resolved unit - its setup's (the most recent row's,
        // read from the cached history), else the lifter's own. A new row
        // never saves null: that is how the next session knows the unit.
        // THE SIDES (run 20a): the same ladder - chosen on the station,
        // else the setup's most recent row's stored fact, else the lift's
        // default from the catalog. Never null.
        const setupLists = new Map<string, SetupSummary[]>();
        const exercises: LoggedExerciseInputDTO[] = draft.exercises.map((e) => {
          let setups = setupLists.get(e.exerciseName);
          if (!setups) {
            setups = deriveSetupList(sessions ?? [], e.exerciseName);
            setupLists.set(e.exerciseName, setups);
          }
          const key = setupKey(e.exerciseName, e.setupLabel);
          const setup = setups.find((item) => item.key === key);
          const setupUnit = setup?.unit ?? null;
          const setupEachSide = setup?.eachSide ?? null;
          const catalogEntry = e.exerciseSlug
            ? SYSTEM_EXERCISES_BY_SLUG[e.exerciseSlug]
            : undefined;
          const unit = e.loadUnit ?? resolveStationUnit(setupUnit, lifterUnit);
          // Q33: the Today range the station printed, derived from the
          // same replay the station runs (same history, Rx fallback, step).
          const originRange = rxRepRange(e.targetRx) ?? [8, 10];
          const targetRange = rangeLabel(
            applyDeloadToPlan(
              derivePlan({
                sessions: sessions ?? [],
                exerciseName: e.exerciseName,
                setupLabel: e.setupLabel,
                loadBasis: e.loadBasis,
                originRange,
                stepKg: fromDisplayWeight(weightStep(unit), unit),
                repsCap: e.exerciseSlug ? slotCaps?.[e.exerciseSlug] : undefined,
                deload,
              }),
              originRange,
              deload,
            ).today.range,
          );
          return {
            exerciseName: e.exerciseName,
            position: e.position,
            setupLabel: e.setupLabel,
            loadBasis: e.loadBasis,
            loadUnit: unit,
            eachSide: resolveEachSide(e.eachSide ?? setupEachSide, catalogEntry),
            note: e.note,
            rating: e.rating,
            targetRange,
            sets: e.sets
              .filter(
                (s): s is DraftSet & { reps: number; weight: number } =>
                  s.reps !== null && s.weight !== null
              )
              .map((s) => ({ reps: s.reps, weight: s.weight, note: s.note })),
          };
        });
        // Cardio sittings flatten station → rows, order preserved.
        const cardio = draft.cardio.flatMap((c) =>
          c.rows.map((r) => ({
            station: c.station,
            durationSec: r.durationSec,
            level: r.level,
            speedKmh: r.speedKmh,
            distanceM: r.distanceM,
            kcal: r.kcal,
            note: null,
          })),
        );
        return {
          // TRAIN TOGETHER (P1): a session started on the server saves
          // INTO its row (the repository upserts on the id); without
          // one the payload is exactly today's.
          ...(draft.serverSessionId ? { id: draft.serverSessionId } : {}),
          startedAt: draft.date,
          splitDay: draft.day,
          note: draft.notes,
          exercises,
          cardio,
        };
      },

      resetSession: () => {
        // TRAIN TOGETHER (P1): the reset after a save (or a leave) ends
        // the server row - the saved rows stay in history. Discard has
        // its own action below (the row goes).
        const draft = get().draft;
        if (draft?.serverSessionId) void get().closeServerSession(draft);
        set({
          draft: null,
          sessionStartedAt: null,
          isSessionActive: false,
          selectedExerciseLocalId: null,
          sessionError: null,
          isSaving: false,
          pendingPartnerSessionId: null,
          pendingTrainTogether: false,
          pendingAdoptPartnerDay: false,
        });
      },

      discardSession: () => {
        // Q47c (owner, 2026-12-26): a discarded session was still in
        // history, deleted a second time by hand. Discard deletes the
        // server row (and its lifts) - it never ends into history.
        const draft = get().draft;
        if (draft?.serverSessionId) {
          void get().closeServerSession(draft, { discard: true });
        }
        set({
          draft: null,
          sessionStartedAt: null,
          isSessionActive: false,
          selectedExerciseLocalId: null,
          sessionError: null,
          isSaving: false,
          pendingPartnerSessionId: null,
          pendingTrainTogether: false,
          pendingAdoptPartnerDay: false,
        });
      },

      openSessionOnServer: async () => {
        const draft = get().draft;
        if (!draft || draft.serverSessionId) return;
        const online = useNetworkStore.getState().isOnline;
        const userId = useAuthStore.getState().userId;
        if (!userId) {
          // Q23: after a cold launch the auth restore has not landed yet.
          // Re-run once when it does; the same-draft guard below keeps
          // it to this session (a guest never fires).
          const unsubscribe = useAuthStore.subscribe((state) => {
            if (!state.userId) return;
            unsubscribe();
            void get().openSessionOnServer();
          });
          return;
        }
        const partnerId = await WorkoutService.resolveTrainingPartner({ online, userId });
        // Without a linked partner nothing changes: no row until the save.
        if (!partnerId) return;
        // The draft may have moved on while the link was read (reset,
        // or another session started): only the same session opens.
        let live = get().draft;
        if (!live || live.date !== draft.date || live.serverSessionId) return;
        // A draft that lost its server id (a reload, a start the phone
        // believed refused) rejoins MY running row instead of opening
        // a second one beside it: the sets the partner typed into the
        // first stay on the row this draft saves into. Offline, or on
        // a failed read, nothing is known: the start takes its own row.
        const running = await WorkoutService.getRunningSession(userId);
        live = get().draft;
        if (!live || live.date !== draft.date || live.serverSessionId) return;
        const mine = running.success && running.data?.userId === userId ? running.data : null;
        // Owner, 2026-12-28: only a row started on the draft's day (the
        // lifter's calendar) is this session. An open row from an earlier
        // day (a save that landed, an end that did not; an abandoned
        // session) is ended - best effort - and never taken over.
        if (mine && getDaysBetween(mine.startedAt, live.date) === 0) {
          set({ draft: { ...live, serverSessionId: mine.id } });
          publishPlan(get().draft);
          void WorkoutService.publishLiveDraft(mine.id, buildLiveDraftSnapshot(live.exercises));
          return;
        }
        if (mine) void WorkoutService.endSession(mine.id);
        // The plan rides IN the row (one write - never a second one
        // that may die on the wire); the service puts the live draft on
        // the new row in the same start.
        const input = {
          id: newLocalId(),
          startedAt: live.date,
          splitDay: live.day,
          plan: draftPlan(live),
          liveDraft: buildLiveDraftSnapshot(live.exercises),
        };
        set({ draft: { ...live, serverSessionId: input.id } });
        const res = await WorkoutService.startSession(input);
        if (res.success) {
          // Q15: the plan goes on the row at once, for the partner's
          // same-day check - the fallback for a draft that moved while
          // the insert was in flight (the insert carried the plan too).
          publishPlan(get().draft);
          return;
        }
        if (online && res.error.code !== RepositoryErrorCode.NETWORK_ERROR) {
          // The server refused the start (a migration not applied
          // yet, a refused policy): the session saves as today, and
          // nothing is queued that would hold the save queue back.
          const current = get().draft;
          if (current?.serverSessionId === input.id) {
            set({ draft: { ...current, serverSessionId: null } });
          }
          // The refusal shows on the Floor's error line: never silent.
          set({ sessionError: res.error.message });
          return;
        }
        sessionSaveQueue.enqueueSessionStart(input);
      },

      republishSessionPlan: () => publishPlan(get().draft),

      closeServerSession: async (draft, opts) => {
        const sessionId = draft.serverSessionId;
        if (!sessionId) return;
        if (opts?.discard) {
          if (sessionSaveQueue.hasSessionStart(sessionId)) {
            // Discarded before the start reached the server: nothing
            // was written, so the queued start simply goes.
            sessionSaveQueue.removeSessionStart(sessionId);
            return;
          }
          const gone = await WorkoutService.discardSession(sessionId);
          if (gone.success) return;
          const goneOnline = useNetworkStore.getState().isOnline;
          if (goneOnline && gone.error.code !== RepositoryErrorCode.NETWORK_ERROR) return;
          sessionSaveQueue.enqueueSessionDiscard(sessionId);
          return;
        }
        const res = await WorkoutService.closeSession(sessionId, { discarded: false });
        if (res.success) return;
        // Offline, or online and refused for another reason (owner,
        // 2026-12-28: the row never stays running on the partner's
        // phone until tomorrow): the end waits behind the queued save,
        // in order, and the flush retries it.
        sessionSaveQueue.enqueueSessionEnd(sessionId);
      },

      // TRAIN TOGETHER (P2) - the attached state. Only the draft's own
      // field moves; nothing is written to the partner's session here.
      attachPartnerSession: (sessionId) => {
        const draft = get().draft;
        // No session of the lifter's own open (P3, the way in from Home
        // or the couple page): the Start Workout picker opens attached.
        if (!draft) {
          if (get().pendingPartnerSessionId === sessionId) return;
          set({ pendingPartnerSessionId: sessionId });
          return;
        }
        if (draft.partnerSessionId === sessionId) return;
        set({ draft: { ...draft, partnerSessionId: sessionId } });
      },

      detachPartnerSession: () => {
        const draft = get().draft;
        const state: Partial<WorkoutState> = {
          pendingPartnerSessionId: null,
          pendingTrainTogether: false,
          // Q16: her day goes with her session.
          pendingAdoptPartnerDay: false,
        };
        // Q6: the intent goes with the attach - a detached session is
        // not re-attached by the Floor on the next read.
        if (draft && (draft.partnerSessionId != null || draft.trainTogetherWanted)) {
          state.draft = { ...draft, partnerSessionId: null, trainTogetherWanted: false };
        }
        if (get().pendingPartnerSessionId == null && !get().pendingTrainTogether && !get().pendingAdoptPartnerDay && state.draft === undefined) return;
        set(state);
      },

      // TRAIN TOGETHER (Q6) - the intent. The way in on Home sets it
      // whether or not the partner's session runs yet: on the open
      // draft (persisted with it), else pending until the next session
      // opens. Nothing is read or written to the partner's session here.
      requestTrainTogether: () => {
        const draft = get().draft;
        if (!draft) {
          if (!get().pendingTrainTogether) set({ pendingTrainTogether: true });
          return;
        }
        if (!draft.trainTogetherWanted) {
          set({ draft: { ...draft, trainTogetherWanted: true } });
        }
      },

      // Q16 - the intent, the same two homes as Q6's.
      requestAdoptPartnerDay: () => {
        const draft = get().draft;
        if (!draft) {
          if (!get().pendingAdoptPartnerDay) set({ pendingAdoptPartnerDay: true });
          return;
        }
        if (!draft.adoptPartnerDayWanted) {
          set({ draft: { ...draft, adoptPartnerDayWanted: true } });
        }
      },

      adoptPartnerDay: (plan) => {
        const draft = get().draft;
        if (!draft) return;
        // Owner, 2026-12-28: the step waits for her plan, which can land
        // after a set was logged. A draft someone is training on is never
        // rebuilt, and a plan with no stations is no day to adopt: either
        // way the intent is spent - it never tries again this session.
        if (plan.length === 0 || draft.exercises.some((ex) => ex.sets.length > 0)) {
          set({ draft: { ...draft, adoptPartnerDayWanted: false } });
          return;
        }
        const name = (n: string) => n.trim().toLowerCase();
        // A station I already logged a set on stays, at its plan position.
        const mine = draft.exercises.filter((ex) => ex.sets.length > 0);
        const exercises = plan.map((station, i) => {
          const kept = mine.find((ex) => name(ex.exerciseName) === name(station.exerciseName));
          if (kept) return { ...kept, position: i + 1 };
          const catalog = SYSTEM_EXERCISES.find((e) => name(e.name) === name(station.exerciseName));
          return {
            localId: newLocalId(),
            exerciseSlug: catalog?.slug ?? '',
            exerciseName: catalog?.name ?? station.exerciseName,
            position: i + 1,
            authoredLabel: null,
            setupLabel: normalizeSetupLabel(station.setupLabel),
            loadBasis: catalogBasisFor(catalog?.slug ?? '', station.exerciseName),
            loadUnit: null,
            eachSide: null,
            // Her label is a choice: late history never re-resolves it.
            setupTouched: station.setupLabel != null,
            targetRx: null,
            rating: null,
            note: null,
            sets: [],
          };
        });
        const placed = new Set(exercises.map((ex) => ex.localId));
        const tail = mine.filter((ex) => !placed.has(ex.localId));
        set({
          draft: {
            ...draft,
            exercises: [...exercises, ...tail].map((ex, i) => ({ ...ex, position: i + 1 })),
            adoptPartnerDayWanted: false,
            adoptedPartnerDay: true,
          },
          pendingAdoptPartnerDay: false,
          selectedExerciseLocalId: exercises[0]?.localId ?? null,
        });
      },

      clearTrainTogether: () => {
        const draft = get().draft;
        const state: Partial<WorkoutState> = { pendingTrainTogether: false };
        if (draft && draft.trainTogetherWanted) {
          state.draft = { ...draft, trainTogetherWanted: false };
        }
        if (!get().pendingTrainTogether && state.draft === undefined) return;
        set(state);
      },

      forceShareStation: (name) => {
        const draft = get().draft;
        if (!draft) return;
        const key = name.trim().toLowerCase();
        const forced = draft.forcedSharedMovements ?? [];
        if (forced.includes(key)) return;
        set({ draft: { ...draft, forcedSharedMovements: [...forced, key] } });
      },
    }),
    {
      name: 'armandotfit:session-draft',
      // v1: splitType: PreferredSplit lifted into program: LiveProgram.
      // v2: DraftExercise gains setupLabel and loadBasis derived from
      // legacy tags (basis from SIDES tags ONLY — never catalog default —
      // so a mid-session reload never doubles an already-logged weight).
      // v3: DraftExercise drops tags and gains authoredLabel lifted from tags.
      // v4: DraftExercise gains loadUnit (the unit printed on the
      // equipment); every older exercise loads null - not chosen, so the
      // station reads in the setup's unit, else the lifter's.
      // v5: DraftExercise gains eachSide (run 20a: a rep on each side);
      // every older exercise loads null - not chosen, so the station
      // resolves the setup's stored fact, else the lift's default.
      // v6: DraftSession gains serverSessionId (train together, P1: the
      // server row of a session started on the server); every older
      // draft loads null - no row until the save, as before.
      // v7: DraftSession gains partnerSessionId (train together, P2: the
      // partner's running session attached to the workout screen, the
      // one the dock's switch logs into); every older draft loads null -
      // no switch on the Floor, as before.
      // v8: DraftSession gains trainTogetherWanted (train together, Q6:
      // the intent to train together, which the Floor turns into an
      // attach the moment the partner's session runs); every older
      // draft loads false - nothing waits, as before.
      version: 8,
      migrate: (persisted, fromVersion) => {
        if (!persisted || typeof persisted !== 'object') return persisted;
        const state = persisted as Record<string, unknown>;
        const rawDraft = state.draft;
        if (!rawDraft || typeof rawDraft !== 'object') return persisted;

        let draft = rawDraft as Record<string, unknown>;

        if (draft.splitType) {
          const { splitType, ...rest } = draft;
          draft = {
            ...rest,
            program: { kind: 'edition', split: splitType as PreferredSplit },
          };
        }

        if (fromVersion < 2 && Array.isArray(draft.exercises)) {
          draft = {
            ...draft,
            exercises: draft.exercises.map((rawEx) => {
              if (!rawEx || typeof rawEx !== 'object') return rawEx;
              const ex = rawEx as Record<string, unknown>;
              const tags = Array.isArray(ex.tags) ? (ex.tags as string[]) : [];
              const setupLabel =
                'setupLabel' in ex
                  ? normalizeSetupLabel(ex.setupLabel as string | null | undefined)
                  : legacySetupFromTags(tags);
              const loadBasis =
                'loadBasis' in ex && ex.loadBasis != null
                  ? normalizeLoadBasis(ex.loadBasis)
                  : legacyBasisFromTags(tags);
              return {
                ...ex,
                setupLabel,
                loadBasis,
              };
            }),
          };
        }

        if (fromVersion < 3 && Array.isArray(draft.exercises)) {
          draft = {
            ...draft,
            exercises: draft.exercises.map((rawEx) => {
              if (!rawEx || typeof rawEx !== 'object') return rawEx;
              const { tags: rawTags, ...rest } = rawEx as Record<string, unknown>;
              const tags = Array.isArray(rawTags) ? (rawTags as string[]) : [];
              const authoredLabel =
                'authoredLabel' in rest
                  ? normalizeSetupLabel(rest.authoredLabel as string | null | undefined)
                  : legacySetupFromTags(tags);
              return {
                ...rest,
                authoredLabel,
              };
            }),
          };
        }

        if (fromVersion < 4 && Array.isArray(draft.exercises)) {
          // Only the new field is added; nothing else of the draft moves.
          draft = {
            ...draft,
            exercises: draft.exercises.map((rawEx) => {
              if (!rawEx || typeof rawEx !== 'object') return rawEx;
              const ex = rawEx as Record<string, unknown>;
              return { ...ex, loadUnit: null };
            }),
          };
        }

        if (fromVersion < 5 && Array.isArray(draft.exercises)) {
          // Only the new field is added; nothing else of the draft moves.
          draft = {
            ...draft,
            exercises: draft.exercises.map((rawEx) => {
              if (!rawEx || typeof rawEx !== 'object') return rawEx;
              const ex = rawEx as Record<string, unknown>;
              return { ...ex, eachSide: null };
            }),
          };
        }

        if (fromVersion < 6) {
          // Only the new field is added; nothing else of the draft moves.
          draft = { ...draft, serverSessionId: null };
        }

        if (fromVersion < 7) {
          // Only the new field is added; nothing else of the draft moves.
          draft = { ...draft, partnerSessionId: null };
        }

        if (fromVersion < 8) {
          // Only the new field is added; nothing else of the draft moves.
          draft = { ...draft, trainTogetherWanted: false };
        }

        return {
          ...state,
          draft,
        };
      },
      storage: createJSONStorage(() => zustandStorage),
      // The session itself survives; loading/error/selection-pending
      // state does not. selectedExerciseLocalId rides along so a
      // restored draft reopens at the station the user was logging.
      partialize: (state) => ({
        draft: state.draft,
        sessionStartedAt: state.sessionStartedAt,
        isSessionActive: state.isSessionActive,
        selectedExerciseLocalId: state.selectedExerciseLocalId,
      }),
    }
  )
);
