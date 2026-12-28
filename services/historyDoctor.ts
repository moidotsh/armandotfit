// services/historyDoctor.ts
//
// THE HISTORY DOCTOR - the read. The lifter who typed half or double
// the weight for a stretch of sessions (a per-hand count entered as the
// total, or the other way round) and then logged it right: history is
// immutable, so the doctor finds, per movement and setup, the sessions
// whose top-set weight doubled or halved against the session before and
// proposes which sessions to rescale and by how much. The default
// reference is the newest stretch (the likely case: the lifter logged it
// right recently); one call with the other reference serves the lifter
// who has not yet logged a fixed set. Pure functions over the history
// the app already reads; nothing is written here.
//
// The scale never changes basis: it applies to the stored kg whatever
// the lift's loadBasis, so a per-side lift stays per-side.

import { setupKey } from './loadBasis';
import { rowSetupLabel } from './setupPlan';

/** The history the app already reads: a SessionWithDetails satisfies it
 *  (only these fields are read). */
export interface HistorySession {
  id: string;
  startedAt: string;
  exercises: ReadonlyArray<{
    exerciseName: string;
    setupLabel?: string | null;
    tags?: ReadonlyArray<string> | null;
    sets: ReadonlyArray<{ weight: number; reps: number }>;
  }>;
}

/** One lift of one session: its top set, the heaviest set's weight in kg as stored. */
export interface LoadPoint {
  sessionId: string;
  startedAt: string;
  weightKg: number;
  reps: number;
  setCount: number;
}

/** One movement under one setup, oldest first. */
export interface LoadSeries {
  /** setupKey: the movement plus its setup label, or '' for plain. */
  key: string;
  exerciseName: string;
  /** null = plain. */
  setupLabel: string | null;
  points: LoadPoint[];
}

/** The top-set weight doubled (2) or halved (0.5) between points `at - 1` and `at`. */
export interface Break {
  at: number;
  factor: 2 | 0.5;
}

export type Reference = 'newest' | 'oldest';

export interface Stretch {
  /** Inclusive indices into the series' points. */
  from: number;
  to: number;
  /** Multiply the stretch's stored kg by this to read at the reference stretch's scale. */
  scale: number;
}

export interface Suspect {
  point: LoadPoint;
  scale: number;
}

export interface Proposal {
  reference: Reference;
  stretches: Stretch[];
  /** The points of every stretch whose scale is not 1. */
  suspects: Suspect[];
}

export interface Candidate {
  series: LoadSeries;
  breaks: Break[];
  /** Under the newest reference; propose(series, 'oldest') is the other reading. */
  proposal: Proposal;
  suspectCount: number;
}

// The ratio windows are wide enough for a 27.5 -> 59 doubling and a
// 45 -> 25 halving, and exclude an honest 1.5x jump or a 0.65x deload.
const DOUBLE = [1.7, 2.35] as const;
const HALF = [0.43, 0.59] as const;

const within = (ratio: number, [min, max]: readonly [number, number]) => ratio >= min && ratio <= max;

export function buildLoadSeries(sessions: ReadonlyArray<HistorySession>): LoadSeries[] {
  const byKey = new Map<string, LoadSeries>();
  for (const session of sessions) {
    for (const lift of session.exercises) {
      const top = topSet(lift.sets);
      if (!top) continue;
      const setupLabel = rowSetupLabel(lift);
      const key = setupKey(lift.exerciseName, setupLabel);
      const series = byKey.get(key) ?? { key, exerciseName: lift.exerciseName, setupLabel, points: [] };
      series.points.push({
        sessionId: session.id,
        startedAt: session.startedAt,
        weightKg: top.weight,
        reps: top.reps,
        setCount: lift.sets.length,
      });
      byKey.set(key, series);
    }
  }
  for (const series of byKey.values()) {
    series.points.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  }
  return [...byKey.values()];
}

export function detectBreaks(points: ReadonlyArray<LoadPoint>): Break[] {
  const breaks: Break[] = [];
  for (let at = 1; at < points.length; at++) {
    const ratio = points[at].weightKg / points[at - 1].weightKg;
    if (within(ratio, DOUBLE)) breaks.push({ at, factor: 2 });
    else if (within(ratio, HALF)) breaks.push({ at, factor: 0.5 });
  }
  return breaks;
}

export function propose(series: LoadSeries, reference: Reference = 'newest'): Proposal {
  const breaks = detectBreaks(series.points);
  // Stretch i runs from bounds[i] to bounds[i + 1] - 1; break i sits between stretch i - 1 and i.
  const bounds = [0, ...breaks.map((b) => b.at), series.points.length];
  const anchor = reference === 'newest' ? breaks.length : 0;
  // relative[i]: stretch i's weight against stretch 0, the product of the crossed break factors.
  const relative = [1];
  for (const b of breaks) relative.push(relative[relative.length - 1] * b.factor);
  const snap = (scale: number) => 2 ** Math.round(Math.log2(scale));
  const stretches = relative.map((value, i) => ({
    from: bounds[i],
    to: bounds[i + 1] - 1,
    scale: snap(relative[anchor] / value),
  }));
  const suspects = stretches.flatMap((stretch) =>
    stretch.scale === 1
      ? []
      : series.points.slice(stretch.from, stretch.to + 1).map((point) => ({ point, scale: stretch.scale })),
  );
  return { reference, stretches, suspects };
}

export function scanHistory(sessions: ReadonlyArray<HistorySession>): Candidate[] {
  const byName = (a: Candidate, b: Candidate) => a.series.exerciseName.localeCompare(b.series.exerciseName);
  const candidates = buildLoadSeries(sessions)
    .filter((series) => series.points.length >= 2)
    .map((series) => {
      const breaks = detectBreaks(series.points);
      const proposal = propose(series);
      return { series, breaks, proposal, suspectCount: proposal.suspects.length };
    });
  const suspects = candidates.filter((c) => c.suspectCount > 0);
  const clean = candidates.filter((c) => c.suspectCount === 0);
  return [
    ...suspects.sort((a, b) => b.suspectCount - a.suspectCount || byName(a, b)),
    ...clean.sort(byName),
  ];
}

/** The heaviest set that carries weight; null when every set is bodyweight (0, or null at runtime). */
function topSet(sets: ReadonlyArray<{ weight: number; reps: number }>): { weight: number; reps: number } | null {
  let top: { weight: number; reps: number } | null = null;
  for (const set of sets) {
    if (set.weight > 0 && (!top || set.weight > top.weight)) top = set;
  }
  return top;
}
