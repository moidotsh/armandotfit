// components/composed/BoardHead.tsx
//
// The page head (docs/architecture/interval-thesis.md §3, §5):
// the one statement per screen (+ optional furniture whisper above,
// + optional fact line waiting outside the halo). One component so
// the hierarchy law is structural, not disciplined — a screen can't
// hand-roll a second statement or a mis-scaled fact line if it
// composes this instead.
//
//   variant 'words'  (default) — the statement in Space Grotesk 36/700
//   variant 'figure' — a FIGURE-statement in Martian at counter scale
//                      (the receipt's tonnage, the streak, the count)
//
// The whisper carries the red-ink read when it announces the living
// position (the window, the record); it stays quiet ink otherwise.

import React from 'react';
import { Platform, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { useAppTheme } from '../../context';
import { INTERVAL, theme } from '../../constants';

// Display-compact numeral size for Home's right-hand day number (96 / 700,
// lineHeight 86, matching DESIGN.md display-compact and TheLogger compact).
const ASIDE_NUMERAL_SIZE = 96;
const ASIDE_NUMERAL_LINE_HEIGHT = 86;

export interface BoardHeadProps {
  /** THE STATEMENT — the screen's one loud thing (sentence case). */
  statement: string;
  /** Optional testID for the statement node (probe/walker surface). */
  statementTestID?: string;
  /** One fact line beneath — waits outside the statement's halo. */
  fact?: string | null;
  /** Fact line ink and spacing: 'muted' (default) or 'secondary' (Home date line, 8 under title). */
  factTone?: 'muted' | 'secondary';
  /** The owner's amendment: the MUSCLES summary truncates to one
   *  line (ellipsizes) — content facts elsewhere still wrap (a
   *  wrapped fact is honest; a wrapped muscles list is clutter). */
  factSingleLine?: boolean;
  /** Furniture caps above the statement (≤3 words). */
  whisper?: string | null;
  /** The whisper's read — red ink for the living position. */
  whisperTone?: 'record' | 'quiet';
  /** Statement face: words (Space Grotesk) or figure (Martian counter). */
  variant?: 'words' | 'figure';
  /** Statement ink — the red-ink read for record figures. */
  tone?: 'ink' | 'record';
  /** Optional right-hand display numeral (96 / 700, Home day number). */
  asideNumeral?: string | number | null;
  /** Optional caps label under the aside numeral (e.g. "Day"). */
  asideLabel?: string | null;
}

export function BoardHead({
  statement,
  statementTestID,
  fact = null,
  factTone = 'muted',
  factSingleLine = false,
  whisper = null,
  whisperTone = 'quiet',
  variant = 'words',
  tone = 'ink',
  asideNumeral = null,
  asideLabel = null,
}: BoardHeadProps) {
  const { colors } = useAppTheme();
  const statementColor = tone === 'record' ? colors.brandText : colors.text;
  const hasAside = asideNumeral != null && asideNumeral !== '';

  return (
    // THE FIGURE PLATE (the atelier pass): a figure-statement — the
    // streak, the tonnage, the count — is the page's one figure and
    // gets the plate's air: extra breath below before the page starts.
    <View style={variant === 'figure' ? styles.figurePlate : null}>
      {whisper ? (
        <Text
          style={[
            styles.whisper,
            { color: whisperTone === 'record' ? colors.brandText : colors.textMuted },
          ]}
        >
          {whisper}
        </Text>
      ) : null}
      {hasAside ? (
        <View style={styles.asideRow}>
          <Text
            testID={statementTestID}
            style={[
              styles.heroStatement,
              Platform.OS === 'web' ? styles.balanceWeb : null,
              { color: statementColor },
            ]}
          >
            {statement}
          </Text>
          <View style={styles.asideBlock}>
            <Text style={[styles.asideNumeral, { color: colors.text }]}>
              {String(asideNumeral)}
            </Text>
            {asideLabel ? (
              <Text style={[styles.asideLabel, { color: colors.textMuted }]}>
                {asideLabel}
              </Text>
            ) : null}
          </View>
        </View>
      ) : (
        <Text
          testID={statementTestID}
          style={[
            variant === 'figure' ? styles.figureStatement : styles.statement,
            // The record read wears brandText — the text companion — so
            // every record mark in the app speaks one red token (RegisterLine,
            // the clock, the grid's today); `brand` stays the fill slot.
            { color: statementColor },
          ]}
          numberOfLines={2}
        >
          {statement}
        </Text>
      )}
      {fact ? (
        // Wraps, never ellipsizes (the sight amendment) — unless the
        // caller spends factSingleLine (the muscles summary's one-line
        // law; the owner's correction).
        <Text
          style={[
            factTone === 'secondary' ? styles.factSecondary : styles.fact,
            { color: factTone === 'secondary' ? colors.textSecondary : colors.textMuted },
          ]}
          numberOfLines={factSingleLine ? 1 : undefined}
        >
          {fact}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  whisper: {
    ...theme.typography.mobileEyebrow,
    marginBottom: 6,
  },
  // The figure plate's extra breath (see the render comment).
  figurePlate: {
    marginBottom: 12,
  },
  asideRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
  },
  heroStatement: {
    ...theme.typography.mobileHero,
    flex: 1,
    minWidth: 0,
  },
  balanceWeb: {
    textWrap: 'balance',
  } as unknown as TextStyle,
  asideBlock: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  asideNumeral: {
    ...theme.typography.mobileCounter,
    fontSize: ASIDE_NUMERAL_SIZE,
    lineHeight: ASIDE_NUMERAL_LINE_HEIGHT,
  },
  asideLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  statement: {
    ...INTERVAL.statement,
  },
  figureStatement: {
    ...theme.typography.mobileCounter,
  },
  fact: {
    ...INTERVAL.fact,
  },
  factSecondary: {
    ...theme.typography.mobileMeta,
    marginTop: 8,
  },
});

export default BoardHead;
