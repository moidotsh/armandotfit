// components/composed/VerdictRow.tsx
//
// Station verdict row under THE TIMETABLE: asks "How did the weight feel?"
// (or "How did the set feel?" on a bodyweight station) over a 60px three-cell
// segment (glyph over word: Too heavy, Just right, Too light). Once rated,
// the chosen cell fills with red (colors.brand / colors.textOnBrand) and a
// hairline-ruled "Next time" line prints the projected figure and reason
// from the plan (falling back to the plain-word sentence when nothing can be
// projected); the segment stays so the verdict can be changed.
//
// d24 — the question in body type: when the station is `complete` (every
// planned set logged) and still unrated, the label gives way to a statement
// in ink at body weight: "2 of 2 sets done. How did the weight feel?" — the
// one thing left is said as the one thing left, not whispered as a label.
// `compact` (the finish sheet's Not rated list) drops the question line and
// the Next time line and shrinks the segment to 44px: the cells alone.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP } from '../../constants';
import type { EffortRating, StationCopy } from '../../services';

export type VerdictNextCopy = Pick<
  StationCopy,
  'todayFigure' | 'todayReason' | 'todayChanged'
>;

export interface VerdictRowProps {
  /** Current station rating, or null before a verdict is chosen. */
  rating: EffortRating | null;
  /** Bodyweight station: adjusts the question and heavy consequence copy. */
  bodyweight?: boolean;
  /**
   * Projected next-session copy from `derivePlanWithCurrentBlock` +
   * `buildStationCopy`. When present with a rating, replaces the
   * fallback sentence with the ruled Next time line.
   */
  nextCopy?: VerdictNextCopy | null;
  /** Q32 - the stall nudge (`12–15 at 130 lb · REPS UP`): with a `right`
   *  verdict it takes the Next time line in place of Holding. */
  nudge?: string | null;
  /** Called with 'heavy' | 'right' | 'light' when a cell is tapped. */
  onRate: (rating: EffortRating) => void;
  /** Container testID (Floor passes `stage-rating-${exercise.localId}`). */
  testID?: string;
  /**
   * d24 — the station has logged every planned set. While unrated, the
   * question line becomes the body-type statement "{planned} of {planned}
   * sets done. How did the weight feel?" in place of the label. Needs
   * `plannedSets`. Default false.
   */
  complete?: boolean;
  /** The station's planned set count — the figure the d24 statement prints. */
  plannedSets?: number;
  /**
   * d24 — the finish sheet's Not rated row: no question line, no Next time
   * line, a 44px segment. Default false.
   */
  compact?: boolean;
}

const CHOICES: ReadonlyArray<{
  rating: EffortRating;
  glyph: string;
  word: string;
}> = [
  { rating: 'heavy', glyph: '\u2212', word: 'Too heavy' },
  { rating: 'right', glyph: '\u2713', word: 'Just right' },
  { rating: 'light', glyph: '+', word: 'Too light' },
];

function consequenceCopy(rating: EffortRating, bodyweight: boolean): string {
  switch (rating) {
    case 'light':
      return 'Noted. The reps climb next time.';
    case 'heavy':
      return bodyweight
        ? 'Noted. One rep fewer next time.'
        : 'Noted. The weight drops next time.';
    case 'right':
      return 'Noted. Same as last time.';
  }
}

export function VerdictRow({
  rating,
  bodyweight = false,
  nextCopy = null,
  nudge = null,
  onRate,
  testID,
  complete = false,
  plannedSets = 0,
  compact = false,
}: VerdictRowProps) {
  const { colors } = useAppTheme();
  const showNextLine = Boolean(
    rating &&
      nextCopy &&
      nextCopy.todayFigure.length > 0 &&
      nextCopy.todayReason.length > 0,
  );
  // d24: the statement stands in for the label only while the station is
  // complete and the verdict is the one thing left.
  const stallNudge = rating === 'right' ? nudge : null;
  const showDoneQuestion = complete && rating == null && plannedSets > 0;

  return (
    <View style={[styles.root, compact ? styles.rootCompact : null]} testID={testID}>
      {!compact && rating ? (
        stallNudge ? (
          <View
            style={[styles.nextLine, { borderTopColor: colors.border }]}
            testID="stage-rating-next"
            accessibilityLabel={`Next time: ${stallNudge}`}
          >
            <Text
              style={[styles.nextLabel, { color: colors.textMuted }]}
              numberOfLines={1}
            >
              Next time
            </Text>
            <View style={styles.nextValue}>
              <Text
                style={[styles.nextFigure, { color: colors.brandText, flexShrink: 1 }]}
                testID="stage-next-time"
              >
                {stallNudge}
              </Text>
            </View>
          </View>
        ) : showNextLine && nextCopy ? (
          <View
            style={[styles.nextLine, { borderTopColor: colors.border }]}
            testID="stage-rating-next"
            accessibilityLabel={`Next time: ${nextCopy.todayFigure}, ${nextCopy.todayReason.toLowerCase()}`}
          >
            <Text
              style={[styles.nextLabel, { color: colors.textMuted }]}
              numberOfLines={1}
            >
              Next time
            </Text>
            <View style={styles.nextValue}>
              <Text
                style={[styles.nextFigure, { color: colors.text }]}
                testID="stage-rating-next-figure"
              >
                {nextCopy.todayFigure}
              </Text>
              <Text
                style={[
                  styles.nextReason,
                  {
                    color: nextCopy.todayChanged
                      ? colors.brandText
                      : colors.textSecondary,
                  },
                ]}
                testID="stage-rating-next-reason"
              >
                {nextCopy.todayReason}
              </Text>
            </View>
          </View>
        ) : (
          <Text
            style={[styles.consequence, { color: colors.textSecondary }]}
            testID="stage-rating-next"
          >
            {consequenceCopy(rating, bodyweight)}
          </Text>
        )
      ) : !compact ? (
        showDoneQuestion ? (
          <Text
            style={[styles.doneQuestion, { color: colors.text }]}
            testID={`${testID ?? 'stage-rating'}-done-question`}
          >
            {`${plannedSets} of ${plannedSets} sets done. ${
              bodyweight ? 'How did the set feel?' : 'How did the weight feel?'
            }`}
          </Text>
        ) : (
          <Text style={[styles.question, { color: colors.textMuted }]}>
            {bodyweight ? 'How did the set feel?' : 'How did the weight feel?'}
          </Text>
        )
      ) : null}

      <View
        style={[styles.segment, compact ? styles.segmentCompact : null, { borderColor: colors.border }]}
        accessibilityRole="radiogroup"
      >
        {CHOICES.map((choice, idx) => {
          const selected = rating === choice.rating;
          const ink = selected ? colors.textOnBrand : colors.text;
          return (
            <Pressable
              key={choice.rating}
              onPress={() => onRate(choice.rating)}
              accessibilityRole="button"
              accessibilityLabel={`Rate the weight: ${choice.word}`}
              accessibilityState={{ selected }}
              style={({ pressed }) => [
                styles.cell,
                compact ? styles.cellCompact : null,
                idx > 0
                  ? [styles.cellDivider, { borderLeftColor: colors.border }]
                  : null,
                selected
                  ? { backgroundColor: colors.brand }
                  : styles.cellUnselected,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID={`stage-rating-${choice.rating}`}
            >
              <Text style={[styles.glyph, { color: ink }]}>{choice.glyph}</Text>
              <Text style={[styles.word, { color: ink }]} numberOfLines={1}>
                {choice.word}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    marginTop: 12,
    gap: 6,
  },
  question: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  // d24 — the body-type statement: 15/600 display ink, no tracking (a
  // sentence, not a label), on the timetable's 15 rung.
  doneQuestion: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  consequence: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
  nextLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 2,
    borderTopWidth: 1,
    paddingTop: 8,
  },
  nextLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    flexShrink: 0,
  },
  nextValue: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'flex-end',
    columnGap: 8,
    rowGap: 2,
    flexShrink: 0,
    maxWidth: '100%',
  },
  nextFigure: {
    ...theme.typography.mobileFigure,
    flexShrink: 0,
  },
  nextReason: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
    flexShrink: 0,
  },
  segment: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: theme.shapes.control,
  },
  // d24 — the compact segment (finish sheet): cells alone at the 44px
  // touch floor.
  rootCompact: {
    marginTop: 0,
    gap: 0,
  },
  segmentCompact: {
    borderRadius: 0,
  },
  cellCompact: {
    height: 44,
  },
  cell: {
    flex: 1,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
    borderRadius: theme.shapes.control,
  },
  cellDivider: {
    borderLeftWidth: 1,
  },
  cellUnselected: {
    backgroundColor: 'transparent',
  },
  glyph: {
    ...theme.typography.mobileSubtitle,
    fontWeight: '500',
    lineHeight: 22,
  },
  word: {
    ...theme.typography.mobileTag,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
});

export default VerdictRow;
