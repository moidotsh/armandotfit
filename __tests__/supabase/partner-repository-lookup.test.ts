// __tests__/supabase/partner-repository-lookup.test.ts
// THE PARTNER LOOKUP (Q3, owner words 2026-12-22: "When i write the
// code in either, i get 'No lifter found with that partner code.'")
// at the repository: findByPartnerCode calls the RPC
// find_partner_by_code (20270503000005, security definer) with the
// trimmed code and maps the one row to { id, displayName }; a code
// that matches nobody is NOT_FOUND with today's message; an RPC error
// goes through Q1's `fail` in words, never "[object Object]". The
// client is the in-memory fake (spied, never vi.mock'd - T2); its
// rpc answers past RLS, which is the whole point: the lifter being
// looked up is NOT linked yet, and a plain users select under RLS
// would see nothing (the live failure this run fixes). Only the live
// database can confirm the function's grant and its one-row answer.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '../../utils/supabase/client';
import {
  findByPartnerCode,
  RepositoryErrorCode,
} from '../../utils/supabase/repositories';
import {
  calls_,
  db_,
  failNext,
  installFakeClient,
  LOOKUP_RPC,
  ME,
  resetDb,
  TINA,
} from './fakePartnerClient';

const lookupCalls = () => calls_().filter((c) => c.table === LOOKUP_RPC);

describe('PartnerRepository - the partner lookup (Q3)', () => {
  beforeEach(() => {
    resetDb();
    installFakeClient(ME, 'new');
  });

  afterEach(() => {
    resetDb();
  });

  it('findByPartnerCode calls rpc("find_partner_by_code", { code }) with the TRIMMED code and maps the row to { id, displayName }', async () => {
    // Nobody is linked: the lifter being looked up is invisible to a
    // plain users select under RLS - the RPC sees past it.
    expect(db_().training_partners).toEqual([]);

    const res = await findByPartnerCode('  pc_tina  ');
    expect(res.success).toBe(true);
    expect(res.success && res.data).toEqual({ id: TINA, displayName: 'Tina' });
    // Exactly the two keys - nothing else crosses the boundary.
    expect(res.success && Object.keys(res.data).sort()).toEqual(['displayName', 'id']);

    // The RPC, by name, with the trimmed code - and NO users select.
    expect(vi.mocked(supabase.rpc).mock.calls).toEqual([
      ['find_partner_by_code', { code: 'pc_tina' }],
    ]);
    expect(lookupCalls()).toEqual([
      { table: LOOKUP_RPC, op: 'select', filters: { code: 'pc_tina' }, payload: undefined },
    ]);
    expect(calls_().some((c) => c.table === 'users')).toBe(false);
    // The lookup reads no session: the grant on the function is the gate.
    expect(vi.mocked(supabase.auth.getUser)).not.toHaveBeenCalled();
  });

  it('the lookup needs no link in either direction and works for any code in the table', async () => {
    const hers = await findByPartnerCode('pc_other');
    expect(hers.success && hers.data).toEqual({ id: 'user-other', displayName: 'Other' });
    const mine = await findByPartnerCode('pc_arman');
    expect(mine.success && mine.data).toEqual({ id: ME, displayName: 'Arman' });
    expect(lookupCalls().map((c) => c.filters.code)).toEqual(['pc_other', 'pc_arman']);
  });

  it('a code that matches nobody is NOT_FOUND with "No lifter found with that partner code" (an RPC answering no rows, not an error)', async () => {
    const none = await findByPartnerCode('pc_nobody');
    expect(none.success).toBe(false);
    expect(!none.success && none.error.message).toBe('No lifter found with that partner code');
    expect(!none.success && none.error.code).toBe(RepositoryErrorCode.NOT_FOUND);

    // Whitespace alone trims to the empty code: nobody has it.
    const blank = await findByPartnerCode('   ');
    expect(blank.success).toBe(false);
    expect(!blank.success && blank.error.message).toBe('No lifter found with that partner code');
    expect(!blank.success && blank.error.code).toBe(RepositoryErrorCode.NOT_FOUND);
    expect(lookupCalls().map((c) => c.filters.code)).toEqual(['pc_nobody', '']);
  });

  it('an RPC error goes through fail in words (Q1\'s rule): prefixed "Partner:", never [object Object], code UNKNOWN', async () => {
    const message = async (run: () => Promise<{ success: boolean; error?: { message: string; code?: string } }>) => {
      const r = await run();
      expect(r.success).toBe(false);
      expect(r.error?.message).not.toContain('[object Object]');
      expect(r.error?.code).toBe(RepositoryErrorCode.UNKNOWN);
      return r.error?.message ?? '';
    };

    // A PostgREST error object (the grant refused: 42501).
    failNext(LOOKUP_RPC, 'select', {
      message: 'permission denied for function find_partner_by_code',
      code: '42501',
    });
    expect(await message(() => findByPartnerCode('pc_tina'))).toBe(
      'Partner: permission denied for function find_partner_by_code',
    );
    // Only a code, only a hint, only an error_description.
    failNext(LOOKUP_RPC, 'select', { code: 'PGRST202' });
    expect(await message(() => findByPartnerCode('pc_tina'))).toBe('Partner: PGRST202');
    failNext(LOOKUP_RPC, 'select', { hint: 'No function matches the name and argument types' });
    expect(await message(() => findByPartnerCode('pc_tina'))).toBe(
      'Partner: No function matches the name and argument types',
    );
    failNext(LOOKUP_RPC, 'select', { error_description: 'The function is missing' });
    expect(await message(() => findByPartnerCode('pc_tina'))).toBe(
      'Partner: The function is missing',
    );
    // An empty object, and an Error instance.
    failNext(LOOKUP_RPC, 'select', {});
    expect(await message(() => findByPartnerCode('pc_tina'))).toBe('Partner: Something went wrong');
    failNext(LOOKUP_RPC, 'select', new Error('the wire dropped'));
    expect(await message(() => findByPartnerCode('pc_tina'))).toBe('Partner: the wire dropped');
  });
});
