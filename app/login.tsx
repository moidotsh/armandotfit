// app/login.tsx
// Email + password sign-in. Wires AuthService.signIn via useAuth.
// On success, the central AuthGuard in app/_layout.tsx routes to
// home — no per-screen redirect effect needed.
//
// THE GATE, WELCOME SIDE (the timetable redesign, run d11): the
// statement greets ("Welcome back." at the hero rank) with one line
// under it; the MODE TOGGLE is the kit's ruled segment — "Sign in |
// Create account" — one tap to registration for the new lifter, no
// dead end for the returning one (guests funneled here by the logging
// gates flip straight over); the fields write on the kit's rule
// fields under label-caps labels, focus and error exactly as the
// field does them (the rule turns red, the message prints in red
// under its field); "Forgot password?" is a link in underlined ink
// at the right under the password field (a link is ink — red is live
// only); "Continue as guest" is a sentence-case row with its chevron;
// and the verb is the page's one plate, full width. The masthead
// folio is the front page's brand line; no nameplate rule.

import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight, Dumbbell } from '@tamagui/lucide-icons-2';
import {
  MobileAtmosphere,
  MobileInput,
  MobilePrimaryButton,
  SegmentedControl,
} from '../components/MobilePremium';
import { useAuth, useAppTheme } from '../context';
import { navigateToForgotPassword, replaceWithHome, replaceWithRegister } from '../navigation';
import {
  MOBILE_CONTENT_WIDTH_STYLE,
  SCREEN_BODY_STYLE,
  INTERVAL,
  theme,
  PRESS_DIP,
} from '../constants';

export default function LoginScreen() {
  const { signIn } = useAuth();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    setError(null);
    setSubmitting(true);
    const result = await signIn(email.trim(), password);
    setSubmitting(false);
    if (!result.success) {
      setError(result.error ?? 'Sign-in failed.');
    }
    // On success, the central AuthGuard in _layout.tsx redirects home.
  };

  return (
    <SafeAreaView style={[styles.shell, { backgroundColor: colors.backgroundDeep }]} edges={['top', 'bottom']}>
      <MobileAtmosphere surface="auth" />
      {/* The masthead folio — the same brand line as the front page. */}
      <View style={[styles.brandBlock, { paddingTop: insets.top + 16 }]}>
        <View style={styles.brandRow}>
          <Dumbbell size={16} color={colors.text} />
          <Text style={[styles.wordmark, { color: colors.text }]}>
            ARMANDOTFIT
          </Text>
        </View>
      </View>
      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        testID="login-scroll"
      >
        {/* THE STATEMENT — the greeting; the verb carries the action. */}
        <Text style={[styles.statement, { color: colors.text }]}>
          Welcome back.
        </Text>
        <Text style={[styles.fact, { color: colors.textMuted }]}>
          Every set is where you left it.
        </Text>

        {/* THE MODE TOGGLE — the kit's ruled segment: registration one
            tap away; existing users never hunt for their door. */}
        <View style={styles.toggleBlock}>
          <SegmentedControl<string>
            variant="selection"
            segments={[
              { value: 'login', label: 'Sign in' },
              { value: 'register', label: 'Create account' },
            ]}
            value="login"
            onChange={(v) => {
              if (v === 'register') replaceWithRegister();
            }}
            accessibilityLabel="Sign in or create account"
            testID="auth-mode-toggle"
            style={styles.segment}
          />
        </View>

        {/* THE FIELDS — the kit's rule fields under label-caps labels.
            The field prints its own label in ink, so it goes bare
            (`label=""`) and the page prints the muted label above it;
            on web the empty label row collapses and the field's own
            gap is the whole distance. A failed sign-in is the
            password field's error: red rule, red message under it. */}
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
            placeholder="••••••••"
            secureTextEntry
            autoComplete="current-password"
            error={error ?? undefined}
            style={styles.fieldFlush}
          />
          <Pressable
            onPress={navigateToForgotPassword}
            accessibilityRole="link"
            accessibilityLabel="Forgot password"
            style={styles.linkBox}
          >
            <Text style={[styles.link, { color: colors.text }]}>
              Forgot password?
            </Text>
          </Pressable>
        </View>

        {/* The guest's door — the app browses open; leave the gate and
            go home without an account (the logging gates will be here
            when the lifting gets serious). */}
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
      </ScrollView>
      {/* THE VERB — the page's one plate, full width, bare on the
          ground (no footer plate: a plate in a plate reads as a
          container in a container; the SafeAreaView's bottom edge is
          the dock). */}
      <View style={styles.verbDock}>
        <MobilePrimaryButton
          onPress={handleSubmit}
          loading={submitting}
          disabled={!email || !password}
          style={styles.plate}
        >
          Sign in
        </MobilePrimaryButton>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  shell: {
    flex: 1,
  },
  brandBlock: {
    ...MOBILE_CONTENT_WIDTH_STYLE,
    paddingHorizontal: 20,
    // The folio keeps its distance from the statement's halo.
    paddingBottom: 12,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
  },
  wordmark: {
    ...theme.typography.mobileEyebrow,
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
  fact: {
    ...INTERVAL.fact,
    marginBottom: 8,
  },
  toggleBlock: {
    ...INTERVAL.block,
  },
  // The kit's segment at the timetable's control measure: 44 tall.
  segment: {
    height: 44,
  },
  block: {
    ...INTERVAL.block,
  },
  // A field's label — label caps in the muted ink; the bare field's
  // own gap is the distance to the rule.
  fieldLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  // The last field of a block gives its margin back: the link row
  // follows directly under the rule.
  fieldFlush: {
    marginBottom: 0,
  },
  linkBox: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-end',
  },
  link: {
    ...theme.typography.mobileLedger,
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
