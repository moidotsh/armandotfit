# The progression ladder — origin, cap, verdicts

The rule (owner decision, 2026-12-24). A lift works a weight plus a rep range. The programme
authors the **origin** (`SplitSlot.reps`, usually `8–10`) and, per lift, the **cap**
(`SplitSlot.repsCap`). The ladder between them is `REP_LADDER` (`services/progressionEngine.ts`):
`4–6 → 6–8 → 8–10 → 10–12 → 12–15 → 15–20`.

## The owner's words

> "I do a weight + rep range. If I rate it 'too light' then we go up in rep range (8-10 -> 10-12 ->
> 12-15 -> 15-20). Each time, we go up in rep range, until 15-20 is doable. Then 'too light' means
> we return to 8-10, but do a heavier weight."

> "I think of exercises which are very fatiguing on the CNS like leg press and especially bulgarian
> split squat (which is done unilaterally ...) then taking a weight which was already (once)
> difficult at 8-10 and (eventually) doing 15-20 of it before it becomes too easy sounds like a bit
> too much"

> "our exercise database has 697 lifts. how do we prescribe them all with their progression ladders?"
> "I think we should do all 697 lifts honestly."

A weight that was hard at 8–10 on a CNS-heavy lift should not have to be easy at 15–20 before
it goes up; a unilateral lift doubles the set count, so its band is shorter; small muscles take
the full ladder.

## The bands — every lift has an origin and a cap (Q37)

`shared/exercises/progressionBands.ts` is ONE pure classifier over a catalog entry,
`progressionBandFor(exercise)`, first rule wins (`text` below = the slug plus the name).
`PROGRESSION_BANDS` is built from the catalog, keyed by name; nothing is hand-typed.
Eleven lifts whose band the keywords get wrong are overridden by hand, each with its reason,
in `BAND_OVERRIDES` (by slug), consulted before rule 1 (Q38, re-decided by the Q39 audit).

| # | Band | Rule | Why |
|---|---|---|---|
| 0 | (override) | `BAND_OVERRIDES` by slug | Decided by hand: eight lifts whose keyword lies (leg/hip extensions, cable kickback, calf raises on a leg press, straight-arm pulldowns), bent press and Smith-machine hip raise (muscle fields that say abs), the palms-facing-in incline bench (no "press" in its name). |
| 1 | — (cardio) | modality or exerciseType cardio | Duration-first work; no rep ladder. |
| 2 | isolation | triceps/tricep press, tate press, scapular pull-up, shrug | Single-joint work despite the word "press"; a clean shrug is a shrug. Before the explosive rule. |
| 3 | heavy | deadlift, dip squat, atlas stone, keg/sandbag load, tire flip, yoke, sled push/drag, rack pull, pull through, good morning, a weighted back extension — never a unilateral pull | Slow hinge pulls whatever the muscle field says (many say lower-back); before explosive (clean deadlift, jerk dip squat) and trunk. |
| 4 | explosive | clean (a clean grip is a squat), snatch, jerk, jump, bound, sprint, throw, slam, plyo, high pull | Explosive work never climbs to high reps. |
| 5 | heavy-unilateral | primary quads, hamstrings or glutes AND one-leg, single-leg, split, bulgarian, pistol, step-up, lunge, alternating, one-arm, single-arm, isolateral, shotgun, a single-bell kettlebell press | The owner's split-squat rule: a unilateral lift doubles the set count, so its band is shorter. |
| 6 | heavy | primary quads, hamstrings or glutes AND squat, press, deadlift, lift, hinge, thrust, good morning, extension, raise, stiff-leg, drag | CNS-heavy; twenty-rep leg presses are never proposed. |
| 7 | trunk | primary abs, lower-abs, obliques or lower back — any modality | Cable crunches and Pallof presses are trunk; checked before the press rule. |
| 8 | compound-unilateral | upper-body compound (press, row(s), pulldown, pull-up(s), push-up(s), chin, dip, muscle up, rope climb, thruster, jammer, log lift, circus bell, bench pull; fly excluded) AND unilateral | One side at a time: the set count doubles. |
| 9 | compound | upper-body compound, bilateral | The default ladder. |
| 10 | trunk | crunch, sit-up, leg raise, knee raise, plank, rollout, twist, wood chop, side bend, russian, flutter, pallof, windmill, figure 8, spell caster, landmine 180, judo flip — not a fly | By name, for a muscle field that is wrong (flutter kicks say glutes). |
| 11 | isolation | anything unmatched | Small muscles take the full ladder. |

**Where a core lift authors `defaultReps`, that pair is its ORIGIN**, snapped to the rung whose
low bound it carries (8–12 → 8–10, 10–15 → 10–12, 6–10 → 6–8; an off-ladder pair takes the
nearest low bound, so 5–8 is 4–6 — the engine's `rungOf`). **The cap respects the origin**
(Q39): `min(band cap, origin + 2 rungs)`, never below the origin — a bench press authored 6–8
caps at 10–12, a bodyweight squat authored 15–20 keeps 15–20 — except the small-muscle bands
(isolation, trunk), which keep the full ladder from whatever origin (a curl authored 8–10 caps
at 15–20; the barbell shrug and the Nordic curl are the two hard exceptions). A
compound-unilateral origin never drops below the band's 10–12. The imported file's
`defaultReps` is the importer's uniform 8–12 filler and is never an origin.

<!-- bands:start -->
| Band | Origin | Cap | Lifts | Why |
|---|---|---|---|---|
| explosive | 6–8 | 8–10 | 52 | Explosive work never climbs to high reps. |
| heavy-unilateral | 8–10 | 10–12 | 24 | The split-squat rule: a unilateral lift doubles the set count, so its band is shorter. |
| heavy | 6–8 | 10–12 | 96 | CNS-heavy lower-body compounds; twenty-rep leg presses are never proposed. |
| compound-unilateral | 10–12 | 12–15 | 33 | Upper-body compound, one side at a time: the set count doubles. |
| compound | 8–10 | 12–15 | 147 | Upper-body compound, both sides: the default ladder. |
| isolation | 12–15 | 15–20 | 257 | Small muscles take the full ladder. |
| trunk | 12–15 | 15–20 | 84 | Floor abs and lower-back work; small muscles take the full ladder. |
| _cardio_ | — | — | 4 | Duration-first work; no rep ladder. |
<!-- bands:end -->

### How the plan reads it

`resolvePlanBand` (`services/setupPlan.ts`): the origin is the slot's Rx, else the band's
origin, else 8–10 (only a lift with no band and no Rx); the cap is the slot's `repsCap`, else
the band's cap. `derivePlan` resolves the pair itself; the Floor resolves it once so her plan,
the Next time lines, `Range was`, the stall read and the nudge all follow the same two numbers.

### Override one lift

- The slot's `repsCap` (and its Rx) wins over the band — the six capped lifts below.
- A core lift's `defaultReps` (`shared/exercises/data.ts`) is its origin.
- A misbanded imported lift is a classifier fix, not data: change the rule, run
  `bun run bands:gen`, and commit the table above (`bun run bands:check` fails on drift).

## The three verdicts (`derivePlan`, `services/setupPlan.ts`)

| Verdict | Inside the band | At the cap |
|---|---|---|
| too light (`+`) | climb one rung | weight up one step, back to the origin (`weight_up`) |
| heavy (`−`) | drop one rung | — |
| heavy, at the origin | — | weight down one step (`weight_down`) |
| right (`✓`) | hold | hold |

A `heavy` never drops below the origin: at the origin it costs a weight step. A manual weight
change resets the climb count. An authored cap is a **rung** the climb never passes, whatever the
count (a jump inside the band buys no rung past it). A slot that authors no cap keeps the
count-based default: **two climbs per weight** (`MAX_CLIMBS_PER_WEIGHT`, the origin plus two
rungs from the origin), then weight. `capRungFor(originRung, repsCap)` snaps the authored cap to a
rung by `rungOf`.

## The stall read

Two or more trailing sessions at the same weight, rated `right` with the top set at the range's
high end, is a stall. `stall.atCeiling` is true when the rung is the cap: the nudge then names
**weight up** (with the step and its unit); below the cap it names **reps up**.

## The six capped lifts (`FEMALE_ONE_A_DAY_SPLITS`)

Each value lives in `shared/exercises/splits.ts` beside its slot with the same reason as a
comment; a test pins the two together.

| Lift | Origin | Cap | Reason |
|---|---|---|---|
| Leg Press | 8–10 | 12–15 | CNS-heavy; a weight that is easy at 12–15 has earned the bump. |
| Bulgarian Split Squat (dumbbell) | 8–10 | 10–12 | Unilateral, high CNS; two rungs at most, then weight. |
| Machine Leg Curl (seated) | 8–10 | 15–20 | Small muscle, low CNS; the full ladder. |
| Lat Pulldown (underhand, lat bar) | 8–10 | 15–20 | Same. |
| Dumbbell Curl (seated, incline) | 8–10 | 15–20 | Same. |
| Cable Row (seated, neutral, v grip) | 8–10 | 12–15 | A mid cap; heavy rows at 15–20 stop being rows. |

The cap is read by the Floor from the programme slot for the station's movement (by exercise,
across the day's windows) and handed to `derivePlan` with the origin. A swapped slot is a
different lift and rides the default.
