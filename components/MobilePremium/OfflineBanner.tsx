// components/MobilePremium/OfflineBanner.tsx
// Presentational connectivity banner under THE TIMETABLE: paper and ink for
// offline/syncing states, live red only for sync-failed errors, radius 0.

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppTheme } from '../../context';
import { theme } from '../../constants';
import { joinFacts } from '../../utils';
import { MobilePrimaryButton } from './MobilePrimaryButton';

export type OfflineBannerVariant = 'offline' | 'syncing' | 'sync-failed';

export interface OfflineBannerProps {
  /** Banner variant — drives the accent color and default copy. */
  variant: OfflineBannerVariant;
  /** Override the default message for the variant. */
  message?: string;
  /** Inline action label (e.g. "Retry"). When set, `onAction` is required. */
  actionLabel?: string;
  /** Action press handler. Required when `actionLabel` is set. */
  onAction?: () => void;
  /** Pending work count; surfaces as "N pending" on the offline variant. */
  pendingCount?: number;
  /** aria-live politeness. Default 'polite'. */
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

const DEFAULT_MESSAGE: Record<OfflineBannerVariant, string> = {
  offline: "You're offline",
  syncing: 'Syncing…',
  'sync-failed': 'Sync failed',
};

export function OfflineBanner({
  variant,
  message,
  actionLabel,
  onAction,
  pendingCount,
  accessibilityLiveRegion = 'polite',
  testID,
  style,
}: OfflineBannerProps) {
  const { colors } = useAppTheme();
  const isError = variant === 'sync-failed';
  const markColor = isError ? colors.brand : colors.text;
  const actionColor = isError ? colors.brandText : colors.text;

  const baseMessage = message ?? DEFAULT_MESSAGE[variant];
  const text =
    variant === 'offline' && pendingCount != null && pendingCount > 0
      ? joinFacts([baseMessage, `${pendingCount} pending`])
      : baseMessage;

  const hasAction = actionLabel != null && onAction != null;

  return (
    <View
      testID={testID}
      accessibilityLiveRegion={accessibilityLiveRegion}
      style={[
        styles.shell,
        {
          backgroundColor: colors.card,
          borderColor: isError ? colors.brand : colors.border,
          borderLeftColor: markColor,
        },
        style,
      ]}
    >
      <View style={styles.dotWrap}>
        <View
          accessibilityElementsHidden
          style={[styles.dot, { backgroundColor: markColor }]}
        />
      </View>
      <Text
        style={[
          styles.text,
          { color: colors.text },
        ]}
        numberOfLines={2}
      >
        {text}
      </Text>
      {hasAction ? (
        <View style={styles.actionWrap}>
          <MobilePrimaryButton
            onPress={onAction!}
            variant="ghost"
            accentColor={actionColor}
          >
            {actionLabel!}
          </MobilePrimaryButton>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderLeftWidth: 3,
    borderRadius: theme.shapes.control,
  },
  dotWrap: {
    paddingRight: 10,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 0,
  },
  text: {
    ...theme.typography.mobileBody,
    flexShrink: 1,
    flexGrow: 1,
  },
  actionWrap: {
    flexShrink: 0,
    marginLeft: 8,
  },
});

export default OfflineBanner;
