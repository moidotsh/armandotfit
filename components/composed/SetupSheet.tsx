// components/composed/SetupSheet.tsx
//
// THE SETUP SHEET — switch or create a setup for the current movement,
// toggle its load basis (total vs per-side, locked on barbells), and
// edit the station's free note. Built on MobileSheet using only the
// existing INTERVAL tokens and primitives.

import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  MobileInput,
  MobilePrimaryButton,
  MobileSheet,
} from '../MobilePremium';
import { useAppTheme } from '../../context';
import { theme, INTERVAL, PRESS_DIP } from '../../constants';
import {
  COPY_MULTIPLY,
  RATING_GLYPH,
  isLoadBasisLocked,
  normalizeSetupLabel,
  setupKey,
  type EffortRating,
  type LoadBasis,
  type SetupSummary,
} from '../../services';
import {
  joinFacts,
  roundDisplayWeight,
  toDisplayWeight,
  type WeightUnit,
} from '../../utils';

const MS_PER_DAY = 86_400_000;
const MAX_SETUP_LABEL_LENGTH = 48;

export interface SetupSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exerciseName: string;
  /** Catalog modality (barbell locks the basis switch to total). */
  modality?: string;
  /** Current station's setup label (null = plain). */
  currentSetupLabel: string | null;
  /** Current station's load basis. */
  currentLoadBasis: LoadBasis;
  /** Current station's free note (editable). */
  note: string | null;
  /** Movement's setups from deriveSetupList. */
  setups: ReadonlyArray<SetupSummary>;
  /** Display weight unit ('lb' | 'kg'). */
  unit: WeightUnit;
  /** Reference timestamp for recency tokens (defaults to Date.now()). */
  nowMs?: number;
  /** Logged set count on the current station (informs D6 new-block note). */
  loggedSetsCount?: number;
  /** Called when the user selects an existing, plain, or newly typed setup. */
  onSelectSetup: (next: { setupLabel: string | null; loadBasis: LoadBasis }) => void;
  /** Called when the user switches load basis (disabled when barbell locked). */
  onChangeLoadBasis: (basis: LoadBasis) => void;
  /** Called when the user edits the station note. */
  onChangeNote: (note: string | null) => void;
  testID?: string;
}

function formatVerdictToken(rating: EffortRating | null): string {
  if (rating === 'light') return `${RATING_GLYPH.light} LIGHT`;
  if (rating === 'right') return `${RATING_GLYPH.right} RIGHT`;
  if (rating === 'heavy') return `${RATING_GLYPH.heavy} HEAVY`;
  return 'UNRATED';
}

function formatRecencyToken(isoDate: string, nowMs: number): string {
  const sessionDate = new Date(isoDate);
  const nowDate = new Date(nowMs);
  if (Number.isNaN(sessionDate.getTime()) || Number.isNaN(nowDate.getTime())) {
    return 'TODAY';
  }
  const sessionLocalDay = Date.UTC(
    sessionDate.getFullYear(),
    sessionDate.getMonth(),
    sessionDate.getDate(),
  );
  const nowLocalDay = Date.UTC(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
  );
  const days = Math.max(0, Math.round((nowLocalDay - sessionLocalDay) / MS_PER_DAY));
  if (days === 0) return 'TODAY';
  if (days === 1) return '1D AGO';
  return `${days}D AGO`;
}

export function SetupSheet({
  open,
  onOpenChange,
  exerciseName,
  modality = '',
  currentSetupLabel,
  currentLoadBasis,
  note,
  setups,
  unit,
  nowMs,
  loggedSetsCount = 0,
  onSelectSetup,
  onChangeLoadBasis,
  onChangeNote,
  testID,
}: SetupSheetProps) {
  const { colors } = useAppTheme();
  const tid = testID ?? 'setup-sheet';
  const [newLabel, setNewLabel] = useState('');

  useEffect(() => {
    if (open) setNewLabel('');
  }, [open, exerciseName]);

  const referenceNow = nowMs ?? Date.now();
  const basisLocked = isLoadBasisLocked(modality);
  const currentKey = setupKey(exerciseName, currentSetupLabel);
  const hasPlainInHistory = setups.some((item) => item.label === null);
  const normalizedDraft = normalizeSetupLabel(newLabel);

  const handleChoose = (label: string | null, basis: LoadBasis) => {
    const resolvedBasis: LoadBasis = basisLocked ? 'total' : basis;
    onSelectSetup({ setupLabel: label, loadBasis: resolvedBasis });
    onOpenChange(false);
  };

  const handleCreateNew = () => {
    if (!normalizedDraft) return;
    const matchKey = setupKey(exerciseName, normalizedDraft);
    const existing = setups.find((item) => item.key === matchKey);
    const basis: LoadBasis = basisLocked
      ? 'total'
      : (existing?.basis ?? currentLoadBasis);
    onSelectSetup({ setupLabel: normalizedDraft, loadBasis: basis });
    setNewLabel('');
    onOpenChange(false);
  };

  return (
    <MobileSheet
      open={open}
      onOpenChange={onOpenChange}
      showHandle={false}
      showCloseButton={false}
      testID={tid}
    >
      <ScrollView
        style={[styles.plate, { backgroundColor: colors.card }]}
        contentContainerStyle={styles.plateContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.eyebrow, { color: colors.textMuted }]}>SETUP</Text>
        <Text style={[styles.movementName, { color: colors.text }]}>
          {exerciseName}
        </Text>
        {loggedSetsCount > 0 ? (
          <Text style={[styles.splitHint, { color: colors.textMuted }]}>
            Switching setup starts a new station block. Logged sets stay on the current block.
          </Text>
        ) : null}

        {/* Existing setups from history + plain choice */}
        <View style={styles.section}>
          <Text style={[styles.eyebrow, { color: colors.textMuted }]}>YOUR SETUPS</Text>
          {setups.map((item, i) => {
            const isCurrent = item.key === currentKey;
            const displayName = item.label ?? 'Plain';
            const weightToken =
              item.lastWeightKg != null && item.lastReps > 0
                ? `${roundDisplayWeight(toDisplayWeight(item.lastWeightKg, unit))}${COPY_MULTIPLY}${item.lastReps} ${unit}${item.basis === 'per-side' ? ' per side' : ''}`
                : null;
            const metaLine = joinFacts([
              weightToken,
              formatVerdictToken(item.lastRating),
              formatRecencyToken(item.lastAt, referenceNow),
            ]);
            return (
              <Pressable
                key={item.key}
                onPress={() => handleChoose(item.label, item.basis)}
                accessibilityRole="button"
                accessibilityState={{ selected: isCurrent }}
                accessibilityLabel={`${displayName}${isCurrent ? ', current' : ''}, ${metaLine}`}
                style={({ pressed }) => [
                  styles.setupRow,
                  { borderBottomColor: colors.mobilePremium.hairlineBorder },
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`${tid}-option-${i}`}
              >
                <View style={styles.setupRowHead}>
                  <Text
                    style={[
                      styles.setupRowName,
                      { color: isCurrent ? colors.text : colors.textSecondary },
                      isCurrent ? styles.setupRowNameCurrent : null,
                    ]}
                  >
                    {displayName}
                  </Text>
                  {isCurrent ? (
                    <Text
                      style={[styles.currentMark, { color: colors.text }]}
                      testID={`${tid}-current-mark`}
                    >
                      CURRENT
                    </Text>
                  ) : null}
                </View>
                <Text style={[styles.setupRowMeta, { color: colors.textMuted }]}>
                  {metaLine}
                </Text>
              </Pressable>
            );
          })}

          {hasPlainInHistory ? null : (
            <Pressable
              onPress={() => handleChoose(null, currentLoadBasis)}
              accessibilityRole="button"
              accessibilityState={{ selected: currentSetupLabel === null }}
              accessibilityLabel={`Plain setup${currentSetupLabel === null ? ', current' : ''}`}
              style={({ pressed }) => [
                styles.setupRow,
                { borderBottomColor: colors.mobilePremium.hairlineBorder },
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID={`${tid}-option-plain`}
            >
              <View style={styles.setupRowHead}>
                <Text
                  style={[
                    styles.setupRowName,
                    { color: currentSetupLabel === null ? colors.text : colors.textSecondary },
                    currentSetupLabel === null ? styles.setupRowNameCurrent : null,
                  ]}
                >
                  Plain
                </Text>
                {currentSetupLabel === null ? (
                  <Text
                    style={[styles.currentMark, { color: colors.text }]}
                    testID={`${tid}-current-mark`}
                  >
                    CURRENT
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.setupRowMeta, { color: colors.textMuted }]}>
                No setup label
              </Text>
            </Pressable>
          )}
        </View>

        {/* New setup input (same 48-char cap and normalization as pure layer) */}
        <View style={styles.section}>
          <MobileInput
            label="New setup"
            value={newLabel}
            onChangeText={setNewLabel}
            onSubmitEditing={handleCreateNew}
            maxLength={MAX_SETUP_LABEL_LENGTH}
            placeholder="e.g. dual pulley, rope"
            testID={`${tid}-new-input`}
          />
          <View style={styles.actionGap} />
          <MobilePrimaryButton
            onPress={handleCreateNew}
            disabled={normalizedDraft === null}
            testID={`${tid}-new-submit`}
          >
            USE NEW SETUP
          </MobilePrimaryButton>
        </View>

        {/* Load basis switch (D7 — disabled when barbell locked) */}
        <View style={styles.section}>
          <Text style={[styles.eyebrow, { color: colors.textMuted }]}>LOAD BASIS</Text>
          <View style={styles.basisRow} testID={`${tid}-basis-switch`}>
            {([
              { value: 'total' as const, label: 'TOTAL' },
              { value: 'per-side' as const, label: 'PER SIDE' },
            ]).map((opt) => {
              const selected = currentLoadBasis === opt.value;
              const disabled = basisLocked;
              return (
                <Pressable
                  key={opt.value}
                  disabled={disabled}
                  onPress={() => {
                    if (disabled || selected) return;
                    onChangeLoadBasis(opt.value);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled }}
                  accessibilityLabel={
                    disabled
                      ? `${opt.label}, locked for barbell`
                      : `Load basis ${opt.label}${selected ? ', selected' : ''}`
                  }
                  style={({ pressed }) => [
                    styles.basisButton,
                    {
                      borderColor: selected
                        ? colors.text
                        : colors.mobilePremium.hairlineBorder,
                    },
                    disabled ? styles.basisDisabled : null,
                    pressed && !disabled ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID={`${tid}-basis-${opt.value}`}
                >
                  <Text
                    style={[
                      styles.basisButtonText,
                      { color: selected ? colors.text : colors.textMuted },
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {basisLocked ? (
            <Text style={[styles.basisLockNote, { color: colors.textMuted }]}>
              Barbell exercises always log total weight.
            </Text>
          ) : null}
        </View>

        {/* Station note (D10) */}
        <View style={styles.section}>
          <MobileInput
            label="Station note"
            value={note ?? ''}
            onChangeText={(text) => onChangeNote(text.length > 0 ? text : null)}
            placeholder="Seat height, pin hole, cues"
            testID={`${tid}-note-input`}
          />
        </View>
      </ScrollView>
    </MobileSheet>
  );
}

const styles = StyleSheet.create({
  plate: {
    maxHeight: 560,
  },
  plateContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 16,
  },
  eyebrow: {
    ...theme.typography.mobileEyebrow,
  },
  movementName: {
    ...INTERVAL.row,
    fontWeight: '600',
  },
  splitHint: {
    ...theme.typography.mobileLedger,
  },
  section: {
    gap: 8,
  },
  setupRow: {
    borderBottomWidth: 1,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: 'center',
    gap: 2,
  },
  setupRowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  setupRowName: {
    ...INTERVAL.row,
    flex: 1,
  },
  setupRowNameCurrent: {
    fontWeight: '600',
  },
  currentMark: {
    ...theme.typography.mobileEyebrow,
  },
  setupRowMeta: {
    ...theme.typography.mobileLedger,
    fontVariant: ['tabular-nums'],
  },
  actionGap: {
    height: 4,
  },
  basisRow: {
    flexDirection: 'row',
    gap: 8,
  },
  basisButton: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: theme.shapes.control,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  basisDisabled: {
    opacity: 0.45,
  },
  basisButtonText: {
    ...theme.typography.mobileEyebrow,
  },
  basisLockNote: {
    ...theme.typography.mobileLedger,
  },
});

export default SetupSheet;
