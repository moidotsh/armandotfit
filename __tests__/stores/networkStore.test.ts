// __tests__/stores/networkStore.test.ts
// Regression tests for SSR-safe network state initialization.
// Node 21+ defines `globalThis.navigator` with `navigator.onLine === undefined`;
// treating `undefined` as falsy baked OfflineBanner into every static HTML
// route during `expo export`, causing React hydration mismatch #418 on load.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  useNetworkStore,
  getNetworkStatus,
  initializeNetworkListeners,
  resolveOnlineStatus,
} from '../../stores';

describe('resolveOnlineStatus', () => {
  it('defaults to true when navigator is undefined (classic SSR)', () => {
    expect(resolveOnlineStatus(undefined)).toBe(true);
  });

  it('defaults to true when navigator.onLine is undefined (Node 21+ SSR)', () => {
    expect(resolveOnlineStatus({ onLine: undefined })).toBe(true);
    expect(resolveOnlineStatus({})).toBe(true);
  });

  it('returns true when navigator.onLine is true', () => {
    expect(resolveOnlineStatus({ onLine: true })).toBe(true);
  });

  it('returns false when navigator.onLine is false', () => {
    expect(resolveOnlineStatus({ onLine: false })).toBe(false);
  });
});

describe('useNetworkStore hydration safety and listeners', () => {
  const originalOnLineDesc = Object.getOwnPropertyDescriptor(
    Object.getPrototypeOf(navigator),
    'onLine',
  );

  beforeEach(() => {
    useNetworkStore.setState({
      isOnline: true,
      lastOnlineTime: null,
      lastOfflineTime: null,
    });
  });

  afterEach(() => {
    if (originalOnLineDesc) {
      Object.defineProperty(navigator, 'onLine', originalOnLineDesc);
    } else {
      Object.defineProperty(navigator, 'onLine', {
        configurable: true,
        get: () => true,
      });
    }
  });

  it('starts online so SSR and initial client hydration agree', () => {
    expect(getNetworkStatus()).toBe(true);
  });

  it('reconciles offline browser state on listener init and reacts to events', () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => false,
    });

    const cleanup = initializeNetworkListeners();
    expect(getNetworkStatus()).toBe(false);

    window.dispatchEvent(new Event('online'));
    expect(getNetworkStatus()).toBe(true);

    window.dispatchEvent(new Event('offline'));
    expect(getNetworkStatus()).toBe(false);

    cleanup();

    // After cleanup, further events do not mutate state.
    window.dispatchEvent(new Event('online'));
    expect(getNetworkStatus()).toBe(false);
  });
});
