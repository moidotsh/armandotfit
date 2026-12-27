-- Q47b (owner, 2026-12-26): "should we make it bidirectional" - the
-- running draft's stations, sets and verdict as ONE small snapshot on
-- the owner's running session row, rewritten as the owner logs. The
-- linked partner reads it from the running-session read (RLS already
-- admits the partner) so her own sets/rating paint live on his phone
-- before she taps Finish. The finish path is untouched: the snapshot
-- is cleared when the session ends (endSession) and the saved
-- logged_exercises rows take over.
alter table public.sessions add column if not exists live_draft jsonb;
