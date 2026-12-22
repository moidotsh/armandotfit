// hooks/usePartnerSession.ts
//
// THE PARTNER CONTEXT (TRAIN TOGETHER, P2, owner decision 2026-12-22):
// one station, two lifters. When a training partner is linked, this hook
// reads the partner's RUNNING session (WorkoutService.getRunningSession),
// the partner's facts (getUserFacts: display name and unit) and the
// partner's recent sessions (the history the plan needs on the partner's
// side of the switch), and refreshes them when the app returns to the
// front and after every partner write (`refresh`). It reports `running`.
// Without a linked partner it does nothing at all.
//
// The partner's facts are READ here, never copied (D2): nothing in this
// hook writes, and nothing of the partner's reaches the signed-in
// lifter's draft or history - the Floor resolves the partner's side from
// these reads alone.

import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { WorkoutService } from '../services';
import { HISTORY_LIMIT } from './queries';
import { useAuthStore, useIsOnline, useWorkoutStore } from '../stores';
import { queryKeys } from '../lib/react-query';
import type { ID, SessionWithDetails, WeightUnit } from '../shared/types';

/** The partner's side of the station as the switch hands it over. */
export interface PartnerSessionContext {
  /** The linked partner's id, or null without a link (a guest too). */
  partnerId: ID | null;
  /** The partner's display name from getUserFacts; null until read.
   *  Never invented - the screen says `Partner` while it is null. */
  name: string | null;
  /** The partner's profile unit (users.weight_unit); kg until read. */
  unit: WeightUnit;
  /** True while the partner's running session is on the server. */
  running: boolean;
  /** The partner's running session with its lifts and sets, or null. */
  session: SessionWithDetails | null;
  /** The partner's recent sessions (the history the plan needs), the
   *  running session left out. */
  history: SessionWithDetails[];
  /** True while the reads are in flight (from the moment a partner is
   *  linked until the first read lands). */
  loading: boolean;
  /** True once the running-session read has answered. Only then does a
   *  `running` of false mean the partner's session is not on the server
   *  (offline, the last known state stands). */
  known: boolean;
  /** Re-read everything: after a partner write, or by hand. */
  refresh: () => Promise<void>;
}

/** The context with no partner linked: nothing read, nothing running. */
export const EMPTY_PARTNER_SESSION: PartnerSessionContext = {
  partnerId: null,
  name: null,
  unit: 'kg',
  running: false,
  session: null,
  history: [],
  loading: false,
  known: false,
  refresh: async () => {},
};

type Reads = Omit<PartnerSessionContext, 'partnerId' | 'refresh'>;

const IDLE_READS: Reads = {
  name: null,
  unit: 'kg',
  running: false,
  session: null,
  history: [],
  loading: false,
  known: false,
};

export function usePartnerSession(): PartnerSessionContext {
  const userId = useAuthStore((s) => s.userId);
  const online = useIsOnline();
  const queryClient = useQueryClient();
  const [partnerId, setPartnerId] = useState<ID | null>(null);
  const [reads, setReads] = useState<Reads>(IDLE_READS);

  // THE LINK - the signed-in lifter's partner, fresh online and kept per
  // lifter for an offline moment (P1's resolveTrainingPartner). Without
  // one (or a guest) the hook does nothing more.
  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      setPartnerId(null);
      setReads(IDLE_READS);
      return;
    }
    void WorkoutService.resolveTrainingPartner({ online, userId }).then((id) => {
      if (cancelled) return;
      setPartnerId(id);
      // A partner linked: the reads are in flight from this moment.
      setReads((prev) => (id ? { ...IDLE_READS, loading: true } : IDLE_READS));
    });
    return () => {
      cancelled = true;
    };
  }, [userId, online]);

  // THE READS - the running session, the facts and the history, together.
  const load = useCallback(async () => {
    if (!partnerId) return;
    setReads((prev) => ({ ...prev, loading: true }));
    const [running, facts, recent] = await Promise.all([
      WorkoutService.getRunningSession(partnerId),
      WorkoutService.getUserFacts(partnerId),
      WorkoutService.getRecentWithDetails(partnerId, HISTORY_LIMIT),
    ]);
    const session = running.success ? running.data : null;
    const history = recent.success
      ? recent.data.filter((s) => s.id !== session?.id)
      : [];
    setReads((prev) => ({
      name: facts.success ? facts.data.displayName : prev.name,
      unit: facts.success ? facts.data.weightUnit : prev.unit,
      // A read that failed keeps the last known state; a read that
      // answered says whether the session runs.
      running: running.success ? session != null : prev.running,
      session: running.success ? session : prev.session,
      history: recent.success ? history : prev.history,
      loading: false,
      known: running.success ? true : prev.known,
    }));
  }, [partnerId]);

  useEffect(() => {
    if (!partnerId) return;
    void load();
  }, [partnerId, load]);

  // THE FRONT - returning to the app re-reads (both phones agree, P3):
  // the partner's running session, the facts and the history, and the
  // signed-in lifter's own open session's rows (the detail query, the
  // one the receipt reads) so a set the partner typed into it is on
  // this phone too. Without a partner nothing refetches (the listener
  // is never registered).
  useEffect(() => {
    if (!partnerId) return;
    const onChange = (state: string) => {
      if (state !== 'active') return;
      void load();
      const openId = useWorkoutStore.getState().draft?.serverSessionId ?? null;
      if (openId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.workouts.detail(openId),
        });
      }
    };
    // r4-exempt: the subscription this returns is removed in the cleanup
    // right below (the paired remove, by the subscription's own handle).
    const subscription = AppState.addEventListener('change', onChange);
    return () => subscription.remove();
  }, [partnerId, load]);

  return { partnerId, ...reads, refresh: load };
}

export default usePartnerSession;
