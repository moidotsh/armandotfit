import { describe, it, expect } from 'vitest';
import { INTERVAL, PAGE_GUTTER, BLOCK_GAP, REST_DEFAULT_SEC } from '../../constants';

// THE TIMETABLE presentation-law tokens (owner-sanctioned 2026-12-12):
// one typeface (Archivo, with Archivo Condensed at 12px labels),
// nine-size ramp {112, 40, 28, 22, 17, 15, 14, 12, 11}, exact
// lineHeight per rank, and tabular figures on the counter and ledgers.

const LINE_HEIGHT_BY_RANK: Record<number, number> = {
  112: 101,
  40: 40,
  28: 30,
  22: 25,
  17: 24,
  15: 20,
  14: 19,
  12: 18,
  11: 11,
};

describe('the air law carries over (taste-independent)', () => {
  it('keeps the gutter and block gap', () => {
    expect(PAGE_GUTTER).toBe(20);
    expect(BLOCK_GAP).toBe(32);
  });

  it('spreads statement at 40 and row at 17 in Archivo', () => {
    expect(INTERVAL.statement.fontSize).toBe(40);
    expect(INTERVAL.statement.fontFamily).toBe('Archivo');
    expect(INTERVAL.row.fontSize).toBe(17);
    expect(INTERVAL.row.fontFamily).toBe('Archivo');
  });

  it('uses Archivo and exact timetable lineHeight on every text carrier', () => {
    const tokens = [
      INTERVAL.statement,
      INTERVAL.fact,
      INTERVAL.row,
      INTERVAL.whisper,
      INTERVAL.whisperLine,
      INTERVAL.figure,
      INTERVAL.liveFigure,
      INTERVAL.demotedFigure,
    ] as const;
    for (const token of tokens) {
      expect(['Archivo', 'Archivo Condensed']).toContain(token.fontFamily);
      expect(token.fontSize).toBeDefined();
      expect(token.lineHeight).toBe(LINE_HEIGHT_BY_RANK[token.fontSize as number]);
    }
    // Non-label carriers use the base Archivo family directly.
    for (const token of [
      INTERVAL.statement,
      INTERVAL.fact,
      INTERVAL.row,
      INTERVAL.whisperLine,
      INTERVAL.figure,
      INTERVAL.liveFigure,
      INTERVAL.demotedFigure,
    ] as const) {
      expect(token.fontFamily).toBe('Archivo');
    }
  });
});

describe('the rank carriers (THE TIMETABLE)', () => {
  it('carries THE LIVE FIGURE at the 112 counter rank', () => {
    expect(INTERVAL.liveFigure.fontSize).toBe(112);
    expect(INTERVAL.liveFigure.fontFamily).toBe('Archivo');
    expect(INTERVAL.liveFigure.fontWeight).toBe('700');
    expect(INTERVAL.liveFigure.letterSpacing).toBe(-5);
    expect(INTERVAL.liveFigure.fontVariant).toEqual(['tabular-nums']);
    expect(INTERVAL.liveFigure.lineHeight).toBe(101);
  });

  it('carries the demoted figure at the 40 rank, Archivo, tabular', () => {
    expect(INTERVAL.demotedFigure.fontSize).toBe(40);
    expect(INTERVAL.demotedFigure.fontFamily).toBe('Archivo');
    expect(INTERVAL.demotedFigure.fontVariant).toEqual(['tabular-nums']);
    expect(INTERVAL.demotedFigure.lineHeight).toBe(40);
  });
});

describe('the rest clock constants', () => {
  it('defaults to the one 90s interval', () => {
    expect(REST_DEFAULT_SEC).toBe(90);
  });
});
