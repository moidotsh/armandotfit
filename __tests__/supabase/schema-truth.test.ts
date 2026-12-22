// __tests__/supabase/schema-truth.test.ts
// The client must never query a column the canonical schema does not
// define. This is the live-400 lesson: WorkoutRepository selected +
// ordered logged_exercises.created_at — a column that exists in NO
// migration and on NO deployed table — and PostgREST answered
// 42703 (400) on every session start. Vitest couldn't catch it
// because fixtures fabricate columns freely; the live DB is the only
// honest fixture. These goldens parse the canonical sources so the
// mismatch class fails at commit time, not in the owner's console.

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type {
  LoadBasis as BarrelLoadBasis,
  LoggedExercise,
  LoggedExerciseInputDTO,
} from '../../shared/types';
import type { LoadBasis as ServiceLoadBasis } from '../../services/loadBasis';
import { HISTORY_LIMIT } from '../../hooks/queries/useWorkouts';

const read = (p: string) =>
  readFileSync(resolve(process.cwd(), p), 'utf8');

const HISTORY_TABLES = ['sessions', 'logged_exercises', 'logged_sets'] as const;

function historyBlock(sql: string, table: string): string {
  const match = sql.match(
    new RegExp(`CREATE TABLE public\\.${table}[\\s\\S]*?\\);`),
  );
  return match?.[0] ?? '';
}

describe('schema truth: client queries ⊆ canonical schema', () => {
  const greenslate = read('supabase/migrations/20261001000000_greenslate_rebuild.sql');

  it('history tables define no created_at (recency is sessions.started_at)', () => {
    for (const table of HISTORY_TABLES) {
      const block = historyBlock(greenslate, table);
      expect(block, `missing CREATE TABLE block for ${table}`).not.toBe('');
      expect(
        block,
        `${table} grew a created_at column — if that is deliberate, ` +
          'update the client queries in the same change and relax this golden',
      ).not.toContain('created_at');
    }
  });

  it('WorkoutRepository never references created_at', () => {
    const repo = read('utils/supabase/repositories/WorkoutRepository.ts');
    expect(
      repo,
      'created_at appeared in WorkoutRepository — the history tables ' +
        'carry no such column; ordering recency goes through the ' +
        'embedded sessions(started_at)',
    ).not.toContain('created_at');
  });

  it('the shared history types carry no createdAt on history rows', () => {
    const types = read('shared/types/workout.ts');
    expect(
      types,
      'createdAt on TrainingSession/LoggedExercise/LoggedExercise-set ' +
        'types is written-but-never-read weight; the wire rows have none',
    ).not.toContain('createdAt');
  });

  it('setup_model migration holds only two nullable add-column statements (D1, D6)', () => {
    const sql = read('supabase/migrations/20270502000000_setup_model.sql');
    expect(sql).toContain('2026-12-12');
    expect(sql).toContain('D1');

    // Strip comment lines; only the two ADD COLUMN IF NOT EXISTS statements remain.
    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter((s) => s.length > 0);

    expect(statements).toEqual([
      'alter table public.logged_exercises add column if not exists setup_label text',
      'alter table public.logged_exercises add column if not exists load_basis text',
    ]);
  });

  it('equipment_unit migration sorts after setup_model, and holds exactly one nullable add-column (17-units-data)', () => {
    const migrationsDir = resolve(process.cwd(), 'supabase/migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(files[files.length - 3]).toBe('20270502000000_setup_model.sql');
    expect(files[files.length - 2]).toBe('20270503000000_equipment_unit.sql');

    const sql = read('supabase/migrations/20270503000000_equipment_unit.sql');
    // The header carries the owner's sanction and the three refusals.
    expect(sql).toContain('2026-12-22');
    expect(sql).toContain('No grants change');
    expect(sql).toContain('no CHECK constraint');
    expect(sql).toContain('No data backfill');
    expect(sql).toContain('Reversing');
    expect(sql).not.toMatch(/grant\s/i);

    // Strip comment lines; exactly ONE ADD COLUMN IF NOT EXISTS statement remains.
    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter((s) => s.length > 0);

    expect(statements).toEqual([
      'alter table public.logged_exercises add column if not exists load_unit text',
    ]);
    expect(sql.match(/alter table/gi)).toHaveLength(1);
    expect(sql.match(/add column if not exists/gi)).toHaveLength(1);
  });

  it('each_side migration sorts last, after equipment_unit, and holds exactly one nullable add-column (20a-each-side-data)', () => {
    const migrationsDir = resolve(process.cwd(), 'supabase/migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(files[files.length - 1]).toBe('20270503000001_each_side.sql');

    const sql = read('supabase/migrations/20270503000001_each_side.sql');
    // The header carries the owner's sanction and his example, and the refusals.
    expect(sql).toContain('2026-12-22');
    expect(sql).toContain('Bulgarian Split Squats');
    expect(sql).toContain('120 lb');
    expect(sql).toContain('No grants change');
    expect(sql).toContain('no CHECK constraint');
    expect(sql).toContain('No data backfill');
    expect(sql).toContain('Reversing');
    expect(sql).not.toMatch(/grant\s/i);

    // Strip comment lines; exactly ONE ADD COLUMN IF NOT EXISTS statement remains.
    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter((s) => s.length > 0);

    expect(statements).toEqual([
      'alter table public.logged_exercises add column if not exists each_side boolean',
    ]);
    expect(sql.match(/alter table/gi)).toHaveLength(1);
    expect(sql.match(/add column if not exists/gi)).toHaveLength(1);
  });

  it('verify-live-schema.ts pins rating, setup_label, and load_basis on logged_exercises (D11)', () => {
    const script = read('scripts/verify-live-schema.ts');
    const match = script.match(/logged_exercises:\s*\[([\s\S]*?)\]/);
    expect(match).not.toBeNull();
    const block = match![1];
    expect(block).toContain("'rating'");
    expect(block).toContain("'setup_label'");
    expect(block).toContain("'load_basis'");
  });

  it('no file under utils/supabase/ imports from services (D2)', () => {
    const root = resolve(process.cwd(), 'utils/supabase');
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (entry.isFile() && full.endsWith('.ts')) out.push(full);
      }
      return out;
    };
    for (const file of walk(root)) {
      const src = readFileSync(file, 'utf8');
      expect(src, `${file} must not import from services`).not.toMatch(
        /from\s+['"][^'"]*\/services(?:\/|['"])/,
      );
    }
  });

  it('LoadBasis lives in shared/types/workout.ts and is re-exported by barrel and services/loadBasis (D3)', () => {
    const workoutTypes = read('shared/types/workout.ts');
    const loadBasisSvc = read('services/loadBasis.ts');

    expect(workoutTypes).toContain("export type LoadBasis = 'total' | 'per-side'");
    expect(loadBasisSvc).not.toContain("export type LoadBasis = 'total' | 'per-side'");
    expect(loadBasisSvc).toContain("from '../shared/types'");

    // Compile-time + runtime shape check on LoggedExercise & LoggedExerciseInputDTO:
    const basis: BarrelLoadBasis = 'per-side';
    const sameBasis: ServiceLoadBasis = basis;
    const sampleExercise: LoggedExercise = {
      id: 'le-1',
      sessionId: 's-1',
      exerciseId: 'ex-1',
      position: 1,
      tags: [],
      setupLabel: 'dual pulley',
      loadBasis: sameBasis,
      loadUnit: null,
      eachSide: null,
      note: null,
      rating: null,
    };
    const sampleDto: LoggedExerciseInputDTO = {
      exerciseName: 'Lat Pulldown',
      position: 1,
      setupLabel: null,
      loadBasis: 'total',
      sets: [],
    };
    expect(sampleExercise.setupLabel).toBe('dual pulley');
    expect(sampleExercise.loadBasis).toBe('per-side');
    expect(sampleDto.loadBasis).toBe('total');
  });

  it('HISTORY_LIMIT is raised to 200 (D8)', () => {
    expect(HISTORY_LIMIT).toBe(200);
  });
});
