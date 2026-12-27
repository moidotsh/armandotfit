// __tests__/components/StationSets.test.tsx
// Tests for StationSets: the Floor's set row as a wrapping strip of
// TimetableCells that never scrolls sideways (d21) — done/live/planned/add
// states (the add cell quiet: "Add set" over the range on a hairline, d24),
// PR stamp in top-left corner, 44x44 remove button, bodyweight display,
// testIDs, accessibility labels, and the wrap arithmetic (up to five cells
// share 350 on one line; the sixth wraps at the same width).

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { StationSets } from '../../components/composed/StationSets';
import { SESSION_TIMETABLE_CELL_FLOOR } from '../../components/composed';
import { COPY_MULTIPLY, COPY_RANGE_DASH } from '../../services';
import { theme } from '../../constants';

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

function reactProps(el: Element | null): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  return (el as unknown as Record<string, Record<string, unknown>>)[key] ?? {};
}

/** Lay the strip out at a measured container width, the way onLayout would. */
function layoutAt(container: HTMLElement, width: number) {
  const strip = container.querySelector('[testid="stage-set-strip"]');
  const onLayout = reactProps(strip).onLayout;
  if (typeof onLayout !== 'function') throw new Error('strip has no onLayout');
  act(() => {
    (onLayout as (e: unknown) => void)({ nativeEvent: { layout: { width, height: 0 } } });
  });
}

function slotWidths(container: HTMLElement, line: number): number[] {
  const el = container.querySelector(`[testid="stage-set-line-${line}"]`);
  if (!el) throw new Error(`no line ${line}`);
  return Array.from(el.children).map((slot) => Number(flattenedStyle(slot).width));
}

const X = COPY_MULTIPLY;
const R = COPY_RANGE_DASH;

describe('StationSets', () => {
  it('renders live Set 1 and remaining planned cells when zero sets are logged', () => {
    const { container, getByText } = render(
      <Wrap>
        <StationSets
          sets={[]}
          plannedSets={3}
          targetRange={`8${R}10`}
          unit="kg"
          onRemove={() => {}}
        />
      </Wrap>,
    );

    const liveCell = container.querySelector('[testid="stage-set-live"]');
    expect(liveCell).not.toBeNull();
    expect(liveCell?.textContent).toContain(`${X} 8${R}10`);
    expect(liveCell?.textContent).toContain('Set 1');
    expect(flattenedStyle(liveCell).borderWidth).toBe(2);
    expect(flattenedStyle(liveCell).borderColor).toBe(theme.colors.light.brand);

    const planned2 = container.querySelector('[testid="stage-set-planned-2"]');
    const planned3 = container.querySelector('[testid="stage-set-planned-3"]');
    expect(planned2?.textContent).toContain('Set 2');
    expect(planned2?.textContent).toContain(`${X} 8${R}10`);
    expect(planned3?.textContent).toContain('Set 3');
    expect(getByText('Set 2')).toBeTruthy();
    expect(getByText('Set 3')).toBeTruthy();
  });

  it('renders done cells with testIDs, accessibility labels, top-left PR tag, and 44x44 remove button', () => {
    const onRemove = vi.fn();
    const { container, getByText } = render(
      <Wrap>
        <StationSets
          sets={[
            { localId: 's1', position: 1, displayWeight: '37.5', reps: 10 },
            { localId: 's2', position: 2, displayWeight: '40', reps: 10, isRecord: true },
          ]}
          plannedSets={3}
          targetRange={`8${R}10`}
          unit="kg"
          onRemove={onRemove}
        />
      </Wrap>,
    );

    const row1 = container.querySelector('[testid="stage-set-row-1"]');
    expect(row1).not.toBeNull();
    expect(flattenedStyle(row1).backgroundColor).toBe(theme.colors.light.cardAlt);
    expect(row1?.getAttribute('accessibilitylabel')).toBe(
      `Set 1, 37.5 kg ${X} 10`,
    );
    expect(container.querySelector('[testid="stage-set-figure-1"]')?.textContent).toBe('37.5');

    const row2 = container.querySelector('[testid="stage-set-row-2"]');
    expect(row2?.getAttribute('accessibilitylabel')).toBe(
      `Set 2, 40 kg ${X} 10 — personal record`,
    );
    expect(container.querySelector('[testid="stage-set-figure-2"]')?.textContent).toBe('40');
    const prText = getByText('PR');
    expect(flattenedStyle(prText.parentElement).left).toBe(4);
    expect(flattenedStyle(prText.parentElement).top).toBe(4);

    const removeBtn = container.querySelector('[testid="stage-set-remove-1"]') as HTMLElement;
    expect(removeBtn).not.toBeNull();
    expect(removeBtn.getAttribute('accessibilitylabel')).toBe('Remove set 1');
    expect(flattenedStyle(removeBtn).width).toBe(44);
    expect(flattenedStyle(removeBtn).height).toBe(44);
    fireEvent.click(removeBtn);
    expect(onRemove).toHaveBeenCalledWith('s1');

    // Live cell is Set 3, no Set 4 planned cell.
    expect(container.querySelector('[testid="stage-set-live"]')?.textContent).toContain('Set 3');
    expect(container.querySelector('[testid="stage-set-planned-4"]')).toBeNull();
  });

  it('draws no X on a cell marked removable:false (a set the signed-in lifter may not take back)', () => {
    const onRemove = vi.fn();
    const { container } = render(
      <Wrap>
        <StationSets
          sets={[
            { localId: 's1', position: 1, displayWeight: '61.5', reps: 10, removable: false },
          ]}
          plannedSets={2}
          targetRange={`8${R}10`}
          unit="kg"
          onRemove={onRemove}
        />
      </Wrap>,
    );
    expect(container.querySelector('[testid="stage-set-row-1"]')).not.toBeNull();
    expect(container.querySelector('[testid="stage-set-remove-1"]')).toBeNull();
  });

  it('switches the live cell to the quiet add cell ("Add set" over the range, hairline, muted) once logged sets reach or pass the plan, with nothing scrolling sideways', () => {
    const sets = [1, 2, 3, 4].map((position) => ({
      localId: `s${position}`,
      position,
      displayWeight: '300',
      reps: 10,
    }));

    const { container, getByText } = render(
      <Wrap>
        <StationSets
          sets={sets}
          plannedSets={3}
          targetRange={`10${R}12`}
          unit="lb"
          onRemove={() => {}}
        />
      </Wrap>,
    );

    const liveCell = container.querySelector('[testid="stage-set-live"]');
    // d24: the offer of a set beyond the plan reads "Add set" over the
    // target range; the set number leaves the cell (the count line says
    // how many were done), and the red of a required set leaves with it.
    expect(liveCell?.textContent).toContain('Add set');
    expect(liveCell?.textContent).toContain(`${X} 10${R}12`);
    expect(liveCell?.textContent).not.toContain('Set 5');
    expect(flattenedStyle(liveCell).borderWidth).toBe(1);
    expect(flattenedStyle(liveCell).borderColor).toBe(theme.colors.light.border);
    expect(flattenedStyle(getByText('Add set')).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(getByText(`${X} 10${R}12`)).color).toBe(theme.colors.light.textMuted);

    // The strip's seat is a plain View (no `horizontal` prop, no scrollview
    // host) carrying the former scroller's testID; every cell slot carries
    // its width explicitly and never shrinks — nothing can scroll sideways.
    const stripSeat = container.querySelector('[testid="stage-set-strip"]');
    expect(stripSeat?.tagName.toLowerCase()).toBe('view');
    expect(reactProps(stripSeat).horizontal).toBeUndefined();
    expect(container.querySelectorAll('scrollview')).toHaveLength(0);
    const row1Slot = container.querySelector('[testid="stage-set-row-1"]')?.parentElement ?? null;
    expect(Number(flattenedStyle(row1Slot).width)).toBeGreaterThanOrEqual(SESSION_TIMETABLE_CELL_FLOOR);
    expect(flattenedStyle(row1Slot).minWidth).toBeUndefined();
    expect(flattenedStyle(row1Slot).flexShrink).toBe(0);
  });

  it('d24 — the add cell keeps "Add set" with no target range, stays the live testID, and the done cells keep their ink (a bodyweight station)', () => {
    const { container, getAllByText, getByText, queryByText } = render(
      <Wrap>
        <StationSets
          sets={[
            { localId: 'bw1', position: 1, displayWeight: '0', reps: 15 },
            { localId: 'bw2', position: 2, displayWeight: '0', reps: 15 },
          ]}
          plannedSets={1}
          targetRange=""
          unit="lb"
          bodyweight
          onRemove={() => {}}
        />
      </Wrap>,
    );

    // Plan passed by a logged set: the next cell is the quiet add cell,
    // no range to show.
    const addCell = container.querySelector('[testid="stage-set-live"]');
    expect(addCell).not.toBeNull();
    expect(getByText('Add set')).toBeTruthy();
    expect(addCell?.textContent).toBe('Add set');
    expect(queryByText('Set 3')).toBeNull();
    expect(flattenedStyle(addCell).borderWidth).toBe(1);
    expect(flattenedStyle(addCell).borderColor).toBe(theme.colors.light.border);

    // The logged cell stays a done cell in ink, untouched by the change.
    const done = container.querySelector('[testid="stage-set-row-1"]');
    expect(flattenedStyle(done).backgroundColor).toBe(theme.colors.light.cardAlt);
    expect(flattenedStyle(getAllByText(`${X} 15`)[0]).color).toBe(theme.colors.light.text);
  });

  it('Q21 — no extra cell once the plan is exactly done; it returns with a higher target or a set beyond the plan', () => {
    const logged = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        localId: `s${i + 1}`,
        position: i + 1,
        displayWeight: '100',
        reps: 8,
      }));
    const renderStrip = (sets: ReturnType<typeof logged>, plannedSets: number) =>
      render(
        <Wrap>
          <StationSets sets={sets} plannedSets={plannedSets} targetRange={`8${R}10`} unit="lb" onRemove={() => {}} />
        </Wrap>,
      ).container;

    // Target 3, three logged: the strip ends at Set 3 — no planned-4, no
    // live/add cell, one line.
    const done3 = renderStrip(logged(3), 3);
    expect(done3.querySelector('[testid="stage-set-planned-4"]')).toBeNull();
    expect(done3.querySelector('[testid="stage-set-live"]')).toBeNull();
    layoutAt(done3, 350);
    expect(slotWidths(done3, 0)).toHaveLength(3);
    expect(done3.querySelector('[testid="stage-set-line-1"]')).toBeNull();

    // Target 3, sets still owed: Set 3 is the live cell at two logged, a
    // planned cell at one.
    expect(renderStrip(logged(2), 3).querySelector('[testid="stage-set-live"]')?.textContent).toContain('Set 3');
    expect(renderStrip(logged(1), 3).querySelector('[testid="stage-set-planned-3"]')?.textContent).toContain('Set 3');

    // Target 3, a fourth set logged (the dock's Log set): the fourth cell
    // is back — done, with the quiet add cell after it.
    const done4 = renderStrip(logged(4), 3);
    expect(done4.querySelector('[testid="stage-set-row-4"]')).not.toBeNull();
    expect(done4.querySelector('[testid="stage-set-live"]')?.textContent).toContain('Add set');

    // Target 4 (planned in the programme): planned-4 from the start.
    expect(renderStrip(logged(2), 4).querySelector('[testid="stage-set-planned-4"]')).not.toBeNull();
  });

  it('shares the strip equally and wraps past five cells at the same width — never sideways', () => {
    const six = [1, 2, 3, 4, 5, 6].map((position) => ({
      localId: `s${position}`,
      position,
      displayWeight: '100',
      reps: 8,
    }));
    const { container } = render(
      <Wrap>
        <StationSets sets={six} plannedSets={5} targetRange={`8${R}10`} unit="lb" onRemove={() => {}} />
      </Wrap>,
    );

    // Six logged sets (one beyond the plan) plus the quiet "Add set" cell: at 350 the share
    // (50) is below the floor, so five go on line 1 at 70 and two wrap.
    layoutAt(container, 350);
    expect(slotWidths(container, 0)).toEqual([70, 70, 70, 70, 70]);
    expect(slotWidths(container, 1)).toEqual([70, 70]);
    // Order survives the wrap: line 2 opens with Set 6, then the live cell.
    const line2 = container.querySelector('[testid="stage-set-line-1"]');
    expect(line2?.children[0]?.querySelector('[testid="stage-set-row-6"]')).not.toBeNull();
    expect(line2?.children[1]?.querySelector('[testid="stage-set-live"]')).not.toBeNull();
    // A wrapped line overlaps the line above by its frame: one hairline.
    expect(flattenedStyle(line2).marginTop).toBe(-1);
    // At 375's 335 the share is 55.8: four per line at 83.75, three lines.
    layoutAt(container, 335);
    expect(slotWidths(container, 0)).toEqual([83.75, 83.75, 83.75, 83.75]);
    expect(slotWidths(container, 1)).toEqual([83.75, 83.75, 83.75]);
    expect(container.querySelector('[testid="stage-set-line-2"]')).toBeNull();
  });

  it('keeps the usual three-to-five-set rows on one line, as wide as the strip allows', () => {
    const { container } = render(
      <Wrap>
        <StationSets
          sets={[{ localId: 's1', position: 1, displayWeight: '100', reps: 8 }]}
          plannedSets={3}
          targetRange={`8${R}10`}
          unit="lb"
          onRemove={() => {}}
        />
      </Wrap>,
    );
    layoutAt(container, 350);
    // Done, live (Set 2), planned (Set 3): three equal cells sharing 350.
    expect(slotWidths(container, 0)).toEqual([116.66, 116.66, 116.66]);
    expect(container.querySelector('[testid="stage-set-line-1"]')).toBeNull();
    expect(container.querySelector('[testid="stage-set-line-0"]')?.children[0]?.querySelector('[testid="stage-set-remove-1"]')).not.toBeNull();
  });

  it('prints reps as primary and "reps" as secondary for a bodyweight station', () => {
    const { container, getByText } = render(
      <Wrap>
        <StationSets
          sets={[{ localId: 'bw1', position: 1, displayWeight: '0', reps: 15 }]}
          plannedSets={3}
          targetRange={`12${R}15`}
          unit="lb"
          bodyweight
          onRemove={() => {}}
        />
      </Wrap>,
    );

    expect(container.querySelector('[testid="stage-set-figure-1"]')?.textContent).toBe(
      `${X} 15`,
    );
    expect(getByText('reps')).toBeTruthy();
    expect(container.querySelector('[testid="stage-set-live"]')?.textContent).toContain(
      `${X} 12${R}15`,
    );
    expect(container.querySelector('[testid="stage-set-live"]')?.textContent).toContain('Set 2');
  });

  it('pins the 44x44 remove pressable box strictly inside its own done cell', () => {
    const { container } = render(
      <Wrap>
        <StationSets
          sets={[{ localId: 's1', position: 1, displayWeight: '100', reps: 8 }]}
          plannedSets={3}
          targetRange={`8${R}10`}
          unit="lb"
          onRemove={() => {}}
        />
      </Wrap>,
    );

    const doneCell = container.querySelector('[testid="stage-set-row-1"]');
    const slotStyle = flattenedStyle(doneCell?.parentElement ?? null);
    const cellStyle = flattenedStyle(doneCell);
    const removeBtn = container.querySelector('[testid="stage-set-remove-1"]');
    const removeStyle = flattenedStyle(removeBtn);

    // The slot's width is explicit (never a min the content can outgrow).
    const cellWidth = Number(slotStyle.width);
    expect(cellWidth).toBeGreaterThanOrEqual(SESSION_TIMETABLE_CELL_FLOOR);
    const cellMinHeight = Number(cellStyle.minHeight);
    const btnWidth = Number(removeStyle.width);
    const btnHeight = Number(removeStyle.height);
    const btnTop = Number(removeStyle.top);
    const btnRight = Number(removeStyle.right);

    // Keeps the 44x44 touch target, clips overflow to the cell, and keeps
    // the entire pressable box strictly inside the cell (clearing the 1px
    // overlap with the adjacent live cell).
    expect(slotStyle.overflow).toBe('hidden');
    expect(btnWidth).toBe(44);
    expect(btnHeight).toBe(44);
    expect(btnRight).toBeGreaterThanOrEqual(2);
    expect(btnTop).toBeGreaterThanOrEqual(0);
    expect(btnRight + btnWidth).toBeLessThanOrEqual(cellWidth);
    expect(btnTop + btnHeight).toBeLessThanOrEqual(cellMinHeight);
  });
});
