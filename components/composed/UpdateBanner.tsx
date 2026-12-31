// components/composed/UpdateBanner.tsx
//
// AN OLD BUILD SAYS SO (Q6, owner report 2026-12-22): "train together did
// not show when we tried it" - her phone ran the morning's build, whose
// partner read broke on a mutual link, and no web app can change code
// that is already loaded. Foolproof here is the old build telling its
// user that a new one exists, in one line, with a reload.
//
// Web only. On mount and each time the app returns to the front, the
// page fetches `/` with cache no-store, reads the entry script name out
// of the served HTML (`entry-<hash>.js`) and compares it with the entry
// script the page loaded. Different: one hairline row in the index's
// row grammar at the top of Home, `A new version is available` with the
// text button `Reload` (navigations are network-first in the service
// worker, so the reload loads the new build). Same, or the fetch
// failed: nothing renders. One fetch per return to the front, none more
// often than every UPDATE_CHECK_MIN_INTERVAL_MS. Native renders nothing.
//
// Rendered from app/index.tsx only. `appBuildId` (the loaded build) is
// read by the Floor's live draft snapshot, the partner context and the
// Settings footer.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../context';
import { INTERVAL, PRESS_DIP, theme } from '../../constants';
import { fetchWithRetry } from '../../utils';

export const UPDATE_AVAILABLE_TEXT = 'A new version is available';
export const UPDATE_RELOAD_TEXT = 'Reload';
export const UPDATE_AVAILABLE_LABEL = `${UPDATE_AVAILABLE_TEXT}. ${UPDATE_RELOAD_TEXT}`;
/** No two probes closer than this, whatever the front brings. */
export const UPDATE_CHECK_MIN_INTERVAL_MS = 60_000;
/** The probe is quiet: one try, a short leash, nothing on failure. */
const UPDATE_FETCH_TIMEOUT_MS = 10_000;

/** The entry script as the exported HTML names it: `entry-<hash>.js`. */
const ENTRY_SCRIPT_PATTERN = /entry-[A-Za-z0-9_-]+\.js/;

/** The entry script name in a piece of HTML, or null when there is none. */
export function readEntryScriptName(html: string): string | null {
  const match = ENTRY_SCRIPT_PATTERN.exec(html);
  return match ? match[0] : null;
}

/** The entry script the page loaded, or null when the DOM names none. */
export function loadedEntryScriptName(doc: Document): string | null {
  const script = doc.querySelector('script[src*="entry-"]');
  if (!script) return null;
  return readEntryScriptName(script.getAttribute('src') ?? '');
}

/** The build the page loaded: the hash inside `entry-<hash>.js`, or null
 *  off the web (nothing to read). The live draft snapshot carries it, so
 *  the partner's phone can compare builds (Settings, Training partner). */
export function appBuildId(): string | null {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return null;
  const name = loadedEntryScriptName(document);
  return name ? name.replace(/^entry-|\.js$/g, '') : null;
}

/** The entry script the server serves now: `/` read past the cache. */
async function servedEntryScriptName(): Promise<string | null> {
  const response = await fetchWithRetry(
    '/',
    { cache: 'no-store' },
    UPDATE_FETCH_TIMEOUT_MS,
    1,
  );
  const html = await response.text();
  return readEntryScriptName(html);
}

export function UpdateBanner() {
  const { colors } = useAppTheme();
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const lastCheckAt = useRef(0);

  // One probe per call, debounced to the interval. A failed probe says
  // nothing: the row renders only on a sure answer, and once it does
  // it stays (the user has been told; the reload is theirs to tap).
  const check = useCallback(async () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const now = Date.now();
    if (now - lastCheckAt.current < UPDATE_CHECK_MIN_INTERVAL_MS) return;
    lastCheckAt.current = now;
    try {
      const served = await servedEntryScriptName();
      const loaded = loadedEntryScriptName(document);
      if (served && loaded && served !== loaded) setUpdateAvailable(true);
    } catch {
      // Offline, a server error, a timeout: nothing renders.
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    void check();
    // r4-exempt: the subscription this returns is removed in the cleanup
    // right below (the paired remove, by the subscription's own handle).
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void check();
    });
    return () => subscription.remove();
  }, [check]);

  if (Platform.OS !== 'web' || !updateAvailable) return null;

  return (
    <View style={styles.block}>
      <View
        style={[styles.row, { borderBottomColor: colors.border }]}
        testID="home-update-available"
        accessibilityLabel={UPDATE_AVAILABLE_LABEL}
      >
        <Text style={[styles.label, { color: colors.text }]}>{UPDATE_AVAILABLE_TEXT}</Text>
        <Pressable
          onPress={() => window.location.reload()}
          accessibilityRole="button"
          accessibilityLabel={UPDATE_RELOAD_TEXT}
          testID="home-update-reload"
          style={({ pressed }) => [styles.button, pressed ? { opacity: PRESS_DIP } : null]}
        >
          <Text style={[styles.word, { color: colors.text }]}>{UPDATE_RELOAD_TEXT}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    ...INTERVAL.block,
  },
  // The index's own row grammar: 56 tall, a hairline below, the label
  // at the left, the verb at the right.
  row: {
    minHeight: 56,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  label: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
  },
  // The text button: no ground, 44 tall, 8 side padding.
  button: {
    height: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  word: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
});

export default UpdateBanner;
