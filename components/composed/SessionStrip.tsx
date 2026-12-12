// components/composed/SessionStrip.tsx
// Full-width red session ticker pinned under Desk headers under THE TIMETABLE.
// Reads the live draft and rest clock from stores; one tap returns to the Floor.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../context';
import { useNowTick, useRestClock, useWeightUnit } from '../../hooks';
import { useWorkoutStore } from '../../stores';
import { replaceWithWorkoutDetail } from '../../navigation';
import { theme, PRESS_DIP_PLATE } from '../../constants';
import { formatElapsed, currentStationIndex } from '../../services';
import { joinFacts, roundDisplayWeight, toDisplayWeight } from '../../utils';

function plannedSetsFromRx(targetRx: string | null | undefined): number {
  const parsed = parseInt(targetRx?.split('×')[0] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function SessionStrip() {
  const { colors } = useAppTheme();
  const startedAt = useWorkoutStore((s) => s.sessionStartedAt);
  const draft = useWorkoutStore((s) => s.draft);
  const now = useNowTick();
  const restClock = useRestClock();
  const unit = useWeightUnit();

  const elapsed = startedAt ? formatElapsed(startedAt, now) : '00:00';
  const currentExercise =
    draft && draft.exercises.length > 0
      ? draft.exercises[currentStationIndex(draft.exercises)]
      : null;
  const station = currentExercise?.exerciseName ?? null;

  const loggedSets = currentExercise ? currentExercise.sets.length : 0;
  const plannedSets = plannedSetsFromRx(currentExercise?.targetRx);
  const setSummary =
    currentExercise && plannedSets > 0
      ? `Set ${loggedSets} of ${plannedSets}`
      : currentExercise && loggedSets > 0
        ? `Set ${loggedSets}`
        : null;

  const isResting = restClock.active && !restClock.settled;
  const lastSet =
    currentExercise && currentExercise.sets.length > 0
      ? currentExercise.sets[currentExercise.sets.length - 1]
      : null;
  const nextSetText =
    lastSet && lastSet.reps != null
      ? lastSet.weight != null && lastSet.weight > 0
        ? `Next set ${roundDisplayWeight(toDisplayWeight(lastSet.weight, unit))} × ${lastSet.reps}`
        : `Next set × ${lastSet.reps}`
      : null;

  const lineOne = isResting
    ? joinFacts(['REST', restClock.readout, nextSetText])
    : joinFacts(['LIVE', elapsed, setSummary]);

  const accessibilityLabel = isResting
    ? `Session in progress, resting ${restClock.readout}${nextSetText ? `, ${nextSetText}` : ''}${station ? `, at ${station}` : ''}. Resume session`
    : `Session in progress, ${elapsed} elapsed${setSummary ? `, ${setSummary}` : ''}${station ? `, at ${station}` : ''}. Resume session`;

  return (
    <Pressable
      onPress={() => replaceWithWorkoutDetail()}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID="session-strip"
      style={({ pressed }) => [
        styles.strip,
        {
          backgroundColor: colors.brand,
          opacity: pressed ? PRESS_DIP_PLATE : 1,
        },
      ]}
    >
      <View style={styles.left}>
        <Text style={[styles.eyebrow, { color: colors.textOnBrand }]}>
          {lineOne}
        </Text>
        {station ? (
          <Text style={[styles.station, { color: colors.textOnBrand }]}>
            {station}
          </Text>
        ) : null}
      </View>
      <Text style={[styles.resume, { color: colors.textOnBrand }]}>
        Resume ›
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  strip: {
    width: '100%',
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderWidth: 0,
    borderRadius: 0,
  },
  left: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  station: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 19,
  },
  resume: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
    flexShrink: 0,
  },
});

export default SessionStrip;
