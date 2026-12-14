// stores/setupContinuitySync.ts
// SETUP CONTINUITY (Run A) — the three holders of an old setup name
// follow a relabel, together: the workout draft in progress, the pinned
// program slots, and the saves waiting for a connection. A relabel that
// reached the database but not these would let the next save re-create
// the retired setup.
//
// This module sits in stores/ on purpose. The pure helpers are
// services/setupContinuity.ts (no DB, no React, no store instance);
// applying them means WRITING the draft store, the override store, and
// the save queue — so the caller must be a layer allowed to reach a
// store. services/ already imports stores/ (BaseQueueService ->
// zustandStorage) and stores/ imports services/, so a service reaching a
// store instance would close a cycle; the wiring is kept here instead
// and is React-free (plain module state — no hook, no context).
//
// A RESTORE puts back ONLY the exact holders moved by the relabel
// (by draft block localId, pin slot key, and queued entry place),
// leaving holders that already carried the surviving setup untouched.

import { useWorkoutStore } from './workoutStore';
import { useProgramOverrideStore } from './programOverrideStore';
import { useSplitPreferenceStore } from './splitPreferenceStore';
import {
  sessionSaveQueue,
  type DraftLoadBasisBlockSnapshot,
  type QueuedEntryPlace,
  type QueuedLoadBasisEntrySnapshot,
} from '../services';
import type { LiveProgram } from '../shared/types';
import type { LoadBasisChangeMode } from '../utils/supabase/repositories';

/** Exact identities of the three device-side holders moved by one relabel. */
export interface MovedHolders {
  /** Local ids of the draft blocks that moved. */
  draftBlockIds: string[];
  /** Slot keys of the pinned program overrides that moved. */
  pinKeys: string[];
  /** Places (payloadId + position) of the queued session entries that moved. */
  queuedEntries: QueuedEntryPlace[];
}

export interface HolderSyncResult extends MovedHolders {
  /** Draft blocks that took the new label. */
  draftBlocks: number;
  /** Pinned slots that took the new label. */
  pins: number;
  /** Queued payloads that took the new label. */
  queuedSaves: number;
}

/** Move every holder of `oldLabel` for one movement onto `newLabel`.
 * Runs without a React context — call it after the write lands.
 * Returns counts and the exact identities that moved so UNDO can put
 * back only those holders. */
export function syncHoldersWithRelabel(
  exerciseName: string,
  oldLabel: string | null,
  newLabel: string | null,
): HolderSyncResult {
  const draftBlockIds = useWorkoutStore
    .getState()
    .relabelDraftSetups(exerciseName, oldLabel, newLabel);

  const { edition, liveProgram } = useSplitPreferenceStore.getState();
  const draftProgram = useWorkoutStore.getState().draft?.program;
  const extraPrograms: LiveProgram[] = [];
  if (liveProgram.kind === 'generated') extraPrograms.push(liveProgram);
  if (draftProgram?.kind === 'generated') extraPrograms.push(draftProgram);

  const pinKeys = useProgramOverrideStore
    .getState()
    .relabelSetupPins(exerciseName, oldLabel, newLabel, {
      edition,
      extraPrograms,
    });

  const queuedEntries = sessionSaveQueue.relabelQueuedSetups(
    exerciseName,
    oldLabel,
    newLabel,
  );
  const queuedSaves = new Set(queuedEntries.map((e) => e.payloadId)).size;

  return {
    draftBlocks: draftBlockIds.length,
    pins: pinKeys.length,
    queuedSaves,
    draftBlockIds,
    pinKeys,
    queuedEntries,
  };
}

/** Exact identities of the device-side holders moved by one load-basis
 * change (d22). Program pins carry no basis, so there is nothing of
 * theirs to move. */
export interface HolderLoadBasisSnapshot {
  mode: LoadBasisChangeMode;
  /** Draft blocks moved, with the basis and set weights they carried. */
  draftBlocks: DraftLoadBasisBlockSnapshot[];
  /** Queued entries moved, with the basis and set weights they carried. */
  queuedEntries: QueuedLoadBasisEntrySnapshot[];
}

export interface HolderLoadBasisSyncResult {
  draftBlocks: number;
  queuedSaves: number;
}

/** Move every in-flight holder of one setup onto the new basis reading
 * (`read-as-total`: basis to total, typed weights kept; `halve-numbers`:
 * weights halved): the workout draft in progress and the saves waiting
 * for a connection. Runs without a React context — call it after the
 * write lands. Returns the exact snapshot that moved so UNDO can put
 * back only those holders. */
export function syncHoldersWithLoadBasis(
  exerciseName: string,
  setupLabel: string | null,
  mode: LoadBasisChangeMode,
): HolderLoadBasisSnapshot {
  const draftBlocks = useWorkoutStore
    .getState()
    .rebaseDraftSetupLoadBasis(exerciseName, setupLabel, mode);
  const queuedEntries = sessionSaveQueue.rebaseQueuedSetupsLoadBasis(
    exerciseName,
    setupLabel,
    mode,
  );
  return { mode, draftBlocks, queuedEntries };
}

/** Put back ONLY the exact holders moved by a load-basis change, each
 * to the basis and set weights it carried. Any holder that no longer
 * exists (removed draft block, flushed queued save) is skipped. */
export function restoreHoldersLoadBasis(
  snapshot: HolderLoadBasisSnapshot,
): HolderLoadBasisSyncResult {
  const draftBlocks = useWorkoutStore
    .getState()
    .restoreDraftSetupLoadBasis(snapshot.draftBlocks);
  const queuedEntries = sessionSaveQueue.restoreQueuedSetupsLoadBasis(
    snapshot.queuedEntries,
  );
  return {
    draftBlocks: draftBlocks.length,
    queuedSaves: new Set(queuedEntries.map((e) => e.payloadId)).size,
  };
}

/** Put back ONLY the exact holders moved by a relabel, each to
 * `previousLabel` (null = plain). Any holder that no longer exists
 * (removed draft block, cleared/unpinned override, flushed queued save)
 * is skipped without error. */
export function restoreMovedHolders(
  moved: MovedHolders,
  previousLabel: string | null,
): HolderSyncResult {
  const draftBlockIds = useWorkoutStore
    .getState()
    .restoreDraftSetups(moved.draftBlockIds, previousLabel);
  const pinKeys = useProgramOverrideStore
    .getState()
    .restoreSetupPins(moved.pinKeys, previousLabel);
  const queuedEntries = sessionSaveQueue.restoreQueuedSetups(
    moved.queuedEntries,
    previousLabel,
  );
  const queuedSaves = new Set(queuedEntries.map((e) => e.payloadId)).size;

  return {
    draftBlocks: draftBlockIds.length,
    pins: pinKeys.length,
    queuedSaves,
    draftBlockIds,
    pinKeys,
    queuedEntries,
  };
}
