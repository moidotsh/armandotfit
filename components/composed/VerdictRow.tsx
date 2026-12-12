// components/composed/VerdictRow.tsx
//
// Station verdict row under THE TIMETABLE: asks "How did the weight feel?"
// (or "How did the set feel?" on a bodyweight station) over a 60px three-cell
// segment (glyph over word: Too heavy, Just right, Too light). Once rated,
// the chosen cell fills with red (colors.brand / colors.textOnBrand) and the
// plain-word consequence replaces the question in place; the segment stays so
// the verdict can be changed.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP } from '../../constants';
import type { EffortRating } from '../../services';

export interface VerdictRowProps {
  /** Current station rating, or null before a verdict is chosen. */
  rating: EffortRating | null;
  /** Bodyweight station: adjusts the question and heavy consequence copy. */
  bodyweight?: boolean;
  /** Called with 'heavy' | 'right' | 'light' when a cell is tapped. */
  onRate: (rating: EffortRating) => void;
  /** Container testID (Floor passes `stage-rating-${exercise.localId}`). */
  testID?: string;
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
  onRate,
  testID,
}: VerdictRowProps) {
  const { colors } = useAppTheme();

  return (
    <View style={styles.root} testID={testID}>
      {rating ? (
        <Text
          style={[styles.consequence, { color: colors.textSecondary }]}
          testID="stage-rating-next"
        >
          {consequenceCopy(rating, bodyweight)}
        </Text>
      ) : (
        <Text style={[styles.question, { color: colors.textMuted }]}>
          {bodyweight ? 'How did the set feel?' : 'How did the weight feel?'}
        </Text>
      )}

      <View
        style={[styles.segment, { borderColor: colors.border }]}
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
  consequence: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
  segment: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: theme.shapes.control,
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
