// utils/supabase/sessionLive.ts
// Q47b — the live ping for a running training session. A phone that
// writes (its own set, a set for the partner, a swap, a rating, the
// finish) sends one empty Broadcast message on `at-live:<sessionId>`;
// the phones watching that session re-read at once instead of waiting
// for the poll. No row data rides the message (the read is the RLS
// read), the poll stays as the fallback when the socket is down.
// Realtime Broadcast is on the free tier (one websocket per phone, a
// handful of messages per session), not the billing concern polling is.

import { supabase } from './client';
import { logger } from '../logger';

const sessionTopic = (sessionId: string) => `at-live:${sessionId}`;
const CLIENT_ID = Math.random().toString(36).slice(2);

interface LiveEntry {
  channel: ReturnType<typeof supabase.channel>;
  listeners: Set<() => void>;
}

const entries = new Map<string, LiveEntry>();

/** Watch one session's live pings; returns the paired stopper. */
export function subscribeSessionLive(
  sessionId: string | null | undefined,
  onChange: () => void,
): () => void {
  if (!sessionId) return () => {};
  let entry = entries.get(sessionId);
  if (!entry) {
    const listeners = new Set<() => void>();
    const channel = supabase
      .channel(sessionTopic(sessionId), { config: { broadcast: { self: false } } })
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
          logger.warn('data', `live channel ${sessionId} error`);
        }
      });
    entry = { channel, listeners };
    entries.set(sessionId, entry);
  }
  entry.listeners.add(onChange);
  return () => {
    const live = entries.get(sessionId);
    if (!live) return;
    live.listeners.delete(onChange);
    if (live.listeners.size === 0) {
      entries.delete(sessionId);
      supabase.removeChannel(live.channel);
    }
  };
}

/** Ping a session's watchers (fire and forget; failure is silent — the
 *  poll still covers it). */
export function publishSessionLive(sessionId: string | null | undefined): void {
  if (!sessionId) return;
  const payload = { from: CLIENT_ID, at: Date.now() };
  const existing = entries.get(sessionId);
  if (existing) {
    if (typeof existing.channel.send === 'function') {
      void existing.channel.send({ type: 'broadcast', event: 'changed', payload });
    }
    return;
  }
  const channel = supabase.channel(sessionTopic(sessionId), {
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
