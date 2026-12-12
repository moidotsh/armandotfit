// app/split-selection.tsx
// THE SELECTOR (docs/architecture/interval-thesis.md §8): "What am I
// running today?" Three picks in order and GO — the page's one verb.
// The PICKED day's title is the statement (restating with every pick);
// one fact line carries the targets and counts outside the halo. The
// seven-day measure is the second voice: weekday caps + the
// day-of-program figure in Martian, the picked tile INVERTING to the
// ink plate — inversion is selection; borders do not survive glare.
// The plan previews as RULED ROWS: name · air · the prefill
// weight (the same composition as home's day register — one
// language).
//   1. Workout day — a rolling 7-day measure over the live program's
//      own rotation. Each non-rest day carries its day-of-program
//      (1..rotation), derived from the user's last logged session via
//      suggestNextSplitDay. Rest days render muted but stay tappable
//      for override.
//   2. Program — edition-live users pick the archetype here (the pick
//      adopts it as live); a starter or Split Lab board runs as-is: a
//      read-only RUNNING row points at THE PROGRAM to change it.
//   3. AM / PM — only for two-window shapes (two-a-day edition, HF
//      generated board); AM and PM are separate session rows in the
//      DB, so sessionMode lives on the draft as planning-time context,
//      not as a column.
//
// On confirm, seeds workoutStore with a fresh draft (date, program,
// day, sessionMode) and navigates to the active session — which
// auto-hydrates from the program's slots (resolveLiveSlots) locally.

import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  MobilePrimaryButton,
  MobileActionFooter,
  SegmentedControl,
} from '../components/MobilePremium';
import { BoardShell, BoardHead, RegisterLine } from '../components/composed';
import { useAppTheme } from '../context';
import { navigateToWorkoutDetail, replaceWithRegister, replaceWithWorkoutDetail, safeGoBack } from '../navigation';
import { useProfile, useRecentWorkouts, useSessionHistory, useWeightUnit, useHydrated } from '../hooks';
import { joinFacts } from '../utils';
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
  WORKOUT_SPLIT_LIST,
  DAY_OF_WEEK_LABELS,
  getUpcomingWorkoutSlots,
  suggestNextSplitDay,
  MIN_SPLIT_DAY,
  INTERVAL,
  theme,
  PAGE_GUTTER,
  type SessionMode,
  type UpcomingWorkoutSlot,
  PRESS_DIP
} from '../constants';
import {
  SYSTEM_EXERCISES_BY_SLUG,
  MUSCLE_DISPLAY_NAMES,
  type MuscleSlug,
} from '../shared/exercises';
import type { LiveProgram, PreferredSplit } from '../shared/types';

const SPLIT_SEGMENTS = WORKOUT_SPLIT_LIST.map((s) => ({ value: s.id, label: s.label }));

export default function SplitSelectionScreen() {
  const { colors } = useAppTheme();
  const startSession = useWorkoutStore((s) => s.startSession);
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);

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
  const now = useMemo(() => (hydrated ? new Date() : null), [hydrated]);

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
  // Today's ISO date — the rail's living position.
  const todayIso = now ? now.toISOString().slice(0, 10) : null;

  // The board rows' prefills — the shared top-set derivation.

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

  const handleStart = () => {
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
    // The session starts NOW: draft.date defaults to the current instant
    // (startSession), which is what the elapsed timer + started_at save.
    // The picked day rides on `day` (split_day), not on the timestamp —
    // passing the slot's midnight would log a pre-midnight start and
    // read as hours of elapsed training.
    startSession({
      program: pickProgram,
      day: draftDay,
      sessionMode: session,
    });
    navigateToWorkoutDetail();
  };

  // THE STATEMENT — restating with every pick: the picked day's title.
  const statement = selectedSlot?.isRestDay
    ? 'Rest day'
    : liveDayTitle(pickProgram, draftDay, edition) || `Day ${draftDay}`;
  // One fact line — what the edition trains. The lift count is NOT
  // in the line: the plan register below IS the count (four rows say
  // four), and the dropped segment keeps one wide-mono line inside
  // the column on SE (the 490px law + the no-ellipsis law together).
  const fact = targets.length > 0 && !selectedSlot?.isRestDay ? joinFacts(targets) : null;

  return (
    <BoardShell
      surface="setup"
      onBack={safeGoBack}
      testID="funnel-scroll"
      contentContainerStyle={styles.bodyContent}
    >
      {/* THE STATEMENT + fact — restating with every pick. */}
      <BoardHead statement={statement} statementTestID="funnel-headline" fact={fact} />

      {/* THE MEASURE — seven tiles; weekday caps above the day-of-split
          figure. The pick inverts to the ink plate. */}
      <View style={styles.block}>
        <View style={styles.dayRow} testID="funnel-day-measure">
          {slots.map((slot) => {
            const isSelected = selectedSlot?.isoDate === slot.isoDate;
            const isRest = slot.isRestDay;
            // TODAY — the living position: the rail walks seven REAL
            // dates, and today is where you actually stand. Red marks
            // the live position (the grid's today, the ticker's pulse —
            // the same job); never on a selected plate (inversion wins).
            const isToday = slot.isoDate === todayIso;
            const dowLabel = DAY_OF_WEEK_LABELS[slot.dayOfWeek].label.slice(0, 2).toUpperCase();
            const numeral = isRest ? 'R' : String(slot.splitDay).padStart(2, '0');
            // Inversion palette: the plate is the text color, the
            // content is the board — one swap, both modes.
            const plateBg = isSelected ? colors.text : isRest ? colors.glass.inputBackground : colors.card;
            const markColor = isSelected ? colors.background : colors.textMuted;
            const numeralColor = isSelected
              ? colors.background
              : isRest
                ? colors.textMuted
                : isToday
                  ? colors.brandText
                  : colors.text;
            return (
              <Pressable
                key={slot.isoDate}
                onPress={() => setSelectedIsoDate(slot.isoDate)}
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${dowLabel}, ${isRest ? 'Rest' : `Day ${slot.splitDay}`}`}
                style={({ pressed }) => [
                  styles.dayTile,
                  { backgroundColor: plateBg, borderRadius: theme.shapes.tile },
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`day-tile-${slot.isoDate}`}
              >
                <Text style={[styles.dayDow, { color: markColor }]}>{dowLabel}</Text>
                <Text style={[styles.dayNumeral, { color: numeralColor }]}>
                  {numeral}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Archetype + window — the instrument's second row. Both
          controls ride the standard segmented grammar (the chromeless
          variant left the unselected options reading as bare labels,
          not tappables — the sight amendment unifies the affordance
          voice with settings' measures). The description sentence is
          DELETED (the upending pass): it explained what the segments,
          the AM/PM measure, and the preview register already say —
          and its 26px was the difference between GO inside and
          outside the SE fold (the 490px law pays by deletion, not by
          squeeze — the sight amendment's precedent). */}
      <View style={styles.block}>
        {isEditionLive ? (
          <SegmentedControl<string>
            variant="selection"
            segments={SPLIT_SEGMENTS}
            value={splitChoice}
            onChange={setSplitChoice}
            accessibilityLabel="Split archetype"
            testID="split-archetype"
          />
        ) : (
          // THE RUNNING ROW — read-only: this program was made live in
          // THE PROGRAM (or the Lab); the selector states it and points
          // there. Furniture caps + ledger line, never a tappable.
          <View
            style={styles.runningRow}
            testID="split-selection-running"
            accessibilityLabel={`Running ${liveProgramLabel(liveProgram)} — change it in THE PROGRAM`}
          >
            <Text style={styles.runningWord}>RUNNING</Text>
            <Text
              style={[styles.runningLabel, { color: colors.textMuted }]}
              numberOfLines={1}
            >
              {`${liveProgramLabel(liveProgram)} — change in THE PROGRAM`}
            </Text>
          </View>
        )}
        {isTwoWindow ? (
          <View style={styles.sessionRow}>
            <SegmentedControl<string>
              variant="selection"
              segments={[
                { value: 'am', label: 'AM' },
                { value: 'pm', label: 'PM' },
              ]}
              value={sessionChoice}
              onChange={setSessionChoice}
              accessibilityLabel="Session window"
              testID="split-session"
            />
          </View>
        ) : null}
      </View>

      {/* THE PLAN — the preview as ruled rows under the 2px rule:
          name · air · prefill × rep range. The same composition as
          home's prescription: one language, stated twice where the
          pick needs its feedback. */}
      <View style={styles.block}>
        {previewSlots.length === 0 ? (
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>
            No exercises planned for this day — start anyway and add your own
            from the library.
          </Text>
        ) : (
          <View style={[styles.previewRegister, { borderTopColor: colors.text }]} testID="funnel-preview-panel">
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
                <View key={slot.exercise + i} testID={`funnel-row-${i}`}>
                  <RegisterLine
                    label={name}
                    figure={rx.figure}
                    figureTone={rx.figureMuted ? 'muted' : 'ink'}
                    accessibilityLabel={a11y}
                    figureTestID={`funnel-figure-${i}`}
                  />
                  {rx.pickerMeta ? (
                    <Text
                      style={[styles.stationMeta, { color: colors.textMuted }]}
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

      <View style={styles.block}>
        <MobileActionFooter>
          {isSessionActive ? (
            <MobilePrimaryButton
              onPress={replaceWithWorkoutDetail}
              testID="split-selection-start-session"
            >
              RESUME SESSION
            </MobilePrimaryButton>
          ) : (
            <MobilePrimaryButton
              onPress={handleStart}
              testID="split-selection-start-session"
            >
              GO
            </MobilePrimaryButton>
          )}
        </MobileActionFooter>
      </View>
    </BoardShell>
  );
}

const styles = StyleSheet.create({
  bodyContent: { paddingHorizontal: PAGE_GUTTER, paddingTop: 4, paddingBottom: 40 },
  block: {
    ...INTERVAL.block,
  },
  // The preview register — hairline-ruled (quieter than home's 2px:
  // here the tile measure is the second voice, the preview is the
  // third).
  previewRegister: {
    // Home's day-register grammar: the plan register wears the
    // screen's 2px espresso rule (one language, stated twice).
    borderTopWidth: 2,
    paddingTop: 4,
  },
  dayRow: {
    flexDirection: 'row',
    gap: 6,
  },
  dayTile: {
    flex: 1,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    gap: 3,
  },
  dayDow: {
    ...theme.typography.mobileEyebrow,
  },
  dayNumeral: {
    ...theme.typography.mobileFigure,
    fontWeight: '700',
  },
  sessionRow: {
    marginTop: 8,
  },
  // The RUNNING row — the non-edition program states itself; no
  // affordance, one hairline of air before the AM/PM row would sit.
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
    ...theme.typography.mobileLedger,
    flex: 1,
  },
  emptyText: { ...theme.typography.mobileMeta, marginTop: 4 },
  stationMeta: {
    ...theme.typography.mobileLedger,
    marginTop: -6,
    paddingBottom: 4,
  },
});
