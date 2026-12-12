// components/composed/StationLines.tsx
//
// Presentational block rendering a Floor station's setup row and the
// side-by-side Last time / Today columns from `buildStationCopy`
// (services/setupPlan.ts). Composes no progression copy of its own:
// Last time prints the last figure and verdict/day note (or "No history
// yet"); Today prints the plan's figure and plain-word reason (brandText
// when the plan moves, textSecondary when holding or first time).
// Stacks on windows narrower than 390; figures never truncate.

import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP } from '../../constants';
import type { StationCopy } from '../../services';

const CHEVRON = '\u203A';
const STACK_BREAKPOINT = 390;

export interface StationLinesProps {
  /** Exact copy strings and structured fields from `buildStationCopy`. */
  copy: StationCopy;
  /** Active setup label (null = plain setup). */
  setupLabel: string | null;
  /** Opens SetupSheet for this station. */
  onPressSetup: () => void;
  testID?: string;
}

export function StationLines({
  copy,
  setupLabel,
  onPressSetup,
  testID,
}: StationLinesProps) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const stacked = width < STACK_BREAKPOINT;
  const tid = testID ?? 'station-lines';
  const resolvedLabel = copy.setupLine ?? setupLabel;
  const hasHistory = copy.lastFigure != null;

  return (
    <View style={styles.root} testID={tid}>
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
            {'Setup: '}
            <Text style={[styles.setupValue, { color: colors.text }]}>
              {resolvedLabel}
            </Text>
            {` ${CHEVRON}`}
          </Text>
        ) : (
          <Text style={[styles.setupText, { color: colors.textMuted }]}>
            {`Add a setup ${CHEVRON}`}
          </Text>
        )}
      </Pressable>

      <View
        style={[
          styles.columns,
          stacked ? styles.columnsStacked : styles.columnsRow,
          { borderTopColor: colors.text },
        ]}
      >
        <View
          style={stacked ? styles.columnStacked : styles.column}
          testID={`${tid}-last`}
        >
          <Text style={[styles.columnLabel, { color: colors.textMuted }]}>
            Last time
          </Text>
          <Text
            style={[
              styles.columnFigure,
              { color: hasHistory ? colors.text : colors.textMuted },
            ]}
          >
            {hasHistory ? copy.lastFigure : 'No history yet'}
          </Text>
          {hasHistory && copy.lastNote ? (
            <Text style={[styles.columnNote, { color: colors.textSecondary }]}>
              {copy.lastNote}
            </Text>
          ) : null}
        </View>

        <View
          style={stacked ? styles.columnStacked : styles.column}
          testID={`${tid}-plan`}
        >
          <Text style={[styles.columnLabel, { color: colors.textMuted }]}>
            Today
          </Text>
          <Text style={[styles.columnFigure, { color: colors.text }]}>
            {copy.todayFigure}
          </Text>
          <Text
            style={[
              styles.columnReason,
              {
                color: copy.todayChanged
                  ? colors.brandText
                  : colors.textSecondary,
              },
            ]}
          >
            {copy.todayReason}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    marginTop: 4,
  },
  setupToggle: {
    minHeight: 44,
    justifyContent: 'center',
  },
  setupText: {
    ...theme.typography.mobileMeta,
  },
  setupValue: {
    ...theme.typography.mobileMeta,
  },
  columns: {
    borderTopWidth: 2,
    paddingTop: 8,
    gap: 14,
  },
  columnsRow: {
    flexDirection: 'row',
  },
  columnsStacked: {
    flexDirection: 'column',
  },
  column: {
    flex: 1,
    minWidth: 0,
  },
  columnStacked: {
    width: '100%',
  },
  columnLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  columnFigure: {
    ...theme.typography.mobileSubtitle,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  columnNote: {
    ...theme.typography.mobileMeta,
    marginTop: 2,
  },
  columnReason: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
    marginTop: 2,
  },
});

export default StationLines;
