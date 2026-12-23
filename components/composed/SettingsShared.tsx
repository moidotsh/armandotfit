// components/composed/SettingsShared.tsx
// SETTINGS SECTIONS (Q7): the pieces every Settings screen shares. The
// home (app/settings.tsx) is a short page of grouped rows in the index's
// own row grammar (56 tall, a hairline under, the title in ink, the value
// in the muted ink, the chevron); each row opens one screen under
// app/settings/ that holds today's content, unrestyled. The ruled
// segment, the section label and the shared styles move here so the
// screens stay thin. The value formatters are pure: a value is a fact,
// never a guess, and one still loading prints nothing.

import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { ChevronRight } from '@tamagui/lucide-icons-2';
import { useAppTheme, type ColorSchemePreference } from '../../context';
import { PRESS_DIP, PRESS_DIP_PLATE, theme } from '../../constants';
import { formatWeight, joinFacts } from '../../utils';
import { useAuthStore } from '../../stores';
import { replaceWithLogin, safeGoBack } from '../../navigation';
import { BoardShell } from './BoardShell';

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

/** The rest-days value: the chosen weekdays as short names (`Mon Thu`),
 *  `None` when none; nothing until the profile is read. */
export function formatRestDaysValue(
  restDays: ReadonlyArray<number> | undefined,
  dayLabels: ReadonlyArray<{ id: number; label: string }>,
): string {
  if (!restDays) return '';
  const names = [...restDays]
    .sort((a, b) => a - b)
    .map((dow) => dayLabels.find((d) => d.id === dow)?.label.slice(0, 3) ?? '');
  return names.length > 0 ? names.join(' ') : 'None';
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
 * Every Settings screen's shell: BoardShell with the kit's page header
 * (the back chevron is BoardShell's own, the title beside it) and the
 * guest gate - Settings is the account surface, so a guest lands on the
 * gate, reactive on status (the restore window must not slip past it).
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
        <Text style={[settingsStyles.headerTitle, { color: colors.text }]} numberOfLines={1}>
          {title}
        </Text>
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
 */
export function SettingsSegment<T>({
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
      style={[settingsStyles.segmentTrack, { borderColor: colors.border }]}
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
              settingsStyles.segmentCell,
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
                settingsStyles.segmentLabel,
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

// ─── The shared styles (moved from app/settings.tsx unrestyled) ───────

export const settingsStyles = StyleSheet.create({
  bodyContent: {
    paddingHorizontal: 20,
    paddingTop: 0,
    paddingBottom: 32,
  },
  headerTitle: {
    ...theme.typography.mobileTitle,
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
  // THE REST-DAY CELLS - seven framed initials, 44 tall; a rest day is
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
  rowTitle: {
    ...theme.typography.mobileItemTitle,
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
