// services/loadBasis.ts
// Pure load-basis and setup-key helpers for the setup model.
// No React, no storage, no I/O, no runtime imports.

import type { LoadBasis } from '../shared/types';

export type { LoadBasis };

export const SIDES_TAGS: readonly string[] = ['per-side', 'per-arm', 'per-leg'];

export const SINGLE_IMPLEMENT_DUMBBELL_SLUGS: readonly string[] = [
  'dumbbell-goblet-squat',
  'dumbbell-pullover',
  'plie-dumbbell-squat',
];

const MAX_SETUP_LABEL_LENGTH = 48;

// Copied from shared/exercises/splits.ts (TAG_AXES, lines 337-345) in the
// canonical legacy backfill axis order: stance, grip, attachment, implement,
// pulley, station.
const LEGACY_AXIS_MEMBERS: readonly (readonly string[])[] = [
  ['seated', 'standing', 'kneeling'],
  ['underhand', 'overhand', 'neutral'],
  ['rope', 'straight-bar', 'ez-bar', 'lat-bar', 'v-grip', 'handle'],
  ['machine', 'dumbbell', 'barbell', 'cable'],
  ['single-pulley', 'dual-pulley'],
];

const STATION_AXIS_INDEX = LEGACY_AXIS_MEMBERS.length; // 5
const FREE_WORD_AXIS_INDEX = STATION_AXIS_INDEX + 1; // 6

const STATION_TAG_RE = /^station-(\d+)$/;

const SINGLE_IMPLEMENT_NAME_RE =
  /\b(goblet|pullover|pli[eé]|halo|swing|windmill|turkish\s+get[- ]?up|get[- ]?up)\b/i;

function isSidesTag(tag: string): boolean {
  return SIDES_TAGS.includes(tag.trim().toLowerCase());
}

function legacyTagOrder(tag: string): { axis: number; sub: number; lower: string } {
  const lower = tag.trim().toLowerCase();
  for (let axis = 0; axis < LEGACY_AXIS_MEMBERS.length; axis += 1) {
    const memberIndex = LEGACY_AXIS_MEMBERS[axis].indexOf(lower);
    if (memberIndex !== -1) {
      return { axis, sub: memberIndex, lower };
    }
  }
  const stationMatch = STATION_TAG_RE.exec(lower);
  if (stationMatch) {
    return { axis: STATION_AXIS_INDEX, sub: Number(stationMatch[1]), lower };
  }
  return { axis: FREE_WORD_AXIS_INDEX, sub: 0, lower };
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeLoadBasis(value: unknown): LoadBasis {
  return value === 'per-side' ? 'per-side' : 'total';
}

export function normalizeSetupLabel(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const collapsed = raw.trim().replace(/\s+/g, ' ');
  if (collapsed.length === 0) return null;
  const capped = collapsed.slice(0, MAX_SETUP_LABEL_LENGTH).trim();
  return capped.length > 0 ? capped : null;
}

export function setupKey(
  exerciseName: string,
  setupLabel: string | null | undefined,
): string {
  const normalizedName = exerciseName.trim().toLowerCase();
  const normalizedLabel = normalizeSetupLabel(setupLabel);
  return `${normalizedName}|${normalizedLabel ? normalizedLabel.toLowerCase() : ''}`;
}

export function legacySetupFromTags(
  tags: ReadonlyArray<string> | null | undefined,
): string | null {
  if (!tags || tags.length === 0) return null;

  const seen = new Set<string>();
  const kept: Array<{ raw: string; axis: number; sub: number; lower: string }> = [];

  for (const tag of tags) {
    if (typeof tag !== 'string') continue;
    const trimmed = tag.trim();
    if (trimmed.length === 0) continue;
    if (isSidesTag(trimmed)) continue;
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    const order = legacyTagOrder(trimmed);
    kept.push({ raw: trimmed, ...order });
  }

  if (kept.length === 0) return null;

  kept.sort((a, b) => {
    if (a.axis !== b.axis) return a.axis - b.axis;
    if (a.sub !== b.sub) return a.sub - b.sub;
    if (a.lower !== b.lower) return a.lower < b.lower ? -1 : 1;
    return 0;
  });

  const joined = kept.map((item) => item.raw.replace(/-/g, ' ')).join(', ');
  return normalizeSetupLabel(joined);
}

export function legacyBasisFromTags(
  tags: ReadonlyArray<string> | null | undefined,
): LoadBasis {
  if (!tags || tags.length === 0) return 'total';
  for (const tag of tags) {
    if (typeof tag === 'string' && isSidesTag(tag)) {
      return 'per-side';
    }
  }
  return 'total';
}

export function defaultLoadBasis(entry: {
  slug: string;
  name: string;
  modality: string;
}): LoadBasis {
  const modality = entry.modality.trim().toLowerCase();
  if (modality === 'barbell') return 'total';
  if (modality === 'dumbbell') {
    const slug = entry.slug.trim().toLowerCase();
    if (SINGLE_IMPLEMENT_DUMBBELL_SLUGS.includes(slug)) {
      return 'total';
    }
    if (SINGLE_IMPLEMENT_NAME_RE.test(entry.name)) {
      return 'total';
    }
    return 'per-side';
  }
  return 'total';
}

export function isLoadBasisLocked(modality: string): boolean {
  return modality.trim().toLowerCase() === 'barbell';
}

export function totalLoadKg(weightKg: number, basis: LoadBasis): number {
  return basis === 'per-side' ? weightKg * 2 : weightKg;
}

export function fromTotalLoadKg(totalKg: number, basis: LoadBasis): number {
  return basis === 'per-side' ? totalKg / 2 : totalKg;
}

export function convertLoadForBasis(
  weight: number,
  from: LoadBasis,
  to: LoadBasis,
): number {
  if (from === to) return roundToTwoDecimals(weight);
  return roundToTwoDecimals(fromTotalLoadKg(totalLoadKg(weight, from), to));
}

export function stepInTotalKg(stepKg: number, basis: LoadBasis): number {
  return basis === 'per-side' ? stepKg * 2 : stepKg;
}
