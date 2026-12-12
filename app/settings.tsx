// app/settings.tsx
// THE PANEL — the interval's colophon (docs/architecture/
// interval-thesis.md §8): "This is how it's set." No nameplate, no
// email kicker, no info panel, no section chrome — the current theme
// IS the statement (restating with every pick); the preference rows
// keep their ink-invert selection; the rest-day measure keeps its
// struck marks; install/version ride as single rows; Sign Out is the
// page's one verb.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Check } from '@tamagui/lucide-icons-2';
import {
  MobileActionFooter,
  MobileInput,
  MobilePrimaryButton,
  MobileSheet,
} from '../components/MobilePremium';
import { BoardShell } from '../components/composed';
import { useAuth, useAppTheme, type ColorSchemePreference } from '../context';
import { navigateToPremiumShowcase, replaceWithLogin, safeGoBack } from '../navigation';
import { useProfile, useUpdateProfile, usePwaPrompt, useSessionHistory } from '../hooks';
import { useAuthStore } from '../stores';
import { DAY_OF_WEEK_LABELS, BLOCK_GAP, INTERVAL, theme,
  PRESS_DIP
} from '../constants';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/react-query';
import { useToast } from '../context';
import { useDeloadStore, useSplitPreferenceStore } from '../stores';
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
  MAX_SETUP_LABEL_LENGTH,
  WorkoutService,
  deriveSetupList,
  normalizeSetupLabel,
  type LoadBasis,
  type PlanSession,
  type SetupSummary,
} from '../services';
import { logger } from '../utils/logger';
import { joinFacts, roundDisplayWeight, toDisplayWeight } from '../utils';
import type { WeightUnit } from '../shared/types';

const MS_PER_DAY = 86_400_000;

export const SETTINGS_PLAIN_SETUP_LABEL = 'Plain setup';

export interface SettingsSetupRow {
  key: string;
  exerciseName: string;
  label: string | null;
  displayLabel: string;
  basis: LoadBasis;
  basisCaption: string | null;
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
  const basisCaption = summary.basis === 'per-side' ? `${unit} per side` : null;
  const weightReps =
    summary.lastWeightKg != null && summary.lastReps > 0
      ? `${roundDisplayWeight(toDisplayWeight(summary.lastWeightKg, unit))}${COPY_MULTIPLY}${summary.lastReps} ${unit}`
      : null;
  const loadText =
    weightReps != null
      ? summary.basis === 'per-side'
        ? `${weightReps} per side`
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

/** One plain sentence stating what a setup merge will do (D4). */
export function formatSettingsMergeSentence(
  oldLabel: string | null,
  targetLabel: string | null,
): string {
  const oldName = formatSettingsSetupLabel(oldLabel);
  const targetName = formatSettingsSetupLabel(targetLabel);
  return `Every lift logged as "${oldName}" will count as "${targetName}" from now on.`;
}

const PREFERENCE_LABELS: Record<ColorSchemePreference, string> = {
  light: 'Card',
  dark: 'Board',
  system: 'System',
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

  // THE TRAINING PARTNER — the couples link. Enter each other's
  // partner code in Settings; the couple page gains its live section.
  const [partnerCode, setPartnerCode] = useState('');
  const [partnerConnecting, setPartnerConnecting] = useState(false);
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
      queryClient.invalidateQueries({ queryKey: queryKeys.partner.all });
    } else {
      showToast('error', r.error?.message ?? 'Connection failed');
    }
  };
  const handleDisconnectPartner = async () => {
    const r = await disconnectPartner();
    if (r.success) {
      queryClient.invalidateQueries({ queryKey: queryKeys.partner.all });
    }
  };

  // YOUR SETUPS (D1–D5): grouped per movement from the cached session
  // history, with rename and merge via WorkoutService.relabelSetup.
  const historyQuery = useSessionHistory();
  const setupGroups = useMemo(
    () => deriveSettingsSetupGroups(historyQuery.data ?? [], weightUnit),
    [historyQuery.data, weightUnit],
  );
  const [activeSetup, setActiveSetup] = useState<{
    group: SettingsSetupGroup;
    row: SettingsSetupRow;
  } | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [mergeTarget, setMergeTarget] = useState<SettingsMergeTarget | null>(null);
  const [relabelBusy, setRelabelBusy] = useState(false);
  const [setupNote, setSetupNote] = useState<{ text: string; isError: boolean } | null>(null);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const openSetupSheet = useCallback(
    (group: SettingsSetupGroup, row: SettingsSetupRow) => {
      setActiveSetup({ group, row });
      setRenameDraft(row.label ?? '');
      setMergeTarget(null);
      setSheetError(null);
    },
    [],
  );

  const closeSetupSheet = useCallback(() => {
    setActiveSetup(null);
    setRenameDraft('');
    setMergeTarget(null);
    setSheetError(null);
  }, []);

  const mergeTargets = useMemo(
    () =>
      activeSetup
        ? deriveSettingsMergeTargets(activeSetup.group, activeSetup.row)
        : [],
    [activeSetup],
  );

  const normalizedRename = normalizeSetupLabel(renameDraft);
  const canRename =
    activeSetup != null &&
    normalizedRename !== null &&
    normalizedRename !== activeSetup.row.label;

  const runRelabel = useCallback(
    async (
      exerciseName: string,
      oldLabel: string | null,
      targetLabel: string | null,
      mode: 'rename' | 'merge',
    ) => {
      if (relabelBusy) return;
      const oldDisplay = formatSettingsSetupLabel(oldLabel);
      const targetDisplay = formatSettingsSetupLabel(targetLabel);
      setRelabelBusy(true);
      setSheetError(null);
      try {
        const result = await WorkoutService.relabelSetup(
          exerciseName,
          oldLabel,
          targetLabel,
        );
        if (!result.success) {
          const message = result.error.message
            ? `Could not update "${oldDisplay}": ${result.error.message}`
            : `Could not update "${oldDisplay}". Please try again.`;
          setSheetError(message);
          setSetupNote({ text: message, isError: true });
          return;
        }

        await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
        closeSetupSheet();

        if (result.data === 0) {
          setSetupNote({
            text: `No logged lifts matched "${oldDisplay}". Nothing changed.`,
            isError: false,
          });
          return;
        }

        const countWord = result.data === 1 ? 'lift' : 'lifts';
        setSetupNote({
          text:
            mode === 'merge'
              ? `Merged "${oldDisplay}" into "${targetDisplay}" (${result.data} ${countWord}).`
              : `Renamed "${oldDisplay}" to "${targetDisplay}" (${result.data} ${countWord}).`,
          isError: false,
        });
      } catch (e) {
        logger.warn('mutations', 'relabel setup failed:', e);
        const message = `Could not update "${oldDisplay}". Please try again.`;
        setSheetError(message);
        setSetupNote({ text: message, isError: true });
      } finally {
        setRelabelBusy(false);
      }
    },
    [closeSetupSheet, queryClient, relabelBusy],
  );

  const handleConfirmRename = useCallback(async () => {
    if (!activeSetup || !canRename || normalizedRename === null) return;
    await runRelabel(
      activeSetup.row.exerciseName,
      activeSetup.row.label,
      normalizedRename,
      'rename',
    );
  }, [activeSetup, canRename, normalizedRename, runRelabel]);

  const handleConfirmMerge = useCallback(async () => {
    if (!activeSetup || !mergeTarget) return;
    await runRelabel(
      activeSetup.row.exerciseName,
      activeSetup.row.label,
      mergeTarget.label,
      'merge',
    );
  }, [activeSetup, mergeTarget, runRelabel]);

  return (
    <BoardShell
      surface="analytics"
      onBack={safeGoBack}
      testID="colophon-scroll"
      contentContainerStyle={styles.bodyContent}
    >
      {/* THE STATEMENT — how it's set, restating with every pick. */}
      <View>
        <Text style={[styles.statement, { color: colors.text }]}>
          {PREFERENCE_LABELS[preference]}
        </Text>
      </View>

      {/* The theme measure — three tiles, inversion is selection
          (the same pick vocabulary as the funnel's day rail). */}
      <View style={styles.block}>
        <View style={styles.unitRow}>
          {PREFERENCE_ORDER.map((pref) => {
            const isActive = preference === pref;
            return (
              <Pressable
                key={pref}
                onPress={() => setPreference(pref)}
                accessibilityRole="radio"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={`Theme ${PREFERENCE_LABELS[pref]}`}
                style={({ pressed }) => [
                  styles.unitTile,
                  {
                    backgroundColor: isActive ? colors.text : colors.glass.inputBackground,
                  },
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`theme-tile-${pref}`}
              >
                <Text
                  style={[
                    styles.unitTileLabel,
                    { color: isActive ? colors.background : colors.text },
                  ]}
                >
                  {pref === 'light' ? 'CARD' : pref === 'dark' ? 'BOARD' : 'SYSTEM'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* THE DELOAD WEEK — one honest toggle; inversion is
          selection (the same pick vocabulary as everything). */}
      <View style={styles.block}>
        <View style={styles.unitRow}>
          <Text style={[styles.unitInlineLabel, { color: colors.textMuted }]}>
            DELOAD WEEK
          </Text>
          {([false, true] as const).map((v) => {
            const isActive = deload === v;
            return (
              <Pressable
                key={String(v)}
                onPress={() => setDeload(v)}
                accessibilityRole="radio"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={`Deload week ${v ? 'on' : 'off'}`}
                style={({ pressed }) => [
                  styles.unitTile,
                  {
                    backgroundColor: isActive ? colors.text : colors.glass.inputBackground,
                  },
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`deload-tile-${v ? 'on' : 'off'}`}
              >
                <Text
                  style={[
                    styles.unitTileLabel,
                    { color: isActive ? colors.background : colors.text },
                  ]}
                >
                  {v ? 'ON' : 'OFF'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* THE TRAINING PARTNER — the couples link. One partner at a
          time; enter their code, they enter yours. */}
      <View style={styles.block}>
        <Text style={[styles.whisper, { color: colors.textMuted }]}>
          TRAINING PARTNER
        </Text>
        {partnerQuery.data ? (
          <View style={{ gap: 8, marginTop: 8 }}>
            <Text style={[styles.unitTileLabel, { color: colors.text }]}>
              {partnerQuery.data.partnerDisplayName || 'Connected'}
            </Text>
            <Pressable
              onPress={handleDisconnectPartner}
              accessibilityRole="button"
              accessibilityLabel="Disconnect training partner"
              style={({ pressed }) => [
                styles.unitTile,
                { backgroundColor: colors.glass.inputBackground },
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID="partner-disconnect"
            >
              <Text style={[styles.unitTileLabel, { color: colors.text }]}>
                DISCONNECT
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: 8, marginTop: 8 }}>
            {myCodeQuery.data ? (
              <Text style={[styles.unitTileLabel, { color: colors.text }]}>
                Your code: {myCodeQuery.data}
              </Text>
            ) : null}
            <TextInput
              value={partnerCode}
              onChangeText={setPartnerCode}
              placeholder="Enter their partner code"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.unitTile,
                {
                  backgroundColor: colors.glass.inputBackground,
                  color: colors.text,
                  paddingHorizontal: 16,
                },
              ]}
              testID="partner-code-input"
            />
            <Pressable
              onPress={handleConnectPartner}
              accessibilityRole="button"
              accessibilityLabel="Connect training partner"
              disabled={partnerConnecting || !partnerCode.trim()}
              style={({ pressed }) => [
                styles.unitTile,
                {
                  backgroundColor: partnerCode.trim()
                    ? colors.text
                    : colors.glass.inputBackground,
                },
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID="partner-connect"
            >
              <Text
                style={[
                  styles.unitTileLabel,
                  {
                    color: partnerCode.trim()
                      ? colors.background
                      : colors.text,
                  },
                ]}
              >
                {partnerConnecting ? 'CONNECTING…' : 'CONNECT'}
              </Text>
            </Pressable>
          </View>
        )}
      </View>

      {/* THE PROGRAM EDITION — which split the app trains. Two-tile
          inversion, the same grammar as the archetype measure. */}
      <View style={styles.block}>
        <Text style={[styles.whisper, { color: colors.textMuted }]}>
          PROGRAM EDITION
        </Text>
        <View style={styles.unitRow}>
          {(['upper', 'lower'] as const).map((ed) => {
            const isActive = programEdition === ed;
            return (
              <Pressable
                key={ed}
                onPress={() => setSplitPreference({ edition: ed })}
                accessibilityRole="radio"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={ed === 'upper' ? 'Upper focus program' : 'Lower focus program'}
                style={({ pressed }) => [
                  styles.unitTile,
                  {
                    backgroundColor: isActive ? colors.text : colors.glass.inputBackground,
                  },
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`edition-tile-${ed}`}
              >
                <Text
                  style={[
                    styles.unitTileLabel,
                    { color: isActive ? colors.background : colors.text },
                  ]}
                >
                  {ed === 'upper' ? 'UPPER FOCUS' : 'LOWER FOCUS'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* BODY WEIGHT — the weigh-in log + recent history. Storage in
          kilograms; display converts via the unit preference below. */}
      <View style={styles.block}>
        <Text style={[styles.whisper, { color: colors.textMuted }]}>
          BODY WEIGHT
        </Text>
        {weightHistoryQuery.data && weightHistoryQuery.data.length > 0 ? (
          <View style={{ gap: 4, marginTop: 8 }}>
            {weightHistoryQuery.data.slice(0, 5).map((entry) => (
              <View
                key={entry.id}
                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <Text
                  style={[
                    styles.unitTileLabel,
                    { color: colors.text, fontWeight: '400' },
                  ]}
                >
                  {new Date(entry.recordedAt).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Text style={[styles.unitTileLabel, { color: colors.text }]}>
                    {weightUnit === 'lb'
                      ? `${Math.round(entry.weightKg * 2.20462)} lb`
                      : `${entry.weightKg} kg`}
                  </Text>
                  <Pressable
                    onPress={() => void handleDeleteWeight(entry.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete weight entry from ${new Date(entry.recordedAt).toLocaleDateString()}`}
                    style={({ pressed }) => [
                      { paddingHorizontal: 8, paddingVertical: 4, minHeight: 44, justifyContent: 'center' },
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID={`weight-delete-${entry.id}`}
                  >
                    <Text style={[styles.unitTileLabel, { color: colors.textMuted }]}>
                      ×
                    </Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <TextInput
            value={weightInput}
            onChangeText={setWeightInput}
            placeholder={weightUnit === 'lb' ? 'Enter lb' : 'Enter kg'}
            placeholderTextColor={colors.textMuted}
            keyboardType="numeric"
            style={[
              styles.unitTile,
              {
                backgroundColor: colors.glass.inputBackground,
                color: colors.text,
                paddingHorizontal: 16,
                flex: 1,
              },
            ]}
            testID="weight-input"
          />
          <Pressable
            onPress={handleLogWeight}
            accessibilityRole="button"
            accessibilityLabel="Log body weight"
            disabled={loggingWeight || !weightInput.trim()}
            style={({ pressed }) => [
              styles.unitTile,
              {
                backgroundColor: weightInput.trim()
                  ? colors.text
                  : colors.glass.inputBackground,
                paddingHorizontal: 20,
              },
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
            testID="weight-log"
          >
            <Text
              style={[
                styles.unitTileLabel,
                {
                  color: weightInput.trim() ? colors.background : colors.text,
                },
              ]}
            >
              {loggingWeight ? '…' : 'LOG'}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* THE WEIGHT UNIT — the display conversion (storage stays
          kilograms; every read converts). Inversion is selection. */}
      <View style={styles.block}>
        <View style={styles.unitRow}>
          <Text style={[styles.unitInlineLabel, { color: colors.textMuted }]}>
            WEIGHT UNIT
          </Text>
          {(['kg', 'lb'] as WeightUnit[]).map((u) => {
            const isActive = weightUnit === u;
            return (
              <Pressable
                key={u}
                onPress={() => {
                  if (isActive) return;
                  updateProfile.mutate({ weightUnit: u }, {
                    onError: (err) => {
                      logger.warn('mutations', 'weight-unit update failed:', err.message);
                    },
                  });
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={`Weights in ${u === 'kg' ? 'kilograms' : 'pounds'}`}
                style={({ pressed }) => [
                  styles.unitTile,
                  {
                    backgroundColor: isActive ? colors.text : colors.glass.inputBackground,
                  },
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`unit-tile-${u}`}
              >
                <Text
                  style={[
                    styles.unitTileLabel,
                    { color: isActive ? colors.background : colors.text },
                  ]}
                >
                  {u.toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Rest days — the seven-mark measure; a rest day is struck. */}
      <View style={styles.block}>
        <Text style={[styles.whisper, { color: colors.textMuted }]}>
          REST DAYS
        </Text>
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
                  styles.restDayTile,
                  {
                    backgroundColor: isRest ? colors.text : colors.glass.inputBackground,
                    opacity: pressed ? PRESS_DIP : 1,
                  },
                ]}
                testID={`rest-day-${d.id}`}
              >
                <Text
                  style={[
                    styles.restDayLabel,
                    { color: isRest ? colors.background : colors.text },
                  ]}
                >
                  {/* Furniture prints caps — the same grammar as the
                      picker's day rail (Su → SU). */}
                  {d.label.slice(0, 2).toUpperCase()}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {pwaPrompt.shouldShow ? (
        <View style={styles.block}>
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
        </View>
      ) : null}

      {/* YOUR SETUPS (D1–D5) — grouped by movement, tap to rename or merge. */}
      <View style={styles.block} testID="settings-your-setups">
        <Text style={[styles.whisper, { color: colors.textMuted }]}>
          YOUR SETUPS
        </Text>
        {setupNote ? (
          <Text
            style={[
              styles.inlineNote,
              { color: setupNote.isError ? colors.status.error : colors.textMuted },
            ]}
            testID="settings-setups-note"
          >
            {setupNote.text}
          </Text>
        ) : null}
        {setupGroups.length > 0 ? (
          <View style={styles.setupGroups}>
            {setupGroups.map((group, groupIdx) => (
              <View key={group.exerciseName} style={styles.setupGroup}>
                <Text
                  style={[styles.setupMovement, { color: colors.textSecondary }]}
                >
                  {group.exerciseName}
                </Text>
                {group.setups.map((row, rowIdx) => (
                  <Pressable
                    key={row.key}
                    onPress={() => openSetupSheet(group, row)}
                    accessibilityRole="button"
                    accessibilityLabel={`${group.exerciseName}, ${row.displayLabel}, ${row.metaLine}`}
                    style={({ pressed }) => [
                      styles.setupRow,
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID={`settings-setup-row-${groupIdx}-${rowIdx}`}
                  >
                    <Text style={[styles.setupRowLabel, { color: colors.text }]}>
                      {row.displayLabel}
                    </Text>
                    <Text style={[styles.colophonValue, { color: colors.textMuted }]}>
                      {row.metaLine}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
        ) : (
          <Text style={[styles.inlineNote, { color: colors.textMuted }]}>
            No named setups yet.
          </Text>
        )}
      </View>

      <MobileSheet
        open={activeSetup != null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !relabelBusy) {
            closeSetupSheet();
          }
        }}
        showHandle={false}
        showCloseButton={false}
        testID="settings-setup-sheet"
      >
        {activeSetup ? (
          <ScrollView
            style={[styles.sheetPlate, { backgroundColor: colors.card }]}
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.sheetHead}>
              <Text style={[styles.whisper, { color: colors.textMuted }]}>
                SETUP
              </Text>
              <Text style={[styles.setupRowLabel, { color: colors.text }]}>
                {activeSetup.row.exerciseName}
              </Text>
              <Text style={[styles.inlineNote, { color: colors.textMuted }]}>
                {joinFacts([activeSetup.row.displayLabel, activeSetup.row.metaLine])}
              </Text>
            </View>

            {/* Rename (D3) */}
            <View style={styles.sheetSection}>
              <MobileInput
                label="Rename setup"
                value={renameDraft}
                onChangeText={(text) => {
                  setRenameDraft(text);
                  if (sheetError) setSheetError(null);
                }}
                onSubmitEditing={() => void handleConfirmRename()}
                maxLength={MAX_SETUP_LABEL_LENGTH}
                placeholder="e.g. dual pulley"
                editable={!relabelBusy}
                testID="settings-rename-input"
              />
              <MobilePrimaryButton
                onPress={() => void handleConfirmRename()}
                disabled={!canRename || relabelBusy}
                testID="settings-rename-confirm"
              >
                {relabelBusy && !mergeTarget ? 'SAVING…' : 'RENAME'}
              </MobilePrimaryButton>
            </View>

            {/* Merge into another setup (D4) */}
            {mergeTargets.length > 0 ? (
              <View style={styles.sheetSection}>
                <Text style={[styles.whisper, { color: colors.textMuted }]}>
                  MERGE INTO ANOTHER SETUP
                </Text>
                <View style={styles.mergeList}>
                  {mergeTargets.map((target, idx) => {
                    const isSelected = mergeTarget?.key === target.key;
                    return (
                      <Pressable
                        key={target.key}
                        disabled={relabelBusy}
                        onPress={() => {
                          setMergeTarget(isSelected ? null : target);
                          if (sheetError) setSheetError(null);
                        }}
                        accessibilityRole="radio"
                        accessibilityState={{
                          selected: isSelected,
                          disabled: relabelBusy,
                        }}
                        accessibilityLabel={`Merge into ${target.displayLabel}`}
                        style={({ pressed }) => [
                          styles.mergeOption,
                          {
                            backgroundColor: isSelected
                              ? colors.text
                              : colors.glass.inputBackground,
                          },
                          pressed && !relabelBusy ? { opacity: PRESS_DIP } : null,
                        ]}
                        testID={`settings-merge-option-${idx}`}
                      >
                        <Text
                          style={[
                            styles.mergeOptionLabel,
                            { color: isSelected ? colors.background : colors.text },
                          ]}
                        >
                          {target.displayLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {mergeTarget ? (
                  <View style={styles.mergeConfirmBlock}>
                    <Text
                      style={[styles.inlineNote, { color: colors.text }]}
                      testID="settings-merge-sentence"
                    >
                      {formatSettingsMergeSentence(
                        activeSetup.row.label,
                        mergeTarget.label,
                      )}
                    </Text>
                    <MobilePrimaryButton
                      onPress={() => void handleConfirmMerge()}
                      disabled={relabelBusy}
                      testID="settings-merge-confirm"
                    >
                      {relabelBusy ? 'MERGING…' : 'MERGE SETUPS'}
                    </MobilePrimaryButton>
                  </View>
                ) : null}
              </View>
            ) : null}

            {sheetError ? (
              <Text
                style={[styles.inlineNote, { color: colors.status.error }]}
                testID="settings-sheet-error"
              >
                {sheetError}
              </Text>
            ) : null}
          </ScrollView>
        ) : null}
      </MobileSheet>

      <View style={styles.block}>
        {devSurfaces ? (
          <ColophonRow
            label="Design system"
            value="View"
            onPress={navigateToPremiumShowcase}
          />
        ) : null}
        <ColophonRow label="Version" value="0.1.0" />
      </View>

      <View style={styles.block}>
        <Text style={[styles.signedInAs, { color: colors.textMuted }]} numberOfLines={1}>
          {`signed in as ${session?.email ?? '—'}`}
        </Text>
        <MobileActionFooter>
          <MobilePrimaryButton onPress={() => void signOut()}>SIGN OUT</MobilePrimaryButton>
        </MobileActionFooter>
      </View>
    </BoardShell>
  );
}

/** One colophon row: label at row scale, value whispering right. */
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
      <Text style={[styles.colophonLabel, { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.colophonValue, { color: colors.textMuted }]} numberOfLines={1}>
        {value}
      </Text>
    </>
  );
  if (!onPress) {
    return <View style={styles.colophonRow}>{body}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.colophonRow, pressed ? { opacity: PRESS_DIP } : null]}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bodyContent: {
    paddingHorizontal: 20,
    paddingTop: 0,
    paddingBottom: 140,
  },
  // The colophon's rows are minor sections — they carry the 24 half-
  // rhythm, not the 32 block gap, so the one verb stays reachable at
  // SE (the 490px law).
  block: {
    marginTop: 24,
  },
  statement: {
    ...INTERVAL.statement,
  },
  // The unit measure's inline label — the printed word beside its
  // tiles, on one line.
  unitInlineLabel: {
    ...INTERVAL.whisper,
    marginRight: 8,
  },
  whisper: {
    ...INTERVAL.whisper,
    marginBottom: 8,
  },
  // The tile MEASURE (theme, weight unit) — inversion is selection.
  unitRow: {
    flexDirection: 'row',
    gap: 4,
  },
  unitTile: {
    flex: 1,
    height: 44,
    borderRadius: theme.shapes.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitTileLabel: {
    ...theme.typography.mobileTag,
    letterSpacing: 0.8,
  },
  // The rest-day MEASURE — seven marks; a rest day is a struck mark
  // (selection is ink inversion, never brand). Square-cut, agate
  // letters.
  restDayRow: {
    flexDirection: 'row',
    gap: 4,
  },
  restDayTile: {
    flex: 1,
    height: 44,
    borderRadius: theme.shapes.tile,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restDayLabel: {
    ...theme.typography.mobileTag,
  },
  signedInAs: {
    ...theme.typography.mobileLedger,
  },
  inlineNote: {
    ...theme.typography.mobileLedger,
    minHeight: 20,
  },
  setupGroups: {
    gap: 12,
  },
  setupGroup: {
    gap: 2,
  },
  setupMovement: {
    ...theme.typography.mobileLedger,
    marginTop: 4,
    marginBottom: 2,
  },
  setupRow: {
    minHeight: 48,
    paddingVertical: 6,
    justifyContent: 'center',
    gap: 2,
  },
  setupRowLabel: {
    ...theme.typography.mobileItemTitle,
  },
  sheetPlate: {
    maxHeight: 560,
  },
  sheetContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 16,
  },
  sheetHead: {
    gap: 4,
  },
  sheetSection: {
    gap: 8,
  },
  mergeList: {
    gap: 4,
  },
  mergeOption: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: theme.shapes.tile,
    justifyContent: 'center',
  },
  mergeOptionLabel: {
    ...theme.typography.mobileItemTitle,
  },
  mergeConfirmBlock: {
    gap: 10,
    marginTop: 4,
  },
  colophonRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  colophonLabel: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
  },
  colophonValue: {
    ...theme.typography.mobileLedger,
  },
});
