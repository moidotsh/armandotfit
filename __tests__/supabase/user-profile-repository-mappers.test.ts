// __tests__/supabase/user-profile-repository-mappers.test.ts
// UserProfileRepository's write mirror (owner, 2026-12-27): sick_days is
// the old bundles' fallback, so it mirrors only the dates the streak
// reads through: sick and gym closed. An unplanned rest stays out.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { userProfileRepository } from '../../utils/supabase/repositories';
import { supabase } from '../../utils/supabase/client';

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

describe('UserProfileRepository.update: the sick_days mirror', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mirrors only the sick and closed dates; an unplanned rest stays out of sick_days', async () => {
    let written: Record<string, unknown> | undefined;
    vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
      if (table !== 'users') throw new Error(`Unexpected table: ${table}`);
      return {
        update: vi.fn((payload: Record<string, unknown>) => {
          written = payload;
          return {
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn(() => Promise.resolve({ data: ROW, error: null })),
              })),
            })),
          };
        }),
      } as never;
    });

    const res = await userProfileRepository.update('user-1', {
      daysOff: [
        { date: '2026-12-20', kind: 'sick' },
        { date: '2026-12-21', kind: 'unplanned' },
        { date: '2026-12-22', kind: 'closed' },
      ],
    });

    expect(res.success).toBe(true);
    expect(written).toEqual({
      days_off: [
        { date: '2026-12-20', kind: 'sick' },
        { date: '2026-12-21', kind: 'unplanned' },
        { date: '2026-12-22', kind: 'closed' },
      ],
      sick_days: ['2026-12-20', '2026-12-22'],
    });
  });
});
