// app/settings/appearance.tsx
// SETTINGS SECTIONS (Q7): the Theme and Weight unit rows' screen (one
// screen, both controls). THEME: the light theme, the dark theme, or the
// device's choice. WEIGHT UNIT: the display conversion preference (kg
// storage throughout; utils/weight.ts owns the arithmetic). Today's
// controls, moved unrestyled.

import React from 'react';
import { View } from 'react-native';
import {
  SettingsBoardShell,
  SettingsSectionLabel,
  SettingsSegment,
  PREFERENCE_LABELS,
  PREFERENCE_ORDER,
  UNIT_LABELS,
  settingsStyles,
} from '../../components/composed';
import { useAppTheme } from '../../context';
import { useProfile, useUpdateProfile } from '../../hooks';
import { logger } from '../../utils/logger';
import type { WeightUnit } from '../../shared/types';

export default function AppearanceSettingsScreen() {
  const { preference, setPreference } = useAppTheme();
  const profileQuery = useProfile();
  const updateProfile = useUpdateProfile();
  const weightUnit = profileQuery.data?.weightUnit ?? 'kg';

  return (
    <SettingsBoardShell title="Appearance" testID="settings-appearance-scroll">
      {/* THEME - the statement's own control. */}
      <View style={settingsStyles.block}>
        <SettingsSectionLabel>Theme</SettingsSectionLabel>
        <SettingsSegment
          label="Theme"
          value={preference}
          onChange={setPreference}
          cells={PREFERENCE_ORDER.map((pref) => ({
            value: pref,
            label: PREFERENCE_LABELS[pref],
            accessibilityLabel: `Theme ${PREFERENCE_LABELS[pref]}`,
            testID: `theme-tile-${pref}`,
          }))}
        />
      </View>

      {/* THE WEIGHT UNIT - the display conversion (storage stays
          kilograms; every read converts). */}
      <View style={settingsStyles.block}>
        <SettingsSectionLabel>Weight unit</SettingsSectionLabel>
        <SettingsSegment
          label="Weight unit"
          value={weightUnit}
          onChange={(u) => {
            if (u === weightUnit) return;
            updateProfile.mutate({ weightUnit: u }, {
              onError: (err) => {
                logger.warn('mutations', 'weight-unit update failed:', err.message);
              },
            });
          }}
          cells={[
            {
              value: 'kg' as WeightUnit,
              label: UNIT_LABELS.kg,
              accessibilityLabel: 'Weights in kilograms',
              testID: 'unit-tile-kg',
            },
            {
              value: 'lb' as WeightUnit,
              label: UNIT_LABELS.lb,
              accessibilityLabel: 'Weights in pounds',
              testID: 'unit-tile-lb',
            },
          ]}
        />
      </View>
    </SettingsBoardShell>
  );
}
