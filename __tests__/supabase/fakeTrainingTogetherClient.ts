// __tests__/supabase/fakeTrainingTogetherClient.ts
// An in-memory Supabase for the train-together tests (P1): sessions,
// logged_exercises, logged_sets, users and the partner link, behind a
// query-builder fake that honours the filters, orders and single-row
// terminators the repository uses. Installed with vi.spyOn on the
// client (never vi.mock'd - T2). `writes` records every write in
// order; `failNext(table.op, code)` makes the next write on that
// table fail with that SQLSTATE.

import { vi } from 'vitest';
import { supabase } from '../../utils/supabase/client';
import { useNetworkStore } from '../../stores/networkStore';

export type Row = Record<string, unknown>;

export interface FakeDb {
  sessions: Row[];
  lifts: Row[];
  sets: Row[];
  users: Row[];
  exercises: Array<{ id: string; name: string; user_id: string | null }>;
  /** The signed-in lifter (user-1)'s own training_partners row, or null. */
  partner: { user_id: string; partner_id: string } | null;
  writes: string[];
}

let db: FakeDb;
let pendingFailure: { key: string; code: string } | null;
let generated = 0;
/** The signed-in lifter (for the one policy the fake simulates:
 *  sessions_owner - a lifter's UPDATE reaches only the lifter's own
 *  rows; every other write is admitted, the live DB owns the rest). */
let signedIn: string | null = null;

export function resetDb(): FakeDb {
  db = {
    sessions: [],
    lifts: [],
    sets: [],
    users: [{ id: 'user-2', display_name: 'Tina', weight_unit: 'kg' }],
    exercises: [{ id: 'ex-lat', name: 'Lat Pulldown', user_id: null }],
    partner: { user_id: 'user-1', partner_id: 'user-2' },
    writes: [],
  };
  pendingFailure = null;
  return db;
}

/** Make the next write on `table.op` fail with `code` (a SQLSTATE). */
export function failNextWrite(table: string, op: string, code: string): void {
  pendingFailure = { key: `${table}.${op}`, code };
}

export function db_(): FakeDb {
  return db;
}

type Filter = { col: string; value: unknown; in: boolean; isNull: boolean; gte?: boolean };

function tableRows(table: string): Row[] {
  const map: Record<string, Row[]> = {
    sessions: db.sessions,
    logged_exercises: db.lifts,
    logged_sets: db.sets,
    users: db.users,
    exercises: db.exercises as unknown as Row[],
    training_partners: (db.partner ? [db.partner] : []) as Row[],
  };
  if (!(table in map)) throw new Error(`Unexpected table: ${table}`);
  return map[table];
}

/** Expand the embedded selects the repository's detail reads use. */
function embed(table: string, row: Row, select: string | undefined): Row {
  const out: Row = { ...row };
  if (table === 'sessions' && select && select.includes('logged_exercises(')) {
    const lifts = db.lifts
      .filter((l) => l.session_id === row.id)
      .sort((a, b) => Number(a.position) - Number(b.position))
      .map((l) => embed('logged_exercises', l, select));
    out.logged_exercises = lifts;
    if (select.includes('logged_cardio')) out.logged_cardio = [];
  }
  if (table === 'logged_exercises') {
    out.logged_sets = db.sets
      .filter((s) => s.logged_exercise_id === row.id)
      .sort((a, b) => Number(a.position) - Number(b.position));
    if (select && select.includes('exercise:exercises(name)')) {
      const ex = db.exercises.find((e) => e.id === row.exercise_id);
      out.exercise = ex ? { name: ex.name } : null;
    }
  }
  return out;
}

interface ChainState {
  filters: Filter[];
  select: string | undefined;
  single: boolean;
  maybeSingle: boolean;
  ignoreDuplicates: boolean;
  onConflict: string | null;
  order: string | null;
  descending: boolean;
  limit: number | null;
}

function matching(table: string, state: ChainState): Row[] {
  let rows = tableRows(table).filter((r) =>
    state.filters.every((f) => {
      if (f.isNull) return r[f.col] == null;
      if (f.gte) return String(r[f.col]) >= String(f.value);
      if (f.in) return (f.value as unknown[]).includes(r[f.col]);
      return r[f.col] === f.value;
    }),
  );
  if (state.order) {
    const dir = state.descending ? -1 : 1;
    rows = rows.slice().sort((a, b) => {
      const av = a[state.order!];
      const bv = b[state.order!];
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv));
      return dir * cmp;
    });
  }
  if (state.limit != null) rows = rows.slice(0, state.limit);
  return rows;
}

function finish(table: string, state: ChainState, rows: Row[]) {
  const projected = state.select === 'id' ? rows.map((r) => ({ id: r.id })) : rows;
  const data = state.single || state.maybeSingle ? projected[0] ?? null : projected;
  if (state.single && projected.length === 0) {
    return {
      data: null,
      error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' },
    };
  }
  return { data, error: null };
}

function applyWrite(table: string, op: string, state: ChainState, payload: unknown) {
  const key = `${table}.${op}`;
  db.writes.push(key);
  // Offline (the network store says so): every write dies on the
  // wire, as the real client's would - a transport failure, retryable.
  if (!useNetworkStore.getState().isOnline) {
    return { data: null, error: { message: 'fake: offline', code: '08006' } };
  }
  if (pendingFailure && pendingFailure.key === key) {
    const code = pendingFailure.code;
    pendingFailure = null;
    return { data: null, error: { message: `fake failure ${code}`, code } };
  }
  const rows = tableRows(table);
  const incoming = (Array.isArray(payload) ? payload : [payload as Row]) as Row[];
  let affected: Row[] = [];
  if (op === 'insert' || op === 'upsert') {
    for (const r of incoming) {
      const existing = state.onConflict ? rows.find((x) => x[state.onConflict!] === r[state.onConflict!]) : undefined;
      if (existing) {
        if (state.ignoreDuplicates) continue;
        Object.assign(existing, r);
        affected.push(existing);
        continue;
      }
      generated += 1;
      const row = { ...r, id: (r.id as string) ?? `gen-${generated}` };
      rows.push(row);
      affected.push(row);
    }
  } else if (op === 'update') {
    affected = matching(table, state);
    if (table === 'sessions') {
      // sessions_owner: only the lifter's own rows are reachable.
      affected = affected.filter((r) => r.user_id === signedIn);
    }
    for (const r of affected) Object.assign(r, payload as Row);
  } else if (op === 'delete') {
    affected = matching(table, state);
    const gone = new Set(affected.map((r) => r.id));
    const kept = rows.filter((r) => !gone.has(r.id));
    rows.length = 0;
    rows.push(...kept);
  }
  return finish(table, state, affected.map((r) => ({ ...r })));
}

function chain(table: string, op: 'select' | 'insert' | 'upsert' | 'update' | 'delete', payload?: unknown, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
  const state: ChainState = {
    filters: [],
    select: undefined,
    single: false,
    maybeSingle: false,
    ignoreDuplicates: opts?.ignoreDuplicates ?? false,
    onConflict: opts?.onConflict ?? null,
    order: null,
    descending: false,
    limit: null,
  };
  const run = () => {
    if (op !== 'select') return applyWrite(table, op, state, payload);
    return finish(table, state, matching(table, state).map((r) => embed(table, r, state.select)));
  };
  const builder = {
    select(col?: string) {
      state.select = col;
      return builder;
    },
    eq(col: string, value: unknown) {
      state.filters.push({ col, value, in: false, isNull: false });
      return builder;
    },
    in(col: string, values: unknown[]) {
      state.filters.push({ col, value: values, in: true, isNull: false });
      return builder;
    },
    gte(col: string, value: unknown) {
      state.filters.push({ col, value, in: false, isNull: false, gte: true });
      return builder;
    },
    is(col: string, value: unknown) {
      if (value !== null) throw new Error('fake: only is(null) is supported');
      state.filters.push({ col, value: null, in: false, isNull: true });
      return builder;
    },
    or() {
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
    range(from: number, to: number) {
      state.limit = to - from + 1;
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

/** Install the fake on the client for one test (call in beforeEach). */
export function installFakeClient(userId: string | null = 'user-1'): void {
  signedIn = userId;
  vi.spyOn(supabase.auth, 'getUser').mockResolvedValue({
    data: { user: userId ? { id: userId } : null } as never,
    error: null,
  });
  vi.spyOn(supabase, 'from').mockImplementation((name: string) => ({
    select: (col?: string) => chain(name, 'select', undefined, undefined).select(col),
    insert: (p: unknown) => chain(name, 'insert', p),
    upsert: (p: unknown, o?: { onConflict?: string; ignoreDuplicates?: boolean }) =>
      chain(name, 'upsert', p, o),
    update: (p: unknown) => chain(name, 'update', p),
    delete: () => chain(name, 'delete'),
  }) as never);
}

/** Drain the microtasks a fire-and-forget store action needs. */
export const flushMicrotasks = async (rounds = 4): Promise<void> => {
  for (let i = 0; i < rounds; i += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  }
};
