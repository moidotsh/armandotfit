-- 20270503000013_program_preference.sql
-- THE LIVE PROGRAMME CHOICE TRAVELS WITH THE ACCOUNT.
--
-- WHY: Owner-sanctioned on 2026-12-27, from the review. "the live
-- programme choice lives in device-local storage (stores/
-- splitPreferenceStore.ts, persisted under armandotfit:split-preference),
-- so a new phone or a cleared browser opens on the default edition, not
-- the one he runs." He decided: "fix this". The plan he approved: a
-- nullable users.program_preference jsonb holding the live programme
-- choice, written whenever it changes, read at sign-in to seed a fresh
-- device.
--
-- The stored value is the three keys of the device store that name the
-- programme the lifter runs: liveProgram, splitType and edition (the
-- session window and the swap scope stay per device and never travel).
-- A fresh device opens on the programme the account runs; a device that
-- already has a choice keeps it and teaches the account once.
--
-- Nullable, no backfill (rows before the column carry nothing: the
-- device keeps its own), no policy change (users is already own-row
-- under RLS), no grants change, no CHECK (the vocabulary lives in TS:
-- shared/types/program.ts). The owner applies this by hand in the
-- Supabase dashboard before the deploy. Reversing: alter table
-- public.users drop column program_preference.

alter table public.users add column if not exists program_preference jsonb;

comment on column public.users.program_preference is
  'The live programme choice, the three device keys that name it: { "liveProgram": { "kind": "edition", "split": "oneADay" }, "splitType": "oneADay", "edition": "upper" }. Written whenever it changes and read at sign-in to seed a fresh device. Null: the device keeps its own.';
