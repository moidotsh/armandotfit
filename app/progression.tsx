// app/progression.tsx
// THE RECORDS (docs/architecture/interval-thesis.md §8): "How
// strong, how consistent?" The streak NUMBER is the
// figure-statement — Martian at counter scale (72), in RED INK (the
// record mark IS the statement), alone in its halo; one fact line
// carries "day streak · best"; the totals collapse to one figure
// line; THE BESTS curates to five best lifts as ruled rows —
// name · air · `weight × reps` in red figures: the highest
// numbers you've printed. The e1RM column stays dead (it never
// answered a question the owner asked). All computed at read from
// raw sessions; nothing stored.

import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { EmptyState } from '../components/MobilePremium';
import { LoadingSpinner } from '../components/primitives';
import { BoardShell, BoardHead, NextStation, QueryErrorNote, RegisterLine , SectionWhisper } from '../components/composed';
import { useAppTheme } from '../context';
import {
  navigateToExerciseDetail,
  navigateToAnalytics,
  navigateToSplitSelection,
  safeGoBack,
} from '../navigation';
import {
  useDashboardSummary,
  usePersonalBests,
  useWeightUnit,
  useSessionHistory,
  useProfile,
  useUpdateProfile,
  useBodyweightHistory,
} from '../hooks';
import { logger } from '../utils/logger';
import { SYSTEM_EXERCISES } from '../shared/exercises';
import { INTERVAL, PAGE_GUTTER, PRESS_DIP, theme } from '../constants';
import { derivePrTimeline, effectiveE1rmKg, type PersonalBest, type PrEvent } from '../services';
import { bodyweightAsOf } from '../utils/bodyweight';
import { weightUnitLabel, formatWeight, joinFacts, type WeightUnit } from '../utils';

const PB_COUNT = 5;

/** Format THE BESTS muted facts line (date · weight × reps · e1RM). */
export function formatBestsMeta(args: {
  bestAt: string;
  displayWeight: string;
  bestReps: number;
}): string {
  const date = new Date(args.bestAt).toLocaleDateString(undefined, {
    month: '2-digit',
    day: '2-digit',
  });
  return joinFacts([
    date,
    `${args.displayWeight} × ${args.bestReps}`,
    'e1RM',
  ]);
}

export interface BestsRowProps {
  pb: PersonalBest;
  unit: WeightUnit;
  adjustedE1rm: number;
  bwFactor?: number;
  bwKg?: number | null;
  onPress?: () => void;
}

/** One row in THE BESTS: movement name (up to 2 lines), non-shrinking e1RM, setup on its own wrapping line, facts on the line below. */
export function BestsRow({
  pb,
  unit,
  adjustedE1rm,
  bwFactor,
  bwKg = null,
  onPress,
}: BestsRowProps) {
  const { colors } = useAppTheme();
  const isCalisthenic = (bwFactor ?? 0) > 0;
  const displayWeight = formatWeight(pb.bestWeight, unit);
  const metaText = formatBestsMeta({
    bestAt: pb.bestAt,
    displayWeight,
    bestReps: pb.bestReps,
  });

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${pb.exerciseName}${pb.setupLabel ? `, ${pb.setupLabel}` : ''} — e1RM ${formatWeight(adjustedE1rm, unit)} ${weightUnitLabel(unit)}, best ${displayWeight}${pb.loadBasis === 'per-side' ? ` ${weightUnitLabel(unit)} per side` : ''} for ${pb.bestReps}`}
      style={({ pressed }) => [
        styles.bestsEntry,
        pressed ? { opacity: PRESS_DIP } : null,
      ]}
      testID={`gauge-wall-row-${pb.key}`}
    >
      {/* The movement IS the row (wraps up to 2 lines); e1RM never shrinks (D1). */}
      <View style={styles.bestsHead}>
        <Text
          style={[styles.bestsName, { color: colors.text }]}
          numberOfLines={2}
          testID={`gauge-wall-name-${pb.key}`}
        >
          {pb.exerciseName}
        </Text>
        {/* e1RM — the headline number; never shrinks (D1). */}
        <Text
          style={[styles.bestsE1rm, { color: colors.text }]}
          numberOfLines={1}
          testID={`gauge-wall-figure-${pb.key}`}
        >
          {isCalisthenic && bwFactor != null && bwKg != null ? (
            (() => {
              // a + X = e1RM — subtract the bodyweight
              // component (kg) so the notation sums honestly.
              const aVal = bwFactor * bwKg;
              const remainder = adjustedE1rm - aVal;
              return (
                <>
                  <Text style={{ color: colors.brandText }}>a+</Text>
                  {formatWeight(Math.max(0, remainder), unit)}
                </>
              );
            })()
          ) : (
            formatWeight(adjustedE1rm, unit)
          )}
        </Text>
      </View>
      {/* Setup label on its own wrapping line so the facts line never breaks inside a date. */}
      {pb.setupLabel ? (
        <Text
          style={[styles.bestsMeta, { color: colors.textMuted }]}
          testID={`gauge-wall-setup-${pb.key}`}
        >
          {pb.setupLabel}
        </Text>
      ) : null}
      {/* Facts line — muted, furniture rank (date · weight × reps · e1RM). */}
      <Text
        style={[styles.bestsMeta, { color: colors.textMuted }]}
        testID={`gauge-wall-meta-${pb.key}`}
      >
        {metaText}
      </Text>
    </Pressable>
  );
}

export interface PrTimelineRowProps {
  pr: PrEvent;
  unit: WeightUnit;
  index: number;
}

/** One row in THE PR TIMELINE: date prefix, movement name, setup sublabel, non-shrinking figure. */
export function PrTimelineRow({ pr, unit, index }: PrTimelineRowProps) {
  return (
    <RegisterLine
      monoPrefix={new Date(pr.at).toLocaleDateString(undefined, { month: '2-digit', day: '2-digit' })}
      label={pr.exerciseName}
      sublabel={pr.setupLabel}
      figure={`${formatWeight(pr.weight, unit)} × ${pr.reps}`}
      accessibilityLabel={`${new Date(pr.at).toLocaleDateString()}: ${pr.exerciseName}${pr.setupLabel ? ` (${pr.setupLabel})` : ''} new best, ${formatWeight(pr.weight, unit)} ${weightUnitLabel(unit)}${pr.loadBasis === 'per-side' ? ' per side' : ''} for ${pr.reps}`}
      testID={`pr-timeline-line-${index}`}
      figureTestID={`pr-timeline-figure-${index}`}
    />
  );
}

/** Local calendar today, 'YYYY-MM-DD' — the sick mark's key. */
function localTodayKey(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export default function ProgressionScreen() {
  const { colors } = useAppTheme();
  const summaryQuery = useDashboardSummary();
  const pbQuery = usePersonalBests();
  const unit = useWeightUnit();

  // THE SICK MARK — the day off that isn't a cadence. It lives beside
  // the streak it protects: you wonder whether the run broke, and the
  // word that answers is right here. One tap marks today, one more
  // returns it; the streak math reads the date as neutral (computed,
  // never stored — this is a declared input, like a rest dow).
  const profileQuery = useProfile();
  const updateProfile = useUpdateProfile();
  const profileReady = profileQuery.isSuccess;
  const sickDays = profileQuery.data?.sickDays ?? [];
  const todayKey = localTodayKey();
  const outSick = sickDays.includes(todayKey);
  const toggleSick = React.useCallback(() => {
    if (!profileReady) return;
    const next = outSick
      ? sickDays.filter((d) => d !== todayKey)
      : [...sickDays, todayKey].sort();
    updateProfile.mutate(
      { sickDays: next },
      { onError: (err) => logger.warn('mutations', 'sick-day update failed:', err.message) },
    );
  }, [profileReady, outSick, sickDays, todayKey, updateProfile]);
  
  const historyQuery = useSessionHistory();

  // THE BODYWEIGHT — calisthenic e1RMs compute strictly in storage
  // kilograms (factor × as-of bodyweight + totalLoadKg), never mixing
  // display pounds into a kilogram bodyweight.
  const bodyweightQuery = useBodyweightHistory();
  const bodyweightAt = (iso: string) =>
    bodyweightQuery.data && bodyweightQuery.data.length > 0
      ? bodyweightAsOf(bodyweightQuery.data, iso)
      : null;

  const prTimeline = useMemo(
    () => derivePrTimeline(historyQuery.data ?? [], 8),
    [historyQuery.data],
  );
  const summary = summaryQuery.data;
  const isEmpty = (summary?.totalSessions ?? 0) === 0;
  const pbs = (pbQuery.data ?? []).slice(0, PB_COUNT);

  return (
    <BoardShell
      surface="goal"
      onBack={safeGoBack}
      testID="record-scroll"
      contentContainerStyle={styles.bodyContent}
    >
      {/* The loading posture asserts nothing — and "not loading" is
          not "settled": the query sits disabled until the auth store
          hydrates, so the empty state waits for a SUCCESSFUL read
          before it claims there is nothing to progress. */}
      {summaryQuery.isError ? (
        <QueryErrorNote onRetry={() => void summaryQuery.refetch()} testID="progression-error" />
      ) : !summaryQuery.isSuccess ? (
        <LoadingSpinner />
      ) : isEmpty ? (
        <EmptyState
          title="Nothing to progress yet"
          message="Log your first session and the streak, totals, and bests start here."
          action={{ label: 'START WORKOUT', onPress: navigateToSplitSelection }}
          testID="progression-empty"
        />
      ) : (
        <>
          {/* THE FIGURE-STATEMENT — the streak itself, in red ink at
              counter scale, alone in its halo, under the page-identity
              whisper. */}
          <BoardHead
            statement={String(summary?.streak.current ?? 0)}
            whisper={joinFacts([
              'THE RECORD BOOK',
              summary?.streak.current != null &&
              summary.streak.current > 0 &&
              summary.streak.current >= (summary.streak.best ?? 0)
                ? 'BEST RUN'
                : null,
            ])}
            fact={`day streak · best ${summary?.streak.best ?? 0}`}
            variant="figure"
            tone="record"
          />

          {/* THE SICK MARK — one furniture line under the figure it
              shields. Unmarked, it offers; marked, it states in full
              ink (INK IS STATE) and one tap returns. */}
          <Pressable
            onPress={toggleSick}
            accessibilityRole="button"
            accessibilityLabel={
              outSick
                ? 'Marked out sick today. Tap to return'
                : 'Mark today as a sick day — the streak reads through it'
            }
            accessibilityState={{ disabled: !profileReady }}
            style={({ pressed }) => [
              styles.sickMark,
              {
                borderTopColor: colors.mobilePremium.hairlineBorder,
                borderBottomColor: colors.mobilePremium.hairlineBorder,
              },
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
            testID="sick-mark"
          >
            <Text
              style={[styles.sickMarkWord, { color: outSick ? colors.text : colors.textMuted }]}
            >
              {outSick ? 'OUT SICK — TAP TO RETURN' : 'OUT SICK TODAY?'}
            </Text>
          </Pressable>

          {/* Totals — one figure line. */}
          <View style={styles.block}>
            <Text style={[styles.totals, { color: colors.text }]} numberOfLines={1}>
              {`${summary?.thisWeekSessions ?? 0} this week · ${summary?.totalSessions ?? 0} all time`}
            </Text>
          </View>

          {/* THE BESTS — five best lifts as register lines: name ·
              leader · `weight × reps` in ink. RED IS RATIONED (the
              sight amendment): this list is a register of five equal
              facts — red at every row stopped marking and started
              wallpapering; the screen's record mark is the streak
              above. */}
          {pbs.length > 0 ? (
            <View style={styles.block}>
              <SectionWhisper>
                THE BESTS
              </SectionWhisper>
              <View>
                {pbs.map((pb) => {
                  // Identity joins by NAME (data.ts) — resolve the
                  // slug + the bodyweight factor at read time.
                  const entry = SYSTEM_EXERCISES.find((e) => e.name === pb.exerciseName);
                  const slug = entry?.slug;
                  const bwFactor = entry?.bodyweightLoadFactor;
                  const isCalisthenic = (bwFactor ?? 0) > 0;
                  const bwKg = isCalisthenic ? bodyweightAt(pb.bestAt) : null;
                  const adjustedE1rm = effectiveE1rmKg({
                    weightKg: pb.bestWeight,
                    reps: pb.bestReps,
                    loadBasis: pb.loadBasis,
                    bodyweightKg: bwKg,
                    bodyweightFactor: bwFactor,
                  });
                  return (
                    <BestsRow
                      key={pb.key}
                      pb={pb}
                      unit={unit}
                      adjustedE1rm={adjustedE1rm}
                      bwFactor={bwFactor}
                      bwKg={bwKg}
                      onPress={slug ? () => navigateToExerciseDetail(slug) : undefined}
                    />
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* THE PR TIMELINE — when the records fell, latest first, as
              ruled rows: date left · air · the figure right, ink (the
              rationed red stays on the streak). It waits with the body
              — no ruled row asserts a record before the reads settle. */}
          {prTimeline.length > 0 ? (
            <View style={styles.block}>
              <SectionWhisper>
                THE PR TIMELINE
              </SectionWhisper>
              <View testID="pr-timeline">
                {prTimeline.map((pr, i) => (
                  <PrTimelineRow
                    key={`${pr.at}-${pr.key}-${i}`}
                    pr={pr}
                    unit={unit}
                    index={i}
                  />
                ))}
              </View>
            </View>
          ) : null}

          {/* THE TAIL — the analytics door as the way-forward row: one
              grammar for every exit that points onward (the hairline
              row, the destination's thesis name, the chevron — not a
              stray label pretending it isn't a door). */}
          <NextStation
            name="Analytics"
            label="THE LEDGER"
            onPress={navigateToAnalytics}
            accessibilityLabel="View analytics"
            testID="progression-analytics-link"
          />
        </>
      )}
    </BoardShell>
  );
}

const styles = StyleSheet.create({
  // THE BESTS — exercise as identity, e1RM as headline, metadata muted.
  bestsEntry: {
    paddingVertical: 6,
    minHeight: 44,
    justifyContent: 'center',
  },
  bestsHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 16,
  },
  bestsName: {
    ...theme.typography.mobileItemTitle,
    fontSize: 18,
    fontWeight: '600',
    flexShrink: 1,
    flexGrow: 1,
    minWidth: 0,
  },
  bestsE1rm: {
    ...theme.typography.mobileFigure,
    fontSize: 18,
    fontWeight: '600',
    flexGrow: 0,
    flexShrink: 0,
  },
  bestsMeta: {
    ...theme.typography.mobileLedger,
    marginTop: 2,
  },
  // The sick mark — a whisper-weight furniture word, centered on a
  // hairline pair; marked, the word itself carries the state ink.
  sickMark: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sickMarkWord: {
    ...theme.typography.mobileLedger,
    letterSpacing: 0.8,
  },
  bodyContent: { paddingHorizontal: PAGE_GUTTER, paddingTop: 4, paddingBottom: 80 },
  block: {
    ...INTERVAL.block,
  },
  totals: {
    ...INTERVAL.figure,
  },
});
