// components/composed/ProgramPreferenceSync.tsx
// THE PROGRAMME CHOICE TRAVELS WITH THE ACCOUNT (owner, 2026-12-27, from
// the review: "fix this"). The live programme choice lived in device-local
// storage (stores/splitPreferenceStore.ts), so a new phone or a cleared
// browser opened on the default edition, not the one he runs. Mounted
// once at the root beside SessionSyncWatcher, this keeps users.
// program_preference in step with the device's three travelling keys:
//
//   fresh device  - seeded from the profile when it carries a preference
//   otherwise     - the device keeps its choice and teaches the account
//                   once per sign-in (skipped when it already knows)
//   from then on  - a store subscription writes the three keys up when
//                   they change
//
// sessionMode and swapScope are per device and never travel. The
// write-up is its own profile update carrying only programPreference,
// best effort: a failure (the column not yet on the project) is logged
// by the mutation and never retried in a loop.

import { useEffect, useRef, useState } from 'react';
import { useAuthStore, isFreshDevice, useSplitPreferenceStore } from '../../stores';
import { useProfile, useUpdateProfile } from '../../hooks';
import type { LiveProgram, ProgramPreference } from '../../shared/types';

type DeviceState = ReturnType<typeof useSplitPreferenceStore.getState>;

/** The three keys that travel, picked off the device state. */
const pick = ({ liveProgram, splitType, edition }: DeviceState): ProgramPreference => ({
  liveProgram,
  splitType,
  edition,
});

/** One stable string per live program: blind to key order (jsonb
 *  reorders keys) and counting a generated board's edition. */
const programKey = (p: LiveProgram): string =>
  p.kind === 'edition'
    ? `edition:${p.split}`
    : p.kind === 'starter'
      ? `starter:${p.program}`
      : `generated:${p.program}:${p.seed}:${p.edition}`;

const samePreference = (a: ProgramPreference, b: ProgramPreference | null): boolean =>
  b !== null &&
  a.splitType === b.splitType &&
  a.edition === b.edition &&
  programKey(a.liveProgram) === programKey(b.liveProgram);

export function ProgramPreferenceSync() {
  const userId = useAuthStore((s) => s.userId);
  const profileQuery = useProfile();
  const { mutate: updateProfile } = useUpdateProfile();
  const preference = profileQuery.data?.programPreference ?? null;
  // The stored choice arrives through persist's async rehydrate; nothing
  // is read or written before it lands (a pre-hydration read is the
  // factory default, which would be written over the account's choice).
  const [storeHydrated, setStoreHydrated] = useState(() =>
    useSplitPreferenceStore.persist.hasHydrated(),
  );
  useEffect(() => {
    if (useSplitPreferenceStore.persist.hasHydrated()) {
      setStoreHydrated(true);
      return;
    }
    return useSplitPreferenceStore.persist.onFinishHydration(() => setStoreHydrated(true));
  }, []);
  // The initial sync runs once per sign-in, under this ref: a failed
  // write (then a refetch with the same profile) is never retried.
  const syncedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!userId) {
      syncedFor.current = null;
      return;
    }
    if (!storeHydrated || !profileQuery.isSuccess) return;
    const device = pick(useSplitPreferenceStore.getState());
    if (syncedFor.current !== userId) {
      syncedFor.current = userId;
      if (isFreshDevice() && preference) {
        // A fresh phone opens on the programme the account runs.
        useSplitPreferenceStore.setState(preference);
      } else if (!samePreference(device, preference)) {
        updateProfile({ programPreference: device });
      }
    }
    // From then on: a change on this device travels up.
    return useSplitPreferenceStore.subscribe((state, prev) => {
      const next = pick(state);
      if (!samePreference(next, pick(prev))) updateProfile({ programPreference: next });
    });
  }, [userId, storeHydrated, profileQuery.isSuccess, preference, updateProfile]);

  return null;
}
