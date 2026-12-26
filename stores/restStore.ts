// stores/restStore.ts
// THE REST CLOCK (docs/architecture/scoreboard-thesis.md §7) —
// after every LOG SET a rest runs at the ONE default interval
// (constants' REST_DEFAULT_SEC, 90s). `endsAt` is the epoch-ms
// deadline — ephemeral, matching the draft's in-memory lifecycle
// (a reload clears it, correctly, because the draft itself lives
// in memory). Nothing here joins the data spine and nothing is
// tuned: no steppers, no per-exercise memory, no settings row —
// the clock starts, it runs, it ends. The 5 SECTION markers below
// are load-bearing: audit-state (D10) flags any Zustand store
// missing them.

// =============================================================================
// SECTION: Loading
// (No loading state — the countdown resolves synchronously from endsAt.)
// =============================================================================

// =============================================================================
// SECTION: Error
// (No error state — arithmetic cannot fail.)
// =============================================================================

// =============================================================================
// SECTION: Modals
// (No modal state — the rest reads inline on the Floor, never in a sheet.)
// =============================================================================

// =============================================================================
// SECTION: Selection
// (No selection state — see UI below.)
// =============================================================================

// =============================================================================
// SECTION: UI
// endsAt — the running rest's deadline (epoch ms), null when no rest
// is running. Settled (the countdown reached 0) is DERIVED at read:
// endsAt != null && now >= endsAt.
// =============================================================================

import { create } from 'zustand';
import { REST_DEFAULT_SEC } from '../constants';

/** The rest countdown's ceiling — a defensive clamp on startRest. */
export const REST_MAX_SEC = 600;

/** Whose rest the clock holds: the signed-in lifter's or the partner's
 *  side of the station (train together) — two clocks, never shared
 *  (owner, 2026-12-26: Tina's rest never shows on my side). */
export type RestSide = 'you' | 'partner';

interface RestState {
  // SECTION: Loading
  // (intentionally empty)

  // SECTION: Error
  // (intentionally empty)

  // SECTION: Modals
  // (intentionally empty)

  // SECTION: Selection
  // (intentionally empty)

  // SECTION: UI
  endsAt: number | null;
  partnerEndsAt: number | null;
  startRest: (sec?: number, side?: RestSide) => void;
  adjustRest: (deltaSeconds: number, side?: RestSide) => void;
  dismissRest: (side?: RestSide) => void;
}

export const useRestStore = create<RestState>()((set, get) => ({
  // SECTION: Loading
  // (intentionally empty)

  // SECTION: Error
  // (intentionally empty)

  // SECTION: Modals
  // (intentionally empty)

  // SECTION: Selection
  // (intentionally empty)

  // SECTION: UI
  endsAt: null,
  partnerEndsAt: null,
  startRest: (sec, side = 'you') => {
    const s = Math.max(1, Math.min(REST_MAX_SEC, sec ?? REST_DEFAULT_SEC));
    const end = Date.now() + s * 1000;
    set(side === 'partner' ? { partnerEndsAt: end } : { endsAt: end });
  },
  adjustRest: (deltaSeconds, side = 'you') => {
    const endsAt = side === 'partner' ? get().partnerEndsAt : get().endsAt;
    if (endsAt == null) return;
    const now = Date.now();
    if (Math.floor((endsAt - now) / 1000) <= 0) return;
    const nextEndsAt = Math.max(
      now,
      Math.min(now + REST_MAX_SEC * 1000, endsAt + deltaSeconds * 1000),
    );
    set(side === 'partner' ? { partnerEndsAt: nextEndsAt } : { endsAt: nextEndsAt });
  },
  dismissRest: (side = 'you') =>
    set(side === 'partner' ? { partnerEndsAt: null } : { endsAt: null }),
}));
