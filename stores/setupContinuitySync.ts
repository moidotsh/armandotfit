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
// A RESTORE is the same move in reverse: pass the restored label as
// `newLabel` (null = plain) and the label those rows were carrying as
// `oldLabel`.

import { useWorkoutStore } from './workoutStore';
import { useProgramOverrideStore } from './programOverrideStore';
import { sessionSaveQueue } from '../services';

export interface HolderSyncResult {
  /** Draft blocks that took the new label. */
  draftBlocks: number;
  /** Pinned slots that took the new label. */
  pins: number;
  /** Queued payloads that took the new label. */
  queuedSaves: number;
}

/** Move every holder of `oldLabel` for one movement onto `newLabel`.
 * Runs without a React context — call it after the write lands. */
export function syncHoldersWithRelabel(
  exerciseName: string,
  oldLabel: string | null,
  newLabel: string | null,
): HolderSyncResult {
  const draftBefore = useWorkoutStore.getState().draft;
  const blocksBefore = draftBefore?.exercises ?? [];
  useWorkoutStore.getState().relabelDraftSetups(exerciseName, oldLabel, newLabel);
  const blocksAfter = useWorkoutStore.getState().draft?.exercises ?? [];
  const draftBlocks = blocksAfter.filter((b, i) => b !== blocksBefore[i]).length;

  const pinsBefore = useProgramOverrideStore.getState().overrides;
  useProgramOverrideStore.getState().relabelSetupPins(oldLabel, newLabel);
  const pinsAfter = useProgramOverrideStore.getState().overrides;
  const pins = Object.keys(pinsAfter).filter((k) => pinsAfter[k] !== pinsBefore[k]).length;

  const queuedSaves = sessionSaveQueue.relabelQueuedSetups(exerciseName, oldLabel, newLabel);

  return { draftBlocks, pins, queuedSaves };
}
