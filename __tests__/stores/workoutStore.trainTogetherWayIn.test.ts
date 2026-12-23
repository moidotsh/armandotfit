// __tests__/stores/workoutStore.trainTogetherWayIn.test.ts
// TRAIN TOGETHER (P3, the way in): attachPartnerSession without a draft
// holds the partner's session as the pending attach, and the next
// session opened (startSession, continueSession) opens attached to it,
// the pending consumed. detach without a draft lets go of the pending.
// With a draft open the pending is never touched, and the pending is
// never persisted (the blob is the P2 v7 blob, unchanged).
//
// Q6 (the switch appears by itself): requestTrainTogether sets the
// intent - on the open draft (trainTogetherWanted, persisted with it),
// else pending until the next startSession / continueSession takes it.
// detachPartnerSession clears the intent with the attach, so the Floor
// never re-attaches a session the lifter let go of.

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
    expect(persisted.version).toBe(8);
    expect('pendingPartnerSessionId' in persisted.state).toBe(false);
    expect(persisted.state.draft).toMatchObject({ partnerSessionId: 'sess-tina' });
  });

  it('Q6-2. request without a draft holds the intent pending; startSession takes it onto the draft and continueSession does too', () => {
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);
    useWorkoutStore.getState().requestTrainTogether();
    expect(useWorkoutStore.getState().draft).toBeNull();
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(true);
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();
    // A second request is one write.
    useWorkoutStore.getState().requestTrainTogether();
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(true);

    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(true);
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);

    useWorkoutStore.getState().resetSession();
    useWorkoutStore.getState().requestTrainTogether();
    useWorkoutStore.getState().continueSession({
      program: PROGRAM,
      day: 2,
      sessionMode: 'pm',
      exercises: [],
      cardio: [],
    });
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(true);
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);
  });

  it('Q6-2b. request with a draft open sets the draft flag; the pending stays false; a fresh startSession without a request opens with the intent false', () => {
    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(false);
    useWorkoutStore.getState().requestTrainTogether();
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(true);
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);
    // The rest of the draft did not move.
    expect(useWorkoutStore.getState().draft?.day).toBe(1);
    useWorkoutStore.getState().clearTrainTogether();
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(false);
  });

  it('Q6-4. the intent clears on detachPartnerSession: with a draft (attached or not) and pending; resetSession clears the pending', () => {
    // With a draft, attached: both go.
    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    useWorkoutStore.getState().requestTrainTogether();
    useWorkoutStore.getState().detachPartnerSession();
    expect(useWorkoutStore.getState().draft?.partnerSessionId).toBeNull();
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(false);

    // With a draft, nothing attached, the intent alone: it goes.
    useWorkoutStore.getState().requestTrainTogether();
    useWorkoutStore.getState().detachPartnerSession();
    expect(useWorkoutStore.getState().draft?.trainTogetherWanted).toBe(false);

    // Pending, no draft: detach lets go of it too.
    useWorkoutStore.getState().resetSession();
    useWorkoutStore.getState().requestTrainTogether();
    useWorkoutStore.getState().attachPartnerSession('sess-tina');
    useWorkoutStore.getState().detachPartnerSession();
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);
    expect(useWorkoutStore.getState().pendingPartnerSessionId).toBeNull();

    // The reset clears the pending intent as it clears the pending attach.
    useWorkoutStore.getState().requestTrainTogether();
    useWorkoutStore.getState().resetSession();
    expect(useWorkoutStore.getState().pendingTrainTogether).toBe(false);
  });

  it('Q6-5. the intent is persisted with the draft and never as a pending: the blob is the v8 blob', () => {
    useWorkoutStore.getState().requestTrainTogether();
    useWorkoutStore.getState().startSession({ program: PROGRAM, day: 1 });
    const raw = window.localStorage.getItem(KEY);
    const persisted = JSON.parse(raw!) as { state: Record<string, unknown>; version: number };
    expect(persisted.version).toBe(8);
    expect('pendingTrainTogether' in persisted.state).toBe(false);
    expect(persisted.state.draft).toMatchObject({ trainTogetherWanted: true });
  });
});
