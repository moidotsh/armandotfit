// __tests__/components/ProgramPreferenceSync.test.tsx
// The live programme choice travels with the account (owner, 2026-12-27):
// a fresh device is seeded from the profile, a device with a stored
// choice keeps it and teaches the account once, nothing loops when the
// account already equals the device, and from then on a change travels
// up. The fresh flag is read once as the store module loads, so every
// case reloads the modules over the storage it needs; the repository is
// spied at its boundary (T2).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ok } from '../../utils/supabase/repositories';
import type { Profile, ProgramPreference } from '../../shared/types';

const KEY = 'armandotfit:split-preference';

/** A stored device: two-a-day, upper, in a PM window with both-of-us swaps. */
const DEVICE: ProgramPreference = {
  liveProgram: { kind: 'edition', split: 'twoADay' },
  splitType: 'twoADay',
  edition: 'upper',
};

/** What the account runs. */
const ACCOUNT: ProgramPreference = {
  liveProgram: { kind: 'starter', program: 'ppl' },
  splitType: 'oneADay',
  edition: 'lower',
};

const profile = (programPreference: ProgramPreference | null): Profile => ({
  id: 'user-1',
  displayName: 'Lifter',
  restDays: [],
  dynamicRestDays: 0,
  daysOff: [],
  weightUnit: 'lb',
  programPreference,
  createdAt: '2026-01-01T00:00:00.000Z',
});

/** Let the mutation settle and its invalidation refetch land. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });

/** Reload the modules over the given storage, sign in, mount the sync. */
async function mountSync(stored: ProgramPreference | null, row: Profile) {
  window.localStorage.clear();
  if (stored) {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({
        state: { ...stored, sessionMode: 'pm', swapScope: 'both' },
        version: 0,
      }),
    );
  }
  vi.resetModules();
  const [{ ProgramPreferenceSync }, { useAuthStore, useSplitPreferenceStore }, { queryKeys }, { userProfileRepository }] =
    await Promise.all([
      import('../../components/composed/ProgramPreferenceSync'),
      import('../../stores'),
      import('../../lib/react-query'),
      import('../../utils/supabase/repositories'),
    ]);
  const update = vi.spyOn(userProfileRepository, 'update').mockResolvedValue(ok(row));
  vi.spyOn(userProfileRepository, 'findByUserId').mockResolvedValue(ok(row));
  useAuthStore.setState({ userId: 'user-1' });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(queryKeys.profile.current(), row);
  const view = render(
    <QueryClientProvider client={qc}>
      <ProgramPreferenceSync />
    </QueryClientProvider>,
  );
  return { update, useSplitPreferenceStore, ...view };
}

describe('ProgramPreferenceSync', () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("a fresh device is seeded from the profile; the session window and swap scope stay the device's own", async () => {
    const { update, useSplitPreferenceStore } = await mountSync(null, profile(ACCOUNT));
    await settle();
    expect(useSplitPreferenceStore.getState()).toMatchObject(ACCOUNT);
    expect(useSplitPreferenceStore.getState().sessionMode).toBe('am');
    expect(useSplitPreferenceStore.getState().swapScope).toBe('me');
    expect(update).not.toHaveBeenCalled();
  });

  it('a device with a stored choice keeps it and teaches the account once', async () => {
    const { update, useSplitPreferenceStore } = await mountSync(DEVICE, profile(null));
    await settle();
    expect(useSplitPreferenceStore.getState()).toMatchObject({
      ...DEVICE,
      sessionMode: 'pm',
      swapScope: 'both',
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('user-1', { programPreference: DEVICE });
  });

  it('does not loop when the profile already equals the device; from then on a change travels up', async () => {
    const { update, useSplitPreferenceStore } = await mountSync(DEVICE, profile(DEVICE));
    await settle();
    expect(update).not.toHaveBeenCalled();

    act(() => useSplitPreferenceStore.getState().setPreference({ edition: 'lower' }));
    await settle();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('user-1', {
      programPreference: { ...DEVICE, edition: 'lower' },
    });
  });
});
