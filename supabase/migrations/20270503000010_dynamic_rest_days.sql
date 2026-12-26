-- 20270503000010_dynamic_rest_days.sql
-- THE DYNAMIC REST DAYS - a weekly count of rest days that move, beside
-- the static weekday cadence.
--
-- WHY: Owner-sanctioned on 2026-12-26. "for rest days, days of the week
-- should act as Static Rest Days, we also need a dynamic rest day
-- option, and then a read-only readout of how many rest days a week.
-- So if I select Monday and Thursday, and a dynamic of 1, then it reads
-- out 3 rest days/week."
--
-- users.rest_days stays the static weekday cadence (JS getDay integers).
-- dynamic_rest_days is the weekly count of rest days that move (0..7),
-- an INPUT like rest_days, never derived. The readout is the sum of the
-- two. The CHECK mirrors rest_days_valid's domain stance in the same
-- integer range. Default 0 is the truthful value for every existing
-- row (nobody had dynamic days before); no backfill, no policy change
-- (RLS is per table), no grants change (a column on an already-granted
-- table). verify-live-schema.ts pins the column. Reversing: alter table
-- public.users drop column dynamic_rest_days.

alter table public.users
  add column if not exists dynamic_rest_days integer not null default 0;

alter table public.users
  drop constraint if exists dynamic_rest_days_valid;

alter table public.users
  add constraint dynamic_rest_days_valid
  check (dynamic_rest_days >= 0 and dynamic_rest_days <= 7);

comment on column public.users.dynamic_rest_days is
  'Weekly count of dynamic (moving) rest days, 0..7; rest_days stays the static weekday cadence. Input like rest_days, never derived.';
