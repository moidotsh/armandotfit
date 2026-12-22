// __tests__/components/ProgramEdit.test.ts
// Pure helper tests for SetupPinSheet's choice list (D5, D7).

import { describe, expect, it } from 'vitest';
import { buildSetupPinChoices } from '../../components/composed';
import { setupKey, type SetupSummary } from '../../services';

function makeSummary(
  exerciseName: string,
  label: string | null,
  lastAt: string,
): SetupSummary {
  return {
    key: setupKey(exerciseName, label),
    label,
    instanceCount: 2,
    lastAt,
    lastWeightKg: 60,
    lastReps: 10,
    lastRating: 'right',
    basis: 'total',
    unit: null,
    eachSide: null,
    recordTotalKg: 60,
  };
}

describe('buildSetupPinChoices', () => {
  it('lists history setups in order followed by a single Plain setup choice', () => {
    const choices = buildSetupPinChoices({
      exerciseName: 'Lat Pulldown',
      historySetups: [
        makeSummary('Lat Pulldown', 'dual pulley', '2026-12-10T10:00:00Z'),
        makeSummary('Lat Pulldown', 'single pulley', '2026-12-08T10:00:00Z'),
      ],
      currentSetupLabel: 'dual pulley',
    });

    expect(choices.map((c) => ({ kind: c.kind, label: c.label, display: c.display, isCurrent: c.isCurrent }))).toEqual([
      { kind: 'history', label: 'dual pulley', display: 'dual pulley', isCurrent: true },
      { kind: 'history', label: 'single pulley', display: 'single pulley', isCurrent: false },
      { kind: 'plain', label: null, display: 'Plain setup', isCurrent: false },
    ]);
  });

  it('does not duplicate Plain setup when history already includes a plain entry', () => {
    const plainSummary = makeSummary('Lat Pulldown', null, '2026-12-09T10:00:00Z');
    const choices = buildSetupPinChoices({
      exerciseName: 'Lat Pulldown',
      historySetups: [
        makeSummary('Lat Pulldown', 'dual pulley', '2026-12-10T10:00:00Z'),
        plainSummary,
      ],
      currentSetupLabel: null,
    });

    expect(choices).toHaveLength(2);
    expect(choices[0]).toMatchObject({ kind: 'history', label: 'dual pulley', isCurrent: false });
    expect(choices[1]).toMatchObject({
      kind: 'plain',
      label: null,
      display: 'Plain setup',
      isCurrent: true,
      summary: plainSummary,
    });
  });

  it('matches current setup case- and whitespace-insensitively and deduplicates history variants', () => {
    const choices = buildSetupPinChoices({
      exerciseName: 'Cable Row',
      historySetups: [
        makeSummary('Cable Row', 'seated, neutral, v grip', '2026-12-10T10:00:00Z'),
        makeSummary('Cable Row', 'Seated,   Neutral, V Grip', '2026-12-05T10:00:00Z'),
      ],
      currentSetupLabel: 'SEATED, neutral, v grip',
    });

    expect(choices).toHaveLength(2);
    expect(choices[0]).toMatchObject({
      kind: 'history',
      label: 'seated, neutral, v grip',
      isCurrent: true,
    });
    expect(choices[1]).toMatchObject({
      kind: 'plain',
      label: null,
      display: 'Plain setup',
      isCurrent: false,
    });
  });

  it('returns only Plain setup when the movement has no history', () => {
    const choices = buildSetupPinChoices({
      exerciseName: 'Leg Press',
      historySetups: [],
      currentSetupLabel: null,
    });

    expect(choices).toEqual([
      {
        kind: 'plain',
        key: 'plain',
        label: null,
        display: 'Plain setup',
        isCurrent: true,
      },
    ]);
  });
});
