// components/composed/SetupSheet.tsx
//
// THE SETUP SHEET — switch or create a setup for the current movement,
// toggle its load basis (total vs per-side, locked on barbells), and
// edit the station's free note. Built on MobileSheet under THE TIMETABLE:
// current setup wears a 2px brand outline on all four sides (no side
// stripe), option rows print plain-word meta lines, load basis uses the
// square ruled segment treatment, and inputs use the rule fields.

import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  MobileInput,
  MobilePrimaryButton,
  MobileSheet,
} from '../MobilePremium';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP, PRESS_DIP_PLATE } from '../../constants';
import {
  COPY_MULTIPLY,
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
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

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
  if (rating === 'light') return 'too light';
  if (rating === 'right') return 'just right';
  if (rating === 'heavy') return 'too heavy';
  return 'unrated';
}

function formatRecencyToken(isoDate: string, nowMs: number): string {
  const sessionDate = new Date(isoDate);
  const nowDate = new Date(nowMs);
  if (Number.isNaN(sessionDate.getTime()) || Number.isNaN(nowDate.getTime())) {
    return 'today';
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
  if (days === 0) return 'today';
  if (days < 7) return SHORT_WEEKDAYS[sessionDate.getDay()];
  return `${SHORT_MONTHS[sessionDate.getMonth()]} ${sessionDate.getDate()}`;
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
                ? item.lastWeightKg > 0
                  ? `${roundDisplayWeight(toDisplayWeight(item.lastWeightKg, unit))} ${COPY_MULTIPLY} ${item.lastReps}`
                  : `${COPY_MULTIPLY} ${item.lastReps}`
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
                  isCurrent
                    ? [styles.setupRowCurrent, { borderColor: colors.brand }]
                    : [styles.setupRowIdle, { borderBottomColor: colors.border }],
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`${tid}-option-${i}`}
              >
                <View style={styles.setupRowHead}>
                  <Text
                    style={[styles.setupRowName, { color: colors.text }]}
                  >
                    {displayName}
                  </Text>
                  {isCurrent ? (
                    <Text
                      style={[styles.currentMark, { color: colors.brandText }]}
                      testID={`${tid}-current-mark`}
                    >
                      CURRENT
                    </Text>
                  ) : null}
                </View>
                <Text style={[styles.setupRowMeta, { color: colors.textSecondary }]}>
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
                currentSetupLabel === null
                  ? [styles.setupRowCurrent, { borderColor: colors.brand }]
                  : [styles.setupRowIdle, { borderBottomColor: colors.border }],
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID={`${tid}-option-plain`}
            >
              <View style={styles.setupRowHead}>
                <Text style={[styles.setupRowName, { color: colors.text }]}>
                  Plain
                </Text>
                {currentSetupLabel === null ? (
                  <Text
                    style={[styles.currentMark, { color: colors.brandText }]}
                    testID={`${tid}-current-mark`}
                  >
                    CURRENT
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.setupRowMeta, { color: colors.textSecondary }]}>
                No setup label
              </Text>
            </Pressable>
          )}
        </View>

        {/* New setup input (rule field from run 2; same 48-char cap + normalization) */}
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

        {/* Load basis switch (D7 — restyled segment control; locked on barbell) */}
        <View style={styles.section}>
          <Text style={[styles.eyebrow, { color: colors.textMuted }]}>LOAD BASIS</Text>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Load basis"
            style={[
              styles.basisTrack,
              {
                borderColor: colors.border,
                backgroundColor: 'transparent',
              },
              basisLocked ? styles.basisDisabled : null,
            ]}
            testID={`${tid}-basis-switch`}
          >
            {([
              { value: 'total' as const, label: 'Total' },
              { value: 'per-side' as const, label: 'Per side' },
            ]).map((opt, idx) => {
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
                    styles.basisCell,
                    {
                      backgroundColor: selected ? colors.brand : 'transparent',
                      borderLeftWidth: idx > 0 ? 1 : 0,
                      borderLeftColor: colors.border,
                    },
                    pressed && !disabled ? { opacity: PRESS_DIP_PLATE } : null,
                  ]}
                  testID={`${tid}-basis-${opt.value}`}
                >
                  <Text
                    style={[
                      styles.basisCellText,
                      { color: selected ? colors.textOnBrand : colors.text },
                    ]}
                    numberOfLines={1}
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

        {/* Station note (D10 — rule field from run 2) */}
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
    textTransform: 'uppercase',
  },
  movementName: {
    ...theme.typography.mobileSubtitle,
  },
  splitHint: {
    ...theme.typography.mobileLedger,
  },
  section: {
    gap: 8,
  },
  setupRow: {
    minHeight: 44,
    justifyContent: 'center',
    gap: 2,
    borderRadius: theme.shapes.tile,
  },
  setupRowIdle: {
    borderBottomWidth: 1,
    paddingVertical: 10,
  },
  setupRowCurrent: {
    borderWidth: 2,
    padding: 12,
  },
  setupRowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  setupRowName: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
  },
  currentMark: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  setupRowMeta: {
    ...theme.typography.mobileLedger,
    fontVariant: ['tabular-nums'],
  },
  actionGap: {
    height: 4,
  },
  basisTrack: {
    flexDirection: 'row',
    alignItems: 'stretch',
    height: 48,
    borderWidth: 1,
    borderRadius: theme.shapes.control,
  },
  basisCell: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: theme.shapes.control,
  },
  basisDisabled: {
    opacity: 0.45,
  },
  basisCellText: {
    ...theme.typography.mobileLedger,
    fontWeight: '600',
  },
  basisLockNote: {
    ...theme.typography.mobileLedger,
  },
});

export default SetupSheet;
