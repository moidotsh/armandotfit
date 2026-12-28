// __tests__/supabase/user-profile-repository-program-preference.test.ts
// users.program_preference (owner, 2026-12-27): the column the live
// programme choice travels in. A project without the migration returns no
// such column: that reads as null, never a crash; a stored value reads
// back typed whatever order jsonb kept its keys in; an unknown kind,
// split or edition reads as null so the device keeps its own; the DTO
// writes the column only when it carries it.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { userProfileRepository } from '../../utils/supabase/repositories';
import { supabase } from '../../utils/supabase/client';
import type { ProgramPreference } from '../../shared/types';

const ROW = {
  id: 'user-1',
  display_name: 'Lifter',
  weight_unit: 'lb',
  rest_days: [],
  dynamic_rest_days: 0,
  sick_days: [],
  days_off: [],
  created_at: '2026-01-01T00:00:00.000Z',
};

const PREFERENCE: ProgramPreference = {
  liveProgram: { kind: 'starter', program: 'ppl' },
  splitType: 'oneADay',
  edition: 'lower',
};

/** The users row as the wire returns it (the column may be absent). */
function mockRow(row: Record<string, unknown>) {
  vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
    if (table !== 'users') throw new Error(`Unexpected table: ${table}`);
    return {
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(() => Promise.resolve({ data: row, error: null })),
        })),
      })),
    } as never;
  });
}

async function readPreference(row: Record<string, unknown>): Promise<ProgramPreference | null> {
  mockRow(row);
  const res = await userProfileRepository.findByUserId('user-1');
  if (!res.success || !res.data) throw new Error('the read failed');
  return res.data.programPreference;
}

describe('UserProfileRepository: program_preference', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads null when the column is absent (a project without the migration)', async () => {
    expect(await readPreference({ ...ROW })).toBe(null);
  });

  it('reads the stored three-key pick when present, whatever order jsonb kept', async () => {
    expect(await readPreference({ ...ROW, program_preference: PREFERENCE })).toEqual(PREFERENCE);
    expect(
      await readPreference({
        ...ROW,
        program_preference: {
          edition: 'upper',
          splitType: 'twoADay',
          liveProgram: { seed: 4271, program: 'pushPullLegs', edition: 'upper', kind: 'generated' },
        },
      }),
    ).toEqual({
      liveProgram: { kind: 'generated', program: 'pushPullLegs', seed: 4271, edition: 'upper' },
      splitType: 'twoADay',
      edition: 'upper',
    });
  });

  it('an unknown kind, split or edition reads as null so the device keeps its own', async () => {
    expect(
      await readPreference({ ...ROW, program_preference: { ...PREFERENCE, liveProgram: { kind: 'mystery' } } }),
    ).toBe(null);
    expect(
      await readPreference({ ...ROW, program_preference: { ...PREFERENCE, liveProgram: { kind: 'edition', split: 'threeADay' } } }),
    ).toBe(null);
    expect(await readPreference({ ...ROW, program_preference: { ...PREFERENCE, edition: 'side' } })).toBe(null);
    expect(await readPreference({ ...ROW, program_preference: 'edition' })).toBe(null);
  });

  it('writes the column only when the DTO carries it', async () => {
    const written: Record<string, unknown>[] = [];
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table !== 'users') throw new Error(`Unexpected table: ${table}`);
      return {
        update: vi.fn((payload: Record<string, unknown>) => {
          written.push(payload);
          return {
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn(() =>
                  Promise.resolve({
                    data: { ...ROW, program_preference: payload.program_preference ?? null },
                    error: null,
                  }),
                ),
              })),
            })),
          };
        }),
      } as never;
    });

    const res = await userProfileRepository.update('user-1', { programPreference: PREFERENCE });
    if (!res.success) throw new Error('the write failed');
    expect(res.data.programPreference).toEqual(PREFERENCE);
    await userProfileRepository.update('user-1', { weightUnit: 'kg' });
    expect(written).toEqual([{ program_preference: PREFERENCE }, { weight_unit: 'kg' }]);
  });
});
