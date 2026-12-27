// hooks/usePartnerLoggedForMe.ts
// THE PARTNER'S SETS IN MY OWN SESSION, LIVE (owner, 2026-12-26:
// "Partner training together should show the logs live, otherwise it's
// very confusing"). While attached to a running partner session and my
// draft has a server session row, this polls MY OWN session's lifts and
// hands back the rows my partner logged into it (`logged_by` not null:
// rows I logged myself carry null). Read only — the Floor draws them as
// done sets on the station. The tick is the partner running poll's
// shorter sibling, returning to the front re-reads at once, a failed
// read keeps the last known rows, and without a server session nothing
// is read at all.

import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { WorkoutService } from '../services';
import { subscribeSessionLive } from '../utils/supabase';
import type { ID, LoggedExerciseWithSets } from '../shared/types';

/** How often the own-session partner-rows read repeats while attached
 *  and the app is active. */
export const PARTNER_SET_POLL_MS = 10_000;

export interface PartnerLoggedForMe {
  /** The rows my partner typed into my running session. */
  lifts: LoggedExerciseWithSets[];
  /** Re-read at once (after my own delete: a phone's own ping is not
   *  delivered back to it, so the writer reloads by hand). */
  reload: () => Promise<void>;
}

export function usePartnerLoggedForMe(
  serverSessionId: ID | null,
  enabled: boolean,
): PartnerLoggedForMe {
  const [lifts, setLifts] = useState<LoggedExerciseWithSets[]>([]);

  const load = useCallback(async () => {
    if (!enabled || !serverSessionId) return;
    const res = await WorkoutService.getSessionDetail(serverSessionId);
    if (!res.success || !res.data) return;
    setLifts(res.data.exercises.filter((lift) => lift.loggedBy != null));
  }, [enabled, serverSessionId]);

  useEffect(() => {
    if (!enabled || !serverSessionId) {
      setLifts([]);
      return;
    }
    void load();
  }, [enabled, serverSessionId, load]);

  // Q47b: the partner's write on this session pings us - re-read at
  // once instead of waiting for the 10s fallback tick.
  useEffect(() => {
    if (!enabled || !serverSessionId) return;
    return subscribeSessionLive(serverSessionId, () => {
      void load();
    });
  }, [enabled, serverSessionId, load]);

  // Returning to the front re-reads at once (both phones agree).
  useEffect(() => {
    if (!enabled || !serverSessionId) return;
    const onChange = (state: string) => {
      if (state === 'active') void load();
    };
    // r4-exempt: the subscription this returns is removed in the cleanup
    // right below (the paired remove, by the subscription's own handle).
    const subscription = AppState.addEventListener('change', onChange);
    return () => subscription.remove();
  }, [enabled, serverSessionId, load]);

  // The tick: while attached and active, the read repeats.
  useEffect(() => {
    if (!enabled || !serverSessionId) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, PARTNER_SET_POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, serverSessionId, load]);

  return { lifts, reload: load };
}
