-- 20270503000003_partner_connect.sql
-- THE PARTNER CONNECT - two additive policies so a connect can
-- complete, a stale link can be cleared, and every lifter keeps
-- exactly one partner (Q1: the connect half).
--
-- WHY: Owner-sanctioned on 2026-12-22. "the partner connect code is
-- a bad way to do it. Also i got "Partner: [object Object]"" and
-- "also only tinas (tina@moi.sh) settings displays a partner code
-- ("Your code: [the long code]") for some reason mine doesnt
-- (arman@moi.sh)".
--
-- What was wrong (verified against the source): the connect wrote
-- both rows in ONE statement - the caller's row and the partner's
-- reciprocal row - and training_partners_owner_all (WITH CHECK
-- auth.uid() = user_id) refused the second row, so the whole
-- statement failed and the owner saw "Partner: [object Object]"
-- (the client printed a PostgREST error object as a string). The
-- two deletes before it tried to remove rows where partner_id = the
-- caller, which the same policy forbids: zero rows went, and the
-- unique index on user_id then refused the re-insert. And every
-- read of training_partners was unscoped: a linked lifter sees TWO
-- rows (their own, and the partner's pointing at them, readable
-- since 20270401000000 and widened on users by 20270503000002), so
-- the single-row read failed - that is why "Your code:" printed
-- nothing for a lifter with a link row.
--
-- The fix is policies plus two-step statements (no service role, no
-- function, no trigger). The client writes the caller's own row
-- FIRST, then the partner's row in a SEPARATE statement:
--   - training_partners_reciprocal_insert (FOR INSERT TO
--     authenticated): the row is the caller's own (user_id =
--     auth.uid()), OR the caller's own row pointing at this row's
--     user_id already exists - so the reciprocal row passes once the
--     caller's row is written, and a lifter can never write a row
--     for a partnership they are not half of.
--   - training_partners_reciprocal_delete (FOR DELETE TO
--     authenticated): user_id = auth.uid() OR partner_id = auth.uid()
--     - a lifter may clear a stale row that points at them.
--
-- ADDITIVE (D2): training_partners_owner_all and
-- training_partners_partner_read stay in force; nothing a lifter can
-- do alone changes - a lifter without a link sees and writes exactly
-- what they could before. One partner each (D4) stays:
-- training_partners_user_unique is untouched.
--
-- No grants change (training_partners is granted to authenticated
-- already, 20270401000001_training_partners_grants.sql), no CHECK
-- constraint, no backfill, no rewrite of the greenslate file or of
-- 20270401000000_training_partners.sql. Reversing this migration is
-- dropping the two policies below.

-- 1) The reciprocal row: admitted only once the caller's own row
--    pointing at it exists (the client writes that row first).
create policy training_partners_reciprocal_insert on public.training_partners
  for insert to authenticated
  with check (
    user_id = auth.uid()
    or exists (
      select 1 from public.training_partners tp
      where tp.user_id = auth.uid()
        and tp.partner_id = training_partners.user_id
    )
  );

-- 2) Clearing a link: either direction, including a stale row that
--    points at the caller.
create policy training_partners_reciprocal_delete on public.training_partners
  for delete to authenticated
  using (user_id = auth.uid() or partner_id = auth.uid());
