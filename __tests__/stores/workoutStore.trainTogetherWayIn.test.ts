// __tests__/stores/workoutStore.trainTogetherWayIn.test.ts
// TRAIN TOGETHER (P3, the way in): attachPartnerSession without a draft
// holds the partner's session as the pending attach, and the next
// session opened (startSession, continueSession) opens attached to it,
// the pending consumed. detach without a draft lets go of the pending.
// With a draft open the pending is never touched, and the pending is
// never persisted (the blob is the P2 v7 blob, unchanged).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkoutStore } from '../../stores/workoutStore';
import { WorkoutService } from '../../services/workoutService';

const PROGRAM = { kind: 'edition', split: 'twoADay' } as const;
const KEY = 'armandotfit:session-draft';

describe('workoutStore - the way in (P3, the pending attach)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useWorkoutStore.getState().resetSession();
    // The server open at Start Workout finds no partner: nothing is written.
    vi.spyOn(WorkoutService, 'resolveTrainingPartner').mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useWorkoutStore.getState().resetSession();
  });

  it('attach without a draft holds the pending; startSession opens attached to it and consumes it', () => {
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBe('sess-tina');
    // The same id twice is one write.
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBe('sess-tina');

    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe('sess-tina');
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().isSessionActive).toBe(true);
  });

  it('continueSession opens attached to the pending too, and consumes it', () => {
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    useWorkoutStore.getState().continueSession({
      program: PROGRAM,
      day: 2,
      sessionMode: 'pm',
      exercises: [],
      cardio: [],
    });
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe('sess-tina');
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
  });

  it('detach without a draft lets go of the pending', () => {
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    useWorkoutStore.getState().detachPartnerSession();
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().draft).toBeNull();
    // A session opened afterwards opens plain.
    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
  });

  it('with a draft open, attach and detach move only the draft; the pending stays null', () => {
    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBe('sess-tina');
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    useWorkoutStore.getState().detachPartnerSession();
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
  });

  it('the pending is never persisted: the blob carries the draft alone', () => {
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    const raw = window.localStorage.getItem(KEY);
    expect(raw).not.toBeNull();
    const persisted = JSON.parse(raw!) as { state: Record<string, unknown>; version: number };
    expect(persisted.version).toBe(7);
    expect('pendingPartnerSessionId' in persisted.state).toBe(false);
    expect(persisted.state.draft).toMatchObject({ partnerSessionId: 'sess-tina' });
  });
});
