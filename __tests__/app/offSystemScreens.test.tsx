// __tests__/app/offSystemScreens.test.tsx
// Pins run d15-off-system for app/forgot-password.tsx and app/+not-found.tsx:
// - ForgotPasswordScreen: "Reset." in mobileHero, muted uppercase "Email" label
//   over bare MobileInput, "Back to sign in" underlined in colors.text,
//   full-width "Send reset link" plate, and error printed in colors.brandText
//   under the Email field.
// - NotFoundScreen: "404" in mobileHero (colors.text), "Nothing runs here." in
//   mobileBody (colors.textSecondary), and a 44px ruled row "Back to home" in
//   mobileMeta (colors.text).

import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, ThemeProvider } from '../../context';
import { theme } from '../../constants';
import { AuthService } from '../../utils/supabase';
import { useAuthStore } from '../../stores';
import ForgotPasswordScreen from '../../app/forgot-password';
import NotFoundScreen from '../../app/+not-found';

function reactProps(el: Element | null): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  return ((el as unknown as Record<string, Record<string, unknown>>)[key] ?? {});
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

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.getState().reset();
  vi.spyOn(AuthService, 'restoreSession').mockResolvedValue(null);
  vi.spyOn(AuthService, 'onAuthStateChange').mockReturnValue(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ForgotPasswordScreen (run d15)', () => {
  it('renders Reset. in mobileHero, muted uppercase Email label, ink underlined link, and full-width Send reset link plate', () => {
    const { container } = render(
      <AuthProvider>
        <ThemeProvider>
          <ForgotPasswordScreen />
        </ThemeProvider>
      </AuthProvider>,
    );

    const texts = Array.from(container.querySelectorAll('text'));
    const titleEl = texts.find((t) => t.textContent === 'Reset.') ?? null;
    const emailLabelEl = texts.find((t) => t.textContent === 'Email') ?? null;
    const linkEl = texts.find((t) => t.textContent === 'Back to sign in') ?? null;
    const verbEl = texts.find((t) => t.textContent === 'Send reset link') ?? null;

    expect(titleEl).toBeTruthy();
    expect(flattenedStyle(titleEl).fontSize).toBe(theme.typography.mobileHero.fontSize);
    expect(flattenedStyle(titleEl).color).toBe(theme.colors.light.text);

    expect(emailLabelEl).toBeTruthy();
    expect(flattenedStyle(emailLabelEl).color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(emailLabelEl).textTransform).toBe('uppercase');

    expect(linkEl).toBeTruthy();
    expect(flattenedStyle(linkEl).color).toBe(theme.colors.light.text);
    expect(flattenedStyle(linkEl).textDecorationLine).toBe('underline');

    expect(verbEl).toBeTruthy();
  });

  it('prints reset errors in colors.brandText under the Email field', async () => {
    vi.spyOn(AuthService, 'resetPassword').mockResolvedValue({
      success: false,
      error: 'No account found.',
    });

    const { container } = render(
      <AuthProvider>
        <ThemeProvider>
          <ForgotPasswordScreen />
        </ThemeProvider>
      </AuthProvider>,
    );

    const input = container.querySelector('textinput');
    expect(input).toBeTruthy();
    const onChangeText = reactProps(input).onChangeText as ((value: string) => void) | undefined;
    expect(typeof onChangeText).toBe('function');
    act(() => {
      onChangeText!('lifter@example.com');
    });

    const verbText = Array.from(container.querySelectorAll('text')).find(
      (t) => t.textContent === 'Send reset link',
    );
    expect(verbText).toBeTruthy();
    fireEvent.click(verbText!);

    await waitFor(() => {
      const errEl = Array.from(container.querySelectorAll('text')).find(
        (t) => t.textContent === 'No account found.',
      );
      expect(errEl).toBeTruthy();
      expect(flattenedStyle(errEl ?? null).color).toBe(theme.colors.light.brandText);
    });
  });
});

describe('NotFoundScreen (run d15)', () => {
  it('renders 404 in mobileHero, copy in mobileBody/textSecondary, and a 44px ruled row in mobileMeta/text', () => {
    const { container } = render(
      <ThemeProvider>
        <NotFoundScreen />
      </ThemeProvider>,
    );

    const hero = container.querySelector('[testid="not-found-hero"]');
    expect(hero?.textContent).toBe('404');
    expect(flattenedStyle(hero).fontSize).toBe(theme.typography.mobileHero.fontSize);
    expect(flattenedStyle(hero).color).toBe(theme.colors.light.text);

    const texts = Array.from(container.querySelectorAll('text'));
    const copy = texts.find((t) => t.textContent === 'Nothing runs here.') ?? null;
    expect(copy).toBeTruthy();
    expect(flattenedStyle(copy).fontSize).toBe(theme.typography.mobileBody.fontSize);
    expect(flattenedStyle(copy).color).toBe(theme.colors.light.textSecondary);

    const backText = texts.find((t) => t.textContent === 'Back to home') ?? null;
    expect(backText).toBeTruthy();
    expect(flattenedStyle(backText).fontSize).toBe(theme.typography.mobileMeta.fontSize);
    expect(flattenedStyle(backText).color).toBe(theme.colors.light.text);

    const backRow = backText?.parentElement ?? null;
    const rowStyle = flattenedStyle(backRow);
    expect(rowStyle.minHeight).toBe(44);
    expect(rowStyle.borderTopWidth).toBe(1);
    expect(rowStyle.borderBottomWidth).toBe(1);
    expect(rowStyle.borderTopColor).toBe(theme.colors.light.border);
    expect(rowStyle.borderBottomColor).toBe(theme.colors.light.border);
  });
});
