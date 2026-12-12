// components/MobilePremium/MobileAlert.tsx
// Inline notice under THE TIMETABLE: square paper plate in ink for info,
// success and warning states; live red strictly reserved for error states.

import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { AlertCircle, CheckCircle2, Info, AlertTriangle } from '@tamagui/lucide-icons-2';
import { theme } from '../../constants';
import { useAppTheme } from '../../context';
import { hapticNotificationSuccess } from '../../utils/haptics';

export type MobileAlertType = 'error' | 'warning' | 'success' | 'info';
export type MobileAlertVariant = 'success' | 'warning' | 'error' | 'info';

export interface MobileAlertProps {
  /** Alert kind. `type` is the primary prop name. */
  type?: MobileAlertType;
  /** Alert kind. Alternative alias for `type` (same values, different name). */
  variant?: MobileAlertVariant;
  /** Single-line title. */
  title?: string;
  /** Supporting message (1-2 lines). `message` is the primary prop name. */
  message?: string;
  /** Supporting message. Alternative alias for `message`. */
  body?: string;
  /** Test ID. */
  testID?: string;
  /** Outer style pass-through. */
  style?: StyleProp<ViewStyle>;
}

const ICON_BY_TYPE: Record<MobileAlertType, typeof Info> = {
  error: AlertCircle,
  warning: AlertTriangle,
  success: CheckCircle2,
  info: Info,
};

export function MobileAlert({
  type,
  variant,
  title,
  message,
  body,
  testID,
  style,
}: MobileAlertProps) {
  const { colors } = useAppTheme();
  const resolvedType = type ?? variant ?? 'info';
  const resolvedMessage = message ?? body;
  const isError = resolvedType === 'error';

  React.useEffect(() => {
    if (resolvedType === 'success') hapticNotificationSuccess();
  }, [resolvedType]);

  const Icon = ICON_BY_TYPE[resolvedType];
  const ruleColor = isError ? colors.brand : colors.text;
  const titleColor = isError ? colors.brandText : colors.text;

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor: colors.card,
          borderColor: isError ? colors.brand : colors.border,
          borderLeftColor: ruleColor,
        },
        style,
      ]}
    >
      <View style={styles.iconPlate}>
        <Icon size={16} color={titleColor} strokeWidth={2.25} />
      </View>
      <View style={styles.text}>
        {title ? (
          <Text style={[styles.title, { color: titleColor }]} numberOfLines={1}>
            {title}
          </Text>
        ) : null}
        {resolvedMessage ? (
          <Text style={[styles.message, { color: colors.text }]} numberOfLines={3}>
            {resolvedMessage}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: theme.shapes.control,
    borderWidth: 1,
    borderLeftWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 10,
    width: '100%',
  },
  iconPlate: {
    width: 24,
    height: 24,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  title: {
    ...theme.typography.mobileSubtitle,
  },
  message: {
    ...theme.typography.mobileMeta,
  },
});

export default MobileAlert;
