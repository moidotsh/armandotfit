// __tests__/components/StationLinesPartner.test.tsx
// TRAIN TOGETHER (P2; Q30): both lifters in the same columns - mine the
// first line (`300 x 10`), hers her OWN line under it in the muted ink
// (`Tina 136 x 10`), no pipe - and `Tina not today` for a lift the
// partner does not have. Her name prints capitalised.

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { StationLines, partnerFigureLine, formatPartnerName, PARTNER_NOT_TODAY_TEXT } from '../../components/composed/StationLines';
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

  it('prints mine first in ink, the partner on her OWN line under it, no pipe', () => {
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
    const lastPartner = container.querySelector('[testid="sl-last-partner"]')!;
    const planPartner = container.querySelector('[testid="sl-plan-partner"]')!;
    // Her figures are their own text node - not nested in mine.
    expect(lastPartner.textContent).toBe(`Tina 136 ${COPY_MULTIPLY} 10`);
    expect(planPartner.textContent).toBe(`Tina 136 ${COPY_MULTIPLY} 10${COPY_RANGE_DASH}12`);
    const last = container.querySelector('[testid="sl-last"]')!;
    const plan = container.querySelector('[testid="sl-plan"]')!;
    expect(last.textContent).not.toContain('|');
    expect(plan.textContent).not.toContain('|');
    // Mine stays the first line, exactly the figure alone.
    const lastTexts = Array.from(last.querySelectorAll('text')).map((t) => t.textContent);
    const planTexts = Array.from(plan.querySelectorAll('text')).map((t) => t.textContent);
    expect(lastTexts[1]).toBe(`300 ${COPY_MULTIPLY} 10`);
    expect(lastTexts[2]).toBe(`Tina 136 ${COPY_MULTIPLY} 10`);
    expect(planTexts[1]).toBe(`300 ${COPY_MULTIPLY} 8${COPY_RANGE_DASH}12`);
    expect(planTexts[2]).toBe(`Tina 136 ${COPY_MULTIPLY} 10${COPY_RANGE_DASH}12`);
  });

  it('prints her name capitalised', () => {
    expect(formatPartnerName('tina')).toBe('Tina');
    expect(formatPartnerName('Tina')).toBe('Tina');
    expect(formatPartnerName('Partner')).toBe('Partner');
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

describe('StationLines - the range-was note (Q33)', () => {
  it('prints `Range was 8–10` under Today in muted meta, mine and hers, and nothing when null', () => {
    const { container, rerender } = render(
      <Wrap>
        <StationLines
          copy={copy}
          setupLabel={null}
          onPressSetup={() => {}}
          rangeWas={`8${COPY_RANGE_DASH}10`}
          partner={{ name: 'Tina', last: null, today: null, rangeWas: `10${COPY_RANGE_DASH}12` }}
          testID="sl"
        />
      </Wrap>,
    );
    const mine = container.querySelector('[testid="stage-range-was"]')!;
    const hers = container.querySelector('[testid="stage-range-was-partner"]')!;
    expect(mine.textContent).toBe(`Range was 8${COPY_RANGE_DASH}10`);
    expect(hers.textContent).toBe(`Range was 10${COPY_RANGE_DASH}12`);
    // Under Today, not under Last time.
    expect(container.querySelector('[testid="sl-plan"]')?.contains(mine)).toBe(true);
    expect(container.querySelector('[testid="sl-plan"]')?.contains(hers)).toBe(true);
    // Hers reads first, then mine (the Q32 order).
    expect(hers.compareDocumentPosition(mine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    rerender(
      <Wrap>
        <StationLines copy={copy} setupLabel={null} onPressSetup={() => {}} testID="sl" />
      </Wrap>,
    );
    expect(container.querySelector('[testid="stage-range-was"]')).toBeNull();
    expect(container.querySelector('[testid="stage-range-was-partner"]')).toBeNull();
  });
});
