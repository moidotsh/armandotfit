// components/MobilePremium/SearchField.tsx
// Rule-line search input under THE TIMETABLE: transparent ground over a 1px
// hairline rule that thickens to 2px ink on focus, keeping the 44px height.

import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Search, X } from '@tamagui/lucide-icons-2';
import { theme } from '../../constants';
import { useAppTheme } from '../../context';

export interface SearchFieldProps {
  /** Current query. */
  value: string;
  /** Called with the new query on every keystroke. */
  onChangeText: (text: string) => void;
  /** Placeholder. Default "Search". */
  placeholder?: string;
  /** Focus the field on mount. */
  autoFocus?: boolean;
  /** Called when the field gains focus. */
  onFocus?: () => void;
  /** Called when the field loses focus. */
  onBlur?: () => void;
  /** Called on Enter / Go. */
  onSubmitEditing?: () => void;
  /** Override the focus ink color (defaults to colors.text). */
  accentColor?: string;
  /** Screen-reader label. Default "Search". */
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function SearchField({
  value,
  onChangeText,
  placeholder = 'Search',
  autoFocus = false,
  onFocus,
  onBlur,
  onSubmitEditing,
  accentColor,
  accessibilityLabel = 'Search',
  testID,
  style,
}: SearchFieldProps) {
  const { colors } = useAppTheme();
  const focusInk = accentColor ?? colors.text;
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View style={[styles.wrap, style]} testID={testID}>
      <View style={styles.iconSlot} pointerEvents="none">
        <Search size={16} color={isFocused ? focusInk : colors.textSecondary} />
      </View>
      <TextInput
        accessibilityLabel={accessibilityLabel}
        style={[
          styles.input,
          {
            borderBottomWidth: isFocused ? 2 : 1,
            borderBottomColor: isFocused ? focusInk : colors.border,
            backgroundColor: 'transparent',
            color: colors.text,
          },
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        onFocus={() => {
          setIsFocused(true);
          onFocus?.();
        }}
        onBlur={() => {
          setIsFocused(false);
          onBlur?.();
        }}
        onSubmitEditing={onSubmitEditing}
      />
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          style={styles.clear}
        >
          <X size={16} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    borderRadius: theme.shapes.control,
  },
  input: {
    ...theme.typography.mobileBody,
    flex: 1,
    minHeight: 44,
    borderRadius: theme.shapes.control,
    borderWidth: 0,
    paddingLeft: 28,
    paddingRight: 32,
    paddingVertical: 8,
    outlineWidth: 0,
  },
  iconSlot: {
    position: 'absolute',
    left: 0,
    zIndex: 1,
  },
  clear: {
    position: 'absolute',
    right: 0,
    zIndex: 1,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default SearchField;
