// __tests__/shared/importedData.test.ts
// THE IMPORTED CATALOG's integrity — the composition law holds: unique
// slugs across the WHOLE catalog, no imported name shadows a core
// identity, every plate path resolves on disk (a plate that 404s on the
// spec sheet is a broken figure), a core plate is keyed by its CATALOG
// slug (the Cable Crunch's 'cable-rope-crunch', not slugify(name)), and
// the strength-family filter kept its word.

import { describe, expect, it } from 'vitest';
import { existsSync } from 'fs';
import { join } from 'path';
import { SYSTEM_EXERCISES, SYSTEM_EXERCISES_BY_SLUG, MUSCLE_DISPLAY_NAMES } from '../../shared/exercises/data';
import { IMPORTED_EXERCISES } from '../../shared/exercises/importedData';
import { CORE_PLATES } from '../../shared/exercises/corePlates';
import { CORE_PLATES_B } from '../../shared/exercises/corePlatesB';

describe('imported catalog', () => {
  it('the whole catalog is slug- and name-unique (ours wins)', () => {
    const slugs = new Set<string>();
    const names = new Set<string>();
    for (const e of SYSTEM_EXERCISES) {
      expect(slugs.has(e.slug), `duplicate slug ${e.slug}`).toBe(false);
      expect(names.has(e.name.toLowerCase()), `duplicate name ${e.name}`).toBe(false);
      slugs.add(e.slug);
      names.add(e.name.toLowerCase());
    }
  });

  it('imports the strength family with real copy', () => {
    expect(IMPORTED_EXERCISES.length).toBeGreaterThan(500);
    for (const e of IMPORTED_EXERCISES.slice(0, 40)) {
      expect(e.instructions.length).toBeGreaterThan(20);
    }
  });

  it('every imported muscle is a LEGAL slug VALUE (the key/value law)', () => {
    // The measure rows and THE BALANCE index muscles by slug VALUE
    // ('abs', 'upper-back') — an emitted KEY ('ABS') renders nothing
    // and counts nowhere. This test kills that bug class at CI.
    for (const e of IMPORTED_EXERCISES) {
      for (const m of [...e.primaryMuscles, ...e.secondaryMuscles]) {
        expect(MUSCLE_DISPLAY_NAMES[m as keyof typeof MUSCLE_DISPLAY_NAMES], `illegal muscle slug ${m} on ${e.name}`).toBeDefined();
      }
    }
  });

  it('no imported entry twins a core lift (the claimed-match law)', () => {
    // A core lift's matched fedb figure is THE SAME MOVEMENT — its fedb
    // entry is never imported (the Leg-Press-Calf-Raise phantom-twin
    // lesson). Structurally: no imported entry shares a plate path with
    // a core entry, because claimed figures exist only as core plates.
    const importedSlugs = new Set(IMPORTED_EXERCISES.map((e) => e.slug));
    const corePaths = new Set(
      SYSTEM_EXERCISES.filter((e) => e.image != null && !importedSlugs.has(e.slug)).map(
        (e) => e.image,
      ),
    );
    const importedPlates = IMPORTED_EXERCISES.filter((e) => e.image != null);
    for (const e of importedPlates) {
      expect(corePaths.has(e.image!), `${e.name} twins a core lift's figure`).toBe(false);
    }
    // And the specific pair that exposed the bug.
    expect(
      IMPORTED_EXERCISES.some((e) => e.slug === 'calf-press-on-the-leg-press-machine'),
    ).toBe(false);
  });

  it('every declared plate resolves on disk (sampled)', () => {
    const withPlates = SYSTEM_EXERCISES.filter((e) => e.image != null);
    // 657 imported + 82 core-matched plates compose onto the catalog.
    expect(withPlates.length).toBeGreaterThan(650);
    const root = join(__dirname, '..', '..', 'public');
    for (const e of withPlates.slice(0, 40)) {
      const p = join(root, e.image!.replace(/^\//, ''));
      expect(existsSync(p), `missing plate ${e.image}`).toBe(true);
    }
  });

  it('the abs split: abs-primary lifts carry upper abs, lower abs and obliques (2026-12-26)', () => {
    const absFamily = new Set(['abs', 'lower-abs', 'obliques']);
    const absPrimary = IMPORTED_EXERCISES.filter((e) =>
      e.primaryMuscles.some((m) => absFamily.has(m)),
    );
    const seen = new Set(
      absPrimary.flatMap((e) => e.primaryMuscles.filter((m) => absFamily.has(m))),
    );
    expect([...seen].sort()).toEqual(['abs', 'lower-abs', 'obliques']);
    // The rotation lifts credit obliques beside abs (Bicycle Crunch);
    // knee-ins and leg raises carry lower-abs.
    expect(IMPORTED_EXERCISES.find((e) => e.slug === 'air-bike')?.primaryMuscles).toEqual([
      'abs',
      'obliques',
    ]);
    expect(IMPORTED_EXERCISES.find((e) => e.slug === 'reverse-crunch')?.primaryMuscles).toEqual([
      'lower-abs',
    ]);
  });

  it('the Cable Crunch is plated under its own slug', () => {
    // The plate maps key by CATALOG slug — the way data.ts composes them
    // (image: CORE_PLATES[e.slug]). The Cable Crunch's catalog slug is
    // 'cable-rope-crunch', not slugify(name): a 'cable-crunch' key plates
    // nothing, because no entry wears that slug (the figure sat under a
    // name the spec sheet never looks up).
    expect(CORE_PLATES['cable-rope-crunch']).toBeDefined();
    expect(CORE_PLATES_B['cable-rope-crunch']).toBeDefined();
    expect('cable-crunch' in CORE_PLATES).toBe(false);
    expect('cable-crunch' in CORE_PLATES_B).toBe(false);
    // And the composed catalog wears it on the spec sheet.
    expect(SYSTEM_EXERCISES_BY_SLUG['cable-rope-crunch']?.image).toBe('/exercise-plates/cable-crunch.jpg');
  });
});
