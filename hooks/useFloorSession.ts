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
//     load basis, and both sides for a lift done on each side (run 20a:
//     the station's chosen value, else its setup's most recent row's,
//     else the lift's default).
//   • History — the full shared 200-session history cache for plan
//     derivation, setup lists, and per-setup all-time records.

import { useEffect, useMemo, useRef } from 'react';
import {
  useWorkoutStore,
  useProgramOverrideStore,
  useSplitPreferenceStore,
} from '../stores';
import { useSessionHistory } from './queries';
import { useNowTick } from './useNowTick';
import {
  deriveSetupList,
  resolveEachSide,
  resolveLiveSlots,
  setVolumeKg,
  formatElapsed,
  setupKey,
} from '../services';
import { SYSTEM_EXERCISES_BY_SLUG } from '../shared/exercises';

export function useFloorSession() {
  const draft = useWorkoutStore((s) => s.draft);
  const sessionStartedAt = useWorkoutStore((s) => s.sessionStartedAt);
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  const isSaving = useWorkoutStore((s) => s.isSaving);
  const sessionError = useWorkoutStore((s) => s.sessionError);
  const hydrateFromSplit = useWorkoutStore((s) => s.hydrateFromSplit);
  const reconcileUntouchedSetups = useWorkoutStore((s) => s.reconcileUntouchedSetups);
  const programOverrides = useProgramOverrideStore((s) => s.overrides);
  const edition = useSplitPreferenceStore((s) => s.edition);

  // Full cached history (200 sessions) — feeds synchronous session-start
  // default setup resolution and Floor plan/record derivations.
  const historyQuery = useSessionHistory();
  const history = historyQuery.data ?? [];

  // Hydrate the draft from the program slots once per session — never
  // blocks on network so offline or slow starts open immediately.
  const hydratedRef = useRef(false);
  const reconciledHistoryRef = useRef(false);
  useEffect(() => {
    if (!draft) {
      hydratedRef.current = false;
      reconciledHistoryRef.current = false;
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
      if (historyQuery.data !== undefined) {
        reconciledHistoryRef.current = true;
      }
    }
  }, [draft, hydrateFromSplit, programOverrides, edition, history, historyQuery.data]);

  // Late-arriving history reconciliation: if the session hydrated while
  // the 200-session history request was still in flight, re-resolve
  // default setup and basis once history lands for every untouched station
  // (0 sets logged and no setup/basis chosen by hand).
  useEffect(() => {
    if (!draft) {
      reconciledHistoryRef.current = false;
      return;
    }
    if (reconciledHistoryRef.current) return;
    if (historyQuery.data === undefined) return;
    reconciledHistoryRef.current = true;
    if (draft.exercises.length === 0) return;
    reconcileUntouchedSetups({
      sessions: historyQuery.data,
      overrides: programOverrides,
      edition,
    });
  }, [draft, historyQuery.data, reconcileUntouchedSetups, programOverrides, edition]);

  // Live stats — tonnage routed through setVolumeKg with each station's
  // own load basis.
  const nowTick = useNowTick();
  // Run 20a - each station's sides, resolved once per draft/history
  // change (never per tick): the station's chosen value, else its
  // setup's most recent row's stored fact, else the lift's default.
  const eachSideByStation = useMemo(() => {
    const resolved = new Map<string, boolean>();
    if (!draft) return resolved;
    const setupLists = new Map<string, ReturnType<typeof deriveSetupList>>();
    for (const e of draft.exercises) {
      let setups = setupLists.get(e.exerciseName);
      if (!setups) {
        setups = deriveSetupList(history, e.exerciseName);
        setupLists.set(e.exerciseName, setups);
      }
      const setupValue =
        setups.find((item) => item.key === setupKey(e.exerciseName, e.setupLabel))
          ?.eachSide ?? null;
      const entry = e.exerciseSlug ? SYSTEM_EXERCISES_BY_SLUG[e.exerciseSlug] : undefined;
      resolved.set(e.localId, resolveEachSide(e.eachSide ?? setupValue, entry));
    }
    return resolved;
  }, [draft, history]);
  const sessionSets = draft
    ? draft.exercises.reduce((n, e) => n + e.sets.length, 0)
    : 0;
  const sessionKg = draft
    ? draft.exercises.reduce(
        (n, e) =>
          n +
          e.sets.reduce(
            (m, s) => m + setVolumeKg(s, e.loadBasis, undefined, eachSideByStation.get(e.localId) ?? false),
            0,
          ),
        0,
      )
    : 0;
  const clockStart = sessionStartedAt ?? draft?.date ?? null;
  const elapsed = clockStart ? formatElapsed(clockStart, nowTick) : '00:00';

  return {
    draft,
    isSessionActive,
    isSaving,
    sessionError,
    sessionSets,
    sessionKg,
    elapsed,
    history,
  };
}
