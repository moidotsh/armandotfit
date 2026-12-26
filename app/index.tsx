// app/index.tsx
// Home — THE TIMETABLE's hub (owner-sanctioned 2026-12-12).
// Question: "what am I walking into today?"
//
// The day's title leads in mobileHero (40/700, wrapping, balanced on
// web) with the day number at 96/700 and "Day" in label caps at its
// right; no caps whisper sits above it. One line below states the
// weekday, date, and window in plain words ("Saturday 12 December ·
// Morning"), followed by the long-gap note when relevant.
//
// "Today's plan" pairs with the session size above a 2px ink rule and
// 56px ruled station rows (wrapping name, optional wrapping setup name,
// plain-word change from prescribeSlot or "No history yet", right-aligned
// tabular figure with per-side load-basis caption when applicable).
// The ink plate reads "Start session" or "Resume session". "This week"
// pairs with the session count over a 7-column 44px bar chart
// (WeekLine, one bar per session, today in brand red). Three 56px
// ruled jump rows lead to Program, Library, and Progress, closed by
// "Recent sessions" (56px ruled EditionLine rows). When no sessions
// have been logged yet, the empty state replaces the hub with a plain
// welcome, the first-session plate, and Today's plan with "No history
// yet" on every row. While a session runs, BoardShell pins the ticker
// under the folio.

import React, { useMemo } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { ChevronRight, Dumbbell, Settings } from '@tamagui/lucide-icons-2';
import { MobilePrimaryButton } from '../components/MobilePremium';
import {
  BoardShell,
  BoardHead,
  EditionLine,
  WeekLine,
  buildWeekLineDays,
  WorkoutListSkeleton,
  QueryErrorNote,
} from '../components/composed';
import { useAppTheme } from '../context';
import { UpdateBanner } from '../components/composed/UpdateBanner';
import {
  theme,
  suggestNextSplitDay,
  suggestSessionWindow,
  INTERVAL,
  PAGE_GUTTER,
  PRESS_DIP,
  type SessionMode,
} from '../constants';
import {
  navigateToSettings,
  navigateToWorkoutDetail,
  navigateToSplitSelection,
  navigateToProgram,
  navigateToExerciseDatabase,
  navigateToProgression,
  navigateToAnalytics,
} from '../navigation';
import {
  SYSTEM_EXERCISES,
  SYSTEM_EXERCISES_BY_SLUG,
} from '../shared/exercises';
import {
  liveDayTitle,
  liveProgramLabel,
  liveRotationLength,
  liveSlotKey,
  prescribeSlot,
  resolveLiveSlots,
  deriveSetupList,
  resolveStationUnit,
  setupKey,
} from '../services';
import {
  useSplitPreferenceStore,
  useWorkoutStore,
  useDeloadStore,
  useProgramOverrideStore,
} from '../stores';
import {
  useDashboardSummary,
  useRecentSessionDetails,
  useSessionHistory,
  useWeightUnit,
  useActivityLog,
  useHydrated,
  usePartnerSession,
} from '../hooks';
import {
  formatLongDate,
  joinFacts,
  sessionWindowWord,
  weightUnitLabel,
  type WeightUnit,
} from '../utils';

const RECENT_COUNT = 3;

// TRAIN TOGETHER (P3, the way in; Q6, foolproof): one row under the
// session card whenever a partner is linked and the lifter's own draft
// is not already attached - running or not, loading or not. The caption
// names the state; the tap opens the workout screen (the running one,
// else the Start Workout picker) and sets the intent to train together,
// so the switch appears by itself when she starts. The index's own row
// grammar (56px, hairline, the chevron), the partner's name from the
// partner context, never invented.
const TRAIN_TOGETHER_TEXT = 'Train together';
const TRAIN_TOGETHER_FALLBACK_NAME = 'Partner';
const trainTogetherRunningCaption = (name: string): string =>
  `${name}'s session is running`;
const trainTogetherNotStartedCaption = (name: string): string =>
  `${name} has not started yet`;
const trainTogetherLabel = (caption: string): string =>
  `${caption}. ${TRAIN_TOGETHER_TEXT}`;
const partnerDaySameText = (name: string): string => `Same day as ${name}`;
const partnerDayDoText = (name: string): string => `Do ${name}'s day`;
const partnerDayDoingText = (name: string): string => `Doing ${name}'s day`;

type Prescription = ReturnType<typeof prescribeSlot>;

/**
 * The row's prescription in the setup's own unit (run 19, D1): the unit of
 * the setup's most recent row, else the lifter's - the resolution the
 * station itself uses (resolveStationUnit). The slot is prescribed again
 * in that unit so the figure, the step words and the per-side caption all
 * agree; when the two units agree the row is exactly as it was.
 */
function prescribeInSetupUnit(
  args: Parameters<typeof prescribeSlot>[0],
): { rx: Prescription; stationUnit: WeightUnit } {
  const rx = prescribeSlot(args);
  const setupUnit =
    deriveSetupList(args.sessions, args.slot.exerciseName).find(
      (item) => item.key === setupKey(args.slot.exerciseName, rx.setupLabel),
    )?.unit ?? null;
  const stationUnit = resolveStationUnit(setupUnit, args.unit);
  if (stationUnit === args.unit) return { rx, stationUnit };
  return { rx: prescribeSlot({ ...args, unit: stationUnit }), stationUnit };
}

/**
 * The row's figure as printed: the plan figure in the setup's unit, the
 * unit word after it only when that unit is not the lifter's (D2: the
 * app's own `lb` / `kg`, one space, no parentheses). A figure with no
 * load (the range alone) names no unit.
 */
function planRowFigure(figure: string, figureMuted: boolean, stationUnit: WeightUnit, lifterUnit: WeightUnit): string {
  if (figureMuted || stationUnit === lifterUnit) return figure;
  return `${figure} ${weightUnitLabel(stationUnit)}`;
}

export default function HomeScreen() {
  const { colors } = useAppTheme();
  const summaryQuery = useDashboardSummary();
  const recentQuery = useRecentSessionDetails(5);
  const historyQuery = useSessionHistory();
  const history = historyQuery.data ?? [];
  const activityQuery = useActivityLog();
  const liveProgram = useSplitPreferenceStore((s) => s.liveProgram);
  const edition = useSplitPreferenceStore((s) => s.edition);
  const programOverrides = useProgramOverrideStore((s) => s.overrides);
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  const activeDraft = useWorkoutStore((s) => s.draft);
  const attachPartnerSession = useWorkoutStore((s) => s.attachPartnerSession);
  const requestTrainTogether = useWorkoutStore((s) => s.requestTrainTogether);
  const requestAdoptPartnerDay = useWorkoutStore((s) => s.requestAdoptPartnerDay);
  const unit = useWeightUnit();

  const hydrated = useHydrated();
  // Read the local clock once after hydration so SSR and the first client
  // render always agree; the real weekday + AM/PM window swap in under the
  // ink boot plate with zero React error #418.
  const now = useMemo(() => (hydrated ? new Date() : null), [hydrated]);

  const streak = summaryQuery.data?.streak;
  const recent = recentQuery.data ?? [];
  const deload = useDeloadStore((s) => s.active);

  // THE SUGGESTION'S REASON — how long since the last session. A long
  // gap earns one honest line: open lighter.
  const daysSinceLast = useMemo(() => {
    if (recent.length === 0 || !now) return null;
    const last = new Date(recent[0].startedAt).getTime();
    return Math.max(0, Math.floor((now.getTime() - last) / 86_400_000));
  }, [recent, now]);
  const longGap = daysSinceLast != null && daysSinceLast >= 10;

  // THE FUNNEL ENTRY: day suggestion sticks to today's logged day (AM
  // then PM share it) within the live program's own rotation, the
  // window follows the clock, the program is the live one.
  const suggestedDay = recent.length > 0 && now
    ? suggestNextSplitDay(recent, liveRotationLength(liveProgram), now)
    : 1;
  const suggestedWindow: SessionMode = now ? suggestSessionWindow(now) : 'am';
  const suggestedSlots = useMemo(
    () => resolveLiveSlots(liveProgram, suggestedDay, suggestedWindow, programOverrides, edition),
    [liveProgram, suggestedDay, suggestedWindow, programOverrides, edition],
  );

  // THE WAY IN (train together, P3; Q6): the partner's context. The
  // row shows whenever a partner is linked and the lifter's own
  // session (open or not) has no partner session attached - not only
  // while she runs: her session starting is the switch appearing, and
  // the row is where the intent is set. The caption follows the state;
  // while the read is in flight it says she has not started (never a
  // blank). Without a linked partner the context is empty and nothing
  // renders.

  const partner = usePartnerSession(
    suggestedSlots.map((slot) => ({
      exerciseName: SYSTEM_EXERCISES_BY_SLUG[slot.exercise]?.name ?? slot.exercise,
    })),
  );
  const partnerName = partner.name ?? TRAIN_TOGETHER_FALLBACK_NAME;
  const partnerRunningNow =
    partner.running && partner.session != null;
  const showTrainTogether =
    partner.partnerId != null && activeDraft?.partnerSessionId == null;
  const trainTogetherCaption = partnerRunningNow
    ? trainTogetherRunningCaption(partnerName)
    : trainTogetherNotStartedCaption(partnerName);
  // Q16, do her day: one more row while she runs - the same day said
  // in place (no chevron, no button), else the offer; after adopting,
  // said in place too. The tap opens the workout like Train together.
  const partnerDaySettled =
    activeDraft?.adoptedPartnerDay === true || partner.sameDay;
  const partnerDayText = activeDraft?.adoptedPartnerDay
    ? partnerDayDoingText(partnerName)
    : partner.sameDay
      ? partnerDaySameText(partnerName)
      : partnerDayDoText(partnerName);
  const handlePartnerDay = () => {
    requestAdoptPartnerDay();
    if (isSessionActive) navigateToWorkoutDetail();
    else navigateToSplitSelection();
  };

  const handleTrainTogether = () => {
    // Running: today's attach (the draft's field, else the pending).
    if (partnerRunningNow && partner.session) {
      attachPartnerSession(partner.session.id);
    }
    // Q6: the intent, either way - the Floor attaches by itself when
    // her session runs, on the next read.
    requestTrainTogether();
    if (isSessionActive) navigateToWorkoutDetail();
    else navigateToSplitSelection();
  };
  const dayTitle = liveDayTitle(liveProgram, suggestedDay, edition) || `Day ${suggestedDay}`;
  // While a session runs, Home's day line names the day and window the
  // session will save for (`draft.date`), matching the header and receipt.
  const activeDraftDate = useMemo(() => {
    if (!hydrated || !isSessionActive || !activeDraft?.date) return null;
    const parsed = new Date(activeDraft.date);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }, [hydrated, isSessionActive, activeDraft?.date]);
  const displayDate = activeDraftDate ?? now;
  const windowWord = activeDraftDate
    ? sessionWindowWord(activeDraftDate)
    : suggestedWindow === 'am'
      ? 'Morning'
      : 'Evening';
  const dateLine = joinFacts([
    displayDate ? formatLongDate(displayDate) : null,
    windowWord,
    deload ? 'Deload' : null,
  ]);

  // THE SESSION'S SIZE — stations and programmed set budget, joined
  // with the canonical middot separator.
  const sizeLine = useMemo(() => {
    if (suggestedSlots.length === 0) return null;
    const min = suggestedSlots.reduce((n, s) => n + s.sets[0], 0);
    const max = suggestedSlots.reduce((n, s) => n + s.sets[1], 0);
    return joinFacts([
      `${suggestedSlots.length} ${suggestedSlots.length === 1 ? 'station' : 'stations'}`,
      min === max ? `${min} sets` : `${min}–${max} sets`,
    ]);
  }, [suggestedSlots]);

  // The prescription rows - per-setup plan derivation (the same
  // precedence, load basis, rep ladder, and deload rules that arm
  // the Floor), each in its setup's own unit. Unset setups carry
  // their range alone, muted.
  const prescriptions = useMemo(
    () =>
      suggestedSlots.map((slot, i) => {
        const entry = SYSTEM_EXERCISES_BY_SLUG[slot.exercise];
        const name = entry?.name ?? slot.exercise;
        const { rx, stationUnit } = prescribeInSetupUnit({
          slot: {
            exerciseSlug: slot.exercise,
            exerciseName: name,
            sets: slot.sets,
            reps: slot.reps,
            authoredLabel: slot.setupLabel ?? null,
            overrideKey: liveSlotKey(
              liveProgram,
              suggestedDay,
              suggestedWindow,
              slot.position ?? i + 1,
            ),
          },
          sessions: history,
          overrides: programOverrides,
          unit,
          deload,
        });
        return {
          rx,
          figure: planRowFigure(rx.figure, rx.figureMuted, stationUnit, unit),
        };
      }),
    [
      suggestedSlots,
      liveProgram,
      suggestedDay,
      suggestedWindow,
      history,
      programOverrides,
      unit,
      deload,
    ],
  );

  const weekSessionCount = useMemo(() => {
    if (!activityQuery.isSuccess) return 0;
    const days = buildWeekLineDays(activityQuery.data ?? [], now ?? undefined);
    return days.filter((d) => !d.future).reduce((n, d) => n + d.count, 0);
  }, [activityQuery.isSuccess, activityQuery.data, now]);

  const showEmptyState =
    recentQuery.isSuccess && recent.length === 0 && !isSessionActive;

  const header = (
    <View style={styles.headerRow}>
      {/* The folio — the brand mark at whisper scale. */}
      <View style={styles.brand}>
        <Dumbbell size={16} color={colors.text} />
        <Text style={[styles.wordmark, { color: colors.text }]}>ARMANDOTFIT</Text>
      </View>
      <Pressable
        onPress={navigateToSettings}
        accessibilityRole="button"
        accessibilityLabel="Settings"
        style={({ pressed }) => [styles.iconButton, pressed ? { opacity: PRESS_DIP } : null]}
        testID="home-settings"
      >
        <Settings size={20} color={colors.text} />
      </Pressable>
    </View>
  );

  const renderPrescription = (forceNoHistory: boolean) => (
    <View style={styles.block}>
      <View style={styles.labelRow}>
        <Text style={[styles.sectionLabel, { color: colors.text }]}>
          {"Today's plan"}
        </Text>
        {sizeLine ? (
          <Text
            style={[styles.sectionLabel, { color: colors.textMuted }]}
            testID="home-size-line"
          >
            {sizeLine}
          </Text>
        ) : null}
      </View>
      <View style={[styles.dayRegister, { borderTopColor: colors.text }]} testID="home-board">
        {suggestedSlots.length === 0 ? (
          <Text style={[styles.registerEmpty, { color: colors.textMuted }]}>
            No lifts programmed — start anyway and write your own.
          </Text>
        ) : (
          suggestedSlots.map((slot, i) => {
            const entry = SYSTEM_EXERCISES_BY_SLUG[slot.exercise];
            const name = entry?.name ?? slot.exercise;
            const { rx, figure } = prescriptions[i];
            const isNoHistory = forceNoHistory || !rx.copy.todayReason;
            const metaText = isNoHistory ? 'No history yet' : rx.copy.todayReason;
            const a11y = [
              name,
              rx.setupLabel,
              figure,
              rx.loadBasis === 'per-side' ? rx.copy.basisCaption : null,
              metaText,
            ]
              .filter(Boolean)
              .join(', ');
            return (
              <View
                key={slot.exercise + i}
                testID={`home-board-row-${i}`}
                accessibilityLabel={a11y}
                style={[styles.stationRow, { borderBottomColor: colors.border }]}
              >
                <View style={styles.stationLeft}>
                  <Text style={[styles.stationName, { color: colors.text }]}>
                    {name}
                  </Text>
                  {rx.setupLabel ? (
                    <Text
                      style={[styles.stationMeta, { color: colors.textSecondary }]}
                      testID={`home-board-setup-${i}`}
                    >
                      {rx.setupLabel}
                    </Text>
                  ) : null}
                  <Text
                    style={[
                      styles.stationMeta,
                      { color: isNoHistory ? colors.textMuted : colors.textSecondary },
                    ]}
                    testID={`home-board-meta-${i}`}
                  >
                    {metaText}
                  </Text>
                </View>
                <View style={styles.stationRight}>
                  <Text
                    style={[
                      styles.stationFigure,
                      { color: rx.figureMuted ? colors.textMuted : colors.text },
                    ]}
                    testID={`home-board-figure-${i}`}
                    numberOfLines={1}
                  >
                    {figure}
                  </Text>
                  {rx.loadBasis === 'per-side' ? (
                    <Text
                      style={[styles.stationBasis, { color: colors.textMuted }]}
                      testID={`home-board-basis-${i}`}
                      numberOfLines={1}
                    >
                      {rx.copy.basisCaption}
                    </Text>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </View>
    </View>
  );

  const jumpLine = (
    label: string,
    caption: string | null,
    onPress: () => void,
    testID: string,
  ) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={caption ? `${label} — ${caption}` : label}
      testID={testID}
      style={({ pressed }) => [
        styles.jumpRow,
        { borderBottomColor: colors.border },
        pressed ? { opacity: PRESS_DIP } : null,
      ]}
    >
      <Text style={[styles.jumpLabel, { color: colors.text }]}>{label}</Text>
      {caption ? (
        <Text
          style={[styles.jumpCaption, { color: colors.textSecondary }]}
          numberOfLines={1}
        >
          {caption}
        </Text>
      ) : null}
      <ChevronRight size={20} color={colors.textMuted} />
    </Pressable>
  );

  // THE WAY IN (train together, P3; Q6) - whenever a partner is
  // linked and no partner session is attached: one 56px hairline row in
  // the index's own grammar right under the session card (the plate, in
  // either state of the hub). The caption is ink while her session
  // runs and the muted ink when it does not; the a11y label names the
  // state. One tap sets the intent and opens the workout screen.
  // Without a linked partner, nothing renders.
  const trainTogetherBlock = showTrainTogether ? (
    <View style={styles.block}>
      <Pressable
        onPress={handleTrainTogether}
        accessibilityRole="button"
        accessibilityLabel={trainTogetherLabel(trainTogetherCaption)}
        testID="home-train-together"
        style={({ pressed }) => [
          styles.jumpRow,
          { borderBottomColor: colors.border },
          pressed ? { opacity: PRESS_DIP } : null,
        ]}
      >
        <Text style={[styles.jumpLabel, { color: colors.text }]}>
          {TRAIN_TOGETHER_TEXT}
        </Text>
        <Text
          style={[
            styles.jumpCaption,
            { color: partnerRunningNow ? colors.text : colors.textMuted },
          ]}
          testID="home-train-together-caption"
        >
          {trainTogetherCaption}
        </Text>
        <ChevronRight size={20} color={colors.textMuted} />
      </Pressable>
    </View>
  ) : null;

  // Q16 - the partner's day, under Train together, while she runs.
  const partnerDayBlock =
    partner.partnerId != null && partnerRunningNow ? (
      <View style={styles.block}>
        {partnerDaySettled ? (
          <View
            style={[styles.jumpRow, { borderBottomColor: colors.border }]}
            accessibilityRole="text"
            accessibilityLabel={
              activeDraft?.adoptedPartnerDay
                ? partnerDayText
                : `You are already doing ${partnerName}'s day`
            }
            testID={
              activeDraft?.adoptedPartnerDay
                ? 'home-partner-day-doing'
                : 'home-partner-day-same'
            }
          >
            <Text style={[styles.jumpLabel, { color: colors.textMuted }]}>
              {partnerDayText}
            </Text>
          </View>
        ) : (
          <Pressable
            onPress={handlePartnerDay}
            accessibilityRole="button"
            accessibilityLabel={partnerDayText}
            testID="home-partner-day"
            style={({ pressed }) => [
              styles.jumpRow,
              { borderBottomColor: colors.border },
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
          >
            <Text style={[styles.jumpLabel, { color: colors.text }]}>
              {partnerDayText}
            </Text>
            <ChevronRight size={20} color={colors.textMuted} />
          </Pressable>
        )}
      </View>
    ) : null;

  return (
    <BoardShell surface="training" header={header} testID="home-scroll">
      {/* AN OLD BUILD SAYS SO (Q6): one hairline row when the served
          entry script differs from the loaded one; nothing otherwise,
          nothing on native. Web only, rendered here alone. */}
      <UpdateBanner />
      {showEmptyState ? (
        <View testID="home-empty-state">
          <Text style={[styles.emptyHero, { color: colors.text }]}>
            Nothing logged yet.
          </Text>
          <Text
            style={[
              styles.emptyCopy,
              Platform.OS === 'web' ? styles.emptyCopyWeb : styles.emptyCopyNative,
              { color: colors.textSecondary },
            ]}
          >
            {`Your first session is Day 1: ${dayTitle}. The plan is ready.`}
          </Text>
          <View style={styles.emptyPlate}>
            <MobilePrimaryButton
              onPress={navigateToSplitSelection}
              testID="home-start"
            >
              Start your first session
            </MobilePrimaryButton>
          </View>
          {trainTogetherBlock}
          {partnerDayBlock}
          {renderPrescription(true)}
        </View>
      ) : (
        <>
          {/* THE HEAD — day title (40/700) with day numeral (96/700 + DAY)
              beside it, and the date · window line below in plain words. */}
          <BoardHead
            statement={dayTitle}
            statementTestID="home-day-title"
            asideNumeral={suggestedDay}
            asideLabel="Day"
            fact={dateLine}
            factTone="secondary"
          />

          {/* The long-gap honesty line — computed at read, 4 under the date line. */}
          {longGap ? (
            <Text style={[styles.gapNote, { color: colors.textMuted }]} testID="home-gap-note">
              {`${daysSinceLast} days since the last session — open lighter.`}
            </Text>
          ) : null}

          {/* THE PRESCRIPTION — Today's plan + size above a 2px ink rule,
              followed by 56px ruled station rows. */}
          {renderPrescription(false)}

          {/* THE PLATE — unchanged in place and size. */}
          <View style={styles.block}>
            <MobilePrimaryButton
              onPress={isSessionActive ? () => navigateToWorkoutDetail() : navigateToSplitSelection}
              testID={isSessionActive ? 'home-resume' : 'home-start'}
            >
              {isSessionActive ? 'Resume session' : 'Start session'}
            </MobilePrimaryButton>
          </View>
          {trainTogetherBlock}
          {partnerDayBlock}

          {/* THE WEEK — label row with count, 7-column bar chart, caption. */}
          {activityQuery.isSuccess ? (
            <View style={styles.block}>
              <View style={styles.labelRow}>
                <Text style={[styles.sectionLabel, { color: colors.text }]}>
                  This week
                </Text>
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  {`${weekSessionCount} ${weekSessionCount === 1 ? 'session' : 'sessions'}`}
                </Text>
              </View>
              <WeekLine
                sessions={activityQuery.data ?? []}
                onPress={navigateToAnalytics}
                now={now ?? undefined}
                testID="home-week"
              />
              <Text style={[styles.weekCaption, { color: colors.textMuted }]}>
                One bar per session.
              </Text>
            </View>
          ) : null}

          {/* THE JUMP ROWS — 56px ruled rows with fact and chevron. */}
          <View style={styles.block}>
            {jumpLine(
              'Program',
              joinFacts([
                `${liveRotationLength(liveProgram)} days`,
                liveProgramLabel(liveProgram),
              ]),
              () => navigateToProgram(),
              'home-index-program',
            )}
            {jumpLine(
              'Library',
              `${SYSTEM_EXERCISES.length} lifts`,
              navigateToExerciseDatabase,
              'home-index-library',
            )}
            {jumpLine(
              'Progress',
              streak?.current != null ? `${streak.current}-day streak` : null,
              navigateToProgression,
              'home-index-progress',
            )}
          </View>

          {/* RECENT SESSIONS — 56px ruled rows. */}
          <View style={styles.block}>
            {recent.length > 0 ? (
              <Text style={[styles.sectionLabel, styles.recentLabel, { color: colors.textMuted }]}>
                Recent sessions
              </Text>
            ) : null}
            {recentQuery.isError ? (
              <QueryErrorNote onRetry={() => void recentQuery.refetch()} testID="home-recent-error" />
            ) : !recentQuery.isSuccess ? (
              <WorkoutListSkeleton />
            ) : recent.length > 0 ? (
              <View>
                {recent.slice(0, RECENT_COUNT).map((w, i) => (
                  <EditionLine
                    key={w.id}
                    session={w}
                    lead={i === 0}
                    now={now ?? undefined}
                    onPress={navigateToWorkoutDetail}
                  />
                ))}
              </View>
            ) : null}
          </View>
        </>
      )}
    </BoardShell>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 52,
    paddingHorizontal: PAGE_GUTTER,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  wordmark: {
    ...theme.typography.mobileEyebrow,
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  block: {
    ...INTERVAL.block,
  },
  gapNote: {
    ...theme.typography.mobileMeta,
    marginTop: 4,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 8,
  },
  sectionLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  dayRegister: {
    borderTopWidth: 2,
  },
  registerEmpty: {
    ...theme.typography.mobileMeta,
    paddingVertical: 12,
  },
  stationRow: {
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  stationLeft: {
    flex: 1,
    minWidth: 0,
  },
  stationName: {
    ...theme.typography.mobileItemTitle,
  },
  stationMeta: {
    ...theme.typography.mobileMeta,
  },
  stationRight: {
    alignItems: 'flex-end',
    flexGrow: 0,
    flexShrink: 0,
  },
  stationFigure: {
    ...theme.typography.mobileFigure,
    flexGrow: 0,
    flexShrink: 0,
  },
  stationBasis: {
    ...theme.typography.mobileMeta,
    textAlign: 'right',
  },
  weekCaption: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginTop: 6,
  },
  jumpRow: {
    minHeight: 56,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  jumpLabel: {
    ...theme.typography.mobileItemTitle,
  },
  jumpCaption: {
    ...theme.typography.mobileFigure,
    flex: 1,
    textAlign: 'right',
  },
  recentLabel: {
    marginBottom: 4,
  },
  emptyHero: {
    ...theme.typography.mobileHero,
  },
  emptyCopy: {
    ...theme.typography.mobileBody,
    marginTop: 12,
  },
  emptyCopyWeb: {
    maxWidth: '30ch',
  } as unknown as TextStyle,
  emptyCopyNative: {
    maxWidth: 270,
  },
  emptyPlate: {
    marginTop: 22,
  },
});
