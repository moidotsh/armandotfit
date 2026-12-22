// components/composed/EditionLine.tsx
//
// Home's recent-session row under THE TIMETABLE: a 56px ruled row with
// a hairline below. Left: relative or short date in mobileItemTitle
// ("Today", "Yesterday", else "Thu 10 Dec") over day + window in
// mobileMeta / textSecondary ("Day 2 · Morning"). Right: tonnage with
// its unit and word in mobileFigure ("18,680 lb moved"), or set count
// ("14 sets") when the session has no tonnage. All derived at read time.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP } from '../../constants';
import { resolveEachSide, rowLoadBasis, setVolumeKg } from '../../services';
import { bodyweightAsOf } from '../../utils/bodyweight';
import { useBodyweightHistory } from '../../hooks/queries';
import { SYSTEM_EXERCISES } from '../../shared/exercises';
import { useWeightUnit } from '../../hooks';
import {
  formatVolumeWeight,
  joinFacts,
  weightUnitLabel,
  type WeightUnit,
} from '../../utils';
import type { LoggedExerciseWithSets, TrainingSession } from '../../shared/types';

const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export interface EditionExerciseInput {
  exerciseName: string;
  setupLabel?: string | null;
  loadBasis?: string | null;
  /** Run 20a - the stored sides fact (null on older rows; the lift's
   *  default then decides the tonnage). */
  eachSide?: boolean | null;
  tags?: ReadonlyArray<string> | null;
  sets?: ReadonlyArray<{ weight: number | null; reps: number | null }>;
}

/** Pure relative/short date label for a recent session row. */
export function formatEditionDate(startedAt: string, now: Date = new Date()): string {
  const d = new Date(startedAt);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameDay(d, yesterday)) return 'Yesterday';
  return `${SHORT_WEEKDAYS[d.getDay()]} ${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`;
}

/** Pure right-hand figure: tonnage moved with unit, or set count when tonnage is zero. */
export function formatEditionFigure(
  tonnageKg: number,
  setCount: number,
  unit: WeightUnit,
): string | null {
  if (tonnageKg > 0) {
    return `${formatVolumeWeight(tonnageKg, unit)} ${weightUnitLabel(unit)} moved`;
  }
  if (setCount > 0) {
    return `${setCount} ${setCount === 1 ? 'set' : 'sets'}`;
  }
  return null;
}

/** Pure session tonnage in storage kg through `setVolumeKg` with each block's own basis
 *  (and both sides when the lift is done on each side - run 20a). */
export function deriveEditionTonnageKg(
  exercises: ReadonlyArray<EditionExerciseInput>,
  startedAt: string,
  bodyweightEntries: ReadonlyArray<{ weightKg: number; recordedAt: string }> = [],
): number {
  const bw =
    bodyweightEntries.length > 0
      ? bodyweightAsOf(bodyweightEntries, startedAt)
      : null;
  return exercises.reduce((n, e) => {
    const entry = SYSTEM_EXERCISES.find((sys) => sys.name === e.exerciseName);
    const factor = entry?.bodyweightLoadFactor;
    const effectiveBw = factor != null && bw != null ? factor * bw : undefined;
    const basis = rowLoadBasis({
      exerciseName: e.exerciseName,
      setupLabel: e.setupLabel,
      loadBasis: e.loadBasis,
      tags: e.tags,
      sets: [],
    });
    const eachSide = resolveEachSide(e.eachSide ?? null, entry);
    return (
      n +
      (e.sets ?? []).reduce(
        (acc, s) => acc + setVolumeKg(s, basis, effectiveBw, eachSide),
        0,
      )
    );
  }, 0);
}

export interface EditionLineProps {
  session: Pick<TrainingSession, 'id' | 'startedAt' | 'splitDay'> & {
    /** Expanded exercises — the tonnage and set count are computed from them. */
    exercises?: LoggedExerciseWithSets[];
  };
  onPress: (id: string) => void;
  /** Kept for caller compatibility; all recent rows share the 56px ruled grammar. */
  lead?: boolean;
  /** Optional clock anchor for deterministic date tests. */
  now?: Date;
}

export function EditionLine({ session, onPress, now }: EditionLineProps) {
  const { colors } = useAppTheme();
  const unit = useWeightUnit();

  // AM and PM are separate session rows; the start hour restores which
  // window this row was. 12:00 boundary — a noon session reads as Evening.
  const hour = new Date(session.startedAt).getHours();
  const windowWord = hour < 12 ? 'Morning' : 'Evening';
  const dateText = formatEditionDate(session.startedAt, now);
  const bodyweightQuery = useBodyweightHistory();
  const exercises = session.exercises ?? [];
  const tonnage = deriveEditionTonnageKg(
    exercises,
    session.startedAt,
    bodyweightQuery.data ?? [],
  );
  const setCount = exercises.reduce((n, e) => n + (e.sets?.length ?? 0), 0);

  const meta = joinFacts([
    session.splitDay != null ? `Day ${session.splitDay}` : 'Ad-hoc',
    windowWord,
  ]);
  const figure = formatEditionFigure(tonnage, setCount, unit);
  const aria = [
    new Date(session.startedAt).toLocaleDateString(),
    session.splitDay != null ? `day ${session.splitDay}` : 'ad-hoc',
    `${windowWord} session`,
    tonnage > 0
      ? `${formatVolumeWeight(tonnage, unit)} ${unit === 'lb' ? 'pounds' : 'kilograms'} moved`
      : setCount > 0
        ? `${setCount} ${setCount === 1 ? 'set' : 'sets'}`
        : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      onPress={() => onPress(session.id)}
      accessibilityRole="button"
      accessibilityLabel={`Session ${aria}`}
      testID={`recent-${session.id}`}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: colors.border },
        pressed ? { opacity: PRESS_DIP } : null,
      ]}
    >
      <View style={styles.left}>
        <Text style={[styles.date, { color: colors.text }]}>{dateText}</Text>
        <Text style={[styles.meta, { color: colors.textSecondary }]}>{meta}</Text>
      </View>
      {figure != null ? (
        <Text style={[styles.figure, { color: colors.text }]} numberOfLines={1}>
          {figure}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  left: {
    flex: 1,
    minWidth: 0,
  },
  date: {
    ...theme.typography.mobileItemTitle,
  },
  meta: {
    ...theme.typography.mobileMeta,
  },
  figure: {
    ...theme.typography.mobileFigure,
    flexGrow: 0,
    flexShrink: 0,
  },
});

export default EditionLine;
