// app/split-selection.tsx
// THE PICKER — THE TIMETABLE's session setup (owner-sanctioned 2026-12-12).
// Question: "What am I running today?" Three picks in order and the docked
// plate ("Start session" / "Resume session") — the page's one verb.
//
// The head (BoardHead) states the picked day's title (or "Rest day" on a
// rest pick) with a wrapping secondary-ink fact line beneath: the target
// muscles, the picked tile's long date ("Saturday 12 December"), and for
// two-window shapes the window ("Morning" or "Evening"); on a rest pick
// the fact is the date alone. The 490px fit and no-ellipsis laws hold —
// facts wrap rather than truncate, and the primary plate stays docked and
// visible without scrolling.
//
//   1. Workout day — seven equal 44px square tiles in one row with 1px
//      hairline frames over the live program's own rotation (derived from
//      the user's last logged session via suggestNextSplitDay). The picked
//      tile fills red (colors.brand) with textOnBrand; rest tiles tint
//      (colors.cardAlt) with muted R and stay tappable for override; other
//      tiles sit on paper with the weekday letter over the day-of-program
//      number (17/700, brand red on today when unpicked).
//   2. Program — edition-live users pick "One-a-day" / "Two-a-day" in a
//      44px segment (adopted on start); a starter or Split Lab board shows
//      a read-only "Running {program} · change it in the program" row.
//   3. Window — "Morning" / "Evening" in a 44px segment for two-window
//      shapes only; separate session rows in the DB, planning-time context
//      on the draft.
//
// Below a "Plan" / "{n} stations · {m} sets" label row and a 2px ink rule,
// the preview renders 56px ruled RegisterLine rows (name, tabular figure,
// secondary-ink setup meta under the name). Confirming seeds workoutStore
// with a fresh draft (date, program, day, sessionMode) and navigates to
// the active session — which auto-hydrates locally from resolveLiveSlots.

import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  MobilePrimaryButton,
  SegmentedControl,
} from '../components/MobilePremium';
import {
  BoardShell,
  BoardHead,
  RegisterLine,
  SessionDayDialog,
  type SessionDayChoice,
} from '../components/composed';
import { useAppTheme } from '../context';
import { navigateToWorkoutDetail, replaceWithRegister, replaceWithWorkoutDetail, safeGoBack } from '../navigation';
import { useProfile, useRecentWorkouts, useSessionHistory, useWeightUnit, useHydrated } from '../hooks';
import {
  formatLongDate,
  isAfterMidnightSessionWindow,
  joinFacts,
  sessionWindowWord,
  yesterdayEveningDate,
} from '../utils';
import {
  useWorkoutStore,
  useSplitPreferenceStore,
  useProgramOverrideStore,
  useDeloadStore,
  useAuthStore,
} from '../stores';
import {
  liveDayTitle,
  liveProgramLabel,
  liveRotationLength,
  liveSlotKey,
  prescribeSlot,
  programWindows,
  resolveLiveSlots,
} from '../services';
import {
  DAY_OF_WEEK_LABELS,
  getUpcomingWorkoutSlots,
  suggestNextSplitDay,
  MIN_SPLIT_DAY,
  theme,
  PAGE_GUTTER,
  type SessionMode,
  type UpcomingWorkoutSlot,
  PRESS_DIP,
} from '../constants';
import {
  SYSTEM_EXERCISES_BY_SLUG,
  MUSCLE_DISPLAY_NAMES,
  type MuscleSlug,
} from '../shared/exercises';
import type { LiveProgram, PreferredSplit } from '../shared/types';

const SPLIT_SEGMENTS = [
  { value: 'oneADay', label: 'One-a-day' },
  { value: 'twoADay', label: 'Two-a-day' },
] as const;

const SESSION_SEGMENTS = [
  { value: 'am', label: 'Morning' },
  { value: 'pm', label: 'Evening' },
] as const;

export interface SplitSelectionScreenProps {
  /** Optional clock provider for deterministic tests. */
  getNow?: () => Date;
}

function sameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export default function SplitSelectionScreen({ getNow }: SplitSelectionScreenProps = {}) {
  const { colors } = useAppTheme();
  const startSession = useWorkoutStore((s) => s.startSession);
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  const activeDraft = useWorkoutStore((s) => s.draft);

  // THE GUEST GATE — the app browses open, but a session belongs to a
  // lifter: guests arriving at the funnel land on the gate (register
  // first, login a toggle away). Reactive on status — the restore
  // window (idle → loading) must not slip past the gate.
  const authStatus = useAuthStore((s) => s.status);
  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      replaceWithRegister();
    }
  }, [authStatus]);

  // Profile + recent sessions drive the day-of-split suggestion + the
  // rest-day map. Both fall back to safe defaults while loading so the
  // picker renders immediately on mount.
  const profileQuery = useProfile();
  const recentQuery = useRecentWorkouts(1);
  const historyQuery = useSessionHistory();
  const history = historyQuery.data ?? [];
  const deload = useDeloadStore((s) => s.active);
  const unit = useWeightUnit();

  const restDays = profileQuery.data?.restDays ?? [];

  // Open pre-configured: the remembered split (persisted) + the
  // time-of-day window. Every session start re-writes the preference —
  // the last choice is the next default.
  const liveProgram = useSplitPreferenceStore((s) => s.liveProgram);
  const edition = useSplitPreferenceStore((s) => s.edition);
  const preferredMode = useSplitPreferenceStore((s) => s.sessionMode);
  const setPreference = useSplitPreferenceStore((s) => s.setPreference);
  const programOverrides = useProgramOverrideStore((s) => s.overrides);

  const [splitChoice, setSplitChoice] = useState<string>(
    liveProgram.kind === 'edition' ? liveProgram.split : 'twoADay',
  );
  const [sessionChoice, setSessionChoice] = useState<string>(preferredMode);
  const [selectedIsoDate, setSelectedIsoDate] = useState<string | null>(null);
  const [dayDialogAt, setDayDialogAt] = useState<Date | null>(null);

  const session = sessionChoice as SessionMode;
  // THE PROGRAM UNDER PICK — an edition-live user still chooses the
  // archetype here (the pick adopts it as live at GO); a starter or a
  // seeded Split Lab board runs as-is (the RUNNING row below points at
  // THE PROGRAM to change it).
  const isEditionLive = liveProgram.kind === 'edition';
  const pickProgram: LiveProgram = useMemo(
    () =>
      isEditionLive
        ? { kind: 'edition', split: splitChoice as PreferredSplit }
        : liveProgram,
    [isEditionLive, splitChoice, liveProgram],
  );
  const isTwoWindow = programWindows(pickProgram).length === 2;

  // The suggested day: today's logged day sticks (AM then PM share it);
  // otherwise the classic next-after-last walk. getUpcomingWorkoutSlots
  // derives its walk start from getNextSplitDay(lastCompletedDay), so we
  // feed it the day BEFORE the suggestion to land on it exactly.
  const recent = recentQuery.data ?? [];
  // THE PROGRAM'S OWN ROTATION — the rail walks the live program's
  // cycle (editions 4; PPL 6; bro split 5; a board whatever it built),
  // never the hardcoded four.
  const hydrated = useHydrated();
  // Read the local clock once after hydration so the 7-day rolling rail
  // never diverges from static pre-rendered HTML at export time.
  const now = useMemo(() => (hydrated ? (getNow ? getNow() : new Date()) : null), [hydrated, getNow]);

  const rotation = liveRotationLength(pickProgram);
  const suggestedDay = useMemo(
    () => (recent.length > 0 && now ? suggestNextSplitDay(recent, rotation, now) : MIN_SPLIT_DAY),
    [recent, rotation, now],
  );
  const walkStartDay = suggestedDay === MIN_SPLIT_DAY
    ? rotation
    : suggestedDay - 1;

  const slots = useMemo(
    () => (now ? getUpcomingWorkoutSlots(7, restDays, walkStartDay, rotation, now) : []),
    [restDays, walkStartDay, rotation, now],
  );
  // Selected slot = explicit pick if valid, else first non-rest day in
  // the window. Falls back to slots[0] when every upcoming day is a
  // rest day.
  const selectedSlot = useMemo<UpcomingWorkoutSlot | null>(() => {
    if (slots.length === 0) return null;
    if (selectedIsoDate) {
      const found = slots.find((s) => s.isoDate === selectedIsoDate);
      if (found) return found;
    }
    return slots.find((s) => !s.isRestDay) ?? slots[0];
  }, [slots, selectedIsoDate]);

  // The split-day to seed. Rest-day picks fall back to the suggestion
  // so the draft always has a valid 1..rotation value even if the user
  // tapped a muted rest slot.
  const draftDay = selectedSlot?.splitDay ?? suggestedDay;

  // Preview the day's slots with standing substitutions applied — the
  // live resolver, one truth for editions, starters, and boards.
  const previewSlots = useMemo(
    () => resolveLiveSlots(pickProgram, draftDay, session, programOverrides, edition),
    [pickProgram, draftDay, session, programOverrides, edition],
  );
  // The session's size — station count and programmed set budget.
  const planSizeLine = useMemo(() => {
    if (previewSlots.length === 0) return null;
    const min = previewSlots.reduce((n, s) => n + s.sets[0], 0);
    const max = previewSlots.reduce((n, s) => n + s.sets[1], 0);
    return joinFacts([
      `${previewSlots.length} ${previewSlots.length === 1 ? 'station' : 'stations'}`,
      min === max ? `${min} ${min === 1 ? 'set' : 'sets'}` : `${min}–${max} sets`,
    ]);
  }, [previewSlots]);
  // The preview register's prescriptions — the same per-setup plan
  // derivation as Home and the Floor (one language, stated twice
  // where the pick needs its feedback); unset setups carry the range
  // alone, muted.
  const previewPrescriptions = useMemo(
    () =>
      previewSlots.map((slot, i) => {
        const entry = SYSTEM_EXERCISES_BY_SLUG[slot.exercise];
        const name = entry?.name ?? slot.exercise;
        return prescribeSlot({
          slot: {
            exerciseSlug: slot.exercise,
            exerciseName: name,
            sets: slot.sets,
            reps: slot.reps,
            authoredLabel: slot.setupLabel ?? null,
            overrideKey: liveSlotKey(
              pickProgram,
              draftDay,
              session,
              slot.position ?? i + 1,
            ),
          },
          sessions: history,
          overrides: programOverrides,
          unit,
          deload,
        });
      }),
    [previewSlots, pickProgram, draftDay, session, history, programOverrides, unit, deload],
  );
  // The day's targets — the distinct primary muscle groups across the
  // preview slots, in slot order (metadata as structure, computed at
  // read from the catalog).
  const targetGroups = previewSlots
    .map((slot) => SYSTEM_EXERCISES_BY_SLUG[slot.exercise]?.primaryMuscles[0])
    .filter((m): m is MuscleSlug => Boolean(m))
    .map((m) => MUSCLE_DISPLAY_NAMES[m]);
  const targets = [...new Set(targetGroups)];

  const launchSession = (sessionDate: Date, startedAt: Date) => {
    // Remember the choices — the next launch opens pre-configured. An
    // archetype pick adopts the edition as live; a starter/board is
    // already live, so only the window's default rewrites. The window's
    // ROTATION is owned by the SAVE path (the Floor's save-success
    // effect): a discarded session never flips the default — only work
    // under the belt does.
    if (isEditionLive) {
      setPreference({ splitType: splitChoice as PreferredSplit, sessionMode: session });
    } else {
      setPreference({ sessionMode: session });
    }
    // `date` is the day the session saves for (started_at); `startedAt`
    // stays the real start instant that drives the live workout clock.
    startSession({
      date: sessionDate.toISOString(),
      startedAt: startedAt.toISOString(),
      program: pickProgram,
      day: draftDay,
      sessionMode: session,
    });
    navigateToWorkoutDetail();
  };

  const handleStart = () => {
    const tapNow = getNow ? getNow() : new Date();
    if (isAfterMidnightSessionWindow(tapNow)) {
      setDayDialogAt(tapNow);
      return;
    }
    launchSession(tapNow, tapNow);
  };

  const handleSelectSessionDay = (choice: SessionDayChoice) => {
    const anchor = dayDialogAt ?? (getNow ? getNow() : new Date());
    const startInstant = getNow ? getNow() : new Date();
    setDayDialogAt(null);
    const chosenDate = choice === 'yesterday' ? yesterdayEveningDate(anchor) : startInstant;
    launchSession(chosenDate, startInstant);
  };

  // While a session is active, the header's window word comes from `draft.date`
  // (matching the receipt). When the draft is also filed for a different
  // calendar day than the real clock (e.g. after-midnight "Yesterday"), the
  // header date reads `draft.date` instead of today's calendar slot too.
  const activeDraftDate = useMemo(() => {
    if (!hydrated || !isSessionActive || !activeDraft?.date) return null;
    const parsed = new Date(activeDraft.date);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }, [hydrated, isSessionActive, activeDraft?.date]);
  const useActiveDraftDay =
    activeDraftDate != null &&
    now != null &&
    !sameCalendarDay(activeDraftDate, now);

  // THE STATEMENT — restating with every pick: the picked day's title.
  const showRestHeader = Boolean(selectedSlot?.isRestDay) && !useActiveDraftDay;
  const statement = showRestHeader
    ? 'Rest day'
    : liveDayTitle(pickProgram, draftDay, edition) || `Day ${draftDay}`;
  // Fact line beneath the title: muscles · date · window (two-window only);
  // on a rest pick, the date alone. Wraps freely rather than truncating.
  const headerDate = useActiveDraftDay ? activeDraftDate : (selectedSlot?.date ?? null);
  const pickedDateLabel = headerDate ? formatLongDate(headerDate) : null;
  const windowWord = isTwoWindow
    ? activeDraftDate
      ? sessionWindowWord(activeDraftDate)
      : session === 'am'
        ? 'Morning'
        : 'Evening'
    : null;
  const factJoined = showRestHeader
    ? pickedDateLabel
    : joinFacts([...targets, pickedDateLabel, windowWord]);
  const fact = factJoined && factJoined.length > 0 ? factJoined : null;

  return (
    <BoardShell surface="setup" onBack={safeGoBack} noScroll>
      <View style={styles.container}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.bodyContent}
          showsVerticalScrollIndicator={false}
          testID="funnel-scroll"
        >
          {/* THE HEAD — picked day's title + muscles · date · window fact. */}
          <BoardHead
            statement={statement}
            statementTestID="funnel-headline"
            fact={fact}
            factTone="secondary"
          />

          {/* THE DAY TILES — seven equal 44px tiles in one row, 1px hairline
              frames, 2px gap. Picked fills brand red, rest tints cardAlt,
              today marks its number in brand red when unpicked. */}
          <View style={styles.tilesBlock}>
            <View style={styles.dayRow} testID="funnel-day-measure">
              {slots.map((slot) => {
                const isSelected = selectedSlot?.isoDate === slot.isoDate;
                const isRest = slot.isRestDay;
                const isToday = slot.isToday;
                const dayName = DAY_OF_WEEK_LABELS[slot.dayOfWeek].label;
                const dowLetter = dayName.slice(0, 1).toUpperCase();
                const dowA11y = dayName.slice(0, 2).toUpperCase();
                const numeral = isRest ? 'R' : String(slot.splitDay);
                const plateBg = isSelected
                  ? colors.brand
                  : isRest
                    ? colors.cardAlt
                    : colors.background;
                const markColor = isSelected ? colors.textOnBrand : colors.textMuted;
                const numeralColor = isSelected
                  ? colors.textOnBrand
                  : isRest
                    ? colors.textMuted
                    : isToday
                      ? colors.brand
                      : colors.text;
                return (
                  <Pressable
                    key={slot.isoDate}
                    onPress={() => setSelectedIsoDate(slot.isoDate)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${dowA11y}, ${isRest ? 'Rest' : `Day ${slot.splitDay}`}`}
                    style={({ pressed }) => [
                      styles.dayTile,
                      {
                        backgroundColor: plateBg,
                        borderColor: colors.border,
                        borderRadius: theme.shapes.tile,
                      },
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID={`day-tile-${slot.isoDate}`}
                  >
                    <Text style={[styles.dayDow, { color: markColor }]}>{dowLetter}</Text>
                    <Text style={[styles.dayNumeral, { color: numeralColor }]}>
                      {numeral}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Archetype + window — 44px ruled segments in plain words, or the
              read-only Running row when a starter or Split Lab board is live. */}
          <View style={styles.controlsBlock}>
            {isEditionLive ? (
              <SegmentedControl<string>
                variant="selection"
                segments={SPLIT_SEGMENTS}
                value={splitChoice}
                onChange={setSplitChoice}
                accessibilityLabel="Split archetype"
                testID="split-archetype"
                style={styles.segment}
              />
            ) : (
              <View
                style={styles.runningRow}
                testID="split-selection-running"
                accessibilityLabel={joinFacts([
                  `Running ${liveProgramLabel(liveProgram)}`,
                  'change it in the program',
                ])}
              >
                <Text style={[styles.runningWord, { color: colors.text }]}>Running</Text>
                <Text style={[styles.runningLabel, { color: colors.textSecondary }]}>
                  {joinFacts([liveProgramLabel(liveProgram), 'change it in the program'])}
                </Text>
              </View>
            )}
            {isTwoWindow ? (
              <View style={styles.sessionRow}>
                <SegmentedControl<string>
                  variant="selection"
                  segments={SESSION_SEGMENTS}
                  value={sessionChoice}
                  onChange={setSessionChoice}
                  accessibilityLabel="Session window"
                  testID="split-session"
                  style={styles.segment}
                />
              </View>
            ) : null}
          </View>

          {/* THE PLAN — "Plan" / "{n} stations · {m} sets" label row over a
              2px ink rule, then 56px ruled RegisterLine rows with secondary
              setup meta under the name. */}
          <View style={styles.planBlock}>
            <View style={styles.labelRow}>
              <Text style={[styles.sectionLabel, { color: colors.text }]}>Plan</Text>
              {planSizeLine ? (
                <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                  {planSizeLine}
                </Text>
              ) : null}
            </View>
            {previewSlots.length === 0 ? (
              <View style={[styles.previewRegister, { borderTopColor: colors.text }]}>
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  No exercises planned for this day — start anyway and add your own
                  from the library.
                </Text>
              </View>
            ) : (
              <View
                style={[styles.previewRegister, { borderTopColor: colors.text }]}
                testID="funnel-preview-panel"
              >
                {previewSlots.map((slot, i) => {
                  const entry = SYSTEM_EXERCISES_BY_SLUG[slot.exercise];
                  const name = entry?.name ?? slot.exercise;
                  const rx = previewPrescriptions[i];
                  const a11y = [
                    name,
                    rx.setupLabel,
                    rx.figure,
                    rx.loadBasis === 'per-side' ? rx.copy.basisCaption : null,
                  ]
                    .filter(Boolean)
                    .join(', ');
                  return (
                    <View
                      key={slot.exercise + i}
                      testID={`funnel-row-${i}`}
                      style={[styles.planRow, { borderBottomColor: colors.border }]}
                    >
                      <RegisterLine
                        label={name}
                        figure={rx.figure}
                        figureTone={rx.figureMuted ? 'muted' : 'ink'}
                        accessibilityLabel={a11y}
                        figureTestID={`funnel-figure-${i}`}
                      />
                      {rx.pickerMeta ? (
                        <Text
                          style={[styles.stationMeta, { color: colors.textSecondary }]}
                          testID={`funnel-meta-${i}`}
                        >
                          {rx.pickerMeta}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>

        {/* THE DOCK — full-width 56px primary plate under a 2px ink rule. */}
        <View
          style={[
            styles.dock,
            {
              backgroundColor: colors.backgroundDeep,
              borderTopColor: colors.text,
            },
          ]}
        >
          {isSessionActive ? (
            <MobilePrimaryButton
              onPress={replaceWithWorkoutDetail}
              testID="split-selection-start-session"
              style={styles.plate}
            >
              Resume session
            </MobilePrimaryButton>
          ) : (
            <MobilePrimaryButton
              onPress={handleStart}
              testID="split-selection-start-session"
              style={styles.plate}
            >
              Start session
            </MobilePrimaryButton>
          )}
        </View>
      </View>

      {dayDialogAt ? (
        <SessionDayDialog
          visible
          now={dayDialogAt}
          onSelect={handleSelectSessionDay}
          onOpenChange={(open) => {
            if (!open) setDayDialogAt(null);
          }}
        />
      ) : null}
    </BoardShell>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  bodyContent: {
    paddingHorizontal: PAGE_GUTTER,
    paddingTop: 4,
    paddingBottom: 20,
  },
  tilesBlock: {
    marginTop: 20,
  },
  controlsBlock: {
    marginTop: 16,
  },
  planBlock: {
    marginTop: 24,
  },
  dayRow: {
    flexDirection: 'row',
    gap: 2,
  },
  dayTile: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayDow: {
    ...theme.typography.mobileEyebrow,
    lineHeight: 14,
    textTransform: 'uppercase',
  },
  dayNumeral: {
    ...theme.typography.mobileFigure,
    fontWeight: '700',
    lineHeight: 20,
  },
  segment: {
    height: 44,
  },
  sessionRow: {
    marginTop: 8,
  },
  runningRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  runningWord: {
    ...theme.typography.mobileEyebrow,
  },
  runningLabel: {
    ...theme.typography.mobileMeta,
    flex: 1,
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
  previewRegister: {
    borderTopWidth: 2,
  },
  planRow: {
    minHeight: 56,
    justifyContent: 'center',
    borderBottomWidth: 1,
    paddingVertical: 6,
  },
  emptyText: {
    ...theme.typography.mobileMeta,
    paddingVertical: 12,
  },
  stationMeta: {
    ...theme.typography.mobileMeta,
    marginTop: -6,
    paddingBottom: 4,
  },
  dock: {
    borderTopWidth: 2,
    paddingHorizontal: PAGE_GUTTER,
    paddingTop: 12,
    paddingBottom: 16,
  },
  plate: {
    height: 56,
    width: '100%',
  },
});
