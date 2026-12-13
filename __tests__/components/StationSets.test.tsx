// __tests__/components/StationSets.test.tsx
// Tests for StationSets: horizontal TimetableCell strip, done/live/planned/add
// states, PR stamp in top-left corner, 44x44 remove button, bodyweight display,
// testIDs, and accessibility labels.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { StationSets } from '../../components/composed/StationSets';
import { COPY_MULTIPLY, COPY_RANGE_DASH } from '../../services';
import { joinFacts } from '../../utils';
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

  it('switches the live cell to "Set n · add" once logged sets reach or pass the plan and never wraps', () => {
    const sets = [1, 2, 3, 4].map((position) => ({
      localId: `s${position}`,
      position,
      displayWeight: '300',
      reps: 10,
    }));

    const { container } = render(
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
    expect(liveCell?.textContent).toContain(joinFacts(['Set 5', 'add']));
    expect(liveCell?.textContent).toContain(`${X} 10${R}12`);

    const stripScroll = container.querySelector('[testid="stage-set-strip"]');
    expect(stripScroll?.getAttribute('horizontal')).toBeDefined();

    // Every cell slot enforces minWidth >= 78.
    const row1Slot = container.querySelector('[testid="stage-set-row-1"]')?.parentElement ?? null;
    expect(flattenedStyle(row1Slot).minWidth).toBe(78);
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

    const cellMinWidth = Number(slotStyle.minWidth);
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
    expect(btnRight + btnWidth).toBeLessThanOrEqual(cellMinWidth);
    expect(btnTop + btnHeight).toBeLessThanOrEqual(cellMinHeight);
  });
});
