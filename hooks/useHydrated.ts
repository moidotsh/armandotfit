// hooks/useHydrated.ts
// Returns `false` during static pre-rendering (SSR) and the initial client
// hydration pass, then flips to `true` immediately after hydration completes
// (and returns `true` on frame 1 for every subsequent client navigation or
// non-hydrated mount). Uses React's `useSyncExternalStore` server/client
// snapshot split so clock-driven copy and URL search params match the
// pre-rendered HTML on the first render and replace cleanly under the boot
// plate with zero React error #418.

import { useSyncExternalStore } from 'react';

const emptySubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

export function useHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    getClientSnapshot,
    getServerSnapshot,
  );
}

export default useHydrated;
