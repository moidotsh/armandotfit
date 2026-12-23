// app/partner.tsx
//
// THE INVITE ROUTE (Q2, 2026-12-22) - `/partner?code=<code>`: the
// link inside the QR code, the share and the email. Nobody types a
// code. The route reads it, looks the lifter up (findByPartnerCode,
// Q1) and shows one card in the paper-and-ink grammar: the heading,
// who invited you, one plate (Connect) and a text button (Not now).
//
// SIGNED OUT: the card still says whose invite it is (the lookup is
// public) and Connect is the seam that gates - the logging flows gate
// themselves at their seams (invariant 11), reactive on auth status.
// navigateToLogin PUSHES, so the invite entry stays in the stack with
// its code whole; after sign-in the AuthGuard lands Home and Back
// returns to this card. A bad or unknown code says so in words; a
// refused connect prints the database's words under the button.
//
// HYDRATION (Q4, 2026-12-22): the static export builds partner.html
// ONCE, with no query string, so the prerender is the no-code tree.
// The code reaches the tree only after hydration (useHydrated, the
// workout-detail gate of 984d14b7d): the first client render equals
// the prerender whatever the link carried, and the name, the verb,
// the unknown line and the words take the slot after mount. Before
// that the slot holds one quiet blank line, so nothing wrong flashes.

import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MobilePrimaryButton } from '../components/MobilePremium';
import { BoardShell } from '../components/composed';
import { useAppTheme } from '../context';
import { useHydrated } from '../hooks';
import { navigateToLogin, replaceWithHome, safeGoBack } from '../navigation';
import { useAuthStore } from '../stores';
import { PRESS_DIP, theme } from '../constants';
import { queryKeys } from '../lib/react-query';
import {
  connectPartner,
  findByPartnerCode,
  RepositoryErrorCode,
} from '../utils/supabase/repositories';

export const PARTNER_INVITE_UNKNOWN_LINE = 'This invite does not match a lifter.';

/** The code as one trimmed string (a repeated query param is an array). */
export function readInviteCode(raw: unknown): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value.trim() : '';
}

export default function PartnerInviteScreen() {
  const hydrated = useHydrated();
  const { code: rawCode } = useLocalSearchParams<{ code?: string | string[] }>();
  // The code is held back until hydration so a cold /partner?code=x
  // matches dist/partner.html (built with no query string) on frame 0.
  const code = hydrated ? readInviteCode(rawCode) : '';
  const { colors } = useAppTheme();
  const queryClient = useQueryClient();
  const authStatus = useAuthStore((s) => s.status);
  const [connecting, setConnecting] = useState(false);
  const [connectedName, setConnectedName] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);

  // WHO INVITED YOU - one public read per code.
  const lookupQuery = useQuery({
    queryKey: [...queryKeys.partner.all, 'invite', code],
    queryFn: async () => {
      const r = await findByPartnerCode(code);
      if (!r.success) throw r.error;
      return r.data;
    },
    enabled: code.length > 0,
    staleTime: Infinity,
    retry: false,
  });

  const inviter = lookupQuery.data;
  // The lookup's error is a RepositoryError ({ code, message }); read
  // its code without trusting react-query's Error typing.
  const lookupFailure = lookupQuery.isError
    ? (lookupQuery.error as unknown as { code?: RepositoryErrorCode; message: string })
    : null;
  const unknownInvite =
    code.length === 0 || lookupFailure?.code === RepositoryErrorCode.NOT_FOUND;
  const lookupWords = lookupFailure && !unknownInvite ? lookupFailure.message : null;

  const handleConnect = async () => {
    if (!inviter || connecting) return;
    // THE SEAM - a guest is sent to the gate; the invite stays in the stack.
    if (authStatus === 'unauthenticated') {
      navigateToLogin();
      return;
    }
    setConnecting(true);
    setConnectError(null);
    const r = await connectPartner(code);
    setConnecting(false);
    if (r.success) {
      setConnectedName(r.data.partnerDisplayName || inviter.displayName);
      queryClient.invalidateQueries({ queryKey: queryKeys.partner.all });
    } else {
      setConnectError(r.error?.message ?? 'Connection failed');
    }
  };

  const name = inviter?.displayName?.trim() || 'Your partner';

  return (
    <BoardShell
      surface="instructions"
      onBack={safeGoBack}
      testID="partner-invite-scroll"
      contentContainerStyle={styles.bodyContent}
    >
      {/* THE STATEMENT - the heading. */}
      <Text style={[styles.statement, { color: colors.text }]}>Train together</Text>

      {!hydrated ? (
        // THE SLOT BEFORE MOUNT - the prerender's quiet blank line; the
        // prerender is built with no code, so this is the only tree the
        // static HTML holds (the lookup is not even enabled yet).
        <>
          <Text
            style={[styles.inviteLine, { color: colors.textSecondary }]}
            testID="partner-invite-pending"
          >
            {'\u00A0'}
          </Text>
          <NotNow />
        </>
      ) : connectedName ? (
        <>
          {/* CONNECTED - the receipt of the link. */}
          <Text style={[styles.inviteLine, { color: colors.textSecondary }]} testID="partner-invite-done">
            {`Connected. ${connectedName} can start a session and you will see Train together on Home.`}
          </Text>
          <Pressable
            onPress={replaceWithHome}
            accessibilityRole="button"
            accessibilityLabel="Go to Home"
            style={({ pressed }) => [styles.textButton, pressed ? { opacity: PRESS_DIP } : null]}
            testID="partner-invite-home"
          >
            <Text style={[styles.textButtonWord, { color: colors.text }]}>Go to Home</Text>
          </Pressable>
        </>
      ) : unknownInvite || lookupWords ? (
        <>
          {/* A BAD OR UNKNOWN CODE - said in words, no verb to press. */}
          <Text
            style={[styles.inviteLine, { color: lookupWords ? colors.brandText : colors.textSecondary }]}
            testID={lookupWords ? 'partner-invite-error' : 'partner-invite-name'}
          >
            {lookupWords ?? PARTNER_INVITE_UNKNOWN_LINE}
          </Text>
          <NotNow />
        </>
      ) : (
        <>
          {/* WHO INVITED YOU - nothing prints until the read lands. */}
          {inviter ? (
            <Text style={[styles.inviteLine, { color: colors.textSecondary }]} testID="partner-invite-name">
              {`${name} invited you to log as training partners.`}
            </Text>
          ) : null}

          {/* THE VERB - one plate. */}
          {inviter ? (
            <View style={styles.verbDock}>
              <MobilePrimaryButton
                onPress={handleConnect}
                loading={connecting}
                testID="partner-invite-connect"
                style={styles.plate}
              >
                Connect
              </MobilePrimaryButton>
            </View>
          ) : null}

          {connectError ? (
            <Text style={[styles.error, { color: colors.brandText }]} testID="partner-invite-error">
              {connectError}
            </Text>
          ) : null}

          <NotNow />
        </>
      )}
    </BoardShell>
  );
}

/** Not now - back the way the lifter came, Home when there is no way. */
function NotNow() {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={safeGoBack}
      accessibilityRole="button"
      accessibilityLabel="Not now"
      style={({ pressed }) => [styles.textButton, pressed ? { opacity: PRESS_DIP } : null]}
      testID="partner-invite-cancel"
    >
      <Text style={[styles.textButtonWord, { color: colors.textSecondary }]}>Not now</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bodyContent: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 32,
  },
  statement: {
    ...theme.typography.mobileHero,
  },
  inviteLine: {
    ...theme.typography.mobileBody,
    marginTop: 12,
  },
  verbDock: {
    marginTop: 24,
  },
  plate: {
    height: 56,
    width: '100%',
  },
  // THE TEXT BUTTON - the label style, 44 tall.
  textButton: {
    height: 44,
    minHeight: 44,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    marginTop: 8,
  },
  textButtonWord: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  error: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
    marginTop: 12,
  },
});
