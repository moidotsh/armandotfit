// app/exercise-detail.tsx
// THE SPEC SHEET (docs/architecture/interval-thesis.md §8; redesign
// run d10, owner 2026-12-12): "What is this lift?" The NAME is the
// statement — the hero rank (40/700), wrapping, never cut. THE PLATE
// is one moving frame: the A -> B crossfade the Floor's HOW-TO already
// runs (shared/exercises/plateLoop.ts), printed monochrome sepia — an
// engraving, not a photo; one tap holds the frame, one more releases
// it. Under it,
// every section opens on a label in plain words, in caps, muted:
// YOUR BEST (the number to beat — the selected setup's last top set
// as a register line, the FIGURE in red, the label never), TRAJECTORY
// (the setup chips, then one register line per session, newest
// first), WEEKLY WORK (one ruled row per week: "Week of {date}" at
// the left, the figure with its unit at the right; the record week's
// figure in red), HOW TO DO IT (one body block) and WHAT IT TRAINS
// (prime movers / assistants by name, then the equipment line). No
// name, type line or equipment line is clamped — they wrap. When a
// draft session is active, "Add to session" on the kit's plate is the
// page's one verb.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageStyle,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  MobilePrimaryButton,
  MobileActionFooter,
} from '../components/MobilePremium';
import {
  BoardShell,
  RegisterLine,
  SectionWhisper,
  SetupRelabelResultLine,
  SetupRelabelSheet,
  formatRelabelSetupDisplay,
  formatUndoSuccessText,
  type SetupLoadBasisOutcome,
  type SetupRelabelOutcome,
  type SetupRelabelRestoredEvent,
  type SetupRelabelRow,
} from '../components/composed';
import { useAppTheme, useToast } from '../context';
import { queryKeys } from '../lib/react-query';
import { safeGoBack } from '../navigation';
import {
  HISTORY_LIMIT,
  useBodyweightHistory,
  useExerciseDetail,
  useHydrated,
  useSessionHistory,
  useWeightUnit,
} from '../hooks';
import {
  COPY_MIDDOT,
  COPY_MULTIPLY,
  deriveExerciseVolumeByWeek,
  deriveTrajectory,
  formatE1rmTrendSummary,
  fromTotalLoadKg,
  setupKey,
} from '../services';
import {
  restoreHoldersLoadBasis,
  restoreMovedHolders,
  syncHoldersWithLoadBasis,
  syncHoldersWithRelabel,
  useAuthStore,
  useWorkoutStore,
  type HolderLoadBasisSnapshot,
  type MovedHolders,
} from '../stores';
import {
  EQUIPMENT_DISPLAY_NAMES,
  EXERCISE_TYPE_DISPLAY,
  MUSCLE_DISPLAY_NAMES,
  MOVEMENT_ROLE_DISPLAY,
  plateUrl,
  equipmentSlugs,
  type MuscleSlug,
} from '../shared/exercises';
import { plateOffsetFor } from '../shared/exercises/plateOffsets';
import { IS_WEB, injectPlateKeyframes, plateLoopCss } from '../shared/exercises/plateLoop';
import { INTERVAL, theme, PAGE_GUTTER, PRESS_DIP } from '../constants';
import {
  cardioStationBySlug,
  formatCardioDuration,
  formatCardioDistance,
  formatCardioDelta,
  CARDIO_STATIONS,
} from '../shared/exercises/cardio';
import type { LoggedCardio } from '../shared/types';
import { toDisplayWeight, roundDisplayWeight, joinFacts, type WeightUnit } from '../utils';
import type { ExerciseKey } from '../shared/exercises';

/** The unit word a figure names (run 19, D1 and D2): only when the
 *  figure's unit is not the lifter's own, after the figure, one space
 *  before it. A lifter whose setups speak the lifter's unit sees nothing. */
function unitWord(figureUnit: WeightUnit, lifterUnit: WeightUnit): string {
  return figureUnit === lifterUnit ? '' : ` ${figureUnit}`;
}

/** Format the quiet split-history plain-lift count line (Setup Continuity, Run C). */
export function formatPlainLiftHintCount(
  plainCount: number,
  windowFull: boolean,
): string {
  if (windowFull) return `${plainCount}+ plain lifts`;
  return plainCount === 1 ? '1 plain lift' : `${plainCount} plain lifts`;
}

/** Accessibility label for the ASSIGN SETUP trigger on a split lift (Run C). */
export function formatPlainLiftHintAccessibilityLabel(
  plainCount: number,
  windowFull: boolean,
): string {
  return `Assign setup to ${formatPlainLiftHintCount(plainCount, windowFull)}`;
}

export default function ExerciseDetailScreen() {
  const hydrated = useHydrated();
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = hydrated ? rawSlug : undefined;
  const { colors } = useAppTheme();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const query = useExerciseDetail(slug ?? null);
  const historyQuery = useSessionHistory();
  const bodyweightQuery = useBodyweightHistory();
  const unit = useWeightUnit();
  const authStatus = useAuthStore((s) => s.status);
  const authUserId = useAuthStore((s) => s.userId);
  const isSignedIn = authStatus === 'authenticated' && !!authUserId;
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  const addExerciseToDraft = useWorkoutStore((s) => s.addExerciseToDraft);
  const addCardioToDraft = useWorkoutStore((s) => s.addCardioToDraft);

  const exercise = query.data;
  // THE PLATE LOOP — the A -> B crossfade, the same choreography the
  // Floor's HOW-TO runs (shared/exercises/plateLoop.ts): web plays the
  // injected CSS keyframes, native runs an Animated opacity loop. One
  // tap holds the frame, one more releases it.
  const [platePaused, setPlatePaused] = useState(false);
  const plateBOpacity = useRef(new Animated.Value(0)).current;
  const plateLoop = useRef<Animated.CompositeAnimation | null>(null);
  const startPlateLoop = useCallback(() => {
    plateLoop.current?.stop();
    plateBOpacity.setValue(0);
    plateLoop.current = Animated.loop(
      Animated.sequence([
        Animated.timing(plateBOpacity, {
          toValue: 1,
          duration: 600,
          delay: 1000,
          useNativeDriver: false,
        }),
        Animated.timing(plateBOpacity, {
          toValue: 0,
          duration: 600,
          delay: 1000,
          useNativeDriver: false,
        }),
      ]),
    );
    plateLoop.current.start();
  }, [plateBOpacity]);
  const stopPlateLoop = useCallback(() => {
    plateLoop.current?.stop();
    plateBOpacity.setValue(0);
  }, [plateBOpacity]);
  const platePaired = Boolean(exercise?.image && exercise?.imageB);
  const plateOffset = plateOffsetFor(slug ?? '');
  injectPlateKeyframes();
  useEffect(() => {
    if (IS_WEB) return;
    if (!platePaired || platePaused) {
      stopPlateLoop();
      return;
    }
    startPlateLoop();
  }, [platePaired, platePaused, startPlateLoop, stopPlateLoop]);
  useEffect(() => {
    setPlatePaused(false);
    stopPlateLoop();
  }, [slug, stopPlateLoop]);
  const sessions = useMemo(() => historyQuery.data ?? [], [historyQuery.data]);
  const historyWindowFull = sessions.length >= HISTORY_LIMIT;

  const typeLabel = exercise
    ? (EXERCISE_TYPE_DISPLAY[exercise.exerciseType] ?? '')
    : '';

  // THE TRAJECTORY — this lift's top set per block, grouped by setup
  // (`setupKey(exerciseName, rowSetupLabel(row))`), ordered most-recent
  // setup first. Opens on the movement's most recent setup; chips pick
  // between setups so YOUR BEST, the line, and THE WORK belong to one
  // setup at a time.
  const trajectory = useMemo(
    () =>
      exercise
        ? deriveTrajectory(sessions, exercise.name, bodyweightQuery.data ?? [])
        : null,
    [sessions, exercise, bodyweightQuery.data],
  );
  const [selectedSetupKey, setSelectedSetupKey] = useState<string | null>(null);
  const [relabelSheetOpen, setRelabelSheetOpen] = useState(false);
  const [lastRelabel, setLastRelabel] = useState<{
    outcome: SetupRelabelOutcome;
    movedHolders: MovedHolders | null;
  } | null>(null);
  const [restoredMessage, setRestoredMessage] = useState<string | null>(null);

  useEffect(() => {
    setSelectedSetupKey(null);
    setRelabelSheetOpen(false);
    setLastRelabel(null);
    setRestoredMessage(null);
  }, [slug]);

  const activeGroup = useMemo(() => {
    if (!trajectory || trajectory.groups.length === 0) return null;
    if (selectedSetupKey) {
      const found = trajectory.groups.find((g) => g.signature === selectedSetupKey);
      if (found) return found;
    }
    return trajectory.groups[0];
  }, [trajectory, selectedSetupKey]);

  // THE NUMBER TO BEAT - the selected setup's most recent top set.
  // Digits only (never an 's' suffix); per-side basis rides the caption.
  // The last lift reads in the unit it was typed in (run 19): the
  // point's own unit, else the lifter's; the unit word follows the
  // figure only when the two differ.
  const lastTime = useMemo(() => {
    if (!activeGroup || activeGroup.points.length === 0) return null;
    const latest = activeGroup.points[activeGroup.points.length - 1];
    const figureUnit = latest.loadUnit ?? unit;
    const displayKg = fromTotalLoadKg(latest.totalWeightKg, activeGroup.loadBasis);
    return {
      weight: roundDisplayWeight(toDisplayWeight(displayKg, figureUnit)),
      reps: latest.reps,
      sets: latest.sets,
      setupLabel: activeGroup.setupLabel,
      loadBasis: activeGroup.loadBasis,
      figureUnit,
      unitWord: unitWord(figureUnit, unit),
      when: new Date(latest.at).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      }),
    };
  }, [activeGroup, unit]);

  // CARDIO (pass C3): the spec sheet's cardio branch — the station's
  // sittings across recent history, newest first, with the duration Δ
  // (the ladder's first customer: the chart is printed figures).
  const stationKey = exercise ? cardioStationBySlug(exercise.slug) : null;
  const cardioHistory: Array<LoggedCardio & { startedAt: string }> = useMemo(() => {
    if (!stationKey) return [];
    const out: Array<LoggedCardio & { startedAt: string }> = [];
    for (const session of sessions) {
      for (const row of session.cardio) {
        if (row.station === stationKey) out.push({ ...row, startedAt: session.startedAt });
      }
    }
    return out.slice(0, 10);
  }, [sessions, stationKey]);

  const visiblePoints = useMemo(
    () => activeGroup?.points ?? [],
    [activeGroup],
  );
  // The work read: this lift's tonnage by week for the selected setup alone.
  const excludedSetups = useMemo(() => {
    const out = new Set<string>();
    if (!trajectory || !activeGroup) return out;
    for (const g of trajectory.groups) {
      if (g.signature !== activeGroup.signature) out.add(g.signature);
    }
    return out;
  }, [trajectory, activeGroup]);
  const weeklyVolume = useMemo(
    () =>
      exercise && activeGroup
        ? deriveExerciseVolumeByWeek(sessions, exercise.name, excludedSetups)
        : [],
    [sessions, exercise, activeGroup, excludedSetups],
  );
  const weeklyMax = useMemo(
    () => (weeklyVolume.length > 0 ? Math.max(...weeklyVolume.map((x) => x.volume)) : 0),
    [weeklyVolume],
  );

  // SPLIT-HISTORY HINT (Setup Continuity, Run C): one quiet muted/ink
  // line under the setup chips when a signed-in lifter views a lift
  // whose history is split across the plain setup and at least one
  // named setup. Opens the shared SetupRelabelSheet in place.
  const plainGroup = useMemo(
    () => trajectory?.groups.find((g) => g.setupLabel === null) ?? null,
    [trajectory],
  );
  const plainLiftCount = plainGroup?.points.length ?? 0;
  const showPlainHint =
    isSignedIn &&
    !stationKey &&
    trajectory != null &&
    trajectory.groups.length > 1 &&
    plainGroup != null &&
    plainLiftCount > 0;

  const relabelRows = useMemo<SetupRelabelRow[]>(() => {
    if (!trajectory) return [];
    return trajectory.groups.map((g) => {
      const latest = g.points.length > 0 ? g.points[g.points.length - 1] : null;
      const latestWeightKg =
        latest && latest.totalWeightKg > 0
          ? fromTotalLoadKg(latest.totalWeightKg, g.loadBasis)
          : null;
      const weightReps =
        latest && latestWeightKg != null && latest.reps > 0
          ? `${roundDisplayWeight(toDisplayWeight(latestWeightKg, unit))}${COPY_MULTIPLY}${latest.reps} ${unit}`
          : null;
      const loadText =
        weightReps != null
          ? g.loadBasis === 'per-side'
            ? `${weightReps} per hand`
            : weightReps
          : null;
      const whenText = latest
        ? new Date(latest.at).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
          })
        : null;
      return {
        key: g.signature,
        label: g.setupLabel,
        displayLabel: formatRelabelSetupDisplay(g.setupLabel),
        basis: g.loadBasis,
        lastWeightKg: latestWeightKg,
        metaLine: joinFacts([loadText, whenText]),
      };
    });
  }, [trajectory, unit]);

  const plainRelabelRow = useMemo(
    () => relabelRows.find((r) => r.label === null) ?? null,
    [relabelRows],
  );

  const relabelOpen = isSignedIn && relabelSheetOpen && plainRelabelRow != null;

  const openPlainRelabelSheet = useCallback(() => {
    if (!isSignedIn || !plainRelabelRow) return;
    setRelabelSheetOpen(true);
  }, [isSignedIn, plainRelabelRow]);

  const handleSetupRelabeled = useCallback(
    async (outcome: SetupRelabelOutcome) => {
      const movedHolders: MovedHolders | null =
        outcome.result.changed.length > 0
          ? syncHoldersWithRelabel(
              outcome.exerciseName,
              outcome.oldLabel,
              outcome.targetLabel,
            )
          : null;
      setLastRelabel({ outcome, movedHolders });
      setRestoredMessage(null);
      if (outcome.result.changed.length > 0) {
        const oldKey = setupKey(outcome.exerciseName, outcome.oldLabel);
        const nextKey = setupKey(outcome.exerciseName, outcome.targetLabel);
        setSelectedSetupKey((prev) => (prev === oldKey ? nextKey : prev));
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    },
    [queryClient],
  );

  const handleSetupRestored = useCallback(
    async (event: SetupRelabelRestoredEvent) => {
      const movedHolders =
        lastRelabel?.outcome === event.outcome ? lastRelabel.movedHolders : null;
      if (movedHolders) {
        restoreMovedHolders(movedHolders, event.outcome.oldLabel);
      }
      setLastRelabel(null);
      setRestoredMessage(formatUndoSuccessText(event.displayCount));
      const oldKey = setupKey(event.outcome.exerciseName, event.outcome.oldLabel);
      const targetKey = setupKey(event.outcome.exerciseName, event.outcome.targetLabel);
      setSelectedSetupKey((prev) => (prev === targetKey ? oldKey : prev));
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    },
    [lastRelabel, queryClient],
  );

  // LOAD BASIS (d22): the sheet's basis write landed or was undone —
  // the in-flight holders follow it exactly as they follow a relabel,
  // and the same queries re-read (history, progression and analytics
  // all live under workouts.all).
  const basisHoldersRef = useRef<HolderLoadBasisSnapshot | null>(null);
  const handleLoadBasisChanged = useCallback(
    async (outcome: SetupLoadBasisOutcome) => {
      basisHoldersRef.current =
        outcome.result.changedRows.length > 0 || outcome.result.changedSets.length > 0
          ? syncHoldersWithLoadBasis(outcome.exerciseName, outcome.setupLabel, outcome.mode)
          : null;
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    },
    [queryClient],
  );

  const handleLoadBasisRestored = useCallback(
    async (_outcome: SetupLoadBasisOutcome) => {
      const moved = basisHoldersRef.current;
      basisHoldersRef.current = null;
      if (moved) restoreHoldersLoadBasis(moved);
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    },
    [queryClient],
  );

  return (
    <BoardShell
      surface="instructions"
      onBack={safeGoBack}
      testID="entry-scroll"
      contentContainerStyle={styles.bodyContent}
    >
      {!exercise ? (
        <Text style={[styles.missing, { color: colors.textMuted }]}>
          Unknown exercise.
        </Text>
      ) : (
        <>
          {/* THE STATEMENT — the name, wrapping. */}
          <Text style={[styles.headline, { color: colors.text }]}>
            {exercise.name}
          </Text>

          {/* THE PLATE — one frame that moves: the A -> B crossfade
              the HOW-TO already runs (shared/exercises/plateLoop.ts).
              One 1px frame, the figure at full width, monochrome sepia;
              one tap holds the frame, one more releases it. */}
          {exercise.image ? (
            <Pressable
              onPress={exercise.imageB ? () => setPlatePaused((p) => !p) : undefined}
              accessibilityRole={exercise.imageB ? 'imagebutton' : 'image'}
              accessibilityLabel={
                exercise.imageB
                  ? `Plate: ${exercise.name} — ${platePaused ? 'held; tap to resume' : 'tap to hold'}`
                  : `Plate: ${exercise.name}`
              }
              style={[styles.plate, { borderColor: colors.border }]}
              testID="entry-plate"
            >
              <View style={styles.plateStack}>
                <Image
                  source={{ uri: plateUrl(exercise.image) }}
                  style={[StyleSheet.absoluteFillObject, styles.plateImage] as unknown as ImageStyle[]}
                  accessibilityElementsHidden
                  testID="entry-plate-image-a"
                  resizeMode="cover"
                />
                {exercise.imageB ? (
                  <Animated.View
                    style={[
                      StyleSheet.absoluteFillObject,
                      IS_WEB
                        ? ([
                            plateLoopCss,
                            { animationPlayState: platePaused ? 'paused' : 'running' },
                          ] as unknown as import('react-native').ViewStyle)
                        : ({ opacity: plateBOpacity } as unknown as import('react-native').ViewStyle),
                      {
                        transform: plateOffset
                          ? ([{ translateX: -plateOffset.dx, translateY: -plateOffset.dy }] as unknown as import('react-native').ViewStyle['transform'])
                          : undefined,
                      },
                    ]}
                  >
                    <Image
                      source={{ uri: plateUrl(exercise.imageB) }}
                      style={[StyleSheet.absoluteFillObject, styles.plateImage] as unknown as ImageStyle[]}
                      accessibilityElementsHidden
                      testID="entry-plate-image-b"
                      resizeMode="cover"
                    />
                  </Animated.View>
                ) : null}
              </View>
              {exercise.imageB ? (
                <Text style={[styles.plateWord, { color: colors.textMuted }]}>
                  {platePaused ? 'HELD' : `1 ${COPY_MIDDOT} 2`}
                </Text>
              ) : null}
            </Pressable>
          ) : null}

          {/* YOUR BEST — the last top set as a ruled row under its
              label. The FIGURE is the record (red); the LABEL is
              furniture — muted ink, never red (interval-thesis §2:
              furniture never wears the red). CARDIO branches: the last
              sitting's time is the number to beat (ink, not red — a
              machine sitting is a fact, and the red stays rationed to
              barbell records). */}
          <View style={styles.block}>
            <SectionWhisper>YOUR BEST</SectionWhisper>
            {stationKey && cardioHistory.length > 0 ? (
              <>
                <RegisterLine
                  monoPrefix={formatCardioDuration(cardioHistory[0].durationSec)}
                  label={CARDIO_STATIONS[cardioHistory[0].station].name}
                  figure={new Date(cardioHistory[0].startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  figureTone="muted"
                  testID="entry-cardio-last"
                />
                <Text style={[styles.typeLine, { color: colors.textMuted }]}>
                  {typeLabel}
                </Text>
              </>
            ) : null}
            {!stationKey ? (
              lastTime ? (
                <>
                  <RegisterLine
                    label={`${lastTime.weight} × ${lastTime.reps}${lastTime.unitWord}`}
                    labelTone="record"
                    figure={lastTime.when}
                    figureTone="muted"
                    testID="entry-last-line"
                  />
                  <Text style={[styles.typeLine, { color: colors.textMuted }]} testID="entry-last-caption">
                    {joinFacts([
                      lastTime.setupLabel,
                      lastTime.loadBasis === 'per-side' ? `${lastTime.figureUnit} per hand` : null,
                      `${lastTime.sets} set${lastTime.sets === 1 ? '' : 's'} last time`,
                      typeLabel || null,
                    ])}
                  </Text>
                </>
              ) : (
                <Text style={[styles.typeLine, { color: colors.textMuted }]}>
                  {typeLabel}
                </Text>
              )
            ) : null}
          </View>

          {/* THE CARDIO TRAJECTORY — the ladder: every sitting a rung
              (duration prefix · date → outcomes figure), the Δ duration
              as the second figure — ink when the time went DOWN (the
              improvement), muted when it went up. Nothing drawn; the
              trend is printed. */}
          {stationKey && cardioHistory.length >= 1 ? (
            <View style={styles.block}>
              <SectionWhisper>TRAJECTORY</SectionWhisper>
              {cardioHistory.map((row, i) => {
                const prev = cardioHistory[i + 1];
                const delta = prev ? formatCardioDelta(row.durationSec, prev.durationSec) : null;
                const improved = prev != null && row.durationSec < prev.durationSec;
                const outcomes = joinFacts([
                  row.distanceM != null ? formatCardioDistance(row.distanceM) : null,
                  row.kcal != null ? `${row.kcal} kcal` : null,
                ]);
                return (
                  <RegisterLine
                    key={row.id}
                    monoPrefix={formatCardioDuration(row.durationSec)}
                    label={new Date(row.startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    figure={delta ?? (outcomes || null)}
                    muted={prev != null && !improved}
                    accessibilityLabel={`${formatCardioDuration(row.durationSec)}${delta ? `, ${delta} versus last time` : ''}${outcomes ? `, ${outcomes}` : ''}`}
                    testID={`entry-cardio-ladder-${i}`}
                  />
                );
              })}
            </View>
          ) : null}

          {/* THE TRAJECTORY — the selected setup's top set per session as
              register lines (newest first). Opens on the movement's most
              recent setup; one chip per setup switches the whole page
              (your best, trajectory, and weekly work). */}
          {!stationKey && trajectory && activeGroup && visiblePoints.length >= 1 ? (
            <View style={styles.block}>
              <SectionWhisper>TRAJECTORY</SectionWhisper>
              {trajectory.groups.length > 1 ? (
                <View style={styles.setupChips}>
                  {trajectory.groups.map((g) => {
                    const selected = g.signature === activeGroup.signature;
                    return (
                      <Pressable
                        key={g.signature}
                        onPress={() => setSelectedSetupKey(g.signature)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`Select setup ${g.label}`}
                        style={({ pressed }) => [
                          styles.chip,
                          {
                            backgroundColor: selected ? colors.text : colors.background,
                            borderColor: selected ? colors.text : colors.border,
                            opacity: pressed ? PRESS_DIP : 1,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: selected ? colors.background : colors.textSecondary },
                          ]}
                        >
                          {g.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              {showPlainHint ? (
                <View style={styles.plainHintRow} testID="entry-plain-hint">
                  <Text
                    style={[styles.plainHintCount, { color: colors.textMuted }]}
                    testID="entry-plain-hint-count"
                  >
                    {formatPlainLiftHintCount(plainLiftCount, historyWindowFull)}
                  </Text>
                  <Pressable
                    onPress={openPlainRelabelSheet}
                    accessibilityRole="button"
                    accessibilityLabel={formatPlainLiftHintAccessibilityLabel(
                      plainLiftCount,
                      historyWindowFull,
                    )}
                    style={({ pressed }) => [
                      styles.plainHintButton,
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID="entry-plain-hint-action"
                  >
                    <Text style={[styles.plainHintActionWord, { color: colors.text }]}>
                      ASSIGN SETUP
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              <SetupRelabelResultLine
                outcome={lastRelabel?.outcome ?? null}
                restoredMessage={restoredMessage}
                onRestored={handleSetupRestored}
                testID="entry-relabel-result"
              />
              <View testID="entry-trajectory">
                {/* The trajectory's own first line — estimated 1RM first → last
                    for this setup when two or more sessions exist. */}
                {visiblePoints.length >= 2 ? (() => {
                  const first = visiblePoints[0];
                  const last = visiblePoints[visiblePoints.length - 1];
                  const summary = formatE1rmTrendSummary(first.e1rmKg, last.e1rmKg, unit);
                  const pctAria =
                    summary.pct !== null
                      ? `, ${summary.pct >= 0 ? '+' : ''}${summary.pct} percent`
                      : '';
                  return (
                    <Text
                      style={[styles.trendLine, { color: colors.text }]}
                      accessibilityLabel={`Estimated 1RM ${summary.first} to ${summary.last} ${unit}${pctAria}`}
                      testID="entry-trend"
                    >
                      {summary.summaryLine}
                    </Text>
                  );
                })() : null}
                {/* Each session line reads in the unit that lift was typed
                    in (the point's own unit, else the lifter's) and names
                    the unit only when it differs (D1, D4). */}
                {[...visiblePoints].reverse().map((p, i) => {
                  const d = new Date(p.at).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  });
                  const figureUnit = p.loadUnit ?? unit;
                  const w = roundDisplayWeight(
                    toDisplayWeight(fromTotalLoadKg(p.totalWeightKg, activeGroup.loadBasis), figureUnit),
                  );
                  return (
                    <RegisterLine
                      key={`${p.at}-${i}`}
                      label={d}
                      figure={`${w} × ${p.reps}${unitWord(figureUnit, unit)}`}
                      testID={`entry-trajectory-line-${p.at}`}
                    />
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* WEEKLY WORK — this lift's tonnage by week, one ruled row
              per week (same setup as the trajectory): "Week of {date}"
              at the left, the figure with its unit at the right; the
              record week's figure carries the red. Nothing is drawn. */}
          {weeklyVolume.length >= 2 ? (
            <View style={styles.block}>
              <SectionWhisper>WEEKLY WORK</SectionWhisper>
              <View testID="entry-volume">
                {weeklyVolume.map((w) => {
                  const figure = String(Math.round(toDisplayWeight(w.volume, unit)));
                  const isRecord = w.volume === weeklyMax && w.volume > 0;
                  return (
                    <View
                      key={w.weekStart}
                      style={[styles.weekRow, { borderBottomColor: colors.border }]}
                      accessibilityLabel={`Week of ${w.weekStart}: ${figure} ${unit}`}
                      testID={`entry-volume-line-${w.weekStart}`}
                    >
                      <Text style={[styles.weekLabel, { color: colors.textSecondary }]}>
                        {`Week of ${w.weekStart}`}
                      </Text>
                      <View style={styles.weekFigure}>
                        <Text
                          style={[
                            styles.figure,
                            { color: isRecord ? colors.brandText : colors.text },
                          ]}
                        >
                          {figure}
                        </Text>
                        <Text style={[styles.figureUnit, { color: colors.textMuted }]}>
                          {unit}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* HOW TO DO IT — the reading block. */}
          <View style={styles.block}>
            <SectionWhisper>HOW TO DO IT</SectionWhisper>
            <Text style={[styles.bodyText, { color: colors.text }]}>
              {exercise.instructions || 'No instructions available.'}
            </Text>
            {exercise.tips ? (
              <Text style={[styles.tips, { color: colors.textMuted }]}>
                Tip — {exercise.tips}
              </Text>
            ) : null}
          </View>

          {/* WHAT IT TRAINS — the muscles by name (prime movers /
              assistants; names carry it, bars are drawing), then the
              role + equipment line. The role leads (the program-type
              axis: what day this lift rides); cardio stations carry
              no role and speak equipment only. Everything wraps. */}
          {exercise.primaryMuscles.length + exercise.secondaryMuscles.length > 0 ||
          exercise.equipment.length > 0 ||
          exercise.movementRole ? (
            <View style={styles.block}>
              <SectionWhisper>WHAT IT TRAINS</SectionWhisper>
              {exercise.primaryMuscles.length + exercise.secondaryMuscles.length > 0 ? (
                <>
                  <View style={styles.measureRow}>
                    <Text style={[styles.measureRole, { color: colors.textMuted }]}>PRIME</Text>
                    <Text style={[styles.measureNames, { color: colors.text }]}>
                      {exercise.primaryMuscles
                        .map((m) => MUSCLE_DISPLAY_NAMES[m as MuscleSlug])
                        .join(', ')}
                    </Text>
                  </View>
                  {exercise.secondaryMuscles.length > 0 ? (
                    <View style={styles.measureRow}>
                      <Text style={[styles.measureRole, { color: colors.textMuted }]}>ASSIST</Text>
                      <Text style={[styles.measureNames, { color: colors.textMuted }]}>
                        {exercise.secondaryMuscles
                          .map((m) => MUSCLE_DISPLAY_NAMES[m as MuscleSlug])
                          .join(', ')}
                      </Text>
                    </View>
                  ) : null}
                </>
              ) : null}
              {exercise.equipment.length > 0 || exercise.movementRole ? (
                <Text style={[styles.equipmentLine, { color: colors.textMuted }]}>
                  {joinFacts([
                    exercise.movementRole ? MOVEMENT_ROLE_DISPLAY[exercise.movementRole] : null,
                    ...equipmentSlugs(exercise).map((slug) => EQUIPMENT_DISPLAY_NAMES[slug]),
                  ])}
                </Text>
              ) : null}
            </View>
          ) : null}
        </>
      )}

      {exercise ? (
        <SetupRelabelSheet
          open={relabelOpen}
          onOpenChange={setRelabelSheetOpen}
          exerciseName={exercise.name}
          setup={plainRelabelRow}
          setups={relabelRows}
          unit={unit}
          onRelabeled={handleSetupRelabeled}
          onLoadBasisChanged={handleLoadBasisChanged}
          onLoadBasisRestored={handleLoadBasisRestored}
          testID="entry-relabel-sheet"
        />
      ) : null}

      {isSessionActive && exercise ? (
        <View style={styles.block}>
          <MobileActionFooter>
            <MobilePrimaryButton
              onPress={() => {
                // The adder dispatch: cardio stations join the draft as
                // machine stations (the cardio dock's grammar), barbell
                // lifts as exercise stations.
                const cardioKey = cardioStationBySlug(exercise.slug);
                if (cardioKey) {
                  addCardioToDraft(cardioKey);
                } else {
                  addExerciseToDraft(
                    {
                      exerciseName: exercise.name,
                      exerciseSlug: exercise.slug as ExerciseKey | '',
                    },
                    sessions,
                  );
                }
                showToast('success', `Added ${exercise.name} to session`);
                safeGoBack();
              }}
            >
              Add to session
            </MobilePrimaryButton>
          </MobileActionFooter>
        </View>
      ) : null}
    </BoardShell>
  );
}

const styles = StyleSheet.create({
  bodyContent: { paddingHorizontal: PAGE_GUTTER, paddingTop: 4, paddingBottom: 40 },
  block: {
    ...INTERVAL.block,
  },
  // THE STATEMENT — the hero rank, wrapping.
  headline: {
    ...theme.typography.mobileHero,
  },
  // THE PLATE — one bordered box, one frame that crossfades A -> B at
  // full width (RN does not type `filter`; RN-web renders it — the cast
  // keeps the literal out of ImageStyle).
  plate: {
    borderWidth: 1,
    borderRadius: 0,
    paddingVertical: 8,
    marginTop: 12,
    marginBottom: 8,
  },
  plateStack: {
    position: 'relative' as const,
    height: 220,
    width: '100%',
  },
  plateImage: {
    filter: 'grayscale(1) sepia(0.22) contrast(1.04) brightness(1.03)',
  } as unknown as ImageStyle,
  plateWord: {
    ...theme.typography.mobileEyebrow,
    marginTop: 4,
    textAlign: 'center',
  },
  typeLine: {
    ...INTERVAL.whisperLine,
    marginTop: 2,
  },
  // The trajectory's trend line — the summary before the entries.
  trendLine: {
    ...theme.typography.mobileFigure,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    marginBottom: 2,
  },
  // THE SETUP CHIPS — 32 tall, wrapping; the chosen setup an ink
  // field with paper text.
  setupChips: {
    marginTop: 4,
    marginBottom: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 8,
    rowGap: 8,
  },
  chip: {
    minHeight: 32,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 0,
  },
  chipText: {
    ...theme.typography.mobileEyebrow,
  },
  // SPLIT-HISTORY HINT — quiet muted/ink line under the setup chips,
  // never red.
  plainHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: -4,
    marginBottom: 8,
  },
  plainHintCount: {
    ...theme.typography.mobileMeta,
    flexShrink: 1,
  },
  plainHintButton: {
    minHeight: 44,
    paddingHorizontal: 8,
    marginRight: -8,
    justifyContent: 'center',
  },
  plainHintActionWord: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  // THE WEEKLY ROW — a ruled row: the week at the left, the figure
  // with its unit at the right (never yielding space).
  weekRow: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    borderBottomWidth: 1,
  },
  weekLabel: {
    ...theme.typography.mobileMeta,
    flexShrink: 1,
  },
  weekFigure: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
    flexGrow: 0,
    flexShrink: 0,
  },
  figure: {
    ...theme.typography.mobileFigure,
  },
  figureUnit: {
    ...theme.typography.mobileLedger,
  },
  bodyText: { ...theme.typography.mobileBody },
  tips: { ...theme.typography.mobileMeta, marginTop: 10 },
  missing: { ...theme.typography.mobileMeta },
  // The measure — role furniture + names, wrapping.
  measureRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
    minHeight: 32,
  },
  measureRole: {
    ...theme.typography.mobileEyebrow,
    width: 56,
  },
  measureNames: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
  },
  equipmentLine: {
    ...theme.typography.mobileLedger,
    marginTop: 8,
  },
});
