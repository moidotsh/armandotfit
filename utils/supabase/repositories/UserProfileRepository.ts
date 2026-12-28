// utils/supabase/repositories/UserProfileRepository.ts
// Repository for the users table (one row per authenticated lifter,
// auto-created by the handle_new_user trigger on signup). Covers the
// settings-screen update path; the initial INSERT goes through the
// trigger, not this repository.

import { supabase } from '../client';
import { BaseRepository } from './BaseRepository';
import {
  type FindOptions,
  type IRepository,
  type RepositoryResult,
  RepositoryError,
  RepositoryErrorCode,
  ok,
} from './types';
import type { DayOffKind, DayOffMark, LiveProgram, PreferredSplit, Profile, ProfileUpdateDTO, ProgramPreference, WeightUnit } from '../../../shared/types';
import { DAY_OFF_KINDS } from '../../../shared/types';
import type { ProgramType, StarterProgram } from '../../../shared/exercises';
import { isWeightUnit } from '../../../utils/weight';

interface UserRow {
  id: string;
  display_name: string;
  weight_unit: string;
  rest_days: number[] | null;
  dynamic_rest_days: number | null;
  sick_days: string[] | null;
  days_off: unknown;
  /** Absent on a project without 20270503000013: reads as null. */
  program_preference?: unknown;
  created_at: string;
}

export class UserProfileRepository
  extends BaseRepository<Profile, UserRow, ProfileUpdateDTO>
  implements IRepository<Profile, UserRow, ProfileUpdateDTO>
{
  private static TABLE = 'users';

  /** List users. RLS scopes to the caller — effectively self-only. */
  async findAll(options?: FindOptions): Promise<RepositoryResult<Profile[]>> {
    try {
      let query = supabase.from(UserProfileRepository.TABLE).select('*');
      if (options?.limit) query = query.limit(options.limit);
      const { data, error } = await query;
      if (error) throw error;
      return ok((data as UserRow[]).map(toProfile));
    } catch (e) {
      return this.handleError('findAll', e);
    }
  }

  /** Find a user by id (== auth.users.id). */
  async findByUserId(id: string): Promise<RepositoryResult<Profile | null>> {
    try {
      const { data, error } = await supabase
        .from(UserProfileRepository.TABLE)
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (error) throw error;
      return ok(data ? toProfile(data as UserRow) : null);
    } catch (e) {
      return this.handleError('findByUserId', e);
    }
  }

  /** Update display name / rest days / sick days. */
  async update(
    id: string,
    dto: ProfileUpdateDTO,
  ): Promise<RepositoryResult<Profile>> {
    try {
      const snake: Record<string, unknown> = {};
      if (dto.displayName !== undefined) snake.display_name = dto.displayName;
      if (dto.restDays !== undefined) snake.rest_days = dto.restDays;
      if (dto.dynamicRestDays !== undefined) snake.dynamic_rest_days = dto.dynamicRestDays;
      if (dto.daysOff !== undefined) {
        // days_off is the source; sick_days mirrors the neutral dates (sick,
        // closed) for old bundles, so an unplanned rest breaks the streak there too.
        snake.days_off = dto.daysOff;
        snake.sick_days = dto.daysOff
          .filter((m) => m.kind === 'sick' || m.kind === 'closed')
          .map((m) => m.date);
      }
      if (dto.weightUnit !== undefined) snake.weight_unit = dto.weightUnit;
      if (dto.programPreference !== undefined) snake.program_preference = dto.programPreference;
      if (Object.keys(snake).length === 0) {
        const existing = await this.findByUserId(id);
        if (!existing.success) return existing;
        if (!existing.data) return errNotFound();
        return ok(existing.data);
      }
      const { data, error } = await supabase
        .from(UserProfileRepository.TABLE)
        .update(snake)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      return ok(toProfile(data as UserRow));
    } catch (e) {
      return this.handleError('update', e);
    }
  }

  /** Find by id — same as findByUserId (id == auth.users.id). */
  async findById(id: string): Promise<RepositoryResult<Profile | null>> {
    return this.findByUserId(id);
  }

  /**
   * No create surface — the users row is created by the handle_new_user
   * trigger on signup, never by the client.
   */
  async create(): Promise<RepositoryResult<Profile>> {
    return errNotFound();
  }

  async deleteMany(): Promise<RepositoryResult<void>> {
    // Users are deleted via auth (CASCADE), not through this repository.
    return ok(undefined);
  }

  async delete(id: string): Promise<RepositoryResult<void>> {
    try {
      const { error } = await supabase
        .from(UserProfileRepository.TABLE)
        .delete()
        .eq('id', id);
      if (error) throw error;
      return ok(undefined);
    } catch (e) {
      return this.handleError('delete', e);
    }
  }
}

function errNotFound(): RepositoryResult<Profile> {
  const error = new RepositoryError(
    'User not found',
    RepositoryErrorCode.NOT_FOUND,
  );
  return { success: false, error };
}

/** The stored weight_unit string → the typed unit ('kg' when absent
 * or unrecognized — the storage default). */
function toWeightUnit(v: string | null | undefined): WeightUnit {
  return isWeightUnit(v) ? v : 'kg';
}

/** dynamic_rest_days → a whole number 0..7 ('kg-style' fallback: 0). */
function toDynamicRestDays(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.min(7, Math.max(0, Math.round(n)));
}

/** days_off jsonb → typed marks; entries with an unknown kind or a
 * malformed date are dropped. Pre-migration rows (no days_off content)
 * fall back to sick_days as 'sick' marks. */
function toDaysOff(row: UserRow): DayOffMark[] {
  if (Array.isArray(row.days_off)) {
    const marks: DayOffMark[] = [];
    for (const item of row.days_off) {
      if (!item || typeof item !== 'object') continue;
      const date = (item as { date?: unknown }).date;
      const kind = (item as { kind?: unknown }).kind;
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (typeof kind !== 'string' || !(DAY_OFF_KINDS as readonly string[]).includes(kind)) continue;
      marks.push({ date, kind: kind as DayOffKind });
    }
    return marks.sort((a, b) => a.date.localeCompare(b.date));
  }
  return (row.sick_days ?? []).map((date) => ({ date, kind: 'sick' as const }));
}

const isSplit = (v: unknown): v is PreferredSplit => v === 'oneADay' || v === 'twoADay';
const isEdition = (v: unknown): v is 'upper' | 'lower' => v === 'upper' || v === 'lower';

/** program_preference jsonb -> the typed three-key pick. Loose: an
 * unknown kind, split, program shape or edition reads as null, so the
 * device keeps its own. Absent (a project without the migration) is null. */
function toProgramPreference(v: unknown): ProgramPreference | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Record<string, unknown>;
  const liveProgram = toLiveProgram(p.liveProgram);
  if (!liveProgram || !isSplit(p.splitType) || !isEdition(p.edition)) return null;
  return { liveProgram, splitType: p.splitType, edition: p.edition };
}

function toLiveProgram(v: unknown): LiveProgram | null {
  if (!v || typeof v !== 'object') return null;
  const p = v as Record<string, unknown>;
  const program = typeof p.program === 'string' && p.program ? p.program : null;
  if (p.kind === 'edition' && isSplit(p.split)) return { kind: 'edition', split: p.split };
  if (p.kind === 'starter' && program) return { kind: 'starter', program: program as StarterProgram };
  if (p.kind === 'generated' && program && typeof p.seed === 'number' && isEdition(p.edition)) {
    return { kind: 'generated', program: program as ProgramType, seed: p.seed, edition: p.edition };
  }
  return null;
}

function toProfile(row: UserRow): Profile {
  return {
    id: row.id,
    displayName: row.display_name,
    restDays: row.rest_days ?? [],
    dynamicRestDays: toDynamicRestDays(row.dynamic_rest_days),
    daysOff: toDaysOff(row),
    weightUnit: toWeightUnit(row.weight_unit),
    programPreference: toProgramPreference(row.program_preference),
    createdAt: row.created_at,
  };
}

// Singleton — the daily-driver access path.
export const userProfileRepository = new UserProfileRepository();
