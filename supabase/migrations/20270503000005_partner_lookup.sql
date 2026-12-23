-- 20270503000005_partner_lookup.sql
-- THE PARTNER LOOKUP - one security-definer function so a partner code
-- finds its lifter before a link exists (Q3: the lookup half).
--
-- WHY: Owner-sanctioned on 2026-12-22. "When i write the code in
-- either, i get 'No lifter found with that partner code.'"
--
-- What was wrong (verified against the source and the live database):
-- the client looked the code up with a plain select on users where
-- partner_code = <code>. Under RLS a lifter sees only their own users
-- row (users_owner) and a linked partner's (users_partner_read,
-- 20270503000002). The lifter being looked up is by definition not
-- linked yet, so the row was invisible and the select answered
-- nothing: no connect by code has ever completed on the live
-- database. Q1 (20270503000003) fixed the writes; this fixes the read.
--
-- The fix is a function, not a policy (D3: no policy on users
-- widens). A security-definer function runs with its owner's rights,
-- so it sees past users_owner and users_partner_read, and it decides
-- itself what crosses the boundary. This one returns exactly two
-- columns - id and display_name - for the lifter whose partner_code
-- equals trim(code), at most one row (D2: a display name to whoever
-- holds the code; codes are not secrets in the cryptography sense -
-- the QR and the link carry them by design). No email, no weight
-- unit, no rest days. A code that matches nobody returns no rows.
-- search_path is pinned to public so the function body cannot be
-- steered by a schema shadow.
--
-- WHY A GRANT (the one place the no-grants rule yields): every other
-- migration in this series says "No grants change" because its
-- tables were granted already (20261001000001). A new function has
-- no grant yet, and PostgreSQL grants EXECUTE on a new function to
-- PUBLIC by default - which would let anon call it. The default is
-- the wrong one here, so the function is revoked from public and anon
-- and granted to authenticated alone: a signed-in lifter can look a
-- code up, a signed-out request cannot. The greenslate grants file is
-- the precedent for explicit role grants (20261001000001).
--
-- No table, no column, no index, no policy, no CHECK, no trigger, no
-- backfill. users.partner_code (20270401000000) is untouched. Reversing
-- this migration is dropping the function below.

create or replace function public.find_partner_by_code(code text)
returns table (id uuid, display_name text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select u.id, u.display_name
  from public.users u
  where u.partner_code = trim(code)
  limit 1;
end;
$$;

revoke all on function public.find_partner_by_code(code text) from public, anon;
grant execute on function public.find_partner_by_code(code text) to authenticated;
