// hooks/usePartnerSession.ts
//
// THE PARTNER CONTEXT (TRAIN TOGETHER, P2, owner decision 2026-12-22):
// one station, two lifters. When a training partner is linked, this hook
// reads the partner's RUNNING session (WorkoutService.getRunningSession),
// the partner's facts (getUserFacts: display name and unit) and the
// partner's recent sessions (the history the plan needs on the partner's
// side of the switch), and refreshes them when the app returns to the
// front and after every partner write (`refresh`). It reports `running`.
// Without a linked partner it reads nothing but the link - which it reads
// again on every return to the front (THE FRONT below).
//
// THE TICK (Q5, owner report 2026-12-22): two people at the same bench keep
// the app in the foreground, so the front rule alone never re-reads - she
// starts her session and his Home never shows the row. While a partner is
// linked and the app is active, the RUNNING session read alone repeats
// every PARTNER_RUNNING_POLL_MS; the facts and the history are not polled
// (they change only by a write, which `refresh` already covers). The timer
// stops on unmount and while the app is in the background, and restarts
// with the front rule on return.
//
// THE READS LOG (owner, 2026-12-28): every read of her session leaves
// one entry - when, and what it returned (her session id, her plan's
// size, her logged lifts) or its error - and the last twenty stay on
// the context (`readsLog`), beside both builds (`myBuild`, the entry
// script this phone loaded; `partnerBuild`, the one that published her
// live draft), so Settings says what the phone reads.
//
// The partner's facts are READ here, never copied (D2): nothing in this
// hook writes, and nothing of the partner's reaches the signed-in
// lifter's draft or history but the swaps she made on shared stations
// (Q14, the Floor applies them) - the Floor resolves the partner's side
// from these reads alone.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { WorkoutService } from '../services';
import {
  ensureRealtimeAfterForeground,
  subscribeSessionLive,
  subscribeUserLive,
  type RepositoryResult,
} from '../utils/supabase';
import { appBuildId } from '../components/composed/UpdateBanner';
import { HISTORY_LIMIT } from './queries';
import { useAuthStore, useIsOnline, useWorkoutStore } from '../stores';
import { queryKeys } from '../lib/react-query';
import type { ID, SessionPlanStation, SessionWithDetails, WeightUnit } from '../shared/types';

/**
 * Q15: do two plans name the same lifts? Exercise names, trimmed and
 * case-insensitive, compared as a set (order and setup do not count).
 * An empty plan (nothing published, no stations) is never "the same".
 */
export function sameStationsAs(
  mine: ReadonlyArray<{ exerciseName: string }> | null | undefined,
  theirs: ReadonlyArray<{ exerciseName: string }> | null | undefined,
): boolean {
  const names = (plan: ReadonlyArray<{ exerciseName: string }>) =>
    new Set(plan.map((s) => s.exerciseName.trim().toLowerCase()));
  const a = names(mine ?? []);
  const b = names(theirs ?? []);
  if (a.size === 0 || b.size === 0) return false;
  return a.size === b.size && [...a].every((n) => b.has(n));
}

/** How many reads the Reads list keeps (the last twenty). */
export const READS_LOG_SIZE = 20;

/** One read of her session, as the Reads list prints it. */
export interface PartnerReadEntry {
  /** When the read was made (ISO). */
  at: string;
  ok: boolean;
  sessionId: string | null;
  /** The stations her published plan names; null when no plan is there. */
  planStations: number | null;
  /** The stations of her live draft that carry a logged set; null when
   *  no draft was read. */
  lifts: number | null;
  error: string | null;
}

/** What a read of her session says: its id, its plan's size, her logged lifts. */
export function readFacts(session: SessionWithDetails | null) {
  return {
    sessionId: session?.id ?? null,
    planStations: session?.plan?.length ?? null,
    lifts: session?.liveDraft?.stations.filter((s) => s.sets.length > 0).length ?? null,
  };
}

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
  /** Q15: the partner's published plan (the running session's `plan`),
   *  or null while nothing is published. */
  plan: SessionPlanStation[] | null;
  /** Q15: the partner's plan names exactly my lifts (`sameStationsAs`) -
   *  "already doing the same day, nothing to activate". My side is the
   *  draft's stations while a draft exists (Q20), else the caller's
   *  `todayPlan` (Home's Today's plan rows). False while either side is
   *  empty. */
  sameDay: boolean;
  /** True while the reads are in flight (from the moment a partner is
   *  linked until the first read lands). */
  loading: boolean;
  /** True once the running-session read has answered. Only then does a
   *  `running` of false mean the partner's session is not on the server
   *  (offline, the last known state stands). */
  known: boolean;
  /** Q26: the last running-session read's error message, or null when
   *  the last read answered. */
  lastError: string | null;
  /** Q26: when the last running-session read answered (ISO), or null. */
  lastReadAt: string | null;
  /** The last READS_LOG_SIZE reads of her session, newest last - what
   *  the phone read and what it returned (Settings, the Reads list). */
  readsLog: PartnerReadEntry[];
  /** My build (`appBuildId`: the loaded entry script's hash), null off the web. */
  myBuild: string | null;
  /** The build that published her live draft; null until one carries it. */
  partnerBuild: string | null;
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
  plan: null,
  sameDay: false,
  loading: false,
  known: false,
  lastError: null,
  lastReadAt: null,
  readsLog: [],
  myBuild: null,
  partnerBuild: null,
  refresh: async () => {},
};

/** How often the running-session read repeats while a partner is linked
 *  and the app is in the foreground (Q5). Long enough to be quiet, short
 *  enough that a session the partner starts shows on Home while both
 *  lifters stand at the bench. */
export const PARTNER_RUNNING_POLL_MS = 20_000;

type Reads = Omit<
  PartnerSessionContext,
  'partnerId' | 'refresh' | 'plan' | 'sameDay' | 'readsLog' | 'myBuild' | 'partnerBuild'
>;

const IDLE_READS: Reads = {
  name: null,
  unit: 'kg',
  running: false,
  session: null,
  history: [],
  loading: false,
  known: false,
  lastError: null,
  lastReadAt: null,
};

/**
 * @param todayPlan My lifts planned for today, the same rows Home prints
 *  under Today's plan - compared only while no draft exists (Q20).
 */
export function usePartnerSession(todayPlan?: ReadonlyArray<{ exerciseName: string }>): PartnerSessionContext {
  const userId = useAuthStore((s) => s.userId);
  const online = useIsOnline();
  const queryClient = useQueryClient();
  const [partnerId, setPartnerId] = useState<ID | null>(null);
  const [reads, setReads] = useState<Reads>(IDLE_READS);
  const [readsLog, setReadsLog] = useState<PartnerReadEntry[]>([]);
  const [active, setActive] = useState(() => AppState.currentState === 'active');
  const myBuild = useMemo(() => appBuildId(), []);

  // THE READS LOG - every read of her session leaves one entry, success
  // or failure, with what it returned; the newest READS_LOG_SIZE stay.
  const logRead = useCallback((running: RepositoryResult<SessionWithDetails | null>) => {
    const entry: PartnerReadEntry = {
      at: new Date().toISOString(),
      ok: running.success,
      ...readFacts(running.success ? running.data : null),
      error: running.success ? null : (running.error?.message ?? 'Read failed'),
    };
    setReadsLog((prev) => [...prev.slice(1 - READS_LOG_SIZE), entry]);
  }, []);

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
    logRead(running);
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
      lastError: running.success ? null : (running.error?.message ?? 'Read failed'),
      lastReadAt: running.success ? new Date().toISOString() : prev.lastReadAt,
    }));
  }, [partnerId, logRead]);

  useEffect(() => {
    if (!partnerId) return;
    void load();
  }, [partnerId, load]);

  // THE FRONT - returning to the app reads the link again (a code
  // accepted in the browser - the invite's QR opens the browser, not the
  // PWA - shows here without a reload) and rebuilds the realtime socket
  // (ensureRealtimeAfterForeground). With a partner it also re-reads
  // (both phones agree, P3): the partner's running session, the facts
  // and the history, and the signed-in lifter's own open session's rows
  // (the detail query, the one the receipt reads) so a set the partner
  // typed into it is on this phone too. Without a partner no partner
  // read refetches.
  useEffect(() => {
    ensureRealtimeAfterForeground();
    const onChange = (state: string) => {
      setActive(state === 'active');
      if (state !== 'active') return;
      // The reads are left alone (no flash on resume); a new partner's
      // reads follow `partnerId`, as on mount.
      void WorkoutService.resolveTrainingPartner({ online, userId }).then((id) => setPartnerId(id));
      if (!partnerId) return;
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
  }, [partnerId, load, online, userId]);

  // THE TICK - only the running session, and never a `loading` flip: the
  // first read has landed by now, and a poll every 20 seconds must not
  // blink the screens that wait on `loading`. A failed poll keeps the last
  // known state, as `load` does.
  const pollRunning = useCallback(async () => {
    if (!partnerId) return;
    const running = await WorkoutService.getRunningSession(partnerId);
    logRead(running);
    if (!running.success) {
      setReads((prev) => ({ ...prev, lastError: running.error?.message ?? 'Read failed' }));
      return;
    }
    const session = running.data;
    setReads((prev) => ({
      ...prev,
      running: session != null,
      session,
      known: true,
      lastError: null,
      lastReadAt: new Date().toISOString(),
    }));
  }, [partnerId, logRead]);

  // Q47c: the partner's user channel pings when they start or end a
  // session - Home's Train together row notices at once, even before
  // any session id is known here.
  useEffect(() => {
    if (!partnerId) return;
    return subscribeUserLive(partnerId, () => {
      void pollRunning();
    });
  }, [partnerId, pollRunning]);

  // Q47b: the partner's running session pings us (their own set, swap,
  // live draft, finish) - re-read it at once; the 20s poll stays the
  // fallback when the socket is down.
  const partnerSessionId = reads.session?.id ?? null;
  useEffect(() => {
    if (!partnerSessionId) return;
    return subscribeSessionLive(partnerSessionId, () => {
      void pollRunning();
    });
  }, [partnerSessionId, pollRunning]);

  // While a partner is linked and the app is active, the read repeats on
  // the timer; unmount, a lost link or the background clears it. Without
  // a partner the timer is never created (no read, no timer).
  useEffect(() => {
    if (!partnerId || !active) return;
    const timer = setInterval(() => {
      void pollRunning();
    }, PARTNER_RUNNING_POLL_MS);
    return () => clearInterval(timer);
  }, [partnerId, active, pollRunning]);

  // Q15: the partner's plan is read off the running session row; the
  // same-day check compares it with my open draft's stations, or, with
  // no draft, with today's planned lifts (Q20: an absent draft is not
  // an empty day).
  const plan = reads.session?.plan ?? null;
  const myPlan = useWorkoutStore((s) => s.draft?.exercises) ?? todayPlan;
  const sameDay = sameStationsAs(myPlan, plan);
  const partnerBuild = reads.session?.liveDraft?.build ?? null;

  return { partnerId, ...reads, plan, sameDay, readsLog, myBuild, partnerBuild, refresh: load };
}

export default usePartnerSession;
