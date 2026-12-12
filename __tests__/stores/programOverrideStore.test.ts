// __tests__/stores/programOverrideStore.test.ts
// Verifies the v0 -> v1 persist migrate on programOverrideStore (D2):
// legacy `tags` arrays lift into `setupLabel` (`[]` -> `null`), `tags` is
// deleted, overrides without `tags` pass through untouched, and an override
// carrying both keeps its `setupLabel`.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  migrateProgramOverrides,
  useProgramOverrideStore,
} from '../../stores';

const KEY = 'armandotfit:program-overrides';

describe('migrateProgramOverrides (v0 -> v1)', () => {
  it('lifts tags arrays into setupLabel, maps [] to null, leaves absent untouched, and preserves setupLabel when both are present', () => {
    const migrated = migrateProgramOverrides({
      'twoADay:2:pm:1': { tags: ['underhand', 'lat-bar'] },
      'twoADay:2:pm:2': { tags: [] },
      'twoADay:3:am:1': { tags: ['dumbbell', 'per-leg'] },
      'twoADay:1:am:1': { slug: 'barbell-back-squat', name: 'Barbell Back Squat', sets: [4, 4] },
      'twoADay:4:pm:1': { setupLabel: 'far column', tags: ['seated', 'v-grip'] },
      'twoADay:4:pm:2': { setupLabel: null, tags: ['rope'] },
    });

    // Tags lifted through legacySetupFromTags and tags deleted.
    expect(migrated['twoADay:2:pm:1']).toEqual({ setupLabel: 'underhand, lat bar' });
    expect(migrated['twoADay:2:pm:1']).not.toHaveProperty('tags');

    // Empty tags array becomes null (pinned plain).
    expect(migrated['twoADay:2:pm:2']).toEqual({ setupLabel: null });
    expect(migrated['twoADay:2:pm:2']).not.toHaveProperty('tags');

    // SIDES tags stripped when lifting.
    expect(migrated['twoADay:3:am:1']).toEqual({ setupLabel: 'dumbbell' });
    expect(migrated['twoADay:3:am:1']).not.toHaveProperty('tags');

    // Absent tags passes through untouched without adding setupLabel.
    expect(migrated['twoADay:1:am:1']).toEqual({
      slug: 'barbell-back-squat',
      name: 'Barbell Back Squat',
      sets: [4, 4],
    });
    expect(migrated['twoADay:1:am:1']).not.toHaveProperty('setupLabel');

    // Both present keeps setupLabel (string or null) and deletes tags.
    expect(migrated['twoADay:4:pm:1']).toEqual({ setupLabel: 'far column' });
    expect(migrated['twoADay:4:pm:1']).not.toHaveProperty('tags');
    expect(migrated['twoADay:4:pm:2']).toEqual({ setupLabel: null });
    expect(migrated['twoADay:4:pm:2']).not.toHaveProperty('tags');
  });
});

describe('useProgramOverrideStore persistence and setOverride', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useProgramOverrideStore.setState({ overrides: {}, selectedSlotKey: null });
  });

  afterEach(() => {
    window.localStorage.clear();
    useProgramOverrideStore.setState({ overrides: {}, selectedSlotKey: null });
  });

  it('rehydrates a v0 persisted blob through migrate into v1 setupLabel overrides', async () => {
    const v0 = {
      state: {
        selectedSlotKey: null,
        overrides: {
          'twoADay:2:pm:1': { tags: ['dual-pulley', 'underhand'] },
          'twoADay:2:pm:2': { tags: [] },
          'twoADay:1:am:1': { sets: [4, 4] },
          'twoADay:4:pm:1': { setupLabel: 'cable tower 2', tags: ['rope'] },
        },
      },
      version: 0,
    };
    window.localStorage.setItem(KEY, JSON.stringify(v0));
    vi.resetModules();
    const { useProgramOverrideStore: freshStore } = await import(
      '../../stores/programOverrideStore'
    );
    await Promise.resolve();

    const overrides = freshStore.getState().overrides;
    expect(overrides['twoADay:2:pm:1']).toEqual({ setupLabel: 'underhand, dual pulley' });
    expect(overrides['twoADay:2:pm:2']).toEqual({ setupLabel: null });
    expect(overrides['twoADay:1:am:1']).toEqual({ sets: [4, 4] });
    expect(overrides['twoADay:4:pm:1']).toEqual({ setupLabel: 'cable tower 2' });
  });

  it('clearing a setup pin removes setupLabel while keeping other edits, and drops the entry when empty', () => {
    const store = useProgramOverrideStore.getState();
    store.setOverride('twoADay:2:pm:1', { setupLabel: 'far column' });
    expect(useProgramOverrideStore.getState().overrides['twoADay:2:pm:1']).toEqual({
      setupLabel: 'far column',
    });

    // Clearing the only edit removes the override key cleanly.
    store.setOverride('twoADay:2:pm:1', { setupLabel: undefined });
    expect('twoADay:2:pm:1' in useProgramOverrideStore.getState().overrides).toBe(false);

    // Clearing setupLabel when sets is also edited preserves sets.
    store.setOverride('twoADay:2:pm:2', { sets: [4, 4], setupLabel: null });
    expect(useProgramOverrideStore.getState().overrides['twoADay:2:pm:2']).toEqual({
      sets: [4, 4],
      setupLabel: null,
    });
    store.setOverride('twoADay:2:pm:2', { setupLabel: undefined });
    expect(useProgramOverrideStore.getState().overrides['twoADay:2:pm:2']).toEqual({
      sets: [4, 4],
    });
  });
});
