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
  scopeLoadBasisRows,
  selectLoadBasisRows,
  summarizeLoadBasisRows,
  summarizeLoadBasisSessions,
  workoutRepository,
  type LoadBasisCandidateRow,
  type LoadBasisSnapshot,
} from '../../utils/supabase/repositories';
import { supabase } from '../../utils/supabase/client';
import { rowLoadBasis, rowSetupLabel } from '../../services/setupPlan';

// ── the in-memory tables ──────────────────────────────────────────────

interface DbSet {
  id: string;
  /** The set's weight in kg, or null for a bodyweight set. */
  weight: number | null;
  /** The set's reps (d26: the per-session top set reads them). */
  reps?: number | null;
}

interface DbRow {
  id: string;
  session_id: string;
  exercise_id: string;
  setup_label: string | null;
  tags: string[] | null;
  load_basis: string | null;
  /** The session's start, as the embedded join would return it (d26). */
  started_at: string | null;
  setIds: string[];
  owner: 'user-1' | 'someone-else';
}

let rows: DbRow[];
let sets: DbSet[];
/** Every logged_exercises update: payload + the ids it named. */
let basisUpdates: Array<{ basis: string | null; ids: string[] }>;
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
    /** d26: legacy sides tags on the row (default: none). */
    tags?: string[];
    /** d26: the session's start (ISO). */
    startedAt?: string;
    /** d26: the sets' reps, aligned with `weights`. */
    reps?: Array<number | null>;
  } = {},
): DbRow {
  const weights = opts.weights ?? [27.2155];
  const setIds = weights.map((weight, idx) => {
    const setId = `${id}-set-${idx}`;
    sets.push({ id: setId, weight, reps: opts.reps?.[idx] ?? null });
    return setId;
  });
  const row: DbRow = {
    id,
    session_id: opts.session ?? `session-${id}`,
    exercise_id: 'ex-bss',
    setup_label: opts.label === undefined ? null : opts.label,
    tags: opts.tags ?? [],
    load_basis: opts.basis === undefined ? 'per-side' : opts.basis,
    started_at: opts.startedAt ?? null,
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
    logged_sets: r.setIds.map((id) => {
      const set = sets.find((s) => s.id === id);
      return { id, weight: set?.weight ?? null, reps: set?.reps ?? null };
    }),
    sessions: { started_at: r.started_at },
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
      update: vi.fn((payload: { load_basis: string | null }) => ({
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

    // d26: the read also lists the sessions those rows belong to (no
    // stored start in this fixture, so in meeting order).
    expect(res).toMatchObject({
      success: true,
      data: {
        rows: 3,
        sessions: 2,
        sets: 5,
        bodyweightSets: 1,
        sessionList: [
          { sessionId: 's1', startedAt: '', sets: 3, weightedSets: 3, latestWeightKg: 27.2155, latestReps: null },
          { sessionId: 's2', startedAt: '', sets: 3, weightedSets: 2, latestWeightKg: 27.2155, latestReps: null },
        ],
        // Q47: the setup's total-basis history (the explicit total row
        // and the legacy row that resolves to total) rides in the read.
        totalSummary: { rows: 2, sessions: 2, sets: 2, bodyweightSets: 0 },
        totalSessionList: [
          { sessionId: 'session-total-row', startedAt: '', sets: 1, weightedSets: 1, latestWeightKg: 27.2155, latestReps: null },
          { sessionId: 'session-legacy-basis', startedAt: '', sets: 1, weightedSets: 1, latestWeightKg: 27.2155, latestReps: null },
        ],
      },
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

// ── d26: tagged legacy rows, the null undo, the per-session scope ─────

describe('d26 — a tagged row with no column is a per-side row: it matches, is written, and its undo writes null', () => {
  it('counts a tagged row (no column, a sides tag) and leaves out a row with neither column nor sides tag, and a row whose column says total', async () => {
    addRow('tagged', { basis: null, tags: ['per-side'], session: 's1', weights: [27.2155, 27.2155] });
    addRow('untagged', { basis: null, tags: [], session: 's2', weights: [27.2155] });
    addRow('tagged-but-total-column', { basis: 'total', tags: ['per-side'], session: 's3', weights: [27.2155] });
    addRow('tagged-other-setup', { basis: null, tags: ['per-leg', 'front foot elevated'], session: 's4', weights: [27.2155] });

    const res = await WorkoutService.readSetupLoadBasis('Bulgarian Split Squat', null);

    expect(res.success && res.data.rows).toBe(1);
    expect(res.success && res.data.sets).toBe(2);
    expect(res.success && res.data.sessionList?.map((session) => session.sessionId)).toEqual(['s1']);
  });

  it('read-as-total writes total on the tagged row by id (its tag is left alone); the undo writes null for it and per-side for a column row', async () => {
    addRow('tagged', { basis: null, tags: ['per-side'], session: 's1', weights: [27.2155] });
    addRow('column', { basis: 'per-side', session: 's2', weights: [27.2155] });

    const res = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'read-as-total');

    expect(res.success && res.data.changedRows).toEqual([
      { id: 'tagged', previousBasis: null },
      { id: 'column', previousBasis: 'per-side' },
    ]);
    expect(basisUpdates).toEqual([{ basis: 'total', ids: ['tagged', 'column'] }]);
    expect(rows.find((r) => r.id === 'tagged')?.load_basis).toBe('total');
    expect(rows.find((r) => r.id === 'tagged')?.tags).toEqual(['per-side']);

    const undo = await WorkoutService.restoreSetupLoadBasis(snapshotOf(res));
    expect(undo).toEqual({ success: true, data: 2 });
    // Grouped by previous basis, null its own group, written as null (never 'total').
    expect(basisUpdates.slice(1)).toEqual([
      { basis: null, ids: ['tagged'] },
      { basis: 'per-side', ids: ['column'] },
    ]);
    expect(rows.find((r) => r.id === 'tagged')?.load_basis).toBeNull();
    expect(rows.find((r) => r.id === 'column')?.load_basis).toBe('per-side');
  });

  it('halve-numbers halves the tagged row\u2019s sets by set id and writes no row; the undo puts the weights back', async () => {
    addRow('tagged', { basis: null, tags: ['per-side'], session: 's1', weights: [27.2155, 27.2155] });

    const res = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'halve-numbers');

    expect(res.success && res.data.changedRows).toEqual([{ id: 'tagged', previousBasis: null }]);
    expect(basisUpdates).toEqual([]);
    expect(setUpdates).toEqual([{ weight: 13.61, ids: ['tagged-set-0', 'tagged-set-1'] }]);
    expect(rows[0].load_basis).toBeNull();

    const undo = await WorkoutService.restoreSetupLoadBasis(snapshotOf(res));
    // The row (its unchanged null basis written back as null) plus its two sets.
    expect(undo).toEqual({ success: true, data: 3 });
    expect(sets.map((set) => set.weight)).toEqual([27.2155, 27.2155]);
    expect(basisUpdates).toEqual([{ basis: null, ids: ['tagged'] }]);
    expect(rows[0].load_basis).toBeNull();
  });

  it('a row with neither column nor sides tag never matches, in either mode', async () => {
    addRow('plain-legacy', { basis: null, tags: [], session: 's1', weights: [27.2155] });

    const asTotal = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'read-as-total');
    const halved = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'halve-numbers');

    expect(asTotal.success && asTotal.data.rows).toBe(0);
    expect(halved.success && halved.data.rows).toBe(0);
    expect(basisUpdates).toEqual([]);
    expect(setUpdates).toEqual([]);
  });
});

describe('d26 — the scope: only the sessions it lists are written or counted; null and absent behave the same', () => {
  const threeSessions = () => {
    addRow('a1', { session: 's1', startedAt: '2026-12-13T10:00:00Z', weights: [27.2155, 27.2155], reps: [8, 10] });
    addRow('b1', { session: 's2', startedAt: '2026-12-08T10:00:00Z', weights: [25, 25] });
    addRow('b2', { session: 's2', startedAt: '2026-12-08T10:00:00Z', weights: [30, null] });
    addRow('c1', { session: 's3', startedAt: '2026-11-21T10:00:00Z', weights: [27.2155] });
  };

  it('the read lists the sessions newest first, each with its counts and its top set (heaviest set, its reps)', async () => {
    threeSessions();
    const res = await WorkoutService.readSetupLoadBasis('Bulgarian Split Squat', null);
    expect(res.success && res.data.sessionList).toEqual([
      { sessionId: 's1', startedAt: '2026-12-13T10:00:00Z', sets: 2, weightedSets: 2, latestWeightKg: 27.2155, latestReps: 10 },
      { sessionId: 's2', startedAt: '2026-12-08T10:00:00Z', sets: 4, weightedSets: 3, latestWeightKg: 30, latestReps: null },
      { sessionId: 's3', startedAt: '2026-11-21T10:00:00Z', sets: 1, weightedSets: 1, latestWeightKg: 27.2155, latestReps: null },
    ]);
  });

  it('pure helpers: equal weight, more reps wins the top set; an empty scope keeps none, null and undefined keep all', () => {
    const resolve = (r: { setup_label: string | null; tags: string[] | null }) =>
      rowSetupLabel({ exerciseName: 'X', setupLabel: r.setup_label, tags: r.tags, sets: [] });
    const candidate = (id: string, sessionId: string, reps: Array<number | null>) => ({
      id,
      session_id: sessionId,
      setup_label: null,
      tags: [],
      load_basis: 'per-side',
      logged_sets: reps.map((reps_, idx) => ({ id: `${id}-${idx}`, weight: 20, reps: reps_ })),
      sessions: { started_at: '2026-12-01T00:00:00Z' },
    });
    expect(summarizeLoadBasisSessions([candidate('a', 's', [6, 12, 8]), candidate('b', 's', [9])])).toEqual([
      { sessionId: 's', startedAt: '2026-12-01T00:00:00Z', sets: 4, weightedSets: 4, latestWeightKg: 20, latestReps: 12 },
    ]);
    const matched = selectLoadBasisRows(
      [candidate('a', 's1', [1]), candidate('b', 's2', [1]), candidate('c', 's3', [1])],
      null,
      resolve,
    );
    expect(scopeLoadBasisRows(matched, null).map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(scopeLoadBasisRows(matched, undefined).map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(scopeLoadBasisRows(matched, { sessionIds: [] })).toEqual([]);
    expect(scopeLoadBasisRows(matched, { sessionIds: ['s3', 's1'] }).map((m) => m.id)).toEqual(['a', 'c']);
  });

  it('pure selection: the service\u2019s resolver (rowLoadBasis: the column, else the sides tag) is what makes a tagged legacy row match; without one the column alone decides', () => {
    const resolve = (r: { setup_label: string | null; tags: string[] | null }) =>
      rowSetupLabel({ exerciseName: 'X', setupLabel: r.setup_label, tags: r.tags, sets: [] });
    const resolveBasis = (r: { setup_label: string | null; tags: string[] | null; load_basis: string | null }) =>
      rowLoadBasis({ exerciseName: 'X', setupLabel: r.setup_label, loadBasis: r.load_basis, tags: r.tags, sets: [] });
    const tagged = { id: 'tagged', session_id: 's', setup_label: null, tags: ['per-side'], load_basis: null, logged_sets: [{ id: 'set', weight: 27.2155 }] };
    const untagged = { ...tagged, id: 'untagged', tags: [] };
    const columnTotal = { ...tagged, id: 'column-total', load_basis: 'total' };
    const columnSide = { ...tagged, id: 'column-side', tags: [], load_basis: 'per-side' };

    // No resolver (d22's rule): the column alone.
    expect(selectLoadBasisRows([tagged, untagged, columnTotal, columnSide], null, resolve).map((m) => m.id)).toEqual(['column-side']);
    // The service's resolver: the tag reads per hand, the column still wins over the tag.
    const matched = selectLoadBasisRows([tagged, untagged, columnTotal, columnSide], null, resolve, resolveBasis);
    expect(matched.map((m) => m.id)).toEqual(['tagged', 'column-side']);
    expect(matched.map((m) => m.previousBasis)).toEqual([null, 'per-side']);
  });

  it('a scope with two of three sessions writes and counts only those two, and its undo touches only those two', async () => {
    threeSessions();
    const res = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'read-as-total', {
      sessionIds: ['s1', 's3'],
    });

    expect(res.success && res.data.rows).toBe(2);
    expect(res.success && res.data.sessions).toBe(2);
    expect(res.success && res.data.sets).toBe(3);
    expect(res.success && res.data.changedRows.map((r) => r.id)).toEqual(['a1', 'c1']);
    expect(basisUpdates).toEqual([{ basis: 'total', ids: ['a1', 'c1'] }]);
    expect(rows.find((r) => r.id === 'b1')?.load_basis).toBe('per-side');
    expect(rows.find((r) => r.id === 'b2')?.load_basis).toBe('per-side');

    const undo = await WorkoutService.restoreSetupLoadBasis(snapshotOf(res));
    expect(undo).toEqual({ success: true, data: 2 });
    expect(basisUpdates.slice(1)).toEqual([{ basis: 'per-side', ids: ['a1', 'c1'] }]);
  });

  it('a halving scope halves only the listed sessions\u2019 sets, by set id', async () => {
    threeSessions();
    const res = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'halve-numbers', {
      sessionIds: ['s2'],
    });
    expect(res.success && res.data.sets).toBe(3);
    expect(setUpdates).toEqual([
      { weight: 12.5, ids: ['b1-set-0', 'b1-set-1'] },
      { weight: 15, ids: ['b2-set-0'] },
    ]);
    expect(res.success && res.data.changedRows.map((r) => r.id)).toEqual(['b1', 'b2']);
    expect(sets.find((set) => set.id === 'a1-set-0')?.weight).toBe(27.2155);
  });

  it('null and absent scope behave the same: every matched session, the same report', async () => {
    threeSessions();
    const withNull = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'read-as-total', null);
    expect(withNull.success && withNull.data.rows).toBe(4);
    expect(withNull.success && withNull.data.sessions).toBe(3);
    expect(withNull.success && withNull.data.changedRows).toHaveLength(4);

    // Put the rows back and run again with no scope at all.
    for (const row of rows) row.load_basis = 'per-side';
    basisUpdates = [];
    const absent = await WorkoutService.changeSetupLoadBasisTracked('Bulgarian Split Squat', null, 'read-as-total');
    expect(absent).toEqual(withNull);
    expect(basisUpdates).toEqual([{ basis: 'total', ids: ['a1', 'b1', 'b2', 'c1'] }]);
  });


describe('Q47 — the other direction: total history read as per hand, or totals kept with doubled numbers', () => {
  it('read-as-per-side flips total rows to per-side and keeps the numbers; per-side rows are untouched; the snapshot keeps the total basis', async () => {
    addRow('t1', { basis: 'total', weights: [37.5, 37.5] });
    addRow('p1', { basis: 'per-side', weights: [10] });

    const res = await WorkoutService.changeSetupLoadBasisTracked(
      'Bulgarian Split Squat',
      null,
      'read-as-per-side',
    );

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.mode).toBe('read-as-per-side');
    expect(res.data.rows).toBe(1);
    expect(res.data.sets).toBe(2);
    expect(res.data.changedRows).toEqual([{ id: 't1', previousBasis: 'total' }]);
    expect(res.data.changedSets).toEqual([]);
    expect(basisUpdates).toEqual([{ basis: 'per-side', ids: ['t1'] }]);
    expect(setUpdates).toEqual([]);
    expect(sets.map((x) => x.weight)).toEqual([37.5, 37.5, 10]);
    expect(rows.find((r) => r.id === 'p1')?.load_basis).toBe('per-side');
  });

  it('double-numbers keeps total rows and doubles every weighted set by id; the snapshot carries each previous weight', async () => {
    addRow('t1', { basis: 'total', weights: [37.5, 38] });
    addRow('p1', { basis: 'per-side', weights: [10] });

    const res = await WorkoutService.changeSetupLoadBasisTracked(
      'Bulgarian Split Squat',
      null,
      'double-numbers',
    );

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.mode).toBe('double-numbers');
    expect(res.data.rows).toBe(1);
    expect(res.data.sets).toBe(2);
    expect(res.data.changedRows).toEqual([{ id: 't1', previousBasis: 'total' }]);
    expect(res.data.changedSets).toEqual([
      { id: 't1-set-0', previousWeight: 37.5 },
      { id: 't1-set-1', previousWeight: 38 },
    ]);
    expect(basisUpdates).toEqual([]);
    expect(sets.find((x) => x.id === 't1-set-0')?.weight).toBe(75);
    expect(sets.find((x) => x.id === 't1-set-1')?.weight).toBe(76);
    expect(sets.find((x) => x.id === 'p1-set-0')?.weight).toBe(10);
  });
});
});
