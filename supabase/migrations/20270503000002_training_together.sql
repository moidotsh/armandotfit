-- 20270503000002_training_together.sql
-- TRAIN TOGETHER - a session runs on the server, and the linked
-- partner may log into it while it runs (run P1: the data half).
--
-- WHY: Owner-sanctioned on 2026-12-22. "It's annoying for both of us
-- to have to log separately. Since I'm effectively coaching her, I
-- think it is fine if she Starts a Session, I start mine, we have each
-- other as friends in the app, and we can view each others numbers and
-- ratings and log each others numbers and ratings. All the other user
-- has to do is start session and end session themselves." And: "i
-- need to be able to log my numbers AND hers though, thats the thing.
-- we're doing the same exercises."
--
-- Until now a session row was created by the first save and had no end
-- on the server: "running" existed only on the phone, so the partner
-- could read history but never log into the session that is running.
-- Two nullable columns change that:
--   - sessions.ended_at timestamptz - null while the session runs.
--     Start Workout writes the row for a lifter with a linked partner
--     and Finish writes the end; a lifter without a partner saves as
--     today (the save still creates the row, and never ends nothing).
--   - logged_exercises.logged_by uuid - who typed the row: the
--     partner's id when the partner typed it, null for the owner's own
--     rows (and on every row saved before this column). The receipt
--     prints "logged by <lifter>" from it (run P3).
--
-- THE PARTNER LAW (policies, ADDITIVE - the greenslate owner policies
-- stay in force and keep every owner write exactly as it was). "A
-- linked partner" in every one of them means: the caller's own
-- training_partners row points at the session's owner
-- (tp.user_id = auth.uid() and tp.partner_id = sessions.user_id).
-- The partner writes ONLY into the partner's RUNNING session
-- (sessions.ended_at is null) and NOWHERE else:
--   - logged_exercises_partner_insert: the session is the partner's
--     and running, and logged_by is the caller (who typed it).
--   - logged_exercises_partner_update: the lift's session is the
--     partner's and running (a rating or a setup fact follows a set).
--   - logged_exercises_partner_delete: as the update, and only rows
--     the caller typed (logged_by = auth.uid()).
--   - logged_sets_partner_insert / logged_sets_partner_update: the
--     parent lift's session is the partner's and running.
--   - logged_sets_partner_delete: as the update, and only sets under a
--     lift the caller typed (the parent lift's logged_by = auth.uid()).
--   - users_partner_read: the partner's own row (unit and name) so the
--     partner's side of the station takes HER facts, never the signed-
--     in lifter's.
-- Nothing new on sessions: only the owner starts and ends a session
-- (sessions_owner, FOR ALL, unchanged); sessions_partner_read already
-- lets the partner read it. A write against an ended session fails at
-- the database and the client reports it - it is never dropped.
--
-- No grants change: sessions, logged_exercises, logged_sets and users
-- are granted to authenticated already (20261001000001_grants.sql,
-- 20270401000001_training_partners_grants.sql); the new columns ride
-- their tables' privileges. No CHECK constraint (vocabulary lives in
-- TS, the greenslate law), no backfill (existing rows read NULL and
-- nothing in history is rewritten), no rewrite of the greenslate file.
-- Reversing this migration is dropping the two columns and the seven
-- policies below.

alter table public.sessions
  add column if not exists ended_at timestamptz;

alter table public.logged_exercises
  add column if not exists logged_by uuid references public.users(id) on delete set null;

-- The partner may add a lift to the partner's running session, typing
-- it under the partner's own id.
create policy logged_exercises_partner_insert on public.logged_exercises
  for insert to authenticated
  with check (
    logged_by = auth.uid()
    and exists (
      select 1 from public.sessions s
      join public.training_partners tp on tp.partner_id = s.user_id
      where s.id = logged_exercises.session_id
        and tp.user_id = auth.uid()
        and s.ended_at is null
    )
  );

-- The partner may edit a lift (rating, note, setup facts) while the
-- session runs.
create policy logged_exercises_partner_update on public.logged_exercises
  for update to authenticated
  using (
    exists (
      select 1 from public.sessions s
      join public.training_partners tp on tp.partner_id = s.user_id
      where s.id = logged_exercises.session_id
        and tp.user_id = auth.uid()
        and s.ended_at is null
    )
  );

-- The partner may remove only the lifts the partner typed.
create policy logged_exercises_partner_delete on public.logged_exercises
  for delete to authenticated
  using (
    logged_by = auth.uid()
    and exists (
      select 1 from public.sessions s
      join public.training_partners tp on tp.partner_id = s.user_id
      where s.id = logged_exercises.session_id
        and tp.user_id = auth.uid()
        and s.ended_at is null
    )
  );

-- Sets: the partner may add and edit sets under a lift of the
-- partner's running session, and remove only sets under a lift the
-- partner typed.
create policy logged_sets_partner_insert on public.logged_sets
  for insert to authenticated
  with check (
    exists (
      select 1 from public.logged_exercises le
      join public.sessions s on s.id = le.session_id
      join public.training_partners tp on tp.partner_id = s.user_id
      where le.id = logged_sets.logged_exercise_id
        and tp.user_id = auth.uid()
        and s.ended_at is null
    )
  );

create policy logged_sets_partner_update on public.logged_sets
  for update to authenticated
  using (
    exists (
      select 1 from public.logged_exercises le
      join public.sessions s on s.id = le.session_id
      join public.training_partners tp on tp.partner_id = s.user_id
      where le.id = logged_sets.logged_exercise_id
        and tp.user_id = auth.uid()
        and s.ended_at is null
    )
  );

create policy logged_sets_partner_delete on public.logged_sets
  for delete to authenticated
  using (
    exists (
      select 1 from public.logged_exercises le
      join public.sessions s on s.id = le.session_id
      join public.training_partners tp on tp.partner_id = s.user_id
      where le.id = logged_sets.logged_exercise_id
        and le.logged_by = auth.uid()
        and tp.user_id = auth.uid()
        and s.ended_at is null
    )
  );

-- The partner's own row (display name, weight unit) for the partner's
-- side of the station.
create policy users_partner_read on public.users
  for select to authenticated
  using (
    exists (
      select 1 from public.training_partners tp
      where tp.user_id = auth.uid() and tp.partner_id = users.id
    )
  );
