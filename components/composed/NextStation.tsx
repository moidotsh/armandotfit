// components/composed/NextStation.tsx
//
// The way-forward row (Floor, interval-thesis §8). "What's next"
// is one of the three glance questions — and the ACTUAL path of the
// session, so it carries its own hairline-ruled row: the NEXT
// furniture word, the station's name in full ink, and a chevron
// pointing the way. It is deliberately the loudest thing after the
// statement and the verb — the flow should read ledger → NEXT →
// (footnote adder), never the reverse.

import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { ChevronRight } from '@tamagui/lucide-icons-2';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP } from '../../constants';

export interface NextStationProps {
  /** The next station's exercise name. */
  name: string;
  onPress: () => void;
  /**
   * The way-forward furniture word (≤3 words) — 'Next' on the
   * Floor; other exits spend their own ('THE LEDGER' off the records).
   */
  label?: string;
  /** Overrides the default 'Next station: …' screen-reader phrase. */
  accessibilityLabel?: string;
  /**
   * REST SETTLED — the way forward brightens while the rest clock
   * reads 0 (state change, not motion: the still law holds).
   */
  bright?: boolean;
  /**
   * GATED — the row reads as the ask, not the way: muted throughout,
   * no press, no chevron. The Floor gates the way forward behind the
   * station's verdict (rate the weight to continue); the map stays
   * the escape.
   */
  gated?: boolean;
  /**
   * d24 — GATED IN INK: while the station has logged every planned set
   * and the verdict is the one thing left, the same ask prints in full ink
   * at weight 600 instead of muted (state in ink, not motion). Only read
   * while `gated`. Default false.
   */
  gatedInk?: boolean;
  testID?: string;
}

export function NextStation({
  name,
  onPress,
  label = 'Next',
  accessibilityLabel,
  bright = false,
  gated = false,
  gatedInk = false,
  testID,
}: NextStationProps) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={gated ? undefined : onPress}
      disabled={gated}
      accessibilityRole="button"
      accessibilityLabel={
        gated
          ? 'Rate the weight to continue'
          : accessibilityLabel ?? `Next station: ${name}`
      }
      style={({ pressed }) => [
        styles.row,
        {
          borderTopColor: colors.border,
          borderBottomColor: colors.border,
        },
        !gated && pressed ? { opacity: PRESS_DIP } : null,
      ]}
      testID={testID}
    >
      <Text style={[styles.nextWord, { color: colors.textMuted }]}>{label}</Text>
      <Text
        style={[
          styles.nextName,
          { color: gated && !gatedInk ? colors.textMuted : colors.text },
          gated && gatedInk ? styles.nextNameInk : null,
          !gated && bright ? styles.nextNameBright : null,
        ]}
        numberOfLines={1}
      >
        {gated ? 'Rate the weight to continue' : name}
      </Text>
      {gated ? null : <ChevronRight size={20} color={colors.textMuted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // THE WAY FORWARD — 56px hairline-ruled row (above and below), isolated
  // by air above so nothing competes beside it.
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 24,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingHorizontal: 2,
  },
  nextWord: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  nextName: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
  },
  // The settled-rest read: full weight — the next set is yours.
  nextNameBright: {
    fontWeight: '700',
  },
  // d24 — the gated ask in ink: the verdict is the one thing left.
  nextNameInk: {
    fontWeight: '600',
  },
});

export default NextStation;
