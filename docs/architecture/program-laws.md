# Full-Body Program Laws

Status: Active · Owner-sanctioned 2026-12-14

## The owner's words (2026-12-14)

> "Things like days where a chest press happens, so do triceps and side delts.
> Biceps happen on alternating days (ie non-chestpress days).
>
> No same primary muscle worked two days in a row.
>
> But full body day 2 has a leg curl, day 3 has a leg curl, day 4 has a leg curl.
>
> day 3 were doing a machine incline press and a cable curl.
>
> Please check this and fix it. i havent checked two-a-days lower focus, or one-a-day
> upper focus, to confirm if this issue persists on those in some form too. make the
> rule enforcable/tested for or something, for full body splits."

Asked which muscles the third rule covers, the owner answered (2026-12-14):

> "I don't know, whatever we do on two-a-day upper focus is fine (but obviously,
> here we're gonna do lower focus and one a day)"

## The three laws

A "day" is the whole training day: on a two-a-day edition, both AM and PM windows
together; on a one-a-day edition, the single session. Primary muscles come from
`shared/exercises/data.ts`, and a lift with several primary muscles brings all of them.

1. **PAIRING** · A day that has a chest press also has at least one lift whose primary
   muscles include `triceps` and at least one lift whose primary muscles include
   `side-delts`.
   - Operational definition of a chest press: a lift whose catalog name ends in
     `"Press"` and whose primary muscles include `chest`, `upper-chest`, or
     `lower-chest`.
   - An overhead press (`front-delts` / `side-delts`) is not a chest press. A machine
     dip counts as a triceps lift, not a chest press.

2. **ALTERNATION** · A day has a chest press or a biceps lift, never both.
   - No biceps lift appears on a chest-press day.
   - Two chest-press days never fall on consecutive days, including the wrap from the
     last day back to the first.
   - Every day without a chest press has at least one biceps lift.

3. **RECOVERY** · No primary muscle other than `abs` and `lower-abs` is worked on two
   consecutive days.
   - A day's primary muscles are the union across every lift in that day (AM + PM).
   - Consecutive includes the step from the last day back to the first, because four
     training days can close a week.

## Scope decision (2026-12-14, open to owner veto)

Under the owner's delegation above, all four authored full-body editions (upper and
lower focus · one-a-day and two-a-day) obey all three laws alongside the existing
full-body laws (asynchronous windows, 7-region daily coverage, compound cap, catalog
resolution, and weekly variety). RECOVERY covers every primary muscle except `abs` and
`lower-abs`. This scope decision remains open to the owner's veto.

## Where the laws are enforced

- Law book: `shared/exercises/splitRules.ts` (`checkEditionLaws`, dispatched by
  `checkProgramLaws` for `fullBodyOneADay` and `fullBodyHighFrequency`)
- Law unit tests and two-a-day constraints: `__tests__/shared/split-constraints.test.ts`
- All four authored full-body editions: `__tests__/constants/workoutSplits.test.ts`
- Split Lab generator: `services/splitGenerator.ts` and
  `__tests__/services/splitGenerator.test.ts`

## Changing a law

A law is never weakened to make a program pass. Changing or adding a law requires the
owner's words, a date, and an update to `shared/exercises/splitRules.ts`, this
document, and the test suite in one change.
