// stores/splitPreferenceStore.ts
// The remembered split defaults — what the launcher + picker open with.
// Persisted (unlike the ephemeral draft): the user trains ONE program,
// and re-choosing "AM/PM" every single session is exactly the friction
// the funnel must not have. The 5 SECTION markers below are
// load-bearing: audit-state (D10) flags any Zustand store missing them.

// =============================================================================
// SECTION: Loading
// (No loading state — preferences resolve synchronously from storage.)
// =============================================================================

// =============================================================================
// SECTION: Error
// (No error state — storage failures fall back to the defaults via the
// persist middleware's own merge.)
// =============================================================================

// =============================================================================
// SECTION: Modals
// (No modal state — preferences are edited inline in the picker.)
// =============================================================================

// =============================================================================
// SECTION: Selection
// (No selection state — see UI below.)
// =============================================================================

// =============================================================================
// SECTION: UI
// liveProgram — THE LIVE PROGRAM: what the user is actually running
// (the editions, an authored starter, or a generated board by seed —
// shared/types/program.ts). Adopting a starter/generated program
// rewrites THIS without touching splitType, so the edition preference
// survives for the couple page and the lab's comparison baseline.
// splitType — the remembered EDITION (the picker's edition-live
// default; 'oneADay' upper focus is the default for a fresh install and
// a new account, owner 2026-12-26). A persisted state keeps whatever
// the lifter already had: the persist merge puts the stored keys over
// these defaults, so no existing user is overwritten. setPreference
// with a splitType keeps liveProgram in sync — choosing an edition at
// the selector IS making it live.
// sessionMode — the AM/PM window the picker opens with.
// Every session start re-writes the defaults (the last choice wins).
// =============================================================================

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { zustandStorage } from './storage';
import { hasLocalStorage, isNative } from '../utils/platform';
import type { LiveProgram, PreferredSplit } from '../shared/types';
import type { SessionMode } from '../constants';

const NAME = 'armandotfit:split-preference';

interface SplitPreferenceState {
  // SECTION: Loading
  // (intentionally empty)

  // SECTION: Error
  // (intentionally empty)

  // SECTION: Modals
  // (intentionally empty)

  // SECTION: Selection
  // (intentionally empty)

  // SECTION: UI
  splitType: PreferredSplit;
  sessionMode: SessionMode;
  /** THE PROGRAM EDITION: 'upper' (the original) or 'lower' (the female equivalent). */
  edition: 'upper' | 'lower';
  /** THE LIVE PROGRAM — the default is the primary authored edition. */
  liveProgram: LiveProgram;
  /** Whose session a swap on a shared station reaches (Q18): just mine, or both of us. */
  swapScope: 'me' | 'both';
  setPreference: (pref: { splitType?: PreferredSplit; sessionMode?: SessionMode; edition?: 'upper' | 'lower'; swapScope?: 'me' | 'both' }) => void;
  /** MAKE LIVE — adopt any program. Adopting an edition also becomes
   * the remembered edition default (one source of truth per kind). */
  setLiveProgram: (program: LiveProgram) => void;
}

export const useSplitPreferenceStore = create<SplitPreferenceState>()(
  persist(
    (set) => ({
      // SECTION: Loading
      // (intentionally empty)

      // SECTION: Error
      // (intentionally empty)

      // SECTION: Modals
      // (intentionally empty)

      // SECTION: Selection
      // (intentionally empty)

      // SECTION: UI
      splitType: 'oneADay',
      sessionMode: 'am',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'oneADay' },
      swapScope: 'me',
      setPreference: (pref) =>
        set((state) => ({
          ...state,
          ...pref,
          // Choosing an edition at the selector makes it live.
          ...(pref.splitType
            ? { liveProgram: { kind: 'edition', split: pref.splitType } as LiveProgram }
            : {}),
        })),
      setLiveProgram: (program) =>
        set((state) => ({
          ...state,
          liveProgram: program,
          ...(program.kind === 'edition' ? { splitType: program.split } : {}),
        })),
    }),
    {
      name: NAME,
      storage: createJSONStorage(() => zustandStorage),
    },
  ),
);

// =============================================================================
// FRESH DEVICE
// True when nothing was stored under NAME through the store's own storage
// adapter as this module loaded (a new phone, a cleared browser); read at
// sign-in by components/composed/ProgramPreferenceSync.tsx, which then
// seeds the three travelling keys from the account. Settled in the first
// microtask, ahead of persist's own hydration. False where the storage
// itself does not exist (the static export render): the adapter answers
// null there too, and that is not a fresh device.
// =============================================================================

let freshDevice = false;
void zustandStorage.getItem(NAME).then((stored) => {
  freshDevice = stored === null && (isNative || hasLocalStorage());
});

export const isFreshDevice = (): boolean => freshDevice;
