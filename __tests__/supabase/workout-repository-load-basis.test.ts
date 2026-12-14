// __tests__/supabase/workout-repository-load-basis.test.ts
// d22 (load basis) at the repository — the write per mode, the exact
// undo, the ownership scope, chunking, and what is never touched.
//
// The Supabase query builder is faked as two in-memory tables
// (logged_exercises with their sets riding as a LEFT join, and
// logged_sets on their own) spied on the client, not vi.mock'd (T2).
// The fake honours `.range()` the way PostgREST does. Nothing here
// touches a database.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkoutService } from '../../services/workoutService';
import {
  halfWeightKg,
  selectLoadBasisRows,
  summarizeLoadBasisRows,
  workoutRepository,
  type LoadBasisCandidateRow,
  type LoadBasisSnapshot,
} from '../../utils/supabase/repositories';
import { supabase } from '../../utils/supabase/client';
import { rowSetupLabel } from '../../services/setupPlan';

// ── the in-memory tables ──────────────────────────────────────────────

interface DbSet {
  id: string;
  /** The set's weight in kg, or null for a bodyweight set. */
  weight: number | null;
}

interface DbRow {
  id: string;
  session_id: string;
  exercise_id: string;
  setup_label: string | null;
  tags: string[] | null;
  load_basis: string | null;
  setIds: string[];
  owner: 'user-1' | 'someone-else';
}

let rows: DbRow[];
let sets: DbSet[];
/** Every logged_exercises update: payload + the ids it named. */
let basisUpdates: Array<{ basis: string; ids: string[] }>;
/** Every logged_sets update: payload + the ids it named. */
let setUpdates: Array<{ weight: number; ids: string[] }>;
/** Ids (row or set) whose chunk write should fail (D8). */
let failOnIds: Set<string>;
let candidateSelects: Array<{ from: number; to: number }>;

const PAGE = 500;

function addRow(
  id: string,
  opts: {
    session?: string;
    label?: string | null;
    basis?: string | null;
    owner?: 'user-1' | 'someone-else';
    weights?: Array<number | null>;
  } = {},
): DbRow {
  const weights = opts.weights ?? [27.2155];
  const setIds = weights.map((weight, idx) => {
    const setId = `${id}-set-${idx}`;
    sets.push({ id: setId, weight });
    return setId;
  });
  const row: DbRow = {
    id,
    session_id: opts.session ?? `session-${id}`,
    exercise_id: 'ex-bss',
    setup_label: opts.label === undefined ? null : opts.label,
    tags: [],
    load_basis: opts.basis === undefined ? 'per-side' : opts.basis,
    setIds,
    owner: opts.owner ?? 'user-1',
  };
  rows.push(row);
  return row;
}

/** Row in the SHAPE the paged select returns (sets as a LEFT join). */
function wire(r: DbRow): LoadBasisCandidateRow {
  return {
    id: r.id,
    session_id: r.session_id,
    setup_label: r.setup_label,
    tags: r.tags,
    load_basis: r.load_basis,
    logged_sets: r.setIds.map((id) => ({ id, weight: sets.find((s) => s.id === id)?.weight ?? null })),
  };
}

function installSupabase() {
  candidateSelects = [];
  vi.spyOn(supabase.auth, 'getUser').mockResolvedValue({
    data: { user: { id: 'user-1' } as never },
    error: null,
  });

  vi.spyOn(supabase, 'from').mockImplementation((name: string) => {
    if (name === 'exercises') {
      return {
        select: vi.fn(() => ({
          or: vi.fn(() =>
            Promise.resolve({
              data: [{ id: 'ex-bss', name: 'Bulgarian Split Squat' }],
              error: null,
            }),
          ),
        })),
      } as never;
    }
    if (name === 'logged_sets') {
      return {
        select: vi.fn(() => {
          const state = { ids: null as string[] | null, from: 0, to: PAGE - 1, paged: false };
          const builder = {
            in(_col: string, ids: string[]) {
              state.ids = ids;
              return builder;
            },
            eq() {
              return builder;
            },
            order() {
              return builder;
            },
            range(from: number, to: number) {
              state.from = from;
              state.to = to;
              state.paged = true;
              return builder;
            },
            then(resolve: (v: unknown) => void) {
              // The ownership read: only sets whose parent row is the lifter's.
              const mine = (state.ids ?? []).filter((id) =>
                rows.some((r) => r.owner === 'user-1' && r.setIds.includes(id)),
              );
              return Promise.resolve({ data: mine.map((id) => ({ id })), error: null }).then(resolve);
            },
          };
          return builder;
        }),
        update: vi.fn((payload: { weight: number }) => ({
          in: vi.fn((_col: string, ids: string[]) => {
            if (ids.some((id) => failOnIds.has(id))) {
              return Promise.resolve({ data: null, error: { message: 'network dropped mid-chunk' } });
            }
            setUpdates.push({ weight: payload.weight, ids });
            for (const set of sets) if (ids.includes(set.id)) set.weight = payload.weight;
            return Promise.resolve({ data: null, error: null });
          }),
        })),
      } as never;
    }
    if (name !== 'logged_exercises') throw new Error(`Unexpected table: ${name}`);

    return {
      select: vi.fn(() => {
        const state = {
          inCol: null as string | null,
          ids: null as string[] | null,
          from: 0,
          to: PAGE - 1,
          paged: false,
        };
        const builder = {
          in(col: string, ids: string[]) {
            state.inCol = col;
            state.ids = ids;
            return builder;
          },
          eq() {
            return builder;
          },
          order() {
            return builder;
          },
          range(from: number, to: number) {
            state.from = from;
            state.to = to;
            state.paged = true;
            return builder;
          },
          then(resolve: (v: unknown) => void) {
            if (state.paged) candidateSelects.push({ from: state.from, to: state.to });
            const mine = rows.filter((r) => {
              if (r.owner !== 'user-1') return false;
              if (state.ids === null) return true;
              return state.inCol === 'exercise_id'
                ? state.ids.includes(r.exercise_id)
                : state.ids.includes(r.id);
            });
            const data = state.paged ? mine.slice(state.from, state.to + 1).map(wire) : mine.map((r) => ({ id: r.id }));
            return Promise.resolve({ data, error: null }).then(resolve);
          },
        };
        return builder;
      }),
      update: vi.fn((payload: { load_basis: string }) => ({
        in: vi.fn((_col: string, ids: string[]) => {
          if (ids.some((id) => failOnIds.has(id))) {
            return Promise.resolve({ data: null, error: { message: 'network dropped mid-chunk' } });
          }
          basisUpdates.push({ basis: payload.load_basis, ids });
          for (const r of rows) if (ids.includes(r.id)) r.load_basis = payload.load_basis;
          return Promise.resolve({ data: null, error: null });
        }),
      })),
    } as never;
  });
}

const snapshotOf = (res: Awaited<ReturnType<typeof WorkoutService.changeSetupLoadBasisTracked>>): LoadBasisSnapshot => {
  if (!res.success) throw new Error(res.error.message);
  const { mode, changedRows, changedSets } = res.data;
  return { mode, changedRows, changedSets };
};

beforeEach(() => {
  rows = [];
  sets = [];
  basisUpdates = [];
  setUpdates = [];
  failOnIds = new Set();
  installSupabase();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── the pre-write read ────────────────────────────────────────────────

describe('d22 — readSetupLoadBasis: the setup\'s per-side rows, all time, counted at read', () => {
  it('counts rows, distinct sessions, weighted sets, bodyweight sets — only per-side rows of the asked setup, only the lifter\'s own', async () => {
    addRow('a', { session: 's1', weights: [27.2155, 27.2155, 27.2155] });
    addRow('b', { session: 's2', weights: [27.2155, null] });
    addRow('same-session', { session: 's2', weights: [27.2155] });
    addRow('total-row', { basis: 'total', weights: [27.2155] });
    addRow('legacy-basis', { basis: null, weights: [27.2155] });
    addRow('other-label', { label: 'front foot elevated', weights: [20] });
    addRow('theirs', { owner: 'someone-else', weights: [27.2155] });

    const res = await WorkoutService.readSetupLoadBasis('Bulgarian Split Squat', null);

    expect(res).toEqual({
      success: true,
      data: { rows: 3, sessions: 2, sets: 5, bodyweightSets: 1 },
    });
  });

  it('pages past the 1,000-row cap like the relabel read', async () => {
    for (let i = 0; i < 1234; i++) addRow(`p-${i}`, { weights: [27.2155] });
    const res = await WorkoutService.readSetupLoadBasis('Bulgarian Split Squat', null);
    expect(res.success && res.data.rows).toBe(1234);
    expect(candidateSelects).toEqual([
      { from: 0, to: PAGE - 1 },
      { from: PAGE, to: 2 * PAGE - 1 },
      { from: 2 * PAGE, to: 3 * PAGE - 1 },
    ]);
  });

  it('pure helpers: selectLoadBasisRows keeps per-side matches only; summarizeLoadBasisRows counts; halfWeightKg rounds to 2 decimals', () => {
    const resolve = (r: { setup_label: string | null; tags: string[] | null }) =>
      rowSetupLabel({ exerciseName: 'X', setupLabel: r.setup_label, tags: r.tags, sets: [] });
    const candidate = (id: string, basis: string | null, label: string | null = null) =>
      ({ id, session_id: 's', setup_label: label, tags: [], load_basis: basis, logged_sets: [{ id: `${id}-set`, weight: 27.2155 }] });
    const matched = selectLoadBasisRows(
      [candidate('per-side', 'per-side'), candidate('total', 'total'), candidate('legacy', null), candidate('named', 'per-side', 'wide')],
      null,
      resolve,
    );
    expect(matched.map((m) => m.id)).toEqual(['per-side']);
    expect(matched[0].previousBasis).toBe('per-side');
    expect(summarizeLoadBasisRows(matched)).toEqual({ rows: 1, sessions: 1, sets: 1, bodyweightSets: 0 });
    expect(halfWeightKg(27.2155)).toBe(13.61);
    expect(halfWeightKg(2.5)).toBe(1.25);
    expect(halfWeightKg(2.53)).toBe(1.27);
  });
});

// ── read-as-total ─────────────────────────────────────────────────────

describe('d22 — read-as-total: the typed numbers stay, the rows become total, rows on total are never touched', () => {
  it('writes load_basis = total by row id, chunked, and reports every row with its previous basis; the sets are not written', async () => {
    for (let i = 0; i < 250; i++) addRow(`r-${i}`, { weights: [27.2155, 27.2155] });
    addRow('total-row', { basis: 'total' });
    addRow('theirs', { owner: 'someone-else' });

    const res = await WorkoutService.changeSetupLoadBasisTracked(
      'Bulgarian Split Squat',
      null,
      'read-as-total',
    );

    expect(res.success && res.data.complete).toBe(true);
    expect(res.success && res.data.rows).toBe(250);
    expect(res.success && res.data.sets).toBe(500);
    expect(res.success && res.data.changedRows).toHaveLength(250);
    expect(res.success && res.data.changedRows[0]).toEqual({ id: 'r-0', previousBasis: 'per-side' });
    expect(res.success && res.data.changedSets).toEqual([]);
    // Three chunks of 100, 100, 50 — each one update naming its ids.
    expect(basisUpdates.map((u) => u.ids.length)).toEqual([100, 100, 50]);
    expect(basisUpdates.every((u) => u.basis === 'total')).toBe(true);
    expect(setUpdates).toEqual([]);
    // Only the lifter's own per-side rows moved.
    expect(rows.find((r) => r.id === 'r-0')?.load_basis).toBe('total');
    expect(rows.find((r) => r.id === 'total-row')?.load_basis).toBe('total');
    expect(rows.find((r) => r.id === 'total-row') && !basisUpdates.some((u) => u.ids.includes('total-row'))).toBe(true);
    expect(rows.find((r) => r.id === 'theirs')?.load_basis).toBe('per-side');
    expect(sets[0].weight).toBe(27.2155);
  });

  it('matches the label case-insensitively through legacy tags and leaves other setups alone', async () => {
    addRow('tagged', { label: null, weights: [20] });
    rows[0].tags = ['front-foot-elevated'];
    addRow('named', { label: 'Front Foot Elevated', weights: [20] });
    addRow('plain', { label: '', weights: [20] });

    const res = await WorkoutService.changeSetupLoadBasisTracked(
      'Bulgarian Split Squat',
      'front foot elevated',
      'read-as-total',
    );
    expect(res.success && res.data.changedRows.map((r: { id: string }) => r.id).sort()).toEqual(['named', 'tagged']);
    expect(rows.find((r) => r.id === 'plain')?.load_basis).toBe('per-side');
  });

  it('an empty history is an empty result with no write', async () => {
    const res = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'read-as-total');
    expect(res).toEqual({
      success: true,
      data: {
        mode: 'read-as-total',
        rows: 0,
        sessions: 0,
        sets: 0,
        bodyweightSets: 0,
        changedRows: [],
        changedSets: [],
        complete: true,
        failed: [],
      },
    });
    expect(basisUpdates).toEqual([]);
  });
});

// ── halve-numbers ─────────────────────────────────────────────────────

describe('d22 — halve-numbers: the rows keep per-side, every weighted set is halved by set id; a bodyweight set is skipped and counted', () => {
  it('halves every logged set (kg, 2 decimals) by set id in chunks grouped by value; rows keep their basis; the snapshot carries each previous weight', async () => {
    for (let i = 0; i < 60; i++) addRow(`r-${i}`, { weights: [27.2155, 27.2155] });
    addRow('bodyweight', { weights: [null, 12.5] });
    addRow('total-row', { basis: 'total', weights: [27.2155] });

    const res = await WorkoutService.changeSetupLoadBasisTracked(
      'Bulgarian Split Squat',
      null,
      'halve-numbers',
    );

    expect(res.success && res.data.complete).toBe(true);
    expect(res.success && res.data.sets).toBe(121);
    expect(res.success && res.data.bodyweightSets).toBe(1);
    expect(res.success && res.data.changedRows).toHaveLength(61);
    expect(res.success && res.data.changedSets).toHaveLength(121);
    expect(res.success && res.data.changedSets[0]).toEqual({ id: 'r-0-set-0', previousWeight: 27.2155 });
    // 120 sets of one weight + 1 of another: written value by value.
    expect(setUpdates.map((u) => [u.weight, u.ids.length])).toEqual([
      [13.61, 100],
      [13.61, 20],
      [6.25, 1],
    ]);
    expect(sets.find((s) => s.id === 'r-0-set-0')?.weight).toBe(13.61);
    expect(sets.find((s) => s.id === 'bodyweight-set-0')?.weight).toBeNull();
    expect(sets.find((s) => s.id === 'total-row-set-0')?.weight).toBe(27.2155);
    expect(basisUpdates).toEqual([]);
    expect(rows.find((r) => r.id === 'r-0')?.load_basis).toBe('per-side');
  });

  it('D8: a failed set chunk stops the loop, reports what landed and the rows left, complete: false', async () => {
    for (let i = 0; i < 150; i++) addRow(`r-${i}`, { weights: [27.2155] });
    failOnIds.add('r-149-set-0');

    const res = await WorkoutService.changeSetupLoadBasisTracked(
      'Bulgarian Split Squat',
      null,
      'halve-numbers',
    );

    expect(res.success && res.data.complete).toBe(false);
    // The first chunk (100 sets) landed; the second chunk's single
    // value write failed whole, so its 50 rows are the ones left.
    expect(res.success && res.data.changedSets).toHaveLength(100);
    expect(res.success && res.data.changedRows).toHaveLength(100);
    expect(res.success && res.data.failed).toEqual(
      Array.from({ length: 50 }, (_, i) => `r-${100 + i}`),
    );
    expect(sets.find((s) => s.id === 'r-100-set-0')?.weight).toBe(27.2155);
    expect(sets.find((s) => s.id === 'r-99-set-0')?.weight).toBe(13.61);
  });

  it('D8: a failed basis chunk stops the loop and names every row left untouched', async () => {
    for (let i = 0; i < 150; i++) addRow(`r-${i}`, { weights: [27.2155] });
    failOnIds.add('r-120');

    const res = await WorkoutService.changeSetupLoadBasisTracked(
      'Bulgarian Split Squat',
      null,
      'read-as-total',
    );

    expect(res.success && res.data.complete).toBe(false);
    expect(res.success && res.data.changedRows).toHaveLength(100);
    // The second chunk's write failed whole: its 50 rows are the ones left.
    expect(res.success && res.data.failed).toEqual(
      Array.from({ length: 50 }, (_, i) => `r-${100 + i}`),
    );
    expect(rows.find((r) => r.id === 'r-99')?.load_basis).toBe('total');
    expect(rows.find((r) => r.id === 'r-100')?.load_basis).toBe('per-side');
  });
});

// ── the exact undo ────────────────────────────────────────────────────

describe('d22 — restoreSetupLoadBasis: every previous value back by id, for the lifter\'s own rows only', () => {
  it('read-as-total then undo puts per-side back on every row, exactly', async () => {
    addRow('a');
    addRow('b');
    const write = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'read-as-total');
    expect(rows.find((r) => r.id === 'a')?.load_basis).toBe('total');

    const undo = await WorkoutService.restoreSetupLoadBasis(snapshotOf(write));

    expect(undo).toEqual({ success: true, data: 2 });
    expect(rows.find((r) => r.id === 'a')?.load_basis).toBe('per-side');
    expect(rows.find((r) => r.id === 'b')?.load_basis).toBe('per-side');
    expect(setUpdates).toEqual([]);
  });

  it('halve-numbers then undo puts every previous weight back exactly, by set id, chunked per value', async () => {
    for (let i = 0; i < 120; i++) addRow(`r-${i}`, { weights: [i % 2 === 0 ? 27.2155 : 20.5] });
    const before = sets.map((s) => s.weight);
    const write = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'halve-numbers');
    setUpdates = [];

    const undo = await WorkoutService.restoreSetupLoadBasis(snapshotOf(write));

    // 120 set weights + the 120 rows' basis (per-side, as it was).
    expect(undo).toEqual({ success: true, data: 240 });
    expect(sets.map((s) => s.weight)).toEqual(before);
    // Two values, written back per value within each chunk of 100:
    // 60 of 27.2155 + 60 of 20.5 across all writes.
    const perValue = new Map<number, number>();
    for (const u of setUpdates) perValue.set(u.weight, (perValue.get(u.weight) ?? 0) + u.ids.length);
    expect([...perValue.entries()].sort()).toEqual([
      [20.5, 60],
      [27.2155, 60],
    ]);
    // The rows' basis (per-side, as it was) goes back too: 100 + 20.
    expect(basisUpdates.map((u) => [u.basis, u.ids.length])).toEqual([
      ['per-side', 100],
      ['per-side', 20],
    ]);
  });

  it('never writes a row or set the lifter does not own, even if a snapshot names one', async () => {
    addRow('mine');
    const theirs = addRow('theirs', { owner: 'someone-else' });
    const snapshot: LoadBasisSnapshot = {
      mode: 'halve-numbers',
      changedRows: [{ id: 'mine', previousBasis: 'per-side' }, { id: 'theirs', previousBasis: 'per-side' }],
      changedSets: [
        { id: 'mine-set-0', previousWeight: 1 },
        { id: theirs.setIds[0], previousWeight: 1 },
      ],
    };
    const undo = await WorkoutService.restoreSetupLoadBasis(snapshot);
    expect(undo).toEqual({ success: true, data: 2 });
    expect(setUpdates.every((u) => u.ids.every((id) => !id.startsWith('theirs')))).toBe(true);
    expect(sets.find((s) => s.id === theirs.setIds[0])?.weight).toBe(27.2155);
  });

  it('an empty snapshot restores nothing and writes nothing', async () => {
    const undo = await WorkoutService.restoreSetupLoadBasis({ mode: 'read-as-total', changedRows: [], changedSets: [] });
    expect(undo).toEqual({ success: true, data: 0 });
    expect(basisUpdates).toEqual([]);
    expect(setUpdates).toEqual([]);
  });
});

// ── the barbell no-op (the service seam) ──────────────────────────────

describe('d22 — a barbell has no per-side rows: the empty result without a repository call', () => {
  it('short-circuits before the repository for a barbell movement', async () => {
    const spy = vi.spyOn(workoutRepository, 'changeSetupLoadBasisTracked');
    const res = await WorkoutService.changeSetupLoadBasisTracked('Barbell Back Squat', null, 'read-as-total');
    expect(res.success && res.data.rows).toBe(0);
    expect(res.success && res.data.changedRows).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});
