// utils/supabase/repositories/PartnerRepository.ts
//
// THE TRAINING PARTNER REPOSITORY - the eighth table's data layer.
// Connect by partner code (mutual), disconnect, and read-through for
// the partner's recent sessions (the couple page's live section).
//
// THE CONNECT (Q1, 2026-12-22): the two rows of a link are written in
// TWO statements, the caller's own row first and the partner's
// reciprocal row second, so the reciprocal policy
// (training_partners_reciprocal_insert, 20270503000003) sees the
// caller's row when it checks the second. Every step is checked and a
// refused one returns the database's message in words. Every read of
// training_partners is scoped to the caller's own row: a linked
// lifter sees two rows (their own and the partner's pointing at them),
// so an unscoped single-row read fails. The signed-in id comes from
// the session (supabase.auth.getUser), never from the client.
//
// THE LOOKUP (Q3, 2026-12-22): findByPartnerCode calls the
// security-definer function find_partner_by_code (20270503000005)
// through supabase.rpc, the one read of another lifter's identity
// before a link exists. Every other read of users stays under RLS.

import { supabase } from '../client';
import { ok, err, RepositoryErrorCode, type RepositoryResult } from './types';
import { logger } from '../../logger';

export interface TrainingPartner {
  partnerId: string;
  partnerDisplayName: string;
  connectedAt: string;
}

export interface PartnerSessionSummary {
  sessionId: string;
  startedAt: string;
  splitDay: number | null;
  exerciseCount: number;
  totalSets: number;
  tonnageKg: number;
}

/** A message in words for any error shape. A PostgREST error is a
 *  plain object (message, hint, code, error_description), an Error
 *  carries its message: read those, never String(e) - which prints
 *  "[object Object]". */
function errorMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  if (e && typeof e === 'object') {
    const o = e as Record<string, unknown>;
    for (const key of ['message', 'hint', 'code', 'error_description']) {
      const v = o[key];
      if (typeof v === 'string' && v.trim()) return v;
    }
  }
  if (typeof e === 'string' && e.trim()) return e;
  return 'Something went wrong';
}

function fail(op: string, e: unknown): RepositoryResult<never> {
  const message = errorMessage(e);
  logger.warn('general', `PartnerRepository.${op}: ${message}`);
  return err(`Partner: ${message}`, RepositoryErrorCode.UNKNOWN);
}

/** The signed-in lifter's id from the session, or null. */
async function signedInId(): Promise<string | null> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user.id;
}

/** One row of find_partner_by_code: id and display name, nothing else. */
interface PartnerLookupRow {
  id: string;
  display_name: string | null;
}

/** Look up a user by their partner code (Q3, 2026-12-22): the
 *  security-definer function find_partner_by_code
 *  (20270503000005) reads past users_owner - the lifter being looked
 *  up is not linked yet, so a plain select on users cannot see them
 *  and no connect by code ever completed. The function returns at
 *  most one row (id, display_name); no rows is NOT_FOUND. */
export async function findByPartnerCode(
  code: string,
): Promise<RepositoryResult<{ id: string; displayName: string }>> {
  try {
    const { data, error } = await supabase.rpc('find_partner_by_code', {
      code: code.trim(),
    });
    if (error) throw error;
    const row = ((data as PartnerLookupRow[] | null) ?? [])[0];
    if (!row) {
      return err('No lifter found with that partner code', RepositoryErrorCode.NOT_FOUND);
    }
    return ok({ id: row.id, displayName: row.display_name ?? '' });
  } catch (e) {
    return fail('findByPartnerCode', e);
  }
}

/** Connect to a partner - writes both directions (mutual), the
 *  caller's row first so the reciprocal policy admits the partner's. */
export async function connectPartner(
  partnerCode: string,
): Promise<RepositoryResult<TrainingPartner>> {
  try {
    // (a) the lookup
    const lookup = await findByPartnerCode(partnerCode);
    if (!lookup.success) return lookup;
    const partner = lookup.data;

    // (b) the signed-in id (from the session), and the lifter's own row
    const meId = await signedInId();
    if (!meId) return err('Not signed in', RepositoryErrorCode.UNAUTHORIZED);
    if (meId === partner.id) {
      return err('That is your own partner code', RepositoryErrorCode.VALIDATION_ERROR);
    }
    const { data: me, error: meErr } = await supabase
      .from('users')
      .select('id, display_name')
      .eq('id', meId)
      .maybeSingle();
    if (meErr) return fail('connectPartner', meErr);
    if (!me) return err('Not signed in', RepositoryErrorCode.UNAUTHORIZED);

    // (c) clear both directions: my row, and any stale row pointing at
    //     me (training_partners_reciprocal_delete admits both).
    const { error: ownDelErr } = await supabase
      .from('training_partners')
      .delete()
      .eq('user_id', meId);
    if (ownDelErr) return fail('connectPartner', ownDelErr);
    const { error: staleDelErr } = await supabase
      .from('training_partners')
      .delete()
      .eq('partner_id', meId);
    if (staleDelErr) return fail('connectPartner', staleDelErr);

    // (d) MY row first
    const { error: ownInsErr } = await supabase.from('training_partners').insert({
      user_id: meId,
      partner_id: partner.id,
      partner_display_name: partner.displayName,
    });
    if (ownInsErr) return fail('connectPartner', ownInsErr);

    // (e) the partner's row second - a separate statement, admitted by
    //     training_partners_reciprocal_insert because (d) exists now.
    const { error: recipInsErr } = await supabase.from('training_partners').insert({
      user_id: partner.id,
      partner_id: meId,
      partner_display_name: me.display_name ?? '',
    });
    if (recipInsErr) return fail('connectPartner', recipInsErr);

    // (f) the partner
    return ok({
      partnerId: partner.id,
      partnerDisplayName: partner.displayName,
      connectedAt: new Date().toISOString(),
    });
  } catch (e) {
    return fail('connectPartner', e);
  }
}

/** Disconnect - removes both directions (one delete; either
 *  direction is admitted by training_partners_reciprocal_delete). */
export async function disconnectPartner(): Promise<RepositoryResult<null>> {
  try {
    const meId = await signedInId();
    if (!meId) return err('Not signed in', RepositoryErrorCode.UNAUTHORIZED);

    const { error } = await supabase
      .from('training_partners')
      .delete()
      .or(`user_id.eq.${meId},partner_id.eq.${meId}`);
    if (error) return fail('disconnectPartner', error);
    return ok(null);
  } catch (e) {
    return fail('disconnectPartner', e);
  }
}

/** Get the current partner (if connected): the CALLER's own row. */
export async function getPartner(): Promise<RepositoryResult<TrainingPartner | null>> {
  try {
    const meId = await signedInId();
    if (!meId) return err('Not signed in', RepositoryErrorCode.UNAUTHORIZED);

    const { data, error } = await supabase
      .from('training_partners')
      .select('partner_id, partner_display_name, created_at')
      .eq('user_id', meId)
      .maybeSingle();
    if (error) return fail('getPartner', error);
    if (!data) return ok(null);
    return ok({
      partnerId: data.partner_id,
      partnerDisplayName: data.partner_display_name,
      connectedAt: data.created_at,
    });
  } catch (e) {
    return fail('getPartner', e);
  }
}

/** Get the signed-in user's own partner code: their own users row,
 *  exactly one (id = the signed-in id). */
export async function getMyPartnerCode(): Promise<RepositoryResult<string>> {
  try {
    const meId = await signedInId();
    if (!meId) return err('Not signed in', RepositoryErrorCode.UNAUTHORIZED);

    const { data, error } = await supabase
      .from('users')
      .select('partner_code')
      .eq('id', meId)
      .maybeSingle();
    if (error) return fail('getMyPartnerCode', error);
    return ok(data?.partner_code ?? '');
  } catch (e) {
    return fail('getMyPartnerCode', e);
  }
}

/** The partner's recent sessions (read-through via RLS): the partner
 *  id is read from the caller's own row. */
export async function getPartnerRecentSessions(
  limit = 5,
): Promise<RepositoryResult<PartnerSessionSummary[]>> {
  try {
    const meId = await signedInId();
    if (!meId) return err('Not signed in', RepositoryErrorCode.UNAUTHORIZED);

    const { data: partner, error: pErr } = await supabase
      .from('training_partners')
      .select('partner_id')
      .eq('user_id', meId)
      .maybeSingle();
    if (pErr) return fail('getPartnerRecentSessions', pErr);
    if (!partner) return ok([]);

    const { data, error } = await supabase
      .from('sessions')
      .select(
        `
        id,
        started_at,
        split_day,
        logged_exercises (
          id,
          logged_sets (weight, reps)
        )
      `,
      )
      .eq('user_id', partner.partner_id)
      .order('started_at', { ascending: false })
      .limit(limit);

    if (error) return fail('getPartnerRecentSessions', error);

    const summaries: PartnerSessionSummary[] = (data ?? []).map(
      (s: Record<string, unknown>) => {
        const exercises = (s.logged_exercises ?? []) as Record<string, unknown>[];
        let totalSets = 0;
        let tonnageKg = 0;
        for (const ex of exercises) {
          const sets = (ex.logged_sets ?? []) as { weight: number; reps: number }[];
          totalSets += sets.length;
          tonnageKg += sets.reduce((sum, set) => sum + set.weight * set.reps, 0);
        }
        return {
          sessionId: s.id as string,
          startedAt: s.started_at as string,
          splitDay: (s.split_day as number | null) ?? null,
          exerciseCount: exercises.length,
          totalSets,
          tonnageKg: Math.round(tonnageKg),
        };
      },
    );

    return ok(summaries);
  } catch (e) {
    return fail('getPartnerRecentSessions', e);
  }
}
