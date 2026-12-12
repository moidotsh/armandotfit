// components/MobilePremium/MobileCheckboxItem.tsx
// Square paper checkbox row under THE TIMETABLE: settled choices use primary ink
// (colors.text) for both the checkbox mark and the checked row border.

import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Check } from '@tamagui/lucide-icons-2';
import { PRESS_DIP, theme } from '../../constants';
import { useAppTheme } from '../../context';

export interface MobileCheckboxItemProps {
  /** Checkbox title. `title` is the primary prop name. */
  title?: string;
  /** Optional supporting copy under the title. `subtitle` is the primary prop name. */
  subtitle?: string;
  /** Checkbox label. Alternative alias for `title`. */
  label?: string;
  /** Helper text. Alternative alias for `subtitle`. */
  helperText?: string;
  /** Current checked state. */
  checked: boolean;
  /** Toggle handler. */
  onToggle: () => void;
  /** Accent color (kept for API parity; defaults to ink). */
  accentColor?: string;
  /** Test ID. */
  testID?: string;
  /** Outer style pass-through. */
  style?: StyleProp<ViewStyle>;
}

export function MobileCheckboxItem({
  title,
  subtitle,
  label,
  helperText,
  checked,
  onToggle,
  accentColor,
  testID,
  style,
}: MobileCheckboxItemProps) {
  const { colors } = useAppTheme();
  const ink = accentColor ?? colors.text;

  const resolvedTitle = title ?? label ?? '';
  const resolvedSubtitle = subtitle ?? helperText;

  return (
    <Pressable
      testID={testID}
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: checked ? colors.cardAlt : colors.card,
          borderColor: checked ? ink : colors.border,
          opacity: pressed ? PRESS_DIP : 1,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.checkbox,
          {
            backgroundColor: checked ? ink : 'transparent',
            borderColor: checked ? ink : colors.border,
          },
        ]}
      >
        {checked ? (
          <Check size={14} color={colors.textOnBrand} strokeWidth={3} />
        ) : null}
      </View>

      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text }]}>{resolvedTitle}</Text>
        {resolvedSubtitle ? (
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {resolvedSubtitle}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: theme.shapes.tile,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 44,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 0,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: 2,
  },
  title: {
    ...theme.typography.mobileBody,
    fontWeight: '600',
  },
  subtitle: {
    ...theme.typography.mobileMeta,
  },
});

export default MobileCheckboxItem;
