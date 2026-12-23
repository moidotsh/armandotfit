// app/settings/setups.tsx
// SETTINGS SECTIONS (Q7): the Setups row's screen. YOUR SETUPS (D1-D5,
// Run B): grouped per movement from the cached session history, edited
// through the shared SetupRelabelSheet with exact DB counts, inline
// lossless UNDO, and holder write-through (D9). Today's content, moved
// unrestyled; the pure helpers stay exported from here, where the tests
// import them.

import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import {
  RegisterLine,
  SetupRelabelResultLine,
  SetupRelabelSheet,
  SettingsBoardShell,
  formatMergeSentence,
  formatUndoSuccessText,
  settingsStyles,
  type SetupLoadBasisOutcome,
  type SetupRelabelOutcome,
  type SetupRelabelRestoredEvent,
  type SetupSentencePart,
} from '../../components/composed';
import { useAppTheme } from '../../context';
import { useSessionHistory, useWeightUnit } from '../../hooks';
import {
  restoreHoldersLoadBasis,
  restoreMovedHolders,
  syncHoldersWithLoadBasis,
  syncHoldersWithRelabel,
  useAuthStore,
  type HolderLoadBasisSnapshot,
  type MovedHolders,
} from '../../stores';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/react-query';
import {
  COPY_MULTIPLY,
  deriveSetupList,
  resolveEachSide,
  sideWord,
  type LoadBasis,
  type PlanSession,
  type SetupSummary,
} from '../../services';
import { SYSTEM_EXERCISES } from '../../shared/exercises';
import { joinFacts, roundDisplayWeight, toDisplayWeight } from '../../utils';
import type { WeightUnit } from '../../shared/types';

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
  const MS_PER_DAY = 86_400_000;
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

export default function SetupsSettingsScreen() {
  const { colors } = useAppTheme();
  const queryClient = useQueryClient();
  const authStatus = useAuthStore((s) => s.status);
  const weightUnit = useWeightUnit();

  // YOUR SETUPS (D1-D5, Run B): grouped per movement from the cached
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

  // LOAD BASIS (d22): the sheet's basis write landed or was undone - the
  // in-flight holders follow it exactly as they follow a relabel, and the
  // same queries re-read (the setups list, history, progression and
  // analytics all live under workouts.all).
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

  return (
    <SettingsBoardShell title="Setups" testID="settings-setups-scroll">
      {/* YOUR SETUPS - grouped by movement, ruled rows; tap to rename or
          merge. */}
      <View style={settingsStyles.block} testID="settings-your-setups">
        <SetupRelabelResultLine
          outcome={lastRelabel?.outcome ?? null}
          restoredMessage={restoredMessage}
          onRestored={handleSetupRestored}
          testID="settings-setups-note"
        />
        {setupGroups.length > 0 ? (
          <View style={settingsStyles.setupGroups}>
            {setupGroups.map((group, groupIdx) => (
              <View key={group.exerciseName} style={settingsStyles.setupGroup}>
                <Text style={[settingsStyles.note, { color: colors.textSecondary }]}>
                  {group.exerciseName}
                </Text>
                <View style={[settingsStyles.register, { borderTopColor: colors.text }]}>
                  {group.setups.map((row, rowIdx) => (
                    <View
                      key={row.key}
                      style={[settingsStyles.setupRow, { borderBottomColor: colors.border }]}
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
          <Text style={[settingsStyles.note, { color: colors.textSecondary }]}>
            No named setups yet.
          </Text>
        )}
      </View>

      {/* THE SETUP SHEET - shared with Exercise Detail (Run B). */}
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
    </SettingsBoardShell>
  );
}
