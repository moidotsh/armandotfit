// components/MobilePremium/EmptyState.tsx
// Empty-state block under THE TIMETABLE: ink headline and secondary copy on
// paper with square geometry and an optional primary/secondary action button.

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { theme, MOBILE_CONTENT_WIDTH_STYLE } from '../../constants';
import { useAppTheme } from '../../context';
import { MobilePrimaryButton } from './MobilePrimaryButton';

export interface EmptyStateAction {
  /** Button label. */
  label: string;
  /** Tap handler. */
  onPress: () => void;
  /** MobilePrimaryButton variant. Defaults to 'primary'. */
  variant?: 'primary' | 'secondary' | 'ghost';
}

export interface EmptyStateProps {
  /** Required title — the headline of the empty state. */
  title: string;
  /** Optional supporting copy under the title. */
  message?: string;
  /** Optional icon node rendered above the title. Consumer-owned. */
  icon?: React.ReactNode;
  /** Optional primary action rendered under the message. */
  action?: EmptyStateAction;
  /** Trim vertical rhythm for nested use. Default false. */
  compact?: boolean;
  /** Optional group label for screen readers. Defaults to the title. */
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function EmptyState({
  title,
  message,
  icon,
  action,
  compact = false,
  accessibilityLabel,
  testID,
  style,
}: EmptyStateProps) {
  const { colors } = useAppTheme();
  const verticalPad = compact ? 16 : 32;
  const iconGap = compact ? 8 : 16;
  const messageGap = compact ? 8 : 12;
  const actionGap = compact ? 12 : 20;

  return (
    <View
      testID={testID}
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel ?? title}
      style={[styles.shell, { paddingVertical: verticalPad }, style]}
    >
      {icon ? <View style={{ marginBottom: iconGap }}>{icon}</View> : null}
      <Text style={[styles.title, { color: colors.text }]}>
        {title}
      </Text>
      {message ? (
        <Text
          style={[
            styles.message,
            { color: colors.textSecondary, marginTop: messageGap },
          ]}
        >
          {message}
        </Text>
      ) : null}
      {action ? (
        <View style={{ marginTop: actionGap, width: '100%' }}>
          <MobilePrimaryButton
            onPress={action.onPress}
            variant={action.variant ?? 'primary'}
          >
            {action.label}
          </MobilePrimaryButton>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    ...MOBILE_CONTENT_WIDTH_STYLE,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    borderRadius: 0,
  },
  title: {
    ...theme.typography.mobileTitle,
    textAlign: 'center',
  },
  message: {
    ...theme.typography.mobileMeta,
    textAlign: 'center',
  },
});

export default EmptyState;
