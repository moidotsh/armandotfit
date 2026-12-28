// __tests__/constants/workoutSplits.test.ts
// Goldens for the day-suggestion arithmetic — the wrap bug (4 → 5) and
// the same-day AM/PM rule are funnel-critical: a bad suggestion renders
// an empty picker and an empty active session.

import { describe, expect, it } from 'vitest';
import {
  getNextSplitDay,
  suggestNextSplitDay,
  suggestSessionWindow,
} from '../../constants';
import {
  TWO_A_DAY_SPLITS,
  ONE_A_DAY_SPLITS,
  FEMALE_TWO_A_DAY_SPLITS,
  FEMALE_ONE_A_DAY_SPLITS,
  getStarterDays,
  checkEditionLaws,
  PPL_STARTER,
  UPPER_LOWER_STARTER,
  BRO_STARTER,
  FULLY_EQUAL_STARTER,
  type LawDay,
  type OneADayDay,
  type ProgramEdition,
} from '../../shared/exercises';
import { nextDefaultSessionMode } from '../../constants';

describe('getNextSplitDay', () => {
  it('wraps 4 → 1 (the historical off-by-one produced day 5 — empty slots)', () => {
    expect(getNextSplitDay(4)).toBe(1);
  });
  it('walks the cycle and defaults cold starts to day 1', () => {
    expect(getNextSplitDay(null)).toBe(1);
    expect(getNextSplitDay(0)).toBe(1);
    expect(getNextSplitDay(9)).toBe(1);
    expect(getNextSplitDay(1)).toBe(2);
    expect(getNextSplitDay(2)).toBe(3);
    expect(getNextSplitDay(3)).toBe(4);
  });
  it('walks longer rotations when told (PPL runs six days)', () => {
    expect(getNextSplitDay(4, 6)).toBe(5);
    expect(getNextSplitDay(5, 6)).toBe(6);
    expect(getNextSplitDay(6, 6)).toBe(1);
  });
  it('a lastDay outside the CURRENT rotation restarts at day 1 (a program switch)', () => {
    expect(getNextSplitDay(6, 4)).toBe(1);
    expect(getNextSplitDay(5, 4)).toBe(1);
  });
});

describe('suggestNextSplitDay', () => {
  const day = (iso: string, splitDay: number | null) => ({ startedAt: iso, splitDay });
  it('sticks to today\'s logged day — the PM launch after the morning session', () => {
    const today = new Date();
    const iso = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 8).toISOString();
    expect(suggestNextSplitDay([day(iso, 3)])).toBe(3);
  });
  it('advances the day after yesterday\'s session', () => {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    const iso = y.toISOString();
    expect(suggestNextSplitDay([day(iso, 2)])).toBe(3);
    expect(suggestNextSplitDay([day(iso, 4)])).toBe(1);
  });
  it('skips null-split-day rows (ad-hoc sessions)', () => {
    const today = new Date();
    const y = new Date();
    y.setDate(y.getDate() - 1);
    expect(
      suggestNextSplitDay([
        { startedAt: today.toISOString(), splitDay: null },
        day(y.toISOString(), 1),
      ]),
    ).toBe(2);
  });
  it('cold start → day 1', () => {
    expect(suggestNextSplitDay([])).toBe(1);
  });
  it('a longer rotation keeps walking past the editions\' day 4', () => {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    expect(suggestNextSplitDay([day(y.toISOString(), 4)], 6)).toBe(5);
    expect(suggestNextSplitDay([day(y.toISOString(), 6)], 6)).toBe(1);
  });
  it('a stale today beyond the current rotation falls through to the walk', () => {
    const today = new Date();
    const iso = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 8).toISOString();
    // Logged day 6 under PPL, but the live program is now an edition.
    expect(suggestNextSplitDay([day(iso, 6)], 4)).toBe(1);
  });
});

describe('suggestSessionWindow', () => {
  it('mornings are AM, afternoons PM', () => {
    expect(suggestSessionWindow(new Date(2026, 0, 1, 8))).toBe('am');
    expect(suggestSessionWindow(new Date(2026, 0, 1, 17))).toBe('pm');
    expect(suggestSessionWindow(new Date(2026, 0, 1, 23))).toBe('pm');
  });
});


// ── The rotation default — the picker hands you the session you
// haven't just done (8pm AM still flips to PM; never the clock). The
// verb takes the WINDOW COUNT now — any two-window program rotates,
// not just the authored two-a-day. ────

describe('nextDefaultSessionMode', () => {
  it('two-window programs rotate: AM begets PM, PM begets AM', () => {
    expect(nextDefaultSessionMode(true, 'am')).toBe('pm');
    expect(nextDefaultSessionMode(true, 'pm')).toBe('am');
  });

  it('single-window programs keep the picked mode', () => {
    expect(nextDefaultSessionMode(false, 'am')).toBe('am');
    expect(nextDefaultSessionMode(false, 'pm')).toBe('pm');
  });
});

// ── Authored full-body editions — full law check ──────────────────────

const oneADayToLawDays = (days: readonly OneADayDay[]): LawDay[] =>
  days.map((d) => ({ day: d.day, title: d.title, am: d.session, pm: [] }));

describe('authored full-body editions — full law check', () => {
  const editions: ReadonlyArray<{ name: string; days: readonly LawDay[]; edition: ProgramEdition }> = [
    { name: 'FEMALE_ONE_A_DAY_SPLITS (lower, one-a-day)', days: oneADayToLawDays(FEMALE_ONE_A_DAY_SPLITS), edition: 'lower' },
    { name: 'FEMALE_TWO_A_DAY_SPLITS (lower, two-a-day)', days: FEMALE_TWO_A_DAY_SPLITS, edition: 'lower' },
    { name: 'ONE_A_DAY_SPLITS (upper, one-a-day)', days: oneADayToLawDays(ONE_A_DAY_SPLITS), edition: 'upper' },
    { name: 'TWO_A_DAY_SPLITS (upper, two-a-day)', days: TWO_A_DAY_SPLITS, edition: 'upper' },
  ];

  for (const { name, days, edition } of editions) {
    it(`${name} passes every full-body law (async, coverage, isolation, slugs, variety, pairing, alternation, recovery)`, () => {
      const rules = checkEditionLaws(days, edition);
      const failing = rules.filter((r) => !r.ok);
      expect(
        failing,
        `${name} broke ${failing.map((r) => `${r.label} (${r.id}): ${r.detail}`).join(' | ')}`,
      ).toEqual([]);
    });
  }
});

// ── Authored setup labels — clean labels, no legacy sides tokens ──────

describe('authored program setup labels', () => {
  it('no authored slot carries a sides tag in its setupLabel (the boards obey the load-basis split)', () => {
    const slots = [
      ...TWO_A_DAY_SPLITS.flatMap((d) => [...d.am, ...d.pm]),
      ...ONE_A_DAY_SPLITS.flatMap((d) => d.session),
      ...FEMALE_TWO_A_DAY_SPLITS.flatMap((d) => [...d.am, ...d.pm]),
      ...FEMALE_ONE_A_DAY_SPLITS.flatMap((d) => d.session),
      ...(['ppl', 'upperLower', 'broSplit', 'fullyEqual'] as const).flatMap((p) =>
        getStarterDays(p).flatMap((d) => d.session),
      ),
    ];
    expect(slots.length).toBeGreaterThan(100);
    for (const slot of slots) {
      if (slot.setupLabel !== undefined) {
        expect(slot.setupLabel.trim().length, `${slot.exercise}: empty setupLabel`).toBeGreaterThan(0);
        expect(slot.setupLabel).not.toMatch(/\bper[- ](side|arm|leg)\b/i);
      }
    }
  });
});

// ── The core swap (2026-12-14, amended 2026-12-26) — the Floor Crunch
// carries the upper-abs slot of all four editions. The crunch machine
// folded the trunk against a pad and pushed the belly out (the owner:
// none of that), so 2026-12-14 put the Cable Crunch there; the owner,
// 2026-12-26, verbatim: "Change all cable crunch to floor crunch."
// The Leg Raise keeps the lower-abs slot on Days 1 and 3. A content
// pin, not a law: the laws above are untouched. ────────────────────

describe('the core swap — the Floor Crunch carries the upper-abs slot in every edition', () => {
  const swapped: ReadonlyArray<{ name: string; days: readonly LawDay[] }> = [
    { name: 'TWO_A_DAY_SPLITS', days: TWO_A_DAY_SPLITS },
    { name: 'ONE_A_DAY_SPLITS', days: oneADayToLawDays(ONE_A_DAY_SPLITS) },
    { name: 'FEMALE_TWO_A_DAY_SPLITS', days: FEMALE_TWO_A_DAY_SPLITS },
    { name: 'FEMALE_ONE_A_DAY_SPLITS', days: oneADayToLawDays(FEMALE_ONE_A_DAY_SPLITS) },
  ];

  for (const { name, days } of swapped) {
    it(`${name}: no crunch machine or cable crunch on any day; Days 2 and 4 each carry one Floor Crunch (2-3 x 15-20, plain floor)`, () => {
      const slotsOf = (day: number) => {
        const d = days.find((x) => x.day === day);
        return d ? [...d.am, ...d.pm] : [];
      };

      // Every day, every window: neither the crunch machine nor the cable crunch...
      expect(days.map((d) => d.day)).toEqual([1, 2, 3, 4]);
      for (const d of days) {
        expect(
          [...d.am, ...d.pm].some((s) => s.exercise === 'machine-ab-crunch'),
          `${name} day ${d.day} still programs the crunch machine`,
        ).toBe(false);
        expect(
          [...d.am, ...d.pm].some((s) => s.exercise === 'cable-rope-crunch'),
          `${name} day ${d.day} still programs the cable crunch`,
        ).toBe(false);
      }
      // ...and the Floor Crunch sits exactly where the Cable Crunch sat — Day 2 and Day 4, nowhere else.
      const crunchDays = days
        .filter((d) => slotsOf(d.day).some((s) => s.exercise === 'floor-crunch'))
        .map((d) => d.day);
      expect(crunchDays, name).toEqual([2, 4]);

      for (const day of [2, 4]) {
        const crunches = slotsOf(day).filter((s) => s.exercise === 'floor-crunch');
        expect(crunches.length, `${name} day ${day}`).toBe(1);
        // The plain floor setup: no authored setup label; the Rx never moved.
        expect(crunches[0].setupLabel).toBeUndefined();
        expect(crunches[0].sets).toEqual([2, 3]);
        expect(crunches[0].reps).toEqual([15, 20]);
      }
    });
  }
});

// The owner's oblique slot (2026-12-26): Russian Twist (russian-twist,
// obliques-only bilateral rotation) rides right after the Floor Crunch
// on Days 2 and 4 of the lower-focus one-a-day edition only, at
// 2-3 x 15-20, plain floor. Bicycle Crunch held it first the same day.
describe('the Russian Twist follows the Floor Crunch in FEMALE_ONE_A_DAY_SPLITS', () => {
  it('Days 2 and 4: Floor Crunch then Russian Twist (2-3 x 15-20); Days 1 and 3 carry none', () => {
    for (const day of FEMALE_ONE_A_DAY_SPLITS) {
      const session = day.session;
      const idx = session.findIndex((s) => s.exercise === 'floor-crunch');
      if (day.day === 2 || day.day === 4) {
        expect(idx, `day ${day.day}`).toBeGreaterThanOrEqual(0);
        expect(session[idx + 1]?.exercise, `day ${day.day}`).toBe('russian-twist');
        expect(session[idx + 1]?.setupLabel, `day ${day.day}`).toBeUndefined();
        expect(session[idx + 1]?.sets).toEqual([2, 3]);
        expect(session[idx + 1]?.reps).toEqual([15, 20]);
      } else {
        expect(session.some((s) => s.exercise === 'russian-twist'), `day ${day.day}`).toBe(false);
      }
    }
  });
});

// Owner, 2026-12-28: "keep the rule whole. but maybe do russian twists
// instead of wood chops" - Lower A carries the Russian Twist (obliques)
// and Lower B the Floor Crunch (upper abs), so the lower days differ
// under A/B variety with no exemption.
describe('UPPER_LOWER_STARTER - the Russian Twist on Lower A, the Floor Crunch on Lower B', () => {
  const day = (title: string) => UPPER_LOWER_STARTER.find((d) => d.title === title)!;

  it('Lower A carries russian-twist (2-3 x 15-20, no setup label) and neither floor-crunch nor cable-wood-chop', () => {
    const keys = day('Lower A').session.map((s) => s.exercise);
    expect(keys).toContain('russian-twist');
    expect(keys).not.toContain('floor-crunch');
    expect(keys).not.toContain('cable-wood-chop');
    const twist = day('Lower A').session.find((s) => s.exercise === 'russian-twist')!;
    expect(twist.setupLabel).toBeUndefined();
    expect(twist.sets).toEqual([2, 3]);
    expect(twist.reps).toEqual([15, 20]);
  });

  it('Lower B carries floor-crunch (2-3 x 15-20, no setup label) and no russian-twist', () => {
    const keys = day('Lower B').session.map((s) => s.exercise);
    expect(keys).toContain('floor-crunch');
    expect(keys).not.toContain('russian-twist');
    const crunch = day('Lower B').session.find((s) => s.exercise === 'floor-crunch')!;
    expect(crunch.setupLabel).toBeUndefined();
    expect(crunch.sets).toEqual([2, 3]);
    expect(crunch.reps).toEqual([15, 20]);
  });
});

// Owner, 2026-12-28, confirming 5d00e99bd: "i asked for swapping seated
// everywhere, except leg press calf raise" - the leg press calf raise slots
// were never touched; Single-Leg Calf Raise rides the paired B days only.
describe('the calf rule - seated everywhere except the leg press calf raise slots', () => {
  // Every programme as flat slot lists, one per day.
  const programmes: ReadonlyArray<{ name: string; days: ReadonlyArray<{ label: string; slots: readonly { exercise: string }[] }> }> = [
    ...[TWO_A_DAY_SPLITS, FEMALE_TWO_A_DAY_SPLITS].map((days) => days.map((d) => ({ label: `day ${d.day}`, slots: [...d.am, ...d.pm] }))),
    ...[ONE_A_DAY_SPLITS, FEMALE_ONE_A_DAY_SPLITS, PPL_STARTER, UPPER_LOWER_STARTER, BRO_STARTER, FULLY_EQUAL_STARTER].map((days) => days.map((d) => ({ label: d.title, slots: d.session }))),
  ].map((days, i) => ({ name: ['TWO_A_DAY_SPLITS', 'FEMALE_TWO_A_DAY_SPLITS', 'ONE_A_DAY_SPLITS', 'FEMALE_ONE_A_DAY_SPLITS', 'PPL_STARTER', 'UPPER_LOWER_STARTER', 'BRO_STARTER', 'FULLY_EQUAL_STARTER'][i], days }));
  const CALF = /^(standing-machine-calf-raise|leg-press-calf-raise|seated-calf-raise-machine|single-leg-calf-raise)$/;
  const calvesOf = (day: { label: string; slots: readonly { exercise: string }[] }) =>
    day.slots.map((s) => s.exercise).filter((k) => CALF.test(k));
  it('no standing-machine-calf-raise anywhere; single-leg-calf-raise only on PPL Legs B and Upper/Lower Lower B; every other calf slot is the seated machine', () => {
    const seatedCount: Record<string, number> = {};
    const singleLeg: string[] = [];
    for (const { name, days } of programmes) {
      for (const day of days) {
        for (const key of calvesOf(day)) {
          const where = `${name} ${day.label}`;
          expect(key, where).not.toBe('standing-machine-calf-raise');
          if (key === 'seated-calf-raise-machine') seatedCount[name] = (seatedCount[name] ?? 0) + 1;
          else if (key === 'single-leg-calf-raise') singleLeg.push(`${name} ${day.label}`);
          else expect(key, where).toBe('leg-press-calf-raise');
        }
      }
    }
    expect(singleLeg.sort()).toEqual(['PPL_STARTER Legs B', 'UPPER_LOWER_STARTER Lower B']);
    expect(Object.keys(seatedCount).sort()).toEqual(programmes.map((p) => p.name).sort());
  });

  it('leg-press-calf-raise rides Day 1 of the four full-body editions only (one slot per day), exactly where it sat before 5d00e99bd; no other day and no starter carries it', () => {
    for (const { name, days } of programmes.slice(0, 4)) {
      expect(
        days.map((d) => calvesOf(d).filter((k) => k === 'leg-press-calf-raise').length),
        name,
      ).toEqual([1, 0, 0, 0]);
    }
    for (const { name, days } of programmes.slice(4)) {
      for (const day of days) expect(calvesOf(day), name).not.toContain('leg-press-calf-raise');
    }
  });
});
