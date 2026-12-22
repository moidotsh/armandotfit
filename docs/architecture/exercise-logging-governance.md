# Exercise Identity & Logging Governance

> Canonical owner for the exercise-identity model, the setup model
> (per-setup memory and load basis), the single plan derivation, and
> setup rename/merge. Amended **2026-12-12 by owner decision**
> ("Setup model, start the build"), replacing the 2026-10
> realization-tag mechanism and promotion rule. `CLAUDE.md` invariants
> #4–#8 cross-link here; this doc owns the reasoning.
>
> **Supersedes** the 2026-07 catalog-governance model (four-layer catalog,
> setup-dimension matrix, attachment-vocabulary preconditions). That model
> — and the 29 tables it governed — was removed in the 2026-10 greenslate
> rebuild. Git history preserves the old doc and schema.

## Scope

- The three-question identity test and its application.
- The setup (movement + free label + load basis) as the single
  realization-context mechanism.
- The per-setup plan (`derivePlan`), progression copy law, and
  rename/merge (`Your setups`).
- The program's relationship to identity (`SplitSlot.setupLabel` and
  standing pins).
- Training together: the partner law - who may write into whose
  session, and the mark of who typed a row (section 5).

Out of scope: the schema itself (the greenslate migration file and its
companion migrations are canonical), the palette (`constants/theme.ts`),
the program's content (`shared/exercises/splits.ts` is the source, not a
doc).

## 1. Identity vs. realization — the three-question test

A variation earns its own row in `exercises` only when **all three**
answers are "yes":

1. **Was the distinction decided before arriving at the gym?** (It's in
   the program, not a rack-side choice.)
2. **Would you say a different name when logging, without thinking?**
   ("Incline barbell press" vs "flat barbell press" — yes. "Pulldown…
   with the rope today" — no.)
3. **Would mixing its numbers into the other's history be actively
   misleading**, not merely noisy? (Two calf-raise machines with
   different resistance curves — yes, misleading. Same machine, window
   seat vs door — no.)

Any "no" → the detail is **realization context**: a **setup** on the
`logged_exercises` row (`setup_label` + `load_basis`), replacing the
2026-10 tag mechanism (amended 2026-12-12 by owner decision).

The reasoning behind the test: identity is *enforced at write time* (the
picker), context is *optional at write time*. Only distinctions whose
absence would corrupt the movement directory deserve write-time
enforcement. A missing setup label leaves a row on the plain setup; a
wrong identity misfiles the movement across every view.

**Established applications** (decided 2026-10, amended 2026-12-12 for
the setup model; re-litigate explicitly if ever revisited): equipment
class and body angle live in the NAME when a lifter would name them
unprompted (`Incline Barbell Press`, `Machine Chest Fly`, `Cable Row`)
but NOT when the program explicitly allows either (`Shoulder Press`,
`Tibia Raise` — `machine` is merely the authored setup label).
`Leg Press Calf Raise` and `Standing Machine Calf Raise` are two
identities (3-for-3 on the test); grip/attachment/style are setups
(`Lat Pulldown` + `underhand`, `Machine Ab Crunch` + `eccentric`,
`Face Pull` + `rope`). Station-instance qualifiers — the same lift on
different hardware (`single pulley` vs `dual pulley`, `station 1` vs
`station 2` for duplicate machines) — are setups: rack-side choices;
progression, records, and charts compare per setup, identity never
splits.

Moving the boundary is cheap in both directions (split = insert + update
by setup; merge = Settings → "Your setups" merge or read-time union)
but still a decision, not a refactor.

## 2. The setup — the single context mechanism (amended 2026-12-12, owner decision)

Why tags were chosen originally (owner, 2026-12-12): *"We went with
tagging originally because trying to make every combination of every
exercise (standing, sitting? ez bar grip, rope grip? cable, barbell,
machine? etc etc) is impossible."* The setup model keeps that freedom
without tag-axis machinery.

A **setup** is the unit of memory: a movement plus a short free label
(at most 48 characters, `MAX_SETUP_LABEL_LENGTH` / `normalizeSetupLabel`
in `shared/utils/setupLabel.ts`; `null` = the plain setup) plus a **load
basis**, `'total'` or `'per-side'` (`LoadBasis`). It is named once at
the rack and picked from the lifter's own list (`deriveSetupList` in
`services/setupPlan.ts`) after that.

- **Storage (no data backfill):** `logged_exercises.setup_label text`
  and `logged_exercises.load_basis text`, both nullable (migration
  `20270502000000_setup_model.sql`, no CHECK constraints — vocabulary
  stays in TypeScript). Existing rows keep both columns `NULL`; no
  backfill writes into history. A row with no stored label or basis is
  a legacy row: its label derives from its old `tags` and its basis from
  `SIDES_TAGS` (`per-side`, `per-arm`, `per-leg`) at the moment of
  reading through `rowSetupLabel` and `rowLoadBasis` in
  `services/setupPlan.ts` (backed by `legacySetupFromTags` and
  `legacyBasisFromTags` in `services/loadBasis.ts`). New rows write
  `tags: []`. The `tags` column stays as raw history and is never
  written with content again. `logged_exercises.load_unit text`
  (migration `20270503000000_equipment_unit.sql`) is the third nullable
  column, under the unit law below;
   `logged_exercises.each_side boolean` (migration `20270503000001_each_side.sql`)
   is the fourth, under the sides law below.
- **Defaults at session start (`resolveDefaultSetup` in
  `services/setupPlan.ts`):**
  1. the program slot's pinned setup (`ProgramSlotOverride.setupLabel`,
     where `null` pins the plain setup), else
  2. the movement's most recent setup from history, else
  3. the slot's authored label (`SplitSlot.setupLabel`), else
  4. plain (`null`).

  Load basis follows the chosen setup's most recent row before the
  default (`defaultLoadBasis` in `services/loadBasis.ts`: `total` for
  every lift — barbell, dumbbell, single-implement, any modality — by
  the owner's decision of 2026-12-14 (d23), because an automatic
  `per-side` default on dumbbell lifts let a lifter type the carried
  weight and read it doubled; barbells are locked to `total` via
  `isLoadBasisLocked`). The other basis — stored `'per-side'`, read
  **per hand** on screen — is chosen per setup in the Floor's setup
  sheet and kept by that setup's rows from then on; stored rows do not
  change. A station hydrates at once
  (`hydrateFromSplit`) and is corrected when late history arrives if the
  lifter has not touched it (`reconcileUntouchedSetups` in
  `stores/workoutStore.ts`).
- **The unit law (2026-12-22, owner decision: each setup carries the unit
  printed on the equipment):** `logged_exercises.load_unit text`,
  nullable (migration `20270503000000_equipment_unit.sql`: no CHECK
  constraint, no grants change, no backfill), holds `'lb'` or `'kg'`
  (`WeightUnit`) - the unit the lifter typed in for that lift.
  **The unit belongs to the setup.** It is read through `rowLoadUnit`
  (the stored value or null; nothing is derived from tags and nothing
  is read from the catalog), and a setup's unit is the unit of its most
  recent row (`SetupSummary.unit`, set in `deriveSetupList` exactly
  where its basis is). **It defaults to the lifter's.** A setup with no
  unit - every setup, until a lifter chooses one on the station - reads
  in `users.weight_unit` through `resolveStationUnit(setup.unit,
  lifterUnit)` in `services/setupPlan.ts`, so a lifter whose equipment
  speaks the lifter's unit sees nothing new. **History is read in each
  row's own unit.** The station resolves its unit once, from the setup
  summaries the setup sheet lists, and every figure and step of that
  station converts through it: the step (`weightStep(stationUnit)`), Last
  time, Today and the Next time line, and the typed figure crossing into
  storage (`fromDisplayWeight(typed, stationUnit)`). The plan itself
  (`derivePlan`) keeps working in kilograms and total load, and no set
  weight is ever rewritten. **Sums are the lifter's.** Volume, records,
  Analytics and the estimated one-rep max stay in the lifter's unit, as
  before. Every new row writes its resolved unit explicitly, never null:
  the one the lifter chose on the station (`DraftExercise.loadUnit`),
  else the station's - that is how the next session knows the setup's
  unit.
- **The sides law (2026-12-22, owner decision: "do whatever just make
  sure its done"):** a second independent fact per setup - **a rep is
  done on each side.** The owner's example: Bulgarian Split Squats
  holding a 30 lb dumbbell - a rep is 30 x 2 (two hands) x 2 (two legs) =
  120 lb, or 30 x 1 (one hand) x 2 = 60 lb. The load basis alone cannot
  say it: it doubles the hands once, and the legs' factor did not exist.
  `logged_exercises.each_side boolean`, nullable (migration
  `20270503000001_each_side.sql`: no CHECK constraint, no grants change,
  no backfill, reversal is dropping one column), holds the fact.
  **The default is the lift's.** `defaultEachSide` in
  `services/loadBasis.ts` is true when the catalog family ends in
  `-unilateral` OR the slug contains `one-arm`, `single-arm`, `one-leg`
  or `single-leg` (`EACH_SIDE_SLUG_FRAGMENTS` - the hundreds of imported
  unilateral lifts carry a generic family and say it only in the slug);
  else false. The catalog is read as it is and never written to. A row's
  value is its stored `each_side`, else the default (`rowEachSide`); a
  setup's value is its most recent row's stored value
  (`SetupSummary.eachSide`, null when none), else the default
  (`resolveEachSide(setupValue, exercise)`). **Strength keeps the held
  load.** The estimated one-rep max, records and the plan compare on
  `totalLoadKg(weight, load_basis)`, as before - nothing there reads the
  sides. **Volume counts both sides.** Every volume or tonnage figure
  (a session's live tonnage, the receipt's total, Home's "moved" figure,
  Analytics weekly volume, THE BALANCE, the muscle share, WEEKLY WORK)
  moves the load through the one helper `volumeLoadKg(weightKg, basis,
  eachSide, bodyweightEffectiveKg?)`: the held load plus the effective
  bodyweight when the lift adds bodyweight, times two when the lift is
  done on each side. **History reads by the rule.** Existing rows carry
  a null and resolve to the lift's default, so past volume of unilateral
  lifts doubles - the owner's arithmetic - and no row is rewritten. **The
  words follow the lift.** `sideWord(exercise)` says `each leg`, `each
  arm` or `each side`; the logger's caption (`loggerBasisCaption`) on an
  each-side station reads `30 lb per hand, each leg, 120 lb a rep` or
  `60 lb, each leg, 120 lb a rep` (the last figure is the volume load of
  one rep, converted to the lifter's unit by run 18's second figure when
  the units differ), and the station copy's caption gains the word after
  `per hand` or `total` (`lb per hand, each leg`). A lift that is not
  each-side prints exactly what it printed before. Every new row writes
  the station's effective value, never null. The control on the SETUP
  sheet is run 20b; until then the draft carries `eachSide: null` and the
  station resolves it.
- **Switching setup mid-session:** with zero sets logged,
  `setDraftExerciseSetup` changes the station in place; with one or more
  sets logged, `insertSetupBlockAfter` starts a new station block
  directly below, and the first block keeps its sets.
- **Figures and rows:** the logger figure (`TheLogger.tsx`) prints
  digits only with the load basis as a small caption below (`lb`,
  `lb per hand`, `kg`, `kg per hand`). A figure never truncates and
  never yields space. A setup name prints on a second, wrapping line
  under the movement name (`RegisterLine` `sublabel`), never inline
  before it.
- **Deleted machinery (2026-12-12):** `TAG_AXES`,
  `TAG_VOCABULARY_SEED`, `TagChips`, the bar law, the `s` weight suffix,
  `useLastUsedTags`, `findLastTagsByExerciseNames`, `useTopSetsByName`,
  `deriveProgression`, and the `+5 EARNED` ceiling rule are deleted.

## 3. The per-setup plan and rename/merge (amended 2026-12-12, owner decision)

This section replaces the 2026-10 tag promotion rule (which completed
its job when `setup_label` and `load_basis` were promoted on 2026-12-12
by owner decision). Adding any future schema table or column still
requires owner sign-off (`CLAUDE.md` invariant 4).

- **One plan derivation (`derivePlan` in `services/setupPlan.ts`):**
  every session of the setup (`setupKey(exerciseName, setupLabel)`) is
  replayed oldest-first across `REP_LADDER` (`4–6`, `6–8`, `8–10`,
  `10–12`, `12–15`, `15–20` in `services/progressionEngine.ts`):
  - **`+` (`light`)** climbs the rep range one rung. A weight serves
    two climbs (`MAX_CLIMBS_PER_WEIGHT = 2`): the third `+` (or `+` at
    the top rung) adds one weight step (`stepInTotalKg`) and returns to
    the origin rung.
  - **`✓` (`right`)** holds weight and rung.
  - **`−` (`heavy`)** drops one rung; at the origin rung, it drops one
    weight step.
  - **Skipped / unrated verdict (`null`)** updates the weight if the
    lifter changed it and holds the rung (`holding`).
  - **Manual weight change** (at least half a weight step from the
    replayed weight) updates to the lifted weight and resets the climb
    count to `0`.
  - **Deload week (`applyDeloadToPlan`)** shows and arms the origin
    range's low end (and on a third `+` at the last instance during
    deload, holds weight and returns to origin).
  - **Live verdict preview:** `derivePlanWithCurrentBlock` replays
    history plus the current block so the Floor prints `NEXT TIME …`.
- **The progression copy law (2026-12-12, owner decision):** every
  progression statement names its axis — `REPS` or `WEIGHT` — and for
  `WEIGHT` its unit (`LB` or `KG`). The word `EARNED` is retired. A bare
  `UP`, `DOWN`, `+5`, or `-5` with no noun is banned. All station copy
  comes from `buildStationCopy` (`services/setupPlan.ts`): the Floor
  renders `Setup: <label> ›` (or `Add a setup ›`), side-by-side Last time
  and Today columns in plain words (`300 × 10` with verdict and recency
  or `No history yet`, beside `300 × 10–12` and the plain-word reason
  such as `Reps climb from 10`), and after a verdict `Next time …`.
- **Per-setup records, charts, and history depth:** records
  (`deriveSetupRecords`), personal bests (`derivePersonalBests`), the PR
  timeline (`derivePrTimeline`), the prior record (`derivePriorTopSets`),
  the receipt (`deriveReceiptBlock`), the number to beat, and every
  chart (`services/chartData.ts`) partition per setup and compare total
  load (`totalLoadKg` in `services/loadBasis.ts`). History cache depth
  is 200 sessions (`HISTORY_LIMIT = 200` in
  `hooks/queries/useWorkouts.ts`).
- **Rename and merge (`Your setups` in `app/settings.tsx`):** the one
  owner-sanctioned carve-out (2026-12-12) to "history is immutable"
  (`CLAUDE.md` invariant 6). Renaming or merging a setup calls
  `WorkoutService.relabelSetup` → `WorkoutRepository.relabelSetup`,
  which rewrites `logged_exercises.setup_label` only, by row id
  (`selectRelabelRowIds`), at the owner's explicit action. Relabeling
  into the plain setup writes `''` (never `NULL`) so legacy `tags` never
  resurface on read.
  **The restore behind UNDO (2026-12-12, owner decision — setup
  continuity):** the same carve-out blesses writing `setup_label` BACK by
  row id (`WorkoutRepository.restoreSetupLabels`) for only the rows a
  relabel changed, each to the label it resolved to before the change
  (plain as `''`, never `NULL`) — an undo after a merge moves only the
  rows that were moved, never the rows that already belonged to the
  target. The tracked relabel (`relabelSetupTracked`) returns that
  per-row snapshot and counts every matching row all time, past the
  database's 1,000-row page cap.
  **Load basis (2026-12-14, owner request — d22):** the same carve-out
  blesses re-reading one setup's whole history in the other basis
  (`WorkoutService.changeSetupLoadBasisTracked` →
  `WorkoutRepository.changeSetupLoadBasisTracked`), modelled on the
  relabel: only the lifter's OWN rows whose stored basis is `per-side`,
  by row id, chunked. `read-as-total` writes `load_basis = 'total'` and
  leaves the sets; `halve-numbers` keeps the basis and halves every
  logged set's weight by set id (a bodyweight set is skipped and
  counted). Rows on `total` are never touched. The report carries every
  previous value (`changedRows`, `changedSets`) and UNDO writes them
  back by id (`restoreSetupLoadBasis`). Figures stay computed at read —
  PRs, bests, volume and the plan follow the rows with no migration.
  On screen the stored `'per-side'` basis is called **per hand** (never
  "per side", which reads as the working leg on a unilateral lift); the
  other basis is **total**.

## 3.5 Session-time substitution (the swap)

Swapping a slot's exercise at session time — machine occupied, gym lacks
the equipment, dislike — is a FIRST-CLASS flow, satisfied without the
deleted alternatives graph:

- **Movement families are display-only metadata** (`family?` on
  `data.ts` entries — the historical 20 family slugs, reborn as catalog
  display data). Families never affect identity, history, or
  progression.
- **The swap is ephemeral**: `swapDraftExercise` replaces the draft
  exercise's identity in place (position, Rx label, and logged set rows
  survive; `authoredLabel` clears and setup + load basis re-resolve for
  the new movement via `resolveDefaultSetup`). The program in
  `splits.ts` never changes.
- **No alternatives graph, no eligibility engine** — the inline
  expansion (`AlternativesExpansion`) lists same-family catalog entries
  grouped by modality beneath the tapped row — the row itself is the
  control, no modal sheet, no per-row swap labels; the empty state (single-entry
  families, custom exercises) points at Remove + Add, which can bring
  in anything, including a typed custom exercise.
- **Standing overrides are BUILT (promoted by owner decision,
  2026-10-17; setup pins added 2026-12-12):** `programOverrideStore`
  holds per-slot overrides (`ProgramSlotOverride` in
  `shared/types/program.ts`, keyed by `liveSlotKey`) persisted
  client-side: substitutions (`slug`, `name`), Rx edits (`sets`,
  `reps`), setup pins (`setupLabel`: non-empty string pins that setup,
  `null` pins the plain setup, absent leaves the authored setup
  standing — edited via the Program bench's `SetupPinSheet`), and
  removals. Applied everywhere slots resolve (program display,
  split-selection preview, session hydration) via `resolveLiveSlots`. A
  swap keeps the slot's programmed Rx and position, drops the old
  identity's setup unless the override carries its own, and resets with
  one tap. The authored program in `splits.ts` remains the asset —
  overrides are standing substitutions and pins, never edits to the
  authored split.

## 4. The program's relationship to identity

`splits.ts` references identities by `ExerciseKey` (a slug union) and
carries an optional authored setup label (`SplitSlot.setupLabel`, used
on first use before history takes over; absent = plain setup), while
**persistence joins by NAME** — `data.ts`'s display entry and the seeded
`exercises` row must agree on the exact name string. Adding a split
exercise means, in one change: the `ExerciseKey` union + slot in
`splits.ts`, the display entry in `data.ts`, and (for system identities)
the seed INSERT in the greenslate migration. Browsable extras
(`data.ts` only) get their `exercises` row lazily on first log
(find-or-create in `WorkoutRepository.resolveExerciseId`).

## 5. Training together - the partner law (2026-12-22, owner decision)

Owner's words: "we can view each others numbers and ratings and log each
others numbers and ratings. All the other user has to do is start session
and end session themselves." And: "i need to be able to log my numbers AND
hers though, thats the thing. we're doing the same exercises." The model
is `.dsh-runs/TRAIN-TOGETHER-DESIGN.md`'s (one station, two lifters);
this section owns the logging rules. Migration:
`20270503000002_training_together.sql`.

1. **A session runs on the server.** `sessions.ended_at` is null while
   it runs. For a lifter with a linked partner, Start Workout writes
   the session row at once (`WorkoutRepository.startSession`, the id
   generated on the phone) and the reset of the draft - after the save
   landed, after it was queued, or on a discard - ends it
   (`endSession`). The save of such a session upserts into that row and
   ignores the duplicate; a lifter without a partner has no row until
   the save, as before.
2. **Only the owner starts and ends a session.** No method and no policy
   lets the caller write `sessions` for another user (`sessions_owner`,
   unchanged). The partner reads it (`sessions_partner_read`).
3. **The partner writes only into the partner's RUNNING session, and
   nowhere else.** Every partner policy
   (`logged_exercises_partner_*`, `logged_sets_partner_*`) is bound to
   `sessions.ended_at is null` through the caller's own
   `training_partners` row. A write against an ended session fails at
   the database and the client reports it - it is never dropped.
   Offline, a partner's set is queued like a save and retried in order
   (`sessionSaveQueue`, `WorkoutService.logSetForPartner`).
4. **Every row carries who typed it.** `logged_exercises.logged_by` is
   the partner's id when the partner typed the row, null for the
   owner's own rows (and every row saved before the column; no
   backfill). Only rows the partner typed may be removed by the
   partner. The receipt prints `logged by <lifter>` from it (run P3).
5. **Her facts come from her.** On the partner's side of the station the
   unit, the setup's basis, the equipment's unit and each side are the
   partner's own (`users_partner_read` for the partner's unit and name,
   `WorkoutRepository.getUserFacts`; the setup's facts from the
   partner's rows, the lift's defaults where there is no history).
   Nothing of the signed-in lifter's settings enters it.
6. **Shared lifts only.** A station matches the partner's by exercise
   NAME and setup label (`WorkoutRepository.findPartnerLift`, among the
   rows the caller typed): the first set on her side creates the lift
   row with that set, a later set appends to it, a rating updates it.
