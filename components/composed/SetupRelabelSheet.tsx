// components/composed/SetupRelabelSheet.tsx
// Shared sheet for renaming and merging a setup (Setup Continuity, Run B)
// and, third, for re-reading a per-hand setup's whole history in the
// other load basis (d22). Used by Settings, by Exercise Detail, and by
// the Floor's way in ("Fix past sets").
//
// Owns its own exact-count read (all time, past the 200-session cache),
// silent loading state, rename-collision detection, merge weight-gap fact
// line, offline guard, tracked write, and inline lossless UNDO result line.
// The LOAD BASIS section explains itself in the lifter's own figures —
// every load through the app's formatter with its unit word ("37.5 kg"),
// never a whole-number round (d25) — never writes on one tap (the plate
// arms first), and reports upward only that a relabel, a basis change,
// or a restore landed. Its SESSIONS list (d26) names every session the
// fix would touch, newest first, every one checked; unchecking one takes
// it out of every figure and out of the write, so a session fixed once
// is never fixed twice. Once the UNDO lands the sheet re-runs its read
// and the explain line, the fact line and both options return under
// "Restored." without reopening (d25).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  MobileCheckboxItem,
  MobileInput,
  MobilePrimaryButton,
  MobileSheet,
} from '../MobilePremium';
import { useAppTheme } from '../../context';
import { PRESS_DIP, theme } from '../../constants';
import {
  MAX_SETUP_LABEL_LENGTH,
  WorkoutService,
  fromTotalLoadKg,
  normalizeSetupLabel,
  resolveEachSide,
  sideWord,
  totalLoadKg,
  volumeLoadKg,
  type LoadBasis,
  type SideWord,
} from '../../services';
import { SYSTEM_EXERCISES } from '../../shared/exercises';
import { useIsOnline } from '../../stores';
import {
  formatLongDate,
  formatWeight,
  joinFacts,
  logger,
  type WeightUnit,
} from '../../utils';
import {
  loadBasisSnapshotOf,
  type LoadBasisChangeMode,
  type RelabelCounts,
  type SetupLoadBasisRead,
  type SetupLoadBasisSession,
  type SetupLoadBasisSummary,
  type TrackedLoadBasisResult,
  type TrackedRelabelResult,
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
/** How long the LOAD BASIS plate stays armed before it disarms itself. */
export const BASIS_ARM_WINDOW_MS = 4000;

/** The one sentence that says what is wrong, in plain words (d22). */
export const LOAD_BASIS_EXPLAIN =
  'These sets were entered per hand: the number you typed was read as one of two equal weights and doubled.';

/** Q47 — the same sentence for the other direction: history entered as
 *  a total, for a setup read per hand today. */
export const LOAD_BASIS_TOTAL_HISTORY_EXPLAIN =
  "These sets were entered as a total: the number you typed was read as the whole load. They can be read as one hand's weight instead.";
/** Printed after the LOAD BASIS undo lands. */
export const LOAD_BASIS_RESTORED_TEXT = 'Restored.';

export interface SetupRelabelRow {
  key: string;
  label: string | null;
  displayLabel: string;
  basis: LoadBasis;
  lastWeightKg: number | null;
  /** Run 20b - the setup's stored sides fact (its latest row's
   *  `each_side`), null when none: the fact line resolves it to the
   *  lift's default. No history fix for sides exists. */
  eachSide?: boolean | null;
  /** Optional formatted last load + recency (e.g. "300×10 lb · 2D AGO"). */
  metaLine?: string;
}

/** Catalog identity joins by NAME (lowercased) - the data-spine rule. Run
 *  20b: the fact line's side word reads the catalog as it is. */
const CATALOG_BY_NAME = new Map(
  SYSTEM_EXERCISES.map((e) => [e.name.toLowerCase(), e] as const),
);

/** Run 20b - the side word of a per-hand setup's fact line: the setup's
 *  stored sides fact, else the lift's default; null when the lift is not
 *  each-side (the fact line is then exactly the d22 line). */
export function relabelFactSideWord(
  exerciseName: string,
  setup: { eachSide?: boolean | null } | null,
): SideWord | null {
  const entry = CATALOG_BY_NAME.get(exerciseName.trim().toLowerCase());
  if (!resolveEachSide(setup?.eachSide ?? null, entry)) return null;
  return sideWord(entry ?? { slug: '' });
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

/** One load-basis change that landed (d22): the mode, the setup, and the
 * tracked report whose `changedRows`/`changedSets` are the exact undo. */
export interface SetupLoadBasisOutcome {
  mode: LoadBasisChangeMode;
  exerciseName: string;
  setupLabel: string | null;
  result: TrackedLoadBasisResult;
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
  /** Reported upward once a load-basis write lands (the hosts mirror the
   *  in-flight holders and invalidate what the rename path invalidates). */
  onLoadBasisChanged?: (outcome: SetupLoadBasisOutcome) => void | Promise<void>;
  /** Reported upward once the LOAD BASIS undo lands. */
  onLoadBasisRestored?: (outcome: SetupLoadBasisOutcome) => void | Promise<void>;
  /** Where the sheet opens: the top, or scrolled to LOAD BASIS (the
   *  Floor's "Fix past sets" way in). */
  initialSection?: 'top' | 'load-basis';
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

/** One load as the sheet prints it everywhere: the app's formatter in the
 *  display unit, then the unit word — "37.5 kg", "165.3 lb" (d25). */
function formatLoadWithUnit(weightKg: number, unit: WeightUnit): string {
  return `${formatWeight(weightKg, unit)} ${unit}`;
}

function formatSingleWeightForGap(
  weightKg: number,
  basis: LoadBasis,
  unit: WeightUnit,
): string {
  const base = formatLoadWithUnit(weightKg, unit);
  return basis === 'per-side' ? `${base} per hand` : base;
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
// LOAD BASIS (d22) — the copy, in the lifter's own figures
// ──────────────────────────────────────────────────────────────────────

/** The figures the section speaks in, computed at read in the display
 *  unit and printed with their unit word through the app's formatter
 *  (never a hand-rolled round, d25): the lifter's latest typed number
 *  (`weight`, "37.5 kg"), the number it becomes when halved (`half` —
 *  the same halving the write performs, `fromTotalLoadKg`), and the
 *  total it reads as today. A setup with no logged weight has none —
 *  the section stays silent. */
export function basisFigures(
  lastWeightKg: number | null,
  unit: WeightUnit,
): { weight: string; half: string; total: string; rep: string } | null {
  if (lastWeightKg == null || lastWeightKg <= 0) return null;
  return {
    weight: formatLoadWithUnit(lastWeightKg, unit),
    half: formatLoadWithUnit(fromTotalLoadKg(lastWeightKg, 'per-side'), unit),
    total: formatLoadWithUnit(totalLoadKg(lastWeightKg, 'per-side'), unit),
    // run 20b - the volume load of one rep on an each-side lift: the
    // held load, both sides counted.
    rep: formatLoadWithUnit(volumeLoadKg(lastWeightKg, 'per-side', true), unit),
  };
}

function pluralSets(count: number): string {
  return count === 1 ? '1 set' : `${count} sets`;
}

/** The fact line: "Per hand. {sets} sets in {sessions} sessions, the
 * latest {weight} per hand ({total} total)." — each figure already
 * carries its unit word (d25). */
export function formatBasisFactLine(
  summary: Pick<SetupLoadBasisSummary, 'sets' | 'sessions'>,
  figures: { weight: string; total: string; rep?: string },
  side: SideWord | null = null,
): string {
  const sessions = summary.sessions === 1 ? '1 session' : `${summary.sessions} sessions`;
  // run 20b - on an each-side lift the words follow the lift and the
  // figures are the held load and the volume of one rep: "Per hand, each
  // leg. 4 sets in 2 sessions, the latest 30 lb per hand (60 lb held,
  // 120 lb a rep)." Without a side it is exactly the d22 line.
  const head = side ? `Per hand, ${side}.` : 'Per hand.';
  const latest = side
    ? `the latest ${figures.weight} per hand (${figures.total} held, ${figures.rep} a rep)`
    : `the latest ${figures.weight} per hand (${figures.total} total)`;
  return `${head} ${pluralSets(summary.sets)} in ${sessions}, ${latest}.`;
}

/** The first option's two consequence lines (total is the app's default
 * from d23 on and matches "type what you carry", so it leads). */
export function formatBasisTotalOption(
  sets: number,
  figures: { weight: string },
): { first: string; second: string } {
  return {
    first: `${figures.weight} stays ${figures.weight} and now reads as ${figures.weight} total. Same for all ${pluralSets(sets)}.`,
    second: 'Next sessions open on total: type the weight you carry.',
  };
}

/** The second option's two consequence lines, for a lifter who thinks
 * in one hand's weight. */
export function formatBasisHalfOption(
  sets: number,
  figures: { weight: string; half: string },
): { first: string; second: string } {
  return {
    first: `${figures.weight} becomes ${figures.half} per hand (${figures.weight} total). Same for all ${pluralSets(sets)}.`,
    second: "Next sessions open per hand: type one hand's weight.",
  };
}

/** The plate's words: sentence case in source (the plate style
 * uppercases); the armed words follow the kit's "Tap again to …"
 * grammar. The plate never writes on one tap. */
export function formatBasisPlateLabel(sets: number, armed: boolean): string {
  return armed ? `Tap again to change ${pluralSets(sets)}` : `Change ${pluralSets(sets)}`;
}

/** The fact line when every session is unchecked (d26): nothing is set,
 * so nothing looks like a figure. */
export const LOAD_BASIS_NONE_PICKED = 'Per hand. No sessions picked, nothing will change.';

/** One SESSIONS row's second line (d26): the session's top set in the
 * display unit with the row's own basis word, then its set count —
 * "60 lb per hand · 4 sets". A session that logged no weight says so. */
export function formatBasisSessionLine(
  session: Pick<SetupLoadBasisSession, 'sets' | 'weightedSets' | 'latestWeightKg'>,
  unit: WeightUnit,
  basis: LoadBasis = 'per-side',
): string {
  if (session.latestWeightKg == null || session.latestWeightKg <= 0) {
    return `${pluralSets(session.sets)}, no weight`;
  }
  return `${formatSingleWeightForGap(session.latestWeightKg, basis, unit)} · ${pluralSets(session.weightedSets)}`;
}

/** One SESSIONS row's first line: the date the receipt list prints. */
export function formatBasisSessionDate(startedAt: string): string {
  const date = new Date(startedAt);
  return Number.isNaN(date.getTime()) ? '' : formatLongDate(date);
}

/** The scope's figures (d26): the included sessions (those not in
 * `excluded`, newest first), their weighted-set and session counts for
 * the fact line, the options and the plate, and the latest weight — the
 * newest INCLUDED session that logged one. Over the whole list this is
 * the read's own summary; the list is the one source either way. */
export function scopeBasisFigures(
  sessionList: ReadonlyArray<SetupLoadBasisSession>,
  excluded: ReadonlyArray<string>,
): {
  included: SetupLoadBasisSession[];
  sets: number;
  sessions: number;
  latestWeightKg: number | null;
} {
  const out = new Set(excluded);
  const included = sessionList.filter((session) => !out.has(session.sessionId));
  let sets = 0;
  for (const session of included) sets += session.weightedSets;
  const latest = included.find((session) => session.latestWeightKg != null && session.latestWeightKg > 0);
  return {
    included,
    sets,
    sessions: included.length,
    latestWeightKg: latest?.latestWeightKg ?? null,
  };
}

/** The result line after the write: what happened, in words. */
export function formatBasisResultText(
  mode: LoadBasisChangeMode,
  sets: number,
  figures: { weight: string; half: string; total?: string },
): string {
  if (mode === 'read-as-total') {
    return `Read ${pluralSets(sets)} as totals. ${figures.weight} is now ${figures.weight} total.`;
  }
  if (mode === 'read-as-per-side') {
    return `Read ${pluralSets(sets)} as per-hand. ${figures.weight} is now ${figures.weight} per hand (${figures.total ?? ''} total).`;
  }
  if (mode === 'double-numbers') {
    return `Doubled ${pluralSets(sets)}. ${figures.weight} is now ${figures.total ?? ''} total.`;
  }
  return `Halved ${pluralSets(sets)}. ${figures.weight} is now ${figures.half} per hand.`;
}

/** Q47 — the fact line for TOTAL-basis history of a per-hand setup. */
export function formatBasisTotalHistoryFactLine(
  summary: Pick<SetupLoadBasisSummary, 'sets' | 'sessions'>,
  figures: { weight: string; half: string },
): string {
  const sessions = summary.sessions === 1 ? '1 session' : `${summary.sessions} sessions`;
  return `Total. ${pluralSets(summary.sets)} in ${sessions}, the latest ${figures.weight} total (${figures.half} per hand).`;
}

/** Q47 — option copy for reading total history as per-hand (numbers
 *  stay, each row becomes per-side: the effective load doubles). */
export function formatBasisPerHandOption(
  sets: number,
  figures: { weight: string; total: string },
): { first: string; second: string } {
  return {
    first: `${figures.weight} stays ${figures.weight} per hand (${figures.total} total). Same for all ${pluralSets(sets)}.`,
    second: "Next sessions stay per hand: type one hand's weight.",
  };
}

/** Q47 — option copy for keeping total basis and doubling the numbers. */
export function formatBasisDoubleOption(
  sets: number,
  figures: { weight: string; total: string },
): { first: string; second: string } {
  return {
    first: `${figures.weight} becomes ${figures.total} total. Same for all ${pluralSets(sets)}.`,
    second: 'Next sessions open on total: type the weight you carry.',
  };
}

/** The two options, in order: total leads (the app's default from d23
 * on, and "type what you carry"); halving stays for a lifter who
 * thinks in one hand's weight. */
const BASIS_OPTIONS: ReadonlyArray<{ mode: LoadBasisChangeMode; title: string }> = [
  { mode: 'read-as-total', title: 'Read as totals' },
  { mode: 'halve-numbers', title: 'Keep per hand, halve the numbers' },
];

/** Q47 — the total-basis history's two options, symmetric: numbers stay
 *  and the rows become per-hand, or totals stay and the numbers double. */
const TOTAL_BASIS_OPTIONS: ReadonlyArray<{ mode: LoadBasisChangeMode; title: string }> = [
  { mode: 'read-as-per-side', title: 'Read as per hand' },
  { mode: 'double-numbers', title: 'Keep total, double the numbers' },
];

const BASIS_MODE_SLUG: Record<LoadBasisChangeMode, string> = {
  'read-as-total': 'total',
  'halve-numbers': 'half',
  'read-as-per-side': 'per-hand',
  'double-numbers': 'double',
};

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
  onLoadBasisChanged,
  onLoadBasisRestored,
  initialSection = 'top',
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

  // LOAD BASIS (d22): the setup's per-side summary (silent while
  // loading), the picked option, the armed plate, the write's report
  // with the figures it was written in, and the restored line. d26:
  // the sessions left OUT of the fix (every session starts checked).
  const [basisSummary, setBasisSummary] = useState<SetupLoadBasisRead | null>(null);
  const [basisExcluded, setBasisExcluded] = useState<string[]>([]);
  const [basisChoice, setBasisChoice] = useState<LoadBasisChangeMode | null>(null);
  const [basisArmed, setBasisArmed] = useState(false);
  const [basisBusy, setBasisBusy] = useState<'write' | 'undo' | null>(null);
  const [basisReport, setBasisReport] = useState<{
    outcome: SetupLoadBasisOutcome;
    figures: { weight: string; half: string };
    sets: number;
  } | null>(null);
  const [basisRestored, setBasisRestored] = useState(false);
  const [basisError, setBasisError] = useState<string | null>(null);
  // d25 — bumped once the UNDO lands so the read below runs again for
  // the same setup (its deps would otherwise hold: the basis never
  // moved on a halve-numbers write and its undo).
  const [basisReadKey, setBasisReadKey] = useState(0);
  const scrollRef = useRef<ScrollView>(null);
  const scrolledToBasisRef = useRef(false);
  const basisSectionYRef = useRef<number | null>(null);
  const basisArmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const busy = busyMode !== null || basisBusy !== null;
  const setupKeyId = setup?.key ?? null;
  const setupLabel = setup?.label ?? null;
  const basisTotalSummary = basisSummary?.totalSummary ?? null;
  const basisSideSets = basisSummary?.sets ?? 0;
  const basisTotalSets = basisTotalSummary?.sets ?? 0;
  const basisGroup: 'per-side' | 'total' | null =
    setup != null && setup.basis === 'per-side'
      ? basisSideSets > 0
        ? 'per-side'
        : basisTotalSets > 0
          ? 'total'
          : null
      : null;
  const basisSectionVisible = basisGroup !== null;
  const basisActiveSummary =
    basisGroup === 'total' ? basisTotalSummary : basisSummary;

  // d26: the scope. When the read listed its sessions, every figure is
  // computed over the INCLUDED ones (unchecked sessions are out of the
  // fact line, both options, the plate and the write); without a list
  // the read's own summary and the setup row speak, as before.
  const basisSessionSource =
    basisGroup === 'total' ? basisSummary?.totalSessionList : basisSummary?.sessionList;
  const basisScope = useMemo(
    () => (basisSessionSource ? scopeBasisFigures(basisSessionSource, basisExcluded) : null),
    [basisSessionSource, basisExcluded],
  );

  // Reset form state whenever the sheet opens on a different setup.
  const disarmBasisPlate = useCallback(() => {
    if (basisArmTimerRef.current != null) clearTimeout(basisArmTimerRef.current);
    basisArmTimerRef.current = null;
    setBasisArmed(false);
  }, []);

  // R4a: a timer that outlives the sheet still clears.
  useEffect(() => () => {
    if (basisArmTimerRef.current != null) clearTimeout(basisArmTimerRef.current);
  }, []);

  useEffect(() => {
    if (!open || setupKeyId === null) {
      scrolledToBasisRef.current = false;
      setRenameDraft('');
      setMergeTarget(null);
      setExactCounts(null);
      setSheetError(null);
      setBusyMode(null);
      setBasisSummary(null);
      setBasisExcluded([]);
      setBasisChoice(null);
      disarmBasisPlate();
      setBasisBusy(null);
      setBasisReport(null);
      setBasisRestored(false);
      setBasisError(null);
      return;
    }
    setRenameDraft(setupLabel ?? '');
    setMergeTarget(null);
    setExactCounts(null);
    setSheetError(null);
    setBasisSummary(null);
    setBasisExcluded([]);
    setBasisChoice(null);
    disarmBasisPlate();
    setBasisReport(null);
    setBasisRestored(false);
    setBasisError(null);
  }, [open, setupKeyId, setupLabel, disarmBasisPlate]);

  // The LOAD BASIS pre-write read: the setup's per-side rows all time,
  // only when the setup is per hand today. Prints nothing while loading.
  // A fresh read re-checks every session. The same call runs again after
  // the UNDO lands (d25, `basisReadKey`), so the section returns.
  useEffect(() => {
    if (!open || setupKeyId === null || !online || setup?.basis !== 'per-side') return;
    let cancelled = false;
    setBasisSummary(null);
    setBasisExcluded([]);
    void WorkoutService.readSetupLoadBasis(exerciseName, setupLabel)
      .then((res) => {
        if (cancelled) return;
        if (res.success) setBasisSummary(res.data);
      })
      .catch((e) => {
        if (!cancelled) {
          logger.warn('queries', 'readSetupLoadBasis failed:', e);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, exerciseName, setupKeyId, setupLabel, setup?.basis, online, basisReadKey]);

  // The Floor's way in lands on the LOAD BASIS section.
  useEffect(() => {
    if (!open || initialSection !== 'load-basis' || !basisSectionVisible) return;
    const y = basisSectionYRef.current;
    if (y == null) return;
    scrollRef.current?.scrollTo({ y, animated: false });
  }, [open, initialSection, basisSectionVisible]);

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

  // The figures in the display unit: from the newest included session
  // when the read listed sessions (all checked = the newest one), else
  // from the setup row the screen already holds.
  const basisFiguresNow = useMemo(
    () => basisFigures(basisScope ? basisScope.latestWeightKg : (setup ? setup.lastWeightKg : null), unit),
    [basisScope, setup, unit],
  );
  // The counts the lines speak in: the scope's when it exists, the
  // read's own otherwise.
  const basisCounts = useMemo<Pick<SetupLoadBasisSummary, 'sets' | 'sessions'>>(
    () =>
      basisScope
        ? { sets: basisScope.sets, sessions: basisScope.sessions }
        : {
            sets: basisActiveSummary?.sets ?? 0,
            sessions: basisActiveSummary?.sessions ?? 0,
          },
    [basisScope, basisActiveSummary],
  );
  const basisSessionRows = basisSessionSource ?? [];
  const basisNoneIncluded = basisScope?.included.length === 0;
  // run 20b - the setup's sides (its stored fact, else the lift's
  // default) name the side in the fact line and say the one-rep volume.
  const basisSide = relabelFactSideWord(exerciseName, setup);
  const basisFactText = basisNoneIncluded
    ? LOAD_BASIS_NONE_PICKED
    : basisFiguresNow
      ? basisGroup === 'total'
        ? formatBasisTotalHistoryFactLine(basisCounts, basisFiguresNow)
        : formatBasisFactLine(basisCounts, basisFiguresNow, basisSide)
      : null;

  const handlePickBasisOption = useCallback(
    (mode: LoadBasisChangeMode) => {
      if (busy) return;
      disarmBasisPlate();
      setBasisError(null);
      setBasisChoice((prev) => (prev === mode ? null : mode));
    },
    [busy, disarmBasisPlate],
  );

  // Unchecking a session repaints every figure; the armed plate's
  // words change with them, so it disarms.
  const handleToggleBasisSession = useCallback(
    (sessionId: string) => {
      if (busy) return;
      disarmBasisPlate();
      setBasisError(null);
      setBasisExcluded((prev) =>
        prev.includes(sessionId) ? prev.filter((id) => id !== sessionId) : [...prev, sessionId],
      );
    },
    [busy, disarmBasisPlate],
  );

  const runBasisWrite = useCallback(
    async (mode: LoadBasisChangeMode) => {
      if (!setup || !online || !basisSummary || busy || basisNoneIncluded) return;
      disarmBasisPlate();
      setBasisBusy('write');
      setBasisError(null);
      try {
        // The write carries the included sessions as its scope when the
        // read listed them; otherwise it covers every matched session.
        const scope = basisScope ? { sessionIds: basisScope.included.map((session) => session.sessionId) } : null;
        const res = scope
          ? await WorkoutService.changeSetupLoadBasisTracked(exerciseName, setup.label, mode, scope)
          : await WorkoutService.changeSetupLoadBasisTracked(exerciseName, setup.label, mode);
        if (!res.success) {
          setBasisError('Could not change these sets. Please try again.');
          return;
        }
        const figures = basisFiguresNow ?? { weight: '', half: '' };
        const outcome: SetupLoadBasisOutcome = {
          mode,
          exerciseName,
          setupLabel: setup.label,
          result: res.data,
        };
        setBasisReport({ outcome, figures, sets: res.data.sets });
        setBasisChoice(null);
        await onLoadBasisChanged?.(outcome);
      } catch (e) {
        logger.warn('mutations', 'change setup load basis failed:', e);
        setBasisError('Could not change these sets. Please try again.');
      } finally {
        setBasisBusy(null);
      }
    },
    [basisFiguresNow, basisNoneIncluded, basisScope, basisSummary, busy, disarmBasisPlate, exerciseName, onLoadBasisChanged, online, setup],
  );

  // The plate never writes on one tap: the first tap arms it (and it
  // disarms after 4 seconds or on any other tap), the second writes.
  const handlePressBasisConfirm = useCallback(async () => {
    if (!basisChoice || !online || busy) return;
    if (!basisArmed) {
      setBasisArmed(true);
      if (basisArmTimerRef.current != null) clearTimeout(basisArmTimerRef.current);
      basisArmTimerRef.current = setTimeout(() => {
        basisArmTimerRef.current = null;
        setBasisArmed(false);
      }, BASIS_ARM_WINDOW_MS);
      return;
    }
    await runBasisWrite(basisChoice);
  }, [basisArmed, basisChoice, busy, online, runBasisWrite]);

  const handleUndoBasis = useCallback(async () => {
    const report = basisReport;
    if (!report || basisBusy || !online) return;
    if (report.outcome.result.changedRows.length === 0 && report.outcome.result.changedSets.length === 0) return;
    setBasisBusy('undo');
    setBasisError(null);
    try {
      const res = await WorkoutService.restoreSetupLoadBasis(
        loadBasisSnapshotOf(report.outcome.result),
      );
      if (!res.success) {
        setBasisError('Could not undo. Please try again.');
        return;
      }
      await onLoadBasisRestored?.(report.outcome);
      setBasisReport(null);
      setBasisError(null);
      setBasisChoice(null);
      setBasisRestored(true);
      // d25 — "Restored." prints, and the read runs again: the explain
      // line, the fact line and both options come back under it as soon
      // as it answers, every session checked afresh.
      setBasisReadKey((key) => key + 1);
    } catch (e) {
      logger.warn('mutations', 'restore setup load basis failed:', e);
      setBasisError('Could not undo. Please try again.');
    } finally {
      setBasisBusy(null);
    }
  }, [basisBusy, basisReport, onLoadBasisRestored, online]);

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
            ref={scrollRef}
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
                  disarmBasisPlate();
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
                          disarmBasisPlate();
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

            {/* LOAD BASIS (d22) — a per-hand setup's whole history,
                re-read in the other basis. Explains itself in the
                lifter's own figures; the plate arms before it writes;
                the result line carries the exact UNDO. */}
            {basisSectionVisible || basisReport || basisRestored ? (
              <View
                style={styles.section}
                testID={`${testID}-basis-section`}
                onLayout={(e) => {
                  basisSectionYRef.current = e.nativeEvent.layout.y;
                  if (
                    open &&
                    initialSection === 'load-basis' &&
                    !scrolledToBasisRef.current &&
                    scrollRef.current
                  ) {
                    scrolledToBasisRef.current = true;
                    scrollRef.current.scrollTo({ y: e.nativeEvent.layout.y, animated: false });
                  }
                }}
              >
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  HOW YOU COUNT IT
                </Text>
                {basisReport || basisRestored ? (
                  <View style={styles.resultWrap} testID={`${testID}-basis-result`}>
                    <View style={styles.resultRow}>
                      <Text
                        style={[styles.resultText, { color: colors.textSecondary }]}
                        testID={`${testID}-basis-result-text`}
                      >
                        {basisReport
                          ? formatBasisResultText(
                              basisReport.outcome.mode,
                              basisReport.sets,
                              basisReport.figures,
                            )
                          : LOAD_BASIS_RESTORED_TEXT}
                      </Text>
                      {basisReport &&
                      (basisReport.outcome.result.changedRows.length > 0 ||
                        basisReport.outcome.result.changedSets.length > 0) ? (
                        <Pressable
                          onPress={() => void handleUndoBasis()}
                          disabled={basisBusy !== null || !online}
                          accessibilityRole="button"
                          accessibilityLabel="Undo load basis change"
                          accessibilityState={{ disabled: basisBusy !== null || !online }}
                          style={({ pressed }) => [
                            styles.undoButton,
                            pressed && basisBusy === null && online ? { opacity: PRESS_DIP } : null,
                          ]}
                          testID={`${testID}-undo`}
                        >
                          <Text
                            style={[
                              styles.undoWord,
                              {
                                color:
                                  basisBusy !== null || !online ? colors.textMuted : colors.text,
                              },
                            ]}
                          >
                            {basisBusy === 'undo' ? 'Undoing' : 'Undo'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                    {basisReport && basisError ? (
                      <Text
                        style={[styles.fieldError, { color: colors.brandText }]}
                        testID={`${testID}-basis-error`}
                      >
                        {basisError}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                {/* d25 — the section body (explain, fact, SESSIONS, both
                    options, the plate) renders whenever no write result
                    stands: before a write, and again under "Restored."
                    once the post-undo read answers. */}
                {basisReport ? null : basisSectionVisible ? (
                  <>
                    <Text
                      style={[styles.meta, { color: colors.textMuted }]}
                      testID={`${testID}-basis-explain`}
                    >
                      {basisGroup === 'total' ? LOAD_BASIS_TOTAL_HISTORY_EXPLAIN : LOAD_BASIS_EXPLAIN}
                    </Text>
                    {basisSummary && basisFactText ? (
                      <>
                        <Text
                          style={[styles.meta, { color: colors.textMuted }]}
                          testID={`${testID}-basis-fact`}
                        >
                          {basisFactText}
                        </Text>
                        {basisSessionRows.length > 0 ? (
                          <>
                            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                              SESSIONS
                            </Text>
                            <View style={styles.sessionList} testID={`${testID}-basis-sessions`}>
                              {basisSessionRows.map((session) => (
                                <View
                                  key={session.sessionId}
                                  testID={`${testID}-basis-session-${session.sessionId}`}
                                >
                                  <MobileCheckboxItem
                                    testID={`${testID}-basis-session-${session.sessionId}-toggle`}
                                    title={formatBasisSessionDate(session.startedAt)}
                                    subtitle={formatBasisSessionLine(
                                      session,
                                      unit,
                                      basisGroup === 'total' ? 'total' : 'per-side',
                                    )}
                                    checked={!basisExcluded.includes(session.sessionId)}
                                    onToggle={() => handleToggleBasisSession(session.sessionId)}
                                  />
                                </View>
                              ))}
                            </View>
                          </>
                        ) : null}
                        {basisFiguresNow ? (
                        <View style={[styles.register, { borderTopColor: colors.text }]}>
                          {(basisGroup === 'total' ? TOTAL_BASIS_OPTIONS : BASIS_OPTIONS).map((option) => {
                            const isSelected = basisChoice === option.mode;
                            const slug = BASIS_MODE_SLUG[option.mode];
                            const lines =
                              option.mode === 'read-as-total'
                                ? formatBasisTotalOption(basisCounts.sets, basisFiguresNow)
                                : option.mode === 'halve-numbers'
                                  ? formatBasisHalfOption(basisCounts.sets, basisFiguresNow)
                                  : option.mode === 'read-as-per-side'
                                    ? formatBasisPerHandOption(basisCounts.sets, basisFiguresNow)
                                    : formatBasisDoubleOption(basisCounts.sets, basisFiguresNow);
                            return (
                              <Pressable
                                key={option.mode}
                                disabled={busy}
                                onPress={() => handlePickBasisOption(option.mode)}
                                accessibilityRole="radio"
                                accessibilityState={{ selected: isSelected, disabled: busy }}
                                accessibilityLabel={`${option.title}. ${lines.first} ${lines.second}`}
                                style={({ pressed }) => [
                                  styles.basisRow,
                                  { borderBottomColor: colors.border },
                                  pressed && !busy ? { opacity: PRESS_DIP } : null,
                                ]}
                                testID={`${testID}-basis-option-${slug}`}
                              >
                                <View style={styles.basisRowHead}>
                                  <Text
                                    style={[
                                      styles.mergeRowLabel,
                                      { color: isSelected ? colors.brandText : colors.text },
                                    ]}
                                    testID={`${testID}-basis-option-${slug}-title`}
                                  >
                                    {option.title}
                                  </Text>
                                  {isSelected ? <Check size={16} color={colors.text} /> : null}
                                </View>
                                <Text style={[styles.meta, { color: colors.textSecondary }]}>
                                  {lines.first}
                                </Text>
                                <Text style={[styles.meta, { color: colors.textSecondary }]}>
                                  {lines.second}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                        ) : null}
                      </>
                    ) : null}
                    {basisChoice && basisSummary && basisFiguresNow ? (
                      <>
                        {basisError ? (
                          <Text
                            style={[styles.fieldError, { color: colors.brandText }]}
                            testID={`${testID}-basis-error`}
                          >
                            {basisError}
                          </Text>
                        ) : null}
                        <MobilePrimaryButton
                          onPress={() => void handlePressBasisConfirm()}
                          disabled={!online || busy}
                          testID={`${testID}-basis-confirm`}
                          style={styles.plate}
                        >
                          {basisBusy === 'write'
                            ? 'Changing'
                            : formatBasisPlateLabel(basisCounts.sets, basisArmed)}
                        </MobilePrimaryButton>
                      </>
                    ) : null}
                  </>
                ) : null}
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
  sessionList: {
    gap: 8,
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
  basisRow: {
    minHeight: 56,
    paddingVertical: 12,
    gap: 4,
    borderBottomWidth: 1,
  },
  basisRowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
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
