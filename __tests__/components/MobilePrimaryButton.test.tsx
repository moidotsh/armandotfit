// __tests__/components/MobilePrimaryButton.test.tsx
//
// THE PLATE GRAMMAR (docs/design/DESIGN.md — the button style): the
// words on the plate are written sentence case in source and set in
// caps BY THE STYLE, never by the string. The kit plate is the one
// place the rule lives for every MobilePrimaryButton site, so the
// rendered label must carry `textTransform: 'uppercase'` in both
// sizes — and the DOM text must stay the sentence-case source string
// (an uppercased string under an uppercasing style is the double-caps
// bug this law retires).

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { MobilePrimaryButton } from '../../components/MobilePremium/MobilePrimaryButton';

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

describe('MobilePrimaryButton — the plate sets caps by style', () => {
  it('the default plate label carries textTransform uppercase over the sentence-case source', () => {
    const { getByText } = render(
      <Wrap>
        <MobilePrimaryButton onPress={() => {}} testID="plate-md">
          Start session
        </MobilePrimaryButton>
      </Wrap>,
    );

    // The DOM text is the source string, untouched — CSS does the capping.
    const label = getByText('Start session');
    expect(label.textContent).toBe('Start session');
    const style = flattenedStyle(label);
    expect(style.textTransform).toBe('uppercase');
    // The plate's face: the action token (15px, tracking 1.8, 600).
    expect(style.fontSize).toBe(15);
    expect(style.letterSpacing).toBe(1.8);
    expect(style.fontWeight).toBe('600');
  });

  it('the small plate label carries the same rule at the compact size', () => {
    const { getByText } = render(
      <Wrap>
        <MobilePrimaryButton onPress={() => {}} size="sm" testID="plate-sm">
          Log set
        </MobilePrimaryButton>
      </Wrap>,
    );

    const label = getByText('Log set');
    expect(label.textContent).toBe('Log set');
    const style = flattenedStyle(label);
    expect(style.textTransform).toBe('uppercase');
    expect(style.fontSize).toBe(12);
    expect(style.lineHeight).toBe(18);
  });

  it('the loading literal is written sentence case and still renders under the rule', () => {
    const { getByText } = render(
      <Wrap>
        <MobilePrimaryButton onPress={() => {}} loading testID="plate-loading">
          Start session
        </MobilePrimaryButton>
      </Wrap>,
    );

    const label = getByText('Please wait\u2026');
    expect(label.textContent).toBe('Please wait\u2026');
    expect(flattenedStyle(label).textTransform).toBe('uppercase');
  });
});
