// app/register.tsx
// Email + password registration. Default auth flow — Supabase
// sends a confirmation email; until the user clicks the link, no
// session exists. The AuthProvider fires `session === null` and the
// user stays on this screen with a ruled "Check your inbox" notice.
//
// THE GATE, PITCH SIDE (THE TIMETABLE): the statement promises
// ("Every set, remembered." in mobileHero); the pitch (`register-pitch`)
// opens under a "What you get" label and a 2px ink rule as three
// hairline-ruled rows (label-style caps at the left in textMuted,
// wrapping mobileItemTitle fact at the right); the mode toggle
// (`auth-mode-toggle`) is the kit's ruled segment ("Sign in" /
// "Create account") matching app/login.tsx; the fields write on bare
// rule fields under muted label-style headings (errors turn the rule
// red and print under the field); "Continue as guest" sits in sentence
// case with its chevron; and the verb is the page's one full-width
// plate ("Create account"). `auth-back` holds the top-left return.

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight } from '@tamagui/lucide-icons-2';
import {
  MobileAtmosphere,
  MobileInput,
  MobilePrimaryButton,
  SegmentedControl,
} from '../components/MobilePremium';
import { useAuth, useAppTheme } from '../context';
import { replaceWithHome, replaceWithLogin, safeGoBack } from '../navigation';
import {
  SCREEN_BODY_STYLE,
  MOBILE_CONTENT_WIDTH_STYLE,
  INTERVAL,
  theme,
  PRESS_DIP,
} from '../constants';

/** THE PITCH — the product in three ruled rows. */
const PITCH: ReadonlyArray<{ label: string; fact: string }> = [
  {
    label: 'The program',
    fact: 'Four days a week, the whole body — one-a-day or AM/PM.',
  },
  {
    label: 'The logger',
    fact: 'One field. The set is logged before the chalk settles.',
  },
  {
    label: 'The numbers',
    fact: 'PRs, streaks, and the next plate jump — computed, not guessed.',
  },
];

export default function RegisterScreen() {
  const { signUp } = useAuth();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmationNeeded, setConfirmationNeeded] = useState(false);

  const handleSubmit = async () => {
    setError(null);
    if (password !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setSubmitting(true);
    const result = await signUp(email.trim(), password);
    setSubmitting(false);
    if (!result.success) {
      setError(result.error ?? 'Sign-up failed.');
      return;
    }
    // signUp returns success: true + session: undefined when Supabase
    // requires email confirmation. Route to a "check inbox" state.
    setConfirmationNeeded(true);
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
        testID="register-scroll"
      >
        {/* THE STATEMENT — the promise; the pitch rows carry the rest. */}
        <Text style={[styles.statement, { color: colors.text }]}>
          Every set, remembered.
        </Text>

        {!confirmationNeeded ? (
          <>
            {/* THE PITCH — three hairline-ruled rows under a label and a
                2px ink rule. */}
            <View style={styles.pitchBlock} testID="register-pitch">
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                What you get
              </Text>
              <View style={[styles.pitchTable, { borderTopColor: colors.text }]}>
                {PITCH.map((row) => (
                  <View
                    key={row.label}
                    style={[styles.pitchRow, { borderBottomColor: colors.border }]}
                  >
                    <Text style={[styles.pitchLabel, { color: colors.textMuted }]}>
                      {row.label}
                    </Text>
                    <Text style={[styles.pitchFact, { color: colors.text }]}>
                      {row.fact}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {/* THE MODE TOGGLE — the kit's ruled segment, matching login. */}
            <View style={styles.toggleBlock}>
              <SegmentedControl<string>
                variant="selection"
                segments={[
                  { value: 'login', label: 'Sign in' },
                  { value: 'register', label: 'Create account' },
                ]}
                value="register"
                onChange={(v) => {
                  if (v === 'login') replaceWithLogin();
                }}
                accessibilityLabel="Sign in or create account"
                testID="auth-mode-toggle"
                style={styles.segment}
              />
            </View>

            {/* THE FIELDS — bare rule fields under muted label-style
                headings, matching app/login.tsx. */}
            <View style={styles.block}>
              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Email</Text>
              <MobileInput
                label=""
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                keyboardType="email-address"
                autoComplete="email"
                autoCapitalize="none"
              />
              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Password</Text>
              <MobileInput
                label=""
                value={password}
                onChangeText={setPassword}
                placeholder="At least 8 characters"
                secureTextEntry
                autoComplete="new-password"
              />
              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>
                Confirm password
              </Text>
              <MobileInput
                label=""
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Re-enter password"
                secureTextEntry
                autoComplete="new-password"
                error={error ?? undefined}
                style={styles.fieldFlush}
              />
            </View>

            {/* The guest's door — sentence case with its chevron, matching login. */}
            <Pressable
              onPress={replaceWithHome}
              accessibilityRole="link"
              accessibilityLabel="Continue as guest"
              style={({ pressed }) => [styles.guestBox, pressed ? { opacity: PRESS_DIP } : null]}
              testID="auth-continue-guest"
            >
              <Text style={[styles.guestWord, { color: colors.textSecondary }]}>
                Continue as guest
              </Text>
              <ChevronRight size={16} color={colors.textMuted} />
            </Pressable>
          </>
        ) : (
          <View style={styles.block}>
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
                {`We sent a confirmation link to ${email}. Click it to activate your account.`}
              </Text>
            </View>
            <Pressable
              onPress={replaceWithLogin}
              accessibilityRole="link"
              accessibilityLabel="Sign in"
              style={({ pressed }) => [
                styles.helpLinkBox,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
            >
              <Text style={[styles.helpLink, { color: colors.textSecondary }]}>
                Already confirmed?{' '}
                <Text style={[styles.helpLinkUnderline, { color: colors.text }]}>Sign in</Text>
              </Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
      {/* THE VERB — the page's one plate, full width, bare on the ground. */}
      {!confirmationNeeded ? (
        <View style={styles.verbDock}>
          <MobilePrimaryButton
            onPress={handleSubmit}
            loading={submitting}
            disabled={!email || !password || !confirmPassword}
            style={styles.plate}
          >
            Create account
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
  // The chevron rides the mobile column (20px gutter, centered).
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
    textWrap: 'balance',
  } as unknown as TextStyle,
  sectionLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  pitchBlock: {
    ...INTERVAL.block,
  },
  pitchTable: {
    borderTopWidth: 2,
  },
  pitchRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 12,
    minHeight: 56,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  pitchLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    width: 96,
    flexShrink: 0,
  },
  pitchFact: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
    minWidth: 0,
  },
  toggleBlock: {
    ...INTERVAL.block,
  },
  segment: {
    height: 44,
  },
  block: {
    ...INTERVAL.block,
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
  helpLinkBox: {
    marginTop: 12,
    minHeight: 44,
    justifyContent: 'center',
  },
  helpLink: {
    ...theme.typography.mobileBody,
  },
  helpLinkUnderline: {
    textDecorationLine: 'underline',
  },
  guestBox: {
    ...INTERVAL.block,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
  },
  guestWord: {
    ...theme.typography.mobileEyebrow,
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
