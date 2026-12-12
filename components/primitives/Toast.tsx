// components/primitives/Toast.tsx
// Global toast stack under THE TIMETABLE: renders in the mode-independent wire
// register (colors.focus.*) with radius 0 and timetable typography tokens.

import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { createPortal } from 'react-dom';
import { CheckCircle2, XCircle, AlertTriangle, Info, X } from '@tamagui/lucide-icons-2';
import { useToast, type Toast as ToastType, useAppTheme } from '../../context';
import { MOBILE_DIALOG_WIDTH_STYLE, theme } from '../../constants';

const ToastIcon = ({ type }: { type: ToastType['type'] }) => {
  const { colors } = useAppTheme();
  switch (type) {
    case 'success':
      return <CheckCircle2 size={18} color={colors.status.success} strokeWidth={2.25} />;
    case 'error':
      return <XCircle size={18} color={colors.status.error} strokeWidth={2.25} />;
    case 'warning':
      return <AlertTriangle size={18} color={colors.status.warning} strokeWidth={2.25} />;
    case 'info':
      return <Info size={18} color={colors.status.info} strokeWidth={2.25} />;
  }
};

interface ToastItemProps {
  toast: ToastType;
  onDismiss: (id: string) => void;
}

function ToastItem({ toast, onDismiss }: ToastItemProps) {
  const { colors } = useAppTheme();

  const chit = theme.toast.style === 'chit';
  const ink = colors.focus.background;
  const paper = colors.focus.text;

  const stripeByType: Record<ToastType['type'], string> = {
    success: colors.status.success,
    error: colors.status.error,
    warning: colors.status.warning,
    info: colors.status.info,
  };
  const borderByType: Record<ToastType['type'], string> = {
    success: `${colors.status.success}66`,
    error: `${colors.status.error}66`,
    warning: `${colors.status.warning}66`,
    info: `${colors.status.info}66`,
  };

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.toast,
        chit
          ? { backgroundColor: ink, borderColor: ink }
          : {
              backgroundColor: colors.card,
              borderColor: borderByType[toast.type],
              borderLeftColor: stripeByType[toast.type],
              borderLeftWidth: 3,
            },
      ]}
    >
      {chit ? (
        <View style={[styles.statusDot, { backgroundColor: colors.status[toast.type] }]} />
      ) : (
        <ToastIcon type={toast.type} />
      )}
      <Text
        style={chit ? [styles.messageChit, { color: paper }] : [styles.message, { color: colors.text }]}
        numberOfLines={3}
      >
        {toast.message}
      </Text>
      <Pressable
        onPress={() => onDismiss(toast.id)}
        hitSlop={8}
        style={styles.closeButton}
        accessibilityRole="button"
        accessibilityLabel="Dismiss notification"
      >
        <X size={14} color={chit ? `${paper}B3` : colors.textColors.muted} />
      </Pressable>
    </View>
  );
}

// Module-level portal container for web toasts (persists across renders).
let webPortalContainer: HTMLDivElement | null = null;

function getWebPortalContainer(): HTMLDivElement {
  if (!webPortalContainer) {
    const container = document.createElement('div');
    container.style.cssText =
      'position:fixed;top:0;left:0;right:0;bottom:0;pointer-events:none;z-index:999999';
    document.body.appendChild(container);
    webPortalContainer = container;
  }
  return webPortalContainer;
}

export function ToastContainer() {
  const { toasts, hideToast } = useToast();

  if (toasts.length === 0) return null;

  const toastContent = (
    <View style={styles.stack} pointerEvents="box-none">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={hideToast} />
      ))}
    </View>
  );

  // On web, use createPortal to render above all Modals.
  if (Platform.OS === 'web') {
    return createPortal(toastContent, getWebPortalContainer());
  }

  return toastContent;
}

const styles = StyleSheet.create({
  stack: {
    position: 'absolute',
    bottom: 100,
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 0,
    borderWidth: 1,
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 10,
    ...MOBILE_DIALOG_WIDTH_STYLE,
  },
  message: {
    ...theme.typography.mobileMeta,
    flex: 1,
  },
  messageChit: {
    ...theme.typography.mobileMeta,
    flex: 1,
    fontWeight: '700',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 0,
    flexShrink: 0,
  },
  closeButton: {
    width: 24,
    height: 24,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default ToastContainer;
