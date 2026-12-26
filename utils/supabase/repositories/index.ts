// utils/supabase/repositories/index.ts
// Barrel for Supabase repositories. UI code reaches these only through
// services + hooks (S9).

export {
  workoutRepository,
  WorkoutRepository,
  normalizeSetupLabel,
  toLoggedExercise,
  toLoggedExerciseInsert,
  toLoadUnit,
  toEachSide,
  selectRelabelRowIds,
  selectRelabelSnapshotRows,
  toSnapshotRow,
  countMatchedRows,
  formatRelabelTarget,
  selectLoadBasisRows,
  summarizeLoadBasisRows,
  summarizeLoadBasisSessions,
  scopeLoadBasisRows,
  loadBasisSnapshotOf,
  halfWeightKg,
  doubleWeightKg,
  type LoadBasisChangeMode,
  type LoadBasisCandidateRow,
  type MatchedLoadBasisRow,
  type LoadBasisRowSnapshot,
  type LoadBasisSetSnapshot,
  type LoadBasisSnapshot,
  type SetupLoadBasisSummary,
  type SetupLoadBasisSession,
  type SetupLoadBasisRead,
  type SetupLoadBasisScope,
  type LoadBasisResolver,
  type TrackedLoadBasisResult,
  type LoggedExerciseRow,
  type LoggedExerciseInsertRow,
  type RelabelCandidateRow,
  type RelabelSnapshotRow,
  type MatchedRelabelRow,
  type RawSnapshotRow,
  type RelabelRowSnapshot,
  type RelabelCounts,
  type TrackedRelabelResult,
  type RelabelLabelResolver,
  type SessionStartInput,
  type UserFacts,
  type LoggedExerciseFields,
} from './WorkoutRepository';
export {
  userProfileRepository,
  UserProfileRepository,
} from './UserProfileRepository';
export {
  findByPartnerCode,
  connectPartner,
  disconnectPartner,
  getPartner,
  getMyPartnerCode,
  getPartnerRecentSessions,
} from './PartnerRepository';
export type {
  TrainingPartner,
  PartnerSessionSummary,
} from './PartnerRepository';
export {
  logWeight,
  getWeightHistory,
  getLatestWeight,
  deleteWeight,
} from './BodyWeightRepository';
export type { BodyWeightEntry } from './BodyWeightRepository';
export { BaseRepository } from './BaseRepository';
export * from './types';
