// components/MobilePremium/MobileInput.tsx
// Rule-line text field under THE TIMETABLE: transparent ground on a 1px hairline
// rule that thickens to 2px ink on focus or 2px red on error, preserving 54px height.

import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { theme, MOBILE_CONTENT_WIDTH_STYLE } from '../../constants';
import { useAppTheme } from '../../context';

export interface MobileInputProps {
  /** Label shown above the input. */
  label: string;
  /** Current value. */
  value: string;
  /** Callback when text changes. */
  onChangeText: (text: string) => void;
  /** Called when the field loses focus (commit-on-blur drafts). */
  onBlur?: () => void;
  /** Called when the field is submitted (Enter / return key). */
  onSubmitEditing?: () => void;
  /** Return-key hint (web Enter / native return key). */
  returnKeyType?: 'done' | 'go' | 'next' | 'search' | 'send';
  /** Placeholder text. */
  placeholder?: string;
  /** Error message — rendered in a dedicated slot beneath the input. Alias of `error`. */
  errorText?: string;
  /** Error message — rendered in a dedicated slot beneath the input. */
  error?: string;
  /** Helper text — rendered below the input when no error is present. */
  helperText?: string;
  /** Mask the input (PIN / password). */
  secureTextEntry?: boolean;
  /** Auto-capitalize behavior (default 'none'). */
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  /** Auto-correct (default false). */
  autoCorrect?: boolean;
  /** Keyboard type. */
  keyboardType?: 'default' | 'numeric' | 'email-address' | 'phone-pad';
  /** Auto-complete hint (web + native). */
  autoComplete?: string;
  /** Auto-focus on mount. */
  autoFocus?: boolean;
  /** Max character length. */
  maxLength?: number;
  /** Optional left icon. */
  icon?: React.ReactNode;
  /** Optional right icon (e.g. eye toggle for password visibility). */
  rightIcon?: React.ReactNode;
  /** Press handler for the right icon. */
  onRightIconPress?: () => void;
  /** Accent color (kept for API parity; focus defaults to ink). */
  accentColor?: string;
  /** Disabled state. */
  editable?: boolean;
  /** Make the whole input area trigger `onPress` (e.g. for non-editable selectors). */
  onPress?: () => void;
  /** Multiline entry; single-line (default) keeps the fixed 54px control height. */
  multiline?: boolean;
  /** Rows shown when `multiline` (default 4). */
  numberOfLines?: number;
  /** Test ID. */
  testID?: string;
  /** Outer style pass-through. */
  style?: StyleProp<ViewStyle>;
}

export function MobileInput({
  label,
  value,
  onChangeText,
  onBlur,
  onSubmitEditing,
  returnKeyType,
  placeholder,
  errorText,
  error,
  helperText,
  secureTextEntry = false,
  autoCapitalize = 'none',
  autoCorrect = false,
  keyboardType = 'default',
  autoComplete,
  autoFocus = false,
  maxLength,
  icon,
  rightIcon,
  onRightIconPress,
  accentColor,
  editable = true,
  onPress,
  multiline = false,
  numberOfLines = 4,
  testID,
  style,
}: MobileInputProps) {
  const [isFocused, setIsFocused] = useState(false);
  const { colors } = useAppTheme();
  const focusInk = accentColor ?? colors.text;
  const resolvedError = error ?? errorText;
  const hasError = !!resolvedError;

  const bottomRuleColor = hasError
    ? colors.brand
    : isFocused
      ? focusInk
      : colors.border;
  const bottomRuleWidth = hasError || isFocused ? 2 : 1;
  const labelColor = hasError ? colors.brandText : colors.text;
  const isClickable = onPress !== undefined;

  return (
    <View style={[styles.group, style]} testID={testID}>
      <Text style={[styles.label, { color: labelColor }]}>{label}</Text>

      <Pressable onPress={onPress} style={styles.inputContainer}>
        {icon ? (
          <View style={styles.leftIcon} pointerEvents="none">
            {icon}
          </View>
        ) : null}

        <TextInput
          style={[
            styles.input,
            {
              borderBottomWidth: bottomRuleWidth,
              borderBottomColor: bottomRuleColor,
              backgroundColor: 'transparent',
              color: colors.text,
            },
            icon ? { paddingLeft: 32 } : null,
            rightIcon ? { paddingRight: 40 } : null,
            multiline
              ? { height: 22 * numberOfLines + 32, textAlignVertical: 'top' as const }
              : null,
          ]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          secureTextEntry={secureTextEntry}
          autoCapitalize={autoCapitalize}
          autoCorrect={autoCorrect}
          keyboardType={keyboardType}
          autoComplete={autoComplete as any}
          onSubmitEditing={onSubmitEditing}
          returnKeyType={returnKeyType}
          autoFocus={autoFocus}
          maxLength={maxLength}
          editable={!!editable && !isClickable}
          multiline={multiline}
          numberOfLines={multiline ? numberOfLines : undefined}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            setIsFocused(false);
            onBlur?.();
          }}
        />

        {rightIcon ? (
          <Pressable
            onPress={onRightIconPress ?? onPress}
            style={styles.rightIcon}
            hitSlop={8}
          >
            {rightIcon}
          </Pressable>
        ) : null}
      </Pressable>

      {hasError ? (
        <Text style={[styles.errorText, { color: colors.brandText }]} numberOfLines={2}>
          {resolvedError}
        </Text>
      ) : helperText ? (
        <Text style={[styles.helperText, { color: colors.textMuted }]}>{helperText}</Text>
      ) : null}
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
  label: {
    ...theme.typography.mobileFieldLabel,
  },
  inputContainer: {
    position: 'relative',
  },
  input: {
    ...theme.typography.mobileBody,
    borderWidth: 0,
    borderRadius: theme.shapes.control,
    paddingHorizontal: 0,
    paddingVertical: 10,
    height: 54,
    outlineWidth: 0,
  },
  leftIcon: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1,
  },
  rightIcon: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorText: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
    marginTop: 2,
  },
  helperText: {
    ...theme.typography.mobileMeta,
    marginTop: 2,
  },
});

export default MobileInput;
