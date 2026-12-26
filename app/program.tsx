// app/program.tsx
//
// THE PROGRAM — THE TIMETABLE's program browser and editor (owner-
// sanctioned 2026-12-12), two surfaces behind one route:
//
//   /program                THE OVERVIEW (`program-overview`) — "Program ·
//                           Version 1" above the live program's own
//                           statement (40/700, wrapping). Each edition
//                           (and any live Split Lab board) reads as a
//                           card under a 2px ink rule: 22/700 wrapping
//                           title with "Live" in brandText at its right
//                           when running, the 40/700 tabular sessions
//                           figure beside "sessions a week", wrapping
//                           14/500 secondary-ink side facts and plain-
//                           label day strip, and 8px ink balance bars
//                           with wrapping muscle names. Closed by the
//                           "Other splits" link. Tap a card → the days.
//   /program?view=other     OTHER SPLITS (`program-other-splits`) — the
//                           authored starter cards in the same card
//                           grammar, closed by the Split Lab link.
//   /program?edition=…      THE DAYS (`program-days`) — title at 40/700
//                           with a wrapping 17/500 secondary-ink fact
//                           line, Edit Mode toggle and "Make live".
//                           Every day is an equal chapter opening with a
//                           2px ink rule: "DAY {n}" in the label style
//                           at the left, the day's title at 22/700
//                           (wrapping) beside it, and its lift count at
//                           the right in mobileFigure. Two-window shapes
//                           print "Morning" and "Evening" labels 4px
//                           above 56px hairline-ruled rows (wrapping
//                           name tapping through to the exercise, right-
//                           aligned mobileFigure prescription, brandText
//                           when overridden); single-window shapes print
//                           no window label. Edit Mode places 44×44 swap,
//                           setup, remove, restore and prescription
//                           controls before/on the prescription plus the
//                           add row; every edit lands as a standing
//                           override with one-tap restore. Closed by
//                           "Balance" and "Restore to defaults".
//   /program?program=…      THE STARTER DAYS (`program-starter-days`) —
//                           an authored starter's rotation in the same
//                           chapter grammar, with "Make live" and Edit
//                           Mode.

import React, { useState } from 'react';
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
import {
  navigateToExerciseDetail,
  navigateToOtherSplits,
  navigateToProgram,
  navigateToStarterProgram,
  navigateToSplitLab,
  safeGoBack,
} from '../navigation';
import { useAppTheme, useToast } from '../context';
import { useHydrated, useSessionHistory } from '../hooks';
import { useSplitPreferenceStore, useProgramOverrideStore } from '../stores';
import {
  resolveLiveSlots,
  liveSlotKey,
  authoredSlotAt,
  authoredSlotCount,
  nextAddedPosition,
  programOverridePrefix,
  derivePlanMuscleShare,
  deriveSetupList,
  generatedBoard,
  isSameLiveProgram,
  liveProgramLabel,
  liveRotationLength,
  STARTER_PROGRAM_LABELS,
  GENERATED_PROGRAM_LABELS,
} from '../services';
import {
  TWO_A_DAY_SPLITS,
  ONE_A_DAY_SPLITS,
  FEMALE_TWO_A_DAY_SPLITS,
  FEMALE_ONE_A_DAY_SPLITS,
  SYSTEM_EXERCISES_BY_SLUG,
  MUSCLE_DISPLAY_NAMES,
  getStarterDays,
  CURRENT_ERA,
  type MuscleSlug,
  type ProgramEdition,
  type ResolvedSlot,
  type SessionWindow,
  type StarterProgram,
} from '../shared/exercises';
import { INTERVAL, theme, PAGE_GUTTER, PRESS_DIP } from '../constants';
import { joinFacts } from '../utils';
import type { LiveProgram, PreferredSplit } from '../shared/types';

function rxLabel(sets: [number, number], reps: [number, number]): string {
  const s = sets[1] > 0 ? sets[1] : sets[0];
  return `${s} × ${reps[0]}–${reps[1]}`;
}

function versionLabel(era: string): string {
  return era.startsWith('V') || era.startsWith('v')
    ? `Version ${era.slice(1)}`
    : era;
}

function windowHeading(window: SessionWindow): string | null {
  if (window === 'am') return 'Morning';
  if (window === 'pm') return 'Evening';
  return null;
}

function dayStripLabel(days: ReadonlyArray<{ day: number }>, windowCount: number): string {
  return joinFacts(days.map((d) => `Day ${d.day} ${'\u2588'.repeat(windowCount)}`));
}

/** The overview's statement: the PAGE's answer, not one plan's —
 * the rotation is N days, offered two ways (the editions below). */
const splitsFor = (which: PreferredSplit, ed: string) =>
  ed === 'lower'
    ? which === 'oneADay' ? FEMALE_ONE_A_DAY_SPLITS : FEMALE_TWO_A_DAY_SPLITS
    : which === 'oneADay' ? ONE_A_DAY_SPLITS : TWO_A_DAY_SPLITS;

const isEdition = (v: string | undefined): v is PreferredSplit =>
  v === 'twoADay' || v === 'oneADay';

/** The starter programs — the other authored archetypes, offered as
 *  quiet links under the editions (Other splits). */
const STARTER_CARDS: ReadonlyArray<{ program: StarterProgram }> = [
  { program: 'ppl' },
  { program: 'upperLower' },
  { program: 'broSplit' },
  { program: 'fullyEqual' },
];

const isStarterProgram = (v: string | undefined): v is StarterProgram =>
  v === 'ppl' || v === 'upperLower' || v === 'broSplit' || v === 'fullyEqual';

export default function ProgramScreen() {
  const { colors } = useAppTheme();
  const { showToast } = useToast();
  const liveProgram = useSplitPreferenceStore((s) => s.liveProgram);
  const programEdition = useSplitPreferenceStore((s) => s.edition);
  const setLiveProgram = useSplitPreferenceStore((s) => s.setLiveProgram);
  const hydrated = useHydrated();
  const rawParams = useLocalSearchParams<{
    edition?: string;
    program?: string;
    view?: string;
  }>();
  const edition = hydrated ? rawParams.edition : undefined;
  const programParam = hydrated ? rawParams.program : undefined;
  const view = hydrated ? rawParams.view : undefined;

  const overrides = useProgramOverrideStore((s) => s.overrides);
  const setOverride = useProgramOverrideStore((s) => s.setOverride);
  const clearOverride = useProgramOverrideStore((s) => s.clearOverride);
  const historyQuery = useSessionHistory();
  const history = historyQuery.data ?? [];

  // ── EDIT MODE — the pencil in a days view's head opens the bench:
  // rows gain 44×44 swap / setup / remove / tappable Rx controls and
  // each window gains an + ADD EXERCISE line; the sheets capture their
  // slot's whole state at open time (identity, resolved current,
  // authored default), so no key parsing anywhere.
  const [editing, setEditing] = useState(false);
  const [bench, setBench] = useState<SlotBench | null>(null);
  const [addFor, setAddFor] = useState<{
    program: LiveProgram;
    edition: ProgramEdition;
    day: number;
    window: SessionWindow;
  } | null>(null);

  const nameFor = (slug: string) => SYSTEM_EXERCISES_BY_SLUG[slug]?.name ?? slug;

  /** Capture a slot's whole state at open time — the swap bench, the
   * Rx bench, and the setup pin bench read the capture; no key parsing
   * anywhere. */
  const openBench = (
    mode: 'swap' | 'rx' | 'setup',
    program: LiveProgram,
    edition: ProgramEdition,
    day: number,
    window: SessionWindow,
    slot: ResolvedSlot,
  ) => {
    const pos = slot.position ?? 0;
    const key = liveSlotKey(program, day, window, pos);
    const def = authoredSlotAt(program, day, window, pos, edition);
    setBench({
      mode,
      key,
      currentSlug: slot.exercise,
      currentName: nameFor(slot.exercise),
      sets: slot.sets,
      reps: slot.reps,
      setupLabel: slot.setupLabel ?? null,
      defaultSlug: def?.exercise ?? '',
      defaultName: def ? nameFor(def.exercise) : '',
      defaultSets: def?.sets ?? slot.sets,
      defaultReps: def?.reps ?? slot.reps,
      defaultSetupLabel: def && def.exercise === slot.exercise ? (def.setupLabel ?? null) : null,
      isSetupPinned: overrides[key]?.setupLabel !== undefined,
      isEdited: key in overrides,
    });
  };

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

  // ── THE SLOT ROW — one ruled 56px grammar for every preview: reading
  // shows wrapping name + right-aligned prescription (an override wears
  // brandText); editing adds 44×44 swap, setup, remove controls before
  // the tappable prescription.
  const slotRow = (
    program: LiveProgram,
    edition: ProgramEdition,
    day: number,
    window: SessionWindow,
    slot: ResolvedSlot,
    baseTestID: string,
    showSwap: boolean,
  ) => {
    const key = liveSlotKey(program, day, window, slot.position ?? 0);
    const entry = SYSTEM_EXERCISES_BY_SLUG[slot.exercise];
    const name = nameFor(slot.exercise);
    const isEdited = key in overrides;
    const rx = rxLabel(slot.sets, slot.reps);
    return (
      <View
        key={key}
        style={[styles.slotRow, { borderBottomColor: colors.border }]}
      >
        <Pressable
          onPress={entry ? () => navigateToExerciseDetail(entry.slug) : undefined}
          accessibilityRole={entry ? 'button' : undefined}
          accessibilityLabel={entry ? `${name} — view details` : name}
          style={({ pressed }) => [styles.slotNameHold, pressed ? { opacity: PRESS_DIP } : null]}
          testID={`${baseTestID}-${entry?.slug ?? key}`}
        >
          <Text style={[styles.slotName, { color: colors.text }]}>
            {name}
          </Text>
        </Pressable>
        {showSwap || editing ? (
          <View style={styles.slotControls}>
            {showSwap ? (
              <SwapGlyph
                onPress={() => openBench('swap', program, edition, day, window, slot)}
                label={name}
              />
            ) : null}
            {editing ? (
              <SetupGlyph
                onPress={() => openBench('setup', program, edition, day, window, slot)}
                label={name}
                active={overrides[key]?.setupLabel !== undefined}
                testID={`${baseTestID}-setup-${key}`}
              />
            ) : null}
            {editing ? (
              <RemoveSlotGlyph
                name={name}
                onRemove={() => {
                  setOverride(key, { removed: true });
                  showToast('success', `${name} removed`);
                }}
                testID={`${baseTestID}-remove-${key}`}
              />
            ) : null}
          </View>
        ) : null}
        {editing ? (
          <Pressable
            onPress={() => openBench('rx', program, edition, day, window, slot)}
            accessibilityRole="button"
            accessibilityLabel={`Change the prescription for ${name}, currently ${rx}`}
            style={({ pressed }) => [styles.slotRxHold, pressed ? { opacity: PRESS_DIP } : null]}
            testID={`${baseTestID}-rx-${key}`}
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

  /** A removed slot's struck ghost — edit mode only; the ↺ clears the
   * edit and the programmed lift walks back in. */
  const ghostRow = (key: string, name: string, baseTestID: string) => (
    <View
      key={`ghost:${key}`}
      style={[styles.slotRow, { borderBottomColor: colors.border }]}
    >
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
          testID={`${baseTestID}-restore-${key}`}
        />
      </View>
      <Text style={[styles.slotRx, { color: colors.textMuted }]} numberOfLines={1}>
        {'\u2014'}
      </Text>
    </View>
  );

  /** One window's rows: the removed ghosts (edit mode only), the
   * resolved slots, and — in edit mode — the + ADD EXERCISE line. */
  const windowRows = (
    program: LiveProgram,
    edition: ProgramEdition,
    day: number,
    window: SessionWindow,
    baseTestID: string,
    showSwap: boolean,
  ): React.ReactNode[] => {
    const rows: React.ReactNode[] = [];
    if (editing) {
      const count = authoredSlotCount(program, day, window, edition);
      for (let pos = 1; pos <= count; pos++) {
        const key = liveSlotKey(program, day, window, pos);
        if (overrides[key]?.removed) {
          const def = authoredSlotAt(program, day, window, pos, edition);
          rows.push(ghostRow(key, def ? nameFor(def.exercise) : key, baseTestID));
        }
      }
    }
    for (const slot of resolveLiveSlots(program, day, window, overrides, edition)) {
      rows.push(slotRow(program, edition, day, window, slot, baseTestID, showSwap));
    }
    if (editing) {
      rows.push(
        <AddExerciseRow
          key={`add:${day}:${window}`}
          onPress={() => setAddFor({ program, edition, day, window })}
          testID={`${baseTestID}-add`}
        />,
      );
    }
    return rows;
  };

  // ── THE EDIT SHEETS — one cluster, opened from any preview. The
  // DEFAULT row shows whenever the slot has strayed (a swap, or any
  // standing edit — picking it clears the slot's edit whole).
  const benchCluster = (
    <>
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
            testID="program-swap-picker"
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
            testID="program-setup-pin"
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
            testID="program-rx-editor"
          />
        );
      })() : null}
      {addFor ? (() => {
        const resolved = resolveLiveSlots(
          addFor.program,
          addFor.day,
          addFor.window,
          overrides,
          addFor.edition,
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
                addFor.program,
                addFor.day,
                addFor.window,
                overrides,
                addFor.edition,
              );
              setOverride(
                liveSlotKey(addFor.program, addFor.day, addFor.window, pos),
                { slug, name, removed: false, sets: undefined, reps: undefined },
              );
              showToast('success', `${name} added`);
            }}
            testID="program-add-picker"
          />
        );
      })() : null}
    </>
  );

  /** The program-scoped Restore to defaults verb — sweeps every
   * standing edit this program owns (the trailing separator keeps
   * seed 4271 from sweeping seed 42710). */
  const restoreDefaults = (
    program: LiveProgram,
    successLine: string,
    testID: string,
  ): React.ReactNode => {
    const prefix = programOverridePrefix(program);
    const keys = Object.keys(overrides).filter((k) => k.startsWith(prefix));
    if (keys.length === 0) return null;
    return (
      <View style={styles.restoreHold}>
        <MobilePrimaryButton
          variant="ghost"
          onPress={() => {
            keys.forEach(clearOverride);
            setEditing(false);
            showToast('success', successLine);
          }}
          testID={testID}
        >
          {`Restore to defaults (${keys.length})`}
        </MobilePrimaryButton>
      </View>
    );
  };

  // ── THE OVERVIEW ────────────────────────────────────────────────────
  // (the shelf views below — view=other and program=… — must slip past
  //  this guard; only the plain /program reads the overview.)
  if (!isEdition(edition) && view !== 'other' && !isStarterProgram(programParam)) {
    // The statement — the live program's own sentence. Editions keep
    // the two-ways line; a starter or a seeded board states its name
    // (the page answers "what am I running?", whatever the answer is).
    const liveDays = liveProgram.kind === 'edition'
      ? splitsFor(liveProgram.split, programEdition).length
      : liveRotationLength(liveProgram);
    const liveStatement = liveProgram.kind === 'edition'
      ? `Full body, ${liveDays} days, two ways.`
      : `${liveProgramLabel(liveProgram)} — ${liveDays} days.`;
    // THE LIVE ONE PINS TO THE TOP (owner, 2026-12-26): the card that
    // carries the Live badge is the first card. The two-a-day card is
    // the odd one out only when the one-a-day edition is live; a
    // generated board card moves above both.
    const pinnedGenerated = liveProgram.kind === 'generated';
    const editionOrder: readonly PreferredSplit[] =
      liveProgram.kind === 'edition' && liveProgram.split === 'oneADay'
        ? ['oneADay', 'twoADay']
        : ['twoADay', 'oneADay'];
    const statsOf = (which: PreferredSplit) => {
      const days = splitsFor(which, programEdition);
      const windows: SessionWindow[] = which === 'twoADay' ? ['am', 'pm'] : ['single'];
      const slots = days.flatMap((day) =>
        windows.flatMap((w) =>
          resolveLiveSlots({ kind: 'edition', split: which }, day.day, w, overrides, programEdition),
        ),
      );
      const sessions = days.length * windows.length;
      return { days: days.length, lifts: slots.length, sessions };
    };
    return (
      <BoardShell
        surface="analytics"
        onBack={safeGoBack}
        testID="program-overview"
        contentContainerStyle={styles.bodyContent}
      >
        {/* The live program states itself — the page's question is
            "what am I running?" and the answer is the program's name. */}
        <Text style={[styles.pageWhisper, { color: colors.textMuted }]}>
          {joinFacts(['Program', versionLabel(CURRENT_ERA)])}
        </Text>
        <Text style={[styles.statement, { color: colors.text }]}>
          {liveStatement}
        </Text>

        {/* THE LIVE BOARD — when a Split Lab program runs the week,
            its card leads the shelf (the Live one pins to the top) and
            carries the same card grammar; tapping opens the lab at its
            seed. */}
        {liveProgram.kind === 'generated' ? (() => {
          const board = generatedBoard(
            liveProgram.program,
            liveProgram.seed,
            liveProgram.edition,
          );
          const genWindows: SessionWindow[] =
            liveProgram.program === 'fullBodyHighFrequency' ? ['am', 'pm'] : ['single'];
          const slots = board.days.flatMap((d) =>
            genWindows.flatMap((w) => resolveLiveSlots(liveProgram, d.day, w, overrides)),
          );
          const sessions = board.days.length * genWindows.length;
          const strip = dayStripLabel(board.days, genWindows.length);
          const rows = derivePlanMuscleShare(slots, 4);
          const genLead = rows[0]?.share ?? 1;
          return (
            <Pressable
              onPress={() => navigateToSplitLab(liveProgram.program, liveProgram.seed)}
              accessibilityRole="button"
              accessibilityLabel={`${GENERATED_PROGRAM_LABELS[liveProgram.program]}, seed ${liveProgram.seed} — ${board.days.length} days, ${slots.length} lifts, ${sessions} sessions a week. Open it in the Split Lab`}
              style={({ pressed }) => [
                styles.card,
                { borderTopColor: colors.text },
                styles.cardFirst,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID="program-card-generated-live"
            >
              <View style={styles.cardHead}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  {joinFacts([GENERATED_PROGRAM_LABELS[liveProgram.program], `seed ${liveProgram.seed}`])}
                </Text>
                <Text style={[styles.liveWord, { color: colors.brandText }]}>Live</Text>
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
                  {renderShareRows(rows, genLead)}
                </View>
              ) : null}
            </Pressable>
          );
        })() : null}

        {/* THE EDITION CARDS — a 2px ink rule on top, 22/700 wrapping
            title, 40/700 sessions figure, plain-label day strip and
            8px ink balance bars; tap to read the days. */}
        {editionOrder.map((which, i) => {
          const st = statsOf(which);
          const isLive = isSameLiveProgram({ kind: 'edition', split: which }, liveProgram);
          const edDays = splitsFor(which, programEdition);
          const edWindows: SessionWindow[] = which === 'twoADay' ? ['am', 'pm'] : ['single'];
          const edSlots = edDays.flatMap((d) =>
            edWindows.flatMap((w) =>
              resolveLiveSlots({ kind: 'edition', split: which }, d.day, w, overrides, programEdition),
            ),
          );
          const rows = derivePlanMuscleShare(edSlots, 4);
          const edLead = rows[0]?.share ?? 1;
          const strip = dayStripLabel(edDays, edWindows.length);
          return (
            <Pressable
              key={which}
              onPress={() => navigateToProgram(which)}
              accessibilityRole="button"
              accessibilityLabel={`${liveProgramLabel({ kind: 'edition', split: which })} program — ${st.days} days, ${st.lifts} lifts, ${st.sessions} sessions a week. View the days`}
              style={({ pressed }) => [
                styles.card,
                { borderTopColor: colors.text },
                i === 0 && !pinnedGenerated ? styles.cardFirst : styles.cardNotFirst,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID={`program-card-${which}`}
            >
              <View style={styles.cardHead}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  {liveProgramLabel({ kind: 'edition', split: which })}
                </Text>
                {isLive ? (
                  <Text style={[styles.liveWord, { color: colors.brandText }]}>Live</Text>
                ) : null}
                <ChevronRight size={20} color={colors.textMuted} />
              </View>
              <View style={styles.cardFigureRow}>
                <Text
                  style={[styles.cardBigFigure, { color: colors.text }]}
                  accessibilityLabel={`${st.sessions} sessions per week`}
                  numberOfLines={1}
                >
                  {String(st.sessions)}
                </Text>
                <Text style={[styles.cardBigUnit, { color: colors.textSecondary }]}>
                  sessions a week
                </Text>
                <Text style={[styles.cardSideFacts, { color: colors.textSecondary }]}>
                  {joinFacts([`${st.days} days`, `${st.lifts} lifts`])}
                </Text>
              </View>
              <Text style={[styles.cardStrip, { color: colors.textSecondary }]}>
                {strip}
              </Text>
              {rows.length > 0 ? (
                <View style={styles.cardShare}>
                  {renderShareRows(rows, edLead)}
                </View>
              ) : null}
            </Pressable>
          );
        })}


        {/* OTHER SPLITS — one quiet link under the cards, opening the
            starters and generator shelf. */}
        <Pressable
          onPress={() => navigateToOtherSplits()}
          accessibilityRole="button"
          accessibilityLabel="Other splits — the starter programs and the generator"
          style={({ pressed }) => [
            styles.labLink,
            { borderTopColor: colors.text, borderBottomColor: colors.border },
            pressed ? { opacity: PRESS_DIP } : null,
          ]}
          testID="program-other-splits-link"
        >
          <Text style={[styles.labWord, { color: colors.text }]}>
            Other splits
          </Text>
          <Text style={[styles.labSide, { color: colors.textMuted }]}>
            {joinFacts([`${STARTER_CARDS.length} starters`, 'Generator'])}
          </Text>
          <ChevronRight size={20} color={colors.textMuted} />
        </Pressable>
      </BoardShell>
    );
  }

  // ── OTHER SPLITS — the starter cards + the generator link ──────────
  if (view === 'other') {
    return (
      <BoardShell
        surface="analytics"
        onBack={safeGoBack}
        testID="program-other-splits"
        contentContainerStyle={styles.bodyContent}
      >
        <Text style={[styles.pageWhisper, { color: colors.textMuted }]}>Other splits</Text>
        <Text style={[styles.statement, { color: colors.text }]}>
          Other ways through the week.
        </Text>
        <Text style={[styles.dayFact, { color: colors.textSecondary }]}>
          {joinFacts(['Authored starters', `${STARTER_CARDS.length} programs`])}
        </Text>

        {/* The starter cards — same card grammar as the overview. */}
        {STARTER_CARDS.map(({ program: which }, i) => {
          const starter = getStarterDays(which);
          const slots = starter.flatMap((d) =>
            resolveLiveSlots({ kind: 'starter', program: which }, d.day, 'single', overrides),
          );
          const rows = derivePlanMuscleShare(slots, 4);
          const lead = rows[0]?.share ?? 1;
          const strip = dayStripLabel(starter, 1);
          const isLive = isSameLiveProgram({ kind: 'starter', program: which }, liveProgram);
          const title = STARTER_PROGRAM_LABELS[which];
          return (
            <Pressable
              key={which}
              onPress={() => navigateToStarterProgram(which)}
              accessibilityRole="button"
              accessibilityLabel={`${title} starter program — ${starter.length} days, ${slots.length} lifts. View the days`}
              style={({ pressed }) => [
                styles.card,
                { borderTopColor: colors.text },
                i === 0 ? styles.cardFirst : styles.cardNotFirst,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID={`program-starter-card-${which}`}
            >
              <View style={styles.cardHead}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>
                  {title}
                </Text>
                {isLive ? (
                  <Text style={[styles.liveWord, { color: colors.brandText }]}>Live</Text>
                ) : null}
                <ChevronRight size={20} color={colors.textMuted} />
              </View>
              <View style={styles.cardFigureRow}>
                <Text
                  style={[styles.cardBigFigure, { color: colors.text }]}
                  accessibilityLabel={`${starter.length} sessions per week`}
                  numberOfLines={1}
                >
                  {String(starter.length)}
                </Text>
                <Text style={[styles.cardBigUnit, { color: colors.textSecondary }]}>
                  sessions a week
                </Text>
                <Text style={[styles.cardSideFacts, { color: colors.textSecondary }]}>
                  {joinFacts([`${starter.length} days`, `${slots.length} lifts`])}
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

        {/* THE SPLIT LAB — the generator, quiet last link on the shelf. */}
        <Pressable
          onPress={() => navigateToSplitLab()}
          accessibilityRole="button"
          accessibilityLabel="The Split Lab — generate alternative programs, read-only preview"
          style={({ pressed }) => [
            styles.labLink,
            { borderTopColor: colors.text, borderBottomColor: colors.border },
            pressed ? { opacity: PRESS_DIP } : null,
          ]}
          testID="program-split-lab-link"
        >
          <Text style={[styles.labWord, { color: colors.text }]}>
            Split Lab
          </Text>
          <Text style={[styles.labSide, { color: colors.textMuted }]}>
            Generate alternatives
          </Text>
          <ChevronRight size={20} color={colors.textMuted} />
        </Pressable>
      </BoardShell>
    );
  }

  // ── THE STARTER DAYS (an authored archetype's rotation) ────────────
  if (isStarterProgram(programParam)) {
    const starter = getStarterDays(programParam);
    const starterIdentity: LiveProgram = { kind: 'starter', program: programParam };
    const starterSlots = starter.flatMap((d) =>
      resolveLiveSlots(starterIdentity, d.day, 'single', overrides),
    );
    const starterShare = derivePlanMuscleShare(starterSlots, 99);
    const starterLead = starterShare[0]?.share ?? 1;
    const isStarterLive = isSameLiveProgram(starterIdentity, liveProgram);
    const makeStarterLive = () => {
      setLiveProgram(starterIdentity);
      showToast('success', `${STARTER_PROGRAM_LABELS[programParam]} is live`);
    };
    return (
      <BoardShell
        surface="analytics"
        onBack={safeGoBack}
        testID="program-starter-days"
        contentContainerStyle={styles.bodyContent}
      >
        <View style={styles.dayFirst}>
          <Text style={[styles.pageWhisper, { color: colors.textMuted }]}>
            {joinFacts(['Program', `${starter.length} days`, versionLabel(CURRENT_ERA)])}
          </Text>
          <View style={styles.statementRow}>
            <Text style={[styles.statement, styles.statementFlex, { color: colors.text }]}>
              {STARTER_PROGRAM_LABELS[programParam]}
            </Text>
            {isStarterLive ? (
              <Text style={[styles.liveWord, { color: colors.brandText }]}>Live</Text>
            ) : null}
            <View style={styles.headTools}>
              <EditToggleGlyph
                editing={editing}
                onPress={() => setEditing(!editing)}
                testID="program-starter-edit-toggle"
              />
            </View>
          </View>
          <Text style={[styles.dayFact, { color: colors.textSecondary }]}>
            {joinFacts([
              `${starter.length} days`,
              `${starterSlots.length} lifts`,
              `${starter.length} sessions a week`,
              'starter',
            ])}
          </Text>
          {!isStarterLive ? (
            <View style={styles.makeLiveHold}>
              <MobilePrimaryButton onPress={makeStarterLive} testID="program-starter-make-live">
                Make live
              </MobilePrimaryButton>
            </View>
          ) : null}
        </View>

        {/* Every day a chapter under a 2px ink rule; single-window
            starters print no window label. */}
        {starter.map((day) => (
          <View
            key={day.day}
            style={[styles.dayChapter, { borderTopColor: colors.text }]}
          >
            <View style={styles.dayHeadRow}>
              <Text style={[styles.dayChapterLabel, { color: colors.textMuted }]}>
                {`DAY ${day.day}`}
              </Text>
              <Text style={[styles.dayTitle, { color: colors.text }]}>
                {day.title}
              </Text>
              <Text
                style={[styles.dayHeadFigure, { color: colors.textMuted }]}
                numberOfLines={1}
              >
                {`${resolveLiveSlots(starterIdentity, day.day, 'single', overrides).length} lifts`}
              </Text>
            </View>
            {windowRows(starterIdentity, programEdition, day.day, 'single', 'program-starter-slot', editing)}
          </View>
        ))}

        {starterShare.length > 0 ? (
          <View style={[styles.shareBlock, { borderTopColor: colors.text }]} testID="program-share">
            <Text style={[styles.shareHeading, { color: colors.textMuted }]}>Balance</Text>
            <View style={styles.shareList}>
              {renderShareRows(starterShare, starterLead)}
            </View>
          </View>
        ) : null}

        {restoreDefaults(
          starterIdentity,
          `${STARTER_PROGRAM_LABELS[programParam]} — back to the authored program`,
          'program-starter-restore-defaults',
        )}
        {benchCluster}
      </BoardShell>
    );
  }

  // ── THE DAYS (the edition detail) ───────────────────────────────────
  if (!isEdition(edition)) return null; // unreachable past the shelf guards
  const viewedSplit: PreferredSplit = edition;
  const editionIdentity: LiveProgram = { kind: 'edition', split: viewedSplit };
  const days = splitsFor(viewedSplit, programEdition);
  const isTwoADay = viewedSplit === 'twoADay';
  const windows: SessionWindow[] = isTwoADay ? ['am', 'pm'] : ['single'];
  const isEditionLive = isSameLiveProgram(editionIdentity, liveProgram);
  const makeEditionLive = () => {
    setLiveProgram(editionIdentity);
    showToast('success', `${liveProgramLabel(editionIdentity)} is live`);
  };

  const dayLifts = (day: number) =>
    windows.reduce(
      (n, w) => n + resolveLiveSlots(editionIdentity, day, w, overrides, programEdition).length,
      0,
    );

  const planSlots = days.flatMap((day) =>
    windows.flatMap((w) =>
      resolveLiveSlots(editionIdentity, day.day, w, overrides, programEdition),
    ),
  );
  const share = derivePlanMuscleShare(planSlots, 99);
  const lead = share[0]?.share ?? 1;

  return (
    <BoardShell
      surface="analytics"
      onBack={safeGoBack}
      testID="program-days"
      contentContainerStyle={styles.bodyContent}
    >
      <View style={styles.dayFirst}>
        <Text style={[styles.pageWhisper, { color: colors.textMuted }]}>
          {joinFacts(['Program', `${days.length} days`, versionLabel(CURRENT_ERA)])}
        </Text>
        <View style={styles.statementRow}>
          <Text style={[styles.statement, styles.statementFlex, { color: colors.text }]}>
            {liveProgramLabel(editionIdentity)}
          </Text>
          {isEditionLive ? (
            <Text style={[styles.liveWord, { color: colors.brandText }]}>Live</Text>
          ) : null}
          <View style={styles.headTools}>
            <EditToggleGlyph
              editing={editing}
              onPress={() => setEditing(!editing)}
              testID="program-edit-toggle"
            />
          </View>
        </View>
        <Text style={[styles.dayFact, { color: colors.textSecondary }]}>
          {joinFacts([
            `${days.length} days`,
            `${planSlots.length} lifts`,
            `${days.length * windows.length} sessions a week`,
          ])}
        </Text>
        {!isEditionLive ? (
          <View style={styles.makeLiveHold}>
            <MobilePrimaryButton onPress={makeEditionLive} testID="program-edition-make-live">
              Make live
            </MobilePrimaryButton>
          </View>
        ) : null}
      </View>

      {/* Every day a chapter under a 2px ink rule: DAY {n} + 22/700
          wrapping title + lift count, followed by Morning and Evening
          tables (or a single unlabelled table for one-a-day). */}
      {days.map((day) => (
        <View
          key={day.day}
          style={[styles.dayChapter, { borderTopColor: colors.text }]}
        >
          <View style={styles.dayHeadRow}>
            <Text style={[styles.dayChapterLabel, { color: colors.textMuted }]}>
              {`DAY ${day.day}`}
            </Text>
            <Text style={[styles.dayTitle, { color: colors.text }]}>
              {day.title}
            </Text>
            <Text
              style={[styles.dayHeadFigure, { color: colors.textMuted }]}
              numberOfLines={1}
            >
              {`${dayLifts(day.day)} lifts`}
            </Text>
          </View>
          {windows.map((window, wi) => {
            const label = isTwoADay ? windowHeading(window) : null;
            return (
              <View key={window} style={styles.windowBlock}>
                {label ? (
                  <Text
                    style={[
                      styles.windowLabel,
                      wi > 0 ? styles.windowLabelNotFirst : null,
                      { color: colors.textMuted },
                    ]}
                  >
                    {label}
                  </Text>
                ) : null}
                {windowRows(editionIdentity, programEdition, day.day, window, 'program-slot', true)}
              </View>
            );
          })}
        </View>
      ))}

      {share.length > 0 ? (
        <View
          style={[styles.shareBlock, { borderTopColor: colors.text }]}
          testID="program-share"
        >
          <Text style={[styles.shareHeading, { color: colors.textMuted }]}>Balance</Text>
          <View style={styles.shareList}>
            {renderShareRows(share, lead)}
          </View>
        </View>
      ) : null}

      {restoreDefaults(
        editionIdentity,
        `${liveProgramLabel(editionIdentity)} — back to the authored program`,
        'program-restore-defaults',
      )}
      {benchCluster}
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
  // ── CARDS — 2px ink top rule, wrapping 22/700 title, 40/700 figure,
  // plain-label strip and 8px ink balance bars.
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
  labLink: {
    marginTop: 24,
    borderTopWidth: 2,
    borderBottomWidth: 1,
    minHeight: 56,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  labWord: {
    ...theme.typography.mobileItemTitle,
    flexShrink: 0,
  },
  labSide: {
    ...theme.typography.mobileMeta,
    marginLeft: 'auto',
    textAlign: 'right',
    flex: 1,
    minWidth: 0,
  },
  // ── DAY CHAPTERS — DAY {n} + 22/700 title + lift count, Morning &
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
  // ── SHARE BLOCK ("Balance") ─────────────────────────────────────────
  shareBlock: {
    marginTop: 32,
    borderTopWidth: 2,
    paddingTop: 12,
  },
  shareHeading: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  shareList: {
    gap: 6,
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
    minHeight: 40,
    justifyContent: 'center',
  },
  slotName: {
    ...theme.typography.mobileItemTitle,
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
});
