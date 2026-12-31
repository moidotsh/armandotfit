// stores/index.ts
// Barrel for Zustand stores. Arqavellum's cross-cutting stores (auth, UI,
// network) + armandotfit's domain stores (workout, exercise).

export { useAuthStore, type AuthStatus } from './authStore';
export { useUIStore } from './uiStore';
export {
  useNetworkStore,
  useIsOnline,
  getNetworkStatus,
  initializeNetworkListeners,
  resolveOnlineStatus,
} from './networkStore';
export { zustandStorage } from './storage';

// armandotfit domain stores
export {
  useWorkoutStore,
  rxLabel,
  buildLiveDraftSnapshot,
  type DraftSession,
  type DraftExercise,
  type DraftSet,
} from './workoutStore';
export { useExerciseStore } from './exerciseStore';

// Remembered split defaults (persisted) — the launcher/picker open with these.
export { useSplitPreferenceStore, isFreshDevice } from './splitPreferenceStore';

// Standing per-slot program substitutions (persisted).
export {
  useProgramOverrideStore,
  migrateProgramOverrides,
  type ProgramOverride,
} from './programOverrideStore';
export {
  syncHoldersWithRelabel,
  restoreMovedHolders,
  syncHoldersWithLoadBasis,
  restoreHoldersLoadBasis,
  type HolderSyncResult,
  type MovedHolders,
  type HolderLoadBasisSnapshot,
  type HolderLoadBasisSyncResult,
} from './setupContinuitySync';

// THE REST INSTRUMENT (gauge-thesis §7) — the rest countdown's
// ephemeral deadline + the persisted interval preference.
export { useRestStore, REST_MAX_SEC, type RestSide } from './restStore';
export { useDeloadStore } from './deloadStore';
