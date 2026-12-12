// components/MobilePremium/FilterChipGroup.tsx
// Wrapping word-row container for FilterChip items under THE TIMETABLE:
// transparent ground, 18px spacing, and a 1px hairline rule beneath the row.

import React from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppTheme } from '../../context';

export interface FilterChipGroupProps {
  /** Typically a row of FilterChip, but accepts any children. */
  children: React.ReactNode;
  /** Default false: items wrap cleanly over the hairline rule. true: single horizontal scroll row. */
  oneRow?: boolean;
  /** Gap between children. Default 18. */
  gap?: number;
  testID?: string;
  /** Outer style. */
  style?: StyleProp<ViewStyle>;
}

export function FilterChipGroup({
  children,
  oneRow = false,
  gap = 18,
  testID,
  style,
}: FilterChipGroupProps) {
  const { colors } = useAppTheme();

  if (oneRow) {
    return (
      <View
        style={[
          styles.ruleWrap,
          { borderBottomColor: colors.border },
        ]}
      >
        <ScrollView
          testID={testID}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[styles.scroll, style]}
          contentContainerStyle={[styles.row, { columnGap: gap, minWidth: '100%' }]}
        >
          {children}
        </ScrollView>
      </View>
    );
  }

  return (
    <View
      testID={testID}
      style={[
        styles.row,
        styles.wrap,
        {
          columnGap: gap,
          rowGap: 0,
          borderBottomColor: colors.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  ruleWrap: {
    backgroundColor: 'transparent',
    borderBottomWidth: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  wrap: {
    flexWrap: 'wrap',
    borderBottomWidth: 1,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
});

export default FilterChipGroup;
