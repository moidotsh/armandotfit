// __tests__/app/analyticsCharts.test.tsx
// Tests for Analytics (app/analytics.tsx) data displays:
// - ShareBars: ranked horizontal bars in colors.text ("Other" in textMuted),
//   proportional widths with the largest filling 100%, accessible row labels.
// - WeeklyVolumeBars & WeeklyVolumeSection: ink bars with current week in
//   colors.brand, whole grouped figures via formatVolumeWeight on both the
//   from-to line and 1px scale line, percentages kept as percentages.
// - RegisterGrid & buildCalendarColumns: weekday rail at left, unclamped
//   three-letter month ticks above each month's first column (dropping later
//   colliding ticks), and 2px brand outline on today.

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { theme } from '../../constants';
import {
  ShareBars,
  WeeklyVolumeBars,
  WeeklyVolumeSection,
  RegisterGrid,
  buildCalendarColumns,
} from '../../app/analytics';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

/** Read raw React props passed to a mocked host element in jsdom. */
function reactProps(el: Element | null): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  return ((el as unknown as Record<string, Record<string, unknown>>)[key] ?? {});
}

/** Read flattened RN style passed to a mocked host element in jsdom. */
function flattenedStyle(el: Element | null): Record<string, unknown> {
  const raw = reactProps(el).style;
  const out: Record<string, unknown> = {};
  const visit = (item: unknown) => {
    if (!item) return;
    if (Array.isArray(item)) {
      for (const child of item) visit(child);
      return;
    }
    if (typeof item === 'object') {
      Object.assign(out, item);
    }
  };
  visit(raw);
  return out;
}

describe('Analytics — ShareBars (ranked share replacing donut)', () => {
  it('renders proportional bars in primary ink, "Other" in textMuted, and accessible labels', () => {
    const slices = [
      { label: 'Back', value: 0.4 },
      { label: 'Chest', value: 0.2 },
      { label: 'Other', value: 0.4 },
    ];

    const { container } = render(
      <Wrap>
        <ShareBars slices={slices} testID="analytics-share-pie" />
      </Wrap>,
    );

    const root = container.querySelector('[testid="analytics-share-pie"]');
    expect(root).toBeTruthy();

    const rows = Array.from(root!.children);
    expect(rows).toHaveLength(3);
    expect(rows[0].getAttribute('accessibilitylabel')).toBe('Back, 40%');
    expect(rows[1].getAttribute('accessibilitylabel')).toBe('Chest, 20%');
    expect(rows[2].getAttribute('accessibilitylabel')).toBe('Other, 40%');

    // Inside each row: left column -> [name, track -> [bar]]
    const bar0 = rows[0].children[0]?.children[1]?.children[0] ?? null;
    const bar1 = rows[1].children[0]?.children[1]?.children[0] ?? null;
    const bar2 = rows[2].children[0]?.children[1]?.children[0] ?? null;

    expect(flattenedStyle(bar0).width).toBe('100%');
    expect(flattenedStyle(bar0).height).toBe(8);
    expect(flattenedStyle(bar0).backgroundColor).toBe(theme.colors.light.text);

    expect(flattenedStyle(bar1).width).toBe('50%');
    expect(flattenedStyle(bar1).backgroundColor).toBe(theme.colors.light.text);

    expect(flattenedStyle(bar2).backgroundColor).toBe(theme.colors.light.textMuted);
  });
});

describe('Analytics — WeeklyVolumeBars (bars + scale line)', () => {
  it('colors past weeks in ink, the current week in brand red, and formats min/max whole with separators', () => {
    const weeks = [
      { weekStart: '2026-11-29', at: Date.parse('2026-11-29T00:00:00Z'), volumeKg: 9223.2 },
      { weekStart: '2026-12-06', at: Date.parse('2026-12-06T00:00:00Z'), volumeKg: 54947.5 },
    ];

    const { container } = render(
      <Wrap>
        <WeeklyVolumeBars
          weeks={weeks}
          unit="kg"
          now={new Date('2026-12-10T12:00:00')}
          testID="analytics-volume-graph"
        />
      </Wrap>,
    );

    const pastBar = container.querySelector('[testid="analytics-volume-bar-2026-11-29"]');
    const currentBar = container.querySelector('[testid="analytics-volume-bar-2026-12-06"]');
    const scaleLine = container.querySelector('[testid="analytics-volume-scale"]');

    expect(flattenedStyle(pastBar).backgroundColor).toBe(theme.colors.light.text);
    expect(flattenedStyle(currentBar).backgroundColor).toBe(theme.colors.light.brand);

    expect(flattenedStyle(scaleLine).borderTopWidth).toBe(1);
    expect(flattenedStyle(scaleLine).borderTopColor).toBe(theme.colors.light.border);
    const scaleTexts = Array.from(scaleLine!.querySelectorAll('text')).map((t) => t.textContent);
    expect(scaleTexts).toEqual(['9,223 kg', '54,948 kg']);
  });

  it('formats weekly volume summary and scale figures through formatVolumeWeight without decimals and keeps percentages', () => {
    const weeks = [
      { weekStart: '2026-11-01', at: Date.parse('2026-11-01T00:00:00Z'), volumeKg: 16158.6 },
      { weekStart: '2026-11-08', at: Date.parse('2026-11-08T00:00:00Z'), volumeKg: 31200.4 },
      { weekStart: '2026-11-15', at: Date.parse('2026-11-15T00:00:00Z'), volumeKg: 54947.5 },
      { weekStart: '2026-11-22', at: Date.parse('2026-11-22T00:00:00Z'), volumeKg: 28410.1 },
      { weekStart: '2026-11-29', at: Date.parse('2026-11-29T00:00:00Z'), volumeKg: 19800.9 },
      { weekStart: '2026-12-06', at: Date.parse('2026-12-06T00:00:00Z'), volumeKg: 9223.2 },
    ];

    const { container } = render(
      <Wrap>
        <WeeklyVolumeSection
          weeks={weeks}
          unit="kg"
          now={new Date('2026-12-10T12:00:00')}
        />
      </Wrap>,
    );

    const section = container.querySelector('[testid="analytics-volume"]');
    const row = container.querySelector('[testid="analytics-volume-row"]');
    const graph = container.querySelector('[testid="analytics-volume-graph"]');
    const scale = container.querySelector('[testid="analytics-volume-scale"]');

    expect(section).toBeTruthy();
    expect(row).toBeTruthy();
    expect(graph).toBeTruthy();

    const rowTexts = Array.from(row!.querySelectorAll('text')).map((t) => t.textContent);
    expect(rowTexts[0]).toBe('Tonnage');
    expect(rowTexts[1]).toContain('16,159 to 9,223 kg');
    expect(rowTexts[1]).toContain('6 weeks');
    expect(rowTexts[1]).not.toMatch(/\d+\.\d+/);
    expect(rowTexts[2]).toBe('-43%');
    expect(row!.getAttribute('accessibilitylabel')).toBe(
      'Weekly volume: 16,159 to 9,223 kg across 6 weeks, -43 percent',
    );

    const scaleTexts = Array.from(scale!.querySelectorAll('text')).map((t) => t.textContent);
    expect(scaleTexts).toEqual(['9,223 kg', '54,948 kg']);
  });

  it('converts weekly volume figures to whole grouped pounds when unit is lb', () => {
    const weeks = [
      { weekStart: '2026-11-29', at: Date.parse('2026-11-29T00:00:00Z'), volumeKg: 1000 },
      { weekStart: '2026-12-06', at: Date.parse('2026-12-06T00:00:00Z'), volumeKg: 2000 },
    ];

    const { container } = render(
      <Wrap>
        <WeeklyVolumeBars
          weeks={weeks}
          unit="lb"
          now={new Date('2026-12-10T12:00:00')}
          testID="analytics-volume-graph"
        />
      </Wrap>,
    );

    const scaleLine = container.querySelector('[testid="analytics-volume-scale"]');
    const scaleTexts = Array.from(scaleLine!.querySelectorAll('text')).map((t) => t.textContent);
    expect(scaleTexts).toEqual(['2,205 lb', '4,409 lb']);
  });
});

describe('Analytics — RegisterGrid (calendar with rail, month ticks, today outline)', () => {
  it('places three-letter month ticks over each month’s first column', () => {
    const cols = buildCalendarColumns([], '2026-09-10', '2026-12-12');
    const ticks = cols
      .map((c, idx) => (c.monthTick ? { idx, tick: c.monthTick } : null))
      .filter(Boolean);

    expect(ticks.map((t) => t!.tick)).toEqual(['Sep', 'Oct', 'Nov', 'Dec']);
    // Oct 1, Nov 1, Dec 1 each sit in the column carrying their tick.
    for (const item of ticks.slice(1)) {
      const col = cols[item!.idx];
      expect(col.cells.some((c) => c.dayOfMonth === 1)).toBe(true);
    }
  });

  it('keeps the first tick and drops a later tick when columns are narrower than one label', () => {
    // Sep 1 (col 0), Oct 1 (col 4), Nov 1 (col 9), Dec 1 (col 13).
    // With a 5-column minimum gap, Oct (4 cols after Sep) and Dec (4 cols after Nov) collide and are dropped.
    const cols = buildCalendarColumns([], '2026-09-01', '2026-12-12', 5);
    const ticks = cols
      .map((c, idx) => (c.monthTick ? { idx, tick: c.monthTick } : null))
      .filter(Boolean);

    expect(ticks.map((t) => t!.tick)).toEqual(['Sep', 'Nov']);
  });

  it('renders weekday rail, whole unclamped month ticks aligned to their column, and 2px brand outline on today', () => {
    const data = [
      { date: '2026-12-10', sessions: 1 },
      { date: '2026-12-12', sessions: 2 },
    ];

    const { container } = render(
      <Wrap>
        <RegisterGrid
          data={data}
          startDate="2026-11-10"
          endDate="2026-12-12"
          todayISO="2026-12-12"
          testID="analytics-consistency-grid"
        />
      </Wrap>,
    );

    const grid = container.querySelector('[testid="analytics-consistency-grid"]')!;
    const textEls = Array.from(grid.querySelectorAll('text'));
    const texts = textEls.map((t) => t.textContent);
    // Weekday rail S..S plus whole Nov and Dec month ticks.
    expect(texts.slice(0, 7)).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
    expect(texts.slice(7)).toEqual(['Nov', 'Dec']);

    // Month ticks are not line-capped, not clamped to one column's width, and left-aligned over their columns.
    const cols = buildCalendarColumns(data, '2026-11-10', '2026-12-12');
    const tickCols = cols
      .map((c, idx) => (c.monthTick ? idx : null))
      .filter((v): v is number => v !== null);
    const tickEls = textEls.slice(7);
    expect(tickEls).toHaveLength(tickCols.length);
    for (let i = 0; i < tickEls.length; i++) {
      const props = reactProps(tickEls[i]);
      const style = flattenedStyle(tickEls[i]);
      expect(props.numberOfLines).toBeUndefined();
      expect(style.width).toBeUndefined();
      expect(style.position).toBe('absolute');
      expect(style.left).toBe(tickCols[i] * 21);
      expect(style.textTransform).toBe('uppercase');
    }

    const todayCell = container.querySelector('[testid="grid-cell-2026-12-12"]');
    const todayStyle = flattenedStyle(todayCell);
    expect(todayStyle.borderWidth).toBe(2);
    expect(todayStyle.borderColor).toBe(theme.colors.light.brand);
    expect(todayStyle.backgroundColor).toBe(theme.colors.light.text);

    const singleCell = container.querySelector('[testid="grid-cell-2026-12-10"]');
    expect(flattenedStyle(singleCell).backgroundColor).toBe(theme.colors.light.textSecondary);
  });
});
