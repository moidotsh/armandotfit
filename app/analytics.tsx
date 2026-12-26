// app/analytics.tsx
// Analytics (redesign run d12, owner 2026-12-12): "How regular, where
// did the work go?" The head prints the session count for the selected
// range as a poster figure at 112/700 (96 on windows 667 tall or less)
// in primary ink with "Sessions in the last N days" in mobileBody
// secondary ink, followed by the ruled range segment ("7 days",
// "30 days", "90 days"). "Where the work went" replaces the donut and
// its colour legend with 56px ruled rows and 8px ink bars proportional
// to share ("Other" last in textMuted). "Top lifts" pairs each lift's
// wrapping name, setup, "{from} to {to} {unit}" detail, and percent
// change with a 1.5px ink trend line. "Weekly volume" draws vertical
// ink bars (current week in brand red) over a 1px border scale line
// carrying the smallest and largest weekly figures. "Training calendar"
// renders the lifetime grid as square cells (week columns × 7 weekday
// rows) with a weekday rail at left, three-letter month ticks over each
// month's first column, and a 2px brand outline on today. Sessions by
// week, Cardio, Balance, and Body weight follow the same ruled-row and
// ink grammar; errors use the kit's EmptyState with retry. Every figure
// is computed at read from raw sessions; nothing is stored.

import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { EmptyState, SegmentedControl } from '../components/MobilePremium';
import { DAY_OFF_KINDS, DAY_OFF_KIND_LABELS, type DayOffKind } from '../shared/types';
import { LoadingSpinner } from '../components/primitives';
import { BoardShell, TrendGraph } from '../components/composed';
import { useAppTheme } from '../context';
import { navigateToExerciseDetail, safeGoBack } from '../navigation';
import {
  useAnalyticsHistory,
  useSessionHistory,
  useActivityLog,
  useBodyweightHistory,
  useProfile,
  useWeightUnit,
} from '../hooks';
import {
  AnalyticsService,
  deriveMuscleShare,
  deriveTopLiftTrends,
  deriveWeeklyTonnage,
  formatE1rmTrendSummary,
  MUSCLE_GROUPS,
  PLAIN_SETUP_LABEL,
} from '../services';
import {
  addDays,
  formatVolumeWeight,
  joinFacts,
  roundDisplayWeight,
  toDisplayWeight,
  type WeightUnit,
} from '../utils';
import { SYSTEM_EXERCISES, MUSCLE_DISPLAY_NAMES } from '../shared/exercises';
import { BLOCK_GAP, INTERVAL, PAGE_GUTTER, PRESS_DIP, theme } from '../constants';
import { formatCardioMinutes } from '../shared/exercises/cardio';
import type { DayActivity } from '../shared/types';

type Range = 7 | 30 | 90;

const COMPACT_HEIGHT_BREAKPOINT = 667;
const COMPACT_POSTER_SIZE = 96;
const COMPACT_POSTER_LINE_HEIGHT = 86;

const WEEKDAY_RAIL = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const MONTH_TICKS = [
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

const CALENDAR_CELL_SIZE = 18;
const CALENDAR_CELL_GAP = 3;
const CALENDAR_COLUMN_STRIDE = CALENDAR_CELL_SIZE + CALENDAR_CELL_GAP;
const CALENDAR_MONTH_ROW_HEIGHT = 18;
/** Minimum horizontal space (px) reserved for one whole 3-letter uppercase month tick. */
const CALENDAR_MONTH_TICK_MIN_SPACE = 38;
/** Reserve width past the final column so a tick over the last column never wraps or clips. */
const CALENDAR_MONTH_TICK_TAIL_WIDTH = 48;
const CALENDAR_MIN_TICK_COLUMN_GAP = Math.ceil(
  CALENDAR_MONTH_TICK_MIN_SPACE / CALENDAR_COLUMN_STRIDE,
);
const VOLUME_BAR_MAX_HEIGHT = 84;
const VOLUME_BAR_MIN_HEIGHT = 4;

function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sundayWeekStartISO(d: Date): string {
  const copy = new Date(d);
  copy.setDate(copy.getDate() - copy.getDay());
  return toISODate(copy);
}

export interface ShareBarItem {
  label: string;
  value: number;
}

export interface ShareBarsProps {
  slices: readonly ShareBarItem[];
  testID?: string;
}

/** Ranked horizontal share bars: 56px ruled rows, 8px ink bar proportional to share, "Other" last in textMuted. */
export function ShareBars({ slices, testID }: ShareBarsProps) {
  const { colors } = useAppTheme();
  const total = slices.reduce((n, s) => n + s.value, 0);
  const maxVal = Math.max(...slices.map((s) => s.value), 0);

  if (total <= 0 || maxVal <= 0) return null;

  return (
    <View testID={testID}>
      {slices.map((s) => {
        const pct = Math.round((s.value / total) * 100);
        const widthPct = Math.max(2, Math.round((s.value / maxVal) * 100));
        const isOther = s.label === 'Other';
        return (
          <View
            key={s.label}
            accessibilityLabel={`${s.label}, ${pct}%`}
            style={[styles.shareRow, { borderBottomColor: colors.border }]}
          >
            <View style={styles.shareLeft}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>
                {s.label}
              </Text>
              <View
                style={[
                  styles.shareTrack,
                  { backgroundColor: colors.mobilePremium.railTrack },
                ]}
              >
                <View
                  style={[
                    styles.shareBar,
                    {
                      width: `${widthPct}%`,
                      backgroundColor: isOther ? colors.textMuted : colors.text,
                    },
                  ]}
                />
              </View>
            </View>
            <Text style={[styles.rowFigure, { color: colors.text }]} numberOfLines={1}>
              {`${pct}%`}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export interface VolumeWeekBar {
  weekStart: string;
  at: number;
  volumeKg: number;
}

export interface WeeklyVolumeBarsProps {
  weeks: readonly VolumeWeekBar[];
  unit: WeightUnit;
  now?: Date;
  testID?: string;
}

/** Weekly tonnage bars (ink, current week in brand) over a 1px border scale line with whole grouped min/max figures. */
export function WeeklyVolumeBars({ weeks, unit, now, testID }: WeeklyVolumeBarsProps) {
  const { colors } = useAppTheme();
  if (weeks.length < 2) return null;

  const values = weeks.map((w) => w.volumeKg);
  const minKg = Math.min(...values);
  const maxKg = Math.max(...values);
  const minFormatted = formatVolumeWeight(minKg, unit);
  const maxFormatted = formatVolumeWeight(maxKg, unit);
  const currentWeekStart = sundayWeekStartISO(now ?? new Date());

  return (
    <View
      testID={testID}
      accessibilityRole="image"
      accessibilityLabel={`Weekly volume bar chart, ${weeks.length} weeks, ${minFormatted} to ${maxFormatted} ${unit}`}
      style={styles.volumeGraphWrap}
    >
      <View style={styles.volumeBarsRow}>
        {weeks.map((w) => {
          const isCurrent = w.weekStart === currentWeekStart;
          const barHeight =
            maxKg > 0
              ? Math.max(
                  VOLUME_BAR_MIN_HEIGHT,
                  Math.round((w.volumeKg / maxKg) * VOLUME_BAR_MAX_HEIGHT),
                )
              : VOLUME_BAR_MIN_HEIGHT;
          return (
            <View
              key={w.weekStart}
              testID={`analytics-volume-bar-${w.weekStart}`}
              style={[
                styles.volumeBar,
                {
                  height: barHeight,
                  backgroundColor: isCurrent ? colors.brand : colors.text,
                },
              ]}
            />
          );
        })}
      </View>
      <View
        style={[styles.scaleLine, { borderTopColor: colors.border }]}
        testID="analytics-volume-scale"
      >
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
          {`${minFormatted} ${unit}`}
        </Text>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
          {`${maxFormatted} ${unit}`}
        </Text>
      </View>
    </View>
  );
}

/** Weekly volume summary row (whole grouped from-to tonnage + percent change) paired with the weekly bar graph. */
export function WeeklyVolumeSection({
  weeks,
  unit,
  now,
}: {
  weeks: readonly VolumeWeekBar[];
  unit: WeightUnit;
  now?: Date;
}) {
  const { colors } = useAppTheme();
  if (weeks.length < 2) return null;

  const firstKg = weeks[0].volumeKg;
  const lastKg = weeks[weeks.length - 1].volumeKg;
  const firstFormatted = formatVolumeWeight(firstKg, unit);
  const lastFormatted = formatVolumeWeight(lastKg, unit);
  const pct = firstKg > 0 ? Math.round(((lastKg - firstKg) / firstKg) * 100) : 0;

  return (
    <View testID="analytics-volume">
      <View
        testID="analytics-volume-row"
        accessibilityLabel={`Weekly volume: ${firstFormatted} to ${lastFormatted} ${unit} across ${weeks.length} weeks, ${pct >= 0 ? '+' : ''}${pct} percent`}
        style={styles.liftRow}
      >
        <View style={styles.rowLeft}>
          <Text style={[styles.rowTitle, { color: colors.text }]}>
            Tonnage
          </Text>
          <Text style={[styles.rowMeta, { color: colors.textSecondary }]}>
            {joinFacts([
              `${firstFormatted} to ${lastFormatted} ${unit}`,
              `${weeks.length} weeks`,
            ])}
          </Text>
        </View>
        <Text style={[styles.rowFigure, { color: colors.text }]} numberOfLines={1}>
          {`${pct >= 0 ? '+' : ''}${pct}%`}
        </Text>
      </View>
      <WeeklyVolumeBars
        weeks={weeks}
        unit={unit}
        now={now}
        testID="analytics-volume-graph"
      />
    </View>
  );
}

export interface CalendarCell {
  iso: string;
  n: number;
  month: number;
  dayOfMonth: number;
}

export interface CalendarColumn {
  cells: CalendarCell[];
  monthTick: string | null;
}

/** Build week columns (Sun=0..Sat=6) and three-letter month ticks over each month's first column, keeping the first tick and dropping any later overlapping tick. */
export function buildCalendarColumns(
  data: readonly DayActivity[],
  startDate: string,
  endDate: string,
  minTickColumnGap: number = CALENDAR_MIN_TICK_COLUMN_GAP,
): CalendarColumn[] {
  const byDate = new Map<string, number>();
  for (const d of data) byDate.set(d.date, d.sessions);

  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  const rawCols: CalendarCell[][] = [[]];

  // Pad the first column down to start's weekday (Sun=0).
  for (let i = 0; i < start.getDay(); i++) {
    rawCols[0].push({ iso: `pad-start-${i}`, n: -1, month: -1, dayOfMonth: -1 });
  }

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const iso = toISODate(d);
    const n = byDate.get(iso) ?? 0;
    const col = rawCols[rawCols.length - 1];
    col.push({ iso, n, month: d.getMonth(), dayOfMonth: d.getDate() });
    if (col.length === 7 && iso !== endDate) {
      rawCols.push([]);
    }
  }

  // Pad the trailing column to 7 rows so every week column aligns cleanly.
  const lastCol = rawCols[rawCols.length - 1];
  for (let i = lastCol.length; i < 7; i++) {
    lastCol.push({ iso: `pad-end-${i}`, n: -1, month: -1, dayOfMonth: -1 });
  }

  // Mark each column that contains the 1st of a month.
  const ticks: Array<string | null> = rawCols.map((col) => {
    const firstOfMonth = col.find((c) => c.n >= 0 && c.dayOfMonth === 1);
    return firstOfMonth ? MONTH_TICKS[firstOfMonth.month] : null;
  });

  const gap = Math.max(1, minTickColumnGap);

  // Label column 0 with its opening month unless a nearby column already opens the next month.
  if (rawCols.length > 0 && ticks[0] == null) {
    const firstReal = rawCols[0].find((c) => c.n >= 0);
    const earlyTick = ticks.slice(1, Math.max(2, gap)).some((t) => t != null);
    if (firstReal && !earlyTick) {
      ticks[0] = MONTH_TICKS[firstReal.month];
    }
  }

  // If two ticks would overlap, keep the earlier one and drop the later one.
  let lastTickCol = -Infinity;
  for (let i = 0; i < ticks.length; i++) {
    if (ticks[i] == null) continue;
    if (i - lastTickCol < gap) {
      ticks[i] = null;
    } else {
      lastTickCol = i;
    }
  }

  return rawCols.map((cells, i) => ({
    cells,
    monthTick: ticks[i],
  }));
}

/** Lifetime consistency calendar: weekday rail at left, whole month ticks above each month's first column, square density cells, 2px brand outline on today. */
export function RegisterGrid({
  data,
  startDate,
  endDate,
  todayISO: todayOverride,
  testID,
}: {
  data: readonly DayActivity[];
  startDate: string;
  endDate: string;
  todayISO?: string;
  testID?: string;
}) {
  const { colors } = useAppTheme();
  const todayISO = todayOverride ?? toISODate(new Date());
  const columns = useMemo(
    () => buildCalendarColumns(data, startDate, endDate),
    [data, startDate, endDate],
  );
  const gridWidth =
    columns.length > 0
      ? columns.length * CALENDAR_COLUMN_STRIDE - CALENDAR_CELL_GAP
      : 0;
  const tickRowWidth =
    columns.length > 0
      ? Math.max(
          gridWidth,
          (columns.length - 1) * CALENDAR_COLUMN_STRIDE + CALENDAR_MONTH_TICK_TAIL_WIDTH,
        )
      : 0;

  return (
    <View
      style={styles.calendarWrap}
      testID={testID}
      accessibilityLabel="Training consistency register"
    >
      {/* Weekday rail pinned at left, aligned row-for-row with the 7 weekday rows. */}
      <View style={styles.weekdayRail}>
        <View style={styles.monthSpacer} />
        {WEEKDAY_RAIL.map((letter, idx) => (
          <View key={idx} style={styles.railCell}>
            <Text style={[styles.railLetter, { color: colors.textMuted }]}>
              {letter}
            </Text>
          </View>
        ))}
      </View>

      {/* Week columns with unclamped month ticks sitting above each month's first column. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.calendarScroll}
        contentContainerStyle={styles.calendarScrollContent}
      >
        <View style={styles.calendarTrack}>
          <View style={[styles.monthTickRow, { width: tickRowWidth }]}>
            {columns.map((col, ci) =>
              col.monthTick ? (
                <Text
                  key={`tick-${ci}`}
                  style={[
                    styles.monthTickLabel,
                    {
                      color: colors.textMuted,
                      left: ci * CALENDAR_COLUMN_STRIDE,
                    },
                  ]}
                >
                  {col.monthTick}
                </Text>
              ) : null,
            )}
          </View>
          <View style={styles.calendarColumns}>
            {columns.map((col, ci) => (
              <View key={ci} style={styles.calendarColumn}>
                {col.cells.map((cell) => {
                  if (cell.n === -1) {
                    return <View key={cell.iso} style={styles.calendarCellEmpty} />;
                  }
                  const isToday = cell.iso === todayISO;
                  const fill =
                    cell.n >= 2
                      ? colors.text
                      : cell.n === 1
                        ? colors.textSecondary
                        : colors.mobilePremium.railTrack;
                  return (
                    <View
                      key={cell.iso}
                      testID={`grid-cell-${cell.iso}`}
                      accessibilityLabel={
                        cell.n > 0
                          ? `${cell.iso}: ${cell.n} sessions`
                          : `${cell.iso}: no session`
                      }
                      style={[
                        styles.calendarCell,
                        { backgroundColor: fill },
                        isToday
                          ? [styles.calendarCellToday, { borderColor: colors.brand }]
                          : null,
                      ]}
                    />
                  );
                })}
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

export default function AnalyticsScreen() {
  const { colors } = useAppTheme();
  const { height: windowHeight } = useWindowDimensions();
  const compact = windowHeight > 0 && windowHeight <= COMPACT_HEIGHT_BREAKPOINT;

  const [range, setRange] = useState<Range>(30);
  const historyQuery = useAnalyticsHistory(range);

  // Days off this year — declared marks by kind from profile.daysOff.
  const profileQuery = useProfile();
  const daysOffThisYear = useMemo(() => {
    const yearPrefix = `${new Date().getFullYear()}-`;
    return (profileQuery.data?.daysOff ?? []).filter((m) => m.date.startsWith(yearPrefix));
  }, [profileQuery.data]);
  const daysOffCounts = useMemo(() => {
    const counts: Record<DayOffKind, number> = { sick: 0, closed: 0, unplanned: 0 };
    for (const m of daysOffThisYear) counts[m.kind] += 1;
    return counts;
  }, [daysOffThisYear]);

  // Balance — lowest-share muscle group over the picked range.
  const detailsQuery = useSessionHistory();
  const lowestGroup = useMemo(() => {
    const rows = deriveMuscleShare(detailsQuery.data ?? [], range);
    if (rows.length < 2) return null;
    const byGroup = new Map<string, number>();
    for (const r of rows) byGroup.set(r.muscle, r.share);
    let worst: { group: string; share: number } | null = null;
    for (const g of MUSCLE_GROUPS) {
      const share = byGroup.get(g);
      if (share == null) continue;
      if (!worst || share < worst.share) worst = { group: g, share };
    }
    return worst;
  }, [detailsQuery.data, range]);

  const unit = useWeightUnit();
  const shareRows = useMemo(
    () => (detailsQuery.isSuccess ? deriveMuscleShare(detailsQuery.data ?? [], range) : []),
    [detailsQuery.isSuccess, detailsQuery.data, range],
  );
  const shareSlices = useMemo(() => {
    if (shareRows.length <= 6) {
      return shareRows.map((r) => ({
        label: MUSCLE_DISPLAY_NAMES[r.muscle as keyof typeof MUSCLE_DISPLAY_NAMES] ?? r.muscle,
        value: r.share,
      }));
    }
    const top = shareRows.slice(0, 5);
    const rest = shareRows.slice(5).reduce((n, r) => n + r.share, 0);
    return [
      ...top.map((r) => ({
        label: MUSCLE_DISPLAY_NAMES[r.muscle as keyof typeof MUSCLE_DISPLAY_NAMES] ?? r.muscle,
        value: r.share,
      })),
      { label: 'Other', value: rest },
    ];
  }, [shareRows]);
  const bodyweightQuery = useBodyweightHistory();

  const topLifts = useMemo(() => {
    if (!detailsQuery.isSuccess) return [];
    const trends = deriveTopLiftTrends(
      detailsQuery.data ?? [],
      range,
      6,
      undefined,
      bodyweightQuery.data ?? [],
    );
    const nameCounts = new Map<string, number>();
    for (const trend of trends) {
      const lower = trend.exerciseName.trim().toLowerCase();
      nameCounts.set(lower, (nameCounts.get(lower) ?? 0) + 1);
    }
    return trends.map((trend) => {
      const pts = trend.points.map((p) => ({
        at: p.at,
        value: roundDisplayWeight(toDisplayWeight(p.e1rmKg, unit)),
      }));
      const summary = formatE1rmTrendSummary(
        trend.points[0]?.e1rmKg ?? 0,
        trend.points[trend.points.length - 1]?.e1rmKg ?? 0,
        unit,
      );
      const slug =
        SYSTEM_EXERCISES.find(
          (e) => e.name.toLowerCase() === trend.exerciseName.trim().toLowerCase(),
        )?.slug ?? null;
      const hasSiblingSetup =
        (nameCounts.get(trend.exerciseName.trim().toLowerCase()) ?? 0) > 1;
      const setupTag =
        trend.setupLabel ?? (hasSiblingSetup ? PLAIN_SETUP_LABEL : null);
      return {
        key: trend.key,
        name: trend.exerciseName,
        setupLabel: setupTag,
        loadBasis: trend.loadBasis,
        sessions: trend.sessions,
        points: pts,
        summary,
        slug,
      };
    });
  }, [detailsQuery.isSuccess, detailsQuery.data, range, unit, bodyweightQuery.data]);

  const weekly = useMemo(() => {
    if (!historyQuery.data) return [];
    return AnalyticsService.bucketWeekly(historyQuery.data);
  }, [historyQuery.data]);

  const volumeWeeks = useMemo(() => {
    if (!detailsQuery.isSuccess) return [];
    return deriveWeeklyTonnage(
      detailsQuery.data ?? [],
      range,
      bodyweightQuery.data ?? [],
    );
  }, [detailsQuery.isSuccess, detailsQuery.data, range, bodyweightQuery.data]);

  const bodyPoints = useMemo(
    () =>
      (bodyweightQuery.data ?? [])
        .slice()
        .reverse()
        .map((row) => ({
          at: new Date(row.recordedAt).getTime(),
          value: roundDisplayWeight(toDisplayWeight(row.weightKg, unit)),
        })),
    [bodyweightQuery.data, unit],
  );

  const maxWorkouts = Math.max(1, ...weekly.map((w) => w.sessions));
  const sessionsInRange = weekly.reduce((sum, w) => sum + w.sessions, 0);

  const cardioSecInRange = useMemo(() => {
    const cutoff = Date.now() - range * 86_400_000;
    return (detailsQuery.data ?? [])
      .filter((session) => new Date(session.startedAt).getTime() >= cutoff)
      .reduce((n, session) => n + session.cardio.reduce((m, r) => m + r.durationSec, 0), 0);
  }, [detailsQuery.data, range]);

  const activityQuery = useActivityLog();
  const gridData = useMemo(
    () => (activityQuery.data ? AnalyticsService.dailyActivity(activityQuery.data, 4000) : []),
    [activityQuery.data],
  );
  const gridRange = useMemo(() => {
    const end = new Date();
    const earliest = activityQuery.data?.[activityQuery.data.length - 1]?.startedAt;
    const start = earliest ? new Date(earliest) : addDays(end, -range);
    return { startDate: toISODate(start), endDate: toISODate(end) };
  }, [activityQuery.data, range]);

  const firstSection =
    shareRows.length > 0
      ? 'share'
      : topLifts.length > 0
        ? 'lifts'
        : volumeWeeks.length >= 2
          ? 'volume'
          : 'calendar';

  const ruleStyleFor = (section: string) => [
    firstSection === section ? styles.firstRule : styles.sectionRule,
    { borderTopColor: firstSection === section ? colors.text : colors.border },
  ];

  return (
    <BoardShell
      surface="analytics"
      onBack={safeGoBack}
      testID="form-scroll"
      contentContainerStyle={styles.bodyContent}
    >
      {/* Poster session count — prints only once the read succeeds. */}
      {historyQuery.isSuccess ? (
        <View style={styles.headBlock}>
          <Text
            style={[
              styles.posterFigure,
              compact ? styles.posterFigureCompact : null,
              { color: colors.text },
            ]}
          >
            {String(sessionsInRange)}
          </Text>
          <Text style={[styles.headLine, { color: colors.textSecondary }]}>
            {`Sessions in the last ${range} days`}
          </Text>
        </View>
      ) : null}

      {/* Range segment — kit's ruled segment control. */}
      <View style={styles.segmentBlock}>
        <SegmentedControl<Range>
          variant="selection"
          segments={[
            { value: 7, label: '7 days' },
            { value: 30, label: '30 days' },
            { value: 90, label: '90 days' },
          ]}
          value={range}
          onChange={setRange}
          accessibilityLabel="Analytics range"
          testID="analytics-range"
        />
      </View>

      {historyQuery.isError ? (
        <EmptyState
          title="Couldn't load analytics."
          message="Your training history didn't arrive — check your connection and try again."
          action={{ label: 'Try again', onPress: () => void historyQuery.refetch() }}
          testID="analytics-error"
        />
      ) : (
        <>
          {/* Where the work went — ranked horizontal bars replacing the donut. */}
          {shareRows.length > 0 ? (
            <View style={styles.block}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                Where the work went
              </Text>
              <View style={ruleStyleFor('share')}>
                <ShareBars slices={shareSlices} testID="analytics-share-pie" />
              </View>
            </View>
          ) : null}

          {/* Top lifts — the top lifts' estimated 1RM lines, one graph per
              lift (full-width wrapping name above the single-line figure and
              note; tap the row for the spec sheet). */}
          {topLifts.length > 0 ? (
            <View style={styles.block}>
              <View style={styles.sectionHeadRow} testID="analytics-progression-whisper">
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  Top lifts
                </Text>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  {joinFacts(['Est. 1RM', unit])}
                </Text>
              </View>
              <View style={ruleStyleFor('lifts')}>
                {topLifts.map((lift) => {
                  const { first, last, pct, figure } = lift.summary;
                  const liftId = lift.key.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                  const pctAria = pct !== null ? `, ${pct >= 0 ? '+' : ''}${pct} percent` : '';
                  const rowAria = `${lift.name}${lift.setupLabel ? ` (${lift.setupLabel})` : ''}: estimated 1RM ${first} to ${last} ${unit}${pctAria} over ${lift.sessions} sessions`;
                  const entryBody = (
                    <>
                      <Text style={[styles.liftName, { color: colors.text }]}>
                        {lift.name}
                      </Text>
                      <Text
                        testID={`analytics-lift-figure-${liftId}`}
                        style={[styles.liftFigure, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {figure}
                      </Text>
                      <Text style={[styles.liftNote, { color: colors.textMuted }]}>
                        {joinFacts([lift.setupLabel, 'est. 1RM'])}
                      </Text>
                    </>
                  );
                  return (
                    <View
                      key={lift.key}
                      style={[styles.liftBlock, { borderBottomColor: colors.border }]}
                      testID={`analytics-lift-${liftId}`}
                    >
                      {lift.slug ? (
                        <Pressable
                          onPress={() => navigateToExerciseDetail(lift.slug!)}
                          accessibilityRole="button"
                          accessibilityLabel={rowAria}
                          testID={`analytics-lift-row-${liftId}`}
                          style={({ pressed }) => [
                            styles.liftEntry,
                            pressed ? { opacity: PRESS_DIP } : null,
                          ]}
                        >
                          {entryBody}
                        </Pressable>
                      ) : (
                        <View
                          accessibilityLabel={rowAria}
                          testID={`analytics-lift-row-${liftId}`}
                          style={styles.liftEntry}
                        >
                          {entryBody}
                        </View>
                      )}
                      <TrendGraph
                        points={lift.points}
                        accessibilityLabel={`${lift.name}${lift.setupLabel ? ` (${lift.setupLabel})` : ''} estimated 1RM progression line graph`}
                        testID={`analytics-lift-graph-${liftId}`}
                      />
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}

          {/* Weekly volume — ink bars (current week in brand) + 1px border scale line. */}
          {volumeWeeks.length >= 2 ? (
            <View style={styles.block}>
              <View style={styles.sectionHeadRow}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  Weekly volume
                </Text>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  {unit}
                </Text>
              </View>
              <View style={ruleStyleFor('volume')}>
                <WeeklyVolumeSection weeks={volumeWeeks} unit={unit} />
              </View>
            </View>
          ) : null}

          {/* Training calendar — square cells, weekday rail at left, month ticks over first columns, 2px brand today outline. */}
          <View style={styles.block}>
            <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
              Training calendar
            </Text>
            <View style={[...ruleStyleFor('calendar'), styles.calendarSectionBody]}>
              {!historyQuery.isSuccess ? (
                <LoadingSpinner />
              ) : (
                <RegisterGrid
                  data={gridData}
                  startDate={gridRange.startDate}
                  endDate={gridRange.endDate}
                  testID="analytics-consistency-grid"
                />
              )}
            </View>
          </View>

          {/* Sessions by week — 56px ruled rows; record week keeps red. */}
          {!historyQuery.isSuccess ? null : weekly.length === 0 ? (
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>
              No workouts in this range yet.
            </Text>
          ) : (
            <View style={styles.block}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                Sessions by week
              </Text>
              <View style={[styles.sectionRule, { borderTopColor: colors.border }]}>
                {weekly.map((w) => {
                  const isRecord = w.sessions === maxWorkouts && w.sessions > 0;
                  return (
                    <View
                      key={w.weekStart}
                      testID={`analytics-week-${w.weekStart}`}
                      accessibilityLabel={`Week of ${new Date(w.weekStart).toLocaleDateString()}: ${w.sessions} sessions`}
                      style={[styles.ruledRow, { borderBottomColor: colors.border }]}
                    >
                      <Text style={[styles.rowTitle, { color: colors.text }]}>
                        {new Date(w.weekStart).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </Text>
                      <Text
                        style={[
                          styles.rowFigure,
                          { color: isRecord ? colors.brandText : colors.text },
                        ]}
                        numberOfLines={1}
                      >
                        {String(w.sessions)}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {/* Days off this year — the declared marks by kind: sick,
              gym closed, unplanned rest. Any kind reads neutral for the
              streak; the year's count is where the kinds come apart. */}
          {profileQuery.isSuccess ? (
            <View style={styles.block}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                Days off this year
              </Text>
              <View style={[styles.sectionRule, { borderTopColor: colors.border }]}>
                {DAY_OFF_KINDS.map((kind) => (
                  <View
                    key={kind}
                    testID={`analytics-days-off-${kind}`}
                    accessibilityLabel={`${DAY_OFF_KIND_LABELS[kind]} days off this year: ${daysOffCounts[kind]}`}
                    style={[styles.ruledRow, { borderBottomColor: colors.border }]}
                  >
                    <Text style={[styles.rowTitle, { color: colors.text }]}>
                      {DAY_OFF_KIND_LABELS[kind]}
                    </Text>
                    <Text style={[styles.rowFigure, { color: colors.text }]} numberOfLines={1}>
                      {String(daysOffCounts[kind])}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Cardio — ruled row in plain words. */}
          {detailsQuery.isSuccess && cardioSecInRange > 0 ? (
            <View style={styles.block}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                Cardio
              </Text>
              <View style={[styles.sectionRule, { borderTopColor: colors.border }]}>
                <View
                  testID="analytics-cardio"
                  accessibilityLabel={`Cardio, ${formatCardioMinutes(cardioSecInRange)} in the last ${range} days`}
                  style={[styles.ruledRow, { borderBottomColor: colors.border }]}
                >
                  <Text style={[styles.rowTitle, { color: colors.text }]}>
                    {`Last ${range} days`}
                  </Text>
                  <Text style={[styles.rowFigure, { color: colors.text }]} numberOfLines={1}>
                    {formatCardioMinutes(cardioSecInRange)}
                  </Text>
                </View>
              </View>
            </View>
          ) : null}

          {/* Balance — ruled row naming the lowest-share group. */}
          {lowestGroup ? (
            <View style={styles.block}>
              <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                Balance
              </Text>
              <View style={[styles.sectionRule, { borderTopColor: colors.border }]}>
                <View
                  testID="analytics-balance"
                  accessibilityLabel={`Balance: ${lowestGroup.group} carries the least work, ${Math.round(lowestGroup.share)} percent of volume`}
                  style={[styles.ruledRow, { borderBottomColor: colors.border }]}
                >
                  <Text style={[styles.rowTitleWrap, { color: colors.text }]}>
                    {`${lowestGroup.group.charAt(0).toUpperCase()}${lowestGroup.group.slice(1)} carries the least work`}
                  </Text>
                  <Text style={[styles.rowFigure, { color: colors.text }]} numberOfLines={1}>
                    {`${Math.round(lowestGroup.share)}%`}
                  </Text>
                </View>
              </View>
            </View>
          ) : null}

          {/* Body weight — ruled row + ink trend line. */}
          {bodyweightQuery.isSuccess && bodyPoints.length >= 2 ? (
            <View style={styles.block}>
              <View style={styles.sectionHeadRow}>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  Body weight
                </Text>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  {unit}
                </Text>
              </View>
              <View style={[styles.sectionRule, { borderTopColor: colors.border }]}>
                {(() => {
                  const first = bodyPoints[0].value;
                  const last = bodyPoints[bodyPoints.length - 1].value;
                  const delta = Math.round((last - first) * 10) / 10;
                  return (
                    <View
                      testID="analytics-body"
                      style={[styles.bodyGraphBlock, { borderBottomColor: colors.border }]}
                    >
                      <View
                        testID="analytics-body-row"
                        accessibilityLabel={`Bodyweight: ${first} to ${last} ${unit} across ${bodyPoints.length} weigh-ins, ${delta >= 0 ? '+' : ''}${delta} ${unit}`}
                        style={styles.liftRow}
                      >
                        <View style={styles.rowLeft}>
                          <Text style={[styles.rowTitle, { color: colors.text }]}>
                            {`${bodyPoints.length} weigh-ins`}
                          </Text>
                          <Text style={[styles.rowMeta, { color: colors.textSecondary }]}>
                            {`${first} to ${last} ${unit}`}
                          </Text>
                        </View>
                        <Text style={[styles.rowFigure, { color: colors.text }]} numberOfLines={1}>
                          {`${delta >= 0 ? '+' : ''}${delta} ${unit}`}
                        </Text>
                      </View>
                      <TrendGraph
                        points={bodyPoints}
                        accessibilityLabel={`Bodyweight line graph, ${bodyPoints.length} weigh-ins`}
                        testID="analytics-body-graph"
                      />
                    </View>
                  );
                })()}
              </View>
            </View>
          ) : null}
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
    marginBottom: 16,
  },
  posterFigure: {
    ...theme.typography.mobileCounter,
  },
  posterFigureCompact: {
    fontSize: COMPACT_POSTER_SIZE,
    lineHeight: COMPACT_POSTER_LINE_HEIGHT,
  },
  headLine: {
    ...theme.typography.mobileBody,
    marginTop: 6,
  },
  segmentBlock: {
    marginTop: 4,
  },
  block: {
    ...INTERVAL.block,
  },
  sectionHeadRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  firstRule: {
    marginTop: 8,
    borderTopWidth: 2,
  },
  sectionRule: {
    marginTop: 8,
    borderTopWidth: 1,
  },
  shareRow: {
    minHeight: 56,
    paddingVertical: 10,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  shareLeft: {
    flex: 1,
    minWidth: 0,
  },
  shareTrack: {
    marginTop: 6,
    height: 8,
    width: '100%',
  },
  shareBar: {
    height: 8,
  },
  liftBlock: {
    borderBottomWidth: 1,
    paddingBottom: 12,
  },
  liftEntry: {
    minHeight: 48,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 2,
  },
  liftName: {
    ...theme.typography.mobileItemTitle,
  },
  liftFigure: {
    ...theme.typography.mobileFigure,
  },
  liftNote: {
    ...theme.typography.mobileMeta,
  },
  liftRow: {
    minHeight: 56,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  ruledRow: {
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  rowLeft: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    ...theme.typography.mobileItemTitle,
  },
  rowTitleWrap: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
    minWidth: 0,
  },
  rowSetup: {
    ...theme.typography.mobileMeta,
    marginTop: 2,
  },
  rowMeta: {
    ...theme.typography.mobileMeta,
    marginTop: 2,
  },
  rowFigure: {
    ...theme.typography.mobileFigure,
    flexGrow: 0,
    flexShrink: 0,
  },
  volumeGraphWrap: {
    paddingTop: 8,
    paddingBottom: 4,
  },
  volumeBarsRow: {
    height: 88,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    paddingTop: 4,
  },
  volumeBar: {
    flex: 1,
  },
  scaleLine: {
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calendarSectionBody: {
    paddingTop: 12,
  },
  calendarWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  weekdayRail: {
    gap: CALENDAR_CELL_GAP,
    flexShrink: 0,
  },
  monthSpacer: {
    height: CALENDAR_MONTH_ROW_HEIGHT,
  },
  railCell: {
    height: CALENDAR_CELL_SIZE,
    width: 14,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  railLetter: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  calendarScroll: {
    flex: 1,
  },
  calendarScrollContent: {
    paddingRight: 16,
  },
  calendarTrack: {
    gap: CALENDAR_CELL_GAP,
    alignItems: 'flex-start',
  },
  monthTickRow: {
    height: CALENDAR_MONTH_ROW_HEIGHT,
    position: 'relative',
    overflow: 'visible',
  },
  calendarColumns: {
    flexDirection: 'row',
    gap: CALENDAR_CELL_GAP,
  },
  calendarColumn: {
    gap: CALENDAR_CELL_GAP,
    width: CALENDAR_CELL_SIZE,
  },
  monthTickLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    position: 'absolute',
    top: 0,
    flexShrink: 0,
  },
  calendarCell: {
    width: CALENDAR_CELL_SIZE,
    height: CALENDAR_CELL_SIZE,
  },
  calendarCellEmpty: {
    width: CALENDAR_CELL_SIZE,
    height: CALENDAR_CELL_SIZE,
  },
  calendarCellToday: {
    borderWidth: 2,
  },
  bodyGraphBlock: {
    borderBottomWidth: 1,
    paddingBottom: 12,
  },
  emptyText: {
    ...theme.typography.mobileMeta,
    marginTop: BLOCK_GAP,
  },
});
