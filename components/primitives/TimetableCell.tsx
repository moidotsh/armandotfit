// components/primitives/TimetableCell.tsx
// One set cell in the session timetable under THE TIMETABLE: done cells fill
// with tint, the live cell outlines in 2px red, the add cell (a set beyond
// the plan, optional) sits quiet on a 1px hairline in muted ink (d24: red is
// for what is required and live, never for an offer), and PRs stamp top right.

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { theme } from '../../constants';
import { useAppTheme } from '../../context';
import { RecordTag } from './RecordTag';

export type TimetableCellState = 'done' | 'live' | 'planned' | 'empty' | 'add';

export interface TimetableCellProps {
  /** Cell state in the timetable grid. */
  state: TimetableCellState;
  /** Primary figure (weight, or reps for a bodyweight station). */
  primary: string;
  /** Secondary figure (reps, or the set label). */
  secondary: string;
  /** Stamp the red PR tag in a top corner. Default false. */
  record?: boolean;
  /** Which top corner stamps the PR tag. Default 'top-right'. */
  recordCorner?: 'top-right' | 'top-left';
  /** Optional accessibility label on the cell container. */
  accessibilityLabel?: string;
  /** Optional test ID on the primary figure text. */
  primaryTestID?: string;
  /** Optional outer style. */
  style?: StyleProp<ViewStyle>;
  /** Optional test ID. */
  testID?: string;
}

export function TimetableCell({
  state,
  primary,
  secondary,
  record = false,
  recordCorner = 'top-right',
  accessibilityLabel,
  primaryTestID,
  style,
  testID,
}: TimetableCellProps) {
  const { colors } = useAppTheme();

  const isLive = state === 'live';
  const isDone = state === 'done';
  const isEmpty = state === 'empty';
  const hasTopLeftRecord = record && !isEmpty && recordCorner === 'top-left';

  // The add cell is the planned cell's quiet: a hairline and muted ink. Only
  // the live cell (the next REQUIRED set) wears the red outline.
  const backgroundColor = isDone ? colors.cardAlt : 'transparent';
  const borderColor = isLive ? colors.brand : colors.border;
  const borderWidth = isLive ? 2 : 1;

  const primaryColor = isLive
    ? colors.brand
    : isDone
      ? colors.text
      : colors.textMuted;
  const secondaryColor = isLive
    ? colors.brand
    : isDone
      ? colors.text
      : colors.textMuted;

  return (
    <View
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.cell,
        hasTopLeftRecord ? styles.cellRecordTopLeft : null,
        {
          backgroundColor,
          borderColor,
          borderWidth,
        },
        style,
      ]}
    >
      {record && !isEmpty ? (
        <RecordTag
          style={
            recordCorner === 'top-left' ? styles.recordTagLeft : styles.recordTag
          }
        />
      ) : null}
      {!isEmpty ? (
        <>
          {primary.length > 0 ? (
            <Text
              testID={primaryTestID}
              style={[styles.primary, { color: primaryColor }]}
            >
              {primary}
            </Text>
          ) : null}
          {secondary.length > 0 ? (
            <Text style={[styles.secondary, { color: secondaryColor }]}>
              {secondary}
            </Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cell: {
    position: 'relative',
    minHeight: 64,
    paddingVertical: 6,
    paddingHorizontal: 8,
    alignItems: 'flex-start',
    justifyContent: 'center',
    borderRadius: 0,
  },
  cellRecordTopLeft: {
    paddingTop: 24,
    justifyContent: 'flex-end',
  },
  recordTag: {
    position: 'absolute',
    top: 4,
    right: 4,
  },
  recordTagLeft: {
    position: 'absolute',
    top: 4,
    left: 4,
  },
  primary: {
    fontFamily: theme.fonts.display,
    fontSize: theme.fontSize.medium,
    fontWeight: '700',
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  secondary: {
    ...theme.typography.mobileLedger,
  },
});

export default TimetableCell;
