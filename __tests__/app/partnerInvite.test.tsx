// __tests__/app/partnerInvite.test.tsx
// The invite route (Q2, app/partner.tsx): `/partner?code=<code>`.
// - a known code shows the name and Connect
// - Connect calls connectPartner with the code, then shows the
//   connected line
// - an unknown code shows the invite line, no verb
// - a refused connect shows the database's words under the button
// - signed out, Connect is the seam: the lifter is sent to the gate
//   (pushed, the invite stays in the stack) and nothing is written
// - HYDRATION (Q4): partner.html is built once with no query string,
//   so the prerender's tree is the quiet slot; the code never reaches
//   the first render on the server or on the client (0 recoverable
//   errors on hydrateRoot, with no params and with a code)

import React, { useLayoutEffect } from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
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

describe('PartnerInviteScreen hydration (the static HTML is built once, with no code)', () => {
  let container: HTMLDivElement;

  function Providers() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    return (
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <ThemeProvider>
            <ToastProvider>
              <PartnerInviteScreen />
            </ToastProvider>
          </ThemeProvider>
        </AuthProvider>
      </QueryClientProvider>
    );
  }

  /** The server's tree: what dist/partner.html holds. */
  const serverHtml = () => renderToString(<Providers />);

  beforeEach(() => {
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
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    cleanup();
    container.remove();
  });

  /** The prerender's tree: the heading, the quiet slot, Not now - nothing that depends on the code. */
  function expectPrerenderTree(html: string) {
    expect(html).toContain('Train together');
    expect(html).toContain('partner-invite-pending');
    expect(html).toContain('Not now');
    expect(html).not.toContain('invited you');
    expect(html).not.toContain(PARTNER_INVITE_UNKNOWN_LINE);
    expect(html).not.toContain('Connect');
    expect(html).not.toContain('partner-invite-name');
    expect(html).not.toContain('partner-invite-connect');
    expect(html).not.toContain('partner-invite-error');
    expect(html).not.toContain('partner-invite-done');
  }

  it('a server render with no params is the prerender tree', () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    expectPrerenderTree(serverHtml());
  });

  it('a server render WITH a code equals the render with no params (the code never reaches the first paint)', () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    const withoutCode = serverHtml();
    vi.mocked(useLocalSearchParams).mockReturnValue({ code: 'pc_TINA' });
    const withCode = serverHtml();
    expectPrerenderTree(withCode);
    expect(withCode).toBe(withoutCode);
  });

  it('the client first render with no params equals the server render, with 0 recoverable errors', async () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    const ssrHtml = serverHtml();
    container.innerHTML = ssrHtml;

    const errors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(container, <Providers />, {
        onRecoverableError: (e) => errors.push(e),
      });
    });

    expect(errors).toEqual([]);
    // After mount the no-code tree follows: the unknown line, no verb.
    expect(container.querySelector('[testid="partner-invite-pending"]')).toBeNull();
    expect(container.textContent).toContain(PARTNER_INVITE_UNKNOWN_LINE);
    expect(container.querySelector('[testid="partner-invite-connect"]')).toBeNull();

    await act(async () => {
      root?.unmount();
    });
  });

  it('hydration WITH a code against the param-less HTML: the first render is the same tree, then the code takes the slot', async () => {
    vi.mocked(useLocalSearchParams).mockReturnValue({});
    const ssrHtml = serverHtml();
    vi.spyOn(partnerRepository, 'findByPartnerCode').mockResolvedValue(ok(TINA));

    // The tree React commits on the hydration pass, before any effect.
    let firstCommit = '';
    function FirstCommit() {
      useLayoutEffect(() => {
        firstCommit = container.innerHTML;
      }, []);
      return null;
    }

    vi.mocked(useLocalSearchParams).mockReturnValue({ code: 'pc_TINA' });
    container.innerHTML = ssrHtml;
    const errors: unknown[] = [];
    let root: ReturnType<typeof hydrateRoot> | null = null;
    await act(async () => {
      root = hydrateRoot(
        container,
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
          <AuthProvider>
            <ThemeProvider>
              <ToastProvider>
                <PartnerInviteScreen />
                <FirstCommit />
              </ToastProvider>
            </ThemeProvider>
          </AuthProvider>
        </QueryClientProvider>,
        { onRecoverableError: (e) => errors.push(e) },
      );
    });

    expect(errors).toEqual([]);
    // Frame 0: the prerender's tree, whatever the link carried.
    expect(firstCommit).toContain('partner-invite-pending');
    expect(firstCommit).not.toContain('partner-invite-name');
    expect(firstCommit).not.toContain('partner-invite-connect');
    expect(firstCommit).not.toContain(PARTNER_INVITE_UNKNOWN_LINE);
    expect(firstCommit).not.toContain('invited you');

    // After mount: the lookup answers and the name and Connect appear.
    await waitFor(() => expect(container.querySelector('[testid="partner-invite-name"]')).toBeTruthy());
    expect(container.querySelector('[testid="partner-invite-name"]')?.textContent).toBe(
      'Tina invited you to log as training partners.',
    );
    expect(container.querySelector('[testid="partner-invite-connect"]')).toBeTruthy();
    expect(container.querySelector('[testid="partner-invite-pending"]')).toBeNull();
    expect(partnerRepository.findByPartnerCode).toHaveBeenCalledWith('pc_TINA');

    await act(async () => {
      root?.unmount();
    });
  });
});
