// components/composed/SessionSyncWatcher.tsx
// The offline queue's other half: mounted once inside the provider
// stack, it flushes queued session saves whenever the app is online
// (boot + every reconnect) and reports what landed. Invalidations
// refresh every computed-at-read surface for the synced sessions.
// While online it also flushes when the app returns to the front and
// on every partner-set tick: a set the phone could not write for her
// retries while the app is in front, not only on a reconnect.

import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { sessionSaveQueue } from '../../services';
import { PARTNER_SET_POLL_MS } from '../../hooks';
import { queryKeys } from '../../lib/react-query';
import { useIsOnline } from '../../stores';
import { useToast } from '../../context';

export function SessionSyncWatcher() {
  const queryClient = useQueryClient();
  const isOnline = useIsOnline();
  const { showToast } = useToast();

  useEffect(() => {
    if (!isOnline) return;
    let cancelled = false;
    const flushAndReport = async () => {
      const result = await sessionSaveQueue.flush();
      if (cancelled) return;
      if (result.droppedPartnerSets > 0) {
        showToast(
          'error',
          result.droppedPartnerSets === 1
            ? 'A set logged for your partner could not be saved: the session had ended.'
            : `${result.droppedPartnerSets} sets logged for your partner could not be saved: the session had ended.`,
        );
      }
      if (result.synced === 0) return;
      // The workouts root prefix-matches the shared history, the
      // activity log, detail, and last-tags: every derived surface
      // recomputes from the refetched entries.
      queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
      showToast(
        'success',
        result.synced === 1
          ? 'Session synced'
          : `${result.synced} sessions synced`,
      );
    };
    void flushAndReport();
    // r4-exempt: the subscription is removed in the cleanup right below (the paired remove, by the subscription's own handle).
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void flushAndReport();
    });
    const timer = setInterval(() => void flushAndReport(), PARTNER_SET_POLL_MS);
    return () => {
      cancelled = true;
      subscription.remove();
      clearInterval(timer);
    };
  }, [isOnline, queryClient, showToast]);

  return null;
}
