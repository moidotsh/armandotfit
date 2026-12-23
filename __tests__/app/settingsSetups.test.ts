// __tests__/app/settingsSetups.test.ts
// Pure helper tests for Settings' "YOUR SETUPS" list, row formatting,
// grouping, omitted movements, merge target choices, and merge copy.
// Q7: the helpers moved with their section to app/settings/setups.tsx.

import { describe, expect, it } from 'vitest';
import {
  SETTINGS_PLAIN_SETUP_LABEL,
  deriveSettingsMergeTargets,
  deriveSettingsSetupGroups,
  formatSettingsMergeSentence,
  formatSettingsSetupLabel,
  formatSettingsSetupRow,
  type SettingsSetupGroup,
} from '../../app/settings/setups';
import { joinSetupSentenceParts } from '../../components/composed';
import { deriveSetupList, type PlanSession } from '../../services';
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

describe('run 20b - a per-hand setup that is each-side names the side in its row', () => {
  const squatSessions = (eachSide: boolean | null): PlanSession[] => [
    {
      startedAt: TWO_DAYS_AGO,
      exercises: [
        {
          exerciseName: 'Bulgarian Split Squat',
          setupLabel: null,
          loadBasis: 'per-side',
          eachSide,
          sets: [{ weight: fromDisplayWeight(30, 'lb'), reps: 10 }],
        },
      ],
    },
  ];

  it('Bulgarian Split Squat per hand: the row caption reads "lb per hand, each leg" and the meta line "30×10 lb per hand, each leg"; with no stored fact the lift\'s default speaks; a stored both-together and a bilateral per-hand lift stay "lb per hand"', () => {
    // The list omits a lone plain setup (D2), so the row is built as the list builds it.
    const squatRow = (eachSide: boolean | null, unit: 'lb' | 'kg' = 'lb') =>
      formatSettingsSetupRow(
        'Bulgarian Split Squat',
        deriveSetupList(squatSessions(eachSide), 'Bulgarian Split Squat')[0],
        unit,
        NOW_MS,
      );
    // No stored fact (a legacy row): the lift's default, each leg.
    const legacy = squatRow(null);
    expect(legacy.basisCaption).toBe('lb per hand, each leg');
    expect(legacy.metaLine).toBe(joinFacts(['30×10 lb per hand, each leg', '2D AGO']));
    expect(legacy.eachSide).toBeNull();
    expect(legacy.weightReps).toBe('30×10 lb');
    // The setup's latest lift saved each-side: the same words.
    const stored = squatRow(true);
    expect(stored.basisCaption).toBe('lb per hand, each leg');
    expect(stored.eachSide).toBe(true);
    // The setup's latest lift was logged both together: the d22 caption, no side word.
    const together = squatRow(false);
    expect(together.basisCaption).toBe('lb per hand');
    expect(together.metaLine).toBe(joinFacts(['30×10 lb per hand', '2D AGO']));
    // A bilateral per-hand lift (dumbbell curl) is unchanged, and a total setup has no caption.
    const curl: PlanSession[] = [
      {
        startedAt: TWO_DAYS_AGO,
        exercises: [
          {
            exerciseName: 'Dumbbell Curl',
            setupLabel: null,
            loadBasis: 'per-side',
            eachSide: null,
            sets: [{ weight: fromDisplayWeight(30, 'lb'), reps: 10 }],
          },
          {
            exerciseName: 'Leg Press',
            setupLabel: null,
            loadBasis: 'total',
            eachSide: true,
            sets: [{ weight: fromDisplayWeight(300, 'lb'), reps: 10 }],
          },
        ],
      },
    ];
    const curlRow = formatSettingsSetupRow('Dumbbell Curl', deriveSetupList(curl, 'Dumbbell Curl')[0], 'lb', NOW_MS);
    expect(curlRow.basisCaption).toBe('lb per hand');
    expect(curlRow.metaLine).toBe(joinFacts(['30×10 lb per hand', '2D AGO']));
    const pressRow = formatSettingsSetupRow('Leg Press', deriveSetupList(curl, 'Leg Press')[0], 'lb', NOW_MS);
    expect(pressRow.basisCaption).toBeNull();
    expect(pressRow.metaLine).toBe(joinFacts(['300×10 lb', '2D AGO']));
    // In kilograms the caption converts once and keeps the word.
    const kg = squatRow(null, 'kg');
    expect(kg.basisCaption).toBe('kg per hand, each leg');
    expect(kg.metaLine).toBe(joinFacts(['13.6×10 kg per hand, each leg', '2D AGO']));
  });
});
