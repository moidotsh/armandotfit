// __tests__/stores/splitPreferenceStore.test.ts
// The fresh-install default (owner, 2026-12-26): one-a-day upper focus
// is live for a browser with no stored preference; a stored preference
// (an existing lifter) is never overwritten by the default change.
import { afterEach, describe, expect, it } from 'vitest';
import { useSplitPreferenceStore } from '../../stores/splitPreferenceStore';

const KEY = 'armandotfit:split-preference';

describe('splitPreferenceStore defaults', () => {
  afterEach(() => {
    useSplitPreferenceStore.setState({
      splitType: 'oneADay',
      sessionMode: 'am',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'oneADay' },
      swapScope: 'me',
    });
    window.localStorage.removeItem(KEY);
  });

  it('a fresh install runs one-a-day upper focus', () => {
    const initial = useSplitPreferenceStore.getInitialState();
    expect(initial.splitType).toBe('oneADay');
    expect(initial.edition).toBe('upper');
    expect(initial.liveProgram).toEqual({ kind: 'edition', split: 'oneADay' });
  });

  it('a stored two-a-day preference survives rehydration (existing lifters keep theirs)', async () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({
        state: {
          splitType: 'twoADay',
          sessionMode: 'am',
          edition: 'upper',
          liveProgram: { kind: 'edition', split: 'twoADay' },
          swapScope: 'me',
        },
        version: 0,
      }),
    );
    await useSplitPreferenceStore.persist.rehydrate();
    expect(useSplitPreferenceStore.getState().splitType).toBe('twoADay');
    expect(useSplitPreferenceStore.getState().liveProgram).toEqual({
      kind: 'edition',
      split: 'twoADay',
    });
  });
});
