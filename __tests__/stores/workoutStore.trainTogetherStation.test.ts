// __tests__/stores/workoutStore.trainTogetherStation.test.ts
// TRAIN TOGETHER (P2): the attached state on the draft. A start and a
// continuation open with no partner attached; attach sets the partner's
// running session id (persisted), detach clears it, the same id twice is
// one write, and a v6 blob migrates to v7 with partnerSessionId null.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkoutStore, type DraftSession } from '../../stores/workoutStore';

const KEY = 'armandotfit:session-draft';

function draft(overrides: Partial<DraftSession> = {}): DraftSession {
  return {
    date: '2026-12-22T08:00:00.000Z',
    program: { kind: 'edition', split: 'twoADay' },
    day: 2,
    adHoc: false,
    sessionMode: 'am',
    notes: null,
    exercises: [],
    cardio: [],
    serverSessionId: null,
    partnerSessionId: null,
    ...overrides,
  };
}

describe('workoutStore - train together, the attached state (P2)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useWorkoutStore.getState().resetSession();
  });

  afterEach(() => {
    useWorkoutStore.getState().resetSession();
  });

  it('attach sets the partner session id on the draft, persisted; the same id twice is one write; detach clears it', () => {
    useWorkoutStore.setState({ draft: draft(), isSessionActive: true });
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe('sess-tina');
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as {
      version: number;
      state: { draft: DraftSession };
    };
    expect(stored.version).toBe(8);
    expect(stored.state.draft.partnerSessionId).toBe('sess-tina');

    const before = useWorkoutStore.getState().draft;
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    expect(useWorkoutStore.getState().draft).toBe(before);

    useWorkoutStore.getState().detachPartnerSession();
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
  });

  it('attach and detach without a draft do nothing', () => {
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    useWorkoutStore.getState().detachPartnerSession();
    expect(useWorkoutStore.getState().draft).toBeNull();
  });

  it('a v6 blob migrates to v7: partnerSessionId null, nothing else of the draft moves', async () => {
    const v6 = {
      state: {
        draft: { ...draft(), partnerSessionId: undefined, notes: 'today felt strong' },
        sessionStartedAt: '2026-12-22T08:00:00.000Z',
        isSessionActive: true,
        selectedExerciseLocalId: null,
      },
      version: 6,
    };
    window.localStorage.setItem(KEY, JSON.stringify(v6));
    vi.resetModules();
    const { useWorkoutStore: freshStore } = await import('../../stores/workoutStore');
    await Promise.resolve();
    const loaded = freshStore.getState().draft!;
    expect(loaded.partnerSessionId).toBeNull();
    // Q6's trainTogetherWanted defaults false the same way and is read
    // by its own test (workoutStore.persistence.test.ts).
    const { partnerSessionId: _added, trainTogetherWanted: _q6, ...rest } = loaded;
    expect(rest).toEqual(v6.state.draft);
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as { version?: number };
    expect(stored.version).toBe(8);
  });
});
