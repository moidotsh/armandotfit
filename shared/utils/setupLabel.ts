// shared/utils/setupLabel.ts
// Single canonical setup-label normalizer and length cap.
// Pure, zero runtime dependencies — imported via the shared/utils barrel by
// services/loadBasis.ts (re-exported for domain/UI callers) and by
// utils/supabase/repositories/WorkoutRepository.ts.

export const MAX_SETUP_LABEL_LENGTH = 48;

export function normalizeSetupLabel(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (collapsed.length === 0) return null;
  const capped = collapsed.slice(0, MAX_SETUP_LABEL_LENGTH).trim();
  return capped.length > 0 ? capped : null;
}
