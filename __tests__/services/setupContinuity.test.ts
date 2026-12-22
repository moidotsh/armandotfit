// __tests__/services/setupContinuity.test.ts
// SETUP CONTINUITY (Run A) — D7: the three holders of an old setup name
// follow a relabel, each through a pure helper. The helpers run with NO
// React context (plain functions over plain values); this file renders
// nothing. The write-through (syncHoldersWithRelabel) is pinned at the
// bottom against the real stores and the real queue.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  relabelDraftSetup,
  relabelDraftSetupWithIds,
  relabelOverrideSetups,
  relabelOverrideSetupsForExercise,
  relabelQueuedSession,
  relabelQueuedSessionWithPositions,
  restoreDraftSetupByIds,
  restoreOverrideSetupsByKeys,
  restoreQueuedSessionPositions,
  setupLabelMatches,
  summarizeRelabelCounts,
  rebaseDraftSetupLoadBasis,
  restoreDraftSetupLoadBasis,
  rebaseQueuedSessionLoadBasis,
  restoreQueuedSessionLoadBasis,
} from '../../services/setupContinuity';
import { liveSlotKey, resolveLiveSlots, slotKey } from '../../services/programService';
import { SYSTEM_EXERCISES_BY_SLUG } from '../../shared/exercises';
import type { LiveProgram, LogSessionDTO, ProgramSlotOverride } from '../../shared/types';
import type { DraftExercise, DraftSession } from '../../stores/workoutStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { useProgramOverrideStore } from '../../stores/programOverrideStore';
import { useSplitPreferenceStore } from '../../stores/splitPreferenceStore';
import { sessionSaveQueue } from '../../services/sessionSaveQueue';
import {
  restoreHoldersLoadBasis,
  restoreMovedHolders,
  syncHoldersWithLoadBasis,
  syncHoldersWithRelabel,
} from '../../stores/setupContinuitySync';

// ── fixtures ──────────────────────────────────────────────────────────

function block(overrides: Partial<DraftExercise> & { localId: string }): DraftExercise {
  return {
    exerciseSlug: 'lat-pulldown',
    exerciseName: 'Lat Pulldown',
    position: 1,
    authoredLabel: null,
    setupLabel: null,
    loadBasis: 'total',
    loadUnit: null,
    eachSide: null,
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

// ── the write-through: all three holders, exact identities and lift-scoped pins ──

describe('syncHoldersWithRelabel — the three holders follow together, no React context', () => {
  const LAT_PULLDOWN_SLOT = slotKey('twoADay', 2, 'pm', 1); // authored Lat Pulldown
  const SHOULDER_PRESS_SLOT = slotKey('twoADay', 1, 'pm', 3); // authored Shoulder Press
  const TIBIA_RAISE_SLOT = slotKey('twoADay', 2, 'am', 3); // authored Tibia Raise

  beforeEach(() => {
    window.localStorage.clear();
    sessionSaveQueue.reset();
    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'am',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });
    useWorkoutStore.setState({
      draft: draft([
        block({ localId: 'a', setupLabel: 'station 2', position: 1 }),
        block({ localId: 'b', setupLabel: 'dual pulley', position: 2 }),
      ]),
    });
    useProgramOverrideStore.setState({
      overrides: { [LAT_PULLDOWN_SLOT]: { setupLabel: 'station 2', sets: [4, 4] } },
      selectedSlotKey: null,
    });
    sessionSaveQueue.enqueue(dto([{ setupLabel: 'station 2' }]));
  });

  afterEach(() => {
    sessionSaveQueue.reset();
    useWorkoutStore.setState({ draft: null });
    useProgramOverrideStore.setState({ overrides: {}, selectedSlotKey: null });
    useSplitPreferenceStore.setState({
      splitType: 'twoADay',
      sessionMode: 'am',
      edition: 'upper',
      liveProgram: { kind: 'edition', split: 'twoADay' },
    });
    window.localStorage.clear();
  });

  it('after a relabel the draft, the pins and the queued save all carry the new label and return moved identities', () => {
    const result = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'far column');
    expect(result).toEqual({
      draftBlocks: 1,
      pins: 1,
      queuedSaves: 1,
      draftBlockIds: ['a'],
      pinKeys: [LAT_PULLDOWN_SLOT],
      queuedEntries: [{ payloadId: '2027-05-01T10:00:00Z', position: 1 }],
    });

    expect(useWorkoutStore.getState().draft?.exercises.map((e) => e.setupLabel)).toEqual([
      'far column',
      'dual pulley',
    ]);
    expect(useProgramOverrideStore.getState().overrides[LAT_PULLDOWN_SLOT]).toEqual({
      setupLabel: 'far column',
      sets: [4, 4],
    });
    const queued = sessionSaveQueue.getAll()[0].dto.exercises[0];
    expect(queued.setupLabel).toBe('far column');
  });

  it('after a RESTORE of a rename, restoreMovedHolders puts back the moved holders', () => {
    const moved = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'far column');
    const back = restoreMovedHolders(moved, 'station 2');
    expect(back).toEqual({
      draftBlocks: 1,
      pins: 1,
      queuedSaves: 1,
      draftBlockIds: ['a'],
      pinKeys: [LAT_PULLDOWN_SLOT],
      queuedEntries: [{ payloadId: '2027-05-01T10:00:00Z', position: 1 }],
    });
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('station 2');
    expect(useProgramOverrideStore.getState().overrides[LAT_PULLDOWN_SLOT]?.setupLabel).toBe('station 2');
    expect(sessionSaveQueue.getAll()[0].dto.exercises[0].setupLabel).toBe('station 2');
  });

  it('after a merge and an UNDO, a pin, draft block, and queued entry that already carried the surviving setup keep it while moved holders go back to the old label', () => {
    const LAT_PULLDOWN_ONE_A_DAY = slotKey('oneADay', 2, 'single', 5); // authored Lat Pulldown in oneADay
    useProgramOverrideStore.setState({
      overrides: {
        [LAT_PULLDOWN_SLOT]: { setupLabel: 'station 2', sets: [4, 4] },
        [LAT_PULLDOWN_ONE_A_DAY]: { setupLabel: 'dual pulley' },
      },
      selectedSlotKey: null,
    });
    sessionSaveQueue.reset();
    sessionSaveQueue.enqueue(
      dto([
        { position: 1, setupLabel: 'station 2' },
        { position: 2, setupLabel: 'dual pulley' },
      ]),
    );

    const moved = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'dual pulley');
    expect(moved.draftBlockIds).toEqual(['a']);
    expect(moved.pinKeys).toEqual([LAT_PULLDOWN_SLOT]);
    expect(moved.queuedEntries).toEqual([{ payloadId: '2027-05-01T10:00:00Z', position: 1 }]);

    // Both blocks/pins/entries now carry 'dual pulley' after the merge.
    expect(useWorkoutStore.getState().draft?.exercises.map((e) => e.setupLabel)).toEqual([
      'dual pulley',
      'dual pulley',
    ]);
    expect(useProgramOverrideStore.getState().overrides[LAT_PULLDOWN_SLOT]?.setupLabel).toBe('dual pulley');
    expect(useProgramOverrideStore.getState().overrides[LAT_PULLDOWN_ONE_A_DAY]?.setupLabel).toBe('dual pulley');
    expect(sessionSaveQueue.getAll()[0].dto.exercises.map((e) => e.setupLabel)).toEqual([
      'dual pulley',
      'dual pulley',
    ]);

    // UNDO puts back ONLY what moved; everything that already carried 'dual pulley' keeps it.
    restoreMovedHolders(moved, 'station 2');
    expect(useWorkoutStore.getState().draft?.exercises.map((e) => e.setupLabel)).toEqual([
      'station 2',
      'dual pulley',
    ]);
    expect(useProgramOverrideStore.getState().overrides[LAT_PULLDOWN_SLOT]?.setupLabel).toBe('station 2');
    expect(useProgramOverrideStore.getState().overrides[LAT_PULLDOWN_ONE_A_DAY]?.setupLabel).toBe('dual pulley');
    expect(sessionSaveQueue.getAll()[0].dto.exercises.map((e) => e.setupLabel)).toEqual([
      'station 2',
      'dual pulley',
    ]);
  });

  it('a pin of ANOTHER lift with the same setup name never follows the relabel', () => {
    useProgramOverrideStore.setState({
      overrides: {
        [SHOULDER_PRESS_SLOT]: { setupLabel: 'machine' },
        [TIBIA_RAISE_SLOT]: { setupLabel: 'machine' },
      },
      selectedSlotKey: null,
    });

    const result = syncHoldersWithRelabel('Shoulder Press', 'machine', 'converging machine');
    expect(result.pinKeys).toEqual([SHOULDER_PRESS_SLOT]);
    expect(useProgramOverrideStore.getState().overrides[SHOULDER_PRESS_SLOT]?.setupLabel).toBe(
      'converging machine',
    );
    expect(useProgramOverrideStore.getState().overrides[TIBIA_RAISE_SLOT]?.setupLabel).toBe(
      'machine',
    );
  });

  it('a pin whose lift cannot be told never moves', () => {
    useProgramOverrideStore.setState({
      overrides: {
        'unknown:99:am:1': { setupLabel: 'station 2' },
        'generated:pushPullLegs:999999:1:single:1': { setupLabel: 'station 2' },
      },
      selectedSlotKey: null,
    });

    const result = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'far column');
    expect(result.pinKeys).toEqual([]);
    expect(result.pins).toBe(0);
    expect(useProgramOverrideStore.getState().overrides['unknown:99:am:1']?.setupLabel).toBe(
      'station 2',
    );
    expect(
      useProgramOverrideStore.getState().overrides['generated:pushPullLegs:999999:1:single:1']
        ?.setupLabel,
    ).toBe('station 2');
  });

  it('a swapped slot pin moves for its swapped lift and NOT for the authored slot lift', () => {
    useProgramOverrideStore.setState({
      overrides: {
        [LAT_PULLDOWN_SLOT]: {
          slug: 'cable-row',
          name: 'Cable Row',
          setupLabel: 'station 2',
        },
      },
      selectedSlotKey: null,
    });

    const wrongLift = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'far column');
    expect(wrongLift.pinKeys).toEqual([]);
    expect(useProgramOverrideStore.getState().overrides[LAT_PULLDOWN_SLOT]?.setupLabel).toBe(
      'station 2',
    );

    const rightLift = syncHoldersWithRelabel('Cable Row', 'station 2', 'far column');
    expect(rightLift.pinKeys).toEqual([LAT_PULLDOWN_SLOT]);
    expect(useProgramOverrideStore.getState().overrides[LAT_PULLDOWN_SLOT]?.setupLabel).toBe(
      'far column',
    );
  });

  it('starter and active generated program pins resolve to their own lift without parsing keys', () => {
    const pplLatPulldownKey = liveSlotKey({ kind: 'starter', program: 'ppl' }, 2, 'single', 2);
    const genProgram: LiveProgram = {
      kind: 'generated',
      program: 'pushPullLegs',
      seed: 4271,
      edition: 'upper',
    };
    const genDay1 = resolveLiveSlots(genProgram, 1, 'single', {});
    const genFirstSlot = genDay1[0];
    const genFirstKey = liveSlotKey(genProgram, 1, 'single', genFirstSlot.position ?? 1);
    const genFirstName = SYSTEM_EXERCISES_BY_SLUG[genFirstSlot.exercise].name;

    useSplitPreferenceStore.setState({ liveProgram: genProgram });
    useProgramOverrideStore.setState({
      overrides: {
        [pplLatPulldownKey]: { setupLabel: 'station 2' },
        [genFirstKey]: { setupLabel: 'station 2' },
      },
      selectedSlotKey: null,
    });

    const movedStarter = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'far column');
    expect(movedStarter.pinKeys).toEqual([pplLatPulldownKey]);
    expect(useProgramOverrideStore.getState().overrides[pplLatPulldownKey]?.setupLabel).toBe(
      'far column',
    );
    expect(useProgramOverrideStore.getState().overrides[genFirstKey]?.setupLabel).toBe(
      'station 2',
    );

    const movedGen = syncHoldersWithRelabel(genFirstName, 'station 2', 'far column');
    expect(movedGen.pinKeys).toEqual([genFirstKey]);
    expect(useProgramOverrideStore.getState().overrides[genFirstKey]?.setupLabel).toBe(
      'far column',
    );
  });

  it('a queued save that flushed and a draft block removed before UNDO are skipped without error', () => {
    const moved = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'dual pulley');
    // Simulate queue flush and user removing the draft block before tapping UNDO.
    sessionSaveQueue.reset();
    useWorkoutStore.getState().removeExerciseFromDraft('a');

    const back = restoreMovedHolders(moved, 'station 2');
    expect(back).toEqual({
      draftBlocks: 0,
      pins: 1,
      queuedSaves: 0,
      draftBlockIds: [],
      pinKeys: [LAT_PULLDOWN_SLOT],
      queuedEntries: [],
    });
    expect(useWorkoutStore.getState().draft?.exercises.map((e) => e.localId)).toEqual(['b']);
    expect(useWorkoutStore.getState().draft?.exercises[0].setupLabel).toBe('dual pulley');
    expect(useProgramOverrideStore.getState().overrides[LAT_PULLDOWN_SLOT]?.setupLabel).toBe('station 2');
    expect(sessionSaveQueue.getAll()).toEqual([]);
  });

  it('reports zeros and writes nothing when no holder carries the old label', () => {
    const before = useWorkoutStore.getState().draft;
    const result = syncHoldersWithRelabel('Lat Pulldown', 'no such setup', 'x');
    expect(result).toEqual({
      draftBlocks: 0,
      pins: 0,
      queuedSaves: 0,
      draftBlockIds: [],
      pinKeys: [],
      queuedEntries: [],
    });
    expect(useWorkoutStore.getState().draft).toBe(before);
  });

  it('works with no draft at all (a relabel from Settings before a session starts)', () => {
    useWorkoutStore.setState({ draft: null });
    const result = syncHoldersWithRelabel('Lat Pulldown', 'station 2', 'far column');
    expect(result.draftBlocks).toBe(0);
    expect(result.draftBlockIds).toEqual([]);
    expect(result.pins).toBe(1);
    expect(result.pinKeys).toEqual([LAT_PULLDOWN_SLOT]);
    expect(useWorkoutStore.getState().draft).toBeNull();
  });

  it('additive pure helpers return moved identities and restore by identity', () => {
    const d = draft([
      block({ localId: 'a', setupLabel: 'station 2', position: 1 }),
      block({ localId: 'b', setupLabel: 'dual pulley', position: 2 }),
    ]);
    const relabeledDraft = relabelDraftSetupWithIds(d, 'Lat Pulldown', 'station 2', 'dual pulley');
    expect(relabeledDraft.movedLocalIds).toEqual(['a']);
    const restoredDraft = restoreDraftSetupByIds(
      relabeledDraft.draft,
      relabeledDraft.movedLocalIds,
      'station 2',
    );
    expect(restoredDraft.restoredLocalIds).toEqual(['a']);
    expect(restoredDraft.draft?.exercises.map((e) => e.setupLabel)).toEqual([
      'station 2',
      'dual pulley',
    ]);

    const ovs: Record<string, ProgramSlotOverride> = {
      [LAT_PULLDOWN_SLOT]: { setupLabel: 'station 2' },
      [TIBIA_RAISE_SLOT]: { setupLabel: 'station 2' },
    };
    const relabeledPins = relabelOverrideSetupsForExercise(
      ovs,
      'Lat Pulldown',
      'station 2',
      'dual pulley',
    );
    expect(relabeledPins.movedKeys).toEqual([LAT_PULLDOWN_SLOT]);
    const restoredPins = restoreOverrideSetupsByKeys(
      relabeledPins.overrides,
      relabeledPins.movedKeys,
      'station 2',
    );
    expect(restoredPins.restoredKeys).toEqual([LAT_PULLDOWN_SLOT]);
    expect(restoredPins.overrides[LAT_PULLDOWN_SLOT]?.setupLabel).toBe('station 2');

    const payload = dto([
      { position: 1, setupLabel: 'station 2' },
      { position: 2, setupLabel: 'dual pulley' },
    ]);
    const relabeledQ = relabelQueuedSessionWithPositions(
      payload,
      'Lat Pulldown',
      'station 2',
      'dual pulley',
    );
    expect(relabeledQ.movedPositions).toEqual([1]);
    const restoredQ = restoreQueuedSessionPositions(
      relabeledQ.dto,
      relabeledQ.movedPositions,
      'station 2',
    );
    expect(restoredQ.restoredPositions).toEqual([1]);
    expect(restoredQ.dto.exercises.map((e) => e.setupLabel)).toEqual([
      'station 2',
      'dual pulley',
    ]);
  });
});

// ── d22: the holders follow a LOAD BASIS change the same way ──────────

describe('d22 — the in-flight holders follow a load-basis change (pure helpers)', () => {
  const bss = (overrides: Partial<DraftExercise> & { localId: string }) =>
    block({
      exerciseSlug: 'dumbbell-bulgarian-split-squat',
      exerciseName: 'Bulgarian Split Squat',
      loadBasis: 'per-side',
      sets: [
        { localId: 's1', position: 1, reps: 10, weight: 27.2155, note: null },
        { localId: 's2', position: 2, reps: 10, weight: 27.2155, note: null },
      ],
      ...overrides,
    });

  it('read-as-total: per-side blocks of the movement and label become total with their typed weights kept; the snapshot carries the previous basis', () => {
    const d = draft([
      bss({ localId: 'a' }),
      bss({ localId: 'other-label', setupLabel: 'front foot elevated' }),
      bss({ localId: 'other-movement', exerciseName: 'Dumbbell Lunge' }),
      bss({ localId: 'already-total', loadBasis: 'total' }),
    ]);
    const { draft: next, snapshot } = rebaseDraftSetupLoadBasis(d, 'bulgarian split squat', null, 'read-as-total');
    const byId = Object.fromEntries(next!.exercises.map((e) => [e.localId, e]));
    expect(byId.a.loadBasis).toBe('total');
    expect(byId.a.sets.map((set) => set.weight)).toEqual([27.2155, 27.2155]);
    expect(byId['other-label'].loadBasis).toBe('per-side');
    expect(byId['other-movement'].loadBasis).toBe('per-side');
    expect(byId['already-total']).toBe(d.exercises[3]);
    expect(next?.notes).toBe('a note that must survive');
    expect(snapshot).toEqual([{ localId: 'a', previousBasis: 'per-side', sets: [] }]);
  });

  it('halve-numbers: the basis stays and every logged set weight is halved to 2 decimals; an unset weight is left alone; the snapshot carries each previous weight', () => {
    const d = draft([
      bss({
        localId: 'a',
        sets: [
          { localId: 's1', position: 1, reps: 10, weight: 27.2155, note: null },
          { localId: 's2', position: 2, reps: 10, weight: null, note: null },
        ],
      }),
    ]);
    const { draft: next, snapshot } = rebaseDraftSetupLoadBasis(d, 'Bulgarian Split Squat', null, 'halve-numbers');
    const a = next!.exercises[0];
    expect(a.loadBasis).toBe('per-side');
    expect(a.sets[0].weight).toBe(13.61);
    expect(a.sets[1].weight).toBeNull();
    expect(snapshot).toEqual([
      { localId: 'a', previousBasis: 'per-side', sets: [{ setLocalId: 's1', previousWeight: 27.2155 }] },
    ]);
  });

  it('nothing matching: the same draft object comes back with an empty snapshot; no draft at all is fine', () => {
    const d = draft([bss({ localId: 'a', setupLabel: 'other' })]);
    const res = rebaseDraftSetupLoadBasis(d, 'Bulgarian Split Squat', null, 'read-as-total');
    expect(res.draft).toBe(d);
    expect(res.snapshot).toEqual([]);
    expect(rebaseDraftSetupLoadBasis(null, 'X', null, 'read-as-total')).toEqual({ draft: null, snapshot: [] });
  });

  it('the exact restore puts the previous basis and every previous set weight back, by identity, and skips what is gone', () => {
    const d = draft([bss({ localId: 'a' })]);
    const halved = rebaseDraftSetupLoadBasis(d, 'Bulgarian Split Squat', null, 'halve-numbers');
    const restored = restoreDraftSetupLoadBasis(halved.draft, halved.snapshot);
    expect(restored.draft).toEqual(d);
    expect(restored.restoredLocalIds).toEqual(['a']);

    const read = rebaseDraftSetupLoadBasis(d, 'Bulgarian Split Squat', null, 'read-as-total');
    const back = restoreDraftSetupLoadBasis(read.draft, read.snapshot);
    expect(back.draft).toEqual(d);

    // A block removed meanwhile, a set removed meanwhile: skipped without error.
    const gone = { ...halved.draft!, exercises: halved.draft!.exercises.map((e) => ({ ...e, sets: [] })) };
    const partial = restoreDraftSetupLoadBasis(gone, halved.snapshot);
    expect(partial.restoredLocalIds).toEqual(['a']);
    expect(partial.draft!.exercises[0].sets).toEqual([]);
    expect(restoreDraftSetupLoadBasis(d, [])).toEqual({ draft: d, restoredLocalIds: [] });
  });

  it('queued payloads: entries of the movement and label on per-side take the new reading and restore exactly; total entries never move', () => {
    const entry = (position: number, loadBasis: 'total' | 'per-side', weight: number) => ({
      exerciseName: 'Bulgarian Split Squat',
      position,
      setupLabel: null,
      loadBasis,
      sets: [{ reps: 10, weight }],
    });
    const q: LogSessionDTO = {
      startedAt: '2027-05-01T10:00:00Z',
      exercises: [entry(1, 'per-side', 27.2155), entry(2, 'total', 27.2155)],
      cardio: [],
    };
    const read = rebaseQueuedSessionLoadBasis(q, 'Bulgarian Split Squat', null, 'read-as-total');
    expect(read.dto.exercises[0].loadBasis).toBe('total');
    expect(read.dto.exercises[0].sets[0].weight).toBe(27.2155);
    expect(read.dto.exercises[1]).toBe(q.exercises[1]);
    expect(read.snapshot).toEqual([{ position: 1, previousBasis: 'per-side', sets: [] }]);
    expect(restoreQueuedSessionLoadBasis(read.dto, read.snapshot)).toEqual(q);

    const halved = rebaseQueuedSessionLoadBasis(q, 'Bulgarian Split Squat', null, 'halve-numbers');
    expect(halved.dto.exercises[0].loadBasis).toBe('per-side');
    expect(halved.dto.exercises[0].sets[0].weight).toBe(13.61);
    expect(halved.snapshot).toEqual([
      { position: 1, previousBasis: 'per-side', sets: [{ index: 0, previousWeight: 27.2155 }] },
    ]);
    expect(restoreQueuedSessionLoadBasis(halved.dto, halved.snapshot)).toEqual(q);

    const untouched = rebaseQueuedSessionLoadBasis(q, 'Dumbbell Lunge', null, 'read-as-total');
    expect(untouched.dto).toBe(q);
    expect(untouched.snapshot).toEqual([]);
  });

  it('syncHoldersWithLoadBasis writes the draft store and the save queue together, and restoreHoldersLoadBasis puts both back exactly', () => {
    useWorkoutStore.setState({ draft: draft([bss({ localId: 'a' })]) });
    const queued: LogSessionDTO = {
      startedAt: '2027-05-01T10:00:00Z',
      exercises: [
        {
          exerciseName: 'Bulgarian Split Squat',
          position: 1,
          setupLabel: null,
          loadBasis: 'per-side',
          sets: [{ reps: 10, weight: 27.2155 }],
        },
      ],
    };
    sessionSaveQueue.enqueue(queued);

    const moved = syncHoldersWithLoadBasis('Bulgarian Split Squat', null, 'halve-numbers');
    expect(moved.draftBlocks.map((b) => b.localId)).toEqual(['a']);
    expect(moved.queuedEntries.map((e) => [e.payloadId, e.position])).toEqual([['2027-05-01T10:00:00Z', 1]]);
    expect(useWorkoutStore.getState().draft?.exercises[0].sets[0].weight).toBe(13.61);
    expect(sessionSaveQueue.getAll()[0].dto.exercises[0].sets[0].weight).toBe(13.61);

    const restored = restoreHoldersLoadBasis(moved);
    expect(restored).toEqual({ draftBlocks: 1, queuedSaves: 1 });
    expect(useWorkoutStore.getState().draft?.exercises[0].sets[0].weight).toBe(27.2155);
    expect(sessionSaveQueue.getAll()[0].dto).toEqual(queued);

    // The read-as-total reading moves the basis and leaves the weights.
    const read = syncHoldersWithLoadBasis('Bulgarian Split Squat', null, 'read-as-total');
    expect(useWorkoutStore.getState().draft?.exercises[0].loadBasis).toBe('total');
    expect(sessionSaveQueue.getAll()[0].dto.exercises[0].loadBasis).toBe('total');
    expect(useWorkoutStore.getState().draft?.exercises[0].sets[0].weight).toBe(27.2155);
    restoreHoldersLoadBasis(read);
    expect(useWorkoutStore.getState().draft?.exercises[0].loadBasis).toBe('per-side');
    expect(sessionSaveQueue.getAll()[0].dto).toEqual(queued);

    // A queued entry that flushed before the undo is skipped without error.
    sessionSaveQueue.reset();
    expect(restoreHoldersLoadBasis(moved)).toEqual({ draftBlocks: 1, queuedSaves: 0 });
    useWorkoutStore.setState({ draft: null });
  });
});
