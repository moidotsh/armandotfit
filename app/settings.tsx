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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, X } from '@tamagui/lucide-icons-2';
import {
  MobileInput,
  MobilePrimaryButton,
  MobileSheet,
} from '../components/MobilePremium';
import { BoardShell, RegisterLine } from '../components/composed';
import { useAuth, useAppTheme, type ColorSchemePreference } from '../context';
import { navigateToPremiumShowcase, replaceWithLogin, safeGoBack } from '../navigation';
import { useProfile, useUpdateProfile, usePwaPrompt, useSessionHistory } from '../hooks';
import { useAuthStore } from '../stores';
import { DAY_OF_WEEK_LABELS, INTERVAL, theme,
  PRESS_DIP, PRESS_DIP_PLATE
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

  // THE TRAINING PARTNER — the couples link. Enter each other's
  // partner code in Settings; the couple page gains its live section.
  // A failed connect prints under the field (red on paper), never a
  // toast — the message belongs to the line that caused it.
  const [partnerCode, setPartnerCode] = useState('');
  const [partnerConnecting, setPartnerConnecting] = useState(false);
  const [partnerMessage, setPartnerMessage] = useState<string | null>(null);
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
  // The sheet's one error, placed under the control that raised it
  // (the rename field or the merge confirm).
  const [sheetError, setSheetError] = useState<{
    text: string;
    where: 'rename' | 'merge';
  } | null>(null);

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
          setSheetError({ text: message, where: mode });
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
        setSheetError({ text: message, where: mode });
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

      {/* THE TRAINING PARTNER — the couples link. One partner at a
          time; enter their code, they enter yours. Linked: the
          partner's line and a text button. Not linked: the rule field
          with Connect at the right end of the same line; a failed
          connect prints its message under the field. */}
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
        ) : (
          <View>
            {myCodeQuery.data ? (
              <Text style={[styles.note, { color: colors.textSecondary }]}>
                Your code: {myCodeQuery.data}
              </Text>
            ) : null}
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
        {setupNote ? (
          <Text
            style={[
              styles.note,
              styles.noteSpaced,
              { color: setupNote.isError ? colors.brandText : colors.textSecondary },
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

      {/* THE SETUP SHEET — the kit's square sheet: the movement is the
          title, the rename field writes on a rule, the merge options
          are ruled rows, the confirm is a plate, and the error prints
          in red under the control that raised it. */}
      <MobileSheet
        open={activeSetup != null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !relabelBusy) {
            closeSetupSheet();
          }
        }}
        title={activeSetup?.row.exerciseName}
        showHandle={false}
        testID="settings-setup-sheet"
      >
        {activeSetup ? (
          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* The row's own line under the heading: the setup and its
                last fact. */}
            <Text style={[styles.note, { color: colors.textMuted }]}>
              {joinFacts([activeSetup.row.displayLabel, activeSetup.row.metaLine])}
            </Text>

            {/* Rename (D3) */}
            <View style={styles.sheetSection}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                Rename setup
              </Text>
              <MobileInput
                label=""
                value={renameDraft}
                onChangeText={(text) => {
                  setRenameDraft(text);
                  if (sheetError) setSheetError(null);
                }}
                onSubmitEditing={() => void handleConfirmRename()}
                maxLength={MAX_SETUP_LABEL_LENGTH}
                placeholder="e.g. dual pulley"
                editable={!relabelBusy}
                style={styles.bareField}
                testID="settings-rename-input"
              />
              {sheetError?.where === 'rename' ? (
                <Text
                  style={[styles.fieldError, { color: colors.brandText }]}
                  testID="settings-sheet-error"
                >
                  {sheetError.text}
                </Text>
              ) : null}
              <MobilePrimaryButton
                onPress={() => void handleConfirmRename()}
                disabled={!canRename || relabelBusy}
                testID="settings-rename-confirm"
                style={styles.plate}
              >
                {relabelBusy && !mergeTarget ? 'Saving…' : 'Rename'}
              </MobilePrimaryButton>
            </View>

            {/* Merge into another setup (D4) */}
            {mergeTargets.length > 0 ? (
              <View style={styles.sheetSection}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  Merge into another setup
                </Text>
                <View style={[styles.register, { borderTopColor: colors.text }]}>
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
                          styles.mergeRow,
                          { borderBottomColor: colors.border },
                          pressed && !relabelBusy ? { opacity: PRESS_DIP } : null,
                        ]}
                        testID={`settings-merge-option-${idx}`}
                      >
                        <Text
                          style={[
                            styles.mergeRowLabel,
                            { color: isSelected ? colors.brandText : colors.text },
                          ]}
                        >
                          {target.displayLabel}
                        </Text>
                        {isSelected ? <Check size={16} color={colors.text} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
                {mergeTarget ? (
                  <View style={styles.mergeConfirmBlock}>
                    <Text
                      style={[styles.mergeSentence, { color: colors.text }]}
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
                      {relabelBusy ? 'Merging…' : 'Merge setups'}
                    </MobilePrimaryButton>
                  </View>
                ) : null}
                {sheetError?.where === 'merge' ? (
                  <Text
                    style={[styles.fieldError, { color: colors.brandText }]}
                    testID="settings-sheet-error"
                  >
                    {sheetError.text}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
        ) : null}
      </MobileSheet>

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
  // THE LOG PLATE — the kit's ink plate at the row measure: at least
  // 96 wide, 44 tall, the compact label.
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
  sheetScroll: {
    maxHeight: 560,
  },
  sheetContent: {
    paddingBottom: 4,
    gap: 24,
  },
  sheetSection: {
    gap: 12,
  },
  mergeRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: 1,
  },
  mergeRowLabel: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
  },
  mergeSentence: {
    ...theme.typography.mobileBody,
  },
  mergeConfirmBlock: {
    gap: 12,
  },
  plate: {
    height: 56,
    width: '100%',
  },
});
