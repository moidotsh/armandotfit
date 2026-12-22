// components/composed/SetupSheet.tsx
//
// THE SETUP SHEET — switch or create a setup for the current movement,
// toggle its load basis (total vs per-side, locked on barbells), edit
// the station's free note, and — on a per-hand setup that has logged
// sets — open the shared relabel sheet on its LOAD BASIS section to
// re-read the past sets (d22, "Fix past sets"). Built on MobileSheet
// under THE TIMETABLE:
// current setup wears a 2px brand outline on all four sides (no side
// stripe), option rows print plain-word meta lines, load basis uses the
// square ruled segment treatment whose cells carry the result in the
// lifter's own figures under their labels (d23: total is the default for
// every lift; per hand is chosen here, per setup; run 16: the section is
// HOW YOU COUNT IT), and inputs use the rule fields. Run 18 added WHAT
// THE EQUIPMENT SAYS (kg or lb) under it; run 20b adds ONE SIDE AT A
// TIME under that (a rep done on each side; volume counts both).

import React, { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  MobileInput,
  MobilePrimaryButton,
  MobileSheet,
} from '../MobilePremium';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP, PRESS_DIP_PLATE } from '../../constants';
import {
  COPY_MULTIPLY,
  MAX_SETUP_LABEL_LENGTH,
  WorkoutService,
  fromTotalLoadKg,
  isLoadBasisLocked,
  normalizeSetupLabel,
  setupKey,
  totalLoadKg,
  type EffortRating,
  type LoadBasis,
  type SetupSummary,
  type SideWord,
} from '../../services';
import { useAuthStore, useIsOnline } from '../../stores';
import {
  fromDisplayWeight,
  joinFacts,
  logger,
  roundDisplayWeight,
  toDisplayWeight,
  type WeightUnit,
} from '../../utils';
import type {
  RelabelCounts,
  TrackedRelabelResult,
} from '../../utils/supabase/repositories';
import { SetupSentenceText, type SetupSentencePart } from './SetupRelabelSheet';

const MS_PER_DAY = 86_400_000;
const SHEET_VIEWPORT_RATIO = 0.85;
const SHEET_CHROME_RESERVE = 120;
const SHEET_SCROLL_CAP = 560;
const SHEET_SCROLL_MIN = 160;
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

export const OFFLINE_FIRST_SETUP_MESSAGE =
  'Offline. Earlier plain lifts stay plain until Settings.';

export interface FirstSetupTransitionGuardArgs {
  isAuthenticated: boolean;
  isOnline: boolean;
  loggedSetsCount: number;
  setups: ReadonlyArray<SetupSummary>;
  newSetupLabel: string | null;
}

export interface FirstSetupRelabelOutcome {
  choice: 'same_setup' | 'name_old';
  exerciseName: string;
  /** The newly created setup applied to today's station. */
  newSetup: { setupLabel: string; loadBasis: LoadBasis };
  /** The label written onto earlier plain lifts in history. */
  relabelTarget: string;
  result: TrackedRelabelResult;
}

/** True when a movement's history has zero named setups and at least one plain lift with sets. */
export function hasPlainOnlyHistory(setups: ReadonlyArray<SetupSummary>): boolean {
  const namedCount = setups.filter((item) => item.label !== null).length;
  if (namedCount > 0) return false;
  const plainSummary = setups.find((item) => item.label === null);
  return (plainSummary?.instanceCount ?? 0) > 0;
}

/**
 * Exact guard for the first-setup transition step (D1):
 * signed in, online, 0 sets logged on the lift, plain-only history, and a valid new setup name.
 */
export function shouldPromptFirstSetupTransition(
  args: FirstSetupTransitionGuardArgs,
): boolean {
  if (!args.isAuthenticated) return false;
  if (!args.isOnline) return false;
  if (args.loggedSetsCount > 0) return false;
  if (normalizeSetupLabel(args.newSetupLabel) === null) return false;
  return hasPlainOnlyHistory(args.setups);
}

/** True when the offline honest-line notice should print on Floor instead of the step (D4). */
export function shouldNotifyOfflineFirstSetup(
  args: FirstSetupTransitionGuardArgs,
): boolean {
  if (!args.isAuthenticated) return false;
  if (args.isOnline) return false;
  if (args.loggedSetsCount > 0) return false;
  if (normalizeSetupLabel(args.newSetupLabel) === null) return false;
  return hasPlainOnlyHistory(args.setups);
}

export function formatEarlierLiftsPrompt(liftsWithSets: number): string {
  return liftsWithSets === 1
    ? '1 earlier lift has no setup.'
    : `${liftsWithSets} earlier lifts have no setup.`;
}

export function formatLastPlainFact(
  plainSummary: SetupSummary | null,
  unit: WeightUnit,
): string | null {
  if (
    !plainSummary ||
    plainSummary.lastWeightKg == null ||
    plainSummary.lastWeightKg <= 0 ||
    plainSummary.lastReps <= 0
  ) {
    return null;
  }
  const weight = roundDisplayWeight(toDisplayWeight(plainSummary.lastWeightKg, unit));
  const unitSuffix = plainSummary.basis === 'per-side' ? `${unit} per hand` : unit;
  return `Last plain: ${weight}${COPY_MULTIPLY}${plainSummary.lastReps} ${unitSuffix}`;
}

export function formatSameSetupSubline(newLabel: string): SetupSentencePart[] {
  return [
    { kind: 'text', value: 'Earlier plain lifts count as ' },
    { kind: 'name', value: newLabel },
    { kind: 'text', value: '. Plan and graph continue.' },
  ];
}

export function formatFirstSetupFloorNote(outcome: FirstSetupRelabelOutcome): {
  parts: SetupSentencePart[];
  isPartial: boolean;
  canUndo: boolean;
} {
  if (!outcome.result.complete) {
    const landed = outcome.result.changed.length;
    const left = outcome.result.failed.length;
    const parts: SetupSentencePart[] =
      outcome.choice === 'same_setup'
        ? [
            {
              kind: 'text',
              value:
                landed === 1
                  ? 'Partially moved 1 plain lift to '
                  : `Partially moved ${landed} plain lifts to `,
            },
            { kind: 'name', value: outcome.relabelTarget },
            { kind: 'text', value: ` (${left} left).` },
          ]
        : [
            {
              kind: 'text',
              value:
                landed === 1
                  ? 'Partially named 1 earlier lift '
                  : `Partially named ${landed} earlier lifts `,
            },
            { kind: 'name', value: outcome.relabelTarget },
            { kind: 'text', value: ` (${left} left).` },
          ];
    return {
      parts,
      isPartial: true,
      canUndo: landed > 0,
    };
  }

  if (outcome.result.total === 0) {
    return {
      parts: [{ kind: 'text', value: 'No earlier plain lifts matched. Nothing changed.' }],
      isPartial: false,
      canUndo: false,
    };
  }

  const count = outcome.result.liftsWithSets;
  const parts: SetupSentencePart[] =
    outcome.choice === 'same_setup'
      ? [
          {
            kind: 'text',
            value: count === 1 ? 'Moved 1 plain lift to ' : `Moved ${count} plain lifts to `,
          },
          { kind: 'name', value: outcome.relabelTarget },
          { kind: 'text', value: '.' },
        ]
      : [
          {
            kind: 'text',
            value: count === 1 ? 'Named 1 earlier lift ' : `Named ${count} earlier lifts `,
          },
          { kind: 'name', value: outcome.relabelTarget },
          { kind: 'text', value: '.' },
        ];
  return {
    parts,
    isPartial: false,
    canUndo: outcome.result.changed.length > 0,
  };
}

export interface BasisFigureLines {
  /** Under `Total`: `you carry 56 lb`. */
  total: string;
  /** Under `Per hand`: `28 lb in each, 56 lb total`. */
  perHand: string;
}

/**
 * run 16 - the section's two figure lines, in `unit` (run 18b: the station
 * unit, the setup's else the lifter's): a figure read in `basis` (kg,
 * stored), said as the total and as one of two equal weights, both through
 * the app's formatter. Null when there is no figure to say (no history,
 * nothing typed).
 */
export function setupBasisFigureLines(args: {
  figureKg: number | null;
  basis: LoadBasis;
  unit: WeightUnit;
}): BasisFigureLines | null {
  if (args.figureKg == null || !Number.isFinite(args.figureKg) || args.figureKg <= 0) return null;
  const totalKg = totalLoadKg(args.figureKg, args.basis);
  const total = roundDisplayWeight(toDisplayWeight(totalKg, args.unit));
  const perHand = roundDisplayWeight(toDisplayWeight(fromTotalLoadKg(totalKg, 'per-side'), args.unit));
  return {
    total: `you carry ${total} ${args.unit}`,
    perHand: `${perHand} ${args.unit} in each, ${total} ${args.unit} total`,
  };
}

/** Run 20b - the two cells of ONE SIDE AT A TIME in the lift's own
 *  words: the side's word plus `at a time` (`Each leg at a time`), and
 *  `Both together`. */
export function setupSidesLabels(side: SideWord): { each: string; both: string } {
  const word = side.charAt(0).toUpperCase() + side.slice(1);
  return { each: `${word} at a time`, both: 'Both together' };
}

/** Run 20b - the meta line under the sides segment, by the selection. */
export const SIDES_META_EACH = 'A rep is done on each side. Volume counts both.';
export const SIDES_META_BOTH = 'Both sides work in every rep.';

export interface SetupSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exerciseName: string;
  /** Catalog modality (barbell locks the basis switch to total). */
  modality?: string;
  /** Current station's setup label (null = plain). */
  currentSetupLabel: string | null;
  /** Current station's load basis. */
  currentLoadBasis: LoadBasis;
  /** run 16 - the station's typed figure, in the station's unit
   *  (`currentLoadUnit`), read in `currentLoadBasis`. The section's figure
   *  lines fall back to it when the setup has no history. */
  armedWeight?: number | null;
  /** run 18 - the station's current unit: the unit printed on the
   *  equipment (the setup's, else the lifter's). WHAT THE EQUIPMENT SAYS
   *  shows it selected. Defaults to `unit` (D4: nothing new on its own). */
  currentLoadUnit?: WeightUnit;
  /** run 18 - called when the lifter picks the equipment's unit (kg or lb). */
  onChangeLoadUnit?: (unit: WeightUnit) => void;
  /** Current station's free note (editable). */
  note: string | null;
  /** Movement's setups from deriveSetupList. */
  setups: ReadonlyArray<SetupSummary>;
  /** Display weight unit ('lb' | 'kg'). */
  unit: WeightUnit;
  /** Reference timestamp for recency tokens (defaults to Date.now()). */
  nowMs?: number;
  /** Logged set count on the current station (informs D6 new-block note). */
  loggedSetsCount?: number;
  /** Logged set count across all draft blocks of this movement (defaults to loggedSetsCount). */
  movementLoggedSetsCount?: number;
  /** Optional auth override (defaults to useAuthStore authenticated + userId). */
  isAuthenticated?: boolean;
  /** Optional connectivity override (defaults to useIsOnline()). */
  isOnline?: boolean;
  /** Called when the user selects an existing, plain, or newly typed setup. */
  onSelectSetup: (next: { setupLabel: string | null; loadBasis: LoadBasis }) => void;
  /** Called after SAME SETUP or NAME OLD LIFTS completes a tracked relabel write. */
  onFirstSetupRelabeled?: (outcome: FirstSetupRelabelOutcome) => void | Promise<void>;
  /** Called when offline prevents the first-setup transition step on a plain-only lift (D4). */
  onOfflineFirstSetup?: (next: { setupLabel: string; loadBasis: LoadBasis }) => void;
  /** Called when the user switches load basis (disabled when barbell locked). */
  onChangeLoadBasis: (basis: LoadBasis) => void;
  /** run 20b - the station's sides, resolved once (the setup's, else the
   *  lift's default): ONE SIDE AT A TIME shows it selected. Defaults to
   *  false (D3: a bilateral lifter sees `Both together`, nothing else new). */
  currentEachSide?: boolean;
  /** run 20b - the lift's own word for the side (`each leg`, `each arm`,
   *  else `each side`): the first cell's label. Defaults to `each side`. */
  sideWord?: SideWord;
  /** run 20b - called when the lifter picks a side (true: one side at a
   *  time, false: both together). */
  onChangeEachSide?: (eachSide: boolean) => void;
  /** Called when the user edits the station note. */
  onChangeNote: (note: string | null) => void;
  /** Called by "Fix past sets" (d22) — shown only when the current
   *  setup is per hand and has logged sets; the host opens the shared
   *  relabel sheet on the LOAD BASIS section. */
  onFixPastSets?: () => void;
  testID?: string;
}

function formatVerdictToken(rating: EffortRating | null): string {
  if (rating === 'light') return 'too light';
  if (rating === 'right') return 'just right';
  if (rating === 'heavy') return 'too heavy';
  return 'unrated';
}

function formatRecencyToken(isoDate: string, nowMs: number): string {
  const sessionDate = new Date(isoDate);
  const nowDate = new Date(nowMs);
  if (Number.isNaN(sessionDate.getTime()) || Number.isNaN(nowDate.getTime())) {
    return 'today';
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
  if (days === 0) return 'today';
  if (days < 7) return SHORT_WEEKDAYS[sessionDate.getDay()];
  return `${SHORT_MONTHS[sessionDate.getMonth()]} ${sessionDate.getDate()}`;
}

export function SetupSheet({
  open,
  onOpenChange,
  exerciseName,
  modality = '',
  currentSetupLabel,
  currentLoadBasis,
  armedWeight = null,
  currentLoadUnit,
  note,
  setups,
  unit,
  nowMs,
  loggedSetsCount = 0,
  movementLoggedSetsCount,
  isAuthenticated,
  isOnline,
  onSelectSetup,
  onFirstSetupRelabeled,
  onOfflineFirstSetup,
  onChangeLoadBasis,
  onChangeLoadUnit,
  currentEachSide = false,
  sideWord: sideWordProp = 'each side',
  onChangeEachSide,
  onChangeNote,
  onFixPastSets,
  testID,
}: SetupSheetProps) {
  const { colors } = useAppTheme();
  const { height: windowHeight } = useWindowDimensions();
  const storeAuthStatus = useAuthStore((s) => s.status);
  const storeUserId = useAuthStore((s) => s.userId);
  const storeOnline = useIsOnline();
  const authenticated =
    isAuthenticated ?? (storeAuthStatus === 'authenticated' && Boolean(storeUserId));
  const online = isOnline ?? storeOnline;
  const effectiveLoggedSetsCount = movementLoggedSetsCount ?? loggedSetsCount;

  const tid = testID ?? 'setup-sheet';
  // "Fix past sets" shows only for a per-hand setup that has logged
  // sets in history (its summary counts the rows with sets).
  const currentSetupSummary = setups.find(
    (item) => item.key === setupKey(exerciseName, currentSetupLabel),
  );
  const showFixPastSets =
    currentLoadBasis === 'per-side' && (currentSetupSummary?.instanceCount ?? 0) > 0;
  // run 16 — the figure lines: this setup's latest top-set figure, else
  // the station's typed figure (read in the station's basis), else none.
  // run 18 - the station's unit (the setup's, else the lifter's): the
  // typed figure is read in it, whatever unit the figure lines then say.
  // run 18b - the lines say it in the station unit too: every figure on
  // this sheet about this station speaks the one unit, once from kg.
  const stationUnit: WeightUnit = currentLoadUnit ?? unit;
  const basisFigureLines = setupBasisFigureLines({
    figureKg:
      currentSetupSummary?.lastWeightKg != null && currentSetupSummary.lastWeightKg > 0
        ? currentSetupSummary.lastWeightKg
        : armedWeight != null
          ? fromDisplayWeight(armedWeight, stationUnit)
          : null,
    basis:
      currentSetupSummary?.lastWeightKg != null && currentSetupSummary.lastWeightKg > 0
        ? currentSetupSummary.basis
        : currentLoadBasis,
    unit: stationUnit,
  });
  const [newLabel, setNewLabel] = useState('');
  const [step, setStep] = useState<'list' | 'earlier_lifts'>('list');
  const [pendingSetup, setPendingSetup] = useState<{
    setupLabel: string;
    loadBasis: LoadBasis;
  } | null>(null);
  const [exactCounts, setExactCounts] = useState<RelabelCounts | null>(null);
  const [nameOldExpanded, setNameOldExpanded] = useState(false);
  const [oldNameDraft, setOldNameDraft] = useState('');
  const [busyChoice, setBusyChoice] = useState<'same_setup' | 'name_old' | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  const busy = busyChoice !== null;

  const resetTransitionState = () => {
    setStep('list');
    setPendingSetup(null);
    setExactCounts(null);
    setNameOldExpanded(false);
    setOldNameDraft('');
    setBusyChoice(null);
    setStepError(null);
  };

  useEffect(() => {
    if (open) {
      setNewLabel('');
      setStep('list');
      setPendingSetup(null);
      setExactCounts(null);
      setNameOldExpanded(false);
      setOldNameDraft('');
      setBusyChoice(null);
      setStepError(null);
    }
  }, [open, exerciseName]);

  // Fetch exact all-time plain lift count once the transition step enters.
  // Prints nothing for the count while loading (Pass 13 delta 3).
  useEffect(() => {
    if (!open || step !== 'earlier_lifts' || !online) return;
    let cancelled = false;
    setExactCounts(null);
    void WorkoutService.countSetupRows(exerciseName, null)
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          setExactCounts(res.data);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          logger.warn('queries', 'countSetupRows for first-setup step failed:', e);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, step, online, exerciseName]);

  const referenceNow = nowMs ?? Date.now();
  const basisLocked = isLoadBasisLocked(modality);
  const currentKey = setupKey(exerciseName, currentSetupLabel);
  const hasPlainInHistory = setups.some((item) => item.label === null);
  const plainSummary = setups.find((item) => item.label === null) ?? null;
  const normalizedDraft = normalizeSetupLabel(newLabel);
  const normalizedOldName = normalizeSetupLabel(oldNameDraft);
  const lastPlainFact = formatLastPlainFact(plainSummary, unit);
  const scrollMaxHeight = Math.max(
    SHEET_SCROLL_MIN,
    Math.min(
      SHEET_SCROLL_CAP,
      Math.floor(windowHeight * SHEET_VIEWPORT_RATIO) - SHEET_CHROME_RESERVE,
    ),
  );

  const handleChoose = (label: string | null, basis: LoadBasis) => {
    const resolvedBasis: LoadBasis = basisLocked ? 'total' : basis;
    onSelectSetup({ setupLabel: label, loadBasis: resolvedBasis });
    onOpenChange(false);
  };

  const handleCreateNew = () => {
    if (!normalizedDraft) return;
    const matchKey = setupKey(exerciseName, normalizedDraft);
    const existing = setups.find((item) => item.key === matchKey);
    const basis: LoadBasis = basisLocked
      ? 'total'
      : (existing?.basis ?? currentLoadBasis);

    const guardArgs: FirstSetupTransitionGuardArgs = {
      isAuthenticated: authenticated,
      isOnline: online,
      loggedSetsCount: effectiveLoggedSetsCount,
      setups,
      newSetupLabel: normalizedDraft,
    };

    if (shouldPromptFirstSetupTransition(guardArgs)) {
      setPendingSetup({ setupLabel: normalizedDraft, loadBasis: basis });
      setStep('earlier_lifts');
      setNameOldExpanded(false);
      setOldNameDraft('');
      setStepError(null);
      setExactCounts(null);
      setNewLabel('');
      return;
    }

    const next = { setupLabel: normalizedDraft, loadBasis: basis };
    onSelectSetup(next);
    if (shouldNotifyOfflineFirstSetup(guardArgs)) {
      onOfflineFirstSetup?.(next);
    }
    setNewLabel('');
    onOpenChange(false);
  };

  const handleLeavePlain = () => {
    if (busy) return;
    const chosen = pendingSetup;
    resetTransitionState();
    if (chosen) {
      onSelectSetup(chosen);
    }
    onOpenChange(false);
  };

  const handleSheetOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (busy) return;
      if (step === 'earlier_lifts' && pendingSetup !== null) {
        handleLeavePlain();
        return;
      }
      resetTransitionState();
    }
    onOpenChange(nextOpen);
  };

  const handleSameSetup = async () => {
    if (!pendingSetup || busy || !online) return;
    setBusyChoice('same_setup');
    setStepError(null);
    try {
      const res = await WorkoutService.relabelSetupTracked(
        exerciseName,
        null,
        pendingSetup.setupLabel,
      );
      if (!res.success) {
        setStepError('Could not update earlier lifts. Please try again.');
        return;
      }
      const outcome: FirstSetupRelabelOutcome = {
        choice: 'same_setup',
        exerciseName,
        newSetup: pendingSetup,
        relabelTarget: pendingSetup.setupLabel,
        result: res.data,
      };
      if (onFirstSetupRelabeled) {
        await onFirstSetupRelabeled(outcome);
      } else {
        onSelectSetup(pendingSetup);
      }
      resetTransitionState();
      onOpenChange(false);
    } catch (e) {
      logger.warn('mutations', 'first-setup same_setup relabel failed:', e);
      setStepError('Could not update earlier lifts. Please try again.');
    } finally {
      setBusyChoice(null);
    }
  };

  const handleSaveOldName = async () => {
    if (!pendingSetup || !normalizedOldName || busy || !online) return;
    setBusyChoice('name_old');
    setStepError(null);
    try {
      const res = await WorkoutService.relabelSetupTracked(
        exerciseName,
        null,
        normalizedOldName,
      );
      if (!res.success) {
        setStepError('Could not update earlier lifts. Please try again.');
        return;
      }
      const outcome: FirstSetupRelabelOutcome = {
        choice: 'name_old',
        exerciseName,
        newSetup: pendingSetup,
        relabelTarget: normalizedOldName,
        result: res.data,
      };
      if (onFirstSetupRelabeled) {
        await onFirstSetupRelabeled(outcome);
      } else {
        onSelectSetup(pendingSetup);
      }
      resetTransitionState();
      onOpenChange(false);
    } catch (e) {
      logger.warn('mutations', 'first-setup name_old relabel failed:', e);
      setStepError('Could not update earlier lifts. Please try again.');
    } finally {
      setBusyChoice(null);
    }
  };

  return (
    <MobileSheet
      open={open}
      onOpenChange={handleSheetOpenChange}
      showHandle={false}
      showCloseButton={false}
      testID={tid}
    >
      <ScrollView
        style={[styles.plate, { backgroundColor: colors.card, maxHeight: scrollMaxHeight }]}
        contentContainerStyle={styles.plateContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        testID={`${tid}-scroll`}
      >
        {step === 'earlier_lifts' && pendingSetup !== null ? (
          <View style={styles.transitionBody} testID={`${tid}-earlier-step`}>
            <View style={styles.transitionHeader}>
              <Text style={[styles.eyebrow, { color: colors.textMuted }]}>
                EARLIER LIFTS
              </Text>
              <Text style={[styles.movementName, { color: colors.text }]}>
                {exerciseName}
              </Text>
            </View>

            <View style={styles.transitionFacts}>
              {exactCounts !== null ? (
                <Text
                  style={[styles.promptLine, { color: colors.text }]}
                  testID={`${tid}-earlier-count`}
                >
                  {formatEarlierLiftsPrompt(exactCounts.liftsWithSets)}
                </Text>
              ) : null}
              {lastPlainFact !== null ? (
                <Text
                  style={[styles.lastPlainLine, { color: colors.textSecondary }]}
                  testID={`${tid}-earlier-last`}
                >
                  {lastPlainFact}
                </Text>
              ) : null}
            </View>

            {!online ? (
              <Text
                style={[styles.stepNotice, { color: colors.textSecondary }]}
                testID={`${tid}-earlier-offline`}
              >
                Offline. Reconnect to update earlier lifts.
              </Text>
            ) : null}

            {stepError !== null ? (
              <Text
                style={[styles.stepError, { color: colors.brandText }]}
                testID={`${tid}-earlier-error`}
              >
                {stepError}
              </Text>
            ) : null}

            <View style={styles.choiceList} testID={`${tid}-earlier-choices`}>
              {/* Option 1: SAME SETUP */}
              <Pressable
                onPress={() => void handleSameSetup()}
                disabled={busy || !online}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || !online }}
                accessibilityLabel={`Same setup. Earlier plain lifts count as ${pendingSetup.setupLabel}. Plan and graph continue.`}
                style={({ pressed }) => [
                  styles.choiceCard,
                  { borderColor: colors.border },
                  busy || !online ? styles.choiceDisabled : null,
                  pressed && !busy && online ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`${tid}-choice-same`}
              >
                <Text style={[styles.choiceTitle, { color: colors.text }]}>
                  {busyChoice === 'same_setup' ? 'SAVING' : 'SAME SETUP'}
                </Text>
                <SetupSentenceText
                  parts={formatSameSetupSubline(pendingSetup.setupLabel)}
                  style={[styles.choiceSubline, { color: colors.textSecondary }]}
                  testID={`${tid}-choice-same-subline`}
                />
              </Pressable>

              {/* Option 2: NAME OLD LIFTS */}
              <View style={styles.choiceGroup}>
                <Pressable
                  onPress={() => {
                    if (busy || !online) return;
                    setNameOldExpanded((prev) => !prev);
                    setStepError(null);
                  }}
                  disabled={busy || !online}
                  accessibilityRole="button"
                  accessibilityState={{
                    expanded: nameOldExpanded,
                    disabled: busy || !online,
                  }}
                  accessibilityLabel="Name old lifts. Give the earlier lifts their own name."
                  style={({ pressed }) => [
                    styles.choiceCard,
                    { borderColor: colors.border },
                    busy || !online ? styles.choiceDisabled : null,
                    pressed && !busy && online ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID={`${tid}-choice-name-old`}
                >
                  <Text style={[styles.choiceTitle, { color: colors.text }]}>
                    NAME OLD LIFTS
                  </Text>
                  <Text style={[styles.choiceSubline, { color: colors.textSecondary }]}>
                    Give the earlier lifts their own name.
                  </Text>
                </Pressable>

                {nameOldExpanded ? (
                  <View
                    style={[styles.nameOldPanel, { borderColor: colors.border }]}
                    testID={`${tid}-name-old-panel`}
                  >
                    <MobileInput
                      label="Old setup name"
                      value={oldNameDraft}
                      onChangeText={(text) => {
                        setOldNameDraft(text);
                        if (stepError) setStepError(null);
                      }}
                      onSubmitEditing={() => void handleSaveOldName()}
                      maxLength={MAX_SETUP_LABEL_LENGTH}
                      placeholder="e.g. single pulley"
                      testID={`${tid}-old-name-input`}
                    />
                    <MobilePrimaryButton
                      onPress={() => void handleSaveOldName()}
                      disabled={!online || busy || normalizedOldName === null}
                      testID={`${tid}-old-name-submit`}
                    >
                      {busyChoice === 'name_old' ? 'Saving' : 'Save old name'}
                    </MobilePrimaryButton>
                  </View>
                ) : null}
              </View>

              {/* Option 3: LEAVE PLAIN (safe skip, equal weight) */}
              <Pressable
                onPress={handleLeavePlain}
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                accessibilityLabel="Leave plain"
                style={({ pressed }) => [
                  styles.choiceCard,
                  { borderColor: colors.border },
                  busy ? styles.choiceDisabled : null,
                  pressed && !busy ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`${tid}-choice-leave-plain`}
              >
                <Text style={[styles.choiceTitle, { color: colors.text }]}>
                  LEAVE PLAIN
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <Text style={[styles.eyebrow, { color: colors.textMuted }]}>SETUP</Text>
            <Text style={[styles.movementName, { color: colors.text }]}>
              {exerciseName}
            </Text>
            {loggedSetsCount > 0 ? (
              <Text style={[styles.splitHint, { color: colors.textMuted }]}>
                Switching setup starts a new station block. Logged sets stay on the current block.
              </Text>
            ) : null}

            {/* Existing setups from history + plain choice */}
            <View style={styles.section}>
              <Text style={[styles.eyebrow, { color: colors.textMuted }]}>YOUR SETUPS</Text>
              {setups.map((item, i) => {
                const isCurrent = item.key === currentKey;
                const displayName = item.label ?? 'Plain';
                // run 18b - every row's figure in the station unit (the
                // setup's, else the lifter's), converted once from
                // kilograms through the dock's formatter; no unit word.
                const weightToken =
                  item.lastWeightKg != null && item.lastReps > 0
                    ? item.lastWeightKg > 0
                      ? `${roundDisplayWeight(toDisplayWeight(item.lastWeightKg, stationUnit))} ${COPY_MULTIPLY} ${item.lastReps}`
                      : `${COPY_MULTIPLY} ${item.lastReps}`
                    : null;
                const metaLine = joinFacts([
                  weightToken,
                  formatVerdictToken(item.lastRating),
                  formatRecencyToken(item.lastAt, referenceNow),
                ]);
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => handleChoose(item.label, item.basis)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isCurrent }}
                    accessibilityLabel={`${displayName}${isCurrent ? ', current' : ''}, ${metaLine}`}
                    style={({ pressed }) => [
                      styles.setupRow,
                      isCurrent
                        ? [styles.setupRowCurrent, { borderColor: colors.brand }]
                        : [styles.setupRowIdle, { borderBottomColor: colors.border }],
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID={`${tid}-option-${i}`}
                  >
                    <View style={styles.setupRowHead}>
                      <Text
                        style={[styles.setupRowName, { color: colors.text }]}
                      >
                        {displayName}
                      </Text>
                      {isCurrent ? (
                        <Text
                          style={[styles.currentMark, { color: colors.brandText }]}
                          testID={`${tid}-current-mark`}
                        >
                          CURRENT
                        </Text>
                      ) : null}
                    </View>
                    <Text style={[styles.setupRowMeta, { color: colors.textSecondary }]}>
                      {metaLine}
                    </Text>
                  </Pressable>
                );
              })}

              {hasPlainInHistory ? null : (
                <Pressable
                  onPress={() => handleChoose(null, currentLoadBasis)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: currentSetupLabel === null }}
                  accessibilityLabel={`Plain setup${currentSetupLabel === null ? ', current' : ''}`}
                  style={({ pressed }) => [
                    styles.setupRow,
                    currentSetupLabel === null
                      ? [styles.setupRowCurrent, { borderColor: colors.brand }]
                      : [styles.setupRowIdle, { borderBottomColor: colors.border }],
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID={`${tid}-option-plain`}
                >
                  <View style={styles.setupRowHead}>
                    <Text style={[styles.setupRowName, { color: colors.text }]}>
                      Plain
                    </Text>
                    {currentSetupLabel === null ? (
                      <Text
                        style={[styles.currentMark, { color: colors.brandText }]}
                        testID={`${tid}-current-mark`}
                      >
                        CURRENT
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[styles.setupRowMeta, { color: colors.textSecondary }]}>
                    No setup label
                  </Text>
                </Pressable>
              )}
            </View>

            {/* New setup input (rule field from run 2; same 48-char cap + normalization) */}
            <View style={styles.section}>
              <MobileInput
                label="New setup"
                value={newLabel}
                onChangeText={setNewLabel}
                onSubmitEditing={handleCreateNew}
                maxLength={MAX_SETUP_LABEL_LENGTH}
                placeholder="e.g. dual pulley, rope"
                testID={`${tid}-new-input`}
              />
              <View style={styles.actionGap} />
              <MobilePrimaryButton
                onPress={handleCreateNew}
                disabled={normalizedDraft === null}
                testID={`${tid}-new-submit`}
              >
                Use new setup
              </MobilePrimaryButton>
            </View>

            {/* How you count it (D7 — restyled segment control; locked on
                barbell). run 16: each cell says the result in the lifter's
                own figures under its label; the static sentence is gone. */}
            <View style={styles.section}>
              <Text
                style={[styles.eyebrow, { color: colors.textMuted }]}
                testID={`${tid}-basis-eyebrow`}
              >
                HOW YOU COUNT IT
              </Text>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Load basis"
                style={[
                  styles.basisTrack,
                  {
                    borderColor: colors.border,
                    backgroundColor: 'transparent',
                  },
                  basisLocked ? styles.basisDisabled : null,
                ]}
                testID={`${tid}-basis-switch`}
              >
                {([
                  { value: 'total' as const, label: 'Total' },
                  { value: 'per-side' as const, label: 'Per hand' },
                ]).map((opt, idx) => {
                  const selected = currentLoadBasis === opt.value;
                  const disabled = basisLocked;
                  return (
                    <Pressable
                      key={opt.value}
                      disabled={disabled}
                      onPress={() => {
                        if (disabled || selected) return;
                        onChangeLoadBasis(opt.value);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected, disabled }}
                      accessibilityLabel={
                        disabled
                          ? `${opt.label}, locked for barbell`
                          : `Load basis ${opt.label}${selected ? ', selected' : ''}`
                      }
                      style={({ pressed }) => [
                        styles.basisCell,
                        {
                          backgroundColor: selected ? colors.brand : 'transparent',
                          borderLeftWidth: idx > 0 ? 1 : 0,
                          borderLeftColor: colors.border,
                        },
                        pressed && !disabled ? { opacity: PRESS_DIP_PLATE } : null,
                      ]}
                      testID={`${tid}-basis-${opt.value}`}
                    >
                      <Text
                        style={[
                          styles.basisCellText,
                          { color: selected ? colors.textOnBrand : colors.text },
                        ]}
                        numberOfLines={1}
                        testID={`${tid}-basis-${opt.value}-label`}
                      >
                        {opt.label}
                      </Text>
                      {basisFigureLines ? (
                        <Text
                          style={[
                            styles.basisCellFigure,
                            {
                              color: selected ? colors.textOnBrand : colors.textSecondary,
                            },
                          ]}
                          testID={`${tid}-basis-${opt.value}-figure`}
                        >
                          {opt.value === 'total' ? basisFigureLines.total : basisFigureLines.perHand}
                        </Text>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
              {basisLocked ? (
                <Text style={[styles.basisLockNote, { color: colors.textMuted }]}>
                  Barbell exercises always log total weight.
                </Text>
              ) : null}
              {/* FIX PAST SETS (d22) — the way in from the gym floor: a
                  per-hand setup with logged sets can have its whole
                  history re-read. One text button in the kit's grammar. */}
              {showFixPastSets && onFixPastSets ? (
                <Pressable
                  onPress={onFixPastSets}
                  accessibilityRole="button"
                  accessibilityLabel="Fix past sets"
                  style={({ pressed }) => [
                    styles.textButton,
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID="stage-setup-sheet-basis-fix"
                >
                  <Text style={[styles.textButtonWord, { color: colors.text }]}>
                    Fix past sets
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {/* WHAT THE EQUIPMENT SAYS (run 18) - the unit printed on the
                equipment, kg or lb, never locked: the figure the lifter
                types is the one on the plates. The basis segment's own
                component and style, one meta line under it. */}
            <View style={styles.section}>
              <Text
                style={[styles.eyebrow, { color: colors.textMuted }]}
                testID={`${tid}-unit-eyebrow`}
              >
                WHAT THE EQUIPMENT SAYS
              </Text>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Equipment unit"
                style={[
                  styles.basisTrack,
                  { borderColor: colors.border, backgroundColor: 'transparent' },
                ]}
                testID={`${tid}-unit-switch`}
              >
                {(['kg', 'lb'] as const).map((opt, idx) => {
                  const selected = stationUnit === opt;
                  return (
                    <Pressable
                      key={opt}
                      onPress={() => {
                        if (selected) return;
                        onChangeLoadUnit?.(opt);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Equipment unit ${opt}${selected ? ', selected' : ''}`}
                      style={({ pressed }) => [
                        styles.basisCell,
                        {
                          backgroundColor: selected ? colors.brand : 'transparent',
                          borderLeftWidth: idx > 0 ? 1 : 0,
                          borderLeftColor: colors.border,
                        },
                        pressed ? { opacity: PRESS_DIP_PLATE } : null,
                      ]}
                      testID={`${tid}-unit-${opt}`}
                    >
                      <Text
                        style={[
                          styles.basisCellText,
                          { color: selected ? colors.textOnBrand : colors.text },
                        ]}
                        numberOfLines={1}
                        testID={`${tid}-unit-${opt}-label`}
                      >
                        {opt}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text
                style={[styles.unitMeta, { color: colors.textMuted }]}
                testID={`${tid}-unit-meta`}
              >
                The number you type is the one printed on the equipment.
              </Text>
            </View>

            {/* ONE SIDE AT A TIME (run 20b) - whether a rep is done on each
                side, so volume counts both. The unit segment's own
                component and style (D4), the first cell in the lift's own
                words, one meta line under it by the selection. Choosing
                changes the station in place: the typed figure stays what
                one hand holds or what both hold, the sets stay, no block
                starts and no history is written. */}
            <View style={styles.section}>
              <Text
                style={[styles.eyebrow, { color: colors.textMuted }]}
                testID={`${tid}-sides-eyebrow`}
              >
                ONE SIDE AT A TIME
              </Text>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Sides"
                style={[
                  styles.basisTrack,
                  { borderColor: colors.border, backgroundColor: 'transparent' },
                ]}
                testID={`${tid}-sides-switch`}
              >
                {([
                  { value: true, label: setupSidesLabels(sideWordProp).each, id: 'each' },
                  { value: false, label: setupSidesLabels(sideWordProp).both, id: 'both' },
                ]).map((opt, idx) => {
                  const selected = currentEachSide === opt.value;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => {
                        if (selected) return;
                        onChangeEachSide?.(opt.value);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Sides ${opt.label.charAt(0).toLowerCase()}${opt.label.slice(1)}${selected ? ', selected' : ''}`}
                      style={({ pressed }) => [
                        styles.basisCell,
                        {
                          backgroundColor: selected ? colors.brand : 'transparent',
                          borderLeftWidth: idx > 0 ? 1 : 0,
                          borderLeftColor: colors.border,
                        },
                        pressed ? { opacity: PRESS_DIP_PLATE } : null,
                      ]}
                      testID={`${tid}-sides-${opt.id}`}
                    >
                      <Text
                        style={[
                          styles.basisCellText,
                          { color: selected ? colors.textOnBrand : colors.text },
                        ]}
                        testID={`${tid}-sides-${opt.id}-label`}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text
                style={[styles.unitMeta, { color: colors.textMuted }]}
                testID={`${tid}-sides-meta`}
              >
                {currentEachSide ? SIDES_META_EACH : SIDES_META_BOTH}
              </Text>
            </View>

            {/* Station note (D10 — rule field from run 2) */}
            <View style={styles.section}>
              <MobileInput
                label="Station note"
                value={note ?? ''}
                onChangeText={(text) => onChangeNote(text.length > 0 ? text : null)}
                placeholder="Seat height, pin hole, cues"
                testID={`${tid}-note-input`}
              />
            </View>
          </>
        )}
      </ScrollView>
    </MobileSheet>
  );
}

const styles = StyleSheet.create({
  plate: {
    flexShrink: 1,
  },
  plateContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 16,
  },
  eyebrow: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  // THE TEXT BUTTON — the label style in ink, 44 tall.
  textButton: {
    height: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  textButtonWord: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  movementName: {
    ...theme.typography.mobileSubtitle,
  },
  splitHint: {
    ...theme.typography.mobileLedger,
  },
  section: {
    gap: 8,
  },
  setupRow: {
    minHeight: 44,
    justifyContent: 'center',
    gap: 2,
    borderRadius: theme.shapes.tile,
  },
  setupRowIdle: {
    borderBottomWidth: 1,
    paddingVertical: 10,
  },
  setupRowCurrent: {
    borderWidth: 2,
    padding: 12,
  },
  setupRowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  setupRowName: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
  },
  currentMark: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  setupRowMeta: {
    ...theme.typography.mobileLedger,
    fontVariant: ['tabular-nums'],
  },
  actionGap: {
    height: 4,
  },
  // run 16 — the track's floor is the kit's 48; a cell's figure line may
  // wrap to two lines on the narrow phone, and the track grows to hold it.
  basisTrack: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 48,
    borderWidth: 1,
    borderRadius: theme.shapes.control,
  },
  basisCell: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.shapes.control,
  },
  basisDisabled: {
    opacity: 0.45,
  },
  basisCellText: {
    ...theme.typography.mobileLedger,
    fontWeight: '600',
  },
  // run 16 — the figure line under a cell's label: the sheet's sub-line type.
  basisCellFigure: {
    ...theme.typography.mobileMeta,
  },
  basisLockNote: {
    ...theme.typography.mobileLedger,
  },
  // run 18 - the meta line under WHAT THE EQUIPMENT SAYS: the sheet's
  // existing meta type, in the muted ink.
  unitMeta: {
    ...theme.typography.mobileMeta,
  },
  transitionBody: {
    gap: 16,
  },
  transitionHeader: {
    gap: 4,
  },
  transitionFacts: {
    gap: 4,
  },
  promptLine: {
    ...theme.typography.mobileBody,
  },
  lastPlainLine: {
    ...theme.typography.mobileMeta,
    fontVariant: ['tabular-nums'],
  },
  stepNotice: {
    ...theme.typography.mobileMeta,
  },
  stepError: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
  choiceList: {
    gap: 12,
  },
  choiceGroup: {
    gap: 10,
  },
  choiceCard: {
    minHeight: 56,
    borderWidth: 1,
    borderRadius: theme.shapes.control,
    paddingHorizontal: 14,
    paddingVertical: 12,
    justifyContent: 'center',
    gap: 4,
    backgroundColor: 'transparent',
  },
  choiceDisabled: {
    opacity: 0.45,
  },
  choiceTitle: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  choiceSubline: {
    ...theme.typography.mobileMeta,
  },
  nameOldPanel: {
    borderWidth: 1,
    borderRadius: theme.shapes.control,
    padding: 12,
    gap: 12,
  },
});

export default SetupSheet;
