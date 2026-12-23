// __tests__/supabase/partner-repository-connect.test.ts
// THE PARTNER CONNECT (Q1, owner words 2026-12-22: "the partner connect
// code is a bad way to do it. Also i got "Partner: [object Object]"")
// at the repository: the connect writes the caller's row first and the
// partner's second after clearing both directions, a one-way link is
// completed from either side, a refused step reads in words (never
// "[object Object]"), every read of training_partners is scoped to the
// caller's row with the partner's row also visible, and the disconnect
// clears both directions. The client is the in-memory fake (spied,
// never vi.mock'd - T2); its `policies: 'old'` mode reproduces the
// world before 20270503000003, where the connect could never complete.
// The policies themselves only the live database can confirm.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  connectPartner,
  disconnectPartner,
  getMyPartnerCode,
  getPartner,
  getPartnerRecentSessions,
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
  type Row,
} from './fakePartnerClient';

const link = (): Row[] => [
  {
    id: 'tp-mine',
    user_id: ME,
    partner_id: TINA,
    partner_display_name: 'Tina',
    created_at: '2027-05-03T09:00:00.000Z',
  },
  {
    id: 'tp-hers',
    user_id: TINA,
    partner_id: ME,
    partner_display_name: 'Arman',
    created_at: '2027-05-03T09:00:00.000Z',
  },
];

const writes = () => calls_().filter((c) => c.op !== 'select');

describe('PartnerRepository - the partner connect (Q1)', () => {
  beforeEach(() => {
    resetDb();
    installFakeClient(ME, 'new');
  });

  afterEach(() => {
    resetDb();
  });

  it('connectPartner writes the caller\'s row first and the partner\'s row second (two inserts, in that order), after clearing both directions', async () => {
    db_().training_partners.push(
      { id: 'tp-stale-mine', user_id: ME, partner_id: 'user-other', partner_display_name: 'Other' },
      { id: 'tp-stale-theirs', user_id: 'user-other', partner_id: ME, partner_display_name: 'Arman' },
    );

    const res = await connectPartner('pc_tina');
    expect(res.success).toBe(true);
    expect(res.success && res.data).toMatchObject({ partnerId: TINA, partnerDisplayName: 'Tina' });

    // The order: delete my rows, delete the rows pointing at me, insert
    // MY row, insert HER row - each a separate statement.
    expect(writes().map((w) => `${w.table}.${w.op}`)).toEqual([
      'training_partners.delete',
      'training_partners.delete',
      'training_partners.insert',
      'training_partners.insert',
    ]);
    expect(writes()[0].filters).toEqual({ user_id: ME });
    expect(writes()[1].filters).toEqual({ partner_id: ME });
    expect(writes()[2].payload).toEqual({
      user_id: ME,
      partner_id: TINA,
      partner_display_name: 'Tina',
    });
    expect(writes()[3].payload).toEqual({
      user_id: TINA,
      partner_id: ME,
      partner_display_name: 'Arman',
    });

    // The stale rows are gone; exactly the two rows of the link remain.
    const rows = db_().training_partners;
    expect(rows.map((r) => `${r.user_id}->${r.partner_id}`).sort()).toEqual([
      `${ME}->${TINA}`,
      `${TINA}->${ME}`,
    ]);
  });

  it('a one-way link (the partner\'s row missing) is completed by a connect from either side', async () => {
    // Her row points at me; mine is missing (the older failure's shape).
    db_().training_partners.push({ id: 'tp-hers', user_id: TINA, partner_id: ME, partner_display_name: 'Arman' });
    const mine = await connectPartner('pc_tina');
    expect(mine.success).toBe(true);
    expect(db_().training_partners.map((r) => `${r.user_id}->${r.partner_id}`).sort()).toEqual([
      `${ME}->${TINA}`,
      `${TINA}->${ME}`,
    ]);

    // My row points at her; hers is missing. She connects with MY code.
    resetDb();
    installFakeClient(TINA, 'new');
    db_().training_partners.push({ id: 'tp-mine', user_id: ME, partner_id: TINA, partner_display_name: 'Tina' });
    const hers = await connectPartner('pc_arman');
    expect(hers.success).toBe(true);
    expect(hers.success && hers.data.partnerId).toBe(ME);
    expect(db_().training_partners.map((r) => `${r.user_id}->${r.partner_id}`).sort()).toEqual([
      `${ME}->${TINA}`,
      `${TINA}->${ME}`,
    ]);
  });

  it('under the OLD policies the connect could never complete: the reciprocal insert is refused, and the refusal reads in words', async () => {
    installFakeClient(ME, 'old');
    const res = await connectPartner('pc_tina');
    expect(res.success).toBe(false);
    expect(!res.success && res.error.message).toBe(
      'Partner: new row violates row-level security policy for table "training_partners"',
    );
    expect(!res.success && res.error.message).not.toContain('[object Object]');
    // My row landed (written first), hers was refused.
    expect(db_().training_partners.map((r) => r.user_id)).toEqual([ME]);
  });

  it('a refused step returns the database\'s message in words (an object error prints its message; one with only code prints the code); never [object Object]', async () => {
    const message = async (run: () => Promise<{ success: boolean; error?: { message: string } }>) => {
      const r = await run();
      expect(r.success).toBe(false);
      expect(r.error?.message).not.toContain('[object Object]');
      return r.error?.message ?? '';
    };

    // An object error with a message: the second insert (hers) refused.
    failNext('training_partners', 'insert', {
      message: 'duplicate key value violates unique constraint "training_partners_user_unique"',
      code: '23505',
    });
    expect(await message(() => connectPartner('pc_tina'))).toBe(
      'Partner: duplicate key value violates unique constraint "training_partners_user_unique"',
    );

    // An object error with only a code.
    failNext('training_partners', 'delete', { code: 'XX000' });
    expect(await message(() => connectPartner('pc_tina'))).toBe('Partner: XX000');

    // An object error with only a hint, then only an error_description.
    failNext('training_partners', 'insert', { hint: 'Try the code again' });
    expect(await message(() => connectPartner('pc_tina'))).toBe('Partner: Try the code again');
    failNext('training_partners', 'insert', { error_description: 'The link is stale' });
    expect(await message(() => connectPartner('pc_tina'))).toBe('Partner: The link is stale');

    // An object with none of them, and an Error instance.
    failNext('training_partners', 'insert', {});
    expect(await message(() => connectPartner('pc_tina'))).toBe('Partner: Something went wrong');
    failNext('training_partners', 'insert', new Error('the wire dropped'));
    expect(await message(() => connectPartner('pc_tina'))).toBe('Partner: the wire dropped');

    // The lookup (a), the same `fail`: the RPC refused (Q3 - the
    // lookup is find_partner_by_code, no longer a users select).
    failNext(LOOKUP_RPC, 'select', {
      message: 'permission denied for function find_partner_by_code',
      code: '42501',
    });
    expect(await message(() => connectPartner('pc_tina'))).toBe(
      'Partner: permission denied for function find_partner_by_code',
    );
    // The disconnect's path.
    failNext('training_partners', 'delete', { message: 'permission denied for table training_partners', code: '42501' });
    expect(await message(() => disconnectPartner())).toBe(
      'Partner: permission denied for table training_partners',
    );
  });

  it('the lookup\'s words come back when no lifter has that code, and the lifter\'s own code is refused in words', async () => {
    const none = await connectPartner('pc_nobody');
    expect(none.success).toBe(false);
    expect(!none.success && none.error.message).toBe('No lifter found with that partner code');
    expect(writes()).toHaveLength(0);

    const own = await connectPartner('pc_arman');
    expect(own.success).toBe(false);
    expect(!own.success && own.error.message).toBe('That is your own partner code');
    expect(writes()).toHaveLength(0);
  });

  it('signed out, every write and read says so (UNAUTHORIZED) and touches nothing', async () => {
    installFakeClient(null, 'new');
    const connect = await connectPartner('pc_tina');
    expect(connect.success).toBe(false);
    expect(!connect.success && connect.error.message).toBe('Not signed in');
    expect(!connect.success && connect.error.code).toBe('UNAUTHORIZED');
    expect(await disconnectPartner().then((r) => r.success)).toBe(false);
    expect((await getPartner()).success).toBe(false);
    expect((await getMyPartnerCode()).success).toBe(false);
    expect((await getPartnerRecentSessions()).success).toBe(false);
    // Nothing was written and training_partners was never read. The
    // lookup by code, step (a), is the ONE call: the RPC
    // find_partner_by_code (Q3) - never a users select, which RLS
    // would answer with nothing for a lifter not linked yet.
    expect(writes()).toHaveLength(0);
    expect(calls_().some((c) => c.table === 'training_partners')).toBe(false);
    expect(calls_().filter((c) => c.table === 'users')).toHaveLength(0);
    expect(calls_().filter((c) => c.table === LOOKUP_RPC)).toHaveLength(1);
  });

  it('getPartner and getPartnerRecentSessions scope their read to the caller\'s row and work when the partner\'s row is also visible (two rows in the table)', async () => {
    db_().training_partners = link();
    db_().sessions.push({ id: 'sess-hers', user_id: TINA, started_at: '2027-05-03T08:00:00.000Z', split_day: 2 });
    db_().lifts.push({ id: 'le-1', session_id: 'sess-hers', position: 1 });
    db_().sets.push(
      { logged_exercise_id: 'le-1', weight: 50, reps: 10 },
      { logged_exercise_id: 'le-1', weight: 52.5, reps: 10 },
    );

    const partner = await getPartner();
    expect(partner.success).toBe(true);
    expect(partner.success && partner.data).toEqual({
      partnerId: TINA,
      partnerDisplayName: 'Tina',
      connectedAt: '2027-05-03T09:00:00.000Z',
    });
    const partnerRead = calls_().find((c) => c.table === 'training_partners')!;
    expect(partnerRead.filters).toEqual({ user_id: ME });

    const sessions = await getPartnerRecentSessions(5);
    expect(sessions.success).toBe(true);
    expect(sessions.success && sessions.data).toEqual([
      {
        sessionId: 'sess-hers',
        startedAt: '2027-05-03T08:00:00.000Z',
        splitDay: 2,
        exerciseCount: 1,
        totalSets: 2,
        tonnageKg: 1025,
      },
    ]);
    const reads = calls_().filter((c) => c.table === 'training_partners');
    expect(reads[reads.length - 1].filters).toEqual({ user_id: ME });
    // Her sessions, by her id, through RLS.
    const sessionRead = calls_().find((c) => c.table === 'sessions')!;
    expect(sessionRead.filters).toEqual({ user_id: TINA });

    // From her side the same two rows read as HER link (to me).
    installFakeClient(TINA, 'new');
    const hers = await getPartner();
    expect(hers.success && hers.data).toMatchObject({ partnerId: ME, partnerDisplayName: 'Arman' });
  });

  it('with no link, getPartner is null and getPartnerRecentSessions is empty', async () => {
    const partner = await getPartner();
    expect(partner.success && partner.data).toBeNull();
    const sessions = await getPartnerRecentSessions();
    expect(sessions.success && sessions.data).toEqual([]);
    expect(calls_().some((c) => c.table === 'sessions')).toBe(false);
  });

  it('getMyPartnerCode reads the caller\'s own users row and returns the code with two users rows visible', async () => {
    db_().training_partners = link();
    const code = await getMyPartnerCode();
    expect(code.success).toBe(true);
    expect(code.success && code.data).toBe('pc_arman');
    const read = calls_().find((c) => c.table === 'users')!;
    expect(read.filters).toEqual({ id: ME });
    expect(read.op).toBe('select');

    // Her side reads HER row.
    installFakeClient(TINA, 'new');
    const hers = await getMyPartnerCode();
    expect(hers.success && hers.data).toBe('pc_tina');
  });

  it('disconnectPartner deletes both directions', async () => {
    db_().training_partners = link();
    const res = await disconnectPartner();
    expect(res.success).toBe(true);
    expect(db_().training_partners).toEqual([]);
    const del = writes();
    expect(del).toHaveLength(1);
    expect(del[0].table).toBe('training_partners');
    expect(del[0].filters).toEqual({ or: `user_id.eq.${ME},partner_id.eq.${ME}` });
  });

  it('disconnectPartner clears a stale row pointing at the caller, and under the OLD policies it could not', async () => {
    db_().training_partners.push(
      { id: 'tp-stale', user_id: 'user-other', partner_id: ME, partner_display_name: 'Arman' },
      { id: 'tp-own', user_id: ME, partner_id: TINA, partner_display_name: 'Tina' },
    );
    expect((await disconnectPartner()).success).toBe(true);
    expect(db_().training_partners).toEqual([]);

    resetDb();
    installFakeClient(ME, 'old');
    db_().training_partners.push({ id: 'tp-stale', user_id: 'user-other', partner_id: ME, partner_display_name: 'Arman' });
    const old = await disconnectPartner();
    expect(old.success).toBe(true);
    // The old delete policy reached only the caller's own rows.
    expect(db_().training_partners).toHaveLength(1);
  });
});
