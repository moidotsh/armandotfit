// __tests__/components/RecordTag.test.tsx
// Render and token tests for the RecordTag PR stamp primitive.

import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { RecordTag } from '../../components/primitives';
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

describe('RecordTag', () => {
  it('renders PR in mobileTag typography on a square red plate', () => {
    const { container, getByText } = render(
      <Wrap>
        <RecordTag testID="pr-tag" />
      </Wrap>,
    );

    const tag = container.querySelector('[testid="pr-tag"]');
    expect(tag).not.toBeNull();
    const tagStyle = flattenedStyle(tag);
    expect(tagStyle.backgroundColor).toBe(theme.colors.light.brand);
    expect(tagStyle.paddingVertical).toBe(4);
    expect(tagStyle.paddingHorizontal).toBe(6);
    expect(tagStyle.borderRadius).toBe(0);

    const text = getByText('PR');
    const textStyle = flattenedStyle(text);
    expect(textStyle.color).toBe(theme.colors.light.textOnBrand);
    expect(textStyle.fontSize).toBe(theme.typography.mobileTag.fontSize);
    expect(textStyle.fontWeight).toBe(theme.typography.mobileTag.fontWeight);
  });
});
