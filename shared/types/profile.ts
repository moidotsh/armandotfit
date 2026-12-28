// shared/types/profile.ts
// Domain types for the users table (one row per authenticated lifter,
// created by the handle_new_user trigger). Owned by UserProfileRepository.

import type { ID } from './api';
import type { LiveProgram } from './program';

/**
 * Split preference — client-side picker state, NOT persisted. The user
 * chooses one-a-day vs AM/PM each time they start a session.
 */
export type PreferredSplit = 'oneADay' | 'twoADay';

/** The weight DISPLAY unit (users.weight_unit). Storage stays kg. */
export type WeightUnit = 'kg' | 'lb';

/** THE LIVE PROGRAMME CHOICE as the account carries it (users.
 * program_preference): the three keys of stores/splitPreferenceStore
 * that name the programme the lifter runs. sessionMode and swapScope
 * are per device and never travel. Null: the device keeps its own. */
export interface ProgramPreference {
  liveProgram: LiveProgram;
  splitType: PreferredSplit;
  edition: 'upper' | 'lower';
}

/** The kind of a declared day off (users.days_off entries). The
 * vocabulary lives in TS (greenslate): 'closed' is the gym shut (a
 * holiday or a closure), distinct from an unplanned rest. */
export const DAY_OFF_KINDS = ['sick', 'closed', 'unplanned'] as const;
export type DayOffKind = (typeof DAY_OFF_KINDS)[number];

/** The plain words for the kinds (analytics rows, marked lists). */
export const DAY_OFF_KIND_LABELS: Record<DayOffKind, string> = {
  sick: 'Sick',
  closed: 'Gym closed',
  unplanned: 'Unplanned rest',
};

/** The short words for the kind segment (fit three across on a phone). */
export const DAY_OFF_KIND_SHORT_LABELS: Record<DayOffKind, string> = {
  sick: 'Sick',
  closed: 'Gym closed',
  unplanned: 'Unplanned',
};

/** One declared day off: a local calendar date and why it was marked. */
export interface DayOffMark {
  /** Local calendar date, 'YYYY-MM-DD'. */
  date: string;
  kind: DayOffKind;
}

/** User row. restDays (static weekdays) drives the rest-day deactivation
 * in the picker; dynamicRestDays is the weekly count of moving rest
 * days; weightUnit drives the display conversion (kg throughout). */
export interface Profile {
  id: ID;
  displayName: string;
  /** Static rest days — JS getDay integers (Sun=0..Sat=6). */
  restDays: number[];
  /** Dynamic rest days — a weekly count (0..7) that move; the readout
   * is restDays.length + dynamicRestDays. */
  dynamicRestDays: number;
  /** Declared days off with their kind. The streak reads any kind as
   * neutral (dates computed, never stored). */
  daysOff: DayOffMark[];
  /** Display-only preference — every stored weight is kg. */
  weightUnit: WeightUnit;
  /** The live programme choice (users.program_preference), or null when
   * the account carries none (a row before the migration, or a value this
   * bundle does not recognize). */
  programPreference: ProgramPreference | null;
  createdAt: string;
}

/** Payload for editing user preferences. */
export interface ProfileUpdateDTO {
  displayName?: string;
  restDays?: number[];
  dynamicRestDays?: number;
  daysOff?: DayOffMark[];
  weightUnit?: WeightUnit;
  programPreference?: ProgramPreference;
}
