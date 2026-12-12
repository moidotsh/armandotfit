// components/composed/StationLines.tsx
//
// Presentational block rendering a Floor station's SETUP, PLAN, and
// LAST lines from the exact output of `buildStationCopy` (services/
// setupPlan.ts). Composes no progression copy of its own; ink is state
// (full ink on climb/weight-up, secondary on drop, muted on hold, first
// time, and deload; none ever wears red). No line is clamped.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP } from '../../constants';
import {
  REP_LADDER,
  rungOf,
  type PlanResult,
  type StationCopy,
} from '../../services';

export interface StationLinesProps {
  /** Exact copy strings and tone from `buildStationCopy`. */
  copy: StationCopy;
  /** Active setup label (null = plain setup). */
  setupLabel: string | null;
  /** Opens SetupSheet for this station. */
  onPressSetup: () => void;
  testID?: string;
}

/**
 * Pure helper (D4): during a deload week, the station shows and arms the
 * origin range's low end regardless of the plan's underlying reason.
 */
export function applyDeloadToPlan(
  plan: PlanResult,
  originRange: readonly [number, number],
  deload: boolean,
): PlanResult {
  if (!deload) return plan;
  const originRung = REP_LADDER[rungOf(originRange)];
  return {
    ...plan,
    today: {
      ...plan.today,
      range: originRung,
      reps: originRung[0],
      reason: 'deload',
      prevRange: null,
    },
  };
}

export function StationLines({
  copy,
  setupLabel,
  onPressSetup,
  testID,
}: StationLinesProps) {
  const { colors } = useAppTheme();
  const tid = testID ?? 'station-lines';
  const resolvedLabel = copy.setupLine ?? setupLabel;

  const planColor =
    copy.tone === 'ink'
      ? colors.text
      : copy.tone === 'secondary'
        ? colors.textSecondary
        : colors.textMuted;

  return (
    <View testID={tid}>
      <Pressable
        onPress={onPressSetup}
        accessibilityRole="button"
        accessibilityLabel={
          resolvedLabel
            ? `Setup: ${resolvedLabel}. Tap to switch setup`
            : 'Add setup. Currently plain'
        }
        style={({ pressed }) => [
          styles.setupToggle,
          pressed ? { opacity: PRESS_DIP } : null,
        ]}
        testID={`${tid}-setup`}
      >
        {resolvedLabel ? (
          <Text style={[styles.setupText, { color: colors.textMuted }]}>
            {'SETUP: '}
            <Text style={[styles.setupValue, { color: colors.text }]}>
              {resolvedLabel}
            </Text>
          </Text>
        ) : (
          <Text style={[styles.setupText, { color: colors.textMuted }]}>
            + SETUP
          </Text>
        )}
      </Pressable>

      <View style={styles.contextBlock}>
        <Text
          style={[styles.planLine, { color: planColor }]}
          testID={`${tid}-plan`}
        >
          {copy.planLine}
        </Text>
        {copy.lastLine ? (
          <Text
            style={[styles.lastLine, { color: colors.textMuted }]}
            testID={`${tid}-last`}
          >
            {copy.lastLine}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  setupToggle: {
    minHeight: 44,
    justifyContent: 'center',
  },
  setupText: {
    ...theme.typography.mobileLedger,
  },
  setupValue: {
    ...theme.typography.mobileLedger,
  },
  contextBlock: {
    gap: 2,
  },
  planLine: {
    ...theme.typography.mobileLedger,
    fontVariant: ['tabular-nums'],
  },
  lastLine: {
    ...theme.typography.mobileLedger,
    fontVariant: ['tabular-nums'],
  },
});

export default StationLines;
