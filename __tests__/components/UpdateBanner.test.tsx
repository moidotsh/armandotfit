// __tests__/components/UpdateBanner.test.tsx
// AN OLD BUILD SAYS SO (Q6): the web update banner. On mount and each
// time the app returns to the front it fetches `/` past the cache, reads
// the entry script name out of the HTML and compares it with the entry
// script the page loaded. Different: one row, `A new version is
// available` with the text button `Reload` (a11y label `A new version
// is available. Reload` on the row); the tap reloads the page. Same, or
// the fetch failed: nothing. One fetch per return to the front, none
// more often than every 60 seconds. Native renders nothing.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import * as RN from 'react-native';
import { ThemeProvider } from '../../context';
import {
  UpdateBanner,
  readEntryScriptName,
  loadedEntryScriptName,
  appBuildId,
  UPDATE_CHECK_MIN_INTERVAL_MS,
} from '../../components/composed/UpdateBanner';

const LOADED = 'entry-abc123.js';
const SERVED = 'entry-def456.js';

const pageWith = (entry: string) =>
  `<!DOCTYPE html><html><head><script src="/_expo/static/js/web/${entry}" defer></script></head><body><div id="root"></div></body></html>`;

/** The entry script the page loaded: one script tag in the document. */
function loadPage(entry: string) {
  const script = document.createElement('script');
  script.src = `/_expo/static/js/web/${entry}`;
  document.head.appendChild(script);
  return script;
}

/** fetch stubbed at the global: answers `html`, or rejects. */
function stubFetch(args: { html?: string; status?: number; reject?: boolean }) {
  const fetchMock = vi.fn(async () => {
    if (args.reject) throw new TypeError('Failed to fetch');
    return new Response(args.html ?? '', { status: args.status ?? 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** The front-return listener, captured so the test can drive it. */
function captureAppState() {
  let onAppState: ((state: string) => void) | null = null;
  vi.spyOn(RN.AppState, 'addEventListener').mockImplementation((_type, handler) => {
    onAppState = handler as (state: string) => void;
    return { remove: () => {} };
  });
  return (state: string) => {
    if (!onAppState) throw new Error('AppState listener not registered');
    onAppState(state);
  };
}

function renderBanner() {
  return render(
    <ThemeProvider>
      <UpdateBanner />
    </ThemeProvider>,
  );
}

/** Let the probe and the fetch wrapper's microtasks land. */
async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('UpdateBanner (Q6): an old build says so', () => {
  let now: number;
  let reload: ReturnType<typeof vi.fn>;
  let script: HTMLScriptElement;

  beforeEach(() => {
    now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    script = loadPage(LOADED);
    reload = vi.fn();
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { reload },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    script.remove();
  });

  it('reads the entry script name out of HTML and out of the loaded document, or null when there is none', () => {
    expect(readEntryScriptName(pageWith(SERVED))).toBe(SERVED);
    expect(readEntryScriptName(pageWith('entry-a_b-c-9.js'))).toBe('entry-a_b-c-9.js');
    expect(readEntryScriptName('<html><script src="/static/js/main.js"></script></html>')).toBeNull();
    expect(readEntryScriptName('')).toBeNull();
    expect(loadedEntryScriptName(document)).toBe(LOADED);
    const bare = document.implementation.createHTMLDocument('bare');
    expect(loadedEntryScriptName(bare)).toBeNull();
  });

  it('appBuildId: the hash of the entry script the page loaded; null without one, and null off the web', () => {
    expect(appBuildId()).toBe('abc123');
    script.remove();
    expect(appBuildId()).toBeNull();
    // An entry script is loaded, but this is not the web.
    script = loadPage(LOADED);
    const platform = RN.Platform as { OS: string };
    const original = platform.OS;
    platform.OS = 'ios';
    try {
      expect(appBuildId()).toBeNull();
    } finally {
      platform.OS = original;
    }
  });

  it('Q6-7a. a different entry name renders the row with Reload; the tap reloads the page', async () => {
    const fetchMock = stubFetch({ html: pageWith(SERVED) });
    const view = renderBanner();
    const row = await waitFor(() => {
      const el = view.container.querySelector('[testid="home-update-available"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    // `/` read past the cache, once.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/');
    expect(init.cache).toBe('no-store');
    expect(row.textContent).toBe('A new version is availableReload');
    expect(row.getAttribute('aria-label')).toBe('A new version is available. Reload');
    const button = view.container.querySelector('[testid="home-update-reload"]');
    expect(button?.getAttribute('role')).toBe('button');
    expect(button?.getAttribute('aria-label')).toBe('Reload');
    expect(button?.textContent).toBe('Reload');
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(button as HTMLElement);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('Q6-7b. the same entry name renders nothing', async () => {
    stubFetch({ html: pageWith(LOADED) });
    const view = renderBanner();
    await settle();
    expect(view.container.querySelector('[testid="home-update-available"]')).toBeNull();
    expect(view.container.textContent).not.toContain('A new version is available');
  });

  it('Q6-7c. a failed fetch renders nothing: a network error, a server error, a page without an entry name', async () => {
    const rejecting = stubFetch({ reject: true });
    const view = renderBanner();
    await settle();
    expect(rejecting).toHaveBeenCalledTimes(1);
    expect(view.container.querySelector('[testid="home-update-available"]')).toBeNull();
    view.unmount();

    const failing = stubFetch({ status: 503 });
    const second = renderBanner();
    await settle();
    expect(failing).toHaveBeenCalledTimes(1);
    expect(second.container.querySelector('[testid="home-update-available"]')).toBeNull();
    second.unmount();

    const blank = stubFetch({ html: '<html><body>maintenance</body></html>' });
    const third = renderBanner();
    await settle();
    expect(blank).toHaveBeenCalledTimes(1);
    expect(third.container.querySelector('[testid="home-update-available"]')).toBeNull();
  });

  it('Q6-7d. one fetch per return to the front, none more often than every 60 seconds', async () => {
    const fetchMock = stubFetch({ html: pageWith(LOADED) });
    const front = captureAppState();
    const view = renderBanner();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Back to the front 30 seconds later: too soon, no fetch.
    now += 30_000;
    await act(async () => {
      front('active');
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The background itself never fetches.
    front('background');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Back 61 seconds after the last probe: one fetch.
    now += 31_000;
    await act(async () => {
      front('active');
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(now - 1_700_000_000_000).toBeGreaterThanOrEqual(UPDATE_CHECK_MIN_INTERVAL_MS);
    expect(view.container.querySelector('[testid="home-update-available"]')).toBeNull();
  });

  it('Q6-7e. once told, the row stays across returns to the front; a later same answer does not retract it', async () => {
    let served = SERVED;
    const fetchMock = vi.fn(async () => new Response(pageWith(served), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const front = captureAppState();
    const view = renderBanner();
    await waitFor(() =>
      expect(view.container.querySelector('[testid="home-update-available"]')).not.toBeNull(),
    );
    // The server rolls back: the user was told, the reload is theirs.
    served = LOADED;
    now += 61_000;
    await act(async () => {
      front('active');
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(view.container.querySelector('[testid="home-update-available"]')).not.toBeNull();
  });

  it('Q6-7f. native renders nothing and never fetches', async () => {
    const platform = RN.Platform as { OS: string };
    const original = platform.OS;
    platform.OS = 'ios';
    const fetchMock = stubFetch({ html: pageWith(SERVED) });
    const listener = vi.spyOn(RN.AppState, 'addEventListener');
    try {
      const view = renderBanner();
      await settle();
      expect(view.container.querySelector('[testid="home-update-available"]')).toBeNull();
      expect(view.container.textContent).toBe('');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(listener).not.toHaveBeenCalled();
    } finally {
      platform.OS = original;
    }
  });
});
