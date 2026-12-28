// utils/supabase/sessionLive.ts
// Q47b — the live ping for a running training session. A phone that
// writes (its own set, a set for the partner, a swap, a rating, the
// finish) sends one empty Broadcast message on `at-live:<sessionId>`;
// the phones watching that session re-read at once instead of waiting
// for the poll. Q47c — the same ping on `at-user:<userId>` when a
// session starts or ends, so Home sees the partner's running session
// without waiting for the 20s read. No row data rides the message (the
// read is the RLS read), the poll stays as the fallback when the
// socket is down. Realtime Broadcast is on the free tier (one websocket
// per phone, a handful of messages per session).

import { AppState } from 'react-native';
import { supabase } from './client';
import { logger } from '../logger';

const sessionTopic = (sessionId: string) => `at-live:${sessionId}`;
const userTopic = (userId: string) => `at-user:${userId}`;
const CLIENT_ID = Math.random().toString(36).slice(2);

interface LiveEntry {
  channel: ReturnType<typeof supabase.channel>;
  listeners: Set<() => void>;
}

const entries = new Map<string, LiveEntry>();

/** Watch one topic's live pings; returns the paired stopper. */
function subscribeTopic(topic: string, onChange: () => void): () => void {
  let entry = entries.get(topic);
  if (!entry) {
    const listeners = new Set<() => void>();
    const channel = supabase
      .channel(topic, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'changed' }, (message: { payload?: { from?: string } }) => {
        if (message?.payload?.from === CLIENT_ID) return;
        for (const listener of listeners) {
          try {
            listener();
          } catch {
            // a listener never breaks the pipe
          }
        }
      })
      .subscribe((status: string) => {
        if (status === 'CHANNEL_ERROR') {
          logger.warn('data', `live channel ${topic} error`);
        }
      });
    entry = { channel, listeners };
    entries.set(topic, entry);
  }
  entry.listeners.add(onChange);
  return () => {
    const live = entries.get(topic);
    if (!live) return;
    live.listeners.delete(onChange);
    if (live.listeners.size === 0) {
      entries.delete(topic);
      supabase.removeChannel(live.channel);
    }
  };
}

/** Ping a topic's watchers (fire and forget; failure is silent — the
 *  poll still covers it). */
function publishTopic(topic: string): void {
  const payload = { from: CLIENT_ID, at: Date.now() };
  const existing = entries.get(topic);
  if (existing) {
    if (typeof existing.channel.send === 'function') {
      void existing.channel.send({ type: 'broadcast', event: 'changed', payload });
    }
    return;
  }
  const channel = supabase.channel(topic, {
    config: { broadcast: { self: false } },
  });
  if (typeof channel.send !== 'function') return;
  let sent = false;
  channel.subscribe((status: string) => {
    if (status === 'SUBSCRIBED' && !sent) {
      sent = true;
      void Promise.resolve(
        channel.send({ type: 'broadcast', event: 'changed', payload }),
      ).finally(() => {
        setTimeout(() => supabase.removeChannel(channel), 250);
      });
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      supabase.removeChannel(channel);
    }
  });
}

/** Watch one session's live pings; returns the paired stopper. */
export function subscribeSessionLive(
  sessionId: string | null | undefined,
  onChange: () => void,
): () => void {
  if (!sessionId) return () => {};
  return subscribeTopic(sessionTopic(sessionId), onChange);
}

/** Ping a session's watchers (fire and forget). */
export function publishSessionLive(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  publishTopic(sessionTopic(sessionId));
}

/** Watch one user's running-session pings (their start/end); returns the stopper. */
export function subscribeUserLive(
  userId: string | null | undefined,
  onChange: () => void,
): () => void {
  if (!userId) return () => {};
  return subscribeTopic(userTopic(userId), onChange);
}

/** Ping a user's watchers (their session started / ended). */
export function publishUserLive(userId: string | null | undefined): void {
  if (!userId) return;
  publishTopic(userTopic(userId));
}

/** Ping the signed-in user's watchers (for paths that only hold a session id). */
export async function publishMyUserLive(): Promise<void> {
  try {
    const { data } = await supabase.auth.getUser();
    if (data.user?.id) publishUserLive(data.user.id);
  } catch {
    // the poll still covers a failed ping
  }
}

/** Rebuild the realtime socket now. A socket that died while the app
 *  was away waits 25-50 s for the heartbeat to notice, and the pings lag
 *  behind the poll meanwhile. Nothing to do with no channel open; the
 *  open channels rejoin the new socket by themselves. */
export async function reconnectRealtimeNow(): Promise<void> {
  if (supabase.realtime.channels.length === 0) return;
  await supabase.realtime.disconnect();
  supabase.realtime.connect();
}

let foregroundWatched = false;

/** `reconnectRealtimeNow` every time the app returns to the front: one
 *  listener for the app's life (a second call registers nothing), and a
 *  no-op where AppState has no listener (the static export). */
export function ensureRealtimeAfterForeground(): void {
  if (foregroundWatched || typeof AppState.addEventListener !== 'function') return;
  foregroundWatched = true;
  // r4-exempt: one app-lifetime listener, never removed by design
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void reconnectRealtimeNow();
  });
}
