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
