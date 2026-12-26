// components/composed/StationLines.tsx
//
// Presentational block rendering a Floor station's setup row and the
// side-by-side Last time / Today columns from `buildStationCopy`
// (services/setupPlan.ts). Composes no progression copy of its own:
// Last time prints the last figure and verdict/day note (or "No history
// yet"); Today prints the plan's figure and plain-word reason (brandText
// when the plan moves, textSecondary when holding or first time).
// Stays side by side at every width (10px gap under 390); figures never
// truncate.
//
// TRAIN TOGETHER (P2, owner decision 2026-12-22; Q30 owner decision
// 2026-12-24): with a partner's session attached and running, both
// lifters sit in the same columns - mine the first line in ink, hers her
// OWN line under it in the muted ink, one size down, no pipe: `300 x 10`
// over `Tina 136 x 10` - the partner's figures in the partner's unit,
// named when it differs from the signed-in lifter's (run 19's rule, done
// by the caller), and `Tina not today` for a lift the partner does not
// have today. The partner's name comes from getUserFacts, capitalised by
// `formatPartnerName`, never invented.

import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP } from '../../constants';
import type { StationCopy } from '../../services';

const CHEVRON = '\u203A';
const NARROW_BREAKPOINT = 390;

export interface StationLinesProps {
  /** Exact copy strings and structured fields from `buildStationCopy`. */
  copy: StationCopy;
  /** Active setup label (null = plain setup). */
  setupLabel: string | null;
  /** Opens SetupSheet for this station. */
  onPressSetup: () => void;
  /** TRAIN TOGETHER (P2) - the partner's figures on the same rows; absent,
   *  the lines are exactly as before. `last` / `today` are the partner's
   *  figure strings in her unit (null = `not today`). */
  partner?: StationLinesPartner | null;
  /** Q32 - `3rd session at 130 lb × 10–12` under Today, or null. */
  stallLine?: string | null;
  /** Q33 - `Range was 8–10` under Today, or null. */
  rangeWas?: string | null;
  /** Q34 - the stall nudge on the ruled Next time line before any rating. */
  nudgeLine?: string | null;
  /** Q34 - a verdict given on this station: today's words stand, the row is not printed. */
  rated?: boolean;
  testID?: string;
}

export interface StationLinesPartner {
  /** The partner's display name (getUserFacts). */
  name: string;
  /** Her `Last time` figure (`136 x 10`), or null when the lift is not
   *  in her session today. */
  last: string | null;
  /** Her `Today` figure (`136 x 10-12`), or null when the lift is not
   *  in her session today. */
  today: string | null;
  /** Q32 - her stall line under her Today figure, or null. */
  stallLine?: string | null;
  /** Q33 - her range-was line, or null. */
  rangeWas?: string | null;
  /** Q34 - her nudge line, shown before she rates. */
  nudgeLine?: string | null;
  /** Q34 - her verdict was given. */
  rated?: boolean;
}

/** `Tina 136 x 10`, or `Tina not today`. */
export function partnerFigureLine(partner: StationLinesPartner, figure: string | null): string {
  return figure == null ? `${partner.name} ${PARTNER_NOT_TODAY_TEXT}` : `${partner.name} ${figure}`;
}

/** The partner's display name with its first letter capitalised
 *  (`tina` -> `Tina`); the one formatter every surface that prints her
 *  name reads through. */
export function formatPartnerName(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The partner's words when the lift is not in her session today. */
export const PARTNER_NOT_TODAY_TEXT = 'not today';

export function StationLines({
  copy,
  setupLabel,
  onPressSetup,
  partner = null,
  stallLine = null,
  rangeWas = null,
  nudgeLine = null,
  rated = false,
  testID,
}: StationLinesProps) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const narrow = width < NARROW_BREAKPOINT;
  const tid = testID ?? 'station-lines';
  const resolvedLabel = copy.setupLine ?? setupLabel;
  const hasHistory = copy.lastFigure != null;
  // Q34 - the stall nudge rides the ruled Next time line while no verdict
  // is given; VerdictRow takes it over on Just right once rated.
  const beforeTheSet = stallLine && nudgeLine && !rated ? nudgeLine : null;
  const partnerBeforeTheSet =
    partner?.stallLine && partner.nudgeLine && !partner.rated ? partner.nudgeLine : null;
  const nextShown = beforeTheSet != null || partnerBeforeTheSet != null;

  return (
    <View style={styles.root} testID={tid}>
      <Pressable
        onPress={onPressSetup}
        accessibilityRole="button"
        accessibilityLabel={
          resolvedLabel
            ? `Setup: ${resolvedLabel}. Tap to switch setup`
            : 'Add setup. Currently plain'
        }
        style={({ pressed }) => [
          styles.setupToggle,
          pressed ? { opacity: PRESS_DIP } : null,
        ]}
        testID={`${tid}-setup`}
      >
        {resolvedLabel ? (
          <Text style={[styles.setupText, { color: colors.textMuted }]}>
            {'Setup: '}
            <Text style={[styles.setupValue, { color: colors.text }]}>
              {resolvedLabel}
            </Text>
            {` ${CHEVRON}`}
          </Text>
        ) : (
          <Text style={[styles.setupText, { color: colors.textMuted }]}>
            {`Add a setup ${CHEVRON}`}
          </Text>
        )}
      </Pressable>

      <View
        style={[
          styles.columns,
          narrow ? styles.columnsNarrow : null,
          { borderTopColor: colors.text },
        ]}
        testID={`${tid}-columns`}
      >
        <View style={styles.column} testID={`${tid}-last`}>
          <Text style={[styles.columnLabel, { color: colors.textMuted }]}>
            Last time
          </Text>
          <Text
            style={[
              styles.columnFigure,
              { color: hasHistory ? colors.text : colors.textMuted },
            ]}
          >
            {hasHistory ? copy.lastFigure : 'No history yet'}
          </Text>
          {partner ? (
            <Text
              style={[styles.partnerFigure, { color: colors.textMuted }]}
              numberOfLines={1}
              testID={`${tid}-last-partner`}
            >
              {partnerFigureLine(partner, partner.last)}
            </Text>
          ) : null}
          {hasHistory && copy.lastNote ? (
            <Text style={[styles.columnNote, { color: colors.textSecondary }]}>
              {copy.lastNote}
            </Text>
          ) : null}
        </View>

        <View style={styles.column} testID={`${tid}-plan`}>
          <Text style={[styles.columnLabel, { color: colors.textMuted }]}>
            Today
          </Text>
          <Text style={[styles.columnFigure, { color: colors.text }]}>
            {copy.todayFigure}
          </Text>
          {stallLine ? (
            <Text
              style={[styles.columnNote, { color: colors.textMuted }]}
              testID="stage-stall-line"
            >
              {stallLine}
            </Text>
          ) : null}
          {partner ? (
            <Text
              style={[styles.partnerFigure, { color: colors.textMuted }]}
              numberOfLines={1}
              testID={`${tid}-plan-partner`}
            >
              {partnerFigureLine(partner, partner.today)}
            </Text>
          ) : null}
          {partnerBeforeTheSet ? (
            <View
              style={[styles.nextLine, { borderTopColor: colors.border }]}
              testID="stage-rating-next-partner"
              accessibilityLabel={`Next time: ${partnerBeforeTheSet}`}
            >
              <Text style={[styles.nextLabel, { color: colors.textMuted }]} numberOfLines={1}>
                Next
              </Text>
              <Text
                style={[styles.nextFigure, { color: colors.brandText, flexShrink: 1 }]}
                testID="stage-next-time-partner"
              >
                {partnerBeforeTheSet}
              </Text>
            </View>
          ) : null}
          {partner?.stallLine ? (
            <Text
              style={[styles.columnNote, { color: colors.textMuted }]}
              testID="stage-stall-line-partner"
            >
              {partner.stallLine}
            </Text>
          ) : null}
          {partner?.rangeWas ? (
            <Text
              style={[styles.columnNote, { color: colors.textMuted }]}
              testID="stage-range-was-partner"
            >
              {`Range was ${partner.rangeWas}`}
            </Text>
          ) : null}
          {beforeTheSet ? (
            <View
              style={[styles.nextLine, { borderTopColor: colors.border }]}
              testID="stage-rating-next"
              accessibilityLabel={`Next time: ${beforeTheSet}`}
            >
              <Text style={[styles.nextLabel, { color: colors.textMuted }]} numberOfLines={1}>
                Next
              </Text>
              <Text
                style={[styles.nextFigure, { color: colors.brandText, flexShrink: 1 }]}
                testID="stage-next-time"
              >
                {beforeTheSet}
              </Text>
            </View>
          ) : null}
          {rangeWas ? (
            <Text
              style={[styles.columnNote, { color: colors.textMuted }]}
              testID="stage-range-was"
            >
              {`Range was ${rangeWas}`}
            </Text>
          ) : null}
          {nextShown ? null : (
            <Text
              style={[
                styles.columnReason,
                {
                  color: copy.todayChanged
                    ? colors.brandText
                    : colors.textSecondary,
                },
              ]}
            >
              {copy.todayReason}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    marginTop: 4,
  },
  setupToggle: {
    minHeight: 44,
    justifyContent: 'center',
  },
  setupText: {
    ...theme.typography.mobileMeta,
  },
  setupValue: {
    ...theme.typography.mobileMeta,
  },
  columns: {
    flexDirection: 'row',
    borderTopWidth: 2,
    paddingTop: 8,
    gap: 14,
  },
  columnsNarrow: {
    gap: 10,
  },
  column: {
    flex: 1,
    minWidth: 0,
  },
  columnLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  columnFigure: {
    ...theme.typography.mobileSubtitle,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  // The partner's line: one ramp step under the figure, one line, an
  // overlong figure ellipsizes on its own line (never wraps mid-figure).
  partnerFigure: {
    ...theme.typography.mobileFigure,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  nextLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    borderTopWidth: 1,
    paddingTop: 6,
    marginTop: 6,
    gap: 8,
  },
  nextLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    flexShrink: 0,
  },
  nextFigure: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  columnNote: {
    ...theme.typography.mobileMeta,
    marginTop: 2,
  },
  columnReason: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
    marginTop: 2,
  },
});

export default StationLines;
