// app/history-doctor/exercise.tsx
// THE HISTORY DOCTOR - one exercise (owner, 2026-12-28): the series of one
// movement and setup as ruled rows, the proposal over them (the reference
// stretch's figure and the sentence), the suspects ticked, one write for
// every ticked session's sets, and the UNDO that lasts until the screen is
// left. The read is propose() (services/historyDoctor.ts) and the write is
// WorkoutService.rescaleHistorySets; the screen owns only the ticks. A
// series nothing doubled or halved is the manual path: x2, /2 or a typed
// weight. The default reference is the newest stretch; one tap makes the
// oldest the reference.

import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { MobileInput, MobilePrimaryButton, SegmentedControl } from '../../components/MobilePremium';
import { SettingsBoardShell, formatMonthDay, settingsStyles } from '../../components/composed';
import { PRESS_DIP, theme } from '../../constants';
import { useAppTheme, useToast } from '../../context';
import { useSessionHistory, useWeightUnit } from '../../hooks';
import { queryKeys } from '../../lib/react-query';
import { doubleWeightKg, halfWeightKg } from '../../services/setupContinuity';
import type { HistorySetChange } from '../../services/workoutService';
import {
  COPY_MULTIPLY,
  WorkoutService,
  buildLoadSeries,
  propose,
  rowSetupLabel,
  type Reference,
  type Stretch,
} from '../../services';
import { formatWeight, fromDisplayWeight, joinFacts } from '../../utils';

const ARROW = '\u2192';
const CHECK = '\u2713';

type Mode = 'x2' | 'half' | 'set';
const MODES: ReadonlyArray<{ label: string; value: Mode }> = [
  { label: `${COPY_MULTIPLY}2`, value: 'x2' },
  { label: '/2', value: 'half' },
  { label: 'Set to', value: 'set' },
];

const sessionsOf = (stretch: Stretch) => stretch.to - stretch.from + 1;

/** A stored weight under a stretch's scale (1 leaves it as stored). */
function scaledWeightKg(weightKg: number, scale: number): number {
  return scale === 2 ? doubleWeightKg(weightKg) : scale === 0.5 ? halfWeightKg(weightKg) : weightKg;
}

export default function HistoryDoctorExerciseScreen() {
  const { colors } = useAppTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { name, setup } = useLocalSearchParams<{ name: string; setup: string }>();
  const historyQuery = useSessionHistory();
  const history = historyQuery.data;
  const unit = useWeightUnit();

  const [reference, setReference] = useState<Reference>('newest');
  // Until the lifter touches a row the ticks ARE the proposal's suspects,
  // so they follow the reference; a write leaves nothing ticked.
  const [touched, setTouched] = useState(false);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [mode, setMode] = useState<Mode>('x2');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ applied: HistorySetChange[]; count: number; verb: string } | null>(null);

  const series = useMemo(
    () =>
      buildLoadSeries(history ?? []).find(
        (s) => s.exerciseName === name && (s.setupLabel ?? '') === (setup ?? ''),
      ),
    [history, name, setup],
  );
  const proposal = series ? propose(series, reference) : null;
  const suspectIds = new Set(proposal?.suspects.map((suspect) => suspect.point.sessionId));
  const tickedIds = touched ? ticked : suspectIds;
  const manual = proposal !== null && proposal.suspects.length === 0;
  const setTo = manual && mode === 'set';
  const typedValue = Number(typed);
  const setReady = typed.trim() !== '' && Number.isFinite(typedValue) && typedValue > 0;
  const typedKg = Math.round(fromDisplayWeight(typedValue, unit) * 100) / 100;

  const rows = series && proposal
    ? series.points.map((point, index) => {
        const stretch = proposal.stretches.find((s) => index >= s.from && index <= s.to)!;
        const scale = manual ? (mode === 'x2' ? 2 : mode === 'half' ? 0.5 : 1) : stretch.scale;
        return {
          point,
          stretch,
          ticked: tickedIds.has(point.sessionId),
          scale,
          newKg: setTo ? typedKg : scaledWeightKg(point.weightKg, scale),
        };
      })
    : [];
  const tickedRows = rows.filter((row) => row.ticked);
  const scales = new Set(tickedRows.map((row) => row.scale));
  const scale = tickedRows.length === 0 ? 2 : scales.size === 1 ? tickedRows[0].scale : 0;
  const verb = setTo ? 'set' : scale === 2 ? 'doubled' : scale === 0.5 ? 'halved' : 'rescaled';
  const applyLabel = setTo
    ? `Set the ${tickedRows.length} ticked sessions to ${typed.trim()} ${unit}`
    : `${scale === 2 ? 'Double' : scale === 0.5 ? 'Halve' : 'Rescale'} the ${tickedRows.length} ticked sessions`;
  const applyDisabled = tickedRows.length === 0 || busy || (setTo && !setReady);

  // The proposal's card: the anchor stretch carries the reference scale.
  const anchor = proposal
    ? proposal.stretches[reference === 'newest' ? proposal.stretches.length - 1 : 0]
    : null;
  const off = proposal ? proposal.stretches.filter((stretch) => stretch.scale !== 1) : [];
  const figureWeight = series && anchor ? formatWeight(series.points[anchor.to].weightKg, unit) : '';
  const figure = `${figureWeight} ${unit}`;
  const one = off.length === 1 ? off[0] : null;
  const about = one && one.scale === 2 ? 'half' : 'double';
  const sentence =
    anchor && one
      ? one.to < anchor.from
        ? `The last ${sessionsOf(anchor)} sessions run at ${figure}. The ${sessionsOf(one)} before them run at about ${about} that.`
        : `The first ${sessionsOf(anchor)} sessions run at ${figure}. The ${sessionsOf(one)} after them run at about ${about} that.`
      : `${off.length} stretches sit off that scale.`;

  const flipReference = () => {
    setReference(reference === 'newest' ? 'oldest' : 'newest');
    setTouched(false);
  };

  const toggleRow = (sessionId: string) => {
    const next = new Set(tickedIds);
    if (!next.delete(sessionId)) next.add(sessionId);
    setTouched(true);
    setTicked(next);
  };

  const handleApply = async () => {
    if (!history || applyDisabled) return;
    const perRow = tickedRows.map((row) => ({
      changes: (history.find((session) => session.id === row.point.sessionId)?.exercises ?? [])
        .filter((lift) => lift.exerciseName === name && (rowSetupLabel(lift) ?? '') === (setup ?? ''))
        .flatMap((lift) => lift.sets)
        .filter((set) => set.weight != null)
        // Each set from its own stored kg.
        .map((set) => ({
          setId: set.id,
          weight: setTo ? typedKg : scaledWeightKg(set.weight, row.scale),
          previousWeight: set.weight,
        })),
    }));
    setBusy(true);
    try {
      const res = await WorkoutService.rescaleHistorySets(perRow.flatMap((row) => row.changes));
      setTouched(true);
      setTicked(new Set());
      // What landed is kept for the UNDO on either path.
      const applied = res.success ? res.data.applied : res.applied;
      const landed = new Set(applied.map((change) => change.setId));
      const count = perRow.filter((row) => row.changes.some((change) => landed.has(change.setId))).length;
      if (count > 0) setDone({ applied, count, verb });
      showToast(res.success ? 'success' : 'error', res.success ? `${count} sessions ${verb}` : res.error.message);
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Could not write. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!done || busy) return;
    setBusy(true);
    try {
      const res = await WorkoutService.restoreHistorySets(done.applied);
      if (res.success) {
        setDone(null);
        showToast('success', 'Restored');
      } else {
        showToast('error', res.error.message);
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    } catch (e) {
      showToast('error', e instanceof Error ? e.message : 'Could not undo. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const note = [settingsStyles.note, { color: colors.textSecondary }];

  return (
    <SettingsBoardShell title="History doctor" testID="history-doctor-exercise-scroll">
      {/* Nothing while the read is in flight (loading asserts nothing). */}
      {!historyQuery.isSuccess ? null : !series || !proposal ? (
        <Text style={note}>No history for this exercise</Text>
      ) : (
        <>
          <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
          <Text style={note}>
            {joinFacts([
              series.setupLabel ?? 'plain',
              `${series.points.length} sessions since ${formatMonthDay(series.points[0].startedAt)}`,
            ])}
          </Text>

          {manual ? null : (
            <>
              <View style={[styles.card, { borderColor: colors.text }]} testID="history-doctor-proposal">
                <Text style={[styles.cardFigure, { color: colors.text }]}>
                  {figureWeight}
                  <Text style={[styles.cardUnit, { color: colors.textMuted }]}> {unit}</Text>
                </Text>
                <Text style={[styles.sentence, { color: colors.textSecondary }]}>{sentence}</Text>
              </View>
              <Pressable
                onPress={flipReference}
                accessibilityRole="button"
                style={({ pressed }) => [
                  settingsStyles.textButton,
                  styles.reference,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="history-doctor-reference"
              >
                <Text style={[settingsStyles.textButtonWord, { color: colors.text }]}>
                  {reference === 'newest' ? 'Use the oldest as reference' : 'Use the newest as reference'}
                </Text>
              </Pressable>
            </>
          )}

          <View style={settingsStyles.register}>
            {rows.map((row) => {
              // The last row of each stretch closes it on a red rule.
              const last = row.point === series.points[row.stretch.to];
              return (
                <Pressable
                  key={row.point.sessionId}
                  onPress={() => toggleRow(row.point.sessionId)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: row.ticked }}
                  accessibilityLabel={`${formatMonthDay(row.point.startedAt)}, ${formatWeight(row.point.weightKg, unit)} ${unit}`}
                  style={({ pressed }) => [
                    settingsStyles.ruledRow,
                    styles.row,
                    { borderBottomWidth: last ? 2 : 1, borderBottomColor: last ? colors.brand : colors.border },
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID={`history-doctor-tick-${row.point.sessionId}`}
                >
                  <View
                    style={[
                      styles.tick,
                      { borderColor: colors.text, backgroundColor: row.ticked ? colors.brand : 'transparent' },
                    ]}
                  >
                    {row.ticked ? (
                      <Text style={[styles.check, { color: colors.textOnBrand }]}>{CHECK}</Text>
                    ) : null}
                  </View>
                  <Text style={[settingsStyles.note, styles.date, { color: colors.textMuted }]} numberOfLines={1}>
                    {formatMonthDay(row.point.startedAt)}
                  </Text>
                  <Text style={[styles.figure, { color: colors.text }]}>{formatWeight(row.point.weightKg, unit)}</Text>
                  <Text style={[settingsStyles.note, styles.fill, { color: colors.textSecondary }]} numberOfLines={1}>
                    {`${COPY_MULTIPLY}${row.point.reps} with ${row.point.setCount} sets`}
                  </Text>
                  {row.ticked ? (
                    <Text style={[styles.figure, { color: colors.text }]}>
                      {`${ARROW} ${formatWeight(row.newKg, unit)}`}
                    </Text>
                  ) : row.scale === 1 && !manual ? (
                    <Text style={[settingsStyles.note, { color: colors.textMuted }]}>reference</Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          {manual ? (
            <View style={styles.modeRow}>
              <SegmentedControl
                variant="selection"
                segments={MODES}
                value={mode}
                onChange={setMode}
                accessibilityLabel="Rescale mode"
                testID="history-doctor-mode"
                style={styles.modeSegment}
              />
              {setTo ? (
                <MobileInput
                  label=""
                  value={typed}
                  onChangeText={setTyped}
                  keyboardType="numeric"
                  placeholder="Weight"
                  testID="history-doctor-set-weight"
                  style={[settingsStyles.bareField, settingsStyles.fieldFlush, styles.setField]}
                />
              ) : null}
            </View>
          ) : null}

          <MobilePrimaryButton
            testID="history-doctor-apply"
            onPress={() => void handleApply()}
            disabled={applyDisabled}
            loading={busy}
            style={styles.apply}
          >
            {applyLabel}
          </MobilePrimaryButton>

          {done ? (
            <View style={styles.doneRow} testID="history-doctor-done">
              <Text style={[settingsStyles.note, styles.fill, { color: colors.textSecondary }]}>
                {`Done. ${done.count} sessions ${done.verb}.`}
              </Text>
              <Pressable
                onPress={() => void handleUndo()}
                accessibilityRole="button"
                accessibilityLabel="Undo the rescale"
                style={({ pressed }) => [
                  settingsStyles.textButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="history-doctor-undo"
              >
                <Text style={[settingsStyles.textButtonWord, { color: colors.brandText }]}>Undo</Text>
              </Pressable>
            </View>
          ) : null}
        </>
      )}
    </SettingsBoardShell>
  );
}

const styles = StyleSheet.create({
  name: { ...theme.typography.mobileTitle },
  card: { borderWidth: 1, padding: 16, marginTop: 16 },
  cardFigure: { ...theme.typography.mobileHero },
  cardUnit: { ...theme.typography.mobileMeta },
  sentence: { ...theme.typography.mobileBody, marginTop: 8 },
  // The text button's word sits 8 in; pull it back onto the card's edge.
  reference: { marginLeft: -8, alignSelf: 'flex-start' },
  row: { minHeight: 48, gap: 12 },
  tick: { width: 22, height: 22, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  check: { fontSize: 14, lineHeight: 16, fontWeight: '700' },
  figure: { ...theme.typography.mobileFigure },
  // Dates keep one column so the figures line up.
  date: { minWidth: 44 },
  fill: { flex: 1 },
  modeRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 16 },
  // The 48 segment rides 6 down to sit on the field's 54 rule.
  modeSegment: { flex: 1, marginBottom: 6 },
  setField: { width: 120 },
  apply: { marginTop: 16 },
  doneRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
});
