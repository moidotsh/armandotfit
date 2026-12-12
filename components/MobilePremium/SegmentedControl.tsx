// components/MobilePremium/SegmentedControl.tsx
// Ruled square segmented control under THE TIMETABLE: 1px frame and dividers,
// red selection fill, ink focus ring, and explicit selection/tabs a11y contracts.

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Pressable } from '../premium/shared';
import { useAppTheme } from '../../context';
import { theme, MOBILE_CONTENT_WIDTH_STYLE, PRESS_DIP_PLATE } from '../../constants';

export interface Segment<T> {
  /** Visible label on the segment. */
  label: string;
  /** Value the segment represents. */
  value: T;
  /** Optional custom screen-reader label for the segment. Defaults to `label`. */
  accessibilityLabel?: string;
}

export interface SegmentedControlProps<T> {
  /** Semantic variant: 'selection' (radiogroup/radio) or 'tabs' (tablist/tab). */
  variant: 'selection' | 'tabs';
  /** The available segments. */
  segments: readonly Segment<T>[];
  /** Currently selected value. */
  value: T;
  /** Called with the new value when a segment is tapped. */
  onChange: (next: T) => void;
  /** Drop the outer frame + dividers. Default false. */
  chromeless?: boolean;
  /** Distribute segments evenly across the available width. Default true. */
  fullWidth?: boolean;
  /** Size preset. 'md' (default) is 48px tall; 'sm' is 36px. */
  size?: 'sm' | 'md';
  /** Optional group label for screen readers. */
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function SegmentedControl<T>({
  variant,
  segments,
  value,
  onChange,
  chromeless = false,
  fullWidth = true,
  size = 'md',
  accessibilityLabel,
  testID,
  style,
}: SegmentedControlProps<T>) {
  const { colors } = useAppTheme();

  const containerRole = variant === 'tabs' ? 'tablist' : 'radiogroup';
  const segmentRole = variant === 'tabs' ? 'tab' : 'radio';
  const height = size === 'sm' ? 36 : 48;

  return (
    <View
      testID={testID}
      accessibilityRole={containerRole}
      accessibilityLabel={accessibilityLabel}
      style={[
        styles.track,
        {
          height,
          backgroundColor: 'transparent',
          borderWidth: chromeless ? 0 : 1,
          borderColor: chromeless ? 'transparent' : colors.border,
        },
        style,
      ]}
    >
      {segments.map((segment, index) => {
        const active = segment.value === value;
        const segmentState = variant === 'tabs' ? { selected: active } : { checked: active };
        return (
          <Pressable
            key={String(segment.value)}
            onPress={() => onChange(segment.value)}
            accessibilityRole={segmentRole as any}
            accessibilityState={segmentState}
            accessibilityLabel={segment.accessibilityLabel ?? segment.label}
            style={({ pressed }) => [
              styles.cell,
              {
                flex: fullWidth ? 1 : 0,
                backgroundColor: active ? colors.brand : 'transparent',
                borderLeftWidth: index > 0 && !chromeless ? 1 : 0,
                borderLeftColor: colors.border,
                opacity: pressed ? PRESS_DIP_PLATE : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.label,
                {
                  color: active ? colors.textOnBrand : colors.text,
                },
              ]}
              numberOfLines={1}
            >
              {segment.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: theme.shapes.control,
    ...MOBILE_CONTENT_WIDTH_STYLE,
  },
  cell: {
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: theme.shapes.control,
  },
  label: {
    ...theme.typography.mobileLedger,
    fontWeight: '600',
  },
});

export default SegmentedControl;
