// components/composed/SetupRelabelSheet.tsx
// Shared sheet for renaming and merging a setup (Setup Continuity, Run B).
// Used by Settings now and by Exercise Detail in Run C.
//
// Owns its own exact-count read (all time, past the 200-session cache),
// silent loading state, rename-collision detection, merge weight-gap fact
// line, offline guard, tracked write, and inline lossless UNDO result line.
// Reports nothing upward except that a relabel or a restore landed.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { Check } from '@tamagui/lucide-icons-2';
import {
  MobileInput,
  MobilePrimaryButton,
  MobileSheet,
} from '../MobilePremium';
import { useAppTheme } from '../../context';
import { PRESS_DIP, theme } from '../../constants';
import {
  MAX_SETUP_LABEL_LENGTH,
  WorkoutService,
  normalizeSetupLabel,
  totalLoadKg,
  type LoadBasis,
} from '../../services';
import { useIsOnline } from '../../stores';
import {
  formatWeight,
  joinFacts,
  logger,
  type WeightUnit,
} from '../../utils';
import type {
  RelabelCounts,
  TrackedRelabelResult,
} from '../../utils/supabase/repositories';

export const PLAIN_SETUP_DISPLAY_LABEL = 'Plain setup';

/** Relative difference in totalLoadKg at or above which merging warns. */
export const MERGE_WEIGHT_GAP_RATIO = 0.25;

// MobileSheet caps the panel at 85% of viewport height; reserve space for
// MobileSheet's top border, header, and vertical padding plus the pinned
// merge footer (when active) so the scroller never pushes the sheet past
// the viewport on compact phones (e.g. 375x667) and the Merge setups
// button stays whole and reachable on both 390x844 and 375x667.
const SHEET_VIEWPORT_RATIO = 0.85;
const SHEET_CHROME_RESERVE = 120;
const SHEET_SCROLL_CAP = 560;
const SHEET_SCROLL_MIN = 160;
const PINNED_FOOTER_BASE_RESERVE = 72;
const PINNED_FOOTER_SENTENCE_RESERVE = 64;
const PINNED_FOOTER_WEIGHT_GAP_RESERVE = 52;
const PINNED_FOOTER_ERROR_RESERVE = 40;

export interface SetupRelabelRow {
  key: string;
  label: string | null;
  displayLabel: string;
  basis: LoadBasis;
  lastWeightKg: number | null;
  /** Optional formatted last load + recency (e.g. "300×10 lb · 2D AGO"). */
  metaLine?: string;
}

export interface SetupRelabelMergeTarget {
  key: string;
  label: string | null;
  displayLabel: string;
  basis: LoadBasis;
  lastWeightKg: number | null;
}

export interface SetupRelabelOutcome {
  mode: 'rename' | 'merge';
  exerciseName: string;
  oldLabel: string | null;
  targetLabel: string | null;
  result: TrackedRelabelResult;
}

export interface SetupRelabelRestoredEvent {
  outcome: SetupRelabelOutcome;
  restoredRows: number;
  displayCount: number;
}

export interface SetupRelabelSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Coarse movement name (e.g. "Lat Pulldown"). */
  exerciseName: string;
  /** The setup currently being renamed or merged (null when closed). */
  setup: SetupRelabelRow | null;
  /** All setups of this movement (for collision detection and merge targets). */
  setups: ReadonlyArray<SetupRelabelRow>;
  /** Weight display unit for the merge weight-gap fact line. */
  unit: WeightUnit;
  /** Optional connectivity override (defaults to useIsOnline()). */
  isOnline?: boolean;
  /** Reported upward once a tracked relabel write lands (complete or partial). */
  onRelabeled: (outcome: SetupRelabelOutcome) => void | Promise<void>;
  /** Test ID prefix (default "setup-relabel-sheet"). */
  testID?: string;
}

export interface SetupRelabelResultLineProps {
  outcome: SetupRelabelOutcome | null;
  /** Shown after a successful undo, until the next relabel replaces it. */
  restoredMessage?: string | null;
  /** Optional connectivity override (defaults to useIsOnline()). */
  isOnline?: boolean;
  /** Reported upward once a restore write lands. */
  onRestored: (event: SetupRelabelRestoredEvent) => void | Promise<void>;
  /** Test ID prefix (default "setup-relabel-result"). */
  testID?: string;
}

// ──────────────────────────────────────────────────────────────────────
// Pure helpers
// ──────────────────────────────────────────────────────────────────────

export function formatRelabelSetupDisplay(label: string | null): string {
  return label ?? PLAIN_SETUP_DISPLAY_LABEL;
}

export function formatLiftCount(count: number): string {
  return count === 1 ? '1 lift' : `${count} lifts`;
}

/** Find another setup of the same movement whose normalized label matches `candidateLabel`. */
export function findRenameCollision(
  setups: ReadonlyArray<SetupRelabelRow>,
  activeRow: SetupRelabelRow,
  candidateLabel: string | null,
): SetupRelabelRow | null {
  const normalized = normalizeSetupLabel(candidateLabel);
  if (normalized === null) return null;
  const needle = normalized.toLowerCase();
  for (const item of setups) {
    if (item.key === activeRow.key) continue;
    if (item.label === null) continue;
    const other = normalizeSetupLabel(item.label)?.toLowerCase();
    if (other === needle) return item;
  }
  return null;
}

/** Pure list of merge targets for a selected setup (plain setup always included once). */
export function deriveRelabelMergeTargets(
  exerciseName: string,
  setups: ReadonlyArray<SetupRelabelRow>,
  activeRow: SetupRelabelRow,
): SetupRelabelMergeTarget[] {
  const targets: SetupRelabelMergeTarget[] = [];
  let hasPlain = activeRow.label === null;

  for (const item of setups) {
    if (item.key === activeRow.key) continue;
    if (item.label === null) hasPlain = true;
    targets.push({
      key: item.key,
      label: item.label,
      displayLabel: item.displayLabel,
      basis: item.basis,
      lastWeightKg: item.lastWeightKg,
    });
  }

  if (!hasPlain) {
    targets.push({
      key: `${exerciseName.trim().toLowerCase()}|`,
      label: null,
      displayLabel: PLAIN_SETUP_DISPLAY_LABEL,
      basis: activeRow.basis,
      lastWeightKg: null,
    });
  }

  return targets;
}

/** True when both setups have logged weights differing by 25% or more in totalLoadKg. */
export function hasMergeWeightGap(
  source: { lastWeightKg: number | null; basis: LoadBasis },
  target: { lastWeightKg: number | null; basis: LoadBasis },
): boolean {
  if (
    source.lastWeightKg == null ||
    source.lastWeightKg <= 0 ||
    target.lastWeightKg == null ||
    target.lastWeightKg <= 0
  ) {
    return false;
  }
  const sourceTotal = totalLoadKg(source.lastWeightKg, source.basis);
  const targetTotal = totalLoadKg(target.lastWeightKg, target.basis);
  const maxLoad = Math.max(sourceTotal, targetTotal);
  if (maxLoad <= 0) return false;
  return Math.abs(sourceTotal - targetTotal) / maxLoad >= MERGE_WEIGHT_GAP_RATIO;
}

function formatSingleWeightForGap(
  weightKg: number,
  basis: LoadBasis,
  unit: WeightUnit,
): string {
  const base = `${formatWeight(weightKg, unit)} ${unit}`;
  return basis === 'per-side' ? `${base} per side` : base;
}

/** Quiet honesty line when two setups' last weights differ by a quarter or more. */
export function formatMergeWeightGapLine(
  source: { lastWeightKg: number | null; basis: LoadBasis },
  target: { lastWeightKg: number | null; basis: LoadBasis },
  unit: WeightUnit,
): string | null {
  if (!hasMergeWeightGap(source, target)) return null;
  const oldWeight = formatSingleWeightForGap(source.lastWeightKg!, source.basis, unit);
  const targetWeight = formatSingleWeightForGap(target.lastWeightKg!, target.basis, unit);
  return `Last weights differ (${oldWeight} vs ${targetWeight}). Merging combines their graph and plan.`;
}

export type SetupSentencePart =
  | { kind: 'text'; value: string }
  | { kind: 'name'; value: string };

export function joinSetupSentenceParts(
  parts: ReadonlyArray<SetupSentencePart>,
): string {
  return parts.map((part) => part.value).join('');
}

export function formatRenamePreview(
  targetName: string,
  liftsWithSets: number,
): SetupSentencePart[] {
  const prefix =
    liftsWithSets === 1
      ? '1 logged lift will be renamed to '
      : `${liftsWithSets} logged lifts will be renamed to `;
  return [
    { kind: 'text', value: prefix },
    { kind: 'name', value: targetName },
    { kind: 'text', value: '.' },
  ];
}

export function formatRenameCollisionWarning(
  targetName: string,
  liftsWithSets: number | null,
): SetupSentencePart[] {
  let middle: string;
  if (liftsWithSets === null) {
    middle = ' already exists. This will merge into ';
  } else if (liftsWithSets === 1) {
    middle = ' already exists. This will merge 1 logged lift into ';
  } else {
    middle = ` already exists. This will merge ${liftsWithSets} logged lifts into `;
  }
  return [
    { kind: 'name', value: targetName },
    { kind: 'text', value: middle },
    { kind: 'name', value: targetName },
    { kind: 'text', value: '.' },
  ];
}

export function formatMergeSentence(
  oldLabel: string | null,
  targetLabel: string | null,
  liftsWithSets?: number | null,
): SetupSentencePart[] {
  const oldName = formatRelabelSetupDisplay(oldLabel);
  const targetName = formatRelabelSetupDisplay(targetLabel);
  let prefix: string;
  if (liftsWithSets == null) {
    prefix = 'Every lift logged as ';
  } else if (liftsWithSets === 1) {
    prefix = '1 lift logged as ';
  } else {
    prefix = `${liftsWithSets} lifts logged as `;
  }
  return [
    { kind: 'text', value: prefix },
    { kind: 'name', value: oldName },
    { kind: 'text', value: ' will count as ' },
    { kind: 'name', value: targetName },
    { kind: 'text', value: ' from now on.' },
  ];
}

export function formatRelabelError(displayLabel: string): SetupSentencePart[] {
  return [
    { kind: 'text', value: 'Could not update ' },
    { kind: 'name', value: displayLabel },
    { kind: 'text', value: '. Please try again.' },
  ];
}

export function formatRelabelOutcomeText(outcome: SetupRelabelOutcome): {
  parts: SetupSentencePart[];
  isPartial: boolean;
  canUndo: boolean;
} {
  const oldName = formatRelabelSetupDisplay(outcome.oldLabel);
  const targetName = formatRelabelSetupDisplay(outcome.targetLabel);

  // D10: partial failure is a success with complete: false -- report what
  // landed and how many rows are left, and offer restore of what landed.
  if (!outcome.result.complete) {
    const landed = outcome.result.changed.length;
    const left = outcome.result.failed.length;
    const liftWord = landed === 1 ? 'lift' : 'lifts';
    const parts: SetupSentencePart[] =
      outcome.mode === 'merge'
        ? [
            { kind: 'text', value: 'Partially merged ' },
            { kind: 'name', value: oldName },
            { kind: 'text', value: ' into ' },
            { kind: 'name', value: targetName },
            { kind: 'text', value: ` (${landed} ${liftWord} updated, ${left} left).` },
          ]
        : [
            { kind: 'text', value: 'Partially renamed ' },
            { kind: 'name', value: oldName },
            { kind: 'text', value: ' to ' },
            { kind: 'name', value: targetName },
            { kind: 'text', value: ` (${landed} ${liftWord} updated, ${left} left).` },
          ];
    return {
      parts,
      isPartial: true,
      canUndo: landed > 0,
    };
  }

  if (outcome.result.total === 0) {
    return {
      parts: [
        { kind: 'text', value: 'No logged lifts matched ' },
        { kind: 'name', value: oldName },
        { kind: 'text', value: '. Nothing changed.' },
      ],
      isPartial: false,
      canUndo: false,
    };
  }

  const count = outcome.result.liftsWithSets;
  const liftWord = count === 1 ? 'lift' : 'lifts';
  const parts: SetupSentencePart[] =
    outcome.mode === 'merge'
      ? [
          { kind: 'text', value: 'Merged ' },
          { kind: 'name', value: oldName },
          { kind: 'text', value: ' into ' },
          { kind: 'name', value: targetName },
          { kind: 'text', value: ` (${count} ${liftWord}).` },
        ]
      : [
          { kind: 'text', value: 'Renamed ' },
          { kind: 'name', value: oldName },
          { kind: 'text', value: ' to ' },
          { kind: 'name', value: targetName },
          { kind: 'text', value: ` (${count} ${liftWord}).` },
        ];
  return {
    parts,
    isPartial: false,
    canUndo: outcome.result.changed.length > 0,
  };
}

export interface SetupSentenceTextProps {
  parts: ReadonlyArray<SetupSentencePart>;
  style?: StyleProp<TextStyle>;
  testID?: string;
}

const HUGGING_PUNCTUATION = '.,;:!?';

function startsWithHuggingPunctuation(part: SetupSentencePart | undefined): boolean {
  if (!part || part.kind !== 'text' || part.value.length === 0) return false;
  return HUGGING_PUNCTUATION.includes(part.value[0]);
}

// Joins text and setup-name parts inside one outer Text so the sentence reads
// as a single paragraph and a tinted name can wrap across a line break.
export function SetupSentenceText({
  parts,
  style,
  testID,
}: SetupSentenceTextProps) {
  const { colors } = useAppTheme();
  const plainText = joinSetupSentenceParts(parts);
  let nameIdx = 0;

  return (
    <Text style={style} accessibilityLabel={plainText} testID={testID}>
      {parts.map((part, idx) => {
        if (part.kind === 'name') {
          const currentNameIdx = nameIdx++;
          const hugsNext = startsWithHuggingPunctuation(parts[idx + 1]);
          return (
            <Text
              key={idx}
              style={[
                styles.setupNameTint,
                hugsNext ? styles.setupNameTintNoRightPad : null,
                { backgroundColor: colors.backgroundAlt },
                Platform.OS === 'web' ? styles.setupNameTintWeb : null,
              ]}
              testID={testID ? `${testID}-name-${currentNameIdx}` : undefined}
            >
              {part.value}
            </Text>
          );
        }
        return <React.Fragment key={idx}>{part.value}</React.Fragment>;
      })}
    </Text>
  );
}

export function formatUndoSuccessText(restoredCount: number): string {
  const liftWord = restoredCount === 1 ? 'lift' : 'lifts';
  return `Undid change (${restoredCount} ${liftWord} restored).`;
}

// ──────────────────────────────────────────────────────────────────────
// Shared sheet
// ──────────────────────────────────────────────────────────────────────

export function SetupRelabelSheet({
  open,
  onOpenChange,
  exerciseName,
  setup,
  setups,
  unit,
  isOnline,
  onRelabeled,
  testID = 'setup-relabel-sheet',
}: SetupRelabelSheetProps) {
  const { colors } = useAppTheme();
  const { height: windowHeight } = useWindowDimensions();
  const storeOnline = useIsOnline();
  const online = isOnline ?? storeOnline;

  const [renameDraft, setRenameDraft] = useState('');
  const [mergeTarget, setMergeTarget] = useState<SetupRelabelMergeTarget | null>(null);
  const [exactCounts, setExactCounts] = useState<RelabelCounts | null>(null);
  const [busyMode, setBusyMode] = useState<'rename' | 'merge' | null>(null);
  const [sheetError, setSheetError] = useState<{
    parts: SetupSentencePart[];
    where: 'rename' | 'merge';
  } | null>(null);

  const busy = busyMode !== null;
  const setupKeyId = setup?.key ?? null;
  const setupLabel = setup?.label ?? null;

  // Reset form state whenever the sheet opens on a different setup.
  useEffect(() => {
    if (!open || setupKeyId === null) {
      setRenameDraft('');
      setMergeTarget(null);
      setExactCounts(null);
      setSheetError(null);
      setBusyMode(null);
      return;
    }
    setRenameDraft(setupLabel ?? '');
    setMergeTarget(null);
    setExactCounts(null);
    setSheetError(null);
  }, [open, setupKeyId, setupLabel]);

  // Fetch the exact all-time DB count when the sheet opens online.
  // Prints nothing while loading (Pass 13 delta 3 / D4).
  useEffect(() => {
    if (!open || setupKeyId === null || !online) return;
    let cancelled = false;
    setExactCounts(null);
    void WorkoutService.countSetupRows(exerciseName, setupLabel)
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          setExactCounts(res.data);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          logger.warn('queries', 'countSetupRows failed:', e);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, exerciseName, setupKeyId, setupLabel, online]);

  const mergeTargets = useMemo(
    () => (setup ? deriveRelabelMergeTargets(exerciseName, setups, setup) : []),
    [exerciseName, setups, setup],
  );

  const normalizedRename = normalizeSetupLabel(renameDraft);
  const canRename =
    setup != null &&
    normalizedRename !== null &&
    normalizedRename !== setup.label;

  const collidingSetup = useMemo(
    () =>
      setup && canRename
        ? findRenameCollision(setups, setup, normalizedRename)
        : null,
    [setups, setup, canRename, normalizedRename],
  );

  const renameCollisionWeightGap = useMemo(
    () =>
      setup && collidingSetup
        ? formatMergeWeightGapLine(setup, collidingSetup, unit)
        : null,
    [setup, collidingSetup, unit],
  );

  const mergeWeightGap = useMemo(
    () =>
      setup && mergeTarget
        ? formatMergeWeightGapLine(setup, mergeTarget, unit)
        : null,
    [setup, mergeTarget, unit],
  );

  const headerMeta = useMemo(() => {
    if (!setup) return '';
    if (exactCounts === null) {
      return joinFacts([setup.displayLabel, setup.metaLine ?? null]);
    }
    return joinFacts([
      setup.displayLabel,
      formatLiftCount(exactCounts.liftsWithSets),
      setup.metaLine ?? null,
    ]);
  }, [setup, exactCounts]);

  const runTrackedWrite = useCallback(
    async (
      targetLabel: string | null,
      where: 'rename' | 'merge',
      outcomeMode: 'rename' | 'merge',
    ) => {
      if (!setup || !online || busy) return;
      setBusyMode(where);
      setSheetError(null);
      try {
        const res = await WorkoutService.relabelSetupTracked(
          exerciseName,
          setup.label,
          targetLabel,
        );
        if (!res.success) {
          setSheetError({
            parts: formatRelabelError(setup.displayLabel),
            where,
          });
          return;
        }
        await onRelabeled({
          mode: outcomeMode,
          exerciseName,
          oldLabel: setup.label,
          targetLabel,
          result: res.data,
        });
        onOpenChange(false);
      } catch (e) {
        logger.warn('mutations', 'relabel setup failed:', e);
        setSheetError({
          parts: formatRelabelError(setup.displayLabel),
          where,
        });
      } finally {
        setBusyMode(null);
      }
    },
    [busy, exerciseName, onOpenChange, onRelabeled, online, setup],
  );

  const handleConfirmRename = useCallback(async () => {
    if (!setup || !online || !canRename || normalizedRename === null) return;
    const outcomeMode = collidingSetup ? 'merge' : 'rename';
    const targetLabel = collidingSetup ? collidingSetup.label : normalizedRename;
    await runTrackedWrite(targetLabel, 'rename', outcomeMode);
  }, [canRename, collidingSetup, normalizedRename, online, runTrackedWrite, setup]);

  const handleConfirmMerge = useCallback(async () => {
    if (!setup || !online || !mergeTarget) return;
    await runTrackedWrite(mergeTarget.label, 'merge', 'merge');
  }, [mergeTarget, online, runTrackedWrite, setup]);

  const isSheetOpen = Boolean(open && setup != null);

  const footerReserve = mergeTarget
    ? PINNED_FOOTER_BASE_RESERVE +
      (exactCounts !== null ? PINNED_FOOTER_SENTENCE_RESERVE : 0) +
      (mergeWeightGap !== null ? PINNED_FOOTER_WEIGHT_GAP_RESERVE : 0) +
      (sheetError?.where === 'merge' ? PINNED_FOOTER_ERROR_RESERVE : 0)
    : 0;
  const scrollMaxHeight = Math.min(
    SHEET_SCROLL_CAP,
    Math.max(
      SHEET_SCROLL_MIN,
      Math.floor(windowHeight * SHEET_VIEWPORT_RATIO) -
        SHEET_CHROME_RESERVE -
        footerReserve,
    ),
  );

  return (
    <MobileSheet
      open={isSheetOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !busy) {
          onOpenChange(false);
        }
      }}
      title={exerciseName}
      showHandle={false}
      testID={testID}
    >
      {setup ? (
        <View style={styles.sheetBody}>
          <ScrollView
            style={[styles.sheetScroll, { maxHeight: scrollMaxHeight }]}
            contentContainerStyle={styles.sheetContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            testID={`${testID}-scroll`}
          >
            <View style={styles.headerBlock}>
              <Text style={[styles.eyebrow, { color: colors.textMuted }]}>SETUP</Text>
              <Text
                style={[styles.meta, { color: colors.textMuted }]}
                testID={`${testID}-meta`}
              >
                {headerMeta}
              </Text>
            </View>

            {!online ? (
              <Text
                style={[styles.offlineNotice, { color: colors.textSecondary }]}
                testID={`${testID}-offline`}
              >
                Offline. Reconnect to rename or merge setups.
              </Text>
            ) : null}

            {/* RENAME */}
            <View style={styles.section}>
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
                editable={!busy && online}
                style={styles.bareField}
                testID={`${testID}-rename-input`}
              />
              {canRename && collidingSetup != null ? (
                <View style={styles.previewStack}>
                  <SetupSentenceText
                    parts={formatRenameCollisionWarning(
                      collidingSetup.displayLabel,
                      exactCounts ? exactCounts.liftsWithSets : null,
                    )}
                    style={[styles.collisionNotice, { color: colors.brandText }]}
                    testID={`${testID}-rename-collision`}
                  />
                  {renameCollisionWeightGap != null ? (
                    <Text
                      style={[styles.meta, { color: colors.textSecondary }]}
                      testID={`${testID}-rename-weight-gap`}
                    >
                      {renameCollisionWeightGap}
                    </Text>
                  ) : null}
                </View>
              ) : canRename && normalizedRename !== null && exactCounts !== null ? (
                <SetupSentenceText
                  parts={formatRenamePreview(normalizedRename, exactCounts.liftsWithSets)}
                  style={[styles.meta, { color: colors.textSecondary }]}
                  testID={`${testID}-rename-preview`}
                />
              ) : null}
              {sheetError?.where === 'rename' ? (
                <SetupSentenceText
                  parts={sheetError.parts}
                  style={[styles.fieldError, { color: colors.brandText }]}
                  testID={`${testID}-error`}
                />
              ) : null}
              <MobilePrimaryButton
                onPress={() => void handleConfirmRename()}
                disabled={!online || !canRename || busy}
                testID={`${testID}-rename-confirm`}
                style={styles.plate}
              >
                {busyMode === 'rename' ? 'Saving' : 'Rename'}
              </MobilePrimaryButton>
            </View>

            {/* MERGE INTO ANOTHER SETUP */}
            {mergeTargets.length > 0 ? (
              <View style={styles.section}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  MERGE INTO ANOTHER SETUP
                </Text>
                <View style={[styles.register, { borderTopColor: colors.text }]}>
                  {mergeTargets.map((target, idx) => {
                    const isSelected = mergeTarget?.key === target.key;
                    return (
                      <Pressable
                        key={target.key}
                        disabled={busy}
                        onPress={() => {
                          setMergeTarget(isSelected ? null : target);
                          if (sheetError) setSheetError(null);
                        }}
                        accessibilityRole="radio"
                        accessibilityState={{
                          selected: isSelected,
                          disabled: busy,
                        }}
                        accessibilityLabel={`Merge into ${target.displayLabel}`}
                        style={({ pressed }) => [
                          styles.mergeRow,
                          { borderBottomColor: colors.border },
                          pressed && !busy ? { opacity: PRESS_DIP } : null,
                        ]}
                        testID={`${testID}-merge-option-${idx}`}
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
              </View>
            ) : null}
          </ScrollView>

          {mergeTarget ? (
            <View
              style={[
                styles.mergeConfirmBlock,
                styles.pinnedMergeFooter,
                { borderTopColor: colors.border },
              ]}
              testID={`${testID}-merge-footer`}
            >
              {exactCounts !== null ? (
                <SetupSentenceText
                  parts={formatMergeSentence(
                    setup.label,
                    mergeTarget.label,
                    exactCounts.liftsWithSets,
                  )}
                  style={[styles.mergeSentence, { color: colors.text }]}
                  testID={`${testID}-merge-sentence`}
                />
              ) : null}
              {mergeWeightGap ? (
                <Text
                  style={[styles.meta, { color: colors.textSecondary }]}
                  testID={`${testID}-merge-weight-gap`}
                >
                  {mergeWeightGap}
                </Text>
              ) : null}
              {sheetError?.where === 'merge' ? (
                <SetupSentenceText
                  parts={sheetError.parts}
                  style={[styles.fieldError, { color: colors.brandText }]}
                  testID={`${testID}-error`}
                />
              ) : null}
              <MobilePrimaryButton
                onPress={() => void handleConfirmMerge()}
                disabled={!online || busy}
                testID={`${testID}-merge-confirm`}
                style={styles.plate}
              >
                {busyMode === 'merge' ? 'Merging' : 'Merge setups'}
              </MobilePrimaryButton>
            </View>
          ) : null}
        </View>
      ) : null}
    </MobileSheet>
  );
}

// ──────────────────────────────────────────────────────────────────────
// Shared inline result line with exact UNDO (never auto-expires)
// ──────────────────────────────────────────────────────────────────────

export function SetupRelabelResultLine({
  outcome,
  restoredMessage = null,
  isOnline,
  onRestored,
  testID = 'setup-relabel-result',
}: SetupRelabelResultLineProps) {
  const { colors } = useAppTheme();
  const storeOnline = useIsOnline();
  const online = isOnline ?? storeOnline;

  const [undoBusy, setUndoBusy] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);

  useEffect(() => {
    setUndoError(null);
    setUndoBusy(false);
  }, [outcome]);

  const handleUndo = useCallback(async () => {
    if (!outcome || undoBusy || !online || outcome.result.changed.length === 0) return;
    setUndoBusy(true);
    setUndoError(null);
    try {
      const res = await WorkoutService.restoreSetupLabels(outcome.result.changed);
      if (!res.success) {
        setUndoError('Could not undo. Please try again.');
        return;
      }
      const displayCount =
        outcome.result.complete && res.data === outcome.result.changed.length
          ? outcome.result.liftsWithSets
          : res.data;
      await onRestored({
        outcome,
        restoredRows: res.data,
        displayCount,
      });
    } catch (e) {
      logger.warn('mutations', 'restore setup labels failed:', e);
      setUndoError('Could not undo. Please try again.');
    } finally {
      setUndoBusy(false);
    }
  }, [onRestored, online, outcome, undoBusy]);

  if (!outcome && !restoredMessage) return null;

  if (!outcome && restoredMessage) {
    return (
      <View style={styles.resultWrap} testID={testID}>
        <Text style={[styles.meta, { color: colors.textSecondary }]}>
          {restoredMessage}
        </Text>
      </View>
    );
  }

  const formatted = formatRelabelOutcomeText(outcome!);
  const undoDisabled = undoBusy || !online;

  return (
    <View style={styles.resultWrap} testID={testID}>
      <View style={styles.resultRow}>
        <SetupSentenceText
          parts={formatted.parts}
          style={[
            styles.resultText,
            { color: formatted.isPartial ? colors.brandText : colors.textSecondary },
          ]}
          testID={`${testID}-text`}
        />
        {formatted.canUndo ? (
          <Pressable
            onPress={() => void handleUndo()}
            disabled={undoDisabled}
            accessibilityRole="button"
            accessibilityLabel="Undo setup change"
            accessibilityState={{ disabled: undoDisabled }}
            style={({ pressed }) => [
              styles.undoButton,
              pressed && !undoDisabled ? { opacity: PRESS_DIP } : null,
            ]}
            testID={`${testID}-undo`}
          >
            <Text
              style={[
                styles.undoWord,
                { color: undoDisabled ? colors.textMuted : colors.text },
              ]}
            >
              {undoBusy ? 'Undoing' : 'Undo'}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {undoError ? (
        <Text
          style={[styles.fieldError, { color: colors.brandText }]}
          testID={`${testID}-undo-error`}
        >
          {undoError}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sheetBody: {
    width: '100%',
  },
  sheetScroll: {
    flexShrink: 1,
  },
  sheetContent: {
    paddingBottom: 4,
    gap: 24,
  },
  pinnedMergeFooter: {
    borderTopWidth: 1,
    paddingTop: 12,
  },
  headerBlock: {
    gap: 4,
  },
  eyebrow: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  meta: {
    ...theme.typography.mobileMeta,
  },
  offlineNotice: {
    ...theme.typography.mobileMeta,
  },
  section: {
    gap: 12,
  },
  sectionLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  bareField: {
    gap: 0,
    marginBottom: 0,
  },
  previewStack: {
    gap: 6,
  },
  collisionNotice: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
  fieldError: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
  register: {
    borderTopWidth: 2,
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
  setupNameTint: {
    borderRadius: 0,
    paddingLeft: 5,
    paddingRight: 5,
    paddingVertical: 1,
    fontWeight: '600',
  },
  setupNameTintNoRightPad: {
    paddingRight: 0,
  },
  setupNameTintWeb: {
    boxDecorationBreak: 'clone',
  } as unknown as TextStyle,
  mergeConfirmBlock: {
    gap: 12,
  },
  plate: {
    height: 56,
    width: '100%',
  },
  resultWrap: {
    marginBottom: 8,
    gap: 4,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  resultText: {
    ...theme.typography.mobileMeta,
    flex: 1,
  },
  undoButton: {
    height: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  undoWord: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
});

export default SetupRelabelSheet;
