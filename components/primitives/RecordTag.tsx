// components/primitives/RecordTag.tsx
// Personal-record stamp under THE TIMETABLE: a square red plate carrying
// uppercase PR in mobileTag type.

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { theme } from '../../constants';
import { useAppTheme } from '../../context';

export interface RecordTagProps {
  /** Optional outer style (e.g. corner positioning inside TimetableCell). */
  style?: StyleProp<ViewStyle>;
  /** Optional test ID. */
  testID?: string;
}

export function RecordTag({ style, testID }: RecordTagProps) {
  const { colors } = useAppTheme();

  return (
    <View
      testID={testID}
      accessibilityLabel="Personal record"
      style={[
        styles.tag,
        { backgroundColor: colors.brand },
        style,
      ]}
    >
      <Text style={[styles.label, { color: colors.textOnBrand }]}>PR</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tag: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: theme.shapes.tag,
  },
  label: {
    ...theme.typography.mobileTag,
    textTransform: 'uppercase',
  },
});

export default RecordTag;
