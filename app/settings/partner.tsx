// app/settings/partner.tsx
// SETTINGS SECTIONS (Q7): the Training partner row's screen. The couples
// link. The invite is a link with the code inside it, shown as a QR
// code over two text buttons (share, email) and sendable as a link. The
// code sits under the QR with Copy code (owner, 2026-12-28): on iOS the
// camera opens Safari, never the PWA, so the typed code is how a PWA
// user connects. Linked: the partner's line and a text button, and the invite block
// says the link is for a relink (the QR still shows). A failed connect
// prints under the field (red on paper), never a toast - the message
// belongs to the line that caused it. Today's content, moved unrestyled.
// Q26: the status block (testID settings-partner-status) prints what this
// phone already holds about both sessions - the draft's server session,
// the auth store, the partner context - so the coordinator gets the facts
// from the phone. Plain text, no new data paths.
// THE READS (owner, 2026-12-28): the status block also names her session
// (its id's last 6), her plan's size, her logged lifts and both phones'
// builds, and under it the Reads list prints the last twenty reads of
// her session - when, and what each returned.

import React, { useMemo, useState } from 'react';
import { Linking, Pressable, Share, Text, View } from 'react-native';
import { setStringAsync } from 'expo-clipboard';
import { MobileInput } from '../../components/MobilePremium';
import {
  PartnerInviteQr,
  SettingsBoardShell,
  formatMonthDay,
  settingsStyles,
} from '../../components/composed';
import { useAppTheme } from '../../context';
import { PRESS_DIP, theme } from '../../constants';
import { readFacts, usePartnerSession, type PartnerReadEntry } from '../../hooks';
import { useAuthStore, useWorkoutStore } from '../../stores';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/react-query';
import {
  getMyPartnerCode,
  getPartner,
  connectPartner,
  disconnectPartner,
} from '../../utils/supabase/repositories';
import {
  buildPartnerInviteMailto,
  buildPartnerInviteUrl,
  getPartnerInviteOrigin,
  isWeb,
  PARTNER_INVITE_SHARE_TITLE,
} from '../../utils';

/** `09:12` in the phone's local time (`09:12:33` with seconds); '' for a
 *  missing or bad date. */
export function formatClock(iso: string | null | undefined, seconds = false): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
    hourCycle: 'h23',
  });
}

/** Q26: the status lines, from what the phone holds. Her session line
 *  names the id's last 6 characters, her plan (or its absence) and her
 *  logged lifts; the build line compares both phones' builds - equal
 *  match, different means one is older, absent is not read yet. */
export function partnerStatusLines(input: {
  userId: string | null;
  draft: { serverSessionId?: string | null } | null;
  /** The store's sessionStartedAt (the timer's clock; null after a save). */
  sessionStartedAt: string | null;
  partnerName: string | null;
  running: boolean;
  startedAt: string | null;
  lastError: string | null;
  lastReadAt: string | null;
  /** Her session as the last read left it (`readFacts`). */
  sessionId: string | null;
  planStations: number | null;
  lifts: number | null;
  /** My build, and the build that published her live draft. */
  myBuild: string | null;
  partnerBuild: string | null;
}): string[] {
  const {
    userId,
    draft,
    sessionStartedAt,
    partnerName,
    running,
    startedAt,
    lastError,
    lastReadAt,
    sessionId,
    planStations,
    lifts,
    myBuild,
    partnerBuild,
  } = input;
  const name = partnerName ?? 'Partner';
  const myClock = formatClock(sessionStartedAt);
  const mine = !draft?.serverSessionId
    ? 'not on the server'
    : myClock
      ? `started ${myClock} on the server`
      : 'started on the server';
  const theirs = running
    ? `running since ${formatClock(startedAt)}`
    : lastError
      ? `read failed: ${lastError}`
      : 'not started';
  const plan = planStations === null ? 'plan missing' : `plan ${planStations} stations`;
  const logged = lifts === null ? 'lifts not read yet' : `${lifts} lifts logged`;
  const build =
    partnerBuild === null
      ? 'Build not read yet'
      : myBuild === null
        ? `${name}'s build ${partnerBuild}; yours not read yet`
        : partnerBuild === myBuild
          ? `Builds match (${myBuild})`
          : `${name}'s build ${partnerBuild} is older or newer than yours ${myBuild}`;
  const lastRead = formatClock(lastReadAt);
  return [
    `Your session: ${mine}`,
    `Signed in: ${userId ? `yes, ${userId.slice(0, 8)}` : 'not yet'}`,
    `${name}'s session: ${theirs}`,
    ...(sessionId ? [`${name}'s session ${sessionId.slice(-6)}: ${plan}, ${logged}`] : []),
    build,
    `Link: ${partnerName ? 'linked' : 'not linked'} · Last read: ${lastRead || 'never'}`,
  ];
}

/** One read as the Reads list prints it: `09:12:33 ok d4e5f6 plan 4 lifts 3`,
 *  or `09:12:33 failed offline`. */
export function readLine(entry: PartnerReadEntry): string {
  const clock = formatClock(entry.at, true);
  if (!entry.ok) return `${clock} failed ${entry.error ?? 'Read failed'}`;
  return `${clock} ok ${entry.sessionId ? entry.sessionId.slice(-6) : 'none'} plan ${entry.planStations ?? 'missing'} lifts ${entry.lifts ?? 'not read yet'}`;
}

export default function PartnerSettingsScreen() {
  const { colors } = useAppTheme();
  const userId = useAuthStore((s) => s.userId);
  const draft = useWorkoutStore((s) => s.draft);
  const sessionStartedAt = useWorkoutStore((s) => s.sessionStartedAt);
  const partner = usePartnerSession();
  const queryClient = useQueryClient();
  const [partnerCode, setPartnerCode] = useState('');
  const [partnerConnecting, setPartnerConnecting] = useState(false);
  const [partnerMessage, setPartnerMessage] = useState<string | null>(null);
  const [inviteNote, setInviteNote] = useState<string | null>(null);
  const myCodeQuery = useQuery({
    queryKey: queryKeys.partner.myCode(),
    queryFn: async () => {
      const r = await getMyPartnerCode();
      if (!r.success) throw r.error;
      return r.data;
    },
    staleTime: Infinity,
  });
  const partnerQuery = useQuery({
    queryKey: queryKeys.partner.current(),
    queryFn: async () => {
      const r = await getPartner();
      if (!r.success) throw r.error;
      return r.data;
    },
  });
  const handleConnectPartner = async () => {
    if (!partnerCode.trim() || partnerConnecting) return;
    setPartnerConnecting(true);
    const r = await connectPartner(partnerCode);
    setPartnerConnecting(false);
    if (r.success) {
      setPartnerCode('');
      setPartnerMessage(null);
      queryClient.invalidateQueries({ queryKey: queryKeys.partner.all });
    } else {
      setPartnerMessage(r.error?.message ?? 'Connection failed');
    }
  };
  const handleDisconnectPartner = async () => {
    const r = await disconnectPartner();
    if (r.success) {
      queryClient.invalidateQueries({ queryKey: queryKeys.partner.all });
    }
  };

  // THE INVITE LINK - `<origin>/partner?code=<my code>`, the page's own
  // origin on the web. One note line under the buttons speaks the
  // outcome in words (the native share sheet and the mail app speak for
  // themselves).
  const inviteUrl = useMemo(
    () => (myCodeQuery.data ? buildPartnerInviteUrl(myCodeQuery.data, getPartnerInviteOrigin()) : ''),
    [myCodeQuery.data],
  );
  /** The one clipboard path: navigator.clipboard, else expo-clipboard. */
  const copyToClipboard = async (text: string) => {
    const nav = navigator as Navigator & { clipboard?: { writeText(t: string): Promise<void> } };
    if (nav.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
    } else {
      await setStringAsync(text);
    }
  };
  const handleShareInvite = async () => {
    if (!inviteUrl) return;
    setInviteNote(null);
    if (!isWeb) {
      await Share.share({ url: inviteUrl });
      return;
    }
    const nav = navigator as Navigator & {
      share?: (data: { title: string; url: string }) => Promise<void>;
    };
    if (typeof nav.share === 'function') {
      await nav.share({ title: PARTNER_INVITE_SHARE_TITLE, url: inviteUrl });
      return;
    }
    // No share sheet: the clipboard, then the words.
    await copyToClipboard(inviteUrl);
    setInviteNote('Link copied');
  };
  const handleCopyCode = async () => {
    if (!myCodeQuery.data) return;
    await copyToClipboard(myCodeQuery.data);
    setInviteNote('Code copied');
  };
  const handleEmailInvite = () => {
    if (!inviteUrl) return;
    setInviteNote(null);
    void Linking.openURL(buildPartnerInviteMailto(inviteUrl));
  };

  const connectDisabled = partnerConnecting || !partnerCode.trim();

  return (
    <SettingsBoardShell title="Training partner" testID="settings-partner-scroll">
      <View style={settingsStyles.block}>
        {partnerQuery.data ? (
          <View style={[settingsStyles.ruledRow, { borderBottomColor: colors.border }]}>
            <Text style={[settingsStyles.rowText, { color: colors.text }]}>
              {partnerQuery.data.partnerDisplayName || 'Connected'}
            </Text>
            <Text style={[settingsStyles.note, { color: colors.textSecondary }]}>
              Linked since {formatMonthDay(partnerQuery.data.connectedAt)}
            </Text>
            <Pressable
              onPress={handleDisconnectPartner}
              accessibilityRole="button"
              accessibilityLabel="Disconnect training partner"
              style={({ pressed }) => [
                settingsStyles.textButton,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID="partner-disconnect"
            >
              <Text style={[settingsStyles.textButtonWord, { color: colors.text }]}>
                Disconnect
              </Text>
            </Pressable>
          </View>
        ) : null}
        <View testID="settings-partner-status">
          {partnerStatusLines({
            userId,
            draft,
            sessionStartedAt,
            partnerName: partner.name,
            running: partner.running,
            startedAt: partner.session?.startedAt ?? null,
            lastError: partner.lastError,
            lastReadAt: partner.lastReadAt,
            ...readFacts(partner.session),
            myBuild: partner.myBuild,
            partnerBuild: partner.partnerBuild,
          }).map((line) => (
            <Text key={line} style={[settingsStyles.note, { color: colors.textSecondary }]}>
              {line}
            </Text>
          ))}
        </View>
        {partner.readsLog.length > 0 ? (
          <View testID="settings-partner-reads">
            <Text style={[settingsStyles.subLabel, { color: colors.textMuted }]}>Reads</Text>
            {[...partner.readsLog].reverse().map((entry, i) => (
              <Text
                key={`${i}:${entry.at}`}
                style={[settingsStyles.note, { color: colors.textMuted }]}
              >
                {readLine(entry)}
              </Text>
            ))}
          </View>
        ) : null}
        {inviteUrl ? (
          <View style={settingsStyles.inviteBlock} testID="settings-partner-invite">
            <Text style={[settingsStyles.subLabel, { color: colors.textMuted }]}>Your invite</Text>
            <PartnerInviteQr url={inviteUrl} testID="settings-partner-qr" />
            <View style={[settingsStyles.inviteRow, { justifyContent: 'space-between' }]}>
              <Text
                selectable
                style={[theme.typography.mobileSubtitle, { color: colors.text }]}
                testID="settings-partner-code"
              >
                {myCodeQuery.data}
              </Text>
              <Pressable
                onPress={handleCopyCode}
                accessibilityRole="button"
                accessibilityLabel="Copy code"
                style={({ pressed }) => [
                  settingsStyles.textButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="settings-partner-copy-code"
              >
                <Text style={[settingsStyles.textButtonWord, { color: colors.text }]}>Copy code</Text>
              </Pressable>
            </View>
            <Text style={[settingsStyles.note, { color: colors.textSecondary }]} testID="settings-partner-code-lead">
              Your code. Read it to them, or they type it on their phone.
            </Text>
            <View style={settingsStyles.inviteRow}>
              <Pressable
                onPress={handleShareInvite}
                accessibilityRole="button"
                accessibilityLabel="Share the link"
                style={({ pressed }) => [
                  settingsStyles.textButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="settings-partner-share"
              >
                <Text style={[settingsStyles.textButtonWord, { color: colors.text }]}>
                  Share the link
                </Text>
              </Pressable>
              <Pressable
                onPress={handleEmailInvite}
                accessibilityRole="button"
                accessibilityLabel="Send by email"
                style={({ pressed }) => [
                  settingsStyles.textButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="settings-partner-email"
              >
                <Text style={[settingsStyles.textButtonWord, { color: colors.text }]}>
                  Send by email
                </Text>
              </Pressable>
            </View>
            {inviteNote ? (
              <Text style={[settingsStyles.note, { color: colors.textSecondary }]} testID="settings-partner-note">
                {inviteNote}
              </Text>
            ) : null}
            <Text style={[settingsStyles.note, { color: colors.textSecondary }]}>
              {partnerQuery.data
                ? 'You are linked. Share the link only to relink.'
                : 'They scan it on their phone, you send the link, or you tell them the code.'}
            </Text>
          </View>
        ) : null}
        {partnerQuery.data ? null : (
          <View>
            <Text style={[settingsStyles.subLabel, { color: colors.textMuted }]}>Or enter a code</Text>
            <View style={settingsStyles.fieldLine}>
              <MobileInput
                label=""
                value={partnerCode}
                onChangeText={(text) => {
                  setPartnerCode(text);
                  if (partnerMessage) setPartnerMessage(null);
                }}
                placeholder="Their partner code"
                autoCapitalize="none"
                autoCorrect={false}
                style={[settingsStyles.bareField, settingsStyles.fieldFlush, settingsStyles.fieldGrow]}
                testID="partner-code-input"
              />
              <Pressable
                onPress={handleConnectPartner}
                accessibilityRole="button"
                accessibilityLabel="Connect training partner"
                disabled={connectDisabled}
                style={({ pressed }) => [
                  settingsStyles.textButton,
                  settingsStyles.lineButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="partner-connect"
              >
                <Text
                  style={[
                    settingsStyles.textButtonWord,
                    { color: connectDisabled ? colors.textMuted : colors.text },
                  ]}
                >
                  {partnerConnecting ? 'Connecting…' : 'Connect'}
                </Text>
              </Pressable>
            </View>
            {partnerMessage ? (
              <Text style={[settingsStyles.fieldError, { color: colors.brandText }]}>
                {partnerMessage}
              </Text>
            ) : null}
            <Text style={[settingsStyles.note, { color: colors.textSecondary }]} testID="settings-partner-code-hint">
              The code is under their invite on their phone.
            </Text>
          </View>
        )}
      </View>
    </SettingsBoardShell>
  );
}
