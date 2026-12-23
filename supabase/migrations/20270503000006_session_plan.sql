-- 20270503000006_session_plan.sql
-- THE SESSION PLAN - a running session publishes its planned stations
-- (Q15, the partner's plan and the same-day check).
--
-- WHY: Owner-sanctioned on 2026-12-23. "Do my partners day is a good and
-- important addition for when the days don't match though. So do build it
-- with a check to see if they are doing the same day" "don't make it
-- invisible if they are the same day, just maybe show that you're already
-- doing the same day so nothing to activate"
--
-- The check needs both plans. Mine is on the phone; the partner's is on
-- the partner's running session row. So a running session carries its
-- plan: sessions.plan, jsonb, written by its owner alone (the owner
-- UPDATE policy admits it; the partner read policy 20270503000002
-- already reads the whole row). Shape:
--   [{ "position": 1, "exerciseName": "Lat Pulldown",
--      "setupLabel": "underhand, lat bar, dual pulley" }]
-- The plan is a claim about what the lifter intends, not history - it
-- is rewritten after a swap. Logged sets stay the only fact (invariant:
-- computed, never stored - this is intent the lifter typed, not a
-- derived value).
--
-- Nullable, no backfill, no policy change, no grants change: the
-- sessions_owner UPDATE policy (20261001000000) already admits the
-- owner on every column, and the partner SELECT policy already reads
-- the row. Reversing: alter table public.sessions drop column plan.

alter table public.sessions add column if not exists plan jsonb;

comment on column public.sessions.plan is
  'The planned stations of a running session, written by its owner: '
  || '[{ "position": 1, "exerciseName": "Lat Pulldown", '
  || '"setupLabel": "underhand, lat bar, dual pulley" }]';
