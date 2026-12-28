// services/setupContinuity.ts
// SETUP CONTINUITY (Run A, data layer): the pure helpers that keep a
// lifter's in-flight state in step with a relabel. Everything here is a
// pure function over plain values — no DB, no React, no store instance —
// so each helper runs without a React context and is unit-tested without
// a provider. The holders themselves (the draft, the pinned slots, the
// queued saves) are written through by `stores/setupContinuitySync.ts`.

import type {
  LiveProgram,
  LogSessionDTO,
  LoggedExerciseInputDTO,
  ProgramSlotOverride,
} from '../shared/types';
import {
  SYSTEM_EXERCISES_BY_SLUG,
  type ProgramEdition,
  type StarterProgram,
} from '../shared/exercises';
import { normalizeSetupLabel, type LoadBasis } from './loadBasis';
import type { LoadBasisChangeMode } from '../utils/supabase/repositories';
import {
  STARTER_PROGRAM_LABELS,
  authoredSlotAt,
  authoredSlotCount,
  liveProgramKey,
  liveRotationLength,
  liveSlotKey,
  programWindows,
} from './programService';

/** The draft shape this module needs — a structural subset of
 * `stores/workoutStore`'s DraftSession (just enough to read the blocks
 * and their labels), so no runtime edge runs from services into stores. */
export interface ContinuityDraftExercise {
  exerciseName: string;
  setupLabel: string | null;
}

export interface ContinuityDraftSession {
  exercises: ReadonlyArray<ContinuityDraftExercise>;
}

/** Place of one exercise entry inside a queued save payload. */
export interface QueuedEntryPlace {
  /** The queued session's id (`PendingSessionSave.id` / `dto.startedAt`). */
  payloadId: string;
  /** The exercise entry's `position` within that payload's `exercises`. */
  position: number;
}

/** Program context used to map authored slot keys to their coarse lift
 * name through `programService` without parsing slot key strings. */
export interface PinLiftContext {
  /** Active program edition ('upper' | 'lower') for authored editions. */
  edition?: ProgramEdition;
  /** Additional live programs to index (e.g. an active generated board). */
  extraPrograms?: ReadonlyArray<LiveProgram>;
}

// ──────────────────────────────────────────────────────────────────────
// Label match — the one comparison a relabel and its undo share
// ──────────────────────────────────────────────────────────────────────

/**
 * True when a holder's label IS the relabel's source: both normalize to
 * the same label, compared case-insensitively after whitespace collapse
 * — the same comparison `selectRelabelRowIds` makes on rows, so a draft
 * block labelled `Station 2` follows a relabel of `station 2` — or both
 * are plain (null / '' / whitespace).
 */
export function setupLabelMatches(
  holderLabel: string | null | undefined,
  oldLabel: string | null,
): boolean {
  const holder = normalizeSetupLabel(holderLabel ?? null)?.toLowerCase() ?? null;
  const target = normalizeSetupLabel(oldLabel)?.toLowerCase() ?? null;
  return holder === target;
}

// ──────────────────────────────────────────────────────────────────────
// The three holders
// ──────────────────────────────────────────────────────────────────────

function sameMovement(name: string, exerciseName: string): boolean {
  return name.trim().toLowerCase() === exerciseName.trim().toLowerCase();
}

/**
 * The draft after a relabel: blocks of that movement carrying the old
 * resolved label take the new one (null = plain). NOTHING else in the
 * draft changes — unmatched blocks are the same object they were, and
 * when nothing matches the same draft comes back.
 */
export function relabelDraftSetup<
  TExercise extends ContinuityDraftExercise,
  TDraft extends { exercises: ReadonlyArray<TExercise> },
>(
  draft: TDraft | null,
  exerciseName: string,
  oldLabel: string | null,
  newLabel: string | null,
): TDraft | null {
  if (!draft) return null;
  const next = normalizeSetupLabel(newLabel);
  let changed = false;
  const exercises = draft.exercises.map((e): TExercise => {
    if (!sameMovement(e.exerciseName, exerciseName) || !setupLabelMatches(e.setupLabel, oldLabel)) {
      return e;
    }
    changed = true;
    return { ...e, setupLabel: next };
  });
  if (!changed) return draft;
  return { ...draft, exercises };
}

/**
 * Relabel matching draft blocks and return the `localId`s that moved so
 * an UNDO can put back ONLY those blocks (leaving blocks that already
 * carried the surviving setup untouched).
 */
export function relabelDraftSetupWithIds<
  TExercise extends ContinuityDraftExercise & { localId: string },
  TDraft extends { exercises: ReadonlyArray<TExercise> },
>(
  draft: TDraft | null,
  exerciseName: string,
  oldLabel: string | null,
  newLabel: string | null,
): { draft: TDraft | null; movedLocalIds: string[] } {
  if (!draft) return { draft: null, movedLocalIds: [] };
  const next = normalizeSetupLabel(newLabel);
  const movedLocalIds: string[] = [];
  const exercises = draft.exercises.map((e): TExercise => {
    if (!sameMovement(e.exerciseName, exerciseName) || !setupLabelMatches(e.setupLabel, oldLabel)) {
      return e;
    }
    movedLocalIds.push(e.localId);
    return { ...e, setupLabel: next };
  });
  if (movedLocalIds.length === 0) return { draft, movedLocalIds };
  return { draft: { ...draft, exercises }, movedLocalIds };
}

/**
 * Restore ONLY the draft blocks identified by `localIds` to `label`
 * (null = plain). Any `localId` no longer in the draft is skipped
 * without error. Returns the same draft object when nothing changes.
 */
export function restoreDraftSetupByIds<
  TExercise extends ContinuityDraftExercise & { localId: string },
  TDraft extends { exercises: ReadonlyArray<TExercise> },
>(
  draft: TDraft | null,
  localIds: ReadonlyArray<string>,
  label: string | null,
): { draft: TDraft | null; restoredLocalIds: string[] } {
  if (!draft || localIds.length === 0) {
    return { draft, restoredLocalIds: [] };
  }
  const targetIds = new Set(localIds);
  const next = normalizeSetupLabel(label);
  const restoredLocalIds: string[] = [];
  const exercises = draft.exercises.map((e): TExercise => {
    if (!targetIds.has(e.localId)) return e;
    restoredLocalIds.push(e.localId);
    return { ...e, setupLabel: next };
  });
  if (restoredLocalIds.length === 0) return { draft, restoredLocalIds };
  return { draft: { ...draft, exercises }, restoredLocalIds };
}

/**
 * Build a map from every known program slot key to its authored exercise
 * name using `programService`'s own key builders and slot resolvers —
 * never parsing a slot key string by hand (D2).
 */
export function buildSlotLiftIndex(context?: PinLiftContext): Map<string, string> {
  const edition: ProgramEdition = context?.edition ?? 'upper';
  const programs: LiveProgram[] = [
    { kind: 'edition', split: 'twoADay' },
    { kind: 'edition', split: 'oneADay' },
    ...(Object.keys(STARTER_PROGRAM_LABELS) as StarterProgram[]).map(
      (program): LiveProgram => ({ kind: 'starter', program }),
    ),
  ];
  const seenKeys = new Set(programs.map(liveProgramKey));
  if (context?.extraPrograms) {
    for (const extra of context.extraPrograms) {
      const k = liveProgramKey(extra);
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      programs.push(extra);
    }
  }

  const index = new Map<string, string>();
  for (const program of programs) {
    const days = liveRotationLength(program, edition);
    const windows = programWindows(program);
    for (let day = 1; day <= days; day += 1) {
      for (const win of windows) {
        const count = authoredSlotCount(program, day, win, edition);
        for (let pos = 1; pos <= count; pos += 1) {
          const slot = authoredSlotAt(program, day, win, pos, edition);
          if (!slot) continue;
          const name = SYSTEM_EXERCISES_BY_SLUG[slot.exercise]?.name;
          if (name) {
            index.set(liveSlotKey(program, day, win, pos), name);
          }
        }
      }
    }
  }
  return index;
}

/**
 * Tell which lift a program override belongs to: a swapped or added slot
 * carries `name` (or `slug`); an authored-slot edit looks up its slot
 * key in the `programService`-built index. Returns null when the lift
 * cannot be told (the pin must not move).
 */
export function resolveOverrideLiftName(
  key: string,
  override: ProgramSlotOverride,
  slotLiftIndex: ReadonlyMap<string, string>,
): string | null {
  if (override.name !== undefined || override.slug !== undefined) {
    if (override.name && override.name.trim().length > 0) {
      return override.name;
    }
    if (override.slug) {
      return SYSTEM_EXERCISES_BY_SLUG[override.slug]?.name ?? null;
    }
    return null;
  }
  return slotLiftIndex.get(key) ?? null;
}

/**
 * Pinned program slots after a relabel: a pin naming the old label takes
 * the new one (a merge into an existing setup repoints the pin to the
 * survivor; a rename repoints it to the new name). An ABSENT
 * `setupLabel` never follows — it means "the authored setup stands", not
 * a name of its own. Nothing else in any override changes.
 */
export function relabelOverrideSetups(
  overrides: Readonly<Record<string, ProgramSlotOverride>>,
  oldLabel: string | null,
  newLabel: string | null,
): Record<string, ProgramSlotOverride> {
  const next = normalizeSetupLabel(newLabel);
  let changed = false;
  const out: Record<string, ProgramSlotOverride> = {};
  for (const [key, ov] of Object.entries(overrides)) {
    if (ov.setupLabel !== undefined && setupLabelMatches(ov.setupLabel, oldLabel)) {
      changed = true;
      out[key] = { ...ov, setupLabel: next };
    } else {
      out[key] = ov;
    }
  }
  return changed ? out : { ...overrides };
}

/**
 * Lift-scoped pin relabel (D2): a pin follows a relabel ONLY when its
 * slot resolves to `exerciseName`. A pin of another lift with the same
 * setup name — or a pin whose lift cannot be told — never moves.
 * Returns the updated overrides and the exact slot keys that moved.
 */
export function relabelOverrideSetupsForExercise(
  overrides: Readonly<Record<string, ProgramSlotOverride>>,
  exerciseName: string,
  oldLabel: string | null,
  newLabel: string | null,
  context?: PinLiftContext,
): { overrides: Record<string, ProgramSlotOverride>; movedKeys: string[] } {
  const next = normalizeSetupLabel(newLabel);
  const movedKeys: string[] = [];
  let cachedIndex: Map<string, string> | null = null;
  const getIndex = (): Map<string, string> => {
    if (!cachedIndex) cachedIndex = buildSlotLiftIndex(context);
    return cachedIndex;
  };

  const out: Record<string, ProgramSlotOverride> = {};
  for (const [key, ov] of Object.entries(overrides)) {
    if (ov.setupLabel !== undefined && setupLabelMatches(ov.setupLabel, oldLabel)) {
      const liftName =
        ov.name !== undefined || ov.slug !== undefined
          ? resolveOverrideLiftName(key, ov, new Map())
          : resolveOverrideLiftName(key, ov, getIndex());
      if (liftName !== null && sameMovement(liftName, exerciseName)) {
        movedKeys.push(key);
        out[key] = { ...ov, setupLabel: next };
        continue;
      }
    }
    out[key] = ov;
  }
  return {
    overrides: movedKeys.length > 0 ? out : { ...overrides },
    movedKeys,
  };
}

/**
 * Restore ONLY the pinned program slots named by `keys` to `label`
 * (null = plain). Any key that was removed or unpinned (`setupLabel ===
 * undefined`) is skipped without error.
 */
export function restoreOverrideSetupsByKeys(
  overrides: Readonly<Record<string, ProgramSlotOverride>>,
  keys: ReadonlyArray<string>,
  label: string | null,
): { overrides: Record<string, ProgramSlotOverride>; restoredKeys: string[] } {
  if (keys.length === 0) {
    return { overrides: { ...overrides }, restoredKeys: [] };
  }
  const targetKeys = new Set(keys);
  const next = normalizeSetupLabel(label);
  const restoredKeys: string[] = [];
  const out: Record<string, ProgramSlotOverride> = {};
  for (const [key, ov] of Object.entries(overrides)) {
    if (targetKeys.has(key) && ov.setupLabel !== undefined) {
      restoredKeys.push(key);
      out[key] = { ...ov, setupLabel: next };
    } else {
      out[key] = ov;
    }
  }
  return {
    overrides: restoredKeys.length > 0 ? out : { ...overrides },
    restoredKeys,
  };
}

/**
 * A queued save payload after a relabel: every exercise entry of that
 * movement carrying the old label takes the new one. Order, positions,
 * sets, and every other field are kept; an untouched payload is
 * returned as the same object.
 */
export function relabelQueuedSession<T extends LogSessionDTO>(
  dto: T,
  exerciseName: string,
  oldLabel: string | null,
  newLabel: string | null,
): T {
  return relabelQueuedSessionWithPositions(dto, exerciseName, oldLabel, newLabel).dto;
}

/**
 * Relabel matching entries in a queued save payload and return the
 * `position`s that moved so an UNDO restores ONLY those entries.
 */
export function relabelQueuedSessionWithPositions<T extends LogSessionDTO>(
  dto: T,
  exerciseName: string,
  oldLabel: string | null,
  newLabel: string | null,
): { dto: T; movedPositions: number[] } {
  const next = normalizeSetupLabel(newLabel);
  const movedPositions: number[] = [];
  const exercises = dto.exercises.map((entry): LoggedExerciseInputDTO => {
    if (!sameMovement(entry.exerciseName, exerciseName) || !setupLabelMatches(entry.setupLabel, oldLabel)) {
      return entry;
    }
    movedPositions.push(entry.position);
    return { ...entry, setupLabel: next };
  });
  if (movedPositions.length === 0) return { dto, movedPositions };
  return { dto: { ...dto, exercises }, movedPositions };
}

/**
 * Restore ONLY the queued payload entries at `positions` to `label`
 * (null = plain). Any position not present in the payload is skipped
 * without error. Returns the same payload when nothing changes.
 */
export function restoreQueuedSessionPositions<T extends LogSessionDTO>(
  dto: T,
  positions: ReadonlyArray<number>,
  label: string | null,
): { dto: T; restoredPositions: number[] } {
  if (positions.length === 0) return { dto, restoredPositions: [] };
  const targetPositions = new Set(positions);
  const next = normalizeSetupLabel(label);
  const restoredPositions: number[] = [];
  const exercises = dto.exercises.map((entry): LoggedExerciseInputDTO => {
    if (!targetPositions.has(entry.position)) return entry;
    restoredPositions.push(entry.position);
    return { ...entry, setupLabel: next };
  });
  if (restoredPositions.length === 0) return { dto, restoredPositions };
  return { dto: { ...dto, exercises }, restoredPositions };
}

// ──────────────────────────────────────────────────────────────────────
// Load basis (d22) — the holders follow a basis change the way they
// follow a relabel, and the undo puts back exactly what moved
// ──────────────────────────────────────────────────────────────────────

/** The draft shape these helpers need: a block with its stored basis
 * and its logged sets (structural subset of `DraftExercise`). */
export interface ContinuityDraftLoadBasisExercise extends ContinuityDraftExercise {
  localId: string;
  loadBasis: LoadBasis;
  sets: ReadonlyArray<{ localId: string; weight: number | null }>;
}

export interface ContinuityDraftLoadBasisSession {
  exercises: ReadonlyArray<ContinuityDraftLoadBasisExercise>;
}

/** One draft set the halving moved, with the weight (kg) it carried. */
export interface DraftLoadBasisSetPlace {
  setLocalId: string;
  previousWeight: number;
}

/** One draft block a basis change moved: the basis it carried and
 * every set weight it replaced — the exact undo's input. */
export interface DraftLoadBasisBlockSnapshot {
  localId: string;
  previousBasis: LoadBasis;
  sets: DraftLoadBasisSetPlace[];
}

/** Half a stored weight, to 2 decimals — the same arithmetic the
 * repository's halving write makes (`halfWeightKg`), kept local so this
 * module stays free of runtime imports. */
export function halfWeightKg(value: number): number {
  return Math.round(value * 50 + 1e-9) / 100;
}

export function doubleWeightKg(value: number): number {
  return Math.round(value * 200 + 1e-9) / 100;
}

/**
 * The draft after a basis change (d22): blocks of that movement and
 * label whose basis is `per-side` take the new reading — in
 * `read-as-total` their basis becomes `total` and the typed set
 * weights stay; in `halve-numbers` the basis stays and every logged
 * set weight is halved (kg, 2 decimals; an unset weight is left
 * alone). NOTHING else changes; an untouched draft comes back as the
 * same object with an empty snapshot.
 */
export function rebaseDraftSetupLoadBasis<
  TExercise extends ContinuityDraftLoadBasisExercise,
  TDraft extends { exercises: ReadonlyArray<TExercise> },
>(
  draft: TDraft | null,
  exerciseName: string,
  setupLabel: string | null,
  mode: LoadBasisChangeMode,
): { draft: TDraft | null; snapshot: DraftLoadBasisBlockSnapshot[] } {
  if (!draft) return { draft: null, snapshot: [] };
  const snapshot: DraftLoadBasisBlockSnapshot[] = [];
  let changed = false;
  const exercises = draft.exercises.map((e): TExercise => {
    const sourceBasis = mode === 'read-as-per-side' || mode === 'double-numbers' ? 'total' : 'per-side';
    if (
      !sameMovement(e.exerciseName, exerciseName) ||
      !setupLabelMatches(e.setupLabel, setupLabel) ||
      e.loadBasis !== sourceBasis
    ) {
      return e;
    }
    changed = true;
    let sets = e.sets;
    const setPlaces: DraftLoadBasisSetPlace[] = [];
    if (mode === 'halve-numbers' || mode === 'double-numbers') {
      const scale = mode === 'halve-numbers' ? halfWeightKg : doubleWeightKg;
      sets = e.sets.map((set) => {
        if (set.weight == null) return set;
        setPlaces.push({ setLocalId: set.localId, previousWeight: set.weight });
        return { ...set, weight: scale(set.weight) };
      });
    }
    snapshot.push({
      localId: e.localId,
      previousBasis: e.loadBasis,
      sets: setPlaces,
    });
    return {
      ...e,
      loadBasis:
        mode === 'read-as-total'
          ? 'total'
          : mode === 'read-as-per-side'
            ? 'per-side'
            : e.loadBasis,
      sets,
    } as TExercise;
  });
  if (!changed) return { draft, snapshot: [] };
  return { draft: { ...draft, exercises }, snapshot };
}

/**
 * Put back ONLY the draft blocks in `snapshot`: each to the basis it
 * carried and each named set to the weight it carried (exact, by
 * value). Blocks or sets no longer in the draft are skipped without
 * error. Returns the localIds restored.
 */
export function restoreDraftSetupLoadBasis<
  TExercise extends ContinuityDraftLoadBasisExercise,
  TDraft extends { exercises: ReadonlyArray<TExercise> },
>(
  draft: TDraft | null,
  snapshot: ReadonlyArray<DraftLoadBasisBlockSnapshot>,
): { draft: TDraft | null; restoredLocalIds: string[] } {
  if (!draft || snapshot.length === 0) return { draft, restoredLocalIds: [] };
  const byBlock = new Map(snapshot.map((block) => [block.localId, block]));
  const restoredLocalIds: string[] = [];
  const exercises = draft.exercises.map((e): TExercise => {
    const block = byBlock.get(e.localId);
    if (!block) return e;
    restoredLocalIds.push(e.localId);
    const bySet = new Map(block.sets.map((place) => [place.setLocalId, place.previousWeight]));
    const sets = e.sets.map((set) =>
      bySet.has(set.localId) ? { ...set, weight: bySet.get(set.localId)! } : set,
    );
    return { ...e, loadBasis: block.previousBasis, sets };
  });
  if (restoredLocalIds.length === 0) return { draft, restoredLocalIds };
  return { draft: { ...draft, exercises }, restoredLocalIds };
}

/** One queued set the halving moved, with the weight (kg) it carried;
 * `index` is the set's place in its entry's `sets` (queued sets have
 * no id). */
export interface QueuedLoadBasisSetPlace {
  index: number;
  previousWeight: number;
}

/** One queued entry a basis change moved (payload + position), with
 * the basis it carried and every set weight it replaced. */
export interface QueuedLoadBasisEntrySnapshot {
  payloadId: string;
  position: number;
  previousBasis: LoadBasis | null | undefined;
  sets: QueuedLoadBasisSetPlace[];
}

/**
 * A queued save payload after a basis change (d22): every entry of
 * that movement and label whose basis is `per-side` takes the new
 * reading (basis to `total`, or set weights halved in kg). Order,
 * positions, and every other field are kept; an untouched payload is
 * returned as the same object. The snapshot carries no `payloadId` —
 * the queue adds it.
 */
export function rebaseQueuedSessionLoadBasis<T extends LogSessionDTO>(
  dto: T,
  exerciseName: string,
  setupLabel: string | null,
  mode: LoadBasisChangeMode,
): { dto: T; snapshot: Array<Omit<QueuedLoadBasisEntrySnapshot, 'payloadId'>> } {
  const snapshot: Array<Omit<QueuedLoadBasisEntrySnapshot, 'payloadId'>> = [];
  const exercises = dto.exercises.map((entry): LoggedExerciseInputDTO => {
    const sourceBasis = mode === 'read-as-per-side' || mode === 'double-numbers' ? 'total' : 'per-side';
    if (
      !sameMovement(entry.exerciseName, exerciseName) ||
      !setupLabelMatches(entry.setupLabel, setupLabel) ||
      entry.loadBasis !== sourceBasis
    ) {
      return entry;
    }
    let sets = entry.sets;
    const setPlaces: QueuedLoadBasisSetPlace[] = [];
    if (mode === 'halve-numbers' || mode === 'double-numbers') {
      const scale = mode === 'halve-numbers' ? halfWeightKg : doubleWeightKg;
      sets = entry.sets.map((set, index) => {
        if (set.weight == null) return set;
        setPlaces.push({ index, previousWeight: set.weight });
        return { ...set, weight: scale(set.weight) };
      });
    }
    snapshot.push({
      position: entry.position,
      previousBasis: entry.loadBasis,
      sets: setPlaces,
    });
    return {
      ...entry,
      loadBasis:
        mode === 'read-as-total'
          ? 'total'
          : mode === 'read-as-per-side'
            ? 'per-side'
            : entry.loadBasis,
      sets,
    };
  });
  if (snapshot.length === 0) return { dto, snapshot: [] };
  return { dto: { ...dto, exercises }, snapshot };
}

/**
 * Restore ONLY the queued entries named by `entries` (by position):
 * each to the basis it carried and each named set to the weight it
 * carried. A position not present is skipped without error.
 */
export function restoreQueuedSessionLoadBasis<T extends LogSessionDTO>(
  dto: T,
  entries: ReadonlyArray<Omit<QueuedLoadBasisEntrySnapshot, 'payloadId'>>,
): T {
  if (entries.length === 0) return dto;
  const byPosition = new Map(entries.map((entry) => [entry.position, entry]));
  let changed = false;
  const exercises = dto.exercises.map((entry): LoggedExerciseInputDTO => {
    const saved = byPosition.get(entry.position);
    if (!saved) return entry;
    changed = true;
    const byIndex = new Map(saved.sets.map((place) => [place.index, place.previousWeight]));
    const sets = entry.sets.map((set, index) =>
      byIndex.has(index) ? { ...set, weight: byIndex.get(index)! } : set,
    );
    return { ...entry, loadBasis: saved.previousBasis, sets };
  });
  return changed ? { ...dto, exercises } : dto;
}

// ──────────────────────────────────────────────────────────────────────
// Relabel counts (D4 / D9) — derived from rows, so count and write agree
// ──────────────────────────────────────────────────────────────────────

/**
 * The two counts a relabel reports, from the candidate rows it read:
 * every matching row (`total` — a row with no sets included) and the
 * matching rows that have at least one set (`liftsWithSets`). The same
 * helper serves the pre-action count and the post-write report, so the
 * number before and the number after cannot disagree by construction.
 */
export function summarizeRelabelCounts(
  rows: ReadonlyArray<{ id: string; hasSets: boolean }>,
  matchedIds: ReadonlyArray<string>,
): { total: number; liftsWithSets: number } {
  const withSets = new Set(rows.filter((r) => r.hasSets).map((r) => r.id));
  let liftsWithSets = 0;
  for (const id of matchedIds) {
    if (withSets.has(id)) liftsWithSets += 1;
  }
  return { total: matchedIds.length, liftsWithSets };
}
