// __tests__/components/SessionTimetable.test.tsx
// Tests for SessionTimetable: 2px ink top rule, 116px station column, equal
// set columns >= 58px (78px floor) scrolling horizontally without wrapping,
// optional head row, station index/name/note/control, TimetableCell states
// with top-left PR stamps, trailing cell, and row/cell press handlers.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { ThemeProvider } from '../../context';
import {
  SessionTimetable,
  SESSION_TIMETABLE_STATION_WIDTH,
  SESSION_TIMETABLE_CELL_MIN_WIDTH,
} from '../../components/composed';
import { theme } from '../../constants';
import { COPY_MULTIPLY, COPY_RANGE_DASH } from '../../services';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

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

const X = COPY_MULTIPLY;
const R = COPY_RANGE_DASH;

describe('SessionTimetable', () => {
  it('renders a 2px ink top rule, optional Set header row, 116px station column, and horizontal scroll', () => {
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

    const scroll = container.querySelector('[testid="board-grid-scroll"]');
    expect(scroll?.getAttribute('horizontal')).toBeDefined();

    // Header row prints Set 1..Set 3 in muted mobileEyebrow caps.
    const head = container.querySelector('[testid="board-grid-head"]');
    expect(head).not.toBeNull();
    expect(getByText('Set 1')).toBeTruthy();
    expect(getByText('Set 2')).toBeTruthy();
    expect(getByText('Set 3')).toBeTruthy();
    expect(flattenedStyle(getByText('Set 1')).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(getByText('Set 1')).fontSize).toBe(theme.typography.mobileEyebrow.fontSize);

    // Station column is 116 wide; current index is brand red, non-current is muted.
    const station1 = container.querySelector('[testid="board-grid-row-0-station"]');
    expect(flattenedStyle(station1).width).toBe(116);
    expect(SESSION_TIMETABLE_STATION_WIDTH).toBe(116);
    expect(SESSION_TIMETABLE_CELL_MIN_WIDTH).toBeGreaterThanOrEqual(58);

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
    expect(flattenedStyle(c11?.parentElement ?? null).minWidth).toBe(SESSION_TIMETABLE_CELL_MIN_WIDTH);
    const pr = getByText('PR');
    expect(flattenedStyle(pr.parentElement).top).toBe(4);
    expect(flattenedStyle(pr.parentElement).left).toBe(4);

    const c12 = container.querySelector('[testid="c-1-2"]');
    expect(flattenedStyle(c12).borderWidth).toBe(2);
    expect(flattenedStyle(c12).borderColor).toBe(theme.colors.light.brand);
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
