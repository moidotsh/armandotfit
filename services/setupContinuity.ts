// services/setupContinuity.ts
// SETUP CONTINUITY (Run A, data layer): the pure helpers that keep a
// lifter's in-flight state in step with a relabel. Everything here is a
// pure function over plain values — no DB, no React, no store instance —
// so each helper runs without a React context and is unit-tested without
// a provider. The holders themselves (the draft, the pinned slots, the
// queued saves) are written through by `stores/setupContinuitySync.ts`.

import type {
  LogSessionDTO,
  LoggedExerciseInputDTO,
  ProgramSlotOverride,
} from '../shared/types';
import { normalizeSetupLabel } from './loadBasis';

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
  const next = normalizeSetupLabel(newLabel);
  const relabelEntry = (entry: LoggedExerciseInputDTO): LoggedExerciseInputDTO => {
    if (!sameMovement(entry.exerciseName, exerciseName) || !setupLabelMatches(entry.setupLabel, oldLabel)) {
      return entry;
    }
    return { ...entry, setupLabel: next };
  };
  let changed = false;
  const exercises = dto.exercises.map((entry) => {
    const out = relabelEntry(entry);
    if (out !== entry) changed = true;
    return out;
  });
  if (!changed) return dto;
  return { ...dto, exercises };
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
