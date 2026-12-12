// hooks/useFloorSession.ts
//
// The live session's composite state (S16): draft lifecycle + stats +
// cached history, one hook so the Floor is composition instead of
// orchestration. Everything here is computed at read or held in the
// workout store — nothing is persisted by this hook.
//
//   • Hydration — the draft seeds from the program slots once per
//     session (local + synchronous; the program is TypeScript data).
//     Each station resolves its default setup and load basis
//     synchronously from the cached 200-session history and program
//     overrides. Idempotent via ref + the empty-draft check, so a user
//     who discards all exercises and re-adds manually won't get
//     re-seeded, and a continued session keeps its exact setup & basis.
//   • Stats — elapsed (useNowTick owns the paired interval), filled
//     sets, tonnage routed through setVolumeKg with each station's
//     load basis.
//   • History — the full shared 200-session history cache for plan
//     derivation, setup lists, and per-setup all-time records.

import { useEffect, useRef } from 'react';
import {
  useWorkoutStore,
  useProgramOverrideStore,
  useSplitPreferenceStore,
} from '../stores';
import { useSessionHistory, useTopSetsByName } from './queries';
import { useNowTick } from './useNowTick';
import { resolveLiveSlots, setVolumeKg, formatElapsed } from '../services';

export function useFloorSession() {
  const draft = useWorkoutStore((s) => s.draft);
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  const isSaving = useWorkoutStore((s) => s.isSaving);
  const sessionError = useWorkoutStore((s) => s.sessionError);
  const hydrateFromSplit = useWorkoutStore((s) => s.hydrateFromSplit);
  const programOverrides = useProgramOverrideStore((s) => s.overrides);
  const edition = useSplitPreferenceStore((s) => s.edition);

  // Full cached history (200 sessions) — feeds synchronous session-start
  // default setup resolution and Floor plan/record derivations.
  const historyQuery = useSessionHistory();
  const history = historyQuery.data ?? [];

  // Hydrate the draft from the program slots once per session.
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (!draft) {
      hydratedRef.current = false;
      return;
    }
    if (hydratedRef.current) return;
    if (draft.exercises.length > 0) return;
    // A continuation block (the receipt's CONTINUE verb) opens with
    // fresh stations — no split hydration. A null day cannot resolve
    // slots anyway (ad-hoc continuing ad-hoc).
    if (draft.adHoc || draft.day == null) {
      hydratedRef.current = true;
      return;
    }
    hydratedRef.current = true;
    const slots = resolveLiveSlots(
      draft.program,
      draft.day,
      draft.sessionMode,
      programOverrides,
      edition,
    );
    if (slots.length > 0) {
      hydrateFromSplit(slots, {
        sessions: history,
        overrides: programOverrides,
      });
    }
  }, [draft, hydrateFromSplit, programOverrides, edition, history]);

  // Live stats — tonnage routed through setVolumeKg with each station's
  // own load basis.
  const nowTick = useNowTick();
  const sessionSets = draft
    ? draft.exercises.reduce((n, e) => n + e.sets.length, 0)
    : 0;
  const sessionKg = draft
    ? draft.exercises.reduce(
        (n, e) =>
          n + e.sets.reduce((m, s) => m + setVolumeKg(s, e.loadBasis), 0),
        0,
      )
    : 0;
  const elapsed = draft?.date ? formatElapsed(draft.date, nowTick) : '00:00';

  // Legacy topSets kept until Commit 2 migrates Floor.tsx onto derivePlan.
  const topSets = useTopSetsByName().map;

  return {
    draft,
    isSessionActive,
    isSaving,
    sessionError,
    sessionSets,
    sessionKg,
    elapsed,
    history,
    topSets,
  };
}
