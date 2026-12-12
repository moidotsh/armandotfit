// components/MobilePremium/FilterChip.tsx
// Word-style zone filter item under THE TIMETABLE: borderless 44px target
// with a 3px live-red bottom underline when selected.

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Pressable } from '../premium/shared';
import { theme, PRESS_DIP } from '../../constants';
import { useAppTheme } from '../../context';

export type FilterChipAccessibilityRole = 'button' | 'radio' | 'checkbox';

export interface FilterChipProps {
  /** Filter item label. */
  label: string;
  /** Whether the item is in the selected/checked/active state. */
  selected: boolean;
  /** Tap handler. */
  onPress: () => void;
  /** Optional icon rendered before the label. Consumer-owned and consumer-tinted. */
  icon?: React.ReactNode;
  /** Disables interaction and dims the item. */
  disabled?: boolean;
  /** Optional custom screen-reader label. Defaults to `label`. */
  accessibilityLabel?: string;
  /**
   * Accessibility role. 'button' (default) announces `selected`;
   * 'radio' and 'checkbox' announce `checked`.
   */
  accessibilityRole?: FilterChipAccessibilityRole;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function FilterChip({
  label,
  selected,
  onPress,
  icon,
  disabled = false,
  accessibilityLabel,
  accessibilityRole = 'button',
  testID,
  style,
}: FilterChipProps) {
  const { colors } = useAppTheme();

  const useChecked = accessibilityRole === 'radio' || accessibilityRole === 'checkbox';
  const a11yState = useChecked ? { checked: selected } : { selected };

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityState={a11yState}
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.item,
        {
          backgroundColor: 'transparent',
          borderBottomColor: selected ? colors.brand : 'transparent',
          opacity: disabled ? 0.5 : pressed ? PRESS_DIP : 1,
        },
        style,
      ]}
    >
      {icon ? <View style={styles.iconSlot}>{icon}</View> : null}
      <Text style={[styles.label, { color: selected ? colors.text : colors.textMuted }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: 0,
    borderWidth: 0,
    borderBottomWidth: 3,
    marginBottom: -1,
    borderRadius: theme.shapes.tag,
  },
  iconSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
});

export default FilterChip;
