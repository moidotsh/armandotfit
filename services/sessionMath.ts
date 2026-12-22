// services/sessionMath.ts
// Pure session arithmetic — nothing here is ever stored; every value
// derives from the draft's filled sets (a row is a done set) or from
// history at read time. Display-facing formatting lives here too so
// every surface formats identically.

import { totalLoadKg, volumeLoadKg, type LoadBasis } from './loadBasis';

/** Epley estimated 1RM — the comparison figure for best-set ranking. */
export function e1rm(weight: number, reps: number): number {
  if (weight <= 0 || reps <= 0) return 0;
  return weight * (1 + reps / 30);
}

/** A set counts when both reps and weight are filled. */
export function isSetFilled(set: { reps: number | null; weight: number | null }): boolean {
  return set.reps !== null && set.weight !== null;
}

/**
 * Tonnage of one filled set in kg (0 when unfilled), routed through the
 * one volume load accessor (`volumeLoadKg`, run 20a). When
 * `bodyweightEffectiveKg` is given, it rides additively on top of the
 * loaded weight (one body lifts, however many limbs carry iron). When
 * `eachSide` is true the lift is done on each side and the moved load
 * counts both: the held load plus the bodyweight, doubled. Strength
 * (`e1rm`, records, the plan) never passes this way.
 */
export function setVolumeKg(
  set: { reps: number | null; weight: number | null },
  basis: LoadBasis,
  bodyweightEffectiveKg?: number,
  eachSide = false,
): number {
  if (!isSetFilled(set)) return 0;
  // ADDITIVE — the bodyweight component (factor × bodyweight) rides
  // ON TOP of any loaded weight (a plate on back extensions).
  const load = volumeLoadKg(set.weight ?? 0, basis, eachSide, bodyweightEffectiveKg);
  return (set.reps as number) * load;
}

/** Tonnage of one filled set (0 when unfilled). Delegates to `setVolumeKg`
 * so legacy boolean `perSide` callers share the exact same load math. */
export function setVolume(
  set: { reps: number | null; weight: number | null },
  bodyweightEffectiveKg?: number,
  perSide = false,
): number {
  return setVolumeKg(set, perSide ? 'per-side' : 'total', bodyweightEffectiveKg);
}

/** Volume across an exercise's sets. */
export function sumVolume(
  sets: ReadonlyArray<{ reps: number | null; weight: number | null }>,
  bodyweightEffectiveKg?: number,
  perSide = false,
): number {
  const basis: LoadBasis = perSide ? 'per-side' : 'total';
  return sets.reduce((acc, s) => acc + setVolumeKg(s, basis, bodyweightEffectiveKg), 0);
}

/** Format kilograms/units with thin thousands separators. */
export function formatVolume(kg: number): string {
  return `${Math.round(kg).toLocaleString('en-US')}`;
}

/** Elapsed mm:ss between a start ISO and now (seconds clamped ≥ 0). */
export function formatElapsed(startedAtIso: string, now: number = Date.now()): string {
  const start = new Date(startedAtIso).getTime();
  const secs = Math.max(0, Math.floor((now - start) / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** The session's living edge — the first station still OWED sets
 * (a target of "3×8–10" owes 3; an unread target owes only while
 * unstarted), else the last station when the house is full. The
 * Floor opens here and the SessionStrip names it: where you left
 * off, never the beginning. */
export function currentStationIndex(
  exercises: ReadonlyArray<{
    sets: ReadonlyArray<{ reps: number | null; weight: number | null }>;
    targetRx?: string | null;
  }>,
): number {
  if (exercises.length === 0) return 0;
  const owed = exercises.findIndex((e) => {
    const t = parseInt(e.targetRx?.split('×')[0] ?? '', 10);
    const target = Number.isFinite(t) && t > 0 ? t : 0;
    return target > 0 ? e.sets.length < target : e.sets.length === 0;
  });
  return owed === -1 ? exercises.length - 1 : owed;
}
