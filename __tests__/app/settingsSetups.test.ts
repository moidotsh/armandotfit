// __tests__/app/settingsSetups.test.ts
// Pure helper tests for Settings' "YOUR SETUPS" list, row formatting,
// grouping, omitted movements, merge target choices, and merge copy.

import { describe, expect, it } from 'vitest';
import {
  SETTINGS_PLAIN_SETUP_LABEL,
  deriveSettingsMergeTargets,
  deriveSettingsSetupGroups,
  formatSettingsMergeSentence,
  formatSettingsSetupLabel,
  type SettingsSetupGroup,
} from '../../app/settings';
import { joinSetupSentenceParts } from '../../components/composed';
import type { PlanSession } from '../../services';
import { fromDisplayWeight, joinFacts } from '../../utils';

const NOW_MS = Date.parse('2026-12-12T12:00:00.000Z');
const TWO_DAYS_AGO = '2026-12-10T12:00:00.000Z';
const FIVE_DAYS_AGO = '2026-12-07T12:00:00.000Z';
const ONE_DAY_AGO = '2026-12-11T12:00:00.000Z';

describe('deriveSettingsSetupGroups — grouping, row text, captions, omitted movements', () => {
  it('formats dual pulley at 300 x 10 two days ago with exact row strings', () => {
    const sessions: PlanSession[] = [
      {
        startedAt: TWO_DAYS_AGO,
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
          },
        ],
      },
    ];

    const groups = deriveSettingsSetupGroups(sessions, 'lb', NOW_MS);
    expect(groups).toHaveLength(1);
    expect(groups[0].exerciseName).toBe('Lat Pulldown');
    expect(groups[0].setups).toHaveLength(1);

    const row = groups[0].setups[0];
    expect(row.displayLabel).toBe('dual pulley');
    expect(row.label).toBe('dual pulley');
    expect(row.basis).toBe('total');
    expect(row.basisCaption).toBeNull();
    expect(row.weightReps).toBe('300×10 lb');
    expect(row.recency).toBe('2D AGO');
    expect(row.metaLine).toBe(joinFacts(['300×10 lb', '2D AGO']));
  });

  it('groups setups by movement, includes Plain setup alongside named setups, and formats per-side captions', () => {
    const sessions: PlanSession[] = [
      {
        startedAt: FIVE_DAYS_AGO,
        exercises: [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: null,
            loadBasis: 'per-side',
            sets: [{ weight: fromDisplayWeight(25, 'lb'), reps: 10 }],
          },
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'single pulley',
            loadBasis: 'total',
            sets: [{ weight: fromDisplayWeight(120, 'lb'), reps: 10 }],
          },
        ],
      },
      {
        startedAt: TWO_DAYS_AGO,
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
          },
        ],
      },
      {
        startedAt: ONE_DAY_AGO,
        exercises: [
          {
            exerciseName: 'dumbbell curl',
            setupLabel: 'incline',
            loadBasis: 'per-side',
            sets: [{ weight: fromDisplayWeight(30, 'lb'), reps: 10 }],
          },
        ],
      },
    ];

    const groups = deriveSettingsSetupGroups(sessions, 'lb', NOW_MS);
    // Most recently trained movement first: dumbbell curl (1D AGO), then Lat Pulldown (2D AGO).
    expect(groups.map((g) => g.exerciseName)).toEqual(['dumbbell curl', 'Lat Pulldown']);

    const curlSetups = groups[0].setups;
    expect(curlSetups.map((s) => s.displayLabel)).toEqual([
      'incline',
      SETTINGS_PLAIN_SETUP_LABEL,
    ]);
    expect(curlSetups[0].basis).toBe('per-side');
    expect(curlSetups[0].basisCaption).toBe('lb per hand');
    expect(curlSetups[0].metaLine).toBe(joinFacts(['30×10 lb per hand', '1D AGO']));

    expect(curlSetups[1].label).toBeNull();
    expect(curlSetups[1].displayLabel).toBe('Plain setup');
    expect(curlSetups[1].basisCaption).toBe('lb per hand');
    expect(curlSetups[1].metaLine).toBe(joinFacts(['25×10 lb per hand', '5D AGO']));

    const latSetups = groups[1].setups;
    expect(latSetups.map((s) => s.displayLabel)).toEqual(['dual pulley', 'single pulley']);
    expect(latSetups[0].basisCaption).toBeNull();
    expect(latSetups[0].metaLine).toBe(joinFacts(['300×10 lb', '2D AGO']));
    expect(latSetups[1].metaLine).toBe(joinFacts(['120×10 lb', '5D AGO']));
  });

  it('uses kg per side caption when unit is kg', () => {
    const sessions: PlanSession[] = [
      {
        startedAt: TWO_DAYS_AGO,
        exercises: [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: 'seated',
            loadBasis: 'per-side',
            sets: [{ weight: 15, reps: 10 }],
          },
        ],
      },
    ];

    const groups = deriveSettingsSetupGroups(sessions, 'kg', NOW_MS);
    expect(groups[0].setups[0].basisCaption).toBe('kg per hand');
    expect(groups[0].setups[0].metaLine).toBe(joinFacts(['15×10 kg per hand', '2D AGO']));
  });

  it('leaves out movements with only one plain setup and movements with no logged sets', () => {
    const sessions: PlanSession[] = [
      {
        startedAt: TWO_DAYS_AGO,
        exercises: [
          // Only one plain setup (with history) -> left out.
          {
            exerciseName: 'Barbell Squat',
            setupLabel: null,
            loadBasis: 'total',
            sets: [{ weight: 100, reps: 5 }],
          },
          // Plain setup with zero sets (no history) -> left out.
          {
            exerciseName: 'Overhead Press',
            setupLabel: null,
            loadBasis: 'total',
            sets: [],
          },
          // Named setup with zero sets (no history) -> left out.
          {
            exerciseName: 'Cable Fly',
            setupLabel: 'high pulley',
            loadBasis: 'total',
            sets: [],
          },
          // Named setup with logged sets -> included.
          {
            exerciseName: 'Cable Row',
            setupLabel: 'station 2',
            loadBasis: 'total',
            sets: [{ weight: 60, reps: 10 }],
          },
        ],
      },
    ];

    const groups = deriveSettingsSetupGroups(sessions, 'kg', NOW_MS);
    expect(groups.map((g) => g.exerciseName)).toEqual(['Cable Row']);
    expect(groups[0].setups.map((s) => s.displayLabel)).toEqual(['station 2']);

    expect(deriveSettingsSetupGroups([], 'lb', NOW_MS)).toEqual([]);
  });
});

describe('deriveSettingsMergeTargets & formatSettingsMergeSentence', () => {
  it('offers other setups of the movement plus Plain setup without duplicates or self', () => {
    const sessions: PlanSession[] = [
      {
        startedAt: TWO_DAYS_AGO,
        exercises: [
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'dual pulley',
            loadBasis: 'total',
            sets: [{ weight: 100, reps: 10 }],
          },
          {
            exerciseName: 'Lat Pulldown',
            setupLabel: 'station 2',
            loadBasis: 'total',
            sets: [{ weight: 80, reps: 10 }],
          },
        ],
      },
    ];

    const [group] = deriveSettingsSetupGroups(sessions, 'kg', NOW_MS);
    const station2 = group.setups.find((s) => s.label === 'station 2')!;
    const targets = deriveSettingsMergeTargets(group, station2);

    expect(targets.map((t) => ({ label: t.label, displayLabel: t.displayLabel }))).toEqual([
      { label: 'dual pulley', displayLabel: 'dual pulley' },
      { label: null, displayLabel: 'Plain setup' },
    ]);
  });

  it('does not duplicate Plain setup when already present, and omits self when active is Plain setup', () => {
    const sessions: PlanSession[] = [
      {
        startedAt: TWO_DAYS_AGO,
        exercises: [
          {
            exerciseName: 'Cable Row',
            setupLabel: 'station 2',
            loadBasis: 'total',
            sets: [{ weight: 60, reps: 10 }],
          },
          {
            exerciseName: 'Cable Row',
            setupLabel: null,
            loadBasis: 'total',
            sets: [{ weight: 55, reps: 10 }],
          },
        ],
      },
    ];

    const [group]: SettingsSetupGroup[] = deriveSettingsSetupGroups(sessions, 'kg', NOW_MS);
    const station2 = group.setups.find((s) => s.label === 'station 2')!;
    const plain = group.setups.find((s) => s.label === null)!;

    expect(deriveSettingsMergeTargets(group, station2).map((t) => t.displayLabel)).toEqual([
      'Plain setup',
    ]);
    expect(deriveSettingsMergeTargets(group, plain).map((t) => t.displayLabel)).toEqual([
      'station 2',
    ]);
  });

  it('formats the merge confirmation sentence clearly for named and plain setups', () => {
    expect(formatSettingsSetupLabel(null)).toBe('Plain setup');
    expect(formatSettingsSetupLabel('dual pulley')).toBe('dual pulley');

    const namedToNamed = formatSettingsMergeSentence('station 2', 'dual pulley');
    expect(joinSetupSentenceParts(namedToNamed)).toBe(
      'Every lift logged as station 2 will count as dual pulley from now on.',
    );
    expect(namedToNamed.filter((p) => p.kind === 'name').map((p) => p.value)).toEqual([
      'station 2',
      'dual pulley',
    ]);

    const namedToPlain = formatSettingsMergeSentence('station 2', null);
    expect(joinSetupSentenceParts(namedToPlain)).toBe(
      'Every lift logged as station 2 will count as Plain setup from now on.',
    );
    expect(namedToPlain.filter((p) => p.kind === 'name').map((p) => p.value)).toEqual([
      'station 2',
      'Plain setup',
    ]);

    const plainToNamed = formatSettingsMergeSentence(null, 'dual pulley');
    expect(joinSetupSentenceParts(plainToNamed)).toBe(
      'Every lift logged as Plain setup will count as dual pulley from now on.',
    );
    expect(plainToNamed.filter((p) => p.kind === 'name').map((p) => p.value)).toEqual([
      'Plain setup',
      'dual pulley',
    ]);
  });
});
