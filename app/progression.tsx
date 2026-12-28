// app/progression.tsx
// Progress (redesign run d12, owner 2026-12-12): "How strong, how
// consistent?" The page opens with the "Progress" label in label caps,
// followed by the streak as a poster figure at 112/700 (96 on windows
// 667 tall or less) in primary ink (not red) and "Day streak · Best N"
// in mobileBody secondary ink. Beneath it sit the 44px ruled "Out sick
// today?" row, the "Mark a past day off" row (a calendar sheet marks any
// past date up to today with its kind — sick, gym closed, unplanned
// rest — in profile.daysOff, the list the streak reads through) and the
// whole-fact totals line. "Personal bests" opens
// with a 2px ink rule and 56px ruled rows ranked by estimated max
// (wrapping name and setup at left, estimated max and best set with
// date at right). "Records by date" keeps brandText red on each record
// figure with wrapping names. The page closes on a sentence-case ruled
// Analytics row with a chevron. Empty and error states use the kit's
// EmptyState. All figures are computed at read from raw sessions;
// nothing is stored.

import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ChevronRight } from '@tamagui/lucide-icons-2';
import {
  CalendarGrid,
  EmptyState,
  MobilePrimaryButton,
  MobileSheet,
  SegmentedControl,
} from '../components/MobilePremium';
import { LoadingSpinner } from '../components/primitives';
import { BoardShell } from '../components/composed';
import { useAppTheme } from '../context';
import {
  navigateToExerciseDetail,
  navigateToAnalytics,
  navigateToHistoryDoctor,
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
import {
  DAY_OFF_KINDS,
  DAY_OFF_KIND_LABELS,
  DAY_OFF_KIND_SHORT_LABELS,
  type DayOffKind,
  type DayOffMark,
} from '../shared/types';

const PB_COUNT = 5;
const COMPACT_HEIGHT_BREAKPOINT = 667;
const COMPACT_POSTER_SIZE = 96;
const COMPACT_POSTER_LINE_HEIGHT = 86;

/** Format Personal bests right-column detail line ({weight} {unit} × {reps} · {date}). */
export function formatBestsMeta(args: {
  bestAt: string;
  displayWeight: string;
  unit: WeightUnit;
  bestReps: number;
}): string {
  const date = new Date(args.bestAt).toLocaleDateString(undefined, {
    month: '2-digit',
    day: '2-digit',
  });
  return joinFacts([
    `${args.displayWeight} ${weightUnitLabel(args.unit)} × ${args.bestReps}`,
    date,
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

/** One 56px ruled row in Personal bests: wrapping movement + setup at left; non-shrinking estimated max + best-set/date detail at right. */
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
    unit,
    bestReps: pb.bestReps,
  });

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${pb.exerciseName}${pb.setupLabel ? `, ${pb.setupLabel}` : ''} — e1RM ${formatWeight(adjustedE1rm, unit)} ${weightUnitLabel(unit)}, best ${displayWeight}${pb.loadBasis === 'per-side' ? ` ${weightUnitLabel(unit)} per hand` : ''} for ${pb.bestReps}`}
      style={({ pressed }) => [
        styles.bestsRow,
        { borderBottomColor: colors.border },
        pressed ? { opacity: PRESS_DIP } : null,
      ]}
      testID={`gauge-wall-row-${pb.key}`}
    >
      <View style={styles.bestsLeft}>
        <Text
          style={[styles.bestsName, { color: colors.text }]}
          testID={`gauge-wall-name-${pb.key}`}
        >
          {pb.exerciseName}
        </Text>
        {pb.setupLabel ? (
          <Text
            style={[styles.bestsSetup, { color: colors.textMuted }]}
            testID={`gauge-wall-setup-${pb.key}`}
          >
            {pb.setupLabel}
          </Text>
        ) : null}
      </View>
      <View style={styles.bestsRight}>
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
        <Text
          style={[styles.bestsMeta, { color: colors.textMuted }]}
          numberOfLines={1}
          testID={`gauge-wall-meta-${pb.key}`}
        >
          {metaText}
        </Text>
      </View>
    </Pressable>
  );
}

export interface PrTimelineRowProps {
  pr: PrEvent;
  unit: WeightUnit;
  index: number;
}

/** One 56px ruled row in Records by date: date prefix, wrapping movement name, optional wrapping setup, non-shrinking record figure in brandText. */
export function PrTimelineRow({ pr, unit, index }: PrTimelineRowProps) {
  const { colors } = useAppTheme();
  const dateText = new Date(pr.at).toLocaleDateString(undefined, {
    month: '2-digit',
    day: '2-digit',
  });
  const figureText = `${formatWeight(pr.weight, unit)} × ${pr.reps}`;

  return (
    <View
      testID={`pr-timeline-line-${index}`}
      accessibilityLabel={`${new Date(pr.at).toLocaleDateString()}: ${pr.exerciseName}${pr.setupLabel ? ` (${pr.setupLabel})` : ''} new best, ${formatWeight(pr.weight, unit)} ${weightUnitLabel(unit)}${pr.loadBasis === 'per-side' ? ' per hand' : ''} for ${pr.reps}`}
      style={[styles.prRow, { borderBottomColor: colors.border }]}
    >
      <Text style={[styles.prDate, { color: colors.textMuted }]} numberOfLines={1}>
        {dateText}
      </Text>
      <View style={styles.prMid}>
        <Text style={[styles.prName, { color: colors.text }]}>
          {pr.exerciseName}
        </Text>
        {pr.setupLabel ? (
          <Text style={[styles.prSetup, { color: colors.textMuted }]}>
            {pr.setupLabel}
          </Text>
        ) : null}
      </View>
      <Text
        testID={`pr-timeline-figure-${index}`}
        style={[styles.prFigure, { color: colors.brandText }]}
        numberOfLines={1}
      >
        {figureText}
      </Text>
    </View>
  );
}

/** Local calendar today, 'YYYY-MM-DD' — the sick mark's key. */
function localTodayKey(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** 'YYYY-MM-DD' → 'Dec 25' (with the year when it is not this year). */
function formatDayOff(ymd: string): string {
  const d = new Date(`${ymd}T12:00:00`);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export default function ProgressionScreen() {
  const { colors } = useAppTheme();
  const { height: windowHeight } = useWindowDimensions();
  const compact = windowHeight > 0 && windowHeight <= COMPACT_HEIGHT_BREAKPOINT;
  // The day-off sheet body scrolls; the action button stays pinned below
  // it (owner, 2026-12-26: the button sat under the fold on the phone).
  const sheetScrollMax = Math.max(
    160,
    Math.round(windowHeight * 0.85) - 190,
  );

  const summaryQuery = useDashboardSummary();
  const pbQuery = usePersonalBests();
  const unit = useWeightUnit();

  // THE SICK MARK — the day off that isn't a cadence. It lives beside
  // the streak it protects: one tap marks today, one more returns it;
  // the streak math reads the date as neutral (computed, never stored).
  const profileQuery = useProfile();
  const updateProfile = useUpdateProfile();
  const profileReady = profileQuery.isSuccess;
  const daysOff = profileQuery.data?.daysOff ?? [];
  const todayKey = localTodayKey();
  const todayMark = daysOff.find((m) => m.date === todayKey);
  const todayWord =
    todayMark == null
      ? 'Out sick today?'
      : todayMark.kind === 'sick'
        ? 'Out sick — tap to return'
        : `Today: ${DAY_OFF_KIND_LABELS[todayMark.kind]} — tap to remove`;
  const toggleSick = React.useCallback(() => {
    if (!profileReady) return;
    const next: DayOffMark[] = todayMark
      ? daysOff.filter((m) => m.date !== todayKey)
      : [...daysOff, { date: todayKey, kind: 'sick' as const }].sort((a, b) =>
          a.date.localeCompare(b.date),
        );
    updateProfile.mutate(
      { daysOff: next },
      { onError: (err) => logger.warn('mutations', 'sick-day update failed:', err.message) },
    );
  }, [profileReady, todayMark, daysOff, todayKey, updateProfile]);

  // A PAST DAY OFF — a calendar sheet marks any date up to today with
  // its kind (sick, gym closed, unplanned rest) in profile.daysOff, the
  // same list the streak reads through. Picking a marked date loads its
  // kind; same kind removes it, another kind saves the change.
  const [dayOffOpen, setDayOffOpen] = React.useState(false);
  const [dayOffPick, setDayOffPick] = React.useState<string | null>(null);
  const [dayOffKind, setDayOffKind] = React.useState<DayOffKind>('sick');
  const pickedMark =
    dayOffPick != null ? daysOff.find((m) => m.date === dayOffPick) : undefined;
  const pickDayOff = React.useCallback(
    (date: string) => {
      setDayOffPick(date);
      const existing = daysOff.find((m) => m.date === date);
      setDayOffKind(existing ? existing.kind : 'sick');
    },
    [daysOff],
  );
  const openDayOffSheet = React.useCallback(() => {
    setDayOffPick(null);
    setDayOffKind('sick');
    setDayOffOpen(true);
  }, []);
  const confirmDayOff = React.useCallback(() => {
    if (!profileReady || dayOffPick == null) return;
    let next: DayOffMark[];
    if (pickedMark && pickedMark.kind === dayOffKind) {
      next = daysOff.filter((m) => m.date !== dayOffPick);
    } else if (pickedMark) {
      next = daysOff.map((m) => (m.date === dayOffPick ? { date: m.date, kind: dayOffKind } : m));
    } else {
      next = [...daysOff, { date: dayOffPick, kind: dayOffKind }].sort((a, b) =>
        a.date.localeCompare(b.date),
      );
    }
    updateProfile.mutate(
      { daysOff: next },
      { onError: (err) => logger.warn('mutations', 'day-off update failed:', err.message) },
    );
    setDayOffOpen(false);
  }, [profileReady, dayOffPick, pickedMark, dayOffKind, daysOff, updateProfile]);
  const dayOffConfirmLabel =
    dayOffPick == null
      ? 'Pick a date'
      : pickedMark && pickedMark.kind === dayOffKind
        ? `Remove ${formatDayOff(dayOffPick)}`
        : pickedMark
          ? `Save ${formatDayOff(dayOffPick)} · ${DAY_OFF_KIND_LABELS[dayOffKind]}`
          : `Mark ${formatDayOff(dayOffPick)} · ${DAY_OFF_KIND_LABELS[dayOffKind]}`;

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
  const firstSection = pbs.length > 0 ? 'bests' : prTimeline.length > 0 ? 'timeline' : null;

  return (
    <BoardShell
      surface="goal"
      onBack={safeGoBack}
      testID="record-scroll"
      contentContainerStyle={styles.bodyContent}
    >
      {/* The loading posture asserts nothing — the empty state waits for
          a successful read before claiming there is nothing to rank. */}
      {summaryQuery.isError ? (
        <EmptyState
          title="Couldn't load progress."
          message="Your training history didn't arrive — check your connection and try again."
          action={{ label: 'Try again', onPress: () => void summaryQuery.refetch() }}
          testID="progression-error"
        />
      ) : !summaryQuery.isSuccess ? (
        <LoadingSpinner />
      ) : isEmpty ? (
        <EmptyState
          title="Nothing to rank yet."
          message="Log your first session and your streak, personal bests, and records start here."
          action={{ label: 'Start session', onPress: navigateToSplitSelection }}
          testID="progression-empty"
        />
      ) : (
        <>
          {/* Poster streak figure in primary ink under the Progress label. */}
          <View style={styles.headBlock}>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              Progress
            </Text>
            <Text
              style={[
                styles.posterFigure,
                compact ? styles.posterFigureCompact : null,
                { color: colors.text },
              ]}
            >
              {String(summary?.streak.current ?? 0)}
            </Text>
            <Text style={[styles.headLine, { color: colors.textSecondary }]}>
              {joinFacts(['Day streak', `Best ${summary?.streak.best ?? 0}`])}
            </Text>
          </View>

          {/* Out sick today? — 44px ruled row with a hairline below. */}
          <Pressable
            onPress={toggleSick}
            accessibilityRole="button"
            accessibilityLabel={
              todayMark
                ? `Marked off today (${DAY_OFF_KIND_LABELS[todayMark.kind]}). Tap to return`
                : 'Mark today as a sick day — the streak reads through it'
            }
            accessibilityState={{ disabled: !profileReady }}
            style={({ pressed }) => [
              styles.sickRow,
              { borderBottomColor: colors.border },
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
            testID="sick-mark"
          >
            <Text style={[styles.sickWord, { color: colors.text }]}>
              {todayWord}
            </Text>
          </Pressable>

          {/* A past day off — the calendar sheet (up to today) with its kind. */}
          <Pressable
            onPress={openDayOffSheet}
            accessibilityRole="button"
            accessibilityLabel="Mark a day off — sick, gym closed, or an unplanned rest"
            accessibilityState={{ disabled: !profileReady }}
            style={({ pressed }) => [
              styles.dayOffRow,
              { borderBottomColor: colors.border },
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
            testID="day-off-mark"
          >
            <Text style={[styles.sickWord, { color: colors.text }]}>
              Mark a past day off
            </Text>
            <ChevronRight size={20} color={colors.textMuted} />
          </Pressable>

          <MobileSheet
            open={dayOffOpen}
            onOpenChange={(open) => {
              setDayOffOpen(open);
              if (!open) setDayOffPick(null);
            }}
            title="A day off"
            testID="day-off-sheet"
          >
            <ScrollView
              style={{ maxHeight: sheetScrollMax }}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.dayOffScrollBody}
            >
              <Text style={[styles.dayOffLead, { color: colors.textSecondary }]}>
                Pick the date and why: sick, the gym closed, or an unplanned rest. The streak
                reads through sick and closed days; an unplanned rest breaks it.
              </Text>
              <CalendarGrid
                value={dayOffPick}
                onChange={pickDayOff}
                max={todayKey}
                testID="day-off-calendar"
              />
              <Text style={[styles.dayOffKindLabel, { color: colors.textMuted }]}>Why</Text>
              <SegmentedControl<DayOffKind>
                variant="selection"
                segments={DAY_OFF_KINDS.map((kind) => ({
                  value: kind,
                  label: DAY_OFF_KIND_SHORT_LABELS[kind],
                }))}
                value={dayOffKind}
                onChange={setDayOffKind}
                accessibilityLabel="Why the day was off"
                testID="day-off-kind"
              />
              {daysOff.length > 0 ? (
                <Text
                  style={[styles.dayOffMarked, { color: colors.textMuted }]}
                  testID="day-off-marked"
                >
                  {`Marked: ${[...daysOff]
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map((m) => `${formatDayOff(m.date)} · ${DAY_OFF_KIND_LABELS[m.kind]}`)
                    .join(', ')}`}
                </Text>
              ) : null}
            </ScrollView>
            <View style={styles.dayOffAction}>
              <MobilePrimaryButton
                onPress={confirmDayOff}
                disabled={!profileReady || dayOffPick == null}
                testID="day-off-confirm"
              >
                {dayOffConfirmLabel}
              </MobilePrimaryButton>
            </View>
          </MobileSheet>

          {/* Totals — one whole-fact line. */}
          <View style={styles.totalsBlock}>
            <Text style={[styles.totals, { color: colors.text }]} numberOfLines={1}>
              {joinFacts([
                `${summary?.thisWeekSessions ?? 0} this week`,
                `${summary?.totalSessions ?? 0} all time`,
              ])}
            </Text>
          </View>

          {/* Personal bests — ranked by estimated max, 56px ruled rows. */}
          {pbs.length > 0 ? (
            <View style={styles.block}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                Personal bests
              </Text>
              <View
                style={[
                  firstSection === 'bests' ? styles.firstRule : styles.sectionRule,
                  { borderTopColor: firstSection === 'bests' ? colors.text : colors.border },
                ]}
              >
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

          {/* Records by date — wrapping names, red record figures. */}
          {prTimeline.length > 0 ? (
            <View style={styles.block}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                Records by date
              </Text>
              <View
                testID="pr-timeline"
                style={[
                  firstSection === 'timeline' ? styles.firstRule : styles.sectionRule,
                  { borderTopColor: firstSection === 'timeline' ? colors.text : colors.border },
                ]}
              >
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

          {/* Analytics link — 56px ruled row with chevron, sentence case. */}
          <Pressable
            onPress={navigateToAnalytics}
            accessibilityRole="button"
            accessibilityLabel="View analytics"
            testID="progression-analytics-link"
            style={({ pressed }) => [
              styles.analyticsRow,
              {
                borderTopColor: colors.border,
                borderBottomColor: colors.border,
              },
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
          >
            <Text style={[styles.analyticsLabel, { color: colors.text }]}>
              Analytics
            </Text>
            <Text style={[styles.analyticsMeta, { color: colors.textSecondary }]}>
              Volume, calendar, bodyweight
            </Text>
            <ChevronRight size={20} color={colors.textMuted} />
          </Pressable>

          {/* The History Doctor - the same row under it: doubled or
              halved sessions found in the history. */}
          <Pressable
            onPress={navigateToHistoryDoctor}
            accessibilityRole="button"
            accessibilityLabel="History doctor"
            testID="progression-history-doctor-link"
            style={({ pressed }) => [
              styles.analyticsRow,
              styles.doctorRow,
              { borderBottomColor: colors.border },
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
          >
            <Text style={[styles.analyticsLabel, { color: colors.text }]}>
              History doctor
            </Text>
            <Text style={[styles.analyticsMeta, { color: colors.textSecondary }]}>
              Doubled or halved sessions
            </Text>
            <ChevronRight size={20} color={colors.textMuted} />
          </Pressable>
        </>
      )}
    </BoardShell>
  );
}

const styles = StyleSheet.create({
  bodyContent: {
    paddingHorizontal: PAGE_GUTTER,
    paddingTop: 4,
    paddingBottom: 80,
  },
  headBlock: {
    marginBottom: 12,
  },
  sectionLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  posterFigure: {
    ...theme.typography.mobileCounter,
    marginTop: 4,
  },
  posterFigureCompact: {
    fontSize: COMPACT_POSTER_SIZE,
    lineHeight: COMPACT_POSTER_LINE_HEIGHT,
  },
  headLine: {
    ...theme.typography.mobileBody,
    marginTop: 6,
  },
  sickRow: {
    minHeight: 44,
    justifyContent: 'center',
    borderBottomWidth: 1,
  },
  sickWord: {
    ...theme.typography.mobileMeta,
  },
  dayOffRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderBottomWidth: 1,
  },
  dayOffLead: {
    ...theme.typography.mobileBody,
    marginBottom: 8,
  },
  dayOffKindLabel: {
    ...theme.typography.mobileMeta,
    marginTop: 8,
    marginBottom: 4,
  },
  dayOffMarked: {
    ...theme.typography.mobileMeta,
    marginTop: 8,
    marginBottom: 8,
  },
  dayOffScrollBody: {
    paddingBottom: 4,
  },
  dayOffAction: {
    marginTop: 8,
  },
  totalsBlock: {
    marginTop: 16,
  },
  totals: {
    ...INTERVAL.figure,
  },
  block: {
    ...INTERVAL.block,
  },
  firstRule: {
    marginTop: 8,
    borderTopWidth: 2,
  },
  sectionRule: {
    marginTop: 8,
    borderTopWidth: 1,
  },
  bestsRow: {
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  bestsLeft: {
    flex: 1,
    minWidth: 0,
  },
  bestsName: {
    ...theme.typography.mobileItemTitle,
  },
  bestsSetup: {
    ...theme.typography.mobileMeta,
    marginTop: 2,
  },
  bestsRight: {
    alignItems: 'flex-end',
    flexGrow: 0,
    flexShrink: 0,
  },
  bestsE1rm: {
    ...theme.typography.mobileFigure,
    flexGrow: 0,
    flexShrink: 0,
  },
  bestsMeta: {
    ...theme.typography.mobileLedger,
    marginTop: 2,
    textAlign: 'right',
  },
  prRow: {
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  prDate: {
    ...theme.typography.mobileLedger,
    flexShrink: 0,
  },
  prMid: {
    flex: 1,
    minWidth: 0,
  },
  prName: {
    ...theme.typography.mobileItemTitle,
  },
  prSetup: {
    ...theme.typography.mobileMeta,
    marginTop: 2,
  },
  prFigure: {
    ...theme.typography.mobileFigure,
    flexGrow: 0,
    flexShrink: 0,
  },
  analyticsRow: {
    minHeight: 56,
    marginTop: 24,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  analyticsLabel: {
    ...theme.typography.mobileItemTitle,
  },
  analyticsMeta: {
    ...theme.typography.mobileMeta,
    flex: 1,
    textAlign: 'right',
  },
  // The Doctor link sits directly under the Analytics row: no gap, no
  // second top hairline.
  doctorRow: {
    marginTop: 0,
    borderTopWidth: 0,
  },
});
