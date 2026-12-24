-- 20270503000008_logged_range.sql
-- THE RANGE THE STATION PRINTED - a logged exercise remembers its own
-- Today range, so the next session can say when the range moved (Q33).
--
-- WHY: Owner-sanctioned on 2026-12-24. "somtimes im doing 130lbs for
-- 10-12, and then i come back and its 130lb for 8-10. how/why does
-- that happen?"
--
-- The printed range is a rung moved only by the rating glyph; logged
-- reps never move it. The silent flip happens when the origin (the
-- slot's programmed Rx) or the resolved setup changes between two
-- sessions: the range moves with reason `holding` and no marker, so
-- nothing on the station says why. Each logged_exercises row now
-- carries the range its station printed that session (rangeLabel of
-- today's range, e.g. '10–12'); the plan compares it with the range
-- today's origin assigns to that session and prints `Range was 8–10`
-- when they differ. The range the plan prints still follows the new
-- origin - this column is a note on the move, never an input to it.
--
-- Nullable, no backfill (rows before the column carry none and print
-- nothing), no policy change (RLS is per table), no grants change
-- (the owner's INSERT/SELECT/UPDATE policies on logged_exercises are
-- column-agnostic), no CHECK constraint (the vocabulary lives in TS:
-- the value is rangeLabel's text). Reversing: alter table
-- public.logged_exercises drop column target_range.

alter table public.logged_exercises add column if not exists target_range text;

comment on column public.logged_exercises.target_range is
  'The Today range the station printed when this row was saved (rangeLabel text, e.g. 10–12), null on rows saved before the column. A note on a range move, never an input to the plan.';
