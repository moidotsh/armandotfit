// __tests__/app/settingsPartnerInvite.test.tsx
// Settings, Training partner screen (Q2; Q7 moved it to its own screen): the invite block - `Your invite`
// over the QR, two text buttons, the meta line - with no partner, and
// the linked words with one; the fallback field and `Your code:` stay.
// Share the link uses navigator.share when the browser has it, else
// copies and says `Link copied`; Send by email opens a mailto whose
// body holds the link.

import React from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as RN from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { sessionSaveQueue } from '../../services';
import {
  useAuthStore,
  useNetworkStore,
  useProgramOverrideStore,
  useWorkoutStore,
} from '../../stores';
import { AuthService } from '../../utils/supabase';
import {
  PARTNER_INVITE_EMAIL_SENTENCE,
  PARTNER_INVITE_SHARE_TITLE,
  buildPartnerInviteMailto,
  buildPartnerInviteUrl,
} from '../../utils';
// Q7: the invite moved with its section to app/settings/partner.tsx.
import SettingsScreen from '../../app/settings/partner';
import type { Profile } from '../../shared/types';

const MY_CODE = 'pc_KOBA_2026';

const SIGNED_IN_PROFILE: Profile = {
  id: 'user-1',
  displayName: 'Koba',
  restDays: [],
  dynamicRestDays: 0,
  daysOff: [],
  weightUnit: 'lb',
  programPreference: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

/** The RN mock forwards testID as a `testid` attribute. */
function byId(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector(`[testid="${id}"]`);
}

function renderSettings(
    partner: { partnerDisplayName: string; connectedAt?: string } | null,
  ) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } },
  });
  qc.setQueryData(queryKeys.partner.myCode(), MY_CODE);
  qc.setQueryData(queryKeys.partner.current(), partner);
  qc.setQueryData(queryKeys.profile.current(), SIGNED_IN_PROFILE);
  qc.setQueryData(queryKeys.workouts.history(), []);
  qc.setQueryData(queryKeys.bodyWeight.history(), []);
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <SettingsScreen />
          </ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  cleanup();
  useAuthStore.getState().reset();
  useAuthStore.getState().setStatus('authenticated');
  useNetworkStore.getState().setOnline();
  useWorkoutStore.getState().resetSession();
  useProgramOverrideStore.setState({ overrides: {} });
  sessionSaveQueue.reset();
  vi.spyOn(AuthService, 'onAuthStateChange').mockReturnValue(() => {});
  vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
    userId: 'user-1',
    email: 'me@example.com',
    accessToken: 'tok',
    refreshToken: 'ref',
  });
});

afterEach(() => {
  cleanup();
  sessionSaveQueue.reset();
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  vi.restoreAllMocks();
});

const inviteUrl = () => buildPartnerInviteUrl(MY_CODE, window.location.origin);

describe('Settings, the Training partner screen (Q2)', () => {
  it('with no partner: the invite block, the meta line, the fallback field and Your code', async () => {
    const { container, getByText, queryByText } = renderSettings(null);

    await waitFor(() => expect(byId(container, 'settings-partner-qr')).toBeTruthy());
    expect(getByText('Your invite')).toBeTruthy();
    expect(byId(container, 'settings-partner-share')?.textContent).toBe('Share the link');
    expect(byId(container, 'settings-partner-email')?.textContent).toBe('Send by email');
    expect(getByText('They scan it, or you send the link. No code to type.')).toBeTruthy();
    expect(getByText('Or enter a code')).toBeTruthy();
    expect(byId(container, 'partner-code-input')).toBeTruthy();
    expect(byId(container, 'partner-connect')).toBeTruthy();
    expect(byId(container, 'settings-partner-code')?.textContent).toBe(`Your code: ${MY_CODE}`);
    expect(queryByText('You are linked. Share the link only to relink.')).toBeNull();
  });

  it('with a partner: the partner line and the linked words, the QR still shows, no fallback field', async () => {
    const { container, getByText } = renderSettings({ partnerDisplayName: 'Tina' });

    await waitFor(() => expect(byId(container, 'settings-partner-qr')).toBeTruthy());
    expect(getByText('Tina')).toBeTruthy();
    expect(byId(container, 'partner-disconnect')).toBeTruthy();
    expect(getByText('You are linked. Share the link only to relink.')).toBeTruthy();
    expect(byId(container, 'partner-code-input')).toBeNull();
    expect(byId(container, 'settings-partner-code')?.textContent).toBe(`Your code: ${MY_CODE}`);
  });

  it('Share the link uses navigator.share when the browser has it', async () => {
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'share', { configurable: true, value: share });
    const { container } = renderSettings(null);

    await waitFor(() => expect(byId(container, 'settings-partner-share')).toBeTruthy());
    fireEvent.click(byId(container, 'settings-partner-share')!);

    await waitFor(() =>
      expect(share).toHaveBeenCalledWith({ title: PARTNER_INVITE_SHARE_TITLE, url: inviteUrl() }),
    );
    expect(byId(container, 'settings-partner-note')).toBeNull();
  });

  it('Share the link copies to the clipboard otherwise and says Link copied', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const { container } = renderSettings(null);

    await waitFor(() => expect(byId(container, 'settings-partner-share')).toBeTruthy());
    fireEvent.click(byId(container, 'settings-partner-share')!);

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(inviteUrl()));
    await waitFor(() => expect(byId(container, 'settings-partner-note')?.textContent).toBe('Link copied'));
  });

  it('Send by email opens a mailto whose body holds the link', async () => {
    const openURL = vi.spyOn(RN.Linking, 'openURL').mockResolvedValue(() => undefined);
    const { container } = renderSettings(null);

    await waitFor(() => expect(byId(container, 'settings-partner-email')).toBeTruthy());
    fireEvent.click(byId(container, 'settings-partner-email')!);

    await waitFor(() => expect(openURL).toHaveBeenCalledTimes(1));
    const href = (openURL.mock.calls[0] as unknown[])[0] as string;
    expect(href).toBe(buildPartnerInviteMailto(inviteUrl()));
    const body = new URLSearchParams(href.slice('mailto:?'.length)).get('body') ?? '';
    expect(body.split('\n')[1]).toBe(inviteUrl());
    expect(body).toContain(PARTNER_INVITE_EMAIL_SENTENCE);
    expect(byId(container, 'settings-partner-share')).toBeTruthy();
  });
});
