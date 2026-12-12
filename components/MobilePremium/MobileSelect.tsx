// components/MobilePremium/MobileSelect.tsx
// Rule-line selector with a square paper bottom sheet under THE TIMETABLE.
// c2-exempt: RN Modal portal escapes ancestor clipping inside scroll surfaces.

import React, { useMemo, useState } from 'react';
// c2-exempt: Modal import — portal escape for bottom-sheet selection.
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Check, ChevronDown, X } from '@tamagui/lucide-icons-2';
import { theme, MOBILE_CONTENT_WIDTH_STYLE, PRESS_DIP } from '../../constants';
import { useAppTheme } from '../../context';

export interface MobileSelectOption {
  /** Stable value stored when the option is picked. */
  value: string;
  /** Label shown in the trigger and the option row. */
  label: string;
  /** Optional supporting copy shown under the label in the sheet. */
  description?: string;
  /** Optional leading icon. */
  icon?: React.ReactNode;
}

export interface MobileSelectProps {
  /** Currently selected value. */
  value: string;
  /** Callback when selection changes. */
  onValueChange?: (value: string) => void;
  /** Legacy alias of `onValueChange`. */
  onSelect?: (value: string) => void;
  /** Options to choose from. */
  options: MobileSelectOption[];
  /** Label shown above the trigger. */
  label?: string;
  /** Placeholder when no value is selected. */
  placeholder?: string;
  /** Accent color (kept for API parity; trigger focus defaults to ink). */
  accentColor?: string;
  /** Disabled state. */
  disabled?: boolean;
  /** Sheet title (default = label). */
  sheetTitle?: string;
  /** Test ID. */
  testID?: string;
  /** Outer style pass-through. */
  style?: StyleProp<ViewStyle>;
}

export function MobileSelect({
  value,
  onValueChange,
  onSelect,
  options,
  label,
  placeholder = 'Select an option',
  accentColor,
  disabled = false,
  sheetTitle,
  testID,
  style,
}: MobileSelectProps) {
  const [open, setOpen] = useState(false);
  const { colors } = useAppTheme();
  const focusInk = accentColor ?? colors.text;

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  const handleChange = (val: string) => {
    if (onValueChange) onValueChange(val);
    else onSelect?.(val);
    setOpen(false);
  };

  return (
    <View testID={testID} style={[styles.group, style]}>
      {label ? <Text style={[styles.fieldLabel, { color: colors.text }]}>{label}</Text> : null}

      <Pressable
        onPress={() => !disabled && setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.trigger,
          {
            borderBottomWidth: open ? 2 : 1,
            borderBottomColor: open ? focusInk : colors.border,
            backgroundColor: 'transparent',
            opacity: disabled ? 0.5 : pressed ? PRESS_DIP : 1,
          },
        ]}
      >
        {selected?.icon ? (
          <View style={styles.triggerIcon}>{selected.icon}</View>
        ) : null}
        <Text
          style={[
            styles.triggerLabel,
            { color: selected ? colors.text : colors.textSecondary },
          ]}
          numberOfLines={1}
        >
          {selected ? selected.label : placeholder}
        </Text>
        <ChevronDown size={20} color={open ? focusInk : colors.textSecondary} />
      </Pressable>

      {/* c2-exempt: RN Modal escapes ancestor clipping for the bottom sheet. */}
      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={styles.scrim} onPress={() => setOpen(false)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.sheet,
              {
                backgroundColor: colors.card,
                borderTopColor: colors.text,
              },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.text }]}>
                {sheetTitle ?? label ?? placeholder}
              </Text>
              <Pressable
                onPress={() => setOpen(false)}
                hitSlop={8}
                style={styles.closeButton}
                accessibilityRole="button"
                accessibilityLabel="Close sheet"
              >
                <X size={22} color={colors.text} />
              </Pressable>
            </View>

            <ScrollView style={styles.optionList} showsVerticalScrollIndicator>
              {options.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => handleChange(opt.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    style={({ pressed }) => [
                      styles.option,
                      {
                        backgroundColor: isSelected ? colors.brand : 'transparent',
                        borderColor: isSelected ? colors.brand : colors.border,
                        opacity: pressed ? PRESS_DIP : 1,
                      },
                    ]}
                  >
                    {opt.icon ? <View style={styles.optionIcon}>{opt.icon}</View> : null}
                    <View style={styles.optionText}>
                      <Text
                        style={[
                          styles.optionLabel,
                          {
                            color: isSelected ? colors.textOnBrand : colors.text,
                            fontWeight: isSelected ? '600' : '500',
                          },
                        ]}
                      >
                        {opt.label}
                      </Text>
                      {opt.description ? (
                        <Text
                          style={[
                            styles.optionDesc,
                            { color: isSelected ? colors.textOnBrand : colors.textSecondary },
                          ]}
                        >
                          {opt.description}
                        </Text>
                      ) : null}
                    </View>
                    {isSelected ? (
                      <Check size={16} color={colors.textOnBrand} strokeWidth={2.5} />
                    ) : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
        {/* c2-exempt: closing tag of the exempt Modal opened above. */}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: 6,
    ...MOBILE_CONTENT_WIDTH_STYLE,
    alignSelf: 'stretch',
    marginBottom: 16,
  },
  fieldLabel: {
    ...theme.typography.mobileFieldLabel,
  },
  trigger: {
    height: 54,
    borderWidth: 0,
    borderRadius: theme.shapes.control,
    paddingHorizontal: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  triggerIcon: {
    marginRight: 8,
  },
  triggerLabel: {
    ...theme.typography.mobileBody,
    flex: 1,
    paddingRight: 8,
  },
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(10, 10, 10, 0.30)',
    justifyContent: 'flex-end',
  },
  // Portal panel carries MOBILE_CONTENT_WIDTH_STYLE (SB2-portal).
  sheet: {
    borderRadius: theme.shapes.sheet,
    borderTopWidth: 2,
    paddingTop: 14,
    paddingHorizontal: 20,
    paddingBottom: 22,
    maxHeight: '70%',
    ...MOBILE_CONTENT_WIDTH_STYLE,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    gap: 12,
  },
  sheetTitle: {
    ...theme.typography.mobileTitle,
    flex: 1,
  },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionList: {
    maxHeight: 360,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: theme.shapes.tile,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: 8,
    minHeight: 44,
  },
  optionIcon: {
    marginRight: 12,
  },
  optionText: {
    flex: 1,
    gap: 2,
  },
  optionLabel: {
    ...theme.typography.mobileBody,
  },
  optionDesc: {
    ...theme.typography.mobileMeta,
  },
});

export default MobileSelect;
