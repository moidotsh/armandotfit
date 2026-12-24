-- 20270503000007_sessions_partner_read_fix.sql
-- THE PARTNER COULD NEVER READ A SESSION (found live, 2026-12-23 20:18).
--
-- WHY: `sessions_partner_read` (20270401000000_training_partners.sql) reads
--   EXISTS (SELECT 1 FROM public.training_partners tp
--          WHERE tp.partner_id = user_id AND tp.user_id = auth.uid())
-- and the unqualified `user_id` resolves to the INNER table (training_partners
-- has a user_id column), so the test is `tp.partner_id = tp.user_id`, which is
-- never true. The partner read of a running session answered nothing on every
-- phone ("has not started yet" for both lifters, then "not started" on the
-- status screen), while the other three partner-read policies qualify
-- `s.user_id` and work. Verified by the coordinator as the authenticated role
-- with the owner's claims: zero partner sessions visible.
--
-- The fix: the same policy with `sessions.user_id` qualified. Nothing else
-- changes: additive scope (a lifter with no partner sees exactly what
-- sessions_owner already showed), no grants change, no backfill.

DROP POLICY IF EXISTS sessions_partner_read ON public.sessions;

CREATE POLICY sessions_partner_read ON public.sessions
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.training_partners tp
      WHERE tp.user_id = auth.uid() AND tp.partner_id = sessions.user_id
    )
  );
