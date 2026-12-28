// components/composed/SettingsShared.tsx
// SETTINGS SECTIONS (Q7) + SETTINGS INLINE (Q8): the pieces every
// Settings screen shares. The home (app/settings.tsx) is a short page of
// grouped rows in the index's own row grammar (56 tall, a hairline
// under). Two kinds of row (D1, D4): a screen row is one button - the
// title in ink, the value in the muted ink, the chevron - opening the
// screen under app/settings/ that holds multi-line content; a control
// row is not a button - the title at the left, the control itself at
// the right (the kit's ruled segment or the weekday cells), no chevron,
// no value text. The four controls and today's writes live here so the
// home stays thin. The value formatters are pure: a value is a fact,
// never a guess, and one still loading prints nothing.
//
// THE HEADER (Q9): the screen's title rides BoardShell's header row on
// the chevron's line, THE STATEMENT's rank (mobileHero, the exercise
// page's `headline`), centred on the chevron's 44 box.

import React, { useCallback, useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { ChevronRight } from '@tamagui/lucide-icons-2';
import { useAppTheme, type ColorSchemePreference } from '../../context';
import { DAY_OF_WEEK_LABELS, PRESS_DIP, PRESS_DIP_PLATE, theme } from '../../constants';
import { formatWeight, joinFacts } from '../../utils';
import { logger } from '../../utils/logger';
import { useProfile, useUpdateProfile } from '../../hooks';
import { useAuthStore, useDeloadStore, useSplitPreferenceStore } from '../../stores';
import { replaceWithLogin, safeGoBack } from '../../navigation';
import { BoardShell } from './BoardShell';
import type { WeightUnit } from '../../shared/types';

// ─── The plain words (the stored keys stay the stores' own) ────────────

export const PREFERENCE_LABELS: Record<ColorSchemePreference, string> = {
  light: 'Light',
  dark: 'Dark',
  system: 'Auto',
};

export const PREFERENCE_ORDER: ColorSchemePreference[] = ['light', 'dark', 'system'];

/** The program's two editions, in the order the control prints them. */
export const PROGRAM_EDITION_LABELS: ReadonlyArray<{ value: 'upper' | 'lower'; label: string }> = [
  { value: 'upper', label: 'Upper focus' },
  { value: 'lower', label: 'Lower focus' },
];

export const UNIT_LABELS: Record<'kg' | 'lb', string> = {
  kg: 'Kilograms',
  lb: 'Pounds',
};

// ─── Row values (pure; nothing while loading) ───────────────────────────

/** `Dec 22` - the month and the day of an ISO date, in the reader's locale. */
export function formatMonthDay(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** The body-weight value: the latest entry through formatWeight with its
 *  unit and its date (`79.3 kg · Dec 22`); `Not logged yet` when the read
 *  landed with no entry; nothing while loading. */
export function formatBodyWeightValue(
  latest: { weightKg: number; recordedAt: string } | null | undefined,
  loaded: boolean,
  unit: 'kg' | 'lb',
): string {
  if (!loaded) return '';
  if (!latest) return 'Not logged yet';
  return joinFacts([`${formatWeight(latest.weightKg, unit)} ${unit}`, formatMonthDay(latest.recordedAt)]);
}

/** The partner value: the partner's name and the month-day of the link
 *  (`Tina · linked Dec 22`); `Not linked` when the read landed with no
 *  partner; nothing while loading. */
export function formatPartnerValue(
  partner: { partnerDisplayName: string; connectedAt: string } | null | undefined,
  loaded: boolean,
): string {
  if (!loaded) return '';
  if (!partner) return 'Not linked';
  return joinFacts([
    partner.partnerDisplayName || 'Connected',
    `linked ${formatMonthDay(partner.connectedAt)}`,
  ]);
}

/** The a11y label of a row: title, value, `opens`. */
export function formatSettingsRowLabel(title: string, value: string): string {
  return [title, value].filter((part) => part !== '').join(', ') + ', opens';
}

// ─── The pieces ────────────────────────────────────────────────────────

/**
 * Every Settings screen's shell: BoardShell with the title in its header
 * row on the chevron's line (THE STATEMENT's rank, as on the exercise
 * page) and the guest gate - Settings is the account surface, so a guest lands on
 * the gate, reactive on status (the restore window must not slip past
 * it).
 */
export function SettingsBoardShell({
  title,
  testID,
  children,
}: {
  title: string;
  testID: string;
  children: React.ReactNode;
}) {
  const { colors } = useAppTheme();
  const authStatus = useAuthStore((s) => s.status);
  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      replaceWithLogin();
    }
  }, [authStatus]);
  return (
    <BoardShell
      surface="analytics"
      onBack={safeGoBack}
      testID={testID}
      contentContainerStyle={settingsStyles.bodyContent}
      header={
        // The title's box is the chevron's own (44 tall, 4 under), so the
        // two centres coincide.
        <View style={settingsStyles.headerTitle}>
          <Text style={[settingsStyles.headline, { color: colors.text }]}>{title}</Text>
        </View>
      }
    >
      {children}
    </BoardShell>
  );
}

/** The kit's section label: the 12px condensed uppercase word, muted,
 *  24 above, 8 below. */
export function SettingsSectionLabel({ children }: { children: string }) {
  const { colors } = useAppTheme();
  return (
    <Text style={[settingsStyles.sectionLabel, { color: colors.textMuted }]}>
      {children}
    </Text>
  );
}

/** One row of the Settings home in the index's row grammar: 56 tall, a
 *  hairline under, the title in ink, the value in the muted ink (one
 *  line, ellipsized when long), the chevron at the end. The tap opens the
 *  row's screen. */
export function SettingsRow({
  title,
  value,
  onPress,
  testID,
}: {
  title: string;
  value: string;
  onPress: () => void;
  testID: string;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={formatSettingsRowLabel(title, value)}
      testID={testID}
      style={({ pressed }) => [
        settingsStyles.row,
        { borderBottomColor: colors.border },
        pressed ? { opacity: PRESS_DIP } : null,
      ]}
    >
      <Text style={[settingsStyles.rowTitle, { color: colors.text }]} numberOfLines={1}>
        {title}
      </Text>
      <Text
        style={[settingsStyles.rowValue, { color: colors.textMuted }]}
        numberOfLines={1}
        testID={`${testID}-value`}
      >
        {value}
      </Text>
      <ChevronRight size={20} color={colors.textMuted} />
    </Pressable>
  );
}

/**
 * A control row (Q8, D1 + D4): the same 56 row and hairline, the title
 * at the left, the control itself at the right - no chevron, no value
 * text. The row is not a button; its cells are.
 */
export function SettingsControlRow({
  title,
  caption,
  testID,
  children,
}: {
  title: string;
  /** A line under the title that says what the control is (optional). */
  caption?: string;
  testID: string;
  children: React.ReactNode;
}) {
  const { colors } = useAppTheme();
  return (
    <View testID={testID} style={[settingsStyles.row, { borderBottomColor: colors.border }]}>
      <View>
        <Text style={[settingsStyles.rowTitle, { color: colors.text }]} numberOfLines={1}>
          {title}
        </Text>
        {caption ? (
          <Text style={[settingsStyles.rowCaption, { color: colors.textMuted }]}>{caption}</Text>
        ) : null}
      </View>
      <View style={settingsStyles.rowControl}>{children}</View>
    </View>
  );
}

/** One cell of a ruled segment: its value, its word, and the IDs it
 *  carried as a tile. */
export interface SegmentCell<T> {
  value: T;
  label: string;
  accessibilityLabel: string;
  testID: string;
}

/**
 * A ruled segment at the Settings measure - the kit's control look (44
 * tall, a 1px frame and dividers, the chosen cell a red field) with each
 * cell's testID landing on its own pressable: the kit's SegmentedControl
 * takes one testID for the whole track, and these cells were tiles with
 * their own. Radio semantics.
 *
 * `tone="ink"` (Q30, the Floor's whose-set switch): the chosen cell the
 * black plate with white text, the other the paper with the muted ink -
 * no red - the cells split the track evenly, at the given height.
 */
export function SettingsSegment<T>({
  label,
  cells,
  value,
  onChange,
  tone = 'brand',
  height,
  testID,
}: {
  label: string;
  cells: readonly SegmentCell<T>[];
  value: T;
  onChange: (next: T) => void;
  tone?: 'brand' | 'ink';
  height?: number;
  testID?: string;
}) {
  const { colors } = useAppTheme();
  const ink = tone === 'ink';
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[
        settingsStyles.segmentTrack,
        { borderColor: colors.border },
        height != null ? { height } : null,
      ]}
      testID={testID}
    >
      {cells.map((cell, index) => {
        const active = cell.value === value;
        return (
          <Pressable
            key={cell.testID}
            onPress={() => onChange(cell.value)}
            accessibilityRole="radio"
            accessibilityState={ink ? { checked: active } : { selected: active, checked: active }}
            // RN-web renders nothing for accessibilityState, so the
            // hyphenated aria prop carries the radio's state to the DOM.
            aria-checked={active}
            accessibilityLabel={cell.accessibilityLabel}
            hitSlop={ink ? { top: 2, bottom: 2 } : undefined}
            style={({ pressed }) => [
              settingsStyles.segmentCell,
              ink ? settingsStyles.segmentCellEven : null,
              {
                backgroundColor: active
                  ? ink ? colors.text : colors.brand
                  : 'transparent',
                borderLeftWidth: index > 0 ? 1 : 0,
                borderLeftColor: colors.border,
              },
              pressed ? { opacity: PRESS_DIP_PLATE } : null,
            ]}
            testID={cell.testID}
          >
            <Text
              style={[
                settingsStyles.segmentLabel,
                { color: active ? colors.textOnBrand : ink ? colors.textMuted : colors.text },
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

// ─── The four controls that live on their row (Q8; today's writes) ─────

/** Deload week on its row: Off | On, the persisted UI flag. */
export function SettingsDeloadSegment() {
  const deload = useDeloadStore((s) => s.active);
  const setDeload = useDeloadStore((s) => s.setActive);
  return (
    <SettingsSegment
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
  );
}

/** Program on its row (Q10): Upper focus | Lower focus - the edition
 *  the app trains, the same control the screen carried, moved unrestyled. */
export function SettingsProgramSegment() {
  const edition = useSplitPreferenceStore((s) => s.edition);
  const setSplitPreference = useSplitPreferenceStore((s) => s.setPreference);
  return (
    <SettingsSegment
      label="Program"
      value={edition}
      onChange={(ed) => setSplitPreference({ edition: ed })}
      cells={PROGRAM_EDITION_LABELS.map((ed) => ({
        value: ed.value,
        label: ed.label,
        accessibilityLabel: `${ed.label} program`,
        testID: `edition-tile-${ed.value}`,
      }))}
    />
  );
}

/** Theme on its row: Light | Dark | Auto - the statement's own control. */
export function SettingsThemeSegment() {
  const { preference, setPreference } = useAppTheme();
  return (
    <SettingsSegment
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
  );
}

/** Weight unit on its row: Kilograms | Pounds - the display conversion
 *  (storage stays kilograms; every read converts). */
export function SettingsUnitSegment() {
  const profileQuery = useProfile();
  const updateProfile = useUpdateProfile();
  const weightUnit = profileQuery.data?.weightUnit ?? 'kg';
  return (
    <SettingsSegment
      label="Weight unit"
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
          label: UNIT_LABELS.kg,
          accessibilityLabel: 'Weights in kilograms',
          testID: 'unit-tile-kg',
        },
        {
          value: 'lb' as WeightUnit,
          label: UNIT_LABELS.lb,
          accessibilityLabel: 'Weights in pounds',
          testID: 'unit-tile-lb',
        },
      ]}
    />
  );
}

const REST_DAYS_PER_WEEK = 7;

/** Static rest days — the weekly cadence (a weekday off every week):
 *  the title over the seven 32-square weekday cells, a two-line block
 *  because the title and the seven cells cannot share a 375 row.
 *  Reads from the profile cache; mutates via the patch-profile mutation,
 *  which optimistically updates the cache so the toggle feels instant.
 *  Adding a static day clamps a dynamic count that no longer fits. */
export function SettingsStaticRestDaysRow() {
  const { colors } = useAppTheme();
  const profileQuery = useProfile();
  const updateProfile = useUpdateProfile();
  // The profile read gates its own measure: rest-days derive the next
  // set FROM the cached list, so a toggle before the read lands would
  // mutate from [] and clobber the stored preference. Until the read
  // succeeds the measure stays silent (loading asserts nothing).
  const profileReady = profileQuery.isSuccess;
  const restDays = profileQuery.data?.restDays ?? [];
  const dynamicRestDays = profileQuery.data?.dynamicRestDays ?? 0;

  const handleToggleRestDay = useCallback(
    (id: string) => {
      const dow = Number(id);
      if (!profileReady) return;
      if (!Number.isInteger(dow) || dow < 0 || dow > 6) return;
      const next = restDays.includes(dow)
        ? restDays.filter((d) => d !== dow)
        : [...restDays, dow].sort((a, b) => a - b);
      const clampedDynamic = Math.min(dynamicRestDays, REST_DAYS_PER_WEEK - next.length);
      updateProfile.mutate(
        {
          restDays: next,
          ...(clampedDynamic !== dynamicRestDays
            ? { dynamicRestDays: clampedDynamic }
            : null),
        },
        {
          onError: (err) => {
            logger.warn('mutations', 'rest-day update failed:', err.message);
          },
        },
      );
    },
    [profileReady, restDays, dynamicRestDays, updateProfile],
  );

  const restDayIds = restDays.map(String);

  return (
    <View
      testID="settings-row-rest-days"
      style={[settingsStyles.restDaysBlock, { borderBottomColor: colors.border }]}
    >
      <Text style={[settingsStyles.rowTitle, { color: colors.text }]} numberOfLines={1}>
        Rest weekdays
      </Text>
      <View style={settingsStyles.restDayRow}>
        {DAY_OF_WEEK_LABELS.map((d) => {
        const isRest = restDayIds.includes(String(d.id));
        return (
          <Pressable
            key={d.id}
            onPress={() => handleToggleRestDay(String(d.id))}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: isRest, disabled: !profileReady }}
            accessibilityLabel={`${d.label} rest day`}
            hitSlop={{ top: 6, bottom: 6 }}
            style={({ pressed }) => [
              settingsStyles.restDayCell,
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
                settingsStyles.restDayLetter,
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
  );
}

/** Dynamic rest days on their row: a 32-square minus / value / plus
 *  stepper in the same cells as the weekdays. The count moves week to
 *  week (0..7 minus the static days); mutates optimistically. */
export function SettingsDynamicRestDays() {
  const { colors } = useAppTheme();
  const profileQuery = useProfile();
  const updateProfile = useUpdateProfile();
  const profileReady = profileQuery.isSuccess;
  const restDays = profileQuery.data?.restDays ?? [];
  const value = profileQuery.data?.dynamicRestDays ?? 0;
  const max = Math.max(0, REST_DAYS_PER_WEEK - restDays.length);

  const setValue = useCallback(
    (next: number) => {
      if (!profileReady) return;
      const clamped = Math.min(max, Math.max(0, next));
      if (clamped === value) return;
      updateProfile.mutate(
        { dynamicRestDays: clamped },
        {
          onError: (err) => {
            logger.warn('mutations', 'dynamic rest-day update failed:', err.message);
          },
        },
      );
    },
    [profileReady, max, value, updateProfile],
  );

  const decDisabled = !profileReady || value <= 0;
  const incDisabled = !profileReady || value >= max;
  const cell = (disabled: boolean) => [
    settingsStyles.restDayCell,
    { borderColor: colors.border },
    disabled ? { opacity: 0.4 } : null,
  ];

  return (
    <View style={settingsStyles.dynamicRestRow}>
      <Pressable
        onPress={() => setValue(value - 1)}
        accessibilityRole="button"
        accessibilityLabel="Decrease dynamic rest days"
        accessibilityState={{ disabled: decDisabled }}
        hitSlop={{ top: 6, bottom: 6 }}
        style={({ pressed }) => [
          cell(decDisabled),
          pressed ? { opacity: PRESS_DIP } : null,
        ]}
        testID="dynamic-rest-day-dec"
      >
        <Text style={[settingsStyles.restDayLetter, { color: colors.text }]}>−</Text>
      </Pressable>
      <Text
        style={[settingsStyles.dynamicRestValue, { color: colors.text }]}
        accessibilityLabel="Dynamic rest days per week"
        testID="dynamic-rest-day-value"
      >
        {profileReady ? String(value) : ''}
      </Text>
      <Pressable
        onPress={() => setValue(value + 1)}
        accessibilityRole="button"
        accessibilityLabel="Increase dynamic rest days"
        accessibilityState={{ disabled: incDisabled }}
        hitSlop={{ top: 6, bottom: 6 }}
        style={({ pressed }) => [
          cell(incDisabled),
          pressed ? { opacity: PRESS_DIP } : null,
        ]}
        testID="dynamic-rest-day-inc"
      >
        <Text style={[settingsStyles.restDayLetter, { color: colors.text }]}>+</Text>
      </Pressable>
    </View>
  );
}

/** Read-only: how many rest days the week holds — the static weekdays
 *  plus the dynamic count. Prints nothing while the profile loads (D3). */
export function SettingsRestDaysWeek() {
  const { colors } = useAppTheme();
  const profileQuery = useProfile();
  const profileReady = profileQuery.isSuccess;
  const restDays = profileQuery.data?.restDays ?? [];
  const dynamicRestDays = profileQuery.data?.dynamicRestDays ?? 0;
  const total = restDays.length + dynamicRestDays;
  const value = profileReady ? String(total) : '';
  return (
    <View
      testID="settings-row-rest-days-week"
      accessibilityLabel={profileReady ? `Rest days a week: ${total}` : undefined}
      style={[settingsStyles.row, { borderBottomColor: colors.border }]}
    >
      <Text style={[settingsStyles.rowTitle, { color: colors.text }]} numberOfLines={1}>
        Rest days a week
      </Text>
      <Text
        testID="settings-row-rest-days-week-value"
        style={[settingsStyles.rowValue, { color: colors.textMuted }]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

// ─── The shared styles (moved from app/settings.tsx unrestyled) ───────

export const settingsStyles = StyleSheet.create({
  bodyContent: {
    paddingHorizontal: 20,
    // The exercise page's own body: the first block 4 under the header.
    paddingTop: 4,
    paddingBottom: 32,
  },
  headerTitle: {
    height: 44,
    marginBottom: 4,
    justifyContent: 'center',
  },
  // THE STATEMENT - the desk pages' heading rank (the exercise page's
  // `headline`), on the chevron's line.
  headline: {
    ...theme.typography.mobileHero,
  },
  block: {
    marginTop: 24,
  },
  sectionLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  // THE SEGMENT - 44 tall, a 1px frame and dividers, the chosen cell a
  // red field (the kit's control look).
  segmentTrack: {
    flexDirection: 'row',
    alignItems: 'stretch',
    height: 44,
    borderWidth: 1,
  },
  // A cell's basis is its label (a whole word, never truncated); it
  // grows only when the track is wider than its cells.
  segmentCell: {
    flexGrow: 1,
    flexShrink: 0,
    flexBasis: 'auto',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  // The ink tone's cells split the track evenly (the Floor's switch).
  segmentCellEven: {
    flex: 1,
    paddingHorizontal: 0,
  },
  segmentLabel: {
    ...theme.typography.mobileLedger,
    fontWeight: '600',
  },
  // THE STATIC REST-DAYS BLOCK - the title over the seven framed
  // initials (32 square; the 6 hit slop above and below keeps the hit
  // box 44 tall); a rest day is an ink field. Two lines: the title and
  // the seven cells cannot share a 375 row.
  restDaysBlock: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    gap: 4,
  },
  restDayRow: {
    flexDirection: 'row',
    gap: 2,
  },
  // THE DYNAMIC REST-DAY STEPPER - minus / value / plus on the row.
  dynamicRestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dynamicRestValue: {
    ...theme.typography.mobileFigure,
    minWidth: 24,
    textAlign: 'center',
  },
  restDayCell: {
    width: 32,
    height: 32,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restDayLetter: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  // RULED ROWS - 56 tall, a hairline below; a register opens on a 2px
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
  // THE HOME ROW - the index's own grammar (jumpRow): 56 tall, a
  // hairline under, 12 between its parts.
  row: {
    minHeight: 56,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  // The title takes what the control leaves and ellipsizes (one line).
  rowTitle: {
    ...theme.typography.mobileItemTitle,
    flexShrink: 1,
  },
  rowCaption: {
    ...theme.typography.mobileMeta,
  },
  // The control's slot at a control row's right end: it keeps its
  // natural width and never shrinks.
  rowControl: {
    marginLeft: 'auto',
    flexShrink: 0,
  },
  rowValue: {
    ...theme.typography.mobileFigure,
    flex: 1,
    textAlign: 'right',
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
  rowValueText: {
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
  // THE TEXT BUTTON - the label style in ink, 44 tall.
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
  // THE FIELD LINE - the kit's rule field with its control at the right
  // end of the same line, both sitting on the rule; 8 under whatever
  // stands above it.
  fieldLine: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  // A bare rule field: the page prints the label, so the kit's own label
  // row goes empty (it collapses on web) and its gap is dropped.
  bareField: {
    gap: 0,
  },
  fieldFlush: {
    marginBottom: 0,
  },
  fieldGrow: {
    flex: 1,
  },
  // A 44 control against the field's 54 box rides 10 down to sit on the
  // rule.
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
  // THE INVITE BLOCK (Q2) - a sub-label in label caps 16 under the row
  // above it, the QR on the paper, the two text buttons on one row with
  // 16 between them.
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
  // THE LOG PLATE - the kit's ink plate at the row measure: at least 96
  // wide, 44 tall, the compact label.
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

/** The body column every Settings screen rides (the BoardShell content). */
export const SETTINGS_BODY_STYLE: StyleProp<ViewStyle> = settingsStyles.bodyContent;
