// app/split-lab.tsx
//
// THE SPLIT LAB — THE TIMETABLE's constraint-driven program generator
// (services/splitGenerator.ts + shared/exercises/splitRules.ts), built
// in the Program page's own card and chapter grammar:
//
//   /split-lab                 THE OVERVIEW (`split-lab-overview`) —
//                              hero statement (40/700, wrapping) over
//                              the seed fact line, followed by one card
//                              per generator program type under a 2px
//                              ink rule: 22/700 wrapping title with
//                              "Live" in brandText when running and a
//                              chevron, 40/700 tabular sessions figure
//                              beside "sessions a week", wrapping
//                              14/500 secondary-ink side facts, plain-
//                              label day strip ("Day 1"), and 8px ink
//                              balance bars with wrapping muscle names.
//                              Closed by the Reroll plate. Tap → days.
//   /split-lab?program=…       THE DAYS (`split-lab-days`) — "Rotation ·
//                              Seed {n}", wrapping 40/700 title with
//                              Edit Mode toggle, secondary-ink fact
//                              line, and "Make live". Each day opens
//                              with a 2px ink rule, "Day {n}" in the
//                              label style beside the 22/700 wrapping
//                              day title and lift count, Morning and
//                              Evening labels for two-window shapes,
//                              and 56px hairline-ruled rows (wrapping
//                              name, right-aligned mobileFigure
//                              prescription). Closed by Vs the program
//                              (hairline-ruled diverging delta rows),
//                              Restore to defaults, and Reroll.
//
// Reroll picks a new seed; the same seed rebuilds the same boards
// (deterministic — the live program persists by seed, never as stored
// rows). Make live adopts the board you're reading as the live
// program — the preference store holds {program, seed, edition} and
// every surface rebuilds it from that identity.

import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { ChevronRight } from '@tamagui/lucide-icons-2';
import { useLocalSearchParams } from 'expo-router';
import { MobilePrimaryButton } from '../components/MobilePremium';
import {
  AddExerciseRow,
  AddExerciseSheet,
  BoardShell,
  EditToggleGlyph,
  InkRail,
  RemoveSlotGlyph,
  RestoreSlotGlyph,
  RxEditSheet,
  SetupGlyph,
  SetupPinSheet,
  SwapGlyph,
  type SlotBench,
} from '../components/composed';
import { navigateToExerciseDetail, navigateToSplitLab, safeGoBack } from '../navigation';
import { useAppTheme, useToast } from '../context';
import { useHydrated, useSessionHistory } from '../hooks';
import { useSplitPreferenceStore, useProgramOverrideStore } from '../stores';
import {
  generateProgram,
  isSameLiveProgram,
  nameForSlug,
  authoredBaselineFor,
  muscleShareDeltas,
  resolveLiveSlots,
  liveSlotKey,
  authoredSlotAt,
  authoredSlotCount,
  nextAddedPosition,
  programOverridePrefix,
  deriveSetupList,
  derivePlanMuscleShare,
  GENERATED_PROGRAM_LABELS,
} from '../services';
import type { LiveProgram } from '../shared/types';
import { INTERVAL, PAGE_GUTTER, PRESS_DIP, theme } from '../constants';
import { joinFacts } from '../utils';
import {
  MUSCLE_DISPLAY_NAMES,
  type MuscleSlug,
  type ProgramType,
  type ResolvedSlot,
} from '../shared/exercises';

/** The card list — the generator program types, in the owner's order.
 *  Titles are GENERATED_PROGRAM_LABELS (services — one truth). */
const PROGRAM_CARDS: ReadonlyArray<{
  program: ProgramType;
  /** The days view's statement. */
  short: string;
  /** Sessions per day (only HF Full Body trains twice). */
  sessionsPerDay: 1 | 2;
}> = [
  { program: 'fullBodyOneADay', short: 'Full Body', sessionsPerDay: 1 },
  { program: 'fullBodyHighFrequency', short: 'HF Full Body', sessionsPerDay: 2 },
  { program: 'pushPullLegs', short: 'Push/Pull/Leg', sessionsPerDay: 1 },
  { program: 'upperLower', short: 'Upper/Lower', sessionsPerDay: 1 },
  { program: 'broSplit', short: 'Bro Split', sessionsPerDay: 1 },
  { program: 'fullyEqual', short: 'Fully Equal', sessionsPerDay: 1 },
  { program: 'anythingGoes', short: 'Anything Goes', sessionsPerDay: 1 },
];

const CARD_BY_PROGRAM = new Map(PROGRAM_CARDS.map((c) => [c.program, c]));

function rxLabel(sets: [number, number], reps: [number, number]): string {
  const s = sets[1] > 0 ? sets[1] : sets[0];
  return `${s} × ${reps[0]}–${reps[1]}`;
}

function dayStripLabel(days: ReadonlyArray<{ day: number }>, windowCount: number): string {
  return joinFacts(days.map((d) => `Day ${d.day} ${'\u2588'.repeat(windowCount)}`));
}

const newSeed = (): number => 1000 + Math.floor(Math.random() * 9000);

const isProgram = (v: string | undefined): v is ProgramType =>
  PROGRAM_CARDS.some((c) => c.program === v);

export default function SplitLabScreen() {
  const { colors } = useAppTheme();
  const { showToast } = useToast();
  const [seed, setSeed] = useState<number>(4271);
  const hydrated = useHydrated();
  const rawParams = useLocalSearchParams<{
    program?: string;
    seed?: string;
  }>();
  const program = hydrated ? rawParams.program : undefined;
  const seedParam = hydrated ? rawParams.seed : undefined;
  const preferredShape = useSplitPreferenceStore((s) => s.splitType);
  const liveProgram = useSplitPreferenceStore((s) => s.liveProgram);
  const setLiveProgram = useSplitPreferenceStore((s) => s.setLiveProgram);
  const overrides = useProgramOverrideStore((s) => s.overrides);
  const setOverride = useProgramOverrideStore((s) => s.setOverride);
  const clearOverride = useProgramOverrideStore((s) => s.clearOverride);
  const historyQuery = useSessionHistory();
  const history = historyQuery.data ?? [];

  // ── EDIT MODE — the pencil opens the board's bench (the program
  // days' own grammar); the sheets capture their slot at open time.
  const [editing, setEditing] = useState(false);
  const [bench, setBench] = useState<SlotBench | null>(null);
  const [addFor, setAddFor] = useState<{ day: number; window: 'am' | 'pm' } | null>(null);

  // A seed ARRIVING ON THE ROUTE (the program page's generated-live
  // card taps through) takes over the dial — the URL is the lab's
  // state, the reroll rewrites it.
  React.useEffect(() => {
    const n = Number(seedParam);
    if (Number.isFinite(n) && n > 0 && n !== seed) setSeed(n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedParam]);

  // All boards are pure functions of the seed — the overview
  // previews them; the days view reads one.
  const boards = useMemo(() => {
    const map = {} as Record<ProgramType, ReturnType<typeof generateProgram>>;
    for (const { program: p } of PROGRAM_CARDS) {
      map[p] = generateProgram({ seed, program: p });
    }
    return map;
  }, [seed]);

  /** Muscle share rows — wrapping muscle name in mobileMeta, 8px ink
   * bar scaled to the leading muscle, right-aligned percentage. */
  const renderShareRows = (
    rows: ReadonlyArray<{ muscle: MuscleSlug; share: number }>,
    lead: number,
  ) =>
    rows.map((row) => {
      const pct = Math.max(4, Math.round((row.share / (lead || 1)) * 100));
      return (
        <View key={row.muscle} style={styles.shareRow}>
          <Text style={[styles.shareLabel, { color: colors.textSecondary }]}>
            {MUSCLE_DISPLAY_NAMES[row.muscle]}
          </Text>
          <View
            style={[
              styles.shareBarTrack,
              { backgroundColor: colors.mobilePremium.railTrack },
            ]}
          >
            <View
              style={[
                styles.shareBarFill,
                {
                  backgroundColor: colors.text,
                  width: `${pct}%`,
                },
              ]}
            />
          </View>
          <Text
            style={[styles.sharePct, { color: colors.textMuted }]}
            numberOfLines={1}
          >
            {`${row.share}%`}
          </Text>
        </View>
      );
    });

  const rerollVerb = (
    <MobilePrimaryButton onPress={() => setSeed(newSeed())} testID="split-lab-reroll">
      Reroll
    </MobilePrimaryButton>
  );

  // ── THE OVERVIEW — one card per program type ────────────────────────
  if (!isProgram(program)) {
    return (
      <BoardShell
        surface="analytics"
        onBack={safeGoBack}
        testID="split-lab-overview"
        contentContainerStyle={styles.bodyContent}
      >
        <Text style={[styles.pageWhisper, { color: colors.textMuted }]}>Split Lab</Text>
        <Text style={[styles.statement, { color: colors.text }]}>
          Alternatives, by construction.
        </Text>
        <Text style={[styles.dayFact, { color: colors.textSecondary }]}>
          {joinFacts([`Seed ${seed}`, 'Reroll until it fits, then make it live'])}
        </Text>

        {PROGRAM_CARDS.map(({ program: which, sessionsPerDay }, i) => {
          const board = boards[which];
          const isLive =
            liveProgram.kind === 'generated' &&
            liveProgram.program === which &&
            liveProgram.seed === seed;
          const slots = board.days.flatMap((d) => [...d.am, ...d.pm]);
          const sessions = board.days.length * sessionsPerDay;
          const rows = derivePlanMuscleShare(slots, 4);
          const lead = rows[0]?.share ?? 1;
          const strip = dayStripLabel(board.days, sessionsPerDay);
          return (
            <Pressable
              key={which}
              onPress={() => navigateToSplitLab(which)}
              accessibilityRole="button"
              accessibilityLabel={`${GENERATED_PROGRAM_LABELS[which]} generated program — ${slots.length} lifts, ${sessions} sessions a week. View the days`}
              style={({ pressed }) => [
                styles.card,
                { borderTopColor: colors.text },
                i === 0 ? styles.cardFirst : styles.cardNotFirst,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID={`split-lab-card-${which}`}
            >
              <View style={styles.cardHead}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  {GENERATED_PROGRAM_LABELS[which]}
                </Text>
                {isLive ? (
                  <Text style={[styles.liveWord, { color: colors.brandText }]}>Live</Text>
                ) : null}
                <ChevronRight size={20} color={colors.textMuted} />
              </View>
              <View style={styles.cardFigureRow}>
                <Text
                  style={[styles.cardBigFigure, { color: colors.text }]}
                  accessibilityLabel={`${sessions} sessions per week`}
                  numberOfLines={1}
                >
                  {String(sessions)}
                </Text>
                <Text style={[styles.cardBigUnit, { color: colors.textSecondary }]}>
                  sessions a week
                </Text>
                <Text style={[styles.cardSideFacts, { color: colors.textSecondary }]}>
                  {joinFacts([`${board.days.length} days`, `${slots.length} lifts`])}
                </Text>
              </View>
              <Text style={[styles.cardStrip, { color: colors.textSecondary }]}>
                {strip}
              </Text>
              {rows.length > 0 ? (
                <View style={styles.cardShare}>
                  {renderShareRows(rows, lead)}
                </View>
              ) : null}
            </Pressable>
          );
        })}

        <View style={styles.verbBlock}>{rerollVerb}</View>
      </BoardShell>
    );
  }

  // ── THE DAYS — the generated rotation ───────────────────────────────
  const card = CARD_BY_PROGRAM.get(program)!;
  const board = boards[program];
  const isTwoADay = program === 'fullBodyHighFrequency';
  // THE BOARD'S IDENTITY — {program, seed, edition} is everything the
  // resolver needs to rebuild this exact rotation anywhere.
  const boardIdentity: LiveProgram = {
    kind: 'generated',
    program,
    seed,
    edition: board.edition,
  };
  const isLive = isSameLiveProgram(boardIdentity, liveProgram);
  const genSlots = board.days.flatMap((d) => [...d.am, ...d.pm]);
  // The comparison baseline: the archetype's own authored starter when
  // one exists (PPL / Upper-Lower / Bro), the same-shape full-body
  // edition otherwise, the shape you actually run for Anything Goes.
  const { rows: deltaRows, maxAbsDelta } = useMemo(
    () => muscleShareDeltas(genSlots, authoredBaselineFor(program, preferredShape ?? 'twoADay')),
    [genSlots, program, preferredShape],
  );
  const passing = board.rules.filter((r) => r.ok).length;

  // ── THE EDIT HELPERS — the program days' own slot grammar, keyed to
  // this board's identity (program AND seed). Vs the program below
  // stays the generator's pure verdict; only the day list and the
  // figures read the edited board.
  const openBench = (
    mode: 'swap' | 'rx' | 'setup',
    window: 'am' | 'pm',
    slot: ResolvedSlot,
    day: number,
  ) => {
    const pos = slot.position ?? 0;
    const key = liveSlotKey(boardIdentity, day, window, pos);
    const def = authoredSlotAt(boardIdentity, day, window, pos, board.edition);
    setBench({
      mode,
      key,
      currentSlug: slot.exercise,
      currentName: nameForSlug(slot.exercise),
      sets: slot.sets,
      reps: slot.reps,
      setupLabel: slot.setupLabel ?? null,
      defaultSlug: def?.exercise ?? '',
      defaultName: def ? nameForSlug(def.exercise) : '',
      defaultSets: def?.sets ?? slot.sets,
      defaultReps: def?.reps ?? slot.reps,
      defaultSetupLabel: def && def.exercise === slot.exercise ? (def.setupLabel ?? null) : null,
      isSetupPinned: overrides[key]?.setupLabel !== undefined,
      isEdited: key in overrides,
    });
  };

  const slotRow = (window: 'am' | 'pm', slot: ResolvedSlot, day: number) => {
    const key = liveSlotKey(boardIdentity, day, window, slot.position ?? 0);
    const name = nameForSlug(slot.exercise);
    const isEdited = key in overrides;
    const rx = rxLabel(slot.sets, slot.reps);
    return (
      <View key={key} style={[styles.slotRow, { borderBottomColor: colors.border }]}>
        <Pressable
          onPress={() => navigateToExerciseDetail(slot.exercise)}
          accessibilityRole="button"
          accessibilityLabel={`${name} — view details`}
          style={({ pressed }) => [styles.slotNameHold, pressed ? { opacity: PRESS_DIP } : null]}
          testID={`split-lab-slot-${slot.exercise}`}
        >
          <Text style={[styles.slotName, { color: colors.text }]}>
            {name}
          </Text>
          {slot.setupLabel ? (
            <Text style={[styles.slotTags, { color: colors.textSecondary }]}>
              {slot.setupLabel}
            </Text>
          ) : null}
        </Pressable>
        {editing ? (
          <View style={styles.slotControls}>
            <SwapGlyph onPress={() => openBench('swap', window, slot, day)} label={name} />
            <SetupGlyph
              onPress={() => openBench('setup', window, slot, day)}
              label={name}
              active={overrides[key]?.setupLabel !== undefined}
              testID={`split-lab-slot-setup-${key}`}
            />
            <RemoveSlotGlyph
              name={name}
              onRemove={() => {
                setOverride(key, { removed: true });
                showToast('success', `${name} removed`);
              }}
              testID={`split-lab-slot-remove-${key}`}
            />
          </View>
        ) : null}
        {editing ? (
          <Pressable
            onPress={() => openBench('rx', window, slot, day)}
            accessibilityRole="button"
            accessibilityLabel={`Change the prescription for ${name}, currently ${rx}`}
            style={({ pressed }) => [styles.slotRxHold, pressed ? { opacity: PRESS_DIP } : null]}
            testID={`split-lab-slot-rx-${key}`}
          >
            <Text
              style={[styles.slotRx, { color: isEdited ? colors.brandText : colors.text }]}
              numberOfLines={1}
            >
              {rx}
            </Text>
          </Pressable>
        ) : (
          <Text
            style={[styles.slotRx, { color: isEdited ? colors.brandText : colors.text }]}
            numberOfLines={1}
          >
            {rx}
          </Text>
        )}
      </View>
    );
  };

  const ghostRow = (key: string, name: string) => (
    <View key={`ghost:${key}`} style={[styles.slotRow, { borderBottomColor: colors.border }]}>
      <View style={styles.slotNameHold}>
        <Text style={[styles.slotName, styles.slotGhost, { color: colors.textMuted }]}>
          {name}
        </Text>
      </View>
      <View style={styles.slotControls}>
        <RestoreSlotGlyph
          name={name}
          onRestore={() => {
            clearOverride(key);
            showToast('success', `${name} — back in`);
          }}
          testID={`split-lab-slot-restore-${key}`}
        />
      </View>
      <Text style={[styles.slotRx, { color: colors.textMuted }]} numberOfLines={1}>
        {'\u2014'}
      </Text>
    </View>
  );

  /** One window's rows: ghosts (edit mode only), the resolved slots,
   * and — in edit mode — the + Add exercise line. */
  const windowRows = (day: number, window: 'am' | 'pm') => {
    const rows: React.ReactNode[] = [];
    if (editing) {
      const count = authoredSlotCount(boardIdentity, day, window, board.edition);
      for (let pos = 1; pos <= count; pos++) {
        const key = liveSlotKey(boardIdentity, day, window, pos);
        if (overrides[key]?.removed) {
          const def = authoredSlotAt(boardIdentity, day, window, pos, board.edition);
          rows.push(ghostRow(key, def ? nameForSlug(def.exercise) : key));
        }
      }
    }
    for (const slot of resolveLiveSlots(boardIdentity, day, window, overrides, board.edition)) {
      rows.push(slotRow(window, slot, day));
    }
    if (editing) {
      rows.push(
        <AddExerciseRow
          key={`add:${day}:${window}`}
          onPress={() => setAddFor({ day, window })}
          testID="split-lab-slot-add"
        />,
      );
    }
    return rows;
  };

  // The resolved day list — the figures say what actually runs.
  const labWindows = (isTwoADay ? ['am', 'pm'] : ['am']) as ('am' | 'pm')[];
  const resolvedLifts = board.days.reduce(
    (n, d) =>
      n +
      labWindows.reduce(
        (m, w) => m + resolveLiveSlots(boardIdentity, d.day, w, overrides, board.edition).length,
        0,
      ),
    0,
  );
  // The program-scoped Restore to defaults verb (seed-distinct prefix).
  const restoreKeys = Object.keys(overrides).filter((k) =>
    k.startsWith(programOverridePrefix(boardIdentity)),
  );

  return (
    <BoardShell
      surface="analytics"
      onBack={safeGoBack}
      testID="split-lab-days"
      contentContainerStyle={styles.bodyContent}
    >
      <View style={styles.dayFirst}>
        <Text style={[styles.pageWhisper, { color: colors.textMuted }]}>
          {joinFacts(['Rotation', `Seed ${seed}`])}
        </Text>
        <View style={styles.statementRow}>
          <Text style={[styles.statement, styles.statementFlex, { color: colors.text }]}>
            {card.short}
          </Text>
          {isLive ? (
            <Text style={[styles.liveWord, { color: colors.brandText }]}>Live</Text>
          ) : null}
          <View style={styles.headTools}>
            <EditToggleGlyph
              editing={editing}
              onPress={() => setEditing(!editing)}
              testID="split-lab-edit-toggle"
            />
          </View>
        </View>
        <Text style={[styles.dayFact, { color: colors.textSecondary }]}>
          {joinFacts([
            `${board.days.length} days`,
            `${resolvedLifts} lifts`,
            `${board.days.length * card.sessionsPerDay} sessions a week`,
            'generated',
          ])}
        </Text>
        {!isLive ? (
          <View style={styles.makeLiveHold}>
            <MobilePrimaryButton
              onPress={() => {
                setLiveProgram(boardIdentity);
                showToast('success', `${card.short} is live`);
              }}
              testID="split-lab-make-live"
            >
              Make live
            </MobilePrimaryButton>
          </View>
        ) : null}
      </View>

      {/* Every day a chapter under a 2px ink rule: Day {n} in label
          style + 22/700 wrapping title + lift count, followed by
          Morning and Evening tables (or a single unlabelled table). */}
      {board.days.map((day) => (
        <View
          key={day.day}
          style={[styles.dayChapter, { borderTopColor: colors.text }]}
        >
          <View style={styles.dayHeadRow}>
            <Text style={[styles.dayChapterLabel, { color: colors.textMuted }]}>
              {`Day ${day.day}`}
            </Text>
            <Text style={[styles.dayTitle, { color: colors.text }]}>
              {day.title}
            </Text>
            <Text
              style={[styles.dayHeadFigure, { color: colors.textMuted }]}
              numberOfLines={1}
            >
              {`${labWindows.reduce(
                (m, w) =>
                  m + resolveLiveSlots(boardIdentity, day.day, w, overrides, board.edition).length,
                0,
              )} lifts`}
            </Text>
          </View>
          {labWindows.map((window, wi) => (
            <View key={window} style={styles.windowBlock}>
              {isTwoADay ? (
                <Text
                  style={[
                    styles.windowLabel,
                    wi > 0 ? styles.windowLabelNotFirst : null,
                    { color: colors.textMuted },
                  ]}
                >
                  {window === 'am' ? 'Morning' : 'Evening'}
                </Text>
              ) : null}
              {windowRows(day.day, window)}
            </View>
          ))}
        </View>
      ))}

      {/* VS THE PROGRAM — 2px-rule closer with hairline-ruled diverging
          delta rows: left of the axis works the muscle less than the
          authored program, right more; the figure carries signed points. */}
      <View style={[styles.deltaBlock, { borderTopColor: colors.text }]} testID="split-lab-delta">
        <Text style={[styles.shareHeading, { color: colors.textMuted }]}>Vs the program</Text>
        <Text style={[styles.deltaFact, { color: colors.textSecondary }]}>
          {joinFacts([
            'Share of weekly set volume',
            board.ok
              ? `${passing}/${board.rules.length} laws pass`
              : `${board.rules.length - passing} law${board.rules.length - passing === 1 ? '' : 's'} fail`,
          ])}
        </Text>
        {deltaRows.map((row) => {
          const pct =
            maxAbsDelta === 0 || row.delta === 0
              ? 0
              : Math.max(4, Math.round((Math.abs(row.delta) / maxAbsDelta) * 100));
          return (
            <View
              key={row.muscle}
              style={[styles.deltaRow, { borderBottomColor: colors.border }]}
            >
              <Text style={[styles.shareLabel, { color: colors.textSecondary }]}>
                {MUSCLE_DISPLAY_NAMES[row.muscle as MuscleSlug] ?? row.muscle}
              </Text>
              <View style={styles.deltaBarZone}>
                <View style={styles.deltaNeg}>
                  {row.delta < 0 ? (
                    <View
                      style={[
                        styles.deltaBarFill,
                        { backgroundColor: colors.textMuted, width: `${pct}%` },
                      ]}
                    />
                  ) : null}
                </View>
                <View style={[styles.deltaAxis, { backgroundColor: colors.border }]} />
                <View style={styles.deltaPos}>
                  {row.delta > 0 ? (
                    <View
                      style={[
                        styles.deltaBarFill,
                        { backgroundColor: colors.text, width: `${pct}%` },
                      ]}
                    />
                  ) : null}
                </View>
              </View>
              <Text
                style={[
                  styles.deltaFigure,
                  { color: row.delta === 0 ? colors.textMuted : colors.text },
                ]}
                numberOfLines={1}
              >
                {row.delta === 0 ? '0' : `${row.delta > 0 ? '+' : '−'}${Math.abs(row.delta).toFixed(1)}`}
              </Text>
            </View>
          );
        })}
      </View>

      {restoreKeys.length > 0 ? (
        <View style={styles.restoreHold}>
          <MobilePrimaryButton
            variant="ghost"
            onPress={() => {
              restoreKeys.forEach(clearOverride);
              setEditing(false);
              showToast('success', `${card.short} · seed ${seed} — back to the generated board`);
            }}
            testID="split-lab-restore-defaults"
          >
            {`Restore to defaults (${restoreKeys.length})`}
          </MobilePrimaryButton>
        </View>
      ) : null}

      {/* The edit sheets — the same bench the program days open; the
          capture carries this board's identity. */}
      {bench ? (() => {
        const b = bench;
        const defaultRow =
          b.defaultSlug && (b.defaultSlug !== b.currentSlug || b.isEdited)
            ? { slug: b.defaultSlug, name: b.defaultName }
            : null;
        return b.mode === 'swap' ? (
          <InkRail
            currentSlug={b.currentSlug}
            programmed={defaultRow}
            open
            onOpenChange={(next) => {
              if (!next) setBench(null);
            }}
            onRestore={() => {
              clearOverride(b.key);
              setBench(null);
              showToast('success', `${b.defaultName} — back to the default`);
            }}
            onSwap={(next) => {
              setOverride(b.key, { slug: next.exerciseSlug, name: next.exerciseName });
              setBench(null);
              showToast('success', next.exerciseName);
            }}
            testID="split-lab-swap-picker"
          />
        ) : b.mode === 'setup' ? (
          <SetupPinSheet
            open
            onOpenChange={(next) => {
              if (!next) setBench(null);
            }}
            exerciseName={b.currentName}
            currentSetupLabel={b.setupLabel}
            defaultSetupLabel={b.defaultSetupLabel}
            isPinned={b.isSetupPinned}
            historySetups={deriveSetupList(history, b.currentName)}
            onPin={(setupLabel) => {
              setOverride(b.key, { setupLabel });
              showToast('success', `${b.currentName} — ${setupLabel ?? 'Plain setup'}`);
            }}
            onClearPin={() => {
              setOverride(b.key, { setupLabel: undefined });
              showToast('success', `${b.currentName} — using program setup`);
            }}
            testID="split-lab-setup-pin"
          />
        ) : (
          <RxEditSheet
            open
            onOpenChange={(next) => {
              if (!next) setBench(null);
            }}
            exerciseName={b.currentName}
            sets={b.sets}
            reps={b.reps}
            defaultSets={b.defaultSets}
            defaultReps={b.defaultReps}
            isEdited={b.isEdited}
            onSave={(sets, reps) => {
              setOverride(b.key, { sets, reps });
              showToast('success', `${b.currentName} — now ${rxLabel(sets, reps)}`);
            }}
            onRestoreDefault={() => {
              clearOverride(b.key);
              showToast('success', `${b.defaultName} — back to the default`);
            }}
            testID="split-lab-rx-editor"
          />
        );
      })() : null}
      {addFor ? (() => {
        const resolved = resolveLiveSlots(
          boardIdentity,
          addFor.day,
          addFor.window,
          overrides,
          board.edition,
        );
        return (
          <AddExerciseSheet
            open
            onOpenChange={(next) => {
              if (!next) setAddFor(null);
            }}
            excludeSlugs={new Set(resolved.map((s) => s.exercise))}
            onPick={(slug, name) => {
              const pos = nextAddedPosition(
                boardIdentity,
                addFor.day,
                addFor.window,
                overrides,
                board.edition,
              );
              setOverride(
                liveSlotKey(boardIdentity, addFor.day, addFor.window, pos),
                { slug, name, removed: false, sets: undefined, reps: undefined },
              );
              showToast('success', `${name} added`);
            }}
            testID="split-lab-add-picker"
          />
        );
      })() : null}

      <View style={styles.verbBlock}>{rerollVerb}</View>
    </BoardShell>
  );
}

const styles = StyleSheet.create({
  bodyContent: {
    paddingHorizontal: PAGE_GUTTER,
    paddingTop: 4,
    paddingBottom: 80,
  },
  dayFirst: {
    ...INTERVAL.blockFirst,
  },
  dayChapter: {
    ...INTERVAL.block,
    borderTopWidth: 2,
    paddingTop: 12,
  },
  pageWhisper: {
    ...theme.typography.mobileEyebrow,
    marginBottom: 6,
  },
  statement: {
    ...theme.typography.mobileHero,
    textWrap: 'balance',
  } as unknown as TextStyle,
  statementFlex: {
    flex: 1,
    minWidth: 0,
  },
  statementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dayFact: {
    ...theme.typography.mobileBody,
    marginTop: 8,
  },
  makeLiveHold: {
    marginTop: 16,
  },
  restoreHold: {
    marginTop: 20,
  },
  // ── CARDS — Program page grammar: 2px ink top rule, wrapping 22/700
  // title, 40/700 figure, plain-label strip and 8px ink balance bars.
  card: {
    borderTopWidth: 2,
    paddingTop: 12,
    paddingBottom: 8,
  },
  cardFirst: {
    marginTop: 20,
  },
  cardNotFirst: {
    marginTop: 24,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardTitle: {
    ...theme.typography.mobileSubtitle,
    flex: 1,
    minWidth: 0,
  },
  liveWord: {
    ...theme.typography.mobileEyebrow,
    flexShrink: 0,
  },
  cardFigureRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 10,
  },
  cardBigFigure: {
    ...theme.typography.mobileHero,
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  cardBigUnit: {
    ...theme.typography.mobileMeta,
    flexShrink: 0,
  },
  cardSideFacts: {
    ...theme.typography.mobileMeta,
    marginLeft: 'auto',
    textAlign: 'right',
    flexShrink: 1,
  },
  cardStrip: {
    ...theme.typography.mobileMeta,
    marginTop: 8,
  },
  cardShare: {
    marginTop: 12,
    gap: 6,
  },
  // ── SHARE ROWS (overview cards + delta labels) ──────────────────────
  shareHeading: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 24,
    paddingVertical: 2,
  },
  shareLabel: {
    ...theme.typography.mobileMeta,
    width: 112,
    flexShrink: 0,
  },
  shareBarTrack: {
    flex: 1,
    height: 8,
  },
  shareBarFill: {
    height: 8,
  },
  sharePct: {
    ...theme.typography.mobileMeta,
    minWidth: 36,
    textAlign: 'right',
    flexShrink: 0,
  },
  // ── DAY CHAPTERS — Day {n} + 22/700 title + lift count, Morning &
  // Evening tables with 56px hairline-ruled rows.
  dayHeadRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
    marginBottom: 8,
  },
  dayChapterLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    flexShrink: 0,
  },
  dayTitle: {
    ...theme.typography.mobileSubtitle,
    flex: 1,
    minWidth: 0,
  },
  dayHeadFigure: {
    ...theme.typography.mobileFigure,
    flexShrink: 0,
  },
  windowBlock: {
    marginTop: 4,
  },
  windowLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginTop: 8,
    marginBottom: 4,
  },
  windowLabelNotFirst: {
    marginTop: 16,
  },
  // ── SLOT ROWS — 56px tall, hairline bottom, wrapping name, 44×44
  // edit controls before the right-aligned mobileFigure prescription.
  slotRow: {
    minHeight: 56,
    paddingVertical: 8,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  slotNameHold: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    justifyContent: 'center',
  },
  slotName: {
    ...theme.typography.mobileItemTitle,
  },
  slotTags: {
    ...theme.typography.mobileMeta,
    marginTop: 2,
  },
  slotControls: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  headTools: {
    marginLeft: 'auto',
    flexShrink: 0,
  },
  slotGhost: {
    textDecorationLine: 'line-through',
  },
  slotRxHold: {
    minHeight: 44,
    minWidth: 44,
    justifyContent: 'center',
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  slotRx: {
    ...theme.typography.mobileFigure,
    textAlign: 'right',
    flexShrink: 0,
  },
  // ── VS THE PROGRAM — 2px-rule closer with hairline-ruled delta rows ─
  deltaBlock: {
    marginTop: 32,
    borderTopWidth: 2,
    paddingTop: 12,
  },
  deltaFact: {
    ...theme.typography.mobileMeta,
    marginBottom: 8,
  },
  deltaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 40,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  deltaBarZone: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  deltaNeg: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  deltaPos: {
    flex: 1,
    flexDirection: 'row',
  },
  deltaAxis: {
    width: 1,
    height: 16,
    marginHorizontal: 4,
  },
  deltaBarFill: {
    height: 8,
  },
  deltaFigure: {
    ...theme.typography.mobileFigure,
    minWidth: 48,
    textAlign: 'right',
    flexShrink: 0,
  },
  verbBlock: {
    marginTop: 24,
  },
});
