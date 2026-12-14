// app/+not-found.tsx
//
// THE DEAD END (THE TIMETABLE, run d15): "Nothing runs here."
// "404" in mobileHero primary ink (never red — a dead end is neither
// record nor live), one line of mobileBody copy in textSecondary, and
// a 44px hairline-ruled row back home in mobileMeta primary ink. All
// typography and colours come from theme tokens. Excluded from SB1 by
// filename, composing ScreenScaffold for the centered column read.

import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from '@tamagui/lucide-icons-2';
import { ScreenScaffold } from '../components/composed';
import { useAppTheme } from '../context';
import { replaceWithHome } from '../navigation';
import { markNotFoundActive, markNotFoundInactive } from '../components/primitives/AuthGuard';
import { BLOCK_GAP, PRESS_DIP, ROW_GAP, theme } from '../constants';

// The honest dead end renders for EVERY visitor — a mistyped URL shows
// this page, never a login wall. The mount effect exempts the screen
// from AuthGuard's redirect (child-before-parent effect ordering — the
// same documented guarantee the /qr screen relies on).
export default function NotFoundScreen() {
  const { colors } = useAppTheme();
  useEffect(() => {
    markNotFoundActive();
    return () => markNotFoundInactive();
  }, []);
  return (
    <ScreenScaffold surface="analytics">
      <View style={styles.center} testID="notfound-body">
        <Text style={[styles.statement, { color: colors.text }]} testID="not-found-hero">
          404
        </Text>
        <Text style={[styles.copy, { color: colors.textSecondary }]}>
          Nothing runs here.
        </Text>
        <Pressable
          onPress={replaceWithHome}
          accessibilityRole="button"
          accessibilityLabel="Back to home"
          style={({ pressed }) => [
            styles.backRow,
            { borderTopColor: colors.border, borderBottomColor: colors.border },
            pressed ? { opacity: PRESS_DIP } : null,
          ]}
        >
          <Text style={[styles.backLabel, { color: colors.text }]}>
            Back to home
          </Text>
          <ChevronRight size={16} color={colors.textMuted} />
        </Pressable>
      </View>
    </ScreenScaffold>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    // The dead end rides the same left rule as every page (the
    // scaffold body already carries 16).
    paddingHorizontal: 4,
  },
  statement: {
    ...theme.typography.mobileHero,
  },
  copy: {
    ...theme.typography.mobileBody,
    marginTop: ROW_GAP,
    marginBottom: BLOCK_GAP,
  },
  backRow: {
    minHeight: 44,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
  },
  backLabel: {
    ...theme.typography.mobileMeta,
  },
});
