// app/settings/deload.tsx
// SETTINGS SECTIONS (Q7): the Deload week row's screen. One honest
// toggle; a persisted UI flag. While on, the Floor's TARGET rests at the
// Rx low end and the earned-load suggestion is off (the program itself
// never changes). Today's control, moved unrestyled.

import React from 'react';
import { View } from 'react-native';
import {
  SettingsBoardShell,
  SettingsSegment,
  settingsStyles,
} from '../../components/composed';
import { useDeloadStore } from '../../stores';

export default function DeloadSettingsScreen() {
  const deload = useDeloadStore((s) => s.active);
  const setDeload = useDeloadStore((s) => s.setActive);

  return (
    <SettingsBoardShell title="Deload week" testID="settings-deload-scroll">
      <View style={settingsStyles.block}>
        <SettingsSegment
          label="Deload week"
          value={deload}
          onChange={setDeload}
          cells={([false, true] as const).map((v) => ({
            value: v,
            label: v ? 'On' : 'Off',
            accessibilityLabel: `Deload week ${v ? 'on' : 'off'}`,
            testID: `deload-tile-${v ? 'on' : 'off'}`,
          }))}
        />
      </View>
    </SettingsBoardShell>
  );
}
