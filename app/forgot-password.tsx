// app/forgot-password.tsx
// Password reset request. Supabase sends a reset link; nothing else
// happens on-device until the user clicks it from their inbox.
//
// THE GATE, RESET SIDE (THE TIMETABLE, run d15): matches app/login.tsx
// — "Reset." at the hero rank (mobileHero), the kit's bare rule field
// under an uppercase muted "Email" label (errors turn the rule red and
// print in brandText under the field), "Back to sign in" underlined in
// primary ink, and one full-width plate ("Send reset link") bare on the
// ground.

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from '@tamagui/lucide-icons-2';
import {
  MobileAtmosphere,
  MobileInput,
  MobilePrimaryButton,
} from '../components/MobilePremium';
import { useAuth, useAppTheme } from '../context';
import { replaceWithLogin, safeGoBack } from '../navigation';
import {
  MOBILE_CONTENT_WIDTH_STYLE,
  SCREEN_BODY_STYLE,
  INTERVAL,
  theme,
  PRESS_DIP,
} from '../constants';

export default function ForgotPasswordScreen() {
  const { resetPassword } = useAuth();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async () => {
    setError(null);
    setSubmitting(true);
    const result = await resetPassword(email.trim());
    setSubmitting(false);
    if (!result.success) {
      setError(result.error ?? 'Reset failed.');
      return;
    }
    setSent(true);
  };

  return (
    <SafeAreaView style={[styles.shell, { backgroundColor: colors.backgroundDeep }]} edges={['top', 'bottom']}>
      <MobileAtmosphere surface="auth" />
      <View style={[styles.backBlock, { paddingTop: insets.top + 8 }]}>
        <Pressable
          onPress={safeGoBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [styles.backCta, pressed ? { opacity: PRESS_DIP } : null]}
          testID="auth-back"
        >
          <ChevronLeft size={26} color={colors.text} />
        </Pressable>
      </View>
      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        testID="forgot-scroll"
      >
        {/* THE STATEMENT — the action sentence. */}
        <Text style={[styles.statement, { color: colors.text }]}>
          Reset.
        </Text>

        {/* THE FIELD — the kit's bare rule field under a muted label-caps
            heading, matching app/login.tsx. Errors turn the rule red and
            print in colors.brandText directly under the field. */}
        <View style={styles.block}>
          {sent ? (
            <>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                Check your inbox
              </Text>
              <View
                style={[
                  styles.confirmRow,
                  { borderTopColor: colors.text, borderBottomColor: colors.border },
                ]}
              >
                <Text style={[styles.confirmBody, { color: colors.textSecondary }]}>
                  {`We sent a password reset link to ${email}. It expires in 60 minutes.`}
                </Text>
              </View>
            </>
          ) : (
            <>
              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Email</Text>
              <MobileInput
                label=""
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                keyboardType="email-address"
                autoComplete="email"
                autoCapitalize="none"
                error={error ?? undefined}
                style={styles.fieldFlush}
              />
            </>
          )}
          <Pressable
            onPress={replaceWithLogin}
            accessibilityRole="link"
            accessibilityLabel="Back to sign in"
            style={({ pressed }) => [styles.linkBox, pressed ? { opacity: PRESS_DIP } : null]}
          >
            <Text style={[styles.link, { color: colors.text }]}>
              Back to sign in
            </Text>
          </Pressable>
        </View>
      </ScrollView>
      {/* THE VERB — the page's one plate, full width, bare on the ground,
          matching app/login.tsx. */}
      {!sent ? (
        <View style={styles.verbDock}>
          <MobilePrimaryButton
            onPress={handleSubmit}
            loading={submitting}
            disabled={!email}
            style={styles.plate}
          >
            Send reset link
          </MobilePrimaryButton>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
  },
  backBlock: {
    ...MOBILE_CONTENT_WIDTH_STYLE,
    alignSelf: 'center',
    paddingHorizontal: 20,
  },
  backCta: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    ...SCREEN_BODY_STYLE,
  },
  bodyContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
  },
  statement: {
    ...theme.typography.mobileHero,
  },
  block: {
    ...INTERVAL.block,
  },
  sectionLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  fieldLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  fieldFlush: {
    marginBottom: 0,
  },
  confirmRow: {
    borderTopWidth: 2,
    borderBottomWidth: 1,
    paddingVertical: 14,
  },
  confirmBody: {
    ...theme.typography.mobileBody,
  },
  linkBox: {
    marginTop: 8,
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  link: {
    ...theme.typography.mobileLedger,
    textDecorationLine: 'underline',
  },
  verbDock: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  plate: {
    height: 56,
    width: '100%',
  },
});
