// components/MobilePremium/MobileDialog.tsx
// Square paper dialog under THE TIMETABLE: 2px ink rule along the top edge,
// mobileTitle heading, and RN Modal portal for viewport-centered overlays (c2-exempt).

import React, { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { X } from '@tamagui/lucide-icons-2';
import { isWeb } from '../../utils';
import { FadeIn, useDialogFocus } from '../premium/shared';
import { MOBILE_DIALOG_WIDTH_STYLE, PRESS_DIP, theme } from '../../constants';
import { useAppTheme } from '../../context';
import { MobilePrimaryButton } from './MobilePrimaryButton';

export interface MobileDialogProps {
  /** Whether the dialog is visible. `open` is the primary prop name. */
  open?: boolean;
  /** Open-change handler. Called with `false` on any close gesture. */
  onOpenChange?: (open: boolean) => void;
  /** Whether the dialog is visible. Alternative alias for `open`. */
  visible?: boolean;
  /** Close handler. Alternative alias — invoked when no `onOpenChange` is supplied. */
  onClose?: () => void;
  /** Dialog header title. */
  title?: string;
  /** Accent color for the primary button (defaults to primary ink; destructive uses red). */
  accentColor?: string;
  /** Dialog body. */
  children: React.ReactNode;
  /** Primary action label. Omit to render a dismiss-only dialog. */
  primaryLabel?: string;
  /** Alternative alias for `primaryLabel`. */
  primaryActionLabel?: string;
  /** Primary action handler. Omit for a dismiss-only dialog. */
  onPrimary?: () => void;
  /** Alternative alias for `onPrimary`. */
  onPrimaryAction?: () => void;
  /** Loading state for the primary action. */
  primaryLoading?: boolean;
  /** Disabled state for the primary action. */
  primaryDisabled?: boolean;
  /** Destructive variant — renders the primary action in error red. */
  destructive?: boolean;
  /** Secondary (Cancel) button label. Default 'Cancel'. */
  secondaryLabel?: string;
  /** Secondary action handler. Omit to default to close. */
  onSecondary?: () => void;
  /** Show the secondary button. Opt-in — default `false`. */
  showSecondary?: boolean;
  /** Close when the backdrop is tapped. Default `true`. */
  closeOnBackdropTap?: boolean;
  /** Show the X dismiss button in the header. Default `true`. */
  showCloseButton?: boolean;
  /** Test ID. */
  testID?: string;
}

export function MobileDialog({
  open,
  onOpenChange,
  visible,
  onClose,
  title,
  accentColor,
  children,
  primaryLabel,
  primaryActionLabel,
  onPrimary,
  onPrimaryAction,
  primaryLoading = false,
  primaryDisabled = false,
  destructive = false,
  secondaryLabel = 'Cancel',
  onSecondary,
  showSecondary,
  closeOnBackdropTap = true,
  showCloseButton = true,
  testID,
}: MobileDialogProps) {
  const { colors } = useAppTheme();
  const primaryAccent = destructive ? colors.brand : (accentColor ?? colors.buttonBackground);

  const resolvedOpen = open ?? visible ?? false;
  const cardRef = useDialogFocus(resolvedOpen);
  const handleClose = () => {
    if (onOpenChange) onOpenChange(false);
    else onClose?.();
  };

  const resolvedPrimaryLabel = primaryLabel ?? primaryActionLabel;
  const resolvedOnPrimary = onPrimary ?? onPrimaryAction;

  // R4b: Escape-to-close on web — paired add/removeEventListener with cleanup.
  useEffect(() => {
    if (!isWeb || !resolvedOpen || !closeOnBackdropTap) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWeb, resolvedOpen, closeOnBackdropTap]);

  if (!resolvedOpen) return null;

  const shouldShowSecondary = showSecondary ?? false;
  const hasFooter = !!resolvedOnPrimary || shouldShowSecondary;
  const headerTitle = title ?? '';

  return (
    <Modal
      testID={testID}
      visible={resolvedOpen}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
      statusBarTranslucent
    >
      <View style={styles.overlay}>
        {closeOnBackdropTap ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="Close dialog"
          />
        ) : (
          <View style={StyleSheet.absoluteFill} />
        )}

        <View pointerEvents="box-none" style={styles.cardLayer}>
          <FadeIn duration={300} y={12} style={styles.cardWrapper}>
            <View
              ref={cardRef as unknown as React.Ref<React.ComponentRef<typeof View>>}
              role="dialog"
              aria-modal
              tabIndex={isWeb ? -1 : undefined}
              style={[
                styles.dialogCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderTopColor: colors.text,
                },
              ]}
            >
              {headerTitle ? (
                <View style={[styles.header, { borderBottomColor: colors.border }]}>
                  <Text
                    style={[styles.headerTitle, { color: colors.text }]}
                    accessibilityRole="header"
                  >
                    {headerTitle}
                  </Text>
                  {showCloseButton ? (
                    <Pressable
                      onPress={handleClose}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Dismiss"
                      style={({ pressed }) => [
                        styles.closeButton,
                        { opacity: pressed ? PRESS_DIP : 1 },
                      ]}
                    >
                      <X size={20} color={colors.text} />
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              <View style={styles.body}>{children}</View>

              {hasFooter ? (
                <View style={styles.footer}>
                  {resolvedOnPrimary ? (
                    <MobilePrimaryButton
                      onPress={resolvedOnPrimary}
                      loading={primaryLoading}
                      disabled={primaryDisabled}
                      accentColor={primaryAccent}
                    >
                      {resolvedPrimaryLabel ?? 'OK'}
                    </MobilePrimaryButton>
                  ) : null}
                  {shouldShowSecondary ? (
                    <MobilePrimaryButton
                      variant="secondary"
                      onPress={onSecondary ?? handleClose}
                      accentColor={colors.text}
                    >
                      {secondaryLabel}
                    </MobilePrimaryButton>
                  ) : null}
                </View>
              ) : null}
            </View>
          </FadeIn>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10, 10, 10, 0.30)',
  },
  cardLayer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  // Portal panel carries MOBILE_DIALOG_WIDTH_STYLE (SB2-portal).
  cardWrapper: {
    ...MOBILE_DIALOG_WIDTH_STYLE,
  },
  dialogCard: {
    width: '100%',
    borderRadius: theme.shapes.sheet,
    borderWidth: 1,
    borderTopWidth: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 14,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    ...theme.typography.mobileTitle,
    flex: 1,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 20,
  },
  footer: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    paddingTop: 0,
    gap: 8,
  },
});

export default MobileDialog;
