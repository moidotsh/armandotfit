// __tests__/supabase/workout-repository-continuity.test.ts
// SETUP CONTINUITY (Run A) at the repository — D4, D5, D8.
//
// The Supabase query builder is faked as an in-memory table (spied on
// the client, not vi.mock'd — T2) that honours `.range()` the way
// PostgREST does: a page past the cap comes back short. Nothing here
// touches a database.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkoutService } from '../../services/workoutService';
import {
  countMatchedRows,
  selectRelabelSnapshotRows,
  toSnapshotRow,
  workoutRepository,
  type RawSnapshotRow,
  type RelabelRowSnapshot,
} from '../../utils/supabase/repositories';
import { supabase } from '../../utils/supabase/client';
import { rowSetupLabel } from '../../services/setupPlan';

// ── the in-memory logged_exercises table ──────────────────────────────

interface DbRow {
  id: string;
  /** Every test row belongs to the one exercise the fake serves. */
  exercise_id: string;
  setup_label: string | null;
  tags: string[] | null;
  setCount: number;
  owner: 'user-1' | 'someone-else';
}

let table: DbRow[];
let updates: Array<{ payload: { setup_label: string }; ids: string[] }>;
/** Ids whose chunk write should fail (D8). */
let failOnIds: Set<string>;
let selectCalls: Array<{ from: number; to: number }>;
let idFilterBatches: string[][];

function row(
  id: string,
  setup_label: string | null,
  tags: string[] | null = [],
  setCount = 1,
  owner: 'user-1' | 'someone-else' = 'user-1',
): DbRow {
  return { id, exercise_id: 'ex-lat', setup_label, tags, setCount, owner };
}

/** Row in the SHAPE the paged select returns (sets as a LEFT join). */
function wire(r: DbRow): RawSnapshotRow {
  return {
    id: r.id,
    setup_label: r.setup_label,
    tags: r.tags,
    logged_sets: Array.from({ length: r.setCount }, () => ({ id: `${r.id}-set` })),
  };
}

const PAGE = 500;

function installSupabase() {
  selectCalls = [];
  idFilterBatches = [];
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
              data: [{ id: 'ex-lat', name: 'Lat Pulldown' }],
              error: null,
            }),
          ),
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
            selectCalls.push({ from: state.from, to: state.to });
            if (state.inCol === 'id' && state.ids !== null) {
              idFilterBatches.push(state.ids);
            }
            const mine = table.filter((r) => {
              if (r.owner !== 'user-1') return false;
              if (state.ids === null) return true;
              // `.in()` filters whichever column it named — the
              // exercise (the candidate read) or the row id (the
              // ownership read).
              return state.inCol === 'exercise_id'
                ? state.ids.includes(r.exercise_id)
                : state.ids.includes(r.id);
            });
            const page = state.paged
              ? mine.slice(state.from, state.to + 1).map(wire)
              : mine.map((r) => ({ id: r.id, setup_label: r.setup_label, tags: r.tags }));
            const data = page;
            return Promise.resolve({ data, error: null }).then(resolve);
          },
        };
        return builder;
      }),
      update: vi.fn((payload: { setup_label: string }) => ({
        in: vi.fn((_col: string, ids: string[]) => {
          if (ids.some((id) => failOnIds.has(id))) {
            return Promise.resolve({
              data: null,
              error: { message: 'network dropped mid-chunk' },
            });
          }
          updates.push({ payload, ids });
          for (const r of table) {
            if (ids.includes(r.id)) r.setup_label = payload.setup_label;
          }
          return Promise.resolve({ data: null, error: null });
        }),
      })),
    } as never;
  });
}

const resolveLabel = (r: { setup_label: string | null; tags: string[] | null }) =>
  // The real pure mapper: a null column derives from tags; '' is
  // explicitly plain. rowSetupLabel normalizes ('dual-pulley' ->
  // 'dual pulley'), exactly as the app reads a row.
  rowSetupLabel({
    exerciseName: 'Lat Pulldown',
    setupLabel: r.setup_label,
    tags: r.tags,
    sets: [],
  });

beforeEach(() => {
  table = [];
  updates = [];
  failOnIds = new Set();
  installSupabase();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── D4: exact count, paged past 1,000 ─────────────────────────────────

describe('D4 — countSetupRows counts every matching row all time, past the 1,000-row cap', () => {
  it('finds 1,234 plain rows across three pages (a single capped read would see 1,000)', async () => {
    for (let i = 0; i < 1234; i++) table.push(row(`p-${i}`, null, [], i % 3 === 0 ? 0 : 1));
    table.push(row('other', 'dual pulley', []));

    const res = await WorkoutService.countSetupRows('Lat Pulldown', null);

    expect(res).toEqual({
      success: true,
      data: { total: 1234, liftsWithSets: 1234 - 412 },
    });
    // Three pages: 0-499, 500-999, 1000-1499 (the last comes back short).
    expect(selectCalls).toEqual([
      { from: 0, to: PAGE - 1 },
      { from: PAGE, to: 2 * PAGE - 1 },
      { from: 2 * PAGE, to: 3 * PAGE - 1 },
    ]);
  });

  it('stops paging on the first short page and never reads past the end', async () => {
    for (let i = 0; i < 700; i++) table.push(row(`p-${i}`, null));
    await WorkoutService.countSetupRows('Lat Pulldown', null);
    expect(selectCalls).toHaveLength(2);
  });

  it('counts only the asked-for label, resolved case-insensitively through legacy tags', async () => {
    table.push(row('a', 'Dual Pulley'));
    table.push(row('b', '  dual   pulley '));
    table.push(row('c', null, ['dual-pulley']));
    table.push(row('d', 'single pulley'));
    table.push(row('e', '', ['dual-pulley'])); // explicitly plain — not the label
    table.push(row('f', 'dual pulley', [], 0)); // no sets

    const res = await WorkoutService.countSetupRows('Lat Pulldown', 'dual pulley');
    expect(res).toEqual({ success: true, data: { total: 4, liftsWithSets: 3 } });
  });

  it('never counts another lifter\'s rows', async () => {
    table.push(row('mine', 'dual pulley'));
    table.push(row('theirs', 'dual pulley', [], 1, 'someone-else'));
    const res = await WorkoutService.countSetupRows('Lat Pulldown', 'dual pulley');
    expect(res).toEqual({ success: true, data: { total: 1, liftsWithSets: 1 } });
  });
});

// ── D5: the snapshot before the write + the exact restore ─────────────

describe('D5 — relabelSetupTracked returns every changed row with the label it resolved to before', () => {
  it('snapshots BEFORE the write: the label each row RESOLVED to, a legacy row with a NULL column included', async () => {
    // The legacy row stores NULL but resolves to 'station 1' through its
    // tags — the snapshot must remember the resolved label, not NULL.
    table.push(row('legacy-tagged', null, ['station-1']));
    table.push(row('named', 'station 1'));
    table.push(row('untouched', 'dual pulley'));
    table.push(row('plain-stays', null, []));

    const res = await WorkoutService.relabelSetupTracked('Lat Pulldown', 'station 1', 'dual pulley');

    expect(res).toEqual({
      success: true,
      data: {
        total: 2,
        liftsWithSets: 2,
        changed: [
          { id: 'legacy-tagged', previousLabel: 'station 1' },
          { id: 'named', previousLabel: 'station 1' },
        ],
        complete: true,
        failed: [],
      },
    });
    expect(table.find((r) => r.id === 'plain-stays')?.setup_label).toBeNull();
    // The snapshot was taken before the write landed — the table now
    // holds the new label, the report holds the old one.
    expect(table.find((r) => r.id === 'named')?.setup_label).toBe('dual pulley');
  });

  it('a merge into a setup that already had rows reports ONLY the moved rows, never the target\'s own', async () => {
    // dual pulley already had 3 rows; station 2 has 2.
    table.push(row('dp-1', 'dual pulley'));
    table.push(row('dp-2', 'dual pulley'));
    table.push(row('dp-3', 'dual pulley', [], 0));
    table.push(row('st2-1', 'station 2'));
    table.push(row('st2-2', 'station 2'));

    const res = await WorkoutService.relabelSetupTracked('Lat Pulldown', 'station 2', 'dual pulley');

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.changed.map((c) => c.id)).toEqual(['st2-1', 'st2-2']);
    expect(res.data.changed.every((c) => c.previousLabel === 'station 2')).toBe(true);
    expect(res.data.total).toBe(2);
    expect(table.filter((r) => r.setup_label === 'dual pulley')).toHaveLength(5);
  });

  it('the two counts (D9): every matching row changes, a row with no sets included, and both numbers are carried', async () => {
    table.push(row('with-sets-a', 'station 2'));
    table.push(row('no-sets', 'station 2', [], 0));
    table.push(row('with-sets-b', 'station 2'));
    const res = await WorkoutService.relabelSetupTracked('Lat Pulldown', 'station 2', 'far column');
    expect(res.success && res.data).toMatchObject({ total: 3, liftsWithSets: 2 });
    expect(table.find((r) => r.id === 'no-sets')?.setup_label).toBe('far column');
  });

  it('pages past the cap for the write too: 1,050 matching rows all change and all are remembered', async () => {
    for (let i = 0; i < 1050; i++) table.push(row(`p-${i}`, 'station 2'));
    const res = await WorkoutService.relabelSetupTracked('Lat Pulldown', 'station 2', 'station 3');
    expect(res.success && res.data.changed).toHaveLength(1050);
    expect(table.every((r) => r.setup_label === 'station 3')).toBe(true);
    // 1,050 rows in chunks of 100 = 11 writes.
    expect(updates).toHaveLength(11);
  });
});

describe('D5 — restoreSetupLabels writes back BY ROW ID, touching only the rows that were changed', () => {
  it('after a MERGE into a setup that already had rows, the restore moves only the rows that were moved', async () => {
    // The setup that already had rows, then the merge.
    table.push(row('dp-1', 'dual pulley'));
    table.push(row('dp-2', 'dual pulley'));
    table.push(row('st2-1', 'station 2'));
    table.push(row('st2-2', 'station 2'));

    const relabel = await WorkoutService.relabelSetupTracked(
      'Lat Pulldown',
      'station 2',
      'dual pulley',
    );
    expect(relabel.success).toBe(true);
    if (!relabel.success) return;
    expect(table.filter((r) => r.setup_label === 'dual pulley')).toHaveLength(4);

    updates = [];
    const undo = await WorkoutService.restoreSetupLabels(relabel.data.changed);

    expect(undo).toEqual({ success: true, data: 2 });
    // Exactly the pre-merge state: the target's own rows are untouched.
    expect(table.map((r) => [r.id, r.setup_label])).toEqual([
      ['dp-1', 'dual pulley'],
      ['dp-2', 'dual pulley'],
      ['st2-1', 'station 2'],
      ['st2-2', 'station 2'],
    ]);
    // Only the two moved ids were ever named in a write.
    expect(updates).toEqual([
      { payload: { setup_label: 'station 2' }, ids: ['st2-1', 'st2-2'] },
    ]);
  });

  it('restores a LEGACY plain row (NULL column) as plain — written as empty string, never NULL', async () => {
    table.push(row('legacy-tagged', null, ['dual-pulley'])); // derives 'dual pulley' from tags
    table.push(row('named', 'dual pulley'));

    const relabel = await WorkoutService.relabelSetupTracked(
      'Lat Pulldown',
      'dual pulley',
      'far column',
    );
    expect(relabel.success).toBe(true);
    if (!relabel.success) return;
    // The legacy row's RESOLVED label is remembered, not its NULL column.
    expect(relabel.data.changed[0]).toEqual({ id: 'legacy-tagged', previousLabel: 'dual pulley' });

    // A row that was PLAIN before (null) is what the law names: make one.
    table.push(row('was-plain', null, []));
    await WorkoutService.relabelSetupTracked('Lat Pulldown', null, 'far column');
    const plainSnapshot: RelabelRowSnapshot[] = [{ id: 'was-plain', previousLabel: null }];

    updates = [];
    const undo = await WorkoutService.restoreSetupLabels(plainSnapshot);

    expect(undo).toEqual({ success: true, data: 1 });
    expect(updates).toEqual([{ payload: { setup_label: '' }, ids: ['was-plain'] }]);
    expect(table.find((r) => r.id === 'was-plain')?.setup_label).toBe('');
  });

  it('a restore spanning several previous labels writes each row its own label', async () => {
    table.push(row('a', 'station 2'));
    table.push(row('b', 'dual pulley'));
    table.push(row('c', null, []));
    await WorkoutService.relabelSetupTracked('Lat Pulldown', 'station 2', 'merged');
    await WorkoutService.relabelSetupTracked('Lat Pulldown', 'dual pulley', 'merged');
    await WorkoutService.relabelSetupTracked('Lat Pulldown', null, 'merged');
    expect(table.every((r) => r.setup_label === 'merged')).toBe(true);

    updates = [];
    const undo = await WorkoutService.restoreSetupLabels([
      { id: 'a', previousLabel: 'station 2' },
      { id: 'b', previousLabel: 'dual pulley' },
      { id: 'c', previousLabel: null },
    ]);

    expect(undo).toEqual({ success: true, data: 3 });
    expect(table.map((r) => [r.id, r.setup_label])).toEqual([
      ['a', 'station 2'],
      ['b', 'dual pulley'],
      ['c', ''],
    ]);
  });

  it('names only the lifter\'s OWN rows: an id the lifter does not own is never written', async () => {
    table.push(row('mine', 'dual pulley'));
    table.push(row('theirs', 'dual pulley', [], 1, 'someone-else'));
    updates = [];
    const undo = await WorkoutService.restoreSetupLabels([
      { id: 'mine', previousLabel: 'station 2' },
      { id: 'theirs', previousLabel: 'station 2' },
    ]);
    expect(undo).toEqual({ success: true, data: 1 });
    expect(updates).toEqual([{ payload: { setup_label: 'station 2' }, ids: ['mine'] }]);
  });

  it('restores in the same chunk discipline (100 per write)', async () => {
    for (let i = 0; i < 250; i++) table.push(row(`r-${i}`, 'new'));
    const rows: RelabelRowSnapshot[] = Array.from({ length: 250 }, (_, i) => ({
      id: `r-${i}`,
      previousLabel: 'old',
    }));
    updates = [];
    const undo = await WorkoutService.restoreSetupLabels(rows);
    expect(undo).toEqual({ success: true, data: 250 });
    expect(updates.map((u) => u.ids.length)).toEqual([100, 100, 50]);
  });

  it('D0 — batches the ownership read for 1,050 ids into 11 requests of at most 100 ids each and returns all 1,050 owned ids', async () => {
    for (let i = 0; i < 1050; i++) table.push(row(`r-${i}`, 'new'));
    const rows: RelabelRowSnapshot[] = Array.from({ length: 1050 }, (_, i) => ({
      id: `r-${i}`,
      previousLabel: 'old',
    }));
    updates = [];
    idFilterBatches = [];

    const undo = await WorkoutService.restoreSetupLabels(rows);

    expect(undo).toEqual({ success: true, data: 1050 });
    expect(idFilterBatches).toHaveLength(11);
    expect(idFilterBatches.every((batch) => batch.length <= 100)).toBe(true);
    expect(idFilterBatches.map((batch) => batch.length)).toEqual([
      100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 50,
    ]);
    expect(table.every((r) => r.setup_label === 'old')).toBe(true);
    expect(updates).toHaveLength(11);
  });
});

// ── D8: a partial failure is honest ───────────────────────────────────

describe('D8 — a failed chunk reports exactly what changed and what did not', () => {
  it('when the second chunk fails, the result says how many rows already changed and which ones are left', async () => {
    for (let i = 0; i < 350; i++) table.push(row(`p-${i}`, 'station 2'));
    // Chunk 1 = p-0..p-99 (lands), chunk 2 = p-100..p-199 (fails).
    failOnIds.add('p-150');

    const res = await WorkoutService.relabelSetupTracked('Lat Pulldown', 'station 2', 'far column');

    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.data.complete).toBe(false);
    expect(res.data.changed).toHaveLength(100);
    expect(res.data.changed.every((c) => c.previousLabel === 'station 2')).toBe(true);
    // Everything from the failed chunk on is reported as not landed.
    expect(res.data.failed).toHaveLength(250);
    expect(res.data.failed[0]).toBe('p-100');
    expect(res.data.failed[249]).toBe('p-349');
    expect(res.data.total).toBe(350);
    // The database agrees: 100 changed, 250 still carry the old label.
    expect(table.filter((r) => r.setup_label === 'far column')).toHaveLength(100);
    expect(table.filter((r) => r.setup_label === 'station 2')).toHaveLength(250);
  });

  it('a partial failure can be restored exactly: the 100 that landed go back, the 250 are never named', async () => {
    for (let i = 0; i < 350; i++) table.push(row(`p-${i}`, 'station 2'));
    failOnIds.add('p-150');
    const res = await WorkoutService.relabelSetupTracked('Lat Pulldown', 'station 2', 'far column');
    if (!res.success) throw new Error('expected success');

    updates = [];
    const undo = await WorkoutService.restoreSetupLabels(res.data.changed);
    expect(undo).toEqual({ success: true, data: 100 });
    expect(table.every((r) => r.setup_label === 'station 2')).toBe(true);
  });

  it('a retry after a partial failure finds only the rows left behind and completes the move', async () => {
    for (let i = 0; i < 150; i++) table.push(row(`p-${i}`, 'station 2'));
    failOnIds.add('p-120');
    const first = await WorkoutService.relabelSetupTracked('Lat Pulldown', 'station 2', 'far column');
    if (!first.success) throw new Error('expected success');
    expect(first.data.complete).toBe(false);

    failOnIds.clear();
    const retry = await WorkoutService.relabelSetupTracked('Lat Pulldown', 'station 2', 'far column');
    expect(retry.success && retry.data).toMatchObject({ complete: true, total: 50 });
    expect(table.every((r) => r.setup_label === 'far column')).toBe(true);
  });
});

// ── the present caller (D2) ───────────────────────────────────────────

describe('D2 — the present caller is unaffected', () => {
  it('WorkoutService.relabelSetup still returns a plain count and writes the same chunks', async () => {
    table.push(row('st2-1', 'station 2'));
    table.push(row('legacy-st2', null, ['station-2']));
    table.push(row('other', 'dual pulley'));

    const res = await WorkoutService.relabelSetup('Lat Pulldown', 'station 2', 'far column');

    expect(res).toEqual({ success: true, data: 2 });
    expect(updates).toEqual([
      { payload: { setup_label: 'far column' }, ids: ['st2-1', 'legacy-st2'] },
    ]);
  });
});

// ── the pure pieces ───────────────────────────────────────────────────

describe('pure snapshot helpers', () => {
  it('toSnapshotRow reads an empty sets join as no sets, a non-empty one as a lift with sets', () => {
    expect(toSnapshotRow({ id: 'a', setup_label: null, tags: [], logged_sets: [] }).hasSets).toBe(false);
    expect(toSnapshotRow({ id: 'a', setup_label: null, tags: [], logged_sets: null }).hasSets).toBe(false);
    expect(toSnapshotRow({ id: 'a', setup_label: null, tags: [], logged_sets: [{ id: 's' }] }).hasSets).toBe(true);
  });

  it('selectRelabelSnapshotRows keeps the RESOLVED label (legacy tags included) as previousLabel', () => {
    const rows = [
      toSnapshotRow({ id: 'legacy', setup_label: null, tags: ['dual-pulley'], logged_sets: [] }),
      toSnapshotRow({ id: 'stored', setup_label: 'Dual  Pulley', tags: [], logged_sets: [{ id: 's' }] }),
      toSnapshotRow({ id: 'plain', setup_label: '', tags: ['dual-pulley'], logged_sets: [] }),
    ];
    expect(selectRelabelSnapshotRows(rows, 'dual pulley', resolveLabel)).toEqual([
      { id: 'legacy', setup_label: null, tags: ['dual-pulley'], hasSets: false, previousLabel: 'dual pulley' },
      { id: 'stored', setup_label: 'Dual  Pulley', tags: [], hasSets: true, previousLabel: 'Dual Pulley' },
    ]);
    // Plain targets the explicitly-plain row only; the legacy tagged row
    // is never silently read as plain.
    expect(selectRelabelSnapshotRows(rows, null, resolveLabel).map((r) => r.id)).toEqual(['plain']);
  });

  it('countMatchedRows carries both numbers', () => {
    expect(countMatchedRows([{ hasSets: true }, { hasSets: false }, { hasSets: true }])).toEqual({
      total: 3,
      liftsWithSets: 2,
    });
    expect(countMatchedRows([])).toEqual({ total: 0, liftsWithSets: 0 });
  });
});
