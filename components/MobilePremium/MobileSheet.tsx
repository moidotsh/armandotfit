// components/MobilePremium/MobileSheet.tsx
// Square paper sheet under THE TIMETABLE: 2px ink rule along the top edge,
// mobileTitle heading, and RN Modal portal to escape scroll clipping (c2-exempt).

import React, { useEffect } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { X } from '@tamagui/lucide-icons-2';
import { isWeb } from '../../utils';
import { MOBILE_CONTENT_WIDTH_STYLE, theme } from '../../constants';
import { useAppTheme } from '../../context';
import { useDialogFocus } from '../premium/shared';

export interface MobileSheetProps {
  /** Whether the sheet is visible. */
  open?: boolean;
  /** Open-change handler. Called with `false` on any close gesture. */
  onOpenChange?: (open: boolean) => void;
  /** Anchor edge. Default 'bottom'. */
  anchor?: 'bottom' | 'top';
  /** Optional header title. Renders a header with a close button when set. */
  title?: string;
  /** Show the drag handle bar. Default true. */
  showHandle?: boolean;
  /** Close when the backdrop is tapped. Default true. */
  closeOnBackdropTap?: boolean;
  /** Show the X dismiss button in the header. Default true when `title` is set. */
  showCloseButton?: boolean;
  /** Sheet body. */
  children: React.ReactNode;
  /** Accent color (kept for API parity). */
  accentColor?: string;
  /** Test ID. */
  testID?: string;
  /** Lift the panel's content-width cap when content is wider by design. */
  panelMaxWidth?: number;
  /** Outer style pass-through (applied to the sheet panel). */
  style?: StyleProp<ViewStyle>;
}

export function MobileSheet({
  open,
  onOpenChange,
  anchor = 'bottom',
  title,
  showHandle = true,
  closeOnBackdropTap = true,
  showCloseButton,
  children,
  accentColor: _accentColor,
  testID,
  panelMaxWidth,
  style,
}: MobileSheetProps) {
  const { colors } = useAppTheme();
  const resolvedShowClose = showCloseButton ?? !!title;
  const panelRef = useDialogFocus(!!open);

  const handleClose = () => onOpenChange?.(false);

  // Escape-to-close on web, gated by closeOnBackdropTap.
  useEffect(() => {
    if (!isWeb || !open || !closeOnBackdropTap) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWeb, open, closeOnBackdropTap]);

  if (!open) return null;

  const isBottom = anchor === 'bottom';

  return (
    <Modal
      testID={testID}
      visible={open}
      transparent
      animationType={isBottom ? 'slide' : 'fade'}
      onRequestClose={handleClose}
      statusBarTranslucent
    >
      {/* Scrim and panel are siblings so nested buttons stay valid HTML on web. */}
      <View style={[styles.host, isBottom ? styles.hostBottom : styles.hostTop]}>
        <Pressable
          style={styles.scrim}
          onPress={closeOnBackdropTap ? handleClose : undefined}
          accessibilityRole={closeOnBackdropTap ? 'button' : undefined}
          accessibilityLabel={closeOnBackdropTap ? 'Close sheet' : undefined}
        />
        <Pressable
          ref={panelRef as unknown as React.Ref<React.ComponentRef<typeof Pressable>>}
          onPress={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal
          tabIndex={isWeb ? -1 : undefined}
          style={[
            styles.sheet,
            isBottom ? styles.sheetBottom : styles.sheetTop,
            {
              backgroundColor: colors.card,
              borderTopColor: colors.text,
            },
            ...(panelMaxWidth != null ? [{ maxWidth: panelMaxWidth }] : []),
            style,
          ]}
        >
          {showHandle ? (
            <View
              style={[styles.handleBar, { backgroundColor: colors.border }]}
              accessibilityElementsHidden
            />
          ) : null}

          {title ? (
            <View style={styles.header}>
              <Text style={[styles.headerTitle, { color: colors.text }]}>
                {title}
              </Text>
              {resolvedShowClose ? (
                <Pressable
                  onPress={handleClose}
                  hitSlop={8}
                  style={styles.closeButton}
                  accessibilityRole="button"
                  accessibilityLabel="Close sheet"
                >
                  <X size={20} color={colors.text} />
                </Pressable>
              ) : (
                <View style={styles.closeButtonPlaceholder} />
              )}
            </View>
          ) : null}

          <View style={styles.body}>{children}</View>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  host: {
    flex: 1,
  },
  hostBottom: {
    justifyContent: 'flex-end',
  },
  hostTop: {
    justifyContent: 'flex-start',
  },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10, 10, 10, 0.30)',
  },
  // Portal panel carries MOBILE_CONTENT_WIDTH_STYLE (SB2-portal).
  sheet: {
    borderRadius: theme.shapes.sheet,
    borderTopWidth: 2,
    paddingTop: 14,
    paddingHorizontal: 20,
    paddingBottom: 22,
    ...MOBILE_CONTENT_WIDTH_STYLE,
  },
  sheetBottom: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    maxHeight: '85%',
  },
  sheetTop: {
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    maxHeight: '85%',
  },
  handleBar: {
    width: 40,
    height: 2,
    borderRadius: 0,
    marginBottom: 12,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 12,
  },
  headerTitle: {
    ...theme.typography.mobileTitle,
    flex: 1,
  },
  closeButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonPlaceholder: {
    width: 44,
    height: 44,
  },
  body: {
    width: '100%',
  },
});

export default MobileSheet;
