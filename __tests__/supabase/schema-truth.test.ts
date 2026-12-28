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
    const setupModelAt = files.indexOf('20270502000000_setup_model.sql');
    expect(setupModelAt).toBeGreaterThanOrEqual(0);
    expect(files[setupModelAt + 1]).toBe('20270503000000_equipment_unit.sql');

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

  it('each_side migration sorts after equipment_unit, and holds exactly one nullable add-column (20a-each-side-data)', () => {
    const migrationsDir = resolve(process.cwd(), 'supabase/migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(files[files.indexOf('20270503000001_each_side.sql')]).toBe('20270503000001_each_side.sql');
    expect(files.indexOf('20270503000001_each_side.sql')).toBe(
      files.indexOf('20270503000000_equipment_unit.sql') + 1,
    );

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

  it('training_together migration sorts after each_side: two add-columns, seven named policies, no grant, no CHECK, no backfill (P1-training-together-data)', () => {
    const migrationsDir = resolve(process.cwd(), 'supabase/migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(files.indexOf('20270503000000_equipment_unit.sql')).toBeGreaterThanOrEqual(0);
    expect(files.indexOf('20270503000002_training_together.sql')).toBe(
      files.indexOf('20270503000000_equipment_unit.sql') + 2,
    );

    const sql = read('supabase/migrations/20270503000002_training_together.sql');
    // The header carries the owner's sanction (his words) and the refusals.
    expect(sql).toContain('2026-12-22');
    expect(sql).toContain('log each others numbers');
    expect(sql).toContain('No grants change');
    expect(sql).toContain('No CHECK constraint');
    expect(sql).toContain('no backfill');
    expect(sql).toContain('Reversing');
    expect(sql).not.toMatch(/grant\s/i);

    // Strip comment lines; only the two add-columns and the seven
    // create-policy statements remain.
    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter((s) => s.length > 0);

    expect(statements).toHaveLength(9);
    // No CHECK constraint: the RLS `with check (` of a policy is not one.
    expect(statements.join(' ')).not.toMatch(/\bconstraint\b/i);
    expect(statements[0]).toBe(
      'alter table public.sessions add column if not exists ended_at timestamptz',
    );
    expect(statements[1]).toBe(
      'alter table public.logged_exercises add column if not exists logged_by uuid references public.users(id) on delete set null',
    );
    expect(sql.match(/alter table/gi)).toHaveLength(2);
    expect(sql.match(/add column if not exists/gi)).toHaveLength(2);

    const policies = statements.slice(2);
    expect(
      policies.map((p) => p.match(/^create policy (\w+) on public\.(\w+)/)!.slice(1)),
    ).toEqual([
      ['logged_exercises_partner_insert', 'logged_exercises'],
      ['logged_exercises_partner_update', 'logged_exercises'],
      ['logged_exercises_partner_delete', 'logged_exercises'],
      ['logged_sets_partner_insert', 'logged_sets'],
      ['logged_sets_partner_update', 'logged_sets'],
      ['logged_sets_partner_delete', 'logged_sets'],
      ['users_partner_read', 'users'],
    ]);
    // The partner law: every write policy is bound to the partner's
    // RUNNING session (ended_at is null) through the caller's own
    // training_partners row; nothing new touches sessions.
    for (const policy of policies.slice(0, 6)) {
      expect(policy).toContain('s.ended_at is null');
      expect(policy).toContain('tp.user_id = auth.uid()');
      expect(policy).toContain('tp.partner_id = s.user_id');
      expect(policy).toContain(' to authenticated ');
    }
    expect(policies[0]).toContain('logged_by = auth.uid()');
    expect(policies[2]).toContain('logged_by = auth.uid()');
    expect(policies[5]).toContain('le.logged_by = auth.uid()');
    expect(policies[6]).toContain('tp.user_id = auth.uid() and tp.partner_id = users.id');
    expect(sql).not.toMatch(/create policy \w+_partner_\w+ on public\.sessions/i);
  });

  it('partner_connect migration sorts after training_together and before the two 2027050300000_4/_5 files: exactly two named policies on training_partners, no grant, no CHECK, no backfill (Q1-partner-connect-fix)', () => {
    const migrationsDir = resolve(process.cwd(), 'supabase/migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(files.indexOf('20270503000002_training_together.sql')).toBeGreaterThanOrEqual(0);
    expect(files.indexOf('20270503000003_partner_connect.sql')).toBe(
      files.indexOf('20270503000002_training_together.sql') + 1,
    );

    const sql = read('supabase/migrations/20270503000003_partner_connect.sql');
    // The header carries the owner's sanction (his words) and the refusals.
    expect(sql).toContain('2026-12-22');
    expect(sql).toContain('a bad way to do it');
    expect(sql).toContain('[object Object]');
    expect(sql).toContain('No grants change');
    expect(sql).toContain('no CHECK');
    expect(sql).toContain('no backfill');
    expect(sql).toContain('Reversing');
    expect(sql).not.toMatch(/grant\s/i);

    // Strip comment lines; only the two create-policy statements remain.
    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter((s) => s.length > 0);

    expect(sql.match(/create policy/gi)).toHaveLength(2);
    expect(statements).toEqual([
      'create policy training_partners_reciprocal_insert on public.training_partners ' +
        'for insert to authenticated with check ( user_id = auth.uid() or exists ' +
        '( select 1 from public.training_partners tp where tp.user_id = auth.uid() ' +
        'and tp.partner_id = training_partners.user_id ) )',
      'create policy training_partners_reciprocal_delete on public.training_partners ' +
        'for delete to authenticated using (user_id = auth.uid() or partner_id = auth.uid())',
    ]);
    // Additive only: no table, index, column or constraint is touched
    // (one partner each stays - training_partners_user_unique is not here).
    expect(statements.join(' ')).not.toMatch(/\bconstraint\b/i);
    expect(sql).not.toMatch(/alter table|create table|create index|drop /i);
  });

  it('link_arman_tina and partner_lookup sort after partner_connect, in that order: the link is two inserts and nothing else; the lookup is ONE security-definer function, its revoke and its grant (Q3-partner-lookup)', () => {
    const migrationsDir = resolve(process.cwd(), 'supabase/migrations');
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const partnerConnectAt = files.indexOf('20270503000003_partner_connect.sql');
    expect(partnerConnectAt).toBeGreaterThanOrEqual(0);
    expect(files[partnerConnectAt + 1]).toBe('20270503000004_link_arman_tina.sql');
    expect(files[partnerConnectAt + 2]).toBe('20270503000005_partner_lookup.sql');

    // --- The one-time link: the owner's words are its sanction; the
    // SQL is exactly two inserts on training_partners, no schema, no
    // grant, no policy.
    const link = read('supabase/migrations/20270503000004_link_arman_tina.sql');
    expect(link).toContain('2026-12-22');
    expect(link).toContain('No lifter found with that partner code');
    const linkStatements = link
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter((s) => s.length > 0);
    expect(linkStatements).toHaveLength(2);
    for (const statement of linkStatements) {
      expect(statement).toMatch(/^insert into public\.training_partners \(user_id, partner_id, partner_display_name\)/);
    }
    expect(linkStatements.join(' ')).not.toMatch(/grant\s|create policy|alter table|create table|drop /i);

    // --- The lookup: the header carries the owner's words (verbatim)
    // and why the no-grants rule yields.
    const sql = read('supabase/migrations/20270503000005_partner_lookup.sql');
    // The header with its comment markers stripped, on one line.
    const flat = sql.replace(/^--\s?/gm, '').replace(/\s+/g, ' ');
    expect(flat).toContain('2026-12-22');
    expect(flat).toContain(
      '"When i write the code in either, i get \'No lifter found with that partner code.\'"',
    );
    expect(flat).toContain('security-definer function');
    expect(flat).toContain('no policy on users widens');
    expect(flat).toContain('WHY A GRANT');

    // The SQL (comments stripped): one create or replace function, one
    // revoke, one grant - and nothing else (no table, column, index,
    // policy, CHECK, trigger or backfill).
    const body = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n');
    expect(sql.match(/create or replace function/gi)).toHaveLength(1);
    expect(sql.match(/revoke all on function/gi)).toHaveLength(1);
    expect(sql.match(/grant execute on function/gi)).toHaveLength(1);
    expect(body.match(/grant\s/gi)).toHaveLength(1);
    expect(body).not.toMatch(/create policy|alter table|create table|create index|drop |insert |update |trigger|constraint/i);

    // The function names itself, its shape and its gate.
    expect(body).toContain('create or replace function public.find_partner_by_code(code text)');
    expect(body).toContain('returns table (id uuid, display_name text)');
    expect(body).toContain('language plpgsql');
    expect(body).toContain('security definer');
    expect(body).toContain('set search_path = public');
    expect(body).toContain('where u.partner_code = trim(code)');
    expect(body).toContain('limit 1');
    // Exactly two columns cross: id and display_name - never email,
    // weight_unit or rest_days.
    expect(body).toMatch(/return query\s+select u\.id, u\.display_name\s+from public\.users u/);
    expect(body).not.toMatch(/email|weight_unit|rest_days/);
    expect(body).toContain(
      'revoke all on function public.find_partner_by_code(code text) from public, anon;',
    );
    expect(body).toContain(
      'grant execute on function public.find_partner_by_code(code text) to authenticated;',
    );
  });

  it('sessions_partner_read_fix sorts last: drops sessions_partner_read and immediately recreates it with sessions.user_id qualified (Q27-partner-read-goldens)', () => {
    const files = readdirSync(resolve(process.cwd(), 'supabase/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const sessionPlanAt = files.indexOf('20270503000006_session_plan.sql');
    expect(sessionPlanAt).toBeGreaterThanOrEqual(0);
    expect(files[sessionPlanAt + 1]).toBe('20270503000007_sessions_partner_read_fix.sql');

    const sql = read('supabase/migrations/20270503000007_sessions_partner_read_fix.sql');
    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim().replace(/\s+/g, ' ').toLowerCase())
      .filter((s) => s.length > 0);

    expect(statements).toEqual([
      'drop policy if exists sessions_partner_read on public.sessions',
      'create policy sessions_partner_read on public.sessions for select to authenticated using ' +
        '( exists ( select 1 from public.training_partners tp where tp.user_id = auth.uid() ' +
        'and tp.partner_id = sessions.user_id ) )',
    ]);
    expect(statements.join(' ')).not.toMatch(/\bgrant\s|alter table|create table|insert |update |delete /i);
  });

  it('logged_range sorts after sessions_partner_read_fix: one nullable add-column + one comment, the owner\'s words as the sanction (Q33-range-was-note)', () => {
    const files = readdirSync(resolve(process.cwd(), 'supabase/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(files.indexOf('20270503000008_logged_range.sql')).toBe(
      files.indexOf('20270503000007_sessions_partner_read_fix.sql') + 1,
    );

    const sql = read('supabase/migrations/20270503000008_logged_range.sql');
    // The header carries the date and the owner's words (verbatim).
    const flat = sql.replace(/^--\s?/gm, '').replace(/\s+/g, ' ');
    expect(flat).toContain('2026-12-24');
    expect(flat).toContain(
      '"somtimes im doing 130lbs for 10-12, and then i come back and its 130lb for 8-10. how/why does that happen?"',
    );
    expect(flat).toContain('Nullable, no backfill');
    expect(flat).toContain('no policy change');
    expect(flat).toContain('no grants change');
    expect(flat).toContain('no CHECK constraint');
    expect(flat).toContain('Reversing');

    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim().replace(/\s+/g, ' '))
      .filter((s) => s.length > 0);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toBe(
      'alter table public.logged_exercises add column if not exists target_range text',
    );
    expect(statements[1]).toMatch(
      /^comment on column public\.logged_exercises\.target_range is '[^']*'$/,
    );
    // One string literal, never a `||` concatenation.
    expect(statements[1]).not.toContain('||');
    const body = statements.join(' ');
    expect(body.match(/alter table/gi)).toHaveLength(1);
    expect(body.match(/add column if not exists/gi)).toHaveLength(1);
    expect(body).not.toMatch(/\bgrant\s|create policy|create table|insert |update |delete |check\s*\(|not null/i);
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

  it('dynamic_rest_days and day_off_kinds sort after logged_range in that order: one integer column + CHECK, then the jsonb kinds with the sick_days backfill (owner, 2026-12-26)', () => {
    const files = readdirSync(resolve(process.cwd(), 'supabase/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const loggedAt = files.indexOf('20270503000008_logged_range.sql');
    expect(loggedAt).toBeGreaterThanOrEqual(0);
    expect(files[loggedAt + 1]).toBe('20270503000009_program_tuning.sql');
    expect(files[loggedAt + 2]).toBe('20270503000010_dynamic_rest_days.sql');
    expect(files[loggedAt + 3]).toBe('20270503000011_day_off_kinds.sql');
    expect(files[loggedAt + 4]).toBe('20270503000012_live_draft.sql');
    expect(files[loggedAt + 5]).toBe('20270503000013_program_preference.sql');
    expect(files[files.length - 1]).toBe('20270503000013_program_preference.sql');
    const liveSql = read('supabase/migrations/20270503000012_live_draft.sql');
    expect(liveSql).toContain('add column if not exists live_draft jsonb');

    const restSql = read('supabase/migrations/20270503000010_dynamic_rest_days.sql');
    const flatRest = restSql.replace(/^--\s?/gm, '').replace(/\s+/g, ' ');
    expect(flatRest).toContain('2026-12-26');
    expect(flatRest).toContain('3 rest days/week');
    expect(restSql).toContain(
      'add column if not exists dynamic_rest_days integer not null default 0',
    );
    expect(restSql).toContain('dynamic_rest_days >= 0 and dynamic_rest_days <= 7');

    const kindsSql = read('supabase/migrations/20270503000011_day_off_kinds.sql');
    const flatKinds = kindsSql.replace(/^--\s?/gm, '').replace(/\s+/g, ' ');
    expect(flatKinds).toContain('2026-12-26');
    expect(flatKinds).toContain('how many unplanned rests');
    expect(kindsSql).toContain("add column if not exists days_off jsonb not null default '[]'::jsonb");
    expect(kindsSql).toContain("jsonb_build_object('date', d::text, 'kind', 'sick')");
    expect(kindsSql).toContain('where cardinality(u.sick_days) > 0');
  });

  it('program_tuning (20270503000009) is the recovered Q43 migration: one nullable add-column jsonb + one column comment, the owner\'s words as the sanction', () => {
    const files = readdirSync(resolve(process.cwd(), 'supabase/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(files.indexOf('20270503000009_program_tuning.sql')).toBe(
      files.indexOf('20270503000008_logged_range.sql') + 1,
    );
    const sql = read('supabase/migrations/20270503000009_program_tuning.sql');
    const flat = sql.replace(/^--\s?/gm, '').replace(/\s+/g, ' ');
    expect(flat).toContain('2026-12-24');
    expect(flat).toContain('Tune a lift');
    expect(sql).toContain('alter table public.users add column if not exists program_tuning jsonb');
    expect(sql).toContain('comment on column public.users.program_tuning is');
    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((x) => x.trim().replace(/\s+/g, ' '))
      .filter((x) => x.length > 0);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toBe(
      'alter table public.users add column if not exists program_tuning jsonb',
    );
    expect(statements[1]).toMatch(/^comment on column public\.users\.program_tuning is '[^']*'$/);
    expect(statements.join(' ')).not.toMatch(/\bgrant\s|create policy|create table|insert |update |delete |check\s*\(/i);
  });

  it('program_preference (20270503000013) sorts after live_draft as the last file: one nullable add-column jsonb + one column comment, the owner\'s words as the sanction', () => {
    const files = readdirSync(resolve(process.cwd(), 'supabase/migrations'))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    expect(files.indexOf('20270503000013_program_preference.sql')).toBe(
      files.indexOf('20270503000012_live_draft.sql') + 1,
    );
    expect(files[files.length - 1]).toBe('20270503000013_program_preference.sql');
    const sql = read('supabase/migrations/20270503000013_program_preference.sql');
    const flat = sql.replace(/^--\s?/gm, '').replace(/\s+/g, ' ');
    expect(flat).toContain('2026-12-27');
    expect(flat).toContain('"fix this"');
    expect(flat).toContain('Nullable, no backfill');
    expect(flat).toContain('no policy change');
    expect(flat).toContain('no grants change');
    expect(flat).toContain('Reversing');
    expect(sql).toContain('alter table public.users add column if not exists program_preference jsonb');
    expect(sql).toContain('comment on column public.users.program_preference is');
    const statements = sql
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((x) => x.trim().replace(/\s+/g, ' '))
      .filter((x) => x.length > 0);
    expect(statements).toHaveLength(2);
    expect(statements[0]).toBe(
      'alter table public.users add column if not exists program_preference jsonb',
    );
    expect(statements[1]).toMatch(/^comment on column public\.users\.program_preference is '[^']*'$/);
    expect(statements.join(' ')).not.toMatch(/\bgrant\s|create policy|create table|insert |update |delete |check\s*\(|not null/i);
    // Plain ASCII, and the comment is one literal, never a concatenation.
    expect(sql).not.toMatch(/[^\x00-\x7F]/);
    expect(sql).not.toContain('||');
  });
});
