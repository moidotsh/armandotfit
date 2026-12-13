// __tests__/services/setupContinuity.test.ts
// SETUP CONTINUITY (Run A) — D7: the three holders of an old setup name
// follow a relabel, each through a pure helper. The helpers run with NO
// React context (plain functions over plain values); this file renders
// nothing. The write-through (syncHoldersWithRelabel) is pinned at the
// bottom against the real stores and the real queue.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  relabelDraftSetup,
  relabelOverrideSetups,
  relabelQueuedSession,
  setupLabelMatches,
  summarizeRelabelCounts,
} from '../../services/setupContinuity';
import type { LogSessionDTO, ProgramSlotOverride } from '../../shared/types';
import type { DraftExercise, DraftSession } from '../../stores/workoutStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { useProgramOverrideStore } from '../../stores/programOverrideStore';
import { sessionSaveQueue } from '../../services/sessionSaveQueue';
import { syncHoldersWithRelabel } from '../../stores/setupContinuitySync';

// ── fixtures ──────────────────────────────────────────────────────────

function block(overrides: Partial<DraftExercise> & { localId: string }): DraftExercise {
  return {
    exerciseSlug: 'lat-pulldown',
    exerciseName: 'Lat Pulldown',
    position: 1,
    authoredLabel: null,
    setupLabel: null,
    loadBasis: 'total',
    targetRx: '3 × 8–10',
    rating: null,
    note: null,
    sets: [],
    ...overrides,
  };
}

function draft(exercises: DraftExercise[]): DraftSession {
  return {
    date: '2027-05-02T10:00:00Z',
    program: { kind: 'edition', split: 'twoADay' },
    day: 1,
    adHoc: false,
    sessionMode: 'am',
    notes: 'a note that must survive',
    exercises,
    cardio: [],
  };
}

function dto(exercises: Array<Partial<LogSessionDTO['exercises'][number]>>): LogSessionDTO {
  return {
    startedAt: '2027-05-01T10:00:00Z',
    splitDay: 1,
    note: null,
    exercises: exercises.map((e, i) => ({
      exerciseName: 'Lat Pulldown',
      position: i + 1,
      setupLabel: null,
      sets: [{ reps: 10, weight: 60 }],
      ...e,
    })),
  };
}

// ── (a) the draft in progress ─────────────────────────────────────────

describe('D7 (a) — relabelDraftSetup: the workout draft in progress', () => {
  const old = draft([
    block({ localId: 'a', setupLabel: 'Station 2', position: 1, note: 'pin 7', rating: 'light' }),
    block({ localId: 'b', setupLabel: 'dual pulley', position: 2 }),
    block({
      localId: 'c',
      exerciseName: 'Cable Row',
      exerciseSlug: 'cable-row',
      setupLabel: 'station 2',
      position: 3,
    }),
  ]);

  it('blocks of that movement carrying the old resolved label take the new one', () => {
    const next = relabelDraftSetup(old, 'Lat Pulldown', 'station 2', 'far column');
    expect(next?.exercises.map((e) => e.setupLabel)).toEqual(['far column', 'dual pulley', 'station 2']);
  });

  it('nothing else in the draft changes: unmatched blocks are the SAME object, every field kept', () => {
    const next = relabelDraftSetup(old, 'Lat Pulldown', 'station 2', 'far column');
    expect(next).not.toBe(old);
    expect(next?.exercises[1]).toBe(old.exercises[1]);
    expect(next?.exercises[2]).toBe(old.exercises[2]);
    expect(next?.notes).toBe('a note that must survive');
    expect(next?.cardio).toBe(old.cardio);
    // The changed block keeps everything but its label.
    expect(next?.exercises[0]).toEqual({ ...old.exercises[0], setupLabel: 'far column' });
  });

  it('matches case- and whitespace-insensitively, the way a relabel reads rows', () => {
    const d = draft([block({ localId: 'a', setupLabel: '  STATION   2 ' })]);
    expect(relabelDraftSetup(d, 'Lat Pulldown', 'station 2', 'x')?.exercises[0].setupLabel).toBe('x');
  });

  it('a relabel FROM plain reaches plain blocks only', () => {
    const d = draft([
      block({ localId: 'a', setupLabel: null }),
      block({ localId: 'b', setupLabel: 'station 2' }),
    ]);
    const next = relabelDraftSetup(d, 'Lat Pulldown', null, 'dual pulley');
    expect(next?.exercises.map((e) => e.setupLabel)).toEqual(['dual pulley', 'station 2']);
  });

  it('a relabel TO plain writes null', () => {
    const d = draft([block({ localId: 'a', setupLabel: 'station 2' })]);
    expect(relabelDraftSetup(d, 'Lat Pulldown', 'station 2', null)?.exercises[0].setupLabel).toBeNull();
  });

  it('returns the SAME draft when nothing matches, and null for no draft', () => {
    expect(relabelDraftSetup(old, 'Lat Pulldown', 'no such setup', 'x')).toBe(old);
    expect(relabelDraftSetup(old, 'Face Pull', 'station 2', 'x')).toBe(old);
    expect(relabelDraftSetup(null, 'Lat Pulldown', 'station 2', 'x')).toBeNull();
  });
});

// ── (b) pinned program slots ──────────────────────────────────────────

describe('D7 (b) — relabelOverrideSetups: pinned program slots', () => {
  const overrides: Record<string, ProgramSlotOverride> = {
    'twoADay:2:pm:1': { setupLabel: 'Station 2', sets: [4, 4] },
    'twoADay:2:pm:2': { setupLabel: 'dual pulley' },
    'twoADay:3:am:1': { setupLabel: null }, // pins plain
    'twoADay:1:am:1': { slug: 'lat-pulldown', name: 'Lat Pulldown' }, // authored setup stands
    'twoADay:4:pm:1': { sets: [3, 3] },
  };

  it('a pin naming the old label takes the new one and keeps its other edits', () => {
    const next = relabelOverrideSetups(overrides, 'station 2', 'far column');
    expect(next['twoADay:2:pm:1']).toEqual({ setupLabel: 'far column', sets: [4, 4] });
  });

  it('nothing else changes: every other pin is the same object', () => {
    const next = relabelOverrideSetups(overrides, 'station 2', 'far column');
    for (const key of ['twoADay:2:pm:2', 'twoADay:3:am:1', 'twoADay:1:am:1', 'twoADay:4:pm:1']) {
      expect(next[key]).toBe(overrides[key]);
    }
    expect(Object.keys(next)).toEqual(Object.keys(overrides));
  });

  it('an ABSENT setupLabel (the authored setup stands) never follows', () => {
    const next = relabelOverrideSetups(overrides, null, 'dual pulley');
    expect(next['twoADay:1:am:1']).toBe(overrides['twoADay:1:am:1']);
    expect('setupLabel' in next['twoADay:1:am:1']).toBe(false);
  });

  it('an explicit null pin follows a relabel FROM plain (and a relabel TO plain writes null)', () => {
    const fromPlain = relabelOverrideSetups(overrides, null, 'dual pulley');
    expect(fromPlain['twoADay:3:am:1']).toEqual({ setupLabel: 'dual pulley' });
    const toPlain = relabelOverrideSetups(overrides, 'station 2', null);
    expect(toPlain['twoADay:2:pm:1']).toEqual({ setupLabel: null, sets: [4, 4] });
  });

  it('returns a fresh equal copy when nothing matches', () => {
    const next = relabelOverrideSetups(overrides, 'no such setup', 'x');
    expect(next).toEqual(overrides);
    expect(next).not.toBe(overrides);
  });
});

// ── (c) saves waiting for a connection ────────────────────────────────

describe('D7 (c) — relabelQueuedSession: payloads waiting to be saved', () => {
  const payload = dto([
    { setupLabel: 'Station 2', note: 'supinated' },
    { setupLabel: 'dual pulley' },
    { exerciseName: 'Cable Row', setupLabel: 'station 2' },
  ]);

  it('entries of that movement carrying the old label take the new one', () => {
    const next = relabelQueuedSession(payload, 'Lat Pulldown', 'station 2', 'far column');
    expect(next.exercises.map((e) => e.setupLabel)).toEqual(['far column', 'dual pulley', 'station 2']);
  });

  it('order, positions, sets, notes and every other field are kept; untouched entries are the same object', () => {
    const next = relabelQueuedSession(payload, 'Lat Pulldown', 'station 2', 'far column');
    expect(next).not.toBe(payload);
    expect(next.exercises[1]).toBe(payload.exercises[1]);
    expect(next.exercises[2]).toBe(payload.exercises[2]);
    expect(next.exercises[0]).toEqual({ ...payload.exercises[0], setupLabel: 'far column' });
    expect(next.startedAt).toBe(payload.startedAt);
    expect(next.exercises.map((e) => e.position)).toEqual([1, 2, 3]);
  });

  it('returns the SAME payload when nothing matches', () => {
    expect(relabelQueuedSession(payload, 'Lat Pulldown', 'nope', 'x')).toBe(payload);
    expect(relabelQueuedSession(payload, 'Face Pull', 'station 2', 'x')).toBe(payload);
  });
});

// ── the shared comparison + the counts ────────────────────────────────

describe('setupLabelMatches — the one comparison', () => {
  it('normalizes both sides and treats null, empty and whitespace as plain', () => {
    expect(setupLabelMatches(' Station  2 ', 'station 2')).toBe(true);
    expect(setupLabelMatches(null, null)).toBe(true);
    expect(setupLabelMatches('', '   ')).toBe(true);
    expect(setupLabelMatches(undefined, null)).toBe(true);
    expect(setupLabelMatches('station 2', null)).toBe(false);
    expect(setupLabelMatches(null, 'station 2')).toBe(false);
  });
});

describe('summarizeRelabelCounts — both numbers (D4 / D9)', () => {
  it('carries every matching row and the matching rows with at least one set', () => {
    const rows = [
      { id: 'a', hasSets: true },
      { id: 'b', hasSets: false },
      { id: 'c', hasSets: true },
      { id: 'd', hasSets: false },
    ];
    expect(summarizeRelabelCounts(rows, ['a', 'b', 'c'])).toEqual({ total: 3, liftsWithSets: 2 });
    expect(summarizeRelabelCounts(rows, ['b', 'd'])).toEqual({ total: 2, liftsWithSets: 0 });
    expect(summarizeRelabelCounts(rows, [])).toEqual({ total: 0, liftsWithSets: 0 });
  });
});

// ── the write-through: all three holders, after a relabel and after a restore ──

describe('syncHoldersWithRelabel — the three holders follow together, no React context', () => {
  beforeEach(() => {
    window.localStorage.clear();
    sessionSaveQueue.reset();
    useWorkoutStore.setState({
      draft: draft([
        block({ localId: 'a', setupLabel: 'station 2', position: 1 }),
        block({ localId: 'b', setupLabel: 'dual pulley', position: 2 }),
      ]),
    });
    useProgramOverrideStore.setState({
      overrides: { 'twoADay:2:pm:1': { setupLabel: 'station 2', sets: [4, 4] } },
      selectedSlotKey: null,
    });
    sessionSaveQueue.enqueue(dto([{ setupLabel: 'station 2' }]));
  });

  afterEach(() => {
    sessionSaveQueue.reset();
    useWorkoutStore.setState({ draft: null });
    useProgramOverrideStore.setState({ overrides: {}, selectedSlotKey: null });
    window.localStorage.clear();
  });

  it('after a relabel the draft, the pins and the queued save all carry the new label', () => {
    const result = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'far column');
    expect(result).toEqual({ draftBlocks: 1, pins: 1, queuedSaves: 1 });

    expect(useWorkoutStore.getState().draft?.exercises.map((e) => e.setupLabel)).toEqual([
      'far column',
      'dual pulley',
    ]);
    expect(useProgramOverrideStore.getState().overrides['twoADay:2:pm:1']).toEqual({
      setupLabel: 'far column',
      sets: [4, 4],
    });
    const queued = sessionSaveQueue.getAll()[0].dto.exercises[0];
    expect(queued.setupLabel).toBe('far column');
  });

  it('after a RESTORE the same move runs in reverse and the holders go back', () => {
    syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'far column');
    const back = syncHoldersWithRelabel('Lat Pulldown', 'far column', 'station 2');
    expect(back).toEqual({ draftBlocks: 1, pins: 1, queuedSaves: 1 });
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('station 2');
    expect(useProgramOverrideStore.getState().overrides['twoADay:2:pm:1']?.setupLabel).toBe('station 2');
    expect(sessionSaveQueue.getAll()[0].dto.exercises[0].setupLabel).toBe('station 2');
  });

  it('reports zeros and writes nothing when no holder carries the old label', () => {
    const before = useWorkoutStore.getState().draft;
    const result = syncHoldersWithRelabel('Lat Pulldown', 'no such setup', 'x');
    expect(result).toEqual({ draftBlocks: 0, pins: 0, queuedSaves: 0 });
    expect(useWorkoutStore.getState().draft).toBe(before);
  });

  it('works with no draft at all (a relabel from Settings before a session starts)', () => {
    useWorkoutStore.setState({ draft: null });
    const result = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'far column');
    expect(result.draftBlocks).toBe(0);
    expect(result.pins).toBe(1);
    expect(useWorkoutStore.getState().draft).toBeNull();
  });
});
