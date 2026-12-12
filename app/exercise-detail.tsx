// app/exercise-detail.tsx
// THE SPEC SHEET (docs/architecture/interval-thesis.md §8): "What
// this lift is?" The NAME is the statement; the number to beat
// reads as a REGISTER LINE under a red-ink whisper (THE NUMBER TO
// BEAT — your last top set for this lift, weight × reps in mono,
// its date beside). The trajectory and the weekly work read as
// register lines too — aligned tabular lines beat drawn charts for
// exact lookup (the drawn line and the tonnage bars die with THE
// GAUGE); the record week's figure carries the red. Instructions
// read as one body block; the muscle measure reads as two text
// lines (prime movers / assistants — names carry it, bars are
// drawing); equipment whispers once. When a draft session is
// active, ADD TO SESSION is the page's one verb.

import React, { useMemo, useState, useEffect } from 'react';
import { Image, Pressable, StyleSheet, Text, View, type ImageStyle } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import {
  MobilePrimaryButton,
  MobileActionFooter,
} from '../components/MobilePremium';
import { BoardShell, RegisterLine, SectionWhisper } from '../components/composed';
import { FilterChip, FilterChipGroup } from '../components/MobilePremium';
import { useAppTheme, useToast } from '../context';
import { safeGoBack } from '../navigation';
import { plateOffsetFor } from '../shared/exercises/plateOffsets';
import { useExerciseDetail, useHydrated, useWeightUnit, useSessionHistory } from '../hooks';
import { deriveTrajectory, deriveExerciseVolumeByWeek, fromTotalLoadKg } from '../services';
import { useWorkoutStore } from '../stores';
import {
  EQUIPMENT_DISPLAY_NAMES,
  EXERCISE_TYPE_DISPLAY,
  MUSCLE_DISPLAY_NAMES,
  MOVEMENT_ROLE_DISPLAY,
  plateUrl,
  equipmentSlugs,
  type MuscleSlug,
} from '../shared/exercises';
import { INTERVAL, theme, PAGE_GUTTER, PRESS_DIP } from '../constants';
import {
  cardioStationBySlug,
  formatCardioDuration,
  formatCardioDistance,
  formatCardioDelta,
  CARDIO_STATIONS,
} from '../shared/exercises/cardio';
import type { LoggedCardio } from '../shared/types';
import { toDisplayWeight, roundDisplayWeight, joinFacts } from '../utils';
import type { ExerciseKey } from '../shared/exercises';

function injectPlateKeyframes() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('plate-loop-css')) return;
  const style = document.createElement('style');
  style.id = 'plate-loop-css';
  style.textContent = PLATE_LOOP_CSS;
  document.head.appendChild(style);
}

export default function ExerciseDetailScreen() {
  const hydrated = useHydrated();
  const { slug: rawSlug } = useLocalSearchParams<{ slug: string }>();
  const slug = hydrated ? rawSlug : undefined;
  const { colors } = useAppTheme();
  const { showToast } = useToast();
  const query = useExerciseDetail(slug ?? null);
  const historyQuery = useSessionHistory();
  const unit = useWeightUnit();
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  const addExerciseToDraft = useWorkoutStore((s) => s.addExerciseToDraft);
  const addCardioToDraft = useWorkoutStore((s) => s.addCardioToDraft);

  const exercise = query.data;
  const sessions = useMemo(() => historyQuery.data ?? [], [historyQuery.data]);

  const typeLabel = exercise
    ? (EXERCISE_TYPE_DISPLAY[exercise.exerciseType] ?? '')
    : '';

  // THE TRAJECTORY — this lift's top set per block, grouped by setup
  // (`setupKey(exerciseName, rowSetupLabel(row))`), ordered most-recent
  // setup first. Opens on the movement's most recent setup; chips pick
  // between setups so THE NUMBER TO BEAT, the line, and THE WORK belong
  // to one setup at a time.
  const trajectory = useMemo(
    () => (exercise ? deriveTrajectory(sessions, exercise.name) : null),
    [sessions, exercise],
  );
  const [selectedSetupKey, setSelectedSetupKey] = useState<string | null>(null);
  useEffect(() => {
    setSelectedSetupKey(null);
  }, [slug]);

  const activeGroup = useMemo(() => {
    if (!trajectory || trajectory.groups.length === 0) return null;
    if (selectedSetupKey) {
      const found = trajectory.groups.find((g) => g.signature === selectedSetupKey);
      if (found) return found;
    }
    return trajectory.groups[0];
  }, [trajectory, selectedSetupKey]);

  // THE NUMBER TO BEAT — the selected setup's most recent top set.
  // Digits only (never an 's' suffix); per-side basis rides the caption.
  const lastTime = useMemo(() => {
    if (!activeGroup || activeGroup.points.length === 0) return null;
    const latest = activeGroup.points[activeGroup.points.length - 1];
    const displayKg = fromTotalLoadKg(latest.totalWeightKg, activeGroup.loadBasis);
    return {
      weight: roundDisplayWeight(toDisplayWeight(displayKg, unit)),
      reps: latest.reps,
      sets: latest.sets,
      setupLabel: activeGroup.setupLabel,
      loadBasis: activeGroup.loadBasis,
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

  const [plateFrame] = useState(0);
  injectPlateKeyframes();
  // THE PLATE LOOP — pure CSS animation (see plateLoopStyle below).
  // No JavaScript state, no re-renders — the browser animates.
  // THE PLATE ALIGNMENT — the B frame's camera offset, applied as a
  // translate so the crossfade shows only the movement.
  const plateOffset = plateOffsetFor(exercise?.slug ?? '');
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
          {/* THE STATEMENT — the name. */}
          <View>
            <Text style={[styles.headline, { color: colors.text }]} numberOfLines={2}>
              {exercise.name}
            </Text>
          </View>

          {/* THE PLATE (the field-guide pass): the exercise's figure as
              a PRINT — monochrome (grayscale, a breath of sepia toward
              the cream ground), square-cut, bounded by hairline rules
              top and bottom. A field guide's engraving, not a photo
              grid: one figure per entry, static, the instructions
              carry the meaning. */}
          {exercise.image ? (
            <Pressable
              
              accessibilityRole="imagebutton"
              accessibilityLabel={
                exercise.imageB
                  ? `Plate: ${exercise.name} — ${plateFrame === 0 ? 'concentric' : 'eccentric'} frame; tap to flip`
                  : `Plate: ${exercise.name}`
              }
              style={({ pressed }) => [
                styles.plate,
                {
                  borderTopColor: colors.mobilePremium.hairlineBorder,
                  borderBottomColor: colors.mobilePremium.hairlineBorder,
                },
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID="entry-plate"
            >
              {/* Both frames stay mounted — the B frame pre-loads
                  (cached by the time you flip) and the exchange is a
                  pure opacity crossfade: the still system's repaint. */}
              <View style={styles.plateStack}>
                <Image
                  source={{ uri: plateUrl(exercise.image) }}
                  style={[
                    styles.plateImage,
                    styles.plateFrameA,
                    { opacity: 1 },
                  ]}
                  accessibilityElementsHidden
                  testID="entry-plate-image-a"
                  resizeMode="contain"
                />
                {exercise.imageB ? (
                  <View
                    style={[
                      styles.plateFrameB,
                      plateLoopStyle,
                      {
                        transform: plateOffset
                          ? ([{ translateX: -plateOffset.dx, translateY: -plateOffset.dy }] as unknown as import('react-native').ViewStyle['transform'])
                          : undefined,
                      },
                    ]}
                  >
                    <Image
                      source={{ uri: plateUrl(exercise.imageB) }}
                      style={styles.plateImage}
                      accessibilityElementsHidden
                      testID="entry-plate-image-b"
                      resizeMode="contain"
                    />
                  </View>
                ) : null}
              </View>
              {exercise.imageB ? (
                <Text style={[styles.plateWord, { color: colors.textMuted }]}>
                  '1 · 2'
                </Text>
              ) : null}
            </Pressable>
          ) : null}

          {/* THE NUMBER TO BEAT — the last top set as a ruled row
              under its whisper. The FIGURE is the record (red); the
              LABEL is furniture — muted ink, never red
              (interval-thesis §2: furniture never wears the red).
              CARDIO branches: the last sitting's time is the number to
              beat (ink, not red — a machine sitting is a fact, and the
              red stays rationed to barbell records). */}
          {stationKey && cardioHistory.length > 0 ? (
            <View style={styles.lastBlock}>
              <Text style={[styles.lastLabel, { color: colors.textMuted }]}>
                THE TIME TO BEAT
              </Text>
              <RegisterLine
                monoPrefix={formatCardioDuration(cardioHistory[0].durationSec)}
                label={CARDIO_STATIONS[cardioHistory[0].station].name}
                figure={new Date(cardioHistory[0].startedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                figureTone="muted"
                testID="entry-cardio-last"
              />
              <Text style={[styles.typeLine, { color: colors.textMuted }]} numberOfLines={1}>
                {typeLabel}
              </Text>
            </View>
          ) : null}
          {!stationKey ? (
          <View style={styles.lastBlock}>
            {lastTime ? (
              <>
                <Text style={[styles.lastLabel, { color: colors.textMuted }]}>
                  THE NUMBER TO BEAT
                </Text>
                <RegisterLine
                  label={`${lastTime.weight} × ${lastTime.reps}`}
                  labelTone="record"
                  figure={lastTime.when}
                  figureTone="muted"
                  testID="entry-last-line"
                />
                <Text style={[styles.typeLine, { color: colors.textMuted }]} testID="entry-last-caption">
                  {joinFacts([
                    lastTime.setupLabel,
                    lastTime.loadBasis === 'per-side' ? `${unit} per side` : null,
                    `${lastTime.sets} set${lastTime.sets === 1 ? '' : 's'} last time`,
                    typeLabel || null,
                  ])}
                </Text>
              </>
            ) : (
              <Text style={[styles.typeLine, { color: colors.textMuted }]} numberOfLines={1}>
                {typeLabel}
              </Text>
            )}
          </View>
          ) : null}

          {/* THE CARDIO TRAJECTORY — the ladder: every sitting a rung
              (duration prefix · prescription label → outcomes figure),
              the Δ duration as the second figure — ink when the time
              went DOWN (the improvement), muted when it went up. Nothing
              drawn; the trend is printed. */}
          {stationKey && cardioHistory.length >= 1 ? (
            <View style={styles.block}>
              <SectionWhisper>
                {`THE LADDER · ${cardioHistory.length} SITTING${cardioHistory.length === 1 ? '' : 'S'}`}
              </SectionWhisper>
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
              (number to beat, trajectory, and weekly work). */}
          {!stationKey && trajectory && activeGroup && visiblePoints.length >= 1 ? (
            <View style={styles.block}>
              <SectionWhisper>
                {joinFacts([
                  'THE TRAJECTORY',
                  `${visiblePoints.length} SESSION${visiblePoints.length === 1 ? '' : 'S'}`,
                ])}
              </SectionWhisper>
              {trajectory.groups.length > 1 ? (
                <View style={styles.variantChips}>
                  <FilterChipGroup>
                    {trajectory.groups.map((g) => (
                      <FilterChip
                        key={g.signature}
                        label={g.label}
                        selected={g.signature === activeGroup.signature}
                        onPress={() => setSelectedSetupKey(g.signature)}
                        accessibilityLabel={`Select setup ${g.label}`}
                      />
                    ))}
                  </FilterChipGroup>
                </View>
              ) : null}
              <View testID="entry-trajectory">
                {/* The trajectory's own first line — first → last for this
                    setup when two or more sessions exist. */}
                {visiblePoints.length >= 2 ? (() => {
                  const first = visiblePoints[0];
                  const last = visiblePoints[visiblePoints.length - 1];
                  const w0 = roundDisplayWeight(
                    toDisplayWeight(fromTotalLoadKg(first.totalWeightKg, activeGroup.loadBasis), unit),
                  );
                  const w1 = roundDisplayWeight(
                    toDisplayWeight(fromTotalLoadKg(last.totalWeightKg, activeGroup.loadBasis), unit),
                  );
                  const pct = w0 > 0 ? Math.round(((w1 - w0) / w0) * 100) : 0;
                  const unitCaption =
                    activeGroup.loadBasis === 'per-side' ? `${unit} per side` : unit;
                  return (
                    <Text style={[styles.trendLine, { color: colors.text }]} testID="entry-trend">
                      {joinFacts([`${w0} → ${w1} ${unitCaption}`, `${pct >= 0 ? '+' : ''}${pct}%`])}
                    </Text>
                  );
                })() : null}
                {[...visiblePoints].reverse().map((p, i) => {
                  const d = new Date(p.at).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  });
                  const w = roundDisplayWeight(
                    toDisplayWeight(fromTotalLoadKg(p.totalWeightKg, activeGroup.loadBasis), unit),
                  );
                  return (
                    <RegisterLine
                      key={`${p.at}-${i}`}
                      label={d}
                      figure={`${w} × ${p.reps}`}
                      testID={`entry-trajectory-line-${p.at}`}
                    />
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* THE WORK — this lift's tonnage by week as register lines
              (same variant filter as the trajectory); the record
              week's figure carries the red. */}
          {weeklyVolume.length >= 2 ? (
            <View style={styles.block}>
              <SectionWhisper>
                {`THE WORK · WEEKLY · ${unit}`}
              </SectionWhisper>
              <View testID="entry-volume">
                {weeklyVolume.map((w) => {
                  const maxV = Math.max(...weeklyVolume.map((x) => x.volume));
                  const isRecord = w.volume === maxV && w.volume > 0;
                  return (
                    <RegisterLine
                      key={w.weekStart}
                      label={w.weekStart}
                      muted={!isRecord}
                      figureTone={isRecord ? 'record' : 'ink'}
                      figure={String(Math.round(toDisplayWeight(w.volume, unit)))}
                      accessibilityLabel={`Week of ${w.weekStart}: ${Math.round(toDisplayWeight(w.volume, unit))} ${unit}`}
                      testID={`entry-volume-line-${w.weekStart}`}
                    />
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* The reading block. */}
          <View style={styles.block}>
            <Text style={[styles.bodyText, { color: colors.text }]}>
              {exercise.instructions || 'No instructions available.'}
            </Text>
            {exercise.tips ? (
              <Text style={[styles.tips, { color: colors.textMuted }]}>
                Tip — {exercise.tips}
              </Text>
            ) : null}
          </View>

          {/* The measure — what the lift trains, as two text lines:
              the prime movers and the assistants. Names carry it; bars
              are drawing (the ink bars die with THE GAUGE). */}
          {exercise.primaryMuscles.length + exercise.secondaryMuscles.length > 0 ? (
            <View style={styles.block}>
              <View style={styles.measureRow}>
                <Text style={[styles.measureRole, { color: colors.textMuted }]}>PRIME</Text>
                <Text style={[styles.measureNames, { color: colors.text }]} numberOfLines={2}>
                  {exercise.primaryMuscles
                    .map((m) => MUSCLE_DISPLAY_NAMES[m as MuscleSlug])
                    .join(', ')}
                </Text>
              </View>
              {exercise.secondaryMuscles.length > 0 ? (
                <View style={styles.measureRow}>
                  <Text style={[styles.measureRole, { color: colors.textMuted }]}>ASSIST</Text>
                  <Text style={[styles.measureNames, { color: colors.textMuted }]} numberOfLines={2}>
                    {exercise.secondaryMuscles
                      .map((m) => MUSCLE_DISPLAY_NAMES[m as MuscleSlug])
                      .join(', ')}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* The role + equipment — one whisper line. The role leads
              (the program-type axis: what day this lift rides); cardio
              stations carry no role and speak equipment only. */}
          {exercise.equipment.length > 0 || exercise.movementRole ? (
            <View style={styles.block}>
              <Text style={[styles.equipmentLine, { color: colors.textMuted }]} numberOfLines={1}>
                {joinFacts([
                  exercise.movementRole ? MOVEMENT_ROLE_DISPLAY[exercise.movementRole] : null,
                  ...equipmentSlugs(exercise).map((slug) => EQUIPMENT_DISPLAY_NAMES[slug]),
                ])}
              </Text>
            </View>
          ) : null}
        </>
      )}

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
              {/* The verb prints caps — the touch amendment's delta 2,
                  reached on the last sentence-case call site. */}
              ADD TO SESSION
            </MobilePrimaryButton>
          </MobileActionFooter>
        </View>
      ) : null}
    </BoardShell>
  );
}

// THE PLATE LOOP — pure CSS keyframes, no JS animation.
// 0-40%: frame B hidden (A shows). 50-90%: frame B visible (B shows).
// 100%: back to hidden. Loops infinitely.
const PLATE_LOOP_CSS = `@keyframes plateB {
  0%, 20% { opacity: 0; }
  50% { opacity: 1; }
  80%, 100% { opacity: 0; }
}`;
const plateLoopStyle = {
  animation: 'plateB 3s ease-in-out infinite',
} as unknown as import('react-native').ViewStyle;

const styles = StyleSheet.create({
  bodyContent: { paddingHorizontal: PAGE_GUTTER, paddingTop: 4, paddingBottom: 40 },
  block: {
    ...INTERVAL.block,
  },
  headline: {
    ...INTERVAL.statement,
  },
  // THE PLATE — a figure between rules: full column width, contained,
  // monochrome print (the filter tints toward the ground — the image
  // reads as an engraving on the cream card, not a photo on a screen).
  // RN does not type `filter`; RN-web renders it (the grain/grain cast).
  plate: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    paddingVertical: 12,
    marginTop: 12,
  },
  plateWord: {
    ...theme.typography.mobileEyebrow,
    marginTop: 4,
    textAlign: 'center',
  },
  plateImage: {
    width: '100%',
    height: 220,
    // RN does not type `filter`; RN-web renders it — the monochrome
    // print treatment (the cast keeps the literal out of ImageStyle).
    filter: 'grayscale(1) sepia(0.22) contrast(1.04) brightness(1.03)',
  } as unknown as ImageStyle,
  // THE PLATE STACK — both frames share the frame; opacity exchanges.
  plateStack: {
    position: 'relative' as const,
    height: 220,
  },
  plateFrameA: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    transition: 'opacity 180ms ease',
  } as unknown as ImageStyle,
  plateFrameB: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    transition: 'opacity 180ms ease',
  } as unknown as ImageStyle,
  // The number-to-beat block sits in the statement's halo.
  lastBlock: {
    marginTop: 20,
    gap: 6,
  },
  lastLabel: {
    ...theme.typography.mobileEyebrow,
    marginBottom: 2,
  },
  // The trajectory's trend line — the summary before the entries.
  trendLine: {
    ...theme.typography.mobileFigure,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    marginBottom: 2,
  },
  typeLine: {
    ...INTERVAL.whisperLine,
    marginTop: 2,
  },
  bodyText: { ...theme.typography.mobileBody },
  tips: { ...theme.typography.mobileMeta, marginTop: 10 },
  missing: { ...theme.typography.mobileMeta },
  // The measure — role furniture + names, one line each.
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
  },
  variantChips: {
    marginBottom: 12,
  },
});
