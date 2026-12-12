// components/MobilePremium/MobileSelectionList.tsx
// Square paper selection list under THE TIMETABLE: single-select renders the
// chosen row as a red field; multi-select checkboxes use ink for settled choices.

import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Check } from '@tamagui/lucide-icons-2';
import { PRESS_DIP_PLATE, theme } from '../../constants';
import { useAppTheme } from '../../context';

export interface MobileSelectionOption {
  /** Stable id for the option. */
  id: string;
  /** Display label. */
  label: string;
  /** Optional supporting copy. */
  description?: string;
  /** Optional leading icon. */
  icon?: React.ReactNode;
}

export interface MobileSelectionListProps {
  options: MobileSelectionOption[];
  /** Currently selected option id (single-select mode, the default). */
  selectedId?: string | null;
  /** Selection handler. In single-select mode receives the new id. */
  onSelect?: (id: string) => void;
  /** Enable multi-select mode. When true, `selectedIds` is the source of truth. */
  multiSelect?: boolean;
  /** Selected ids in multi-select mode. */
  selectedIds?: string[];
  /** Accent color (kept for API parity; single-select uses brand red, multi uses ink). */
  accentColor?: string;
  /** Test ID. */
  testID?: string;
  /** Outer style pass-through. */
  style?: StyleProp<ViewStyle>;
}

export function MobileSelectionList({
  options,
  selectedId,
  onSelect,
  multiSelect = false,
  selectedIds,
  accentColor: _accentColor,
  testID,
  style,
}: MobileSelectionListProps) {
  const { colors } = useAppTheme();

  return (
    <View testID={testID} style={[styles.container, style]}>
      {options.map((option) => {
        const isSelected = multiSelect
          ? !!selectedIds && selectedIds.includes(option.id)
          : selectedId === option.id;

        const isRedSelection = !multiSelect && isSelected;
        const rowBg = isRedSelection
          ? colors.brand
          : multiSelect && isSelected
            ? colors.cardAlt
            : colors.card;
        const rowBorder = isRedSelection
          ? colors.brand
          : multiSelect && isSelected
            ? colors.text
            : colors.border;
        const titleColor = isRedSelection ? colors.textOnBrand : colors.text;
        const subtitleColor = isRedSelection ? colors.textOnBrand : colors.textSecondary;

        return (
          <Pressable
            key={option.id}
            onPress={() => onSelect?.(option.id)}
            accessibilityRole={multiSelect ? 'checkbox' : 'radio'}
            accessibilityState={{ selected: isSelected, checked: isSelected }}
            style={({ pressed }) => [
              styles.row,
              {
                backgroundColor: rowBg,
                borderColor: rowBorder,
                opacity: pressed ? PRESS_DIP_PLATE : 1,
              },
            ]}
          >
            {multiSelect ? (
              <View
                style={[
                  styles.indicator,
                  {
                    backgroundColor: isSelected ? colors.text : 'transparent',
                    borderColor: isSelected ? colors.text : colors.border,
                  },
                ]}
              >
                {isSelected ? (
                  <Check size={14} color={colors.textOnBrand} strokeWidth={3} />
                ) : null}
              </View>
            ) : (
              <View
                style={[
                  styles.indicator,
                  {
                    backgroundColor: 'transparent',
                    borderColor: isSelected ? colors.textOnBrand : colors.border,
                  },
                ]}
              >
                {isSelected ? (
                  <View style={[styles.radioFill, { backgroundColor: colors.textOnBrand }]} />
                ) : null}
              </View>
            )}

            {option.icon ? <View style={styles.iconSlot}>{option.icon}</View> : null}

            <View style={styles.text}>
              <Text style={[styles.title, { color: titleColor }]}>{option.label}</Text>
              {option.description ? (
                <Text style={[styles.subtitle, { color: subtitleColor }]}>{option.description}</Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: 8,
  },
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
  indicator: {
    width: 22,
    height: 22,
    borderRadius: 0,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioFill: {
    width: 10,
    height: 10,
    borderRadius: 0,
  },
  iconSlot: {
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

export default MobileSelectionList;
