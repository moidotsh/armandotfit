// app/settings/program.tsx
// SETTINGS SECTIONS (Q7): the Program row's screen. The program edition
// - which split the app trains: 'upper' (the original) or 'lower' (the
// female equivalent). Persisted UI preference; the Floor, home, and the
// selector all follow. Today's control, moved unrestyled; the section
// label became the screen title and is gone.

import React from 'react';
import { View } from 'react-native';
import {
  SettingsBoardShell,
  SettingsSegment,
  PROGRAM_EDITION_LABELS,
  settingsStyles,
} from '../../components/composed';
import { useSplitPreferenceStore } from '../../stores';

export default function ProgramSettingsScreen() {
  const programEdition = useSplitPreferenceStore((s) => s.edition);
  const setSplitPreference = useSplitPreferenceStore((s) => s.setPreference);

  return (
    <SettingsBoardShell title="Program" testID="settings-program-scroll">
      <View style={settingsStyles.block}>
        <SettingsSegment
          label="Program"
          value={programEdition}
          onChange={(ed) => setSplitPreference({ edition: ed })}
          cells={PROGRAM_EDITION_LABELS.map((edition) => ({
            value: edition.value,
            label: edition.label,
            accessibilityLabel: `${edition.label} program`,
            testID: `edition-tile-${edition.value}`,
          }))}
        />
      </View>
    </SettingsBoardShell>
  );
}
