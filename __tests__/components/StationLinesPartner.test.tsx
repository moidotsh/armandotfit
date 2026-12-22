// __tests__/components/StationLinesPartner.test.tsx
// TRAIN TOGETHER (P2): both lifters on the same rows - `Last time 300 x 10
// | Tina 136 x 10`, `Today 300 x 10-12 | Tina 136 x 10-12` - and
// `Tina not today` for a lift the partner does not have.

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { StationLines, partnerFigureLine, PARTNER_NOT_TODAY_TEXT } from '../../components/composed/StationLines';
import { buildStationCopy, COPY_MULTIPLY, COPY_RANGE_DASH, type StationCopy } from '../../services';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

const copy: StationCopy = buildStationCopy({
  setupLabel: null,
  last: { weightDisplay: '300', reps: 10, range: [8, 10], rating: 'right', at: '2026-12-20T12:00:00.000Z' },
  today: { weightDisplay: '300', range: [8, 12], reason: 'reps_climbed', prevRange: [8, 10] },
  stepDisplay: '5',
  unit: 'lb',
  targetSets: 3,
  loadBasis: 'total',
  nowMs: Date.parse('2026-12-22T12:00:00.000Z'),
});

describe('StationLines - the partner on the same rows (train together, P2)', () => {
  it('without a partner the lines are exactly as before', () => {
    const { container } = render(
      <Wrap>
        <StationLines copy={copy} setupLabel={null} onPressSetup={() => {}} testID="sl" />
      </Wrap>,
    );
    expect(container.querySelector('[testid="sl-last-partner"]')).toBeNull();
    expect(container.querySelector('[testid="sl-plan-partner"]')).toBeNull();
    expect(container.querySelector('[testid="sl-last"] text')?.textContent).toBe('Last time');
  });

  it('prints both lifters on the Last time and Today rows, the partner named', () => {
    const { container } = render(
      <Wrap>
        <StationLines
          copy={copy}
          setupLabel={null}
          onPressSetup={() => {}}
          partner={{ name: 'Tina', last: `136 ${COPY_MULTIPLY} 10`, today: `136 ${COPY_MULTIPLY} 10${COPY_RANGE_DASH}12` }}
          testID="sl"
        />
      </Wrap>,
    );
    expect(container.querySelector('[testid="sl-last-partner"]')?.textContent).toBe(`Tina 136 ${COPY_MULTIPLY} 10`);
    expect(container.querySelector('[testid="sl-plan-partner"]')?.textContent).toBe(`Tina 136 ${COPY_MULTIPLY} 10${COPY_RANGE_DASH}12`);
    const last = container.querySelector('[testid="sl-last"]')!;
    expect(last.textContent).toContain(`300 ${COPY_MULTIPLY} 10 | Tina 136 ${COPY_MULTIPLY} 10`);
    expect(container.querySelector('[testid="sl-plan"]')?.textContent).toContain(
      `300 ${COPY_MULTIPLY} 8${COPY_RANGE_DASH}12 | Tina 136 ${COPY_MULTIPLY} 10${COPY_RANGE_DASH}12`,
    );
  });

  it('reads not today for a lift the partner does not have', () => {
    expect(PARTNER_NOT_TODAY_TEXT).toBe('not today');
    expect(partnerFigureLine({ name: 'Tina', last: null, today: null }, null)).toBe('Tina not today');
    const { container } = render(
      <Wrap>
        <StationLines copy={copy} setupLabel={null} onPressSetup={() => {}} partner={{ name: 'Tina', last: null, today: null }} testID="sl" />
      </Wrap>,
    );
    expect(container.querySelector('[testid="sl-last-partner"]')?.textContent).toBe('Tina not today');
    expect(container.querySelector('[testid="sl-plan-partner"]')?.textContent).toBe('Tina not today');
  });
});
