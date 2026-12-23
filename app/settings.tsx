// app/settings.tsx
// THE PANEL — the interval's colophon (docs/architecture/
// interval-thesis.md §8): "This is how it's set." No nameplate, no
// email kicker, no info panel, no section chrome.
//
// THE TIMETABLE SETTINGS (the redesign, run d11): the current theme
// IS the statement (the plain word "Light", "Dark" or "Auto" at the
// hero rank, restating with every pick). Every choice is a ruled
// segment — theme, deload week, program, units — or a framed cell
// (the rest-day initials): 44 tall, a 1px frame and dividers, the
// chosen cell a red field. Every section opens with its label in
// label caps, muted, 24 above; every field writes on the kit's rule
// field (a text button beside it in the label style, ink); a message
// or an error prints in red under its field. Lists are ruled rows 56
// tall (body weight, the furniture, your setups); install/version
// ride as single ruled rows; the setup sheet is the kit's square
// sheet (rename on a rule, merge as ruled rows, the confirm a
// plate); and "Sign out" is the page's one verb, a full-width plate.
// Stored values, handlers, testIDs and routes are untouched.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { X } from '@tamagui/lucide-icons-2';
import { setStringAsync } from 'expo-clipboard';
import {
  MobileInput,
  MobilePrimaryButton,
} from '../components/MobilePremium';
import {
  BoardShell,
  PartnerInviteQr,
  RegisterLine,
  SetupRelabelResultLine,
  SetupRelabelSheet,
  formatMergeSentence,
  formatUndoSuccessText,
  type SetupLoadBasisOutcome,
  type SetupRelabelOutcome,
  type SetupRelabelRestoredEvent,
  type SetupSentencePart,
} from '../components/composed';
import { useAuth, useAppTheme, type ColorSchemePreference } from '../context';
import { navigateToPremiumShowcase, replaceWithLogin, safeGoBack } from '../navigation';
import { useProfile, useUpdateProfile, usePwaPrompt, useSessionHistory } from '../hooks';
import {
  restoreHoldersLoadBasis,
  restoreMovedHolders,
  syncHoldersWithLoadBasis,
  syncHoldersWithRelabel,
  useAuthStore,
  useDeloadStore,
  useSplitPreferenceStore,
  type HolderLoadBasisSnapshot,
  type MovedHolders,
} from '../stores';
import {
  DAY_OF_WEEK_LABELS,
  theme,
  PRESS_DIP,
  PRESS_DIP_PLATE,
} from '../constants';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/react-query';
import { useToast } from '../context';
import {
  getMyPartnerCode,
  getPartner,
  connectPartner,
  disconnectPartner,
  logWeight,
  getWeightHistory,
  deleteWeight,
} from '../utils/supabase/repositories';
import {
  COPY_MULTIPLY,
  deriveSetupList,
  resolveEachSide,
  sideWord,
  type LoadBasis,
  type PlanSession,
  type SetupSummary,
} from '../services';
import { SYSTEM_EXERCISES } from '../shared/exercises';
import { logger } from '../utils/logger';
import {
  buildPartnerInviteMailto,
  buildPartnerInviteUrl,
  getPartnerInviteOrigin,
  isWeb,
  joinFacts,
  PARTNER_INVITE_SHARE_TITLE,
  roundDisplayWeight,
  toDisplayWeight,
} from '../utils';
import type { WeightUnit } from '../shared/types';

const MS_PER_DAY = 86_400_000;

/** Catalog identity joins by NAME (lowercased) - the data-spine rule. Run
 *  20b: the side word of a setup row reads the catalog as it is. */
const CATALOG_BY_NAME = new Map(
  SYSTEM_EXERCISES.map((e) => [e.name.toLowerCase(), e] as const),
);

export const SETTINGS_PLAIN_SETUP_LABEL = 'Plain setup';

export interface SettingsSetupRow {
  key: string;
  exerciseName: string;
  label: string | null;
  displayLabel: string;
  basis: LoadBasis;
  basisCaption: string | null;
  lastWeightKg: number | null;
  /** Run 20b - the setup's stored sides fact (its latest row's), null when none. */
  eachSide: boolean | null;
  weightReps: string | null;
  recency: string;
  metaLine: string;
  lastAt: string;
  instanceCount: number;
}

export interface SettingsSetupGroup {
  exerciseName: string;
  setups: SettingsSetupRow[];
}

export interface SettingsMergeTarget {
  key: string;
  label: string | null;
  displayLabel: string;
}

export function formatSettingsSetupLabel(label: string | null): string {
  return label ?? SETTINGS_PLAIN_SETUP_LABEL;
}

function formatSettingsRecency(isoDate: string, nowMs: number): string {
  const sessionDate = new Date(isoDate);
  const nowDate = new Date(nowMs);
  if (Number.isNaN(sessionDate.getTime()) || Number.isNaN(nowDate.getTime())) {
    return 'TODAY';
  }
  const sessionLocalDay = Date.UTC(
    sessionDate.getFullYear(),
    sessionDate.getMonth(),
    sessionDate.getDate(),
  );
  const nowLocalDay = Date.UTC(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  );
  const days = Math.max(0, Math.round((nowLocalDay - sessionLocalDay) / MS_PER_DAY));
  if (days === 0) return 'TODAY';
  if (days === 1) return '1D AGO';
  return `${days}D AGO`;
}

/** Pure formatter for one row in Settings' "YOUR SETUPS" list (D2). */
export function formatSettingsSetupRow(
  exerciseName: string,
  summary: SetupSummary,
  unit: WeightUnit,
  nowMs: number,
): SettingsSetupRow {
  const displayLabel = formatSettingsSetupLabel(summary.label);
  // run 20b - a per-hand setup that is each-side (its latest row's stored
  // fact, else the lift's default) names the side after `per hand`:
  // `30×10 lb per hand, each leg`, `lb per hand, each leg`.
  const catalogEntry = CATALOG_BY_NAME.get(exerciseName.trim().toLowerCase());
  const sideWords =
    summary.basis === 'per-side' && resolveEachSide(summary.eachSide ?? null, catalogEntry)
      ? `, ${sideWord(catalogEntry ?? { slug: '' })}`
      : '';
  const basisCaption = summary.basis === 'per-side' ? `${unit} per hand${sideWords}` : null;
  const weightReps =
    summary.lastWeightKg != null && summary.lastReps > 0
      ? `${roundDisplayWeight(toDisplayWeight(summary.lastWeightKg, unit))}${COPY_MULTIPLY}${summary.lastReps} ${unit}`
      : null;
  const loadText =
    weightReps != null
      ? summary.basis === 'per-side'
        ? `${weightReps} per hand${sideWords}`
        : weightReps
      : null;
  const recency = formatSettingsRecency(summary.lastAt, nowMs);
  const metaLine = joinFacts([loadText, recency]);

  return {
    key: summary.key,
    exerciseName,
    label: summary.label,
    displayLabel,
    basis: summary.basis,
    basisCaption,
    lastWeightKg: summary.lastWeightKg,
    eachSide: summary.eachSide ?? null,
    weightReps,
    recency,
    metaLine,
    lastAt: summary.lastAt,
    instanceCount: summary.instanceCount,
  };
}

/**
 * Pure grouping helper for Settings' "YOUR SETUPS" section (D2).
 * Uses `deriveSetupList` over the cached session history, omits movements
 * with no logged history or with only a single plain setup, and orders
 * movement groups by most recently used first (alphabetical tie-break).
 */
export function deriveSettingsSetupGroups(
  sessions: ReadonlyArray<PlanSession>,
  unit: WeightUnit,
  nowMs = Date.now(),
): SettingsSetupGroup[] {
  const movements = new Map<string, { name: string; latestMs: number }>();
  for (const session of sessions) {
    const ms = Date.parse(session.startedAt);
    const ts = Number.isFinite(ms) ? ms : 0;
    for (const row of session.exercises) {
      const trimmed = row.exerciseName.trim();
      if (trimmed.length === 0) continue;
      const key = trimmed.toLowerCase();
      const existing = movements.get(key);
      if (!existing || ts > existing.latestMs) {
        movements.set(key, { name: trimmed, latestMs: ts });
      }
    }
  }

  const groups: Array<{ group: SettingsSetupGroup; latestMs: number }> = [];
  for (const { name } of movements.values()) {
    const summaries = deriveSetupList(sessions, name).filter(
      (item) => item.instanceCount > 0,
    );
    if (summaries.length === 0) continue;
    if (summaries.length === 1 && summaries[0].label === null) continue;

    const rows = summaries.map((summary) =>
      formatSettingsSetupRow(name, summary, unit, nowMs),
    );
    const latestMs = rows.reduce((max, row) => {
      const ms = Date.parse(row.lastAt);
      return Number.isFinite(ms) && ms > max ? ms : max;
    }, 0);
    groups.push({ group: { exerciseName: name, setups: rows }, latestMs });
  }

  groups.sort((a, b) => {
    if (b.latestMs !== a.latestMs) return b.latestMs - a.latestMs;
    return a.group.exerciseName.localeCompare(b.group.exerciseName);
  });

  return groups.map((entry) => entry.group);
}

/** Pure list of merge targets for a selected setup (D4, plain setup included). */
export function deriveSettingsMergeTargets(
  group: SettingsSetupGroup,
  activeRow: SettingsSetupRow,
): SettingsMergeTarget[] {
  const targets: SettingsMergeTarget[] = [];
  let hasPlain = activeRow.label === null;

  for (const setup of group.setups) {
    if (setup.key === activeRow.key) continue;
    if (setup.label === null) hasPlain = true;
    targets.push({
      key: setup.key,
      label: setup.label,
      displayLabel: setup.displayLabel,
    });
  }

  if (!hasPlain) {
    targets.push({
      key: `${group.exerciseName.trim().toLowerCase()}|`,
      label: null,
      displayLabel: SETTINGS_PLAIN_SETUP_LABEL,
    });
  }

  return targets;
}

/** Structured sentence parts stating what a setup merge will do (D4). */
export function formatSettingsMergeSentence(
  oldLabel: string | null,
  targetLabel: string | null,
  liftsWithSets?: number | null,
): SetupSentencePart[] {
  return formatMergeSentence(oldLabel, targetLabel, liftsWithSets);
}

// The theme's plain words. The stored keys stay the context's own:
// `light` is the light theme, `dark` the dark theme, `system` follows
// the device (context/ThemeContext.tsx: ColorSchemePreference). Only
// the printed word changes — the statement above and the segment's
// cells both read this map.
const PREFERENCE_LABELS: Record<ColorSchemePreference, string> = {
  light: 'Light',
  dark: 'Dark',
  system: 'Auto',
};

const PREFERENCE_ORDER: ColorSchemePreference[] = ['light', 'dark', 'system'];

export default function SettingsScreen() {

  // THE GUEST GATE — settings is the account surface (preferences
  // persist per lifter, server-side). Guests land on the gate.
  // Reactive on status — the restore window must not slip past it.
  const authStatus = useAuthStore((s) => s.status);
  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      replaceWithLogin();
    }
  }, [authStatus]);
  const { session, signOut } = useAuth();
  const { preference, setPreference, colors } = useAppTheme();
  const { showToast } = useToast();
  // THE DELOAD WEEK — a persisted UI flag: while on, the Floor's
  // TARGET rests at the Rx low end and the earned-load suggestion is
  // off (the program itself never changes).
  const deload = useDeloadStore((s) => s.active);
  const setDeload = useDeloadStore((s) => s.setActive);
  const pwaPrompt = usePwaPrompt();
  // The showcase route only exists where dev surfaces do — linking it
  // from a production build would land on the stubbed blank route.
  const devSurfaces = process.env.EXPO_PUBLIC_DEV_SURFACES === '1';

  // Rest-days multi-select state. Reads from the profile cache; mutates
  // via the patch-profile mutation, which optimistically updates the
  // cache so the toggle feels instant.
  const profileQuery = useProfile();
  const updateProfile = useUpdateProfile();
  // The profile read gates its own measure: rest-days derive the next
  // set FROM the cached list, so a toggle before the read lands would
  // mutate from [] and clobber the stored preference. Until the read
  // succeeds the measure stays silent (loading asserts nothing).
  const profileReady = profileQuery.isSuccess;
  const restDays = profileQuery.data?.restDays ?? [];

  const handleToggleRestDay = useCallback(
    (id: string) => {
      const dow = Number(id);
      if (!profileReady) return;
      if (!Number.isInteger(dow) || dow < 0 || dow > 6) return;
      const next = restDays.includes(dow)
        ? restDays.filter((d) => d !== dow)
        : [...restDays, dow].sort((a, b) => a - b);
      updateProfile.mutate({ restDays: next }, {
        onError: (err) => {
          logger.warn('mutations', 'rest-day update failed:', err.message);
        },
      });
    },
    [profileReady, restDays, updateProfile],
  );

  const restDayIds = restDays.map(String);

  // THE PROGRAM EDITION — which split the app trains: 'upper' (the
  // original) or 'lower' (the female equivalent). Persisted UI
  // preference; the Floor, home, and the selector all follow.
  const programEdition = useSplitPreferenceStore((s) => s.edition);
  const setSplitPreference = useSplitPreferenceStore((s) => s.setPreference);

  // THE WEIGHT UNIT — the display conversion preference (kg storage
  // throughout; utils/weight.ts owns the arithmetic).
  const weightUnit = profileQuery.data?.weightUnit ?? 'kg';

  // BODY WEIGHT — the weigh-in log. One entry per weigh-in; the
  // trend derives at read (latest vs. a week ago).
  const [weightInput, setWeightInput] = useState('');
  const [loggingWeight, setLoggingWeight] = useState(false);
  const weightHistoryQuery = useQuery({
    queryKey: queryKeys.bodyWeight.history(),
    queryFn: async () => {
      const r = await getWeightHistory(30);
      if (!r.success) throw r.error;
      return r.data;
    },
  });
  const handleDeleteWeight = async (id: string) => {
    const r = await deleteWeight(id);
    if (r.success) {
      queryClient.invalidateQueries({ queryKey: queryKeys.bodyWeight.all });
    }
  };

  const handleLogWeight = async () => {
    // THE ONE CONVERSION BOUNDARY (invariant 5): the input reads in
    // DISPLAY units; storage stays kilograms — convert before the write.
    const displayValue = parseFloat(weightInput);
    if (!Number.isFinite(displayValue) || displayValue <= 0 || loggingWeight) return;
    const kg = weightUnit === 'lb' ? displayValue / 2.20462 : displayValue;
    if (kg <= 0 || kg > 500) return;
    setLoggingWeight(true);
    const r = await logWeight(kg);
    setLoggingWeight(false);
    if (r.success) {
      setWeightInput('');
      queryClient.invalidateQueries({ queryKey: queryKeys.bodyWeight.all });
    } else {
      showToast('error', r.error?.message ?? 'Failed to log weight');
    }
  };

  // THE TRAINING PARTNER - the couples link. Nobody types a code
  // (Q2): the invite is a link with the code inside it, shown as a
  // QR code over two text buttons (share, email) and sendable as a
  // link; the typed code stays only as the fallback under it. A
  // failed connect prints under the field (red on paper), never a
  // toast - the message belongs to the line that caused it.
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
  const queryClient = useQueryClient();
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

  // THE INVITE LINK — `<origin>/partner?code=<my code>`, the page's
  // own origin on the web. One note line under the buttons speaks the
  // outcome in words (the native share sheet and the mail app speak
  // for themselves).
  const inviteUrl = useMemo(
    () => (myCodeQuery.data ? buildPartnerInviteUrl(myCodeQuery.data, getPartnerInviteOrigin()) : ''),
    [myCodeQuery.data],
  );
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
    if (nav.clipboard?.writeText) {
      await nav.clipboard.writeText(inviteUrl);
    } else {
      await setStringAsync(inviteUrl);
    }
    setInviteNote('Link copied');
  };
  const handleEmailInvite = () => {
    if (!inviteUrl) return;
    setInviteNote(null);
    void Linking.openURL(buildPartnerInviteMailto(inviteUrl));
  };

  // YOUR SETUPS (D1–D5, Run B): grouped per movement from the cached
  // session history, edited through the shared SetupRelabelSheet with
  // exact DB counts, inline lossless UNDO, and holder write-through (D9).
  const historyQuery = useSessionHistory();
  const setupGroups = useMemo(
    () => deriveSettingsSetupGroups(historyQuery.data ?? [], weightUnit),
    [historyQuery.data, weightUnit],
  );
  const [activeSetup, setActiveSetup] = useState<{
    group: SettingsSetupGroup;
    row: SettingsSetupRow;
  } | null>(null);
  const [lastRelabel, setLastRelabel] = useState<{
    outcome: SetupRelabelOutcome;
    movedHolders: MovedHolders | null;
  } | null>(null);
  const [restoredMessage, setRestoredMessage] = useState<string | null>(null);

  const openSetupSheet = useCallback(
    (group: SettingsSetupGroup, row: SettingsSetupRow) => {
      if (authStatus !== 'authenticated') return;
      setActiveSetup({ group, row });
    },
    [authStatus],
  );

  const closeSetupSheet = useCallback(() => {
    setActiveSetup(null);
  }, []);

  const handleSetupRelabeled = useCallback(
    async (outcome: SetupRelabelOutcome) => {
      const movedHolders: MovedHolders | null =
        outcome.result.changed.length > 0
          ? syncHoldersWithRelabel(
              outcome.exerciseName,
              outcome.oldLabel,
              outcome.targetLabel,
            )
          : null;
      setLastRelabel({ outcome, movedHolders });
      setRestoredMessage(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    },
    [queryClient],
  );

  const handleSetupRestored = useCallback(
    async (event: SetupRelabelRestoredEvent) => {
      const movedHolders =
        lastRelabel?.outcome === event.outcome ? lastRelabel.movedHolders : null;
      if (movedHolders) {
        restoreMovedHolders(movedHolders, event.outcome.oldLabel);
      }
      setLastRelabel(null);
      setRestoredMessage(formatUndoSuccessText(event.displayCount));
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    },
    [lastRelabel, queryClient],
  );

  // LOAD BASIS (d22): the sheet's basis write landed or was undone —
  // the in-flight holders follow it exactly as they follow a relabel,
  // and the same queries re-read (the setups list, history,
  // progression and analytics all live under workouts.all).
  const basisHoldersRef = useRef<HolderLoadBasisSnapshot | null>(null);
  const handleLoadBasisChanged = useCallback(
    async (outcome: SetupLoadBasisOutcome) => {
      basisHoldersRef.current =
        outcome.result.changedRows.length > 0 || outcome.result.changedSets.length > 0
          ? syncHoldersWithLoadBasis(outcome.exerciseName, outcome.setupLabel, outcome.mode)
          : null;
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    },
    [queryClient],
  );

  const handleLoadBasisRestored = useCallback(
    async (_outcome: SetupLoadBasisOutcome) => {
      const moved = basisHoldersRef.current;
      basisHoldersRef.current = null;
      if (moved) restoreHoldersLoadBasis(moved);
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    },
    [queryClient],
  );

  // The Log plate's disabled state — exactly the tile's old rule: a
  // write in flight, or nothing typed.
  const logDisabled = loggingWeight || !weightInput.trim();
  const connectDisabled = partnerConnecting || !partnerCode.trim();

  return (
    <BoardShell
      surface="analytics"
      onBack={safeGoBack}
      testID="colophon-scroll"
      contentContainerStyle={styles.bodyContent}
    >
      {/* THE STATEMENT — how it's set, restating with every pick. */}
      <Text style={[styles.statement, { color: colors.text }]}>
        {PREFERENCE_LABELS[preference]}
      </Text>

      {/* THEME — the statement's own control: the light theme, the
          dark theme, or the device's choice. */}
      <View style={styles.themeBlock}>
        <Segment
          label="Theme"
          value={preference}
          onChange={setPreference}
          cells={PREFERENCE_ORDER.map((pref) => ({
            value: pref,
            label: PREFERENCE_LABELS[pref],
            accessibilityLabel: `Theme ${PREFERENCE_LABELS[pref]}`,
            testID: `theme-tile-${pref}`,
          }))}
        />
      </View>

      {/* THE DELOAD WEEK — one honest toggle; a persisted UI flag.
          While on, the Floor's TARGET rests at the Rx low end and the
          earned-load suggestion is off (the program never changes). */}
      <View style={styles.block}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Deload week</Text>
        <Segment
          label="Deload week"
          value={deload}
          onChange={setDeload}
          cells={([false, true] as const).map((v) => ({
            value: v,
            label: v ? 'On' : 'Off',
            accessibilityLabel: `Deload week ${v ? 'on' : 'off'}`,
            testID: `deload-tile-${v ? 'on' : 'off'}`,
          }))}
        />
      </View>

      {/* THE TRAINING PARTNER - the couples link. One partner at a
          time. THE INVITE (Q2): `Your invite` over the QR of the
          link, two text buttons on one row (share, email), one note
          line under them, then the meta line. Linked: the partner's
          line and a text button, and the invite block says the link
          is for a relink (the QR still shows). The fallback: `Or
          enter a code` with the field and Connect as before; a
          failed connect prints its message under the field. */}
      <View style={styles.block}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Training partner</Text>
        {partnerQuery.data ? (
          <View style={[styles.ruledRow, { borderBottomColor: colors.border }]}>
            <Text style={[styles.rowText, { color: colors.text }]}>
              {partnerQuery.data.partnerDisplayName || 'Connected'}
            </Text>
            <Pressable
              onPress={handleDisconnectPartner}
              accessibilityRole="button"
              accessibilityLabel="Disconnect training partner"
              style={({ pressed }) => [
                styles.textButton,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID="partner-disconnect"
            >
              <Text style={[styles.textButtonWord, { color: colors.text }]}>
                Disconnect
              </Text>
            </Pressable>
          </View>
        ) : null}
        {inviteUrl ? (
          <View style={styles.inviteBlock} testID="settings-partner-invite">
            <Text style={[styles.subLabel, { color: colors.textMuted }]}>Your invite</Text>
            <PartnerInviteQr url={inviteUrl} testID="settings-partner-qr" />
            <View style={styles.inviteRow}>
              <Pressable
                onPress={handleShareInvite}
                accessibilityRole="button"
                accessibilityLabel="Share the link"
                style={({ pressed }) => [
                  styles.textButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="settings-partner-share"
              >
                <Text style={[styles.textButtonWord, { color: colors.text }]}>
                  Share the link
                </Text>
              </Pressable>
              <Pressable
                onPress={handleEmailInvite}
                accessibilityRole="button"
                accessibilityLabel="Send by email"
                style={({ pressed }) => [
                  styles.textButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="settings-partner-email"
              >
                <Text style={[styles.textButtonWord, { color: colors.text }]}>
                  Send by email
                </Text>
              </Pressable>
            </View>
            {inviteNote ? (
              <Text style={[styles.note, { color: colors.textSecondary }]} testID="settings-partner-note">
                {inviteNote}
              </Text>
            ) : null}
            <Text style={[styles.note, { color: colors.textSecondary }]}>
              {partnerQuery.data
                ? 'You are linked. Share the link only to relink.'
                : 'They scan it, or you send the link. No code to type.'}
            </Text>
          </View>
        ) : null}
        {partnerQuery.data ? null : (
          <View>
            <Text style={[styles.subLabel, { color: colors.textMuted }]}>Or enter a code</Text>
            <View style={styles.fieldLine}>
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
                style={[styles.bareField, styles.fieldFlush, styles.fieldGrow]}
                testID="partner-code-input"
              />
              <Pressable
                onPress={handleConnectPartner}
                accessibilityRole="button"
                accessibilityLabel="Connect training partner"
                disabled={connectDisabled}
                style={({ pressed }) => [
                  styles.textButton,
                  styles.lineButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="partner-connect"
              >
                <Text
                  style={[
                    styles.textButtonWord,
                    { color: connectDisabled ? colors.textMuted : colors.text },
                  ]}
                >
                  {partnerConnecting ? 'Connecting…' : 'Connect'}
                </Text>
              </Pressable>
            </View>
            {partnerMessage ? (
              <Text style={[styles.fieldError, { color: colors.brandText }]}>
                {partnerMessage}
              </Text>
            ) : null}
          </View>
        )}
        {myCodeQuery.data ? (
          <Text
            style={[styles.note, styles.noteSpaced, { color: colors.textSecondary }]}
            selectable
            testID="settings-partner-code"
          >
            Your code: {myCodeQuery.data}
          </Text>
        ) : null}
      </View>

      {/* THE PROGRAM EDITION — which split the app trains. */}
      <View style={styles.block}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Program</Text>
        <Segment
          label="Program"
          value={programEdition}
          onChange={(ed) => setSplitPreference({ edition: ed })}
          cells={[
            {
              value: 'upper' as const,
              label: 'Upper focus',
              accessibilityLabel: 'Upper focus program',
              testID: 'edition-tile-upper',
            },
            {
              value: 'lower' as const,
              label: 'Lower focus',
              accessibilityLabel: 'Lower focus program',
              testID: 'edition-tile-lower',
            },
          ]}
        />
      </View>

      {/* BODY WEIGHT — the weigh-in log + recent history. Storage in
          kilograms; display converts via the unit preference below.
          Ruled rows: the date left, the figure and its unit right, the
          delete cross at the row's right edge; the log line under. */}
      <View style={styles.block}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Body weight</Text>
        {weightHistoryQuery.data && weightHistoryQuery.data.length > 0 ? (
          <View style={[styles.register, { borderTopColor: colors.text }]}>
            {weightHistoryQuery.data.slice(0, 5).map((entry) => {
              const recordedAt = new Date(entry.recordedAt);
              return (
                <View
                  key={entry.id}
                  style={[styles.ruledRow, { borderBottomColor: colors.border }]}
                >
                  <Text style={[styles.rowMeta, { color: colors.textSecondary }]}>
                    {recordedAt.toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </Text>
                  <Text style={[styles.rowFigure, { color: colors.text }]}>
                    {weightUnit === 'lb'
                      ? `${Math.round(entry.weightKg * 2.20462)}`
                      : `${entry.weightKg}`}
                    {/* The unit rides inside the figure, a ledger rank
                        lighter than the number it qualifies. */}
                    <Text style={[styles.rowFigureUnit, { color: colors.text }]}>
                      {` ${weightUnit}`}
                    </Text>
                  </Text>
                  <Pressable
                    onPress={() => void handleDeleteWeight(entry.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete weight entry from ${recordedAt.toLocaleDateString()}`}
                    style={({ pressed }) => [
                      styles.iconButton,
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID={`weight-delete-${entry.id}`}
                  >
                    <X size={16} color={colors.textMuted} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}
        <View style={styles.fieldLine}>
          <MobileInput
            label=""
            value={weightInput}
            onChangeText={setWeightInput}
            placeholder={weightUnit === 'lb' ? 'Enter lb' : 'Enter kg'}
            keyboardType="numeric"
            style={[styles.bareField, styles.fieldFlush, styles.fieldGrow]}
            testID="weight-input"
          />
          {/* The Log plate — the kit's ink plate at the row measure
              (44 tall, 96 wide). Composed here, not MobilePrimaryButton:
              the kit's plate takes no accessibility label, and this one
              keeps "Log body weight". */}
          <Pressable
            onPress={() => void handleLogWeight()}
            accessibilityRole="button"
            accessibilityLabel="Log body weight"
            accessibilityState={{ disabled: logDisabled }}
            disabled={logDisabled}
            style={({ pressed }) => [
              styles.logPlate,
              {
                backgroundColor: logDisabled
                  ? colors.buttonBackgroundDisabled
                  : colors.buttonBackground,
              },
              pressed && !logDisabled ? { opacity: PRESS_DIP_PLATE } : null,
            ]}
            testID="weight-log"
          >
            <Text
              style={[
                styles.logPlateWord,
                { color: logDisabled ? colors.text : colors.textOnBrand },
              ]}
            >
              {loggingWeight ? '…' : 'Log'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* THE WEIGHT UNIT — the display conversion (storage stays
          kilograms; every read converts). */}
      <View style={styles.block}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Units</Text>
        <Segment
          label="Units"
          value={weightUnit}
          onChange={(u) => {
            if (u === weightUnit) return;
            updateProfile.mutate({ weightUnit: u }, {
              onError: (err) => {
                logger.warn('mutations', 'weight-unit update failed:', err.message);
              },
            });
          }}
          cells={[
            {
              value: 'kg' as WeightUnit,
              label: 'Kilograms',
              accessibilityLabel: 'Weights in kilograms',
              testID: 'unit-tile-kg',
            },
            {
              value: 'lb' as WeightUnit,
              label: 'Pounds',
              accessibilityLabel: 'Weights in pounds',
              testID: 'unit-tile-lb',
            },
          ]}
        />
      </View>

      {/* Rest days — the seven-cell measure: a rest day is an ink
          field, the others are framed initials. */}
      <View style={styles.block}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Rest days</Text>
        <View style={styles.restDayRow}>
          {DAY_OF_WEEK_LABELS.map((d) => {
            const isRest = restDayIds.includes(String(d.id));
            return (
              <Pressable
                key={d.id}
                onPress={() => handleToggleRestDay(String(d.id))}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isRest, disabled: !profileReady }}
                accessibilityLabel={`${d.label} rest day`}
                style={({ pressed }) => [
                  styles.restDayCell,
                  {
                    backgroundColor: isRest ? colors.text : 'transparent',
                    borderColor: colors.border,
                  },
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`rest-day-${d.id}`}
              >
                <Text
                  style={[
                    styles.restDayLetter,
                    { color: isRest ? colors.background : colors.text },
                  ]}
                >
                  {d.label.slice(0, 1)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* THE FURNITURE — install, version (and the design system on
          dev surfaces): ruled rows, label left, value right. */}
      <View style={styles.block}>
        {pwaPrompt.shouldShow ? (
          <ColophonRow
            label="Install app"
            value="How?"
            onPress={() => {
              showToast(
                'info',
                pwaPrompt.platform === 'ios'
                  ? 'Safari: Share → Add to Home Screen'
                  : 'Chrome: ⋮ menu → Install app',
              );
              pwaPrompt.dismiss();
            }}
          />
        ) : null}
        {devSurfaces ? (
          <ColophonRow
            label="Design system"
            value="View"
            onPress={navigateToPremiumShowcase}
          />
        ) : null}
        <ColophonRow label="Version" value="0.1.0" />
      </View>

      {/* YOUR SETUPS (D1–D5) — grouped by movement, ruled rows; tap to
          rename or merge. */}
      <View style={styles.block} testID="settings-your-setups">
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>Your setups</Text>
        <SetupRelabelResultLine
          outcome={lastRelabel?.outcome ?? null}
          restoredMessage={restoredMessage}
          onRestored={handleSetupRestored}
          testID="settings-setups-note"
        />
        {setupGroups.length > 0 ? (
          <View style={styles.setupGroups}>
            {setupGroups.map((group, groupIdx) => (
              <View key={group.exerciseName} style={styles.setupGroup}>
                <Text style={[styles.note, { color: colors.textSecondary }]}>
                  {group.exerciseName}
                </Text>
                <View style={[styles.register, { borderTopColor: colors.text }]}>
                  {group.setups.map((row, rowIdx) => (
                    <View
                      key={row.key}
                      style={[styles.setupRow, { borderBottomColor: colors.border }]}
                    >
                      <RegisterLine
                        label={row.displayLabel}
                        sublabel={row.metaLine}
                        onPress={() => openSetupSheet(group, row)}
                        accessibilityLabel={`${group.exerciseName}, ${row.displayLabel}, ${row.metaLine}`}
                        testID={`settings-setup-row-${groupIdx}-${rowIdx}`}
                      />
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </View>
        ) : (
          <Text style={[styles.note, { color: colors.textSecondary }]}>
            No named setups yet.
          </Text>
        )}
      </View>

      {/* THE SETUP SHEET — shared with Exercise Detail (Run B). */}
      <SetupRelabelSheet
        open={authStatus === 'authenticated' && activeSetup != null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) closeSetupSheet();
        }}
        exerciseName={activeSetup?.row.exerciseName ?? ''}
        setup={activeSetup?.row ?? null}
        setups={activeSetup?.group.setups ?? []}
        unit={weightUnit}
        onRelabeled={handleSetupRelabeled}
        onLoadBasisChanged={handleLoadBasisChanged}
        onLoadBasisRestored={handleLoadBasisRestored}
        testID="settings-setup-sheet"
      />

      {/* THE VERB — the page's one plate: Sign out, full width, under
          the signed-in line. */}
      <View style={styles.block}>
        <Text style={[styles.note, styles.noteSpaced, { color: colors.textMuted }]} numberOfLines={1}>
          {`signed in as ${session?.email ?? '—'}`}
        </Text>
        <MobilePrimaryButton onPress={() => void signOut()} style={styles.plate}>
          Sign out
        </MobilePrimaryButton>
      </View>
    </BoardShell>
  );
}

/** One cell of a ruled segment: its value, its word, and the IDs it
 *  carried as a tile. */
interface SegmentCell<T> {
  value: T;
  label: string;
  accessibilityLabel: string;
  testID: string;
}

/**
 * A ruled segment at the Settings measure — the kit's control look (44
 * tall, a 1px frame and dividers, the chosen cell a red field) with
 * each cell's testID landing on its own pressable: the kit's
 * SegmentedControl takes one testID for the whole track, and these
 * cells were tiles with their own. Radio semantics as before.
 */
function Segment<T>({
  label,
  cells,
  value,
  onChange,
}: {
  label: string;
  cells: readonly SegmentCell<T>[];
  value: T;
  onChange: (next: T) => void;
}) {
  const { colors } = useAppTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.segmentTrack, { borderColor: colors.border }]}
    >
      {cells.map((cell, index) => {
        const active = cell.value === value;
        return (
          <Pressable
            key={cell.testID}
            onPress={() => onChange(cell.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={cell.accessibilityLabel}
            style={({ pressed }) => [
              styles.segmentCell,
              {
                backgroundColor: active ? colors.brand : 'transparent',
                borderLeftWidth: index > 0 ? 1 : 0,
                borderLeftColor: colors.border,
              },
              pressed ? { opacity: PRESS_DIP_PLATE } : null,
            ]}
            testID={cell.testID}
          >
            <Text
              style={[
                styles.segmentLabel,
                { color: active ? colors.textOnBrand : colors.text },
              ]}
              numberOfLines={1}
            >
              {cell.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One furniture row: the label in the label style at the left, the
 *  value at the right, a hairline below. */
function ColophonRow({
  label,
  value,
  onPress,
}: {
  label: string;
  value: string;
  onPress?: () => void;
}) {
  const { colors } = useAppTheme();
  const body = (
    <>
      <Text style={[styles.rowLabel, { color: colors.textMuted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.rowValue, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
    </>
  );
  const row = [styles.ruledRow, { borderBottomColor: colors.border }];
  if (!onPress) {
    return <View style={row}>{body}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [row, pressed ? { opacity: PRESS_DIP } : null]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bodyContent: {
    paddingHorizontal: 20,
    paddingTop: 0,
    paddingBottom: 32,
  },
  // THE RHYTHM: a section label sits 24 above its control (the block
  // gap) and 8 above the control itself; the theme segment follows its
  // statement at 16.
  themeBlock: {
    marginTop: 16,
  },
  block: {
    marginTop: 24,
  },
  statement: {
    ...theme.typography.mobileHero,
  },
  sectionLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  // THE SEGMENT — 44 tall, a 1px frame and dividers, the chosen cell a
  // red field (the kit's control look).
  segmentTrack: {
    flexDirection: 'row',
    alignItems: 'stretch',
    height: 44,
    borderWidth: 1,
  },
  segmentCell: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  segmentLabel: {
    ...theme.typography.mobileLedger,
    fontWeight: '600',
  },
  // THE REST-DAY CELLS — seven framed initials, 44 tall; a rest day is
  // an ink field.
  restDayRow: {
    flexDirection: 'row',
    gap: 2,
  },
  restDayCell: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restDayLetter: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  // RULED ROWS — 56 tall, a hairline below; a register opens on a 2px
  // ink rule.
  register: {
    borderTopWidth: 2,
  },
  ruledRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: 1,
  },
  rowLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    flex: 1,
  },
  rowText: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
  },
  rowValue: {
    ...theme.typography.mobileItemTitle,
  },
  rowMeta: {
    ...theme.typography.mobileMeta,
    flex: 1,
  },
  rowFigure: {
    ...theme.typography.mobileFigure,
    // THE FIGURE NEVER TRUNCATES.
    flexGrow: 0,
    flexShrink: 0,
  },
  rowFigureUnit: {
    ...theme.typography.mobileLedger,
  },
  // The delete cross: a 44 by 44 pressable flush at the row's right edge.
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // THE TEXT BUTTON — the label style in ink, 44 tall.
  textButton: {
    height: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  textButtonWord: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  // THE FIELD LINE — the kit's rule field with its control at the
  // right end of the same line, both sitting on the rule; 8 under
  // whatever stands above it (the rows, a note).
  fieldLine: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  // A bare rule field: the page prints the label, so the kit's own
  // label row goes empty (it collapses on web) and its gap is dropped.
  bareField: {
    gap: 0,
  },
  fieldFlush: {
    marginBottom: 0,
  },
  fieldGrow: {
    flex: 1,
  },
  // A 44 control against the field's 54 box rides 10 down to sit on
  // the rule.
  lineButton: {
    marginBottom: 10,
  },
  fieldError: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
    marginTop: 8,
  },
  note: {
    ...theme.typography.mobileMeta,
  },
  // A note that stands above a block of its own (the setups note, the
  // signed-in line over the plate).
  noteSpaced: {
    marginBottom: 8,
  },
  // THE INVITE BLOCK (Q2) - a sub-label in label caps 16 under the
  // row above it, the QR on the paper, the two text buttons on one
  // row with 16 between them.
  subLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginTop: 16,
    marginBottom: 8,
  },
  inviteBlock: {
    marginTop: 8,
  },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    marginTop: 8,
  },
  // THE LOG PLATE — the kit's ink plate at the row measure: at least
  // 96 wide, 44 tall, the compact label. The word is written sentence
  // case in source; the style uppercases it (the plate grammar).
  logPlate: {
    minWidth: 96,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  logPlateWord: {
    ...theme.typography.mobileAction,
    fontSize: theme.typography.mobileEyebrow.fontSize,
    lineHeight: theme.typography.mobileEyebrow.lineHeight,
    textTransform: 'uppercase',
  },
  setupGroups: {
    gap: 12,
  },
  setupGroup: {
    gap: 8,
  },
  setupRow: {
    minHeight: 56,
    borderBottomWidth: 1,
  },
  plate: {
    height: 56,
    width: '100%',
  },
});
