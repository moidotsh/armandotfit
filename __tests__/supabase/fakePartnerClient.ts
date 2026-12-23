// __tests__/supabase/fakePartnerClient.ts
// An in-memory Supabase for the partner-connect tests (Q1): users,
// training_partners, sessions and the partner's lifts/sets, behind a
// query-builder fake that honours the filters, the .or() of the
// disconnect, orders, limits and the single-row terminators the
// repository uses. Installed with vi.spyOn on the client (never
// vi.mock'd - T2). It simulates the THREE policies on
// training_partners that matter here, and `policies` picks the set:
//   - 'old' (before 20270503000003): owner_all + partner_read. The
//     reciprocal insert is refused (42501) and a delete reaches only
//     the caller's own rows - the connect can never complete.
//   - 'new' (with 20270503000003): plus reciprocal_insert (the row is
//     the caller's own, or the caller's own row pointing at it exists)
//     and reciprocal_delete (either direction).
// The live DB is the only honest fixture for the policies themselves;
// this fake pins the SHAPE of every statement the client makes.
// `calls` records every statement in order with its table, op, filters
// and payload; `failNext(table, op, error)` makes the next write on
// that table fail with that error object.
//
// Q3 (2026-12-22): the lookup by code goes through the RPC
// find_partner_by_code (20270503000005, security definer), so the
// fake learns `rpc` for that ONE function name. It simulates the
// function honestly: it sees every users row past RLS (that is the
// point of security definer), matches partner_code against the
// trimmed code, and returns at most one row of { id, display_name } -
// no other column. The call is recorded as a select on the table
// name LOOKUP_RPC with filters { code }, so it never counts as a
// write; `failNext(LOOKUP_RPC, 'select', error)` fails it.

import { vi } from 'vitest';
import { supabase } from '../../utils/supabase/client';

export type Row = Record<string, unknown>;
export type Policies = 'old' | 'new';

/** The one RPC the fake knows: recorded as this "table" with op select. */
export const LOOKUP_RPC = 'find_partner_by_code';

export interface FakeDb {
  users: Row[];
  training_partners: Row[];
  sessions: Row[];
  lifts: Row[];
  sets: Row[];
}

export interface Call {
  table: string;
  op: 'select' | 'insert' | 'delete';
  filters: Record<string, unknown>;
  payload?: unknown;
}

let db: FakeDb;
let calls: Call[] = [];
let pendingFailure: { key: string; error: Row | Error } | null = null;
let signedIn: string | null = null;
let policies: Policies = 'new';
let generated = 0;

export const ME = 'user-arman';
export const TINA = 'user-tina';

export function resetDb(): FakeDb {
  db = {
    users: [
      { id: ME, display_name: 'Arman', partner_code: 'pc_arman' },
      { id: TINA, display_name: 'Tina', partner_code: 'pc_tina' },
      { id: 'user-other', display_name: 'Other', partner_code: 'pc_other' },
    ],
    training_partners: [],
    sessions: [],
    lifts: [],
    sets: [],
  };
  calls = [];
  pendingFailure = null;
  return db;
}

export function db_(): FakeDb {
  return db;
}

export function calls_(): Call[] {
  return calls;
}

export function failNext(table: string, op: string, error: Row | Error): void {
  pendingFailure = { key: `${table}.${op}`, error };
}

type Filter = { col: string; value: unknown; isNull: boolean };

function tableRows(table: string): Row[] {
  const map: Record<string, Row[]> = {
    users: db.users,
    training_partners: db.training_partners,
    sessions: db.sessions,
    logged_exercises: db.lifts,
    logged_sets: db.sets,
  };
  if (!(table in map)) throw new Error(`Unexpected table: ${table}`);
  return map[table];
}

function embed(table: string, row: Row): Row {
  const out: Row = { ...row };
  if (table === 'sessions') {
    out.logged_exercises = db.lifts
      .filter((l) => l.session_id === row.id)
      .map((l) => embed('logged_exercises', l));
  }
  if (table === 'logged_exercises') {
    out.logged_sets = db.sets.filter((s) => s.logged_exercise_id === row.id);
  }
  return out;
}

/** The rows RLS lets the signed-in lifter SEE on training_partners
 *  (owner_all + partner_read): their own row, and the partner's row
 *  pointing at them. */
function visible(table: string, rows: Row[]): Row[] {
  if (table !== 'training_partners') return rows;
  return rows.filter((r) => r.user_id === signedIn || r.partner_id === signedIn);
}

interface ChainState {
  filters: Filter[];
  or: Filter[] | null;
  single: boolean;
  maybeSingle: boolean;
  order: string | null;
  descending: boolean;
  limit: number | null;
}

function matchesOne(r: Row, f: Filter): boolean {
  return f.isNull ? r[f.col] == null : r[f.col] === f.value;
}

function matching(table: string, state: ChainState): Row[] {
  let rows = visible(table, tableRows(table)).filter((r) => {
    if (!state.filters.every((f) => matchesOne(r, f))) return false;
    // .or(a.eq.x,b.eq.y): at least one of the alternatives holds.
    if (state.or && !state.or.some((f) => matchesOne(r, f))) return false;
    return true;
  });
  if (state.order) {
    const dir = state.descending ? -1 : 1;
    rows = rows.slice().sort((a, b) => String(a[state.order!]).localeCompare(String(b[state.order!])));
    if (dir < 0) rows.reverse();
  }
  if (state.limit != null) rows = rows.slice(0, state.limit);
  return rows;
}

const MULTIPLE = {
  message: 'JSON object requested, multiple (or no) rows returned',
  code: 'PGRST116',
};

function finish(state: ChainState, rows: Row[]) {
  if (state.single) {
    return rows.length === 1
      ? { data: rows[0], error: null }
      : { data: null, error: { ...MULTIPLE } };
  }
  if (state.maybeSingle) {
    if (rows.length > 1) return { data: null, error: { ...MULTIPLE } };
    return { data: rows[0] ?? null, error: null };
  }
  return { data: rows, error: null };
}

const rlsRefused = () => ({
  message: 'new row violates row-level security policy for table "training_partners"',
  code: '42501',
});

/** The insert policies, row by row. */
function insertAdmitted(row: Row): boolean {
  const rows = db.training_partners;
  if (policies === 'old') return row.user_id === signedIn;
  return (
    row.user_id === signedIn ||
    rows.some((tp) => tp.user_id === signedIn && tp.partner_id === row.user_id)
  );
}

function applyWrite(table: string, op: 'insert' | 'delete', state: ChainState, payload: unknown): ReturnType<typeof finish> {
  const incoming = (Array.isArray(payload) ? payload : [payload as Row]) as Row[];
  if (table === 'training_partners' && op === 'insert') {
    for (const r of incoming) {
      if (r.user_id === r.partner_id) {
        return { data: null, error: { message: 'new row for relation "training_partners" violates check constraint "training_partners_no_self"', code: '23514' } };
      }
      if (db.training_partners.some((x) => x.user_id === r.user_id)) {
        return { data: null, error: { message: 'duplicate key value violates unique constraint "training_partners_user_unique"', code: '23505' } };
      }
      if (!insertAdmitted(r)) return { data: null, error: rlsRefused() };
    }
    for (const r of incoming) {
      generated += 1;
      db.training_partners.push({ ...r, id: `tp-${generated}`, created_at: `2027-05-03T10:0${generated}:00.000Z` });
    }
    return finish(state, incoming.map((r) => ({ ...r })));
  }
  if (op === 'delete') {
    const rows = tableRows(table);
    // The delete policies: the old set reaches only the caller's own
    // rows; reciprocal_delete (new) reaches either direction.
    const reachable = (r: Row) =>
      table !== 'training_partners' ||
      r.user_id === signedIn ||
      (policies === 'new' && r.partner_id === signedIn);
    const affected = matching(table, state).filter(reachable);
    const gone = new Set(affected.map((r) => r.id));
    const kept = rows.filter((r) => !gone.has(r.id));
    rows.length = 0;
    rows.push(...kept);
    return finish(state, affected.map((r) => ({ ...r })));
  }
  throw new Error(`fake: unsupported write ${table}.${op}`);
}

function chain(
  table: string,
  op: 'select' | 'insert' | 'delete',
  payload?: unknown,
) {
  const state: ChainState = {
    filters: [],
    or: null,
    single: false,
    maybeSingle: false,
    order: null,
    descending: false,
    limit: null,
  };
  const run = () => {
    const filters: Record<string, unknown> = {};
    for (const f of state.filters) filters[f.col] = f.value;
    if (state.or) {
      filters.or = state.or.map((f) => `${f.col}.eq.${f.value}`).join(',');
    }
    calls.push({ table, op, filters, payload });
    if (pendingFailure && pendingFailure.key === `${table}.${op}`) {
      const error = pendingFailure.error;
      pendingFailure = null;
      return { data: null, error };
    }
    if (op !== 'select') {
      return applyWrite(table, op, state, payload);
    }
    return finish(state, matching(table, state).map((r) => embed(table, r)));
  };
  const builder = {
    select() {
      return builder;
    },
    eq(col: string, value: unknown) {
      state.filters.push({ col, value, isNull: false });
      return builder;
    },
    or(expr: string) {
      // "user_id.eq.X,partner_id.eq.X" - the alternatives.
      state.or = expr.split(',').map((part) => {
        const [col, op_, ...rest] = part.split('.');
        if (op_ !== 'eq') throw new Error(`fake: only .eq. is supported in or()`);
        return { col, value: rest.join('.'), isNull: false };
      });
      return builder;
    },
    order(col: string, opts?: { ascending?: boolean }) {
      state.order = col;
      state.descending = opts?.ascending === false;
      return builder;
    },
    limit(n: number) {
      state.limit = n;
      return builder;
    },
    single() {
      state.single = true;
      return builder;
    },
    maybeSingle() {
      state.maybeSingle = true;
      return builder;
    },
    then(resolve: (v: unknown) => void, reject: (e: unknown) => void) {
      try {
        return Promise.resolve(run()).then(resolve, reject);
      } catch (e) {
        return Promise.reject(e).then(reject, reject);
      }
    },
  };
  return builder;
}

/** find_partner_by_code, as the migration defines it: the lifter
 *  whose partner_code equals trim(code), at most one row of
 *  (id, display_name), seen past RLS (security definer). No rows for
 *  a code that matches nobody. */
function rpcFindPartnerByCode(args: unknown): Row {
  const raw = (args as { code?: unknown } | null | undefined)?.code;
  const code = typeof raw === 'string' ? raw : '';
  calls.push({ table: LOOKUP_RPC, op: 'select', filters: { code } });
  if (pendingFailure && pendingFailure.key === `${LOOKUP_RPC}.select`) {
    const error = pendingFailure.error;
    pendingFailure = null;
    return { data: null, error };
  }
  const rows = db.users.filter((u) => u.partner_code === code.trim()).slice(0, 1);
  return {
    data: rows.map((u) => ({ id: u.id, display_name: u.display_name ?? null })),
    error: null,
  };
}

/** Install the fake on the client for one test (call in beforeEach). */
export function installFakeClient(
  userId: string | null = ME,
  which: Policies = 'new',
): void {
  signedIn = userId;
  policies = which;
  vi.spyOn(supabase.auth, 'getUser').mockResolvedValue({
    data: { user: userId ? { id: userId } : null } as never,
    error: null,
  });
  vi.spyOn(supabase, 'from').mockImplementation((name: string) => ({
    select: () => chain(name, 'select'),
    insert: (p: unknown) => chain(name, 'insert', p),
    delete: () => chain(name, 'delete'),
  }) as never);
  vi.spyOn(supabase, 'rpc').mockImplementation(((fn: string, args: unknown) => {
    if (fn !== LOOKUP_RPC) throw new Error(`fake: unsupported rpc ${fn}`);
    return Promise.resolve(rpcFindPartnerByCode(args));
  }) as never);
}
