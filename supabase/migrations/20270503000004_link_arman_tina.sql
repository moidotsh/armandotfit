-- 20270503000004_link_arman_tina.sql
-- THE OWNER'S LINK, WRITTEN ONCE - so two lifters can train together tonight.
--
-- WHY: Owner-sanctioned on 2026-12-22, minutes before a session: "When i write
-- the code in either, i get 'No lifter found with that partner code.' ...
-- Hoping to see a fix before i start training with tina in 10mins".
-- The lookup by partner code cannot see another lifter's users row under RLS
-- (users_owner shows a lifter only their own row, users_partner_read only a
-- linked partner's), so no connect by code has ever completed on the live
-- database. The proper fix (a security-definer lookup function) is a code
-- change and a deploy; this file only writes the two link rows the connect
-- would have written, as the migration role, for the two accounts the owner
-- named: arman@moi.sh and tina@moi.sh. Each direction is written only when
-- that lifter has no link row (the unique index on user_id stands).
--
-- No schema change, no grants change, no policy. Reversing it is deleting the
-- two rows (either lifter's Disconnect does the same through the app).

insert into public.training_partners (user_id, partner_id, partner_display_name)
select a.id, b.id, coalesce(b.display_name, '')
from public.users a
join public.users b on b.id = (select id from auth.users where lower(email) = 'tina@moi.sh')
where a.id = (select id from auth.users where lower(email) = 'arman@moi.sh')
  and not exists (select 1 from public.training_partners tp where tp.user_id = a.id);

insert into public.training_partners (user_id, partner_id, partner_display_name)
select b.id, a.id, coalesce(a.display_name, '')
from public.users a
join public.users b on b.id = (select id from auth.users where lower(email) = 'tina@moi.sh')
where a.id = (select id from auth.users where lower(email) = 'arman@moi.sh')
  and not exists (select 1 from public.training_partners tp where tp.user_id = b.id);
