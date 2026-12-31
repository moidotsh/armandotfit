// app/settings.tsx
// THE PANEL - the interval's colophon (docs/architecture/
// interval-thesis.md §8): "This is how it's set."
//
// SETTINGS SECTIONS (Q7): the home is a short page of grouped rows in
// the index's own row grammar (56 tall, a hairline under): TRAINING
// (Program, Static rest days, Dynamic rest days, Rest days a week,
// Deload week, Body weight), PARTNER (Training
// partner), YOUR SETUPS (Setups), APPEARANCE (Theme, Weight unit), then
// ACCOUNT (the signed-in line as a fact row and the one verb, Sign
// out, as a ruled row), the colophon rows, then the version line. A value is a fact read from the same queries the
// screens read (no new data paths); one still loading prints nothing,
// never a placeholder word.
//
// SETTINGS INLINE (Q8): a setting one line tall is a control ON its row
// (D1: no chevron, no value text; D4: the row is not a button, its
// cells are) - Program, Rest days, Deload week, Theme, Weight unit
// (Program joined them in Q10; its screen and route are gone). A row
// that leads to multi-line content keeps its value and the chevron and
// its screen - Body weight, Training partner, Setups. The title is the
// desk pages' own heading treatment (SettingsBoardShell).

import React, { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  SettingsBoardShell,
  SettingsRow,
  SettingsControlRow,
  SettingsDeloadSegment,
  SettingsThemeSegment,
  SettingsProgramSegment,
  SettingsUnitSegment,
  SettingsStaticRestDaysRow,
  SettingsDynamicRestDays,
  SettingsRestDaysWeek,
  SettingsSectionLabel,
  formatBodyWeightValue,
  formatPartnerValue,
  settingsStyles,
} from '../components/composed';
import { useAuth, useAppTheme, useToast } from '../context';
import {
  navigateToPremiumShowcase,
  navigateToSettingsBodyWeight,
  navigateToSettingsPartner,
  navigateToSettingsSetups,
  navigateToHistoryDoctor,
} from '../navigation';
import { useSessionHistory, usePwaPrompt, useProfile } from '../hooks';
import { scanHistory } from '../services';
import { PRESS_DIP } from '../constants';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/react-query';
import Constants from 'expo-constants';
import { appBuildId } from '../components/composed/UpdateBanner';
import { getPartner, getWeightHistory } from '../utils/supabase/repositories';
import { deriveSettingsSetupGroups } from './settings/setups';

/** One furniture row of the colophon: the label in the label style at
 *  the left, the value at the right, a hairline below. */
function ColophonRow({
  label,
  value,
  onPress,
}: {
  label: string;
  value: string;
  onPress?: () => void;
}) {
  const { colors } = useAppTheme();
  const body = (
    <>
      <Text style={[settingsStyles.rowLabel, { color: colors.textMuted }]} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[settingsStyles.rowValueText, { color: colors.text }]} numberOfLines={1}>
        {value}
      </Text>
    </>
  );
  const row = [settingsStyles.ruledRow, { borderBottomColor: colors.border }];
  if (!onPress) {
    return <View style={row}>{body}</View>;
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [row, pressed ? { opacity: PRESS_DIP } : null]}
    >
      {body}
    </Pressable>
  );
}

export default function SettingsScreen() {
  // THE GUEST GATE lives in SettingsBoardShell (settings is the account
  // surface; a guest lands on the gate, reactive on status).
  const { session, signOut } = useAuth();
  const { colors } = useAppTheme();
  const { showToast } = useToast();
  const pwaPrompt = usePwaPrompt();
  // The showcase route only exists where dev surfaces do - linking it
  // from a production build would land on the stubbed blank route.
  const devSurfaces = process.env.EXPO_PUBLIC_DEV_SURFACES === '1';

  // THE ROW VALUES - the same reads the screens make (D5): the profile
  // (unit), the weight log, the partner, the session history. A value
  // still loading prints nothing (D3).
  const profileQuery = useProfile();
  const weightUnit = profileQuery.data?.weightUnit;

  const weightHistoryQuery = useQuery({
    queryKey: queryKeys.bodyWeight.history(),
    queryFn: async () => {
      const r = await getWeightHistory(30);
      if (!r.success) throw r.error;
      return r.data;
    },
  });
  const partnerQuery = useQuery({
    queryKey: queryKeys.partner.current(),
    queryFn: async () => {
      const r = await getPartner();
      if (!r.success) throw r.error;
      return r.data;
    },
  });
  const historyQuery = useSessionHistory();
  const setupGroups = useMemo(
    () => deriveSettingsSetupGroups(historyQuery.data ?? [], weightUnit ?? 'kg'),
    [historyQuery.data, weightUnit],
  );
  const setupCount = setupGroups.reduce((sum, group) => sum + group.setups.length, 0);

  const bodyWeightValue = formatBodyWeightValue(
    weightHistoryQuery.data?.[0],
    weightHistoryQuery.isSuccess && weightUnit != null,
    weightUnit ?? 'kg',
  );
  const partnerValue = formatPartnerValue(partnerQuery.data, partnerQuery.isSuccess);
  const setupsValue = historyQuery.isSuccess ? `${setupCount} setups` : '';
  // The History Doctor's count: the suspect candidates of the same history.
  const doctorSuspects = useMemo(
    () => scanHistory(historyQuery.data ?? []).filter((c) => c.suspectCount > 0).length,
    [historyQuery.data],
  );
  const doctorValue = historyQuery.isSuccess
    ? doctorSuspects > 0
      ? `${doctorSuspects} to look at`
      : 'Clean'
    : '';
  // The build this phone loaded (web), after the version on the last line.
  const build = appBuildId();

  return (
    <SettingsBoardShell title="Settings" testID="colophon-scroll">
      {/* TRAINING */}
      <View style={settingsStyles.block} testID="settings-group-training">
        <SettingsSectionLabel>Training</SettingsSectionLabel>
        <SettingsControlRow title="Program" testID="settings-row-program">
          <SettingsProgramSegment />
        </SettingsControlRow>
        <SettingsStaticRestDaysRow />
        <SettingsControlRow
          title="Dynamic rest days"
          testID="settings-row-dynamic-rest-days"
        >
          <SettingsDynamicRestDays />
        </SettingsControlRow>
        <SettingsRestDaysWeek />
        <SettingsControlRow title="Deload week" testID="settings-row-deload">
          <SettingsDeloadSegment />
        </SettingsControlRow>
        <SettingsRow
          title="Body weight"
          value={bodyWeightValue}
          onPress={navigateToSettingsBodyWeight}
          testID="settings-row-body-weight"
        />
      </View>

      {/* PARTNER */}
      <View style={settingsStyles.block} testID="settings-group-partner">
        <SettingsSectionLabel>Partner</SettingsSectionLabel>
        <SettingsRow
          title="Training partner"
          value={partnerValue}
          onPress={navigateToSettingsPartner}
          testID="settings-row-partner"
        />
      </View>

      {/* YOUR SETUPS */}
      <View style={settingsStyles.block} testID="settings-group-setups">
        <SettingsSectionLabel>Your setups</SettingsSectionLabel>
        <SettingsRow
          title="Setups"
          value={setupsValue}
          onPress={navigateToSettingsSetups}
          testID="settings-row-setups"
        />
        <SettingsRow
          title="History doctor"
          value={doctorValue}
          onPress={navigateToHistoryDoctor}
          testID="settings-row-history-doctor"
        />
      </View>

      {/* APPEARANCE */}
      <View style={settingsStyles.block} testID="settings-group-appearance">
        <SettingsSectionLabel>Appearance</SettingsSectionLabel>
        <SettingsControlRow title="Theme" testID="settings-row-appearance">
          <SettingsThemeSegment />
        </SettingsControlRow>
        <SettingsControlRow title="Weight unit" testID="settings-row-weight-unit">
          <SettingsUnitSegment />
        </SettingsControlRow>
      </View>

      {/* ACCOUNT - the signed-in line as a fact row, then the one verb
          as a ruled row: Sign out in the red ink. */}
      <View style={settingsStyles.block} testID="settings-account">
        <SettingsSectionLabel>Account</SettingsSectionLabel>
        <ColophonRow label="Signed in as" value={session?.email ?? ''} />
        <Pressable
          onPress={() => void signOut()}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          style={({ pressed }) => [
            settingsStyles.ruledRow,
            { borderBottomColor: colors.border, justifyContent: 'center' },
            pressed ? { opacity: PRESS_DIP } : null,
          ]}
          testID="settings-signout"
        >
          <Text style={[settingsStyles.rowLabel, { color: colors.brandText }]}>Sign out</Text>
        </Pressable>
      </View>

      {/* THE COLOPHON - install (and the design system on dev surfaces):
          ruled rows, label left, value right; then the version line. */}
      <View style={settingsStyles.block} testID="settings-colophon">
        {pwaPrompt.shouldShow ? (
          <ColophonRow
            label="Install app"
            value="How?"
            onPress={() => {
              showToast(
                'info',
                pwaPrompt.platform === 'ios'
                  ? 'Safari: Share → Add to Home Screen'
                  : 'Chrome: ⋮ menu → Install app',
              );
              pwaPrompt.dismiss();
            }}
          />
        ) : null}
        {devSurfaces ? (
          <ColophonRow
            label="Design system"
            value="View"
            onPress={navigateToPremiumShowcase}
          />
        ) : null}
      </View>
      <Text
        style={[settingsStyles.note, { color: colors.textMuted }]}
        testID="settings-version-line"
      >
        {`armandotfit ${Constants.expoConfig?.version ?? ''}${build ? ` ${build}` : ''}`}
      </Text>
    </SettingsBoardShell>
  );
}
