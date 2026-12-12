// __tests__/components/VerdictRow.test.tsx
// Tests for VerdictRow: question vs consequence copy (weight & bodyweight),
// 60px three-cell segment geometry, red selection state, testIDs, and callbacks.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { VerdictRow } from '../../components/composed/VerdictRow';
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

describe('VerdictRow', () => {
  it('renders the weight question and 60px three-cell segment before a verdict', () => {
    const onRate = vi.fn();
    const { container, getByText, queryByText } = render(
      <Wrap>
        <VerdictRow rating={null} onRate={onRate} testID="stage-rating-ex1" />
      </Wrap>,
    );

    expect(container.querySelector('[testid="stage-rating-ex1"]')).not.toBeNull();
    const question = getByText('How did the weight feel?');
    expect(flattenedStyle(question).fontSize).toBe(theme.typography.mobileEyebrow.fontSize);
    expect(flattenedStyle(question).color).toBe(theme.colors.light.textMuted);
    expect(container.querySelector('[testid="stage-rating-next"]')).toBeNull();
    expect(queryByText(/Noted\./)).toBeNull();

    const heavy = container.querySelector('[testid="stage-rating-heavy"]') as HTMLElement;
    const right = container.querySelector('[testid="stage-rating-right"]') as HTMLElement;
    const light = container.querySelector('[testid="stage-rating-light"]') as HTMLElement;

    expect(heavy.getAttribute('accessibilitylabel')).toBe('Rate the weight: Too heavy');
    expect(right.getAttribute('accessibilitylabel')).toBe('Rate the weight: Just right');
    expect(light.getAttribute('accessibilitylabel')).toBe('Rate the weight: Too light');

    for (const cell of [heavy, right, light]) {
      expect(flattenedStyle(cell).height).toBe(60);
      expect(flattenedStyle(cell).backgroundColor).toBe('transparent');
    }
    expect(flattenedStyle(right).borderLeftWidth).toBe(1);
    expect(flattenedStyle(light).borderLeftWidth).toBe(1);

    expect(flattenedStyle(getByText('\u2212')).fontSize).toBe(22);
    expect(flattenedStyle(getByText('Too heavy')).fontSize).toBe(11);
    expect(getByText('Just right')).toBeTruthy();
    expect(getByText('Too light')).toBeTruthy();

    fireEvent.click(heavy);
    fireEvent.click(right);
    fireEvent.click(light);
    expect(onRate).toHaveBeenNthCalledWith(1, 'heavy');
    expect(onRate).toHaveBeenNthCalledWith(2, 'right');
    expect(onRate).toHaveBeenNthCalledWith(3, 'light');
  });

  it('replaces the question with consequence copy and highlights the chosen cell in brand red', () => {
    const cases = [
      { rating: 'light' as const, copy: 'Noted. The reps climb next time.' },
      { rating: 'heavy' as const, copy: 'Noted. The weight drops next time.' },
      { rating: 'right' as const, copy: 'Noted. Same as last time.' },
    ];

    for (const c of cases) {
      const { container, queryByText, unmount } = render(
        <Wrap>
          <VerdictRow rating={c.rating} onRate={() => {}} testID="stage-rating-ex1" />
        </Wrap>,
      );

      expect(queryByText('How did the weight feel?')).toBeNull();
      const next = container.querySelector('[testid="stage-rating-next"]');
      expect(next?.textContent).toBe(c.copy);
      expect(flattenedStyle(next).fontSize).toBe(14);
      expect(flattenedStyle(next).fontWeight).toBe('600');
      expect(flattenedStyle(next).color).toBe(theme.colors.light.textSecondary);

      const chosen = container.querySelector(`[testid="stage-rating-${c.rating}"]`);
      expect(flattenedStyle(chosen).backgroundColor).toBe(theme.colors.light.brand);
      expect(flattenedStyle(chosen?.querySelector('text') ?? null).color).toBe(
        theme.colors.light.textOnBrand,
      );
      unmount();
    }
  });

  it('uses bodyweight copy for the question and heavy consequence', () => {
    const { getByText, rerender, container } = render(
      <Wrap>
        <VerdictRow rating={null} bodyweight onRate={() => {}} />
      </Wrap>,
    );
    expect(getByText('How did the set feel?')).toBeTruthy();

    rerender(
      <Wrap>
        <VerdictRow rating="heavy" bodyweight onRate={() => {}} />
      </Wrap>,
    );
    expect(container.querySelector('[testid="stage-rating-next"]')?.textContent).toBe(
      'Noted. One rep fewer next time.',
    );
  });
});
