// __tests__/shared/split-constraints.test.ts
// THE SPLIT CONSTRAINT SUITE — the executable proof behind the laws.
// The laws themselves now live in shared/exercises/splitRules.ts so
// the runtime (the Split Lab's generator) and these tests read ONE
// law book; this file keeps the authored editions under oath and adds
// the cross-edition (couples) laws that bind two editions together.
// If these tests are green, any future split (or generated split) that
// passes the shared checker is structurally sound: asynchronous,
// covered, isolation-dominant, and couples-aligned.

import { describe, expect, it } from 'vitest';
import {
  TWO_A_DAY_SPLITS,
  FEMALE_TWO_A_DAY_SPLITS,
  type ProgramEdition,
} from '../../shared/exercises';
import {
  REGION_MUSCLES,
  ALL_REGIONS,
  checkEditionLaws,
  dayRegions,
  isChestPress,
  primaryMusclesOf,
  primaryRegionsOf,
  type LawDay,
  type LawSlot,
  type RuleResult,
} from '../../shared/exercises';

// ── Helpers ────────────────────────────────────────────────────────────

const rule = (rules: RuleResult[], id: string): RuleResult => {
  const found = rules.find((r) => r.id === id);
  if (!found) throw new Error(`Unknown law id: ${id}`);
  return found;
};

const editionName = (splits: LawDay[]): string =>
  splits === TWO_A_DAY_SPLITS ? 'UPPER (male)' : 'LOWER (female)';

const editionOf = (splits: LawDay[]): ProgramEdition =>
  splits === TWO_A_DAY_SPLITS ? 'upper' : 'lower';

// ── The suite ───────────────────────────────────────────────────────────

for (const splits of [TWO_A_DAY_SPLITS, FEMALE_TWO_A_DAY_SPLITS] as LawDay[][]) {
  const name = editionName(splits);
  const laws = () => checkEditionLaws(splits, editionOf(splits));

  describe(`${name} — split constraints`, () => {
    it('ASYNCHRONOUS: no primary muscle appears in both AM and PM on any day', () => {
      const r = rule(laws(), 'async');
      expect(r.ok, r.detail).toBe(true);
    });

    it('REGION COVERAGE: all 7 body regions covered every day (AM + PM combined)', () => {
      const r = rule(laws(), 'coverage');
      expect(r.ok, r.detail).toBe(true);
    });

    it('MOSTLY ISOLATION: at most 2 compound exercises (multi-primary-muscle) across the edition', () => {
      const r = rule(laws(), 'isolation');
      expect(r.ok, r.detail).toBe(true);
    });

    it('NO SLUG ERRORS: every exercise resolves in the catalog with at least one primary muscle', () => {
      const r = rule(laws(), 'slugs');
      expect(r.ok, r.detail).toBe(true);
    });

    it('VARIETY: Arm — both biceps and triceps appear across the 4 days', () => {
      const r = rule(laws(), 'variety-arm');
      expect(r.ok, r.detail).toBe(true);
    });

    it('VARIETY: Back — at least 3 different back muscles across the 4 days', () => {
      const r = rule(laws(), 'variety-back');
      expect(r.ok, r.detail).toBe(true);
    });

    it('VARIETY: Upper Leg — quads, hamstrings, AND glutes all appear', () => {
      const r = rule(laws(), 'variety-legs');
      expect(r.ok, r.detail).toBe(true);
    });

    it('PAIRING: a chest-press day carries triceps and side-delts', () => {
      const r = rule(laws(), 'pairing');
      expect(r.ok, r.detail).toBe(true);
    });

    it('ALTERNATION: chest press or biceps, never both; no consecutive chest-press days; non-press days carry biceps', () => {
      const r = rule(laws(), 'alternation');
      expect(r.ok, r.detail).toBe(true);
    });

    it('RECOVERY: no primary muscle except abs and lower-abs on consecutive days (including wrap)', () => {
      const r = rule(laws(), 'recovery');
      expect(r.ok, r.detail).toBe(true);
    });
  });
}

// ── 6. COUPLES ALIGNMENT (cross-edition) ───────────────────────────────

describe('COUPLES — cross-edition alignment', () => {
  it('SHARED CALF: both editions use the same calf exercise on days where both need lower leg', () => {
    for (let d = 0; d < 4; d++) {
      const male = TWO_A_DAY_SPLITS[d];
      const female = FEMALE_TWO_A_DAY_SPLITS[d];
      const maleCalves = [...male.am, ...male.pm]
        .filter((s) => primaryRegionsOf(s.exercise).includes('Lower Leg'))
        .map((s) => s.exercise);
      const femaleCalves = [...female.am, ...female.pm]
        .filter((s) => primaryRegionsOf(s.exercise).includes('Lower Leg'))
        .map((s) => s.exercise);

      if (maleCalves.length > 0 && femaleCalves.length > 0) {
        const shared = maleCalves.filter((c) => femaleCalves.includes(c));
        expect(
          shared.length,
          `Day ${d + 1}: male calves [${maleCalves}] and female calves [${femaleCalves}] share no exercise — they should train together`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('SAME MUSCLE, SAME EXERCISE: when both editions target an overlapping primary muscle at the same position, they must be doing the same exercise', () => {
    for (let d = 0; d < 4; d++) {
      const male = TWO_A_DAY_SPLITS[d];
      const female = FEMALE_TWO_A_DAY_SPLITS[d];
      for (const w of ['am', 'pm'] as const) {
        for (let i = 0; i < Math.min(male[w].length, female[w].length); i++) {
          const mEx = male[w][i].exercise;
          const fEx = female[w][i].exercise;
          if (mEx === fEx) continue; // already shared — fine
          const mMuscles = new Set(primaryMusclesOf(mEx));
          const overlap = primaryMusclesOf(fEx).filter((m) => mMuscles.has(m));
          expect(
            overlap,
            `Day ${d + 1} ${w.toUpperCase()} pos ${i + 1}: male '${mEx}' [${[...mMuscles]}] and female '${fEx}' [${primaryMusclesOf(fEx)}] both target [${overlap}] — if they work the same muscle at the same slot, they should train together`,
          ).toHaveLength(0);
        }
      }
    }
  });

  it('SAME EXERCISE, SAME POSITION: any exercise in both editions on the same day+window sits at the same position', () => {
    for (let d = 0; d < 4; d++) {
      const male = TWO_A_DAY_SPLITS[d];
      const female = FEMALE_TWO_A_DAY_SPLITS[d];
      for (const w of ['am', 'pm'] as const) {
        for (let i = 0; i < male[w].length; i++) {
          const ex = male[w][i].exercise;
          const femalePos = female[w].findIndex((s) => s.exercise === ex);
          if (femalePos >= 0 && femalePos !== i) {
            expect(
              femalePos,
              `Day ${d + 1} ${w.toUpperCase()}: '${ex}' is at male pos ${i + 1} but female pos ${femalePos + 1} — same exercise must share the position so the couple trains together`,
            ).toBe(i);
          }
        }
      }
    }
  });

  it('SHARED POSITIONS: at least 3 total positions (AM + PM combined) shared per day', () => {
    for (let d = 0; d < 4; d++) {
      const male = TWO_A_DAY_SPLITS[d];
      const female = FEMALE_TWO_A_DAY_SPLITS[d];
      const amShared = male.am.filter(
        (s, i) => female.am[i]?.exercise === s.exercise,
      ).length;
      const pmShared = male.pm.filter(
        (s, i) => female.pm[i]?.exercise === s.exercise,
      ).length;
      expect(
        amShared + pmShared,
        `Day ${d + 1}: only ${amShared + pmShared} total shared (need ≥3)`,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it('SHARED UNIVERSAL REGIONS: Lower Leg, Back, and Core share an exercise when both target them the same day', () => {
    const UNIVERSAL = ['Lower Leg', 'Back', 'Core'];
    for (let d = 0; d < 4; d++) {
      const male = TWO_A_DAY_SPLITS[d];
      const female = FEMALE_TWO_A_DAY_SPLITS[d];
      const maleRegions = dayRegions(male);
      const femaleRegions = dayRegions(female);
      const sharedRegions = UNIVERSAL.filter(
        (r) => maleRegions.has(r) && femaleRegions.has(r),
      );

      for (const region of sharedRegions) {
        const maleEx = [...male.am, ...male.pm]
          .filter((s) => primaryRegionsOf(s.exercise).includes(region))
          .map((s) => s.exercise);
        const femaleEx = [...female.am, ...female.pm]
          .filter((s) => primaryRegionsOf(s.exercise).includes(region))
          .map((s) => s.exercise);
        const shared = maleEx.filter((e) => femaleEx.includes(e));

        expect(
          shared.length,
          `Day ${d + 1}, region '${region}': male [${maleEx}] and female [${femaleEx}] share no exercise`,
        ).toBeGreaterThan(0);
      }
    }
  });
});

// ── The law book itself stays honest ────────────────────────────────────

describe('THE LAW BOOK — shared/exercises/splitRules', () => {
  it('carries all 7 regions with non-empty muscle lists', () => {
    expect(ALL_REGIONS.length).toBe(7);
    for (const [region, muscles] of Object.entries(REGION_MUSCLES)) {
      expect(muscles.length, `Region ${region} has no muscles`).toBeGreaterThan(0);
    }
  });

  it('flags a deliberately broken day (async + coverage)', () => {
    const broken: LawDay = {
      day: 1,
      title: 'Broken Day',
      am: [{ exercise: 'leg-press', sets: [3, 3], reps: [8, 10] }],
      pm: [{ exercise: 'leg-press', sets: [3, 3], reps: [8, 10] }],
    };
    const rules = checkEditionLaws([broken], 'upper');
    expect(rule(rules, 'async').ok).toBe(false); // quads in both windows
    expect(rule(rules, 'coverage').ok).toBe(false); // 6 regions missing
    expect(rule(rules, 'slugs').ok).toBe(true); // the slug itself is real
  });

  it('flags an unknown slug', () => {
    const broken: LawDay = {
      day: 1,
      title: 'Ghost Day',
      am: [{ exercise: 'not-a-real-slug', sets: [3, 3], reps: [8, 10] }],
      pm: [],
    };
    expect(rule(checkEditionLaws([broken], 'upper'), 'slugs').ok).toBe(false);
  });

  const slot = (exercise: string): LawSlot => ({ exercise, sets: [3, 3], reps: [8, 10] });
  const makeDay = (day: number, am: string[], pm: string[] = []): LawDay => ({
    day,
    title: `Day ${day}`,
    am: am.map(slot),
    pm: pm.map(slot),
  });

  it('distinguishes chest presses from overhead presses, dips, and chest flies', () => {
    expect(isChestPress('machine-incline-press')).toBe(true);
    expect(isChestPress('flat-barbell-bench-press')).toBe(true);
    expect(isChestPress('incline-dumbbell-press')).toBe(true);
    // Overhead presses target front-delts/side-delts, not chest.
    expect(isChestPress('shoulder-press')).toBe(false);
    expect(isChestPress('dumbbell-overhead-press')).toBe(false);
    expect(isChestPress('barbell-overhead-press')).toBe(false);
    // Machine dip counts as a triceps lift, not a chest press.
    expect(isChestPress('machine-dip')).toBe(false);
    // Flies do not end in "Press"; leg press targets legs.
    expect(isChestPress('machine-chest-fly')).toBe(false);
    expect(isChestPress('leg-press')).toBe(false);
  });

  it('PAIRING: passes when a chest-press day carries triceps (incl. dip) and side-delts, and ignores overhead-press-only days', () => {
    const passing: LawDay[] = [
      makeDay(1, ['machine-incline-press', 'cable-overhead-tricep-extension', 'cable-lateral-raise']),
      makeDay(2, ['machine-chest-fly', 'dumbbell-overhead-press', 'dumbbell-curl']),
      makeDay(3, ['machine-incline-press', 'machine-dip', 'cable-lateral-raise']),
      makeDay(4, ['machine-chest-fly', 'cable-curl']),
    ];
    expect(rule(checkEditionLaws(passing, 'upper'), 'pairing').ok).toBe(true);
  });

  it('PAIRING: fails when a chest-press day misses triceps or side-delts', () => {
    const missingTriceps = [
      makeDay(1, ['machine-incline-press', 'cable-lateral-raise']),
    ];
    const rTriceps = rule(checkEditionLaws(missingTriceps, 'upper'), 'pairing');
    expect(rTriceps.ok).toBe(false);
    expect(rTriceps.detail).toContain('Day 1');
    expect(rTriceps.detail).toContain('Machine Incline Press');
    expect(rTriceps.detail).toContain('triceps');

    const missingSideDelts = [
      makeDay(1, ['machine-incline-press', 'machine-dip']),
    ];
    const rSide = rule(checkEditionLaws(missingSideDelts, 'upper'), 'pairing');
    expect(rSide.ok).toBe(false);
    expect(rSide.detail).toContain('side-delts');
  });

  it('ALTERNATION: passes when chest-press and biceps days strictly alternate', () => {
    const passing: LawDay[] = [
      makeDay(1, ['machine-incline-press', 'cable-overhead-tricep-extension', 'cable-lateral-raise']),
      makeDay(2, ['machine-chest-fly', 'dumbbell-curl']),
      makeDay(3, ['machine-incline-press', 'machine-dip', 'cable-lateral-raise']),
      makeDay(4, ['machine-chest-fly', 'cable-curl']),
    ];
    expect(rule(checkEditionLaws(passing, 'upper'), 'alternation').ok).toBe(true);
  });

  it('ALTERNATION: fails on press beside curl, missing biceps on non-press day, and consecutive chest-press days (including wrap)', () => {
    // Press beside curl on the same day (Day 3 press + cable curl).
    const pressWithCurl = [
      makeDay(3, ['machine-incline-press', 'cable-curl', 'cable-lateral-raise']),
    ];
    const rBoth = rule(checkEditionLaws(pressWithCurl, 'lower'), 'alternation');
    expect(rBoth.ok).toBe(false);
    expect(rBoth.detail).toContain('Day 3');
    expect(rBoth.detail).toContain('Machine Incline Press');
    expect(rBoth.detail).toContain('Cable Curl');

    // Non-press day without biceps.
    const noBiceps = [makeDay(2, ['machine-chest-fly', 'face-pull'])];
    const rMissing = rule(checkEditionLaws(noBiceps, 'upper'), 'alternation');
    expect(rMissing.ok).toBe(false);
    expect(rMissing.detail).toContain('Day 2');

    // Consecutive chest-press days via Day 4 -> Day 1 wrap.
    const wrapPress: LawDay[] = [
      makeDay(1, ['machine-incline-press', 'machine-dip', 'cable-lateral-raise']),
      makeDay(2, ['dumbbell-curl']),
      makeDay(3, ['cable-curl']),
      makeDay(4, ['machine-incline-press', 'machine-dip', 'cable-lateral-raise']),
    ];
    const rWrap = rule(checkEditionLaws(wrapPress, 'upper'), 'alternation');
    expect(rWrap.ok).toBe(false);
    expect(rWrap.detail).toContain('Day 4 -> Day 1');
  });

  it('RECOVERY: passes when non-exempt primary muscles do not repeat across consecutive days while abs/lower-abs repeat daily', () => {
    const passing: LawDay[] = [
      makeDay(1, ['leg-press', 'leg-raise'], ['machine-incline-press']),
      makeDay(2, ['machine-leg-curl', 'machine-ab-crunch'], ['lat-pulldown', 'dumbbell-curl']),
      makeDay(3, ['bulgarian-split-squat', 'leg-raise'], ['machine-dip']),
      makeDay(4, ['machine-leg-curl', 'machine-ab-crunch'], ['face-pull', 'cable-curl']),
    ];
    expect(rule(checkEditionLaws(passing, 'upper'), 'recovery').ok).toBe(true);
  });

  it('RECOVERY: fails on consecutive same muscle (three leg curls), wrap from Day 4 to Day 1, and multi-primary-muscle overlap', () => {
    // Three leg curls in a row (Days 2, 3, 4).
    const threeLegCurls: LawDay[] = [
      makeDay(1, ['leg-press']),
      makeDay(2, ['machine-leg-curl']),
      makeDay(3, ['lying-leg-curl-machine']),
      makeDay(4, ['machine-leg-curl']),
    ];
    const rCurls = rule(checkEditionLaws(threeLegCurls, 'lower'), 'recovery');
    expect(rCurls.ok).toBe(false);
    expect(rCurls.detail).toContain('Day 2 -> Day 3: hamstrings');
    expect(rCurls.detail).toContain('Day 3 -> Day 4: hamstrings');

    // Wrap from Day 4 back to Day 1 (upper-chest on Day 4 and Day 1).
    const wrapOverlap: LawDay[] = [
      makeDay(1, ['machine-incline-press']), // [upper-chest, front-delts]
      makeDay(2, ['machine-leg-curl']),
      makeDay(3, ['back-extension']),
      makeDay(4, ['incline-dumbbell-fly']), // [upper-chest, chest]
    ];
    const rWrap = rule(checkEditionLaws(wrapOverlap, 'upper'), 'recovery');
    expect(rWrap.ok).toBe(false);
    expect(rWrap.detail).toContain('Day 4 -> Day 1: upper-chest');

    // Multi-primary lift: leg-press [quads, glutes] followed by thigh-abductor [glutes].
    const multiPrimary: LawDay[] = [
      makeDay(1, ['leg-press']),
      makeDay(2, ['thigh-abductor']),
      makeDay(3, ['back-extension']),
      makeDay(4, ['face-pull']),
    ];
    const rMulti = rule(checkEditionLaws(multiPrimary, 'lower'), 'recovery');
    expect(rMulti.ok).toBe(false);
    expect(rMulti.detail).toContain('Day 1 -> Day 2: glutes');
    expect(rMulti.detail).toContain('Leg Press');
    expect(rMulti.detail).toContain('Thigh Abductor');
  });
});
