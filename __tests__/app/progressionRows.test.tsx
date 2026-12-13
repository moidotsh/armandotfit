// __tests__/app/progressionRows.test.tsx
// Tests for Progress (app/progression.tsx) rows:
// - Personal bests: wrapping movement name + setup on the left column,
//   non-shrinking estimated max + "{weight} {unit} × {reps} · {date}"
//   on the right column.
// - Records by date: wrapping movement name (no numberOfLines={1}),
//   unclamped setup sublabel, date prefix and non-shrinking red figure.

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { theme } from '../../constants';
import { BestsRow, PrTimelineRow, formatBestsMeta } from '../../app/progression';
import type { PersonalBest, PrEvent } from '../../services';
import { fromDisplayWeight, joinFacts } from '../../utils';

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

const LONG_SETUP = 'underhand, lat bar, dual pulley';

describe('Progression — Personal bests row', () => {
  it('places wrapping movement and setup at left, and non-shrinking e1RM with weight/unit/reps/date at right', () => {
    const pb: PersonalBest = {
      key: 'lat pulldown|underhand, lat bar, dual pulley',
      exerciseName: 'Lat Pulldown',
      setupLabel: LONG_SETUP,
      loadBasis: 'total',
      bestWeight: fromDisplayWeight(300, 'lb'),
      bestTotalKg: fromDisplayWeight(300, 'lb'),
      bestReps: 9,
      bestE1rm: fromDisplayWeight(400, 'lb'),
      bestAt: '2026-12-03T12:00:00.000Z',
    };

    const { container } = render(
      <Wrap>
        <BestsRow pb={pb} unit="lb" adjustedE1rm={pb.bestE1rm} />
      </Wrap>,
    );

    const nameEl = container.querySelector(`[testid="gauge-wall-name-${pb.key}"]`);
    const figEl = container.querySelector(`[testid="gauge-wall-figure-${pb.key}"]`);
    const setupEl = container.querySelector(`[testid="gauge-wall-setup-${pb.key}"]`);
    const metaEl = container.querySelector(`[testid="gauge-wall-meta-${pb.key}"]`);

    // Movement sits alone on the name line and wraps freely (no line clamp).
    expect(nameEl?.textContent).toBe('Lat Pulldown');
    expect(nameEl?.textContent).not.toContain(LONG_SETUP);
    expect(nameEl?.getAttribute('numberoflines')).toBeNull();

    // Figure prints whole and never shrinks.
    expect(figEl?.textContent).toBe('400');
    const figStyle = flattenedStyle(figEl);
    expect(figStyle.flexShrink).toBe(0);
    expect(figStyle.flexGrow).toBe(0);

    // Setup label sits on its own unclamped line under the movement name.
    expect(setupEl?.textContent).toBe(LONG_SETUP);
    expect(setupEl?.getAttribute('numberoflines')).toBeNull();

    // Detail line carries "{weight} {unit} × {reps} · {date}" and does not carry the setup label.
    const expectedDate = new Date(pb.bestAt).toLocaleDateString(undefined, {
      month: '2-digit',
      day: '2-digit',
    });
    expect(metaEl?.textContent).toBe(
      joinFacts(['300 lb × 9', expectedDate]),
    );
    expect(metaEl?.textContent).not.toContain(LONG_SETUP);
    expect(metaEl?.textContent?.endsWith(expectedDate)).toBe(true);
  });

  it('keeps a 48-char setup label on its own left-column node separate from the right-column detail line', () => {
    const maxSetup = 'wide neutral mag grip, seat pin 4, slow eccentric';
    const pb: PersonalBest = {
      key: `lat pulldown|${maxSetup}`,
      exerciseName: 'Lat Pulldown',
      setupLabel: maxSetup,
      loadBasis: 'total',
      bestWeight: fromDisplayWeight(240, 'lb'),
      bestTotalKg: fromDisplayWeight(240, 'lb'),
      bestReps: 10,
      bestE1rm: fromDisplayWeight(320, 'lb'),
      bestAt: '2026-12-11T12:00:00.000Z',
    };

    const { container } = render(
      <Wrap>
        <BestsRow pb={pb} unit="lb" adjustedE1rm={pb.bestE1rm} />
      </Wrap>,
    );

    const row = container.querySelector(`[testid="gauge-wall-row-${pb.key}"]`)!;
    const nameEl = container.querySelector(`[testid="gauge-wall-name-${pb.key}"]`)!;
    const setupEl = container.querySelector(`[testid="gauge-wall-setup-${pb.key}"]`)!;
    const figEl = container.querySelector(`[testid="gauge-wall-figure-${pb.key}"]`)!;
    const metaEl = container.querySelector(`[testid="gauge-wall-meta-${pb.key}"]`)!;

    const texts: Element[] = Array.from(row.querySelectorAll('text'));
    expect(texts.indexOf(setupEl)).toBe(texts.indexOf(nameEl) + 1);
    expect(texts.indexOf(metaEl)).toBe(texts.indexOf(figEl) + 1);
    expect(setupEl.textContent).toBe(maxSetup);
    expect(metaEl.textContent).not.toContain(maxSetup);
  });

  it('omits the setup line for a plain lift', () => {
    const pb: PersonalBest = {
      key: 'dumbbell curl|',
      exerciseName: 'Dumbbell Curl',
      setupLabel: null,
      loadBasis: 'per-side',
      bestWeight: fromDisplayWeight(28, 'lb'),
      bestTotalKg: fromDisplayWeight(56, 'lb'),
      bestReps: 12,
      bestE1rm: fromDisplayWeight(78.4, 'lb'),
      bestAt: '2026-12-09T12:00:00.000Z',
    };

    const { container } = render(
      <Wrap>
        <BestsRow pb={pb} unit="lb" adjustedE1rm={pb.bestE1rm} />
      </Wrap>,
    );

    const nameEl = container.querySelector(`[testid="gauge-wall-name-${pb.key}"]`);
    const figEl = container.querySelector(`[testid="gauge-wall-figure-${pb.key}"]`);
    const setupEl = container.querySelector(`[testid="gauge-wall-setup-${pb.key}"]`);
    const metaEl = container.querySelector(`[testid="gauge-wall-meta-${pb.key}"]`);

    expect(nameEl?.textContent).toBe('Dumbbell Curl');
    expect(figEl?.textContent).toBe('78.4');
    expect(flattenedStyle(figEl).flexShrink).toBe(0);
    expect(setupEl).toBeNull();
    expect(metaEl?.textContent).toBe(
      formatBestsMeta({
        bestAt: pb.bestAt,
        displayWeight: '28',
        unit: 'lb',
        bestReps: 12,
      }),
    );
  });
});

describe('Progression — Records by date row', () => {
  it('wraps movement name and setup label and keeps the record figure in brandText red', () => {
    const pr: PrEvent = {
      key: 'lat pulldown|underhand, lat bar, dual pulley',
      at: Date.parse('2026-12-03T12:00:00.000Z'),
      exerciseName: 'Lat Pulldown',
      setupLabel: LONG_SETUP,
      loadBasis: 'total',
      weight: fromDisplayWeight(300, 'lb'),
      totalWeightKg: fromDisplayWeight(300, 'lb'),
      reps: 9,
    };

    const { container, getByText } = render(
      <Wrap>
        <PrTimelineRow pr={pr} unit="lb" index={0} />
      </Wrap>,
    );

    const movementEl = getByText('Lat Pulldown');
    const setupEl = getByText(LONG_SETUP);
    const figEl = container.querySelector('[testid="pr-timeline-figure-0"]');

    expect(movementEl.textContent).toBe('Lat Pulldown');
    expect(movementEl.getAttribute('numberoflines')).toBeNull();
    expect(setupEl.textContent).toBe(LONG_SETUP);
    expect(setupEl.getAttribute('numberoflines')).toBeNull();
    expect(figEl?.textContent).toBe('300 × 9');
    expect(flattenedStyle(figEl).flexShrink).toBe(0);
    expect(flattenedStyle(figEl).color).toBe(theme.colors.light.brandText);
  });

  it('renders plain PR rows with movement name and figure and no extra sublabel node', () => {
    const pr: PrEvent = {
      key: 'dumbbell curl|',
      at: Date.parse('2026-12-09T12:00:00.000Z'),
      exerciseName: 'Dumbbell Curl',
      setupLabel: null,
      loadBasis: 'per-side',
      weight: fromDisplayWeight(28, 'lb'),
      totalWeightKg: fromDisplayWeight(56, 'lb'),
      reps: 12,
    };

    const { container, getByText } = render(
      <Wrap>
        <PrTimelineRow pr={pr} unit="lb" index={1} />
      </Wrap>,
    );

    const row = container.querySelector('[testid="pr-timeline-line-1"]')!;
    // Date prefix + movement label + figure = 3 text nodes (no sublabel).
    expect(row.querySelectorAll('text')).toHaveLength(3);
    expect(getByText('Dumbbell Curl')).toBeTruthy();
    expect(container.querySelector('[testid="pr-timeline-figure-1"]')?.textContent).toBe('28 × 12');
  });
});
