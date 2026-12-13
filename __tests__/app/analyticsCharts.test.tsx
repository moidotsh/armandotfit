// __tests__/app/analyticsCharts.test.tsx
// Tests for Analytics (app/analytics.tsx) data displays:
// - ShareBars: ranked horizontal bars in colors.text ("Other" in textMuted),
//   proportional widths with the largest filling 100%, accessible row labels.
// - WeeklyVolumeBars: ink bars with current week in colors.brand and a 1px
//   scale line carrying the smallest and largest weekly figures.
// - RegisterGrid & buildCalendarColumns: weekday rail at left, three-letter
//   month ticks over each month's first column, and 2px brand outline on today.

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { theme } from '../../constants';
import {
  ShareBars,
  WeeklyVolumeBars,
  RegisterGrid,
  buildCalendarColumns,
} from '../../app/analytics';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

/** Read flattened RN style passed to a mocked host element in jsdom. */
function flattenedStyle(el: Element | null): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  const raw = (el as unknown as Record<string, { style?: unknown }>)[key]?.style;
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
  it('colors past weeks in ink, the current week in brand red, and prints min/max on the scale line', () => {
    const weeks = [
      { weekStart: '2026-11-29', at: Date.parse('2026-11-29T00:00:00Z'), value: 12000 },
      { weekStart: '2026-12-06', at: Date.parse('2026-12-06T00:00:00Z'), value: 18500 },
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

    const pastBar = container.querySelector('[testid="analytics-volume-bar-2026-11-29"]');
    const currentBar = container.querySelector('[testid="analytics-volume-bar-2026-12-06"]');
    const scaleLine = container.querySelector('[testid="analytics-volume-scale"]');

    expect(flattenedStyle(pastBar).backgroundColor).toBe(theme.colors.light.text);
    expect(flattenedStyle(currentBar).backgroundColor).toBe(theme.colors.light.brand);

    expect(flattenedStyle(scaleLine).borderTopWidth).toBe(1);
    expect(flattenedStyle(scaleLine).borderTopColor).toBe(theme.colors.light.border);
    const scaleTexts = Array.from(scaleLine!.querySelectorAll('text')).map((t) => t.textContent);
    expect(scaleTexts).toEqual(['12000 lb', '18500 lb']);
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

  it('renders weekday rail, month ticks, and 2px brand outline on today', () => {
    const data = [
      { date: '2026-12-10', sessions: 1 },
      { date: '2026-12-12', sessions: 2 },
    ];

    const { container } = render(
      <Wrap>
        <RegisterGrid
          data={data}
          startDate="2026-11-25"
          endDate="2026-12-12"
          todayISO="2026-12-12"
          testID="analytics-consistency-grid"
        />
      </Wrap>,
    );

    const grid = container.querySelector('[testid="analytics-consistency-grid"]')!;
    const texts = Array.from(grid.querySelectorAll('text')).map((t) => t.textContent);
    // Weekday rail S..S plus Dec month tick.
    expect(texts.slice(0, 7)).toEqual(['S', 'M', 'T', 'W', 'T', 'F', 'S']);
    expect(texts).toContain('Dec');

    const todayCell = container.querySelector('[testid="grid-cell-2026-12-12"]');
    const todayStyle = flattenedStyle(todayCell);
    expect(todayStyle.borderWidth).toBe(2);
    expect(todayStyle.borderColor).toBe(theme.colors.light.brand);
    expect(todayStyle.backgroundColor).toBe(theme.colors.light.text);

    const singleCell = container.querySelector('[testid="grid-cell-2026-12-10"]');
    expect(flattenedStyle(singleCell).backgroundColor).toBe(theme.colors.light.textSecondary);
  });
});
