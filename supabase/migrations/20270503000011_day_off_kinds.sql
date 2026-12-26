-- 20270503000011_day_off_kinds.sql
-- THE KINDS OF A DAY OFF - sick, gym closed, unplanned rest.
--
-- WHY: Owner-sanctioned on 2026-12-26. "great but for the purposes of
-- tracking sick vs closed, please add an option and migration to handle
-- it to differentiate so we can see some year-end analytics (how many
-- times sick, how many unplanned rests -- which are different from gym
-- being closed)"
--
-- users.sick_days (20261006000000) is a date[] with no room for WHY a
-- day was marked. days_off carries each declared day off with its kind:
-- a jsonb array of {"date":"YYYY-MM-DD","kind":"sick"|"closed"|"unplanned"}
-- The vocabulary lives in TS (DayOffKind in shared/types/profile.ts, the
-- greenslate law) - no CHECK. Backfill: every existing sick_days date
-- becomes a 'sick' mark. sick_days stays as the legacy mirror the client
-- keeps in step (old bundles read it; the streak reads it) - days_off is
-- the source. No policy change (RLS is per table), no grants change (a
-- column on an already-granted table). Reversing: alter table
-- public.users drop column days_off (sick_days remains complete for the
-- kinds that existed before this column).

alter table public.users
  add column if not exists days_off jsonb not null default '[]'::jsonb;

update public.users u
set days_off = coalesce(
  (
    select jsonb_agg(
      jsonb_build_object('date', d::text, 'kind', 'sick')
      order by d
    )
    from unnest(u.sick_days) as d
  ),
  '[]'::jsonb
)
where cardinality(u.sick_days) > 0
  and u.days_off = '[]'::jsonb;

comment on column public.users.days_off is
  'Declared days off with their kind: jsonb array of {"date":"YYYY-MM-DD","kind":"sick"|"closed"|"unplanned"} (DayOffKind in TS). sick_days mirrors the dates for old bundles; days_off is the source.';
