-- 20270503000009_program_tuning.sql
-- TUNING IN THE APP - a lift's range and cap, tuned per lifter (Q43).
--
-- WHY: Owner-sanctioned on 2026-12-24. "Tune a lift's range and cap in
-- the app. Today the Rx and cap are code: changing a lift's band means a
-- deploy through me."
--
-- The origin and cap of a lift's ladder were code: the slot's Rx and
-- `repsCap` in splits.ts, else the catalog band. Each users row now
-- carries `program_tuning`, a map from edition to "<day>-<position>" to
-- { origin, cap } (rung labels as the ladder prints them, e.g. '8–10').
-- The plan reads origin = the tuning, else the slot's Rx, else the
-- band's; cap = the tuning, else the slot's repsCap, else the band's.
-- A tuned station prints a red mark beside its range row (red is live:
-- it is a change); `Reset to catalog` deletes the entry. Tina's tuning
-- is her own row, never shared.
--
-- Nullable, no backfill (rows before the column tune nothing), no policy
-- change (users is already own-row under RLS plus users_partner_read for
-- the linked partner's side of the station), no grants change, no CHECK
-- (the vocabulary lives in TS: REP_LADDER labels). Reversing: alter
-- table public.users drop column program_tuning.

alter table public.users add column if not exists program_tuning jsonb;

comment on column public.users.program_tuning is
  'Per-lifter range and cap tuning: { "<edition>": { "<day>-<position>": { "origin": "8–10", "cap": "12–15" } } }, rung labels as the ladder prints them. Wins over the slot Rx / repsCap and the catalog band. Null tunes nothing.';
