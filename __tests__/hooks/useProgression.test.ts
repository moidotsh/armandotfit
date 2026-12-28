// __tests__/hooks/useProgression.test.ts
// An unplanned rest breaks the streak (owner, 2026-12-27): the dashboard
// hands summarizeActivity only the sick and gym-closed dates, so the
// streak reads through those two kinds and breaks on an unplanned rest.

import { describe, expect, it } from 'vitest';
import { neutralDayOffDates } from '../../hooks/queries/useProgression';
import { ProgressionService } from '../../services';
import type { DayOffMark } from '../../shared/types';

/** Local noon, N days ago (noon anchors the date against DST). */
function noonDaysAgo(n: number): Date {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - n);
  return d;
}

const iso = (d: Date) => d.toISOString();
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

describe('neutralDayOffDates: sick and closed read through, unplanned breaks', () => {
  it('keeps the sick and closed dates and drops an unplanned rest', () => {
    const marks: DayOffMark[] = [
      { date: '2026-12-20', kind: 'sick' },
      { date: '2026-12-21', kind: 'unplanned' },
      { date: '2026-12-22', kind: 'closed' },
    ];
    expect(neutralDayOffDates(marks)).toEqual(['2026-12-20', '2026-12-22']);
  });

  it('two trained days split by an unplanned rest break the streak; the same gap marked sick keeps it', () => {
    const sessions = [{ startedAt: iso(noonDaysAgo(4)) }, { startedAt: iso(noonDaysAgo(2)) }];
    const gap = ymd(noonDaysAgo(3));
    const unplanned = neutralDayOffDates([{ date: gap, kind: 'unplanned' }]);
    const sick = neutralDayOffDates([{ date: gap, kind: 'sick' }]);
    expect(ProgressionService.summarizeActivity(sessions, [], unplanned).streak.best).toBe(1);
    expect(ProgressionService.summarizeActivity(sessions, [], sick).streak.best).toBe(2);
  });
});
