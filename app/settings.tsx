// app/settings.tsx
// THE PANEL - the interval's colophon (docs/architecture/
// interval-thesis.md §8): "This is how it's set."
//
// SETTINGS SECTIONS (Q7): the home is a short page of grouped rows in
// the index's own row grammar (56 tall, a hairline under, the title in
// ink, the value in the muted ink, the chevron; the a11y label reads
// title, value, "opens"). Every row opens one screen under
// app/settings/ that holds today's content, unrestyled: TRAINING
// (Program, Rest days, Deload week, Body weight), PARTNER (Training
// partner), YOUR SETUPS (Setups), APPEARANCE (Theme, Weight unit), then
// ACCOUNT (the signed-in line and the one verb, Sign out) and the
// colophon row. A value is a fact read from the same queries the
// screens read (no new data paths); one still loading prints nothing,
// never a placeholder word.

import React, { useEffect, useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  BoardShell,
  SettingsRow,
  SettingsSectionLabel,
  UNIT_LABELS,
  PROGRAM_EDITION_LABELS,
  PREFERENCE_LABELS,
  formatBodyWeightValue,
  formatPartnerValue,
  formatRestDaysValue,
  settingsStyles,
} from '../components/composed';
import { useAuth, useAppTheme, useToast } from '../context';
import {
  navigateToPremiumShowcase,
  navigateToSettingsAppearance,
  navigateToSettingsBodyWeight,
  navigateToSettingsDeload,
  navigateToSettingsPartner,
  navigateToSettingsProgram,
  navigateToSettingsRestDays,
  navigateToSettingsSetups,
  replaceWithLogin,
  safeGoBack,
} from '../navigation';
import { useProfile, usePwaPrompt, useSessionHistory } from '../hooks';
import { useAuthStore, useDeloadStore } from '../stores';
import { DAY_OF_WEEK_LABELS, PRESS_DIP } from '../constants';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/react-query';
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

  // THE GUEST GATE - settings is the account surface (preferences
  // persist per lifter, server-side). Guests land on the gate.
  // Reactive on status - the restore window must not slip past it.
  const authStatus = useAuthStore((s) => s.status);
  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      replaceWithLogin();
    }
  }, [authStatus]);
  const { session, signOut } = useAuth();
  const { preference, colors } = useAppTheme();
  const { showToast } = useToast();
  const pwaPrompt = usePwaPrompt();
  // The showcase route only exists where dev surfaces do - linking it
  // from a production build would land on the stubbed blank route.
  const devSurfaces = process.env.EXPO_PUBLIC_DEV_SURFACES === '1';

  // THE ROW VALUES - the same reads the screens make (D5): the profile
  // (rest days, unit), the deload flag, the weight log, the partner,
  // the session history. A value still loading prints nothing (D3).
  const profileQuery = useProfile();
  const restDays = profileQuery.data?.restDays;
  const weightUnit = profileQuery.data?.weightUnit;
  const deload = useDeloadStore((s) => s.active);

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

  const programValue = PROGRAM_EDITION_LABELS.map((e) => e.label).join(', ');
  const restDaysValue = formatRestDaysValue(restDays, DAY_OF_WEEK_LABELS);
  const deloadValue = deload ? 'On' : 'Off';
  const bodyWeightValue = formatBodyWeightValue(
    weightHistoryQuery.data?.[0],
    weightHistoryQuery.isSuccess && weightUnit != null,
    weightUnit ?? 'kg',
  );
  const partnerValue = formatPartnerValue(partnerQuery.data, partnerQuery.isSuccess);
  const setupsValue = historyQuery.isSuccess ? `${setupCount} setups` : '';
  const themeValue = PREFERENCE_LABELS[preference];
  const unitValue = weightUnit ? UNIT_LABELS[weightUnit] : '';

  return (
    <BoardShell
      surface="analytics"
      onBack={safeGoBack}
      testID="colophon-scroll"
      contentContainerStyle={settingsStyles.bodyContent}
      header={
        <Text style={[settingsStyles.headerTitle, { color: colors.text }]} numberOfLines={1}>
          Settings
        </Text>
      }
    >
      {/* TRAINING */}
      <View style={settingsStyles.block} testID="settings-group-training">
        <SettingsSectionLabel>Training</SettingsSectionLabel>
        <SettingsRow
          title="Program"
          value={programValue}
          onPress={navigateToSettingsProgram}
          testID="settings-row-program"
        />
        <SettingsRow
          title="Rest days"
          value={restDaysValue}
          onPress={navigateToSettingsRestDays}
          testID="settings-row-rest-days"
        />
        <SettingsRow
          title="Deload week"
          value={deloadValue}
          onPress={navigateToSettingsDeload}
          testID="settings-row-deload"
        />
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
      </View>

      {/* APPEARANCE */}
      <View style={settingsStyles.block} testID="settings-group-appearance">
        <SettingsSectionLabel>Appearance</SettingsSectionLabel>
        <SettingsRow
          title="Theme"
          value={themeValue}
          onPress={navigateToSettingsAppearance}
          testID="settings-row-appearance"
        />
        <SettingsRow
          title="Weight unit"
          value={unitValue}
          onPress={navigateToSettingsAppearance}
          testID="settings-row-weight-unit"
        />
      </View>

      {/* ACCOUNT - the signed-in line and the one verb: Sign out as a
          text button in the red ink. */}
      <View style={settingsStyles.block} testID="settings-account">
        <Text
          style={[settingsStyles.note, { color: colors.textMuted }]}
          numberOfLines={1}
          selectable
        >
          {`Signed in as ${session?.email ?? ''}`}
        </Text>
        <Pressable
          onPress={() => void signOut()}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          style={({ pressed }) => [
            settingsStyles.textButton,
            pressed ? { opacity: PRESS_DIP } : null,
          ]}
          testID="settings-signout"
        >
          <Text style={[settingsStyles.textButtonWord, { color: colors.brandText }]}>
            Sign out
          </Text>
        </Pressable>
      </View>

      {/* THE COLOPHON - install, version (and the design system on dev
          surfaces): ruled rows, label left, value right. */}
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
        <ColophonRow label="Version" value="0.1.0" />
      </View>
    </BoardShell>
  );
}
