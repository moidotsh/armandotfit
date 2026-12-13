// stores/programOverrideStore.ts
// Standing per-slot program substitutions ("this gym has no leg
// press"). Persisted client-side; the authored program in splits.ts is
// never modified. Promoted from candidate to built by owner decision
// (2026-10-17) — the swap flow existed first; repeated same-swaps were
// the anticipated trigger.
//
// The 5 SECTION markers below are load-bearing: audit-state (D10)
// flags any Zustand store missing them.

// =============================================================================
// SECTION: Loading
// (No loading state — persisted preferences resolve synchronously.)
// =============================================================================

// =============================================================================
// SECTION: Error
// (No error state — the persist middleware falls back to defaults.)
// =============================================================================

// =============================================================================
// SECTION: Modals
// (No modal state — the swap sheet is screen-owned.)
// =============================================================================

// SECTION: Selection
// selectedSlotKey — which program slot's swap sheet is open (screen
// convenience; drives the single mounted SwapExerciseSheet).
// =============================================================================

// =============================================================================
// SECTION: UI
// overrides — slotKey → the slot's standing edit (swap, prescription,
// or removal — shared/types ProgramSlotOverride). Merged on write, so
// a swap keeps a prior sets/reps edit and vice versa; clearOverride
// deletes the whole entry, restoring the authored slot (the default).
// =============================================================================

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { zustandStorage } from './storage';
import {
  legacySetupFromTags,
  normalizeSetupLabel,
  relabelOverrideSetupsForExercise,
  restoreOverrideSetupsByKeys,
  type PinLiftContext,
} from '../services';
import type { ProgramSlotOverride } from '../shared/types';

/** The store's override value — the shared vocabulary (swap, sets,
 * reps, setupLabel, removed). Persisted blobs written before the edit-mode
 * fields existed ({slug, name} only) remain valid: the new fields are
 * optional. */
export type ProgramOverride = ProgramSlotOverride;

/** Lift persisted v0 override blobs (which carried `tags: string[]`) into
 * `setupLabel?: string | null` and drop `tags`. An override carrying both
 * keeps its `setupLabel`. An override without `tags` passes through untouched. */
export function migrateProgramOverrides(
  overrides: Record<string, unknown>,
): Record<string, ProgramOverride> {
  const next: Record<string, ProgramOverride> = {};
  for (const [key, raw] of Object.entries(overrides)) {
    if (!raw || typeof raw !== 'object') continue;
    const { tags, ...rest } = raw as Record<string, unknown>;
    if ('setupLabel' in rest && rest.setupLabel !== undefined) {
      next[key] = {
        ...(rest as ProgramOverride),
        setupLabel: normalizeSetupLabel(rest.setupLabel as string | null),
      };
    } else if (Array.isArray(tags)) {
      next[key] = {
        ...(rest as ProgramOverride),
        setupLabel: legacySetupFromTags(tags as string[]),
      };
    } else {
      next[key] = rest as ProgramOverride;
    }
  }
  return next;
}

interface ProgramOverrideState {
  // SECTION: Loading
  // (intentionally empty)

  // SECTION: Error
  // (intentionally empty)

  // SECTION: Modals
  // (intentionally empty)

  // SECTION: Selection
  selectedSlotKey: string | null;
  selectSlot: (key: string | null) => void;

  // SECTION: UI
  overrides: Record<string, ProgramOverride>;
  /** Merge `next` into the slot's standing edit — independent axes
   * (which exercise / how much) evolve without clobbering each other.
   * Explicit `undefined` fields do overwrite (a full replace passes
   * them deliberately). */
  setOverride: (key: string, next: ProgramOverride) => void;
  clearOverride: (key: string) => void;
  /** SETUP CONTINUITY (Run A / exact holders): every pin whose slot
   *  resolves to `exerciseName` and names the old setup label takes
   *  the new one. Pins of other lifts and pins whose lift cannot be
   *  told never move. Returns the exact slot keys that moved. */
  relabelSetupPins: (
    exerciseName: string,
    oldLabel: string | null,
    newLabel: string | null,
    context?: PinLiftContext,
  ) => string[];
  /** Restore ONLY the pinned slots named by `keys` to `label`
   *  (null = plain). Cleared or unpinned slots are skipped without error. */
  restoreSetupPins: (
    keys: ReadonlyArray<string>,
    label: string | null,
  ) => string[];
}

export const useProgramOverrideStore = create<ProgramOverrideState>()(
  persist(
    (set) => ({
      // SECTION: Loading
      // (intentionally empty)

      // SECTION: Error
      // (intentionally empty)

      // SECTION: Modals
      // (intentionally empty)

      // SECTION: Selection
      selectedSlotKey: null,
      selectSlot: (key) => set({ selectedSlotKey: key }),

      // SECTION: UI
      overrides: {},
      setOverride: (key, next) =>
        set((state) => {
          const merged = { ...state.overrides[key], ...next } as Record<string, unknown>;
          for (const field of Object.keys(merged)) {
            if (merged[field] === undefined) delete merged[field];
          }
          if (Object.keys(merged).length === 0) {
            if (!(key in state.overrides)) return state;
            const cleaned = { ...state.overrides };
            delete cleaned[key];
            return { overrides: cleaned };
          }
          return {
            overrides: { ...state.overrides, [key]: merged as ProgramOverride },
          };
        }),
      clearOverride: (key) =>
        set((state) => {
          if (!(key in state.overrides)) return state;
          const next = { ...state.overrides };
          delete next[key];
          return { overrides: next };
        }),
      relabelSetupPins: (exerciseName, oldLabel, newLabel, context) => {
        let moved: string[] = [];
        set((state) => {
          const { overrides: next, movedKeys } = relabelOverrideSetupsForExercise(
            state.overrides,
            exerciseName,
            oldLabel,
            newLabel,
            context,
          );
          moved = movedKeys;
          return movedKeys.length > 0 ? { overrides: next } : state;
        });
        return moved;
      },
      restoreSetupPins: (keys, label) => {
        if (keys.length === 0) return [];
        let restored: string[] = [];
        set((state) => {
          const { overrides: next, restoredKeys } = restoreOverrideSetupsByKeys(
            state.overrides,
            keys,
            label,
          );
          restored = restoredKeys;
          return restoredKeys.length > 0 ? { overrides: next } : state;
        });
        return restored;
      },
    }),
    {
      name: 'armandotfit:program-overrides',
      // v1: lift legacy `tags: string[]` overrides into `setupLabel: string | null`
      // (`[]` -> `null`) and delete `tags`.
      version: 1,
      migrate: (persisted, fromVersion) => {
        if (!persisted || typeof persisted !== 'object') return persisted;
        const state = persisted as Record<string, unknown>;
        if (fromVersion < 1 && state.overrides && typeof state.overrides === 'object') {
          return {
            ...state,
            overrides: migrateProgramOverrides(state.overrides as Record<string, unknown>),
          };
        }
        return persisted;
      },
      storage: createJSONStorage(() => zustandStorage),
    },
  ),
);
