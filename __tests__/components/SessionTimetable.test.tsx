// __tests__/components/SessionTimetable.test.tsx
// Tests for SessionTimetable: 2px ink top rule, 116px station column, equal
// set columns that share the container's width and WRAP below the cell
// floor (never scroll sideways, d21), the fitColumns arithmetic for 390 /
// 375 / 490 (grid and strip), optional head row, station index/name/note/
// control, TimetableCell states with top-left PR stamps, trailing cell,
// and row/cell press handlers.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { ThemeProvider } from '../../context';
import {
  SessionTimetable,
  fitColumns,
  SESSION_TIMETABLE_STATION_WIDTH,
  SESSION_TIMETABLE_CELL_FLOOR,
  type SessionTimetableRow,
} from '../../components/composed';
import { theme } from '../../constants';
import { COPY_MULTIPLY, COPY_RANGE_DASH } from '../../services';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

function reactProps(el: Element | null): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  return (el as unknown as Record<string, Record<string, unknown>>)[key] ?? {};
}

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

/** Lay the grid out at a measured container width, the way onLayout would. */
function layoutAt(container: HTMLElement, testID: string, width: number) {
  const frame = container.querySelector(`[testid="${testID}"]`);
  const onLayout = reactProps(frame).onLayout;
  if (typeof onLayout !== 'function') throw new Error('frame has no onLayout');
  act(() => {
    (onLayout as (e: unknown) => void)({ nativeEvent: { layout: { width, height: 0 } } });
  });
}

function slotWidths(container: HTMLElement, lineTestID: string): number[] {
  const line = container.querySelector(`[testid="${lineTestID}"]`);
  if (!line) throw new Error(`no line ${lineTestID}`);
  return Array.from(line.children).map((slot) => Number(flattenedStyle(slot).width));
}

const X = COPY_MULTIPLY;
const R = COPY_RANGE_DASH;

// The container the owner's phones give the grid and the strip alike
// (the window less the Floor's 20px padding each side), at 390, 375 and
// the 490 test width. The grid's columns share what is left of its 116px
// station column; the strip's share all of it.
const CONTAINER_390 = 350;
const CONTAINER_375 = 335;
const CONTAINER_490 = 450;

describe('fitColumns (the sideways law\'s arithmetic)', () => {
  it('shares the width left of the leading cell equally while the share stays at or above the floor', () => {
    expect(fitColumns(350, 116, 1)).toEqual({ columnWidth: 234, lines: [[0]] });
    expect(fitColumns(350, 116, 2)).toEqual({ columnWidth: 117, lines: [[0, 1]] });
    expect(fitColumns(350, 116, 3)).toEqual({ columnWidth: 78, lines: [[0, 1, 2]] });
    expect(fitColumns(335, 116, 3)).toEqual({ columnWidth: 73, lines: [[0, 1, 2]] });
    // The Floor's strip has no leading cell.
    expect(fitColumns(350, 0, 3)).toEqual({ columnWidth: 116.66, lines: [[0, 1, 2]] });
    expect(fitColumns(350, 0, 4)).toEqual({ columnWidth: 87.5, lines: [[0, 1, 2, 3]] });
  });

  it('wraps onto further lines at the SAME width once the equal share would fall below the floor', () => {
    const four = fitColumns(350, 116, 4);
    // 58.5 is below the floor: three fit at 78, the fourth wraps.
    expect(four.columnWidth).toBe(78);
    expect(four.lines).toEqual([[0, 1, 2], [3]]);
    expect(fitColumns(350, 116, 5).lines).toEqual([[0, 1, 2], [3, 4]]);
    expect(fitColumns(350, 116, 6).lines).toEqual([[0, 1, 2], [3, 4, 5]]);
    expect(fitColumns(350, 116, 7).lines).toEqual([[0, 1, 2], [3, 4, 5], [6]]);
    // Every column lands on exactly one line, in order.
    for (let n = 1; n <= 9; n += 1) {
      const { lines } = fitColumns(335, 116, n);
      expect(lines.flat()).toEqual(Array.from({ length: n }, (_, i) => i));
    }
  });

  it('never lays a line out wider than the width it shares', () => {
    for (const container of [320, 350, 375, 490, 1024]) {
      for (const leading of [0, 116]) {
        for (let n = 1; n <= 12; n += 1) {
          const { columnWidth, lines } = fitColumns(container, leading, n);
          for (const line of lines) {
            const used = leading + line.length * columnWidth;
            expect(used).toBeLessThanOrEqual(container);
            // Every column is at least the floor unless the container is too narrow for even one.
            if (container - leading >= SESSION_TIMETABLE_CELL_FLOOR) {
              expect(columnWidth).toBeGreaterThanOrEqual(SESSION_TIMETABLE_CELL_FLOOR);
            }
          }
        }
      }
    }
  });

  it('prints the table for the grid at 390, 375 and the 490 test width', () => {
    const table = (available: number) =>
      Array.from({ length: 7 }, (_, i) => {
        const { columnWidth, lines } = fitColumns(available, 116, i + 1);
        return { width: columnWidth, lines: lines.map((l) => l.length) };
      });

    expect(table(CONTAINER_390)).toEqual([
      { width: 234, lines: [1] },
      { width: 117, lines: [2] },
      { width: 78, lines: [3] },
      { width: 78, lines: [3, 1] },
      { width: 78, lines: [3, 2] },
      { width: 78, lines: [3, 3] },
      { width: 78, lines: [3, 3, 1] },
    ]);
    expect(table(CONTAINER_375)).toEqual([
      { width: 219, lines: [1] },
      { width: 109.5, lines: [2] },
      { width: 73, lines: [3] },
      { width: 73, lines: [3, 1] },
      { width: 73, lines: [3, 2] },
      { width: 73, lines: [3, 3] },
      { width: 73, lines: [3, 3, 1] },
    ]);
    expect(table(CONTAINER_490)).toEqual([
      { width: 334, lines: [1] },
      { width: 167, lines: [2] },
      { width: 111.33, lines: [3] },
      { width: 83.5, lines: [4] },
      { width: 83.5, lines: [4, 1] },
      { width: 83.5, lines: [4, 2] },
      { width: 83.5, lines: [4, 3] },
    ]);
  });

  it('prints the table for the Floor strip at 390, 375 and the 490 test width', () => {
    const table = (container: number) =>
      Array.from({ length: 8 }, (_, i) => {
        const { columnWidth, lines } = fitColumns(container, 0, i + 1);
        return { width: columnWidth, lines: lines.map((l) => l.length) };
      });

    expect(table(CONTAINER_390)).toEqual([
      { width: 350, lines: [1] },
      { width: 175, lines: [2] },
      { width: 116.66, lines: [3] },
      { width: 87.5, lines: [4] },
      { width: 70, lines: [5] },
      { width: 70, lines: [5, 1] },
      { width: 70, lines: [5, 2] },
      { width: 70, lines: [5, 3] },
    ]);
    expect(table(CONTAINER_375)).toEqual([
      { width: 335, lines: [1] },
      { width: 167.5, lines: [2] },
      { width: 111.66, lines: [3] },
      { width: 83.75, lines: [4] },
      { width: 83.75, lines: [4, 1] },
      { width: 83.75, lines: [4, 2] },
      { width: 83.75, lines: [4, 3] },
      { width: 83.75, lines: [4, 4] },
    ]);
    expect(table(CONTAINER_490)).toEqual([
      { width: 450, lines: [1] },
      { width: 225, lines: [2] },
      { width: 150, lines: [3] },
      { width: 112.5, lines: [4] },
      { width: 90, lines: [5] },
      { width: 75, lines: [6] },
      { width: 75, lines: [6, 1] },
      { width: 75, lines: [6, 2] },
    ]);
  });

  it('degrades honestly at the edges: no columns, a fractional count, a container narrower than the floor', () => {
    expect(fitColumns(350, 116, 0)).toEqual({ columnWidth: 0, lines: [] });
    expect(fitColumns(350, 116, -2)).toEqual({ columnWidth: 0, lines: [] });
    expect(fitColumns(350, 116, 2.9)).toEqual({ columnWidth: 117, lines: [[0, 1]] });
    // Too narrow for even one column at the floor: one per line at the floor
    // (a figure never shrinks; the container is the thing that is wrong).
    expect(fitColumns(150, 116, 2)).toEqual({ columnWidth: 69, lines: [[0], [1]] });
    // An explicit floor steers the wrap point.
    expect(fitColumns(350, 116, 4, 58).lines).toEqual([[0, 1, 2, 3]]);
    expect(fitColumns(335, 116, 4, 58).lines).toEqual([[0, 1, 2], [3]]);
  });
});

describe('SessionTimetable', () => {
  it('renders a 2px ink top rule, optional Set header row, 116px station column, and no sideways scroller', () => {
    const { container, getByText } = render(
      <Wrap>
        <SessionTimetable
          setColumns={3}
          showHeader
          testIDPrefix="board-grid"
          rows={[
            {
              key: 'st-1',
              index: 1,
              name: 'Incline Barbell Press',
              current: true,
              cells: [
                { state: 'done', primary: '80', secondary: `${X} 8`, record: true, testID: 'c-1-1' },
                { state: 'live', primary: '80', secondary: `${X} 8`, testID: 'c-1-2' },
                { state: 'planned', primary: '', secondary: `${X} 8${R}10`, testID: 'c-1-3' },
              ],
            },
            {
              key: 'st-2',
              index: 2,
              name: 'Lat Pulldown',
              cells: [
                { state: 'planned', primary: '', secondary: `${X} 10${R}12`, testID: 'c-2-1' },
              ],
            },
          ]}
        />
      </Wrap>,
    );

    const frame = container.querySelector('[testid="board-grid"]');
    expect(flattenedStyle(frame).borderTopWidth).toBe(2);
    expect(flattenedStyle(frame).borderTopColor).toBe(theme.colors.light.text);

    // The grid's seat is a plain View (no `horizontal` prop, no scrollview
    // host) carrying the former scroller's testID, as wide as its frame.
    const seat = container.querySelector('[testid="board-grid-scroll"]');
    expect(seat).not.toBeNull();
    expect(seat?.tagName.toLowerCase()).toBe('view');
    expect(seat?.hasAttribute('horizontal')).toBe(false);
    expect(reactProps(seat).horizontal).toBeUndefined();
    expect(flattenedStyle(seat).width).toBe('100%');
    expect(reactProps(seat).overflow).toBeUndefined();
    expect(container.querySelectorAll('scrollview')).toHaveLength(0);

    // Header row prints Set 1..Set 3 in muted mobileEyebrow caps.
    const head = container.querySelector('[testid="board-grid-head"]');
    expect(head).not.toBeNull();
    expect(getByText('Set 1')).toBeTruthy();
    expect(getByText('Set 2')).toBeTruthy();
    expect(getByText('Set 3')).toBeTruthy();
    expect(flattenedStyle(getByText('Set 1')).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(getByText('Set 1')).fontSize).toBe(theme.typography.mobileEyebrow.fontSize);
    expect(container.querySelector('[testid="board-grid-col-3"]')).not.toBeNull();

    // Station column is 116 wide; current index is brand red, non-current is muted.
    const station1 = container.querySelector('[testid="board-grid-row-0-station"]');
    expect(flattenedStyle(station1).width).toBe(116);
    expect(SESSION_TIMETABLE_STATION_WIDTH).toBe(116);
    expect(SESSION_TIMETABLE_CELL_FLOOR).toBe(69);

    const idx1 = container.querySelector('[testid="board-grid-row-0-index"]');
    expect(idx1?.textContent).toBe('01');
    expect(flattenedStyle(idx1).color).toBe(theme.colors.light.brand);
    expect(flattenedStyle(idx1).fontSize).toBe(14);
    expect(flattenedStyle(idx1).fontWeight).toBe('700');

    const idx2 = container.querySelector('[testid="board-grid-row-1-index"]');
    expect(idx2?.textContent).toBe('02');
    expect(flattenedStyle(idx2).color).toBe(theme.colors.light.textMuted);

    const name1 = container.querySelector('[testid="board-grid-row-0-name"]');
    expect(name1?.textContent).toBe('Incline Barbell Press');
    expect(flattenedStyle(name1).fontSize).toBe(14);
    expect(flattenedStyle(name1).fontWeight).toBe('600');
    expect(name1?.getAttribute('numberoflines')).toBeNull();

    // Done cell is tinted with top-left PR stamp; live cell has 2px brand border.
    const c11 = container.querySelector('[testid="c-1-1"]');
    expect(flattenedStyle(c11).backgroundColor).toBe(theme.colors.light.cardAlt);
    // The cell's slot carries its width explicitly (never a min the content can outgrow).
    const slot = c11?.parentElement ?? null;
    expect(Number(flattenedStyle(slot).width)).toBeGreaterThanOrEqual(SESSION_TIMETABLE_CELL_FLOOR);
    expect(flattenedStyle(slot).minWidth).toBeUndefined();
    expect(flattenedStyle(slot).flexShrink).toBe(0);
    const pr = getByText('PR');
    expect(flattenedStyle(pr.parentElement).top).toBe(4);
    expect(flattenedStyle(pr.parentElement).left).toBe(4);

    const c12 = container.querySelector('[testid="c-1-2"]');
    expect(flattenedStyle(c12).borderWidth).toBe(2);
    expect(flattenedStyle(c12).borderColor).toBe(theme.colors.light.brand);
  });

  it('shares the container exactly: three columns at 350 are 78 each on one line, and nothing exceeds the frame', () => {
    const rows: SessionTimetableRow[] = [
      {
        key: 'r1',
        index: 1,
        name: 'Cable Row',
        cells: [
          { state: 'done', primary: '112.5', secondary: `${X} 12`, testID: 'share-1' },
          { state: 'done', primary: '112.5', secondary: `${X} 12`, testID: 'share-2' },
          { state: 'live', primary: `${X} 12${R}15`, secondary: 'Set 3', testID: 'share-3' },
        ],
      },
    ];
    const { container } = render(
      <Wrap>
        <SessionTimetable setColumns={3} showHeader testIDPrefix="share-grid" rows={rows} />
      </Wrap>,
    );
    layoutAt(container, 'share-grid', 350);

    expect(slotWidths(container, 'share-grid-row-0-line-0')).toEqual([78, 78, 78]);
    expect(container.querySelectorAll('[testid="share-grid-row-0-line-1"]')).toHaveLength(0);

    // The widest cells the Board prints — the kg figure and the live range —
    // sit in cells that carry them without growing the row.
    expect(container.querySelector('[testid="share-1"]')?.textContent).toContain('112.5');
    expect(container.querySelector('[testid="share-3"]')?.textContent).toContain(`${X} 12${R}15`);
  });

  it('wraps a fourth column onto a second line at the same width, with one station cell spanning both lines', () => {
    const { container } = render(
      <Wrap>
        <SessionTimetable
          setColumns={4}
          showHeader
          testIDPrefix="wrap-grid"
          rows={[
            {
              key: 'r1',
              index: 1,
              name: 'Pull-up',
              cells: [
                { state: 'done', primary: `${X} 12`, secondary: 'reps', testID: 'w-1' },
                { state: 'done', primary: `${X} 12`, secondary: 'reps', testID: 'w-2' },
                { state: 'done', primary: `${X} 10`, secondary: 'reps', testID: 'w-3' },
                { state: 'done', primary: `${X} 10`, secondary: 'reps', testID: 'w-4' },
              ],
            },
          ]}
        />
      </Wrap>,
    );
    layoutAt(container, 'wrap-grid', 350);

    // Line 1 holds Set 1–3 at 78; line 2 holds Set 4 at the same 78.
    expect(slotWidths(container, 'wrap-grid-row-0-line-0')).toEqual([78, 78, 78]);
    expect(slotWidths(container, 'wrap-grid-row-0-line-1')).toEqual([78, 78, 78]);
    expect(container.querySelectorAll('[testid="wrap-grid-row-0-station"]')).toHaveLength(1);
    expect(container.querySelectorAll('[testid="wrap-grid-row-0-name"]')).toHaveLength(1);
    expect(container.querySelector('[testid="w-4"]')).toBeTruthy();

    // The header wraps the same way: Set 1–3 over line 1, Set 4 over line 2,
    // and the cells past the last column are blank (no text).
    const headLine2 = container.querySelector('[testid="wrap-grid-head-line-1"]');
    expect(headLine2).not.toBeNull();
    expect(headLine2?.textContent).toBe('Set 4');
    expect(container.querySelector('[testid="wrap-grid-col-4"]')).not.toBeNull();
    // Every line of the row is as long as the first, so the row closes as a rectangle.
    const line1 = container.querySelector('[testid="wrap-grid-row-0-line-0"]');
    const line2 = container.querySelector('[testid="wrap-grid-row-0-line-1"]');
    expect(line2?.children.length).toBe(line1?.children.length);
    expect(line2?.children[1]?.textContent).toBe('');
    expect(line2?.children[2]?.textContent).toBe('');
  });

  it('keeps the receipt\'s trailing add column as a column that wraps like the rest', () => {
    const onAddSet = vi.fn();
    const { container } = render(
      <Wrap>
        <SessionTimetable
          setColumns={4}
          showHeader
          testIDPrefix="receipt-grid"
          rows={[
            {
              key: 'ex-1',
              index: 1,
              name: 'Pull-up',
              cells: [1, 2, 3, 4].map((n) => ({
                state: 'done' as const,
                primary: `${X} 10`,
                secondary: 'reps',
                testID: `rc-${n}`,
              })),
              trailingCell: {
                state: 'add',
                primary: '+',
                secondary: 'Add set',
                onPress: onAddSet,
                testID: 'rc-add',
                accessibilityLabel: 'Add a set to Pull-up',
              },
            },
          ]}
        />
      </Wrap>,
    );
    layoutAt(container, 'receipt-grid', 350);

    // Five columns at 350 (234 left of the station): three per line.
    expect(slotWidths(container, 'receipt-grid-row-0-line-0')).toEqual([78, 78, 78]);
    // Line 2: Set 4, the add column, one blank.
    expect(slotWidths(container, 'receipt-grid-row-0-line-1')).toEqual([78, 78, 78]);
    expect(container.querySelector('[testid="rc-4"]')).toBeTruthy();
    expect(container.querySelector('[testid="rc-add"]')?.textContent).toContain('Add set');
    fireEvent.click(container.querySelector('[testid="rc-add"]') as HTMLElement);
    expect(onAddSet).toHaveBeenCalledTimes(1);
    expect(container.querySelectorAll('[testid="receipt-grid-scroll"] scrollview')).toHaveLength(0);
  });

  it('drops the trailing add column when there is no fourth set to print (three sets at 350 stay one line)', () => {
    const onAddSet = vi.fn();
    const { container } = render(
      <Wrap>
        <SessionTimetable
          setColumns={3}
          showHeader
          testIDPrefix="receipt-grid"
          rows={[
            {
              key: 'ex-1',
              index: 1,
              name: 'Tibia Raise',
              cells: [1, 2, 3].map((n) => ({
                state: 'done' as const,
                primary: `${X} 10`,
                secondary: 'reps',
                testID: `rc-${n}`,
              })),
              trailingCell: {
                state: 'add',
                primary: '+',
                secondary: 'Add set',
                onPress: onAddSet,
                testID: 'rc-add',
                accessibilityLabel: 'Add a set to Tibia Raise',
              },
            },
          ]}
        />
      </Wrap>,
    );
    layoutAt(container, 'receipt-grid', 350);

    // Three sets share the one line (78 each, as the fit computes) and
    // the add cell is dropped rather than wrapping onto a second line.
    expect(slotWidths(container, 'receipt-grid-row-0-line-0')).toEqual([78, 78, 78]);
    expect(container.querySelectorAll('[testid="receipt-grid-row-0-line-1"]')).toHaveLength(0);
    expect(container.querySelector('[testid="rc-add"]')).toBeNull();
  });

  it('omits the header row when showHeader is false and fires row press handlers', () => {
    const onRowPress = vi.fn();
    const { container } = render(
      <Wrap>
        <SessionTimetable
          setColumns={2}
          showHeader={false}
          testIDPrefix="board-no-head"
          rows={[
            {
              key: 'r1',
              index: 1,
              name: 'Cable Row',
              testID: 'floor-map-row-0',
              accessibilityLabel: 'Station 1, Cable Row, 1 sets logged. Go to station',
              onPress: onRowPress,
              cells: [{ state: 'done', primary: '60', secondary: `${X} 12` }],
            },
          ]}
        />
      </Wrap>,
    );

    expect(container.querySelector('[testid="board-no-head-head"]')).toBeNull();
    const row = container.querySelector('[testid="floor-map-row-0"]') as HTMLElement;
    expect(row).not.toBeNull();
    expect(row.getAttribute('accessibilitylabel')).toBe(
      'Station 1, Cable Row, 1 sets logged. Go to station',
    );
    // A short row pads its line with blank cells: one logged, one blank.
    expect(row.querySelectorAll('[testid="floor-map-row-0-line-0"] > view')).toHaveLength(2);
    fireEvent.click(row);
    expect(onRowPress).toHaveBeenCalledTimes(1);
  });

  it('renders station notes, control, pressable done cells, and trailing add cell', () => {
    const onEditSet = vi.fn();
    const onAddSet = vi.fn();

    const { container, getByText } = render(
      <Wrap>
        <SessionTimetable
          setColumns={2}
          showHeader
          testIDPrefix="receipt-grid"
          rows={[
            {
              key: 'ex-1',
              index: 1,
              name: 'Pull-up',
              note: 'wide neutral',
              noteTestID: 'receipt-setup-ex1',
              noteSecondary: 'kg',
              noteSecondaryTestID: 'receipt-basis-ex1',
              control: <Text testID="receipt-bw-decl-ex1">let a = BW×0.95 = 76</Text>,
              cells: [
                {
                  state: 'done',
                  primary: `${X} 12`,
                  secondary: 'reps',
                  onPress: onEditSet,
                  testID: 'receipt-set-edit-ex1-1',
                  primaryTestID: 'receipt-set-ex1-1',
                  accessibilityLabel: 'Edit set 1',
                },
              ],
              trailingCell: {
                state: 'add',
                primary: '+',
                secondary: 'Add set',
                onPress: onAddSet,
                testID: 'receipt-add-set-ex1',
                accessibilityLabel: 'Add a set to Pull-up',
              },
            },
          ]}
        />
      </Wrap>,
    );

    const setupNote = container.querySelector('[testid="receipt-setup-ex1"]');
    expect(setupNote?.textContent).toBe('wide neutral');
    expect(flattenedStyle(setupNote).color).toBe(theme.colors.light.textSecondary);
    expect(flattenedStyle(setupNote).fontSize).toBe(14);

    const basisNote = container.querySelector('[testid="receipt-basis-ex1"]');
    expect(basisNote?.textContent).toBe('kg');
    expect(flattenedStyle(basisNote).color).toBe(theme.colors.light.textSecondary);

    expect(container.querySelector('[testid="receipt-bw-decl-ex1"]')?.textContent).toBe(
      'let a = BW×0.95 = 76',
    );

    const figure = container.querySelector('[testid="receipt-set-ex1-1"]');
    expect(figure?.textContent).toBe(`${X} 12`);
    expect(getByText('reps')).toBeTruthy();

    const editCell = container.querySelector('[testid="receipt-set-edit-ex1-1"]') as HTMLElement;
    fireEvent.click(editCell);
    expect(onEditSet).toHaveBeenCalledTimes(1);

    const addCell = container.querySelector('[testid="receipt-add-set-ex1"]') as HTMLElement;
    expect(addCell?.textContent).toContain('Add set');
    fireEvent.click(addCell);
    expect(onAddSet).toHaveBeenCalledTimes(1);
  });
});
