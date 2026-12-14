// __tests__/services/programService.test.ts
// The standing-substitution contract: overrides swap identity, keep the
// programmed Rx and position, and clear the slot's authored setup label
// (it belonged to the programmed exercise) unless the edit pins its own.

import { describe, expect, it } from 'vitest';
import { resolveSlots, slotKey } from '../../services/programService';

const NO_OVERRIDES: Record<string, { slug: string; name: string }> = {};

describe('slotKey', () => {
  it('is stable per split × day × window × position', () => {
    expect(slotKey('twoADay', 2, 'pm', 1)).toBe('twoADay:2:pm:1');
    expect(slotKey('oneADay', 2, 'am', 1)).toBe('oneADay:2:single:1');
  });
});

describe('resolveSlots', () => {
  it('passes programmed slots through untouched with no overrides', () => {
    const slots = resolveSlots('twoADay', 1, 'am', NO_OVERRIDES);
    expect(slots[0].exercise).toBe('leg-press');
    expect(slots[0].setupLabel).toBeUndefined();
  });

  it('an override swaps identity, keeps Rx + position, drops old setupLabel', () => {
    const key = slotKey('twoADay', 2, 'pm', 1); // Lat Pulldown ('underhand, lat bar')
    const slots = resolveSlots('twoADay', 2, 'pm', {
      [key]: { slug: 'barbell-back-squat', name: 'Barbell Back Squat' },
    });
    expect(slots[0].exercise).toBe('barbell-back-squat');
    expect(slots[0].sets).toEqual([3, 3]);
    expect(slots[0].reps).toEqual([8, 10]);
    expect(slots[0].setupLabel).toBeUndefined();
    // Position 2 unaffected.
    expect(slots[1].exercise).toBe('cable-rope-crunch');
    expect(slots[1].setupLabel).toBe('kneeling, rope');
  });

  it('authored setupLabel survives on non-overridden slots', () => {
    const slots = resolveSlots('twoADay', 2, 'pm', NO_OVERRIDES);
    expect(slots[0].exercise).toBe('lat-pulldown');
    expect(slots[0].setupLabel).toBe('underhand, lat bar');
  });

  // ── THE SETUP PIN — pinned versus authored ────────────────────────

  it('a pinned setupLabel replaces the authored setup; absent field leaves it standing', () => {
    const key = slotKey('twoADay', 2, 'pm', 1); // lat-pulldown, 'underhand, lat bar'
    const slots = resolveSlots('twoADay', 2, 'pm', {
      [key]: { setupLabel: 'overhand, v grip' },
    });
    expect(slots[0].setupLabel).toBe('overhand, v grip');
    expect(slots[0].exercise).toBe('lat-pulldown'); // identity untouched
    // Neighbor without a setup pin keeps its authored label.
    expect(slots[1].setupLabel).toBe('kneeling, rope');
  });

  it('a null setupLabel pins the plain setup (clears the authored label)', () => {
    const key = slotKey('twoADay', 2, 'pm', 1);
    const slots = resolveSlots('twoADay', 2, 'pm', { [key]: { setupLabel: null } });
    expect(slots[0].setupLabel).toBeUndefined();
  });

  it('a setupLabel pin rides a swap — the new identity carries the pinned setup', () => {
    const key = slotKey('twoADay', 1, 'am', 1); // Leg Press slot
    const slots = resolveSlots('twoADay', 1, 'am', {
      [key]: { slug: 'leg-press', name: 'Leg Press', setupLabel: 'narrow stance' },
    });
    expect(slots[0].exercise).toBe('leg-press');
    expect(slots[0].setupLabel).toBe('narrow stance');
  });

  it('a swap WITHOUT a setupLabel drops the old identity’s authored setup', () => {
    const key = slotKey('twoADay', 2, 'pm', 1);
    const slots = resolveSlots('twoADay', 2, 'pm', {
      [key]: { slug: 'chin-up', name: 'Chin-up' },
    });
    expect(slots[0].setupLabel).toBeUndefined();
  });

  it('an Rx-only edit preserves the authored setupLabel', () => {
    const key = slotKey('twoADay', 2, 'pm', 1);
    const slots = resolveSlots('twoADay', 2, 'pm', {
      [key]: { sets: [4, 4] },
    });
    expect(slots[0].sets).toEqual([4, 4]);
    expect(slots[0].setupLabel).toBe('underhand, lat bar');
  });

  it('legacy tags field on an override is ignored by resolution', () => {
    const key = slotKey('twoADay', 2, 'pm', 1);
    const slots = resolveSlots('twoADay', 2, 'pm', {
      [key]: { tags: ['dual-pulley'] },
    });
    expect(slots[0].setupLabel).toBe('underhand, lat bar');
  });

  it('clearing the override restores the authored setupLabel in full', () => {
    const key = slotKey('twoADay', 2, 'pm', 1);
    const edited = resolveSlots('twoADay', 2, 'pm', { [key]: { setupLabel: 'neutral' } });
    expect(edited[0].setupLabel).toBe('neutral');
    const cleared = resolveSlots('twoADay', 2, 'pm', NO_OVERRIDES);
    expect(cleared[0].setupLabel).toBe('underhand, lat bar');
  });
});
