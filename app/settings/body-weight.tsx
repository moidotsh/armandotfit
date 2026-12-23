// app/settings/body-weight.tsx
// SETTINGS SECTIONS (Q7): the Body weight row's screen. The weigh-in
// log: the entry field with LOG and the list of entries with their x.
// Storage in kilograms; display converts via the unit preference.
// Ruled rows: the date left, the figure and its unit right, the delete
// cross at the row's right edge. Today's content, moved unrestyled.

import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { X } from '@tamagui/lucide-icons-2';
import { MobileInput } from '../../components/MobilePremium';
import { SettingsBoardShell, settingsStyles } from '../../components/composed';
import { useAppTheme, useToast } from '../../context';
import { useProfile } from '../../hooks';
import { PRESS_DIP, PRESS_DIP_PLATE } from '../../constants';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/react-query';
import { deleteWeight, getWeightHistory, logWeight } from '../../utils/supabase/repositories';

export default function BodyWeightSettingsScreen() {
  const { colors } = useAppTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const profileQuery = useProfile();
  const weightUnit = profileQuery.data?.weightUnit ?? 'kg';
  const [weightInput, setWeightInput] = useState('');
  const [loggingWeight, setLoggingWeight] = useState(false);
  const weightHistoryQuery = useQuery({
    queryKey: queryKeys.bodyWeight.history(),
    queryFn: async () => {
      const r = await getWeightHistory(30);
      if (!r.success) throw r.error;
      return r.data;
    },
  });
  const handleDeleteWeight = async (id: string) => {
    const r = await deleteWeight(id);
    if (r.success) {
      queryClient.invalidateQueries({ queryKey: queryKeys.bodyWeight.all });
    }
  };

  const handleLogWeight = async () => {
    // THE ONE CONVERSION BOUNDARY (invariant 5): the input reads in
    // DISPLAY units; storage stays kilograms - convert before the write.
    const displayValue = parseFloat(weightInput);
    if (!Number.isFinite(displayValue) || displayValue <= 0 || loggingWeight) return;
    const kg = weightUnit === 'lb' ? displayValue / 2.20462 : displayValue;
    if (kg <= 0 || kg > 500) return;
    setLoggingWeight(true);
    const r = await logWeight(kg);
    setLoggingWeight(false);
    if (r.success) {
      setWeightInput('');
      queryClient.invalidateQueries({ queryKey: queryKeys.bodyWeight.all });
    } else {
      showToast('error', r.error?.message ?? 'Failed to log weight');
    }
  };

  // The Log plate's disabled state - exactly the tile's old rule: a
  // write in flight, or nothing typed.
  const logDisabled = loggingWeight || !weightInput.trim();

  return (
    <SettingsBoardShell title="Body weight" testID="settings-body-weight-scroll">
      <View style={settingsStyles.block}>
        {weightHistoryQuery.data && weightHistoryQuery.data.length > 0 ? (
          <View style={[settingsStyles.register, { borderTopColor: colors.text }]}>
            {weightHistoryQuery.data.slice(0, 5).map((entry) => {
              const recordedAt = new Date(entry.recordedAt);
              return (
                <View
                  key={entry.id}
                  style={[settingsStyles.ruledRow, { borderBottomColor: colors.border }]}
                >
                  <Text style={[settingsStyles.rowMeta, { color: colors.textSecondary }]}>
                    {recordedAt.toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </Text>
                  <Text style={[settingsStyles.rowFigure, { color: colors.text }]}>
                    {weightUnit === 'lb'
                      ? `${Math.round(entry.weightKg * 2.20462)}`
                      : `${entry.weightKg}`}
                    {/* The unit rides inside the figure, a ledger rank
                        lighter than the number it qualifies. */}
                    <Text style={[settingsStyles.rowFigureUnit, { color: colors.text }]}>
                      {` ${weightUnit}`}
                    </Text>
                  </Text>
                  <Pressable
                    onPress={() => void handleDeleteWeight(entry.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete weight entry from ${recordedAt.toLocaleDateString()}`}
                    style={({ pressed }) => [
                      settingsStyles.iconButton,
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID={`weight-delete-${entry.id}`}
                  >
                    <X size={16} color={colors.textMuted} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : null}
        <View style={settingsStyles.fieldLine}>
          <MobileInput
            label=""
            value={weightInput}
            onChangeText={setWeightInput}
            placeholder={weightUnit === 'lb' ? 'Enter lb' : 'Enter kg'}
            keyboardType="numeric"
            style={[settingsStyles.bareField, settingsStyles.fieldFlush, settingsStyles.fieldGrow]}
            testID="weight-input"
          />
          {/* The Log plate - the kit's ink plate at the row measure
              (44 tall, 96 wide). Composed here, not MobilePrimaryButton:
              the kit's plate takes no accessibility label, and this one
              keeps "Log body weight". */}
          <Pressable
            onPress={() => void handleLogWeight()}
            accessibilityRole="button"
            accessibilityLabel="Log body weight"
            accessibilityState={{ disabled: logDisabled }}
            disabled={logDisabled}
            style={({ pressed }) => [
              settingsStyles.logPlate,
              {
                backgroundColor: logDisabled
                  ? colors.buttonBackgroundDisabled
                  : colors.buttonBackground,
              },
              pressed && !logDisabled ? { opacity: PRESS_DIP_PLATE } : null,
            ]}
            testID="weight-log"
          >
            <Text
              style={[
                settingsStyles.logPlateWord,
                { color: logDisabled ? colors.text : colors.textOnBrand },
              ]}
            >
              {loggingWeight ? '…' : 'Log'}
            </Text>
          </Pressable>
        </View>
      </View>
    </SettingsBoardShell>
  );
}
