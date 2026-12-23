// __tests__/app/partnerInvite.test.tsx
// The invite route (Q2, app/partner.tsx): `/partner?code=<code>`.
// - a known code shows the name and Connect
// - Connect calls connectPartner with the code, then shows the
//   connected line
// - an unknown code shows the invite line, no verb
// - a refused connect shows the database's words under the button
// - signed out, Connect is the seam: the lifter is sent to the gate
//   (pushed, the invite stays in the stack) and nothing is written

import React from 'react';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { useAuthStore } from '../../stores';
import { AuthService } from '../../utils/supabase';
import * as partnerRepository from '../../utils/supabase/repositories/PartnerRepository';
import {
  RepositoryErrorCode,
  err,
  ok,
} from '../../utils/supabase/repositories';
import PartnerInviteScreen, {
  PARTNER_INVITE_UNKNOWN_LINE,
  readInviteCode,
} from '../../app/partner';

const TINA = { id: 'user-tina', displayName: 'Tina' };

/** The RN mock forwards testID as a `testid` attribute. */
function byId(container: HTMLElement, id: string): HTMLElement | null {
  return container.querySelector(`[testid="${id}"]`);
}

function renderInvite(code: string) {
  vi.mocked(useLocalSearchParams).mockReturnValue({ code });
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>
            <PartnerInviteScreen />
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
  vi.mocked(useLocalSearchParams).mockReturnValue({});
  vi.restoreAllMocks();
});

describe('readInviteCode', () => {
  it('reads one code, trimming it, and treats a repeated param as its first value', () => {
    expect(readInviteCode(' pc_TINA ')).toBe('pc_TINA');
    expect(readInviteCode(['pc_A', 'pc_B'])).toBe('pc_A');
    expect(readInviteCode(undefined)).toBe('');
    expect(readInviteCode(42)).toBe('');
  });
});

describe('PartnerInviteScreen', () => {
  it('a known code shows the name and Connect', async () => {
    vi.spyOn(partnerRepository, 'findByPartnerCode').mockResolvedValue(ok(TINA));
    const { container, getByText } = renderInvite('pc_TINA');

    await waitFor(() => expect(byId(container, 'partner-invite-name')).toBeTruthy());
    expect(byId(container, 'partner-invite-name')?.textContent).toBe(
      'Tina invited you to log as training partners.',
    );
    expect(getByText('Train together')).toBeTruthy();
    expect(byId(container, 'partner-invite-connect')).toBeTruthy();
    expect(byId(container, 'partner-invite-cancel')).toBeTruthy();
    expect(partnerRepository.findByPartnerCode).toHaveBeenCalledWith('pc_TINA');
  });

  it('Connect calls connectPartner with the code and then shows the connected line', async () => {
    const connectSpy = vi
      .spyOn(partnerRepository, 'connectPartner')
      .mockResolvedValue(
        ok({ partnerId: TINA.id, partnerDisplayName: 'Tina', connectedAt: '2026-12-22T00:00:00.000Z' }),
      );
    vi.spyOn(partnerRepository, 'findByPartnerCode').mockResolvedValue(ok(TINA));
    const { container } = renderInvite('pc_TINA');

    await waitFor(() => expect(byId(container, 'partner-invite-connect')).toBeTruthy());
    fireEvent.click(byId(container, 'partner-invite-connect')!);

    await waitFor(() => expect(byId(container, 'partner-invite-done')).toBeTruthy());
    expect(connectSpy).toHaveBeenCalledTimes(1);
    expect(connectSpy).toHaveBeenCalledWith('pc_TINA');
    expect(byId(container, 'partner-invite-done')?.textContent).toBe(
      'Connected. Tina can start a session and you will see Train together on Home.',
    );
    expect(byId(container, 'partner-invite-connect')).toBeNull();
    expect(byId(container, 'partner-invite-home')).toBeTruthy();
  });

  it('an unknown code shows the invite line and no verb', async () => {
    vi.spyOn(partnerRepository, 'findByPartnerCode').mockResolvedValue(
      err('No lifter found with that partner code', RepositoryErrorCode.NOT_FOUND),
    );
    const { container } = renderInvite('pc_NOPE');

    await waitFor(() => expect(byId(container, 'partner-invite-name')).toBeTruthy());
    expect(byId(container, 'partner-invite-name')?.textContent).toBe(PARTNER_INVITE_UNKNOWN_LINE);
    expect(byId(container, 'partner-invite-connect')).toBeNull();
    expect(byId(container, 'partner-invite-error')).toBeNull();
    expect(byId(container, 'partner-invite-cancel')).toBeTruthy();
  });

  it('a missing code is an unknown invite', async () => {
    const { container } = renderInvite('');
    await waitFor(() => expect(byId(container, 'partner-invite-name')).toBeTruthy());
    expect(byId(container, 'partner-invite-name')?.textContent).toBe(PARTNER_INVITE_UNKNOWN_LINE);
  });

  it('a refused connect shows the database words under the button', async () => {
    vi.spyOn(partnerRepository, 'findByPartnerCode').mockResolvedValue(ok(TINA));
    vi.spyOn(partnerRepository, 'connectPartner').mockResolvedValue(
      err('Partner: That is your own partner code', RepositoryErrorCode.VALIDATION_ERROR),
    );
    const { container } = renderInvite('pc_TINA');

    await waitFor(() => expect(byId(container, 'partner-invite-connect')).toBeTruthy());
    fireEvent.click(byId(container, 'partner-invite-connect')!);

    await waitFor(() => expect(byId(container, 'partner-invite-error')).toBeTruthy());
    expect(byId(container, 'partner-invite-error')?.textContent).toBe(
      'Partner: That is your own partner code',
    );
    expect(byId(container, 'partner-invite-connect')).toBeTruthy();
    expect(byId(container, 'partner-invite-done')).toBeNull();
  });

  it('signed out, Connect sends the lifter to the gate and writes nothing', async () => {
    // No session to restore: the status stays unauthenticated.
    vi.spyOn(AuthService, 'restoreSession').mockResolvedValue(null);
    useAuthStore.getState().setStatus('unauthenticated');
    const connectSpy = vi.spyOn(partnerRepository, 'connectPartner');
    vi.spyOn(partnerRepository, 'findByPartnerCode').mockResolvedValue(ok(TINA));
    const { container } = renderInvite('pc_TINA');

    await waitFor(() => expect(byId(container, 'partner-invite-connect')).toBeTruthy());
    fireEvent.click(byId(container, 'partner-invite-connect')!);

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/login'));
    expect(connectSpy).not.toHaveBeenCalled();
    expect(byId(container, 'partner-invite-done')).toBeNull();
  });
});
