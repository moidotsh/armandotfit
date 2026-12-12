// app/workout-detail.tsx
// Two screens behind one route (docs/architecture/board-thesis.md §7):
//
//   ?id=  the RECEIPT — a Desk page (components/composed/Receipt.tsx;
//         self-contained: its own query + delete flow).
//   none  the FLOOR — the live session, the flagship
//         (components/composed/Floor.tsx; store-direct, composing
//         useFloorSession for the draft lifecycle, stats, prefills).
//
// This file is the dispatcher only: param parsing, the no-session
// redirect, and the handoff. The data orchestration lives in
// hooks/useFloorSession.ts; the views own their mutations.

import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LoadingSpinner } from '../components/primitives';
import { Floor, Receipt } from '../components/composed';
import { useAppTheme } from '../context';
import { useHydrated } from '../hooks';
import { replaceWithSplitSelection } from '../navigation';
import { useWorkoutStore } from '../stores';
import { SCREEN_BODY_STYLE } from '../constants';

export default function WorkoutDetailScreen() {
  const hydrated = useHydrated();
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  // Defer URL search params until after hydration so cold-loading
  // /workout-detail?id=x matches dist/workout-detail.html on frame 0
  // before swapping to <Receipt /> under the ink boot plate.
  const id = hydrated ? rawId : undefined;
  const { colors } = useAppTheme();
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  // Wait for Zustand's async persist middleware to finish rehydrating
  // `armandotfit:session-draft` before redirecting on `!isSessionActive`.
  // Without this gate, a clean SSR hydration commits its first render
  // while `isSessionActive` is still `false` and fires
  // `replaceWithSplitSelection()` before the saved draft arrives.
  const [storeHydrated, setStoreHydrated] = useState(() =>
    useWorkoutStore.persist.hasHydrated(),
  );

  useEffect(() => {
    if (useWorkoutStore.persist.hasHydrated()) {
      setStoreHydrated(true);
      return;
    }
    const unsub = useWorkoutStore.persist.onFinishHydration(() => {
      setStoreHydrated(true);
    });
    if (useWorkoutStore.persist.hasHydrated()) {
      setStoreHydrated(true);
    }
    return unsub;
  }, []);

  // If no id and no active draft (after persisted-draft rehydration),
  // redirect to the selector — by REPLACE, and as the flow's ONE
  // navigation. Save/discard reset the session and rely on this
  // redirect alone: a back() fired beside it (deferred under the
  // curtain) popped the redirect after it landed and left this screen
  // stranded on the spinner (the race that broke finish/discard).
  useEffect(() => {
    if (!hydrated || !storeHydrated) return;
    if (!rawId && !isSessionActive && !useWorkoutStore.getState().isSessionActive) {
      replaceWithSplitSelection();
    }
  }, [hydrated, storeHydrated, rawId, isSessionActive]);

  if (id) {
    return <Receipt id={id} />;
  }

  // Live-logging mode — the Floor when a session runs; the redirect
  // effect + spinner cover the handoff otherwise.
  if (isSessionActive) {
    return <Floor />;
  }
  return (
    <SafeAreaView
      style={[styles.shell, { backgroundColor: colors.backgroundDeep }]}
      edges={['top', 'bottom']}
    >
      <View style={styles.body}>
        <LoadingSpinner />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1 },
  body: { ...SCREEN_BODY_STYLE },
});
