-- 20270502000000_setup_model.sql
-- THE SETUP MODEL — per-setup memory on logged_exercises.
--
-- WHY: Owner-sanctioned on 2026-12-12 ("Setup model, start the build").
-- Rack-side context that changes load (machine, pulley, grip, attachment)
-- moves from free-form tags to two nullable columns on
-- public.logged_exercises:
--   - setup_label text: the station's short free label (NULL on legacy
--     rows means derive from tags; '' means explicitly plain after a
--     relabel; non-empty text is the setup label).
--   - load_basis text: 'total' or 'per-side' (vocabulary lives in TS as
--     LoadBasis, never a CHECK constraint — the greenslate law).
--
-- Decision D1 (no data backfill): existing rows keep both columns NULL
-- and nothing is written into history. Readers derive the setup label
-- and load basis from legacy tags through rowSetupLabel and rowLoadBasis
-- in TypeScript (one single implementation). Reversing this migration is
-- dropping two columns.
--
-- No grants change (new columns ride public.logged_exercises privileges,
-- following the 20270410000000_exercise_rating.sql precedent), no CHECK
-- constraints, and no backfill.

alter table public.logged_exercises
  add column if not exists setup_label text;

alter table public.logged_exercises
  add column if not exists load_basis text;
