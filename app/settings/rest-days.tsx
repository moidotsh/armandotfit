// app/settings/rest-days.tsx
// SETTINGS SECTIONS (Q7): the Rest days row's screen. The seven-cell
// measure: a rest day is an ink field, the others are framed initials.
// Reads from the profile cache; mutates via the patch-profile mutation,
// which optimistically updates the cache so the toggle feels instant.
// Today's control, moved unrestyled.

import React, { useCallback } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SettingsBoardShell, settingsStyles } from '../../components/composed';
import { useAppTheme } from '../../context';
import { useProfile, useUpdateProfile } from '../../hooks';
import { DAY_OF_WEEK_LABELS, PRESS_DIP } from '../../constants';
import { logger } from '../../utils/logger';

export default function RestDaysSettingsScreen() {
  const { colors } = useAppTheme();
  const profileQuery = useProfile();
  const updateProfile = useUpdateProfile();
  // The profile read gates its own measure: rest-days derive the next
  // set FROM the cached list, so a toggle before the read lands would
  // mutate from [] and clobber the stored preference. Until the read
  // succeeds the measure stays silent (loading asserts nothing).
  const profileReady = profileQuery.isSuccess;
  const restDays = profileQuery.data?.restDays ?? [];

  const handleToggleRestDay = useCallback(
    (id: string) => {
      const dow = Number(id);
      if (!profileReady) return;
      if (!Number.isInteger(dow) || dow < 0 || dow > 6) return;
      const next = restDays.includes(dow)
        ? restDays.filter((d) => d !== dow)
        : [...restDays, dow].sort((a, b) => a - b);
      updateProfile.mutate({ restDays: next }, {
        onError: (err) => {
          logger.warn('mutations', 'rest-day update failed:', err.message);
        },
      });
    },
    [profileReady, restDays, updateProfile],
  );

  const restDayIds = restDays.map(String);

  return (
    <SettingsBoardShell title="Rest days" testID="settings-rest-days-scroll">
      <View style={settingsStyles.block}>
        <View style={settingsStyles.restDayRow}>
          {DAY_OF_WEEK_LABELS.map((d) => {
            const isRest = restDayIds.includes(String(d.id));
            return (
              <Pressable
                key={d.id}
                onPress={() => handleToggleRestDay(String(d.id))}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isRest, disabled: !profileReady }}
                accessibilityLabel={`${d.label} rest day`}
                style={({ pressed }) => [
                  settingsStyles.restDayCell,
                  {
                    backgroundColor: isRest ? colors.text : 'transparent',
                    borderColor: colors.border,
                  },
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`rest-day-${d.id}`}
              >
                <Text
                  style={[
                    settingsStyles.restDayLetter,
                    { color: isRest ? colors.background : colors.text },
                  ]}
                >
                  {d.label.slice(0, 1)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </SettingsBoardShell>
  );
}
