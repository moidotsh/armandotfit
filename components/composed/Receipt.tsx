// components/composed/Receipt.tsx
//
// THE RECEIPT — the saved session on THE TIMETABLE grid: "Session logged."
// over one metadata line, stations down and logged sets across on
// SessionTimetable (each done cell opens the square set-edit sheet with rule
// fields, PRs stamp top-left, each row ends with an Add set cell), cardio
// rows under "Cardio", and the total moved at the foot of the scroll region
// in ink (never red). The dock holds the full-width "Continue the day" plate
// and the centered two-step "Delete session" text button.

import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  MobilePrimaryButton,
  MobileSheet,
  EmptyState,
} from '../MobilePremium';
import { LoadingSpinner } from '../primitives';
import { BoardShell } from './BoardShell';
import { RegisterLine } from './RegisterLine';
import { SectionWhisper } from './SectionWhisper';
import {
  SessionTimetable,
  type SessionTimetableCell,
  type SessionTimetableRow,
} from './SessionTimetable';
import { useToast, useAppTheme } from '../../context';
import { useWorkoutDetail, useDeleteSession, useWeightUnit, useSessionHistory } from '../../hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/react-query';
import { navigateToRegister, navigateToWorkoutDetail, safeGoBack } from '../../navigation';
import {
  COPY_MULTIPLY,
  resolveEachSide,
  resolveLiveSlots,
  setVolumeKg,
  WorkoutService,
  derivePriorTopSets,
  rowSetupLabel,
  rowLoadBasis,
  setupKey,
  totalLoadKg,
  type LoadBasis,
} from '../../services';
import { bodyweightAsOf } from '../../utils/bodyweight';
import { getWeightHistory } from '../../utils/supabase/repositories';
import {
  rxLabel,
  useAuthStore,
  useIsOnline,
  useProgramOverrideStore,
  useSplitPreferenceStore,
  useWorkoutStore,
} from '../../stores';
import { INTERVAL, PAGE_GUTTER, PRESS_DIP, theme } from '../../constants';
import { eraFor, SYSTEM_EXERCISES, SYSTEM_EXERCISES_BY_SLUG } from '../../shared/exercises';
import {
  CARDIO_STATIONS,
  formatCardioDuration,
  formatCardioDistance,
} from '../../shared/exercises/cardio';
import {
  toDisplayWeight,
  roundDisplayWeight,
  formatVolumeWeight,
  weightUnitLabel,
  joinFacts,
  type WeightUnit,
} from '../../utils';

export interface ReceiptBlockInput {
  exerciseName: string;
  setupLabel?: string | null;
  loadBasis?: string | null;
  /** The unit this lift was typed in ('lb' | 'kg'; null or absent on
   *  rows saved before the unit was carried, and the block then reads in
   *  the lifter's own unit). Storage stays kg. */
  loadUnit?: WeightUnit | null;
  /** Run 20a - the stored sides fact (true: a rep on each side; null on
   *  older rows, and the lift's default decides the block's tonnage). */
  eachSide?: boolean | null;
  tags?: ReadonlyArray<string> | null;
  sets: ReadonlyArray<{
    weight: number | null;
    reps: number | null;
  }>;
}

export interface ReceiptDerivedSet {
  ordinal: number;
  figure: string;
  primary: string;
  secondary: string;
  isRecord: boolean;
  totalLoadKg: number;
}

export interface ReceiptDerivedBlock {
  key: string;
  setupLabel: string | null;
  loadBasis: LoadBasis;
  /** The unit the block's figures and caption speak: the row's own unit,
   *  else the lifter's (run 19). Sums never change unit. */
  unit: WeightUnit;
  basisCaption: string;
  hasRecord: boolean;
  sets: ReceiptDerivedSet[];
}

const RECEIPT_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const RECEIPT_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

// TRAIN TOGETHER (P3, the marks): a lift the partner typed into the
// owner's session prints who typed it under the lift's caption. The
// name is the linked partner's display name; a name that cannot be read
// says so plainly. Rows the owner typed print nothing.
const LOGGED_BY_TEXT = 'logged by';
const LOGGED_BY_FALLBACK_TEXT = 'logged by your partner';
const loggedByText = (name: string): string => `${LOGGED_BY_TEXT} ${name}`;

function formatReceiptDate(startedAt: string): string {
  const d = new Date(startedAt);
  return `${RECEIPT_WEEKDAYS[d.getDay()]} ${d.getDate()} ${RECEIPT_MONTHS[d.getMonth()]}`;
}

function formatReceiptEra(era: string): string | null {
  if (!era) return null;
  if ((era[0] === 'V' || era[0] === 'v') && era.length > 1) {
    const n = Number(era.slice(1));
    if (Number.isInteger(n) && n > 0) return `Version ${n}`;
  }
  return era;
}

/** Caption printed under a receipt block's set figures. */
export function formatBasisCaption(basis: LoadBasis, unit: WeightUnit): string {
  const u = weightUnitLabel(unit);
  return basis === 'per-side' ? `${u} per hand` : u;
}

/**
 * Pure per-block receipt derivation: resolves the setup label and load
 * basis (including legacy tag fallback), formats digits-only figures and
 * cell primary/secondary lines plus the basis caption, and checks the record
 * mark against the prior record of THIS setup only (strictly before this
 * session).
 */
export function deriveReceiptBlock(args: {
  exercise: ReceiptBlockInput;
  unit: WeightUnit;
  priorRecordKg: ReadonlyMap<string, number>;
  hasBodyweight?: boolean;
  bodyweightOnly?: boolean;
}): ReceiptDerivedBlock {
  const {
    exercise,
    unit,
    priorRecordKg,
    hasBodyweight = false,
    bodyweightOnly = false,
  } = args;
  const rowMeta = {
    exerciseName: exercise.exerciseName,
    setupLabel: exercise.setupLabel,
    loadBasis: exercise.loadBasis,
    tags: exercise.tags,
    sets: [] as const,
  };
  const setupLabel = rowSetupLabel(rowMeta);
  const loadBasis = rowLoadBasis(rowMeta);
  const key = setupKey(exercise.exerciseName, setupLabel);
  // Each past lift reads in its own unit (run 19, D4): the row's unit,
  // else the lifter's. The caption names it through the same unit; when
  // the two agree the block is exactly as it was.
  const figureUnit = exercise.loadUnit ?? unit;
  const basisCaption = formatBasisCaption(loadBasis, figureUnit);
  const priorBestTotalKg = priorRecordKg.get(key) ?? 0;

  let bestTotalKg = 0;
  for (const s of exercise.sets) {
    const w = s.weight ?? 0;
    if (w > 0) {
      const t = totalLoadKg(w, loadBasis);
      if (t > bestTotalKg) bestTotalKg = t;
    }
  }
  const hasRecord = priorBestTotalKg > 0 && bestTotalKg > priorBestTotalKg;

  const sets: ReceiptDerivedSet[] = exercise.sets.map((s, idx) => {
    const hasLoad = s.weight != null && s.weight > 0;
    const setTotalKg = hasLoad ? totalLoadKg(s.weight!, loadBasis) : 0;
    const isRecord = hasLoad && priorBestTotalKg > 0 && setTotalKg > priorBestTotalKg;
    const reps = s.reps ?? 0;
    const displayWeight = String(roundDisplayWeight(toDisplayWeight(s.weight ?? 0, figureUnit)));
    const figure = hasBodyweight
      ? hasLoad
        ? `a+${displayWeight} ${COPY_MULTIPLY} ${reps}`
        : `a ${COPY_MULTIPLY} ${reps}`
      : `${displayWeight} ${COPY_MULTIPLY} ${reps}`;
    const primary = hasBodyweight
      ? hasLoad
        ? `a+${displayWeight}`
        : 'a'
      : bodyweightOnly && !hasLoad
        ? `${COPY_MULTIPLY} ${reps}`
        : displayWeight;
    const secondary =
      !hasBodyweight && bodyweightOnly && !hasLoad
        ? 'reps'
        : `${COPY_MULTIPLY} ${reps}`;
    return {
      ordinal: idx + 1,
      figure,
      primary,
      secondary,
      isRecord,
      totalLoadKg: setTotalKg,
    };
  });

  return {
    key,
    setupLabel,
    loadBasis,
    unit: figureUnit,
    basisCaption,
    hasRecord,
    sets,
  };
}

/** Pure session tonnage in storage kg through the one load accessor (`setVolumeKg`).
 *  Run 20a: a lift done on each side counts both - the block's stored sides
 *  fact, else the lift's default (`resolveEachSide`). */
export function deriveReceiptTonnageKg(
  exercises: ReadonlyArray<ReceiptBlockInput>,
  bodyweightKg: number | null,
): number {
  return exercises.reduce((total, ex) => {
    const entry = SYSTEM_EXERCISES.find((sys) => sys.name === ex.exerciseName);
    const factor = entry?.bodyweightLoadFactor;
    const effectiveBw =
      factor != null && bodyweightKg != null ? factor * bodyweightKg : undefined;
    const basis = rowLoadBasis({
      exerciseName: ex.exerciseName,
      setupLabel: ex.setupLabel,
      loadBasis: ex.loadBasis,
      tags: ex.tags,
      sets: [],
    });
    const eachSide = resolveEachSide(ex.eachSide ?? null, entry);
    return (
      total +
      ex.sets.reduce((acc, s) => acc + setVolumeKg(s, basis, effectiveBw, eachSide), 0)
    );
  }, 0);
}

export interface ReceiptProps {
  /** The session id from the route (?id=). */
  id: string;
}

export function Receipt({ id }: ReceiptProps) {
  const { colors } = useAppTheme();
  const { showToast } = useToast();
  const unit = useWeightUnit();
  const existingQuery = useWorkoutDetail(id);
  const deleteSessionMutation = useDeleteSession();
  // THE PRIOR RECORD: the all-time top per (movement, setup) from
  // sessions that STARTED BEFORE this one — the receipt's own rows
  // never inflate their own baseline. Shares the history cache.
  const historyQuery = useSessionHistory();
  const priorRecordKg = React.useMemo(
    () =>
      existingQuery.data
        ? derivePriorTopSets(historyQuery.data ?? [], existingQuery.data.startedAt)
        : new Map<string, number>(),
    [historyQuery.data, existingQuery.data],
  );

  // ── SET EDITING (the receipt's edit sheet) ────────────────────────
  const [editingSet, setEditingSet] = useState<{
    setId: string;
    exerciseId: string;
    exerciseName: string;
    position: number;
    /** The row's load basis — the weight field's label states it
     *  (d22: "Weight per hand" or "Weight total"), so the number being
     *  edited is never mistaken for the other reading. */
    loadBasis: LoadBasis;
    /** The unit the block's figures speak (the row's own unit, else the
     *  lifter's): the field shows it and both saves convert from it, so
     *  the number edited is the number the receipt printed (run 19). */
    unit: WeightUnit;
    weight: string;
    reps: string;
  } | null>(null);
  const [confirmDeleteSet, setConfirmDeleteSet] = useState(false);
  const [editFieldFocus, setEditFieldFocus] = useState<'weight' | 'reps' | null>(null);

  // DISMISS — Enter saves, Escape cancels (the keyboard's natural
  // exits). The editing ref keeps the listener closure fresh.
  const editingRef = useRef(editingSet);
  editingRef.current = editingSet;
  // Reset the delete confirmation when the edit target changes.
  useEffect(() => {
    setConfirmDeleteSet(false);
    setEditFieldFocus(null);
  }, [editingSet?.setId]);
  // r1-exempt: fire-and-forget keypress save — React 18 no-ops the
  // post-unmount setState; the listener is properly paired-cleared.
  useEffect(() => {
    if (!editingSet) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditingSet(null);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const cur = editingRef.current;
        if (!cur) return;
        const reps = parseInt(cur.reps, 10);
        if (Number.isFinite(reps) && reps > 0) {
          const weightKg = cur.weight.trim()
            ? cur.unit === 'lb'
              ? parseFloat(cur.weight) / 2.20462
              : parseFloat(cur.weight)
            : null;
          void WorkoutService.updateSet(cur.setId, { reps, weight: weightKg }).then((r) => {
            if (r.success) {
              setEditingSet(null);
              queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
              showToast('success', 'Set updated');
            }
          });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editingSet != null]); // eslint-disable-line react-hooks/exhaustive-deps

  const queryClient = useQueryClient();
  const invalidateSession = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
  };
  const handleSaveSet = async () => {
    if (!editingSet) return;
    const reps = parseInt(editingSet.reps, 10);
    if (!Number.isFinite(reps) || reps <= 0) return;
    const weightKg = editingSet.weight.trim()
      ? editingSet.unit === 'lb'
        ? parseFloat(editingSet.weight) / 2.20462
        : parseFloat(editingSet.weight)
      : null;
    const r = await WorkoutService.updateSet(editingSet.setId, {
      reps,
      weight: weightKg,
    });
    if (r.success) {
      setEditingSet(null);
      invalidateSession();
      showToast('success', 'Set updated');
    } else {
      showToast('error', 'Failed to update set');
    }
  };
  const handleDeleteSet = async (setId: string) => {
    const r = await WorkoutService.deleteSet(setId);
    if (r.success) {
      setEditingSet(null);
      invalidateSession();
      showToast('success', 'Set deleted');
    }
  };
  const handleAddSet = async (exerciseId: string, weight: number | null, reps: number) => {
    const r = await WorkoutService.addSet(exerciseId, { weight, reps });
    if (r.success) {
      invalidateSession();
      showToast('success', 'Set added');
    }
  };

  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    if (deleteSessionMutation.isSuccess) {
      showToast('success', 'Session deleted');
      safeGoBack();
    }
  }, [deleteSessionMutation.isSuccess, showToast]);

  const session = existingQuery.data;
  // AM and PM are separate rows; the start hour restores the window.
  const windowLabel = session
    ? new Date(session.startedAt).getHours() < 12
      ? 'AM'
      : 'PM'
    : null;
  const totalSets = session
    ? session.exercises.reduce((n, e) => n + e.sets.length, 0)
    : 0;

  // THE MARKS (train together, P3): the lifts the partner typed into
  // this session (loggedBy set and not the owner). Only when there is
  // one is the partner's name read - the link through
  // resolveTrainingPartner, the name through getUserFacts. A session
  // with no such row, and a lifter with no partner, read nothing and
  // print nothing.
  const online = useIsOnline();
  const markedCount = session
    ? session.exercises.filter((ex) => ex.loggedBy != null && ex.loggedBy !== session.userId).length
    : 0;
  const [loggedByName, setLoggedByName] = useState<{
    known: boolean;
    partnerId: string | null;
    name: string | null;
  }>({ known: false, partnerId: null, name: null });
  useEffect(() => {
    if (markedCount === 0) return;
    let cancelled = false;
    const userId = useAuthStore.getState().userId;
    void WorkoutService.resolveTrainingPartner({ online, userId })
      .then(async (partnerId) => ({
        partnerId,
        facts: partnerId ? await WorkoutService.getUserFacts(partnerId) : null,
      }))
      .then(({ partnerId, facts }) => {
        if (cancelled) return;
        setLoggedByName({
          known: true,
          partnerId,
          name: facts?.success ? facts.data.displayName : null,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setLoggedByName({ known: true, partnerId: null, name: null });
      });
    return () => {
      cancelled = true;
    };
  }, [markedCount, online]);
  /** The mark under a lift's caption, or null for the owner's own rows,
   *  while the name is still being read, and without a linked partner
   *  (a lifter without a partner sees nothing new, D3). */
  const loggedByMark = (loggedBy: string | null | undefined): string | null => {
    if (loggedBy == null || !session || loggedBy === session.userId) return null;
    if (!loggedByName.known || loggedByName.partnerId == null) return null;
    // The partner's name; any other hand (a former partner) is a name
    // that cannot be read.
    if (loggedBy !== loggedByName.partnerId) return LOGGED_BY_FALLBACK_TEXT;
    return loggedByName.name ? loggedByText(loggedByName.name) : LOGGED_BY_FALLBACK_TEXT;
  };

  // THE BODYWEIGHT — point-in-time: the weigh-in closest to (and
  // preferably at-or-before) the session's own date.
  const bodyweightQuery = useQuery({
    queryKey: queryKeys.bodyWeight.history(),
    queryFn: async () => {
      const r = await getWeightHistory(90);
      if (!r.success) throw r.error;
      return r.data;
    },
  });
  const bodyweightKg = session
    ? bodyweightAsOf(bodyweightQuery.data ?? [], session.startedAt)
    : null;

  const totalKg = session
    ? deriveReceiptTonnageKg(session.exercises, bodyweightKg)
    : 0;

  // CONTINUE THE DAY — starts a new session seeded with this session's
  // stations, setups, and load bases; Rx recovers via override-aware slot
  // match; set rows start fresh.
  const continueSession = useWorkoutStore((s) => s.continueSession);
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  const liveProgram = useSplitPreferenceStore((s) => s.liveProgram);
  const prefEdition = useSplitPreferenceStore((s) => s.edition);
  const handleContinue = () => {
    if (useAuthStore.getState().status === 'unauthenticated') {
      navigateToRegister();
      return;
    }
    if (!session) return;
    const window = windowLabel === 'AM' ? 'am' : 'pm';
    const slots =
      session.splitDay != null
        ? resolveLiveSlots(
            liveProgram,
            session.splitDay,
            window,
            useProgramOverrideStore.getState().overrides,
            prefEdition,
          )
        : [];
    const exercises = session.exercises.map((ex) => {
      const slot =
        slots.find((sl) => SYSTEM_EXERCISES_BY_SLUG[sl.exercise]?.name === ex.exerciseName) ??
        null;
      return {
        exerciseName: ex.exerciseName,
        exerciseSlug:
          slot?.exercise ?? SYSTEM_EXERCISES.find((e) => e.name === ex.exerciseName)?.slug ?? '',
        setupLabel: rowSetupLabel(ex),
        loadBasis: rowLoadBasis(ex),
        // The continued station is the same equipment: the unit this lift
        // was typed in carries to it (run 19), and so do its sides (20a).
        loadUnit: ex.loadUnit ?? null,
        eachSide: ex.eachSide ?? null,
        targetRx: slot ? rxLabel(slot) : null,
        sets: ex.sets.map((s) => ({ weight: s.weight, reps: s.reps })),
      };
    });
    const cardio = [...new Set(session.cardio.map((c) => c.station))];
    continueSession({
      program: liveProgram,
      day: session.splitDay ?? null,
      sessionMode: window,
      exercises,
      cardio,
    });
    navigateToWorkoutDetail();
  };

  // Build timetable rows for the receipt grid.
  const receiptRows: SessionTimetableRow[] = session
    ? session.exercises.map((ex, exIdx) => {
        const entry = SYSTEM_EXERCISES.find((sys) => sys.name === ex.exerciseName);
        const bwFactor = entry?.bodyweightLoadFactor;
        const hasBw = bwFactor != null && bwFactor > 0 && bodyweightKg != null;
        const bodyweightOnly =
          entry?.modality === 'floor' &&
          ex.sets.every((s) => (s.weight ?? 0) <= 0);
        const block = deriveReceiptBlock({
          exercise: ex,
          unit,
          priorRecordKg,
          hasBodyweight: hasBw,
          bodyweightOnly,
        });

        const cells: SessionTimetableCell[] = ex.sets.map((s, idx) => {
          const derived = block.sets[idx];
          return {
            key: s.id,
            state: 'done',
            primary: derived.primary,
            secondary: derived.secondary,
            record: derived.isRecord,
            testID: `receipt-set-edit-${ex.id}-${s.position}`,
            primaryTestID: `receipt-set-${ex.id}-${s.position}`,
            accessibilityLabel: `Edit set ${s.position}: ${derived.figure} ${block.basisCaption}${derived.isRecord ? ' — personal record' : ''}`,
            onPress: () =>
              setEditingSet({
                setId: s.id,
                exerciseId: ex.id,
                exerciseName: ex.exerciseName || 'Exercise',
                position: s.position,
                loadBasis: block.loadBasis,
                unit: block.unit,
                weight:
                  s.weight != null
                    ? String(roundDisplayWeight(toDisplayWeight(s.weight, block.unit)))
                    : '',
                reps: String(s.reps ?? ''),
              }),
          };
        });

        // THE MARK (train together, P3): who typed the lift, under the
        // caption in the meta type in the muted ink. The owner's own
        // rows print nothing.
        const loggedBy = loggedByMark(ex.loggedBy);

        const trailingCell: SessionTimetableCell = {
          key: `${ex.id}-add`,
          state: 'add',
          primary: '+',
          secondary: 'Add set',
          testID: `receipt-add-set-${ex.id}`,
          accessibilityLabel: `Add a set to ${ex.exerciseName}`,
          onPress: () => {
            const last = ex.sets[ex.sets.length - 1];
            void handleAddSet(ex.id, last?.weight ?? null, last?.reps ?? 10);
          },
        };

        return {
          key: ex.id,
          index: exIdx + 1,
          name: ex.exerciseName || 'Exercise',
          note: block.setupLabel,
          noteTestID: `receipt-setup-${ex.id}`,
          noteSecondary: block.sets.length > 0 ? block.basisCaption : null,
          noteSecondaryTestID: `receipt-basis-${ex.id}`,
          control:
            hasBw || loggedBy ? (
              <>
                {hasBw ? (
                  <Text
                    style={[styles.bwDecl, { color: colors.brandText }]}
                    testID={`receipt-bw-decl-${ex.id}`}
                  >
                    {`let a = BW${COPY_MULTIPLY}${bwFactor} = ${roundDisplayWeight(
                      toDisplayWeight(bwFactor! * bodyweightKg!, unit),
                    )}`}
                  </Text>
                ) : null}
                {loggedBy ? (
                  <Text
                    style={[styles.loggedBy, { color: colors.textMuted }]}
                    testID={`receipt-logged-by-${exIdx + 1}`}
                  >
                    {loggedBy}
                  </Text>
                ) : null}
              </>
            ) : null,
          cells,
          trailingCell,
        };
      })
    : [];

  const receiptSetColumns = receiptRows.reduce(
    (max, r) => Math.max(max, r.cells.length),
    0,
  );

  return (
    <BoardShell surface="training" onBack={safeGoBack} noScroll>
      {existingQuery.isLoading ? (
        <View style={styles.stateWrap}>
          <LoadingSpinner />
        </View>
      ) : existingQuery.isError ? (
        <View style={styles.stateWrap}>
          <EmptyState
            title="Couldn't load session"
            message="This didn't arrive — check your connection."
            action={{
              label: 'Try again',
              onPress: () => void existingQuery.refetch(),
            }}
            testID="workout-detail-error"
          />
        </View>
      ) : !session ? (
        <View style={styles.stateWrap}>
          <LoadingSpinner />
        </View>
      ) : (
        <View style={styles.container}>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            testID="receipt-scroll"
          >
            {/* THE HEAD — "Session logged." in mobileHero + one metadata line. */}
            <View style={styles.head}>
              <Text style={[styles.heroTitle, { color: colors.text }]}>
                Session logged.
              </Text>
              <Text style={[styles.factLine, { color: colors.textSecondary }]}>
                {joinFacts([
                  formatReceiptDate(session.startedAt),
                  formatReceiptEra(
                    eraFor(new Date(session.startedAt).toISOString().slice(0, 10)),
                  ),
                  session.splitDay != null ? `Day ${session.splitDay}` : 'ad-hoc',
                  windowLabel === 'AM' ? 'Morning' : windowLabel === 'PM' ? 'Evening' : null,
                  `${session.exercises.length} ${session.exercises.length === 1 ? 'station' : 'stations'}`,
                  `${totalSets} ${totalSets === 1 ? 'set' : 'sets'}`,
                  session.cardio.length > 0 ? `${session.cardio.length} cardio` : null,
                ])}
              </Text>
            </View>

            {/* THE EXERCISES — timetable grid, or EmptyState when note-only. */}
            {session.exercises.length === 0 ? (
              <EmptyState
                title="No exercises logged"
                message="This session was saved with a note only."
                testID="workout-detail-empty"
              />
            ) : (
              <View style={styles.gridWrap}>
                <SessionTimetable
                  rows={receiptRows}
                  setColumns={receiptSetColumns}
                  showHeader
                  testIDPrefix="receipt-grid"
                />
              </View>
            )}

            {session.note ? (
              <View style={styles.receiptBlock}>
                <SectionWhisper>Note</SectionWhisper>
                <Text style={[styles.bodyText, { color: colors.text }]}>
                  {session.note}
                </Text>
              </View>
            ) : null}

            {/* CARDIO — ruled rows under "Cardio". */}
            {session.cardio.length > 0 ? (
              <View style={styles.receiptBlock}>
                <SectionWhisper>Cardio</SectionWhisper>
                {session.cardio.map((row, i) => {
                  const spec = CARDIO_STATIONS[row.station];
                  const prescription = joinFacts([
                    row.speedKmh != null ? `${row.speedKmh} km/h` : null,
                    row.level != null
                      ? row.station === 'treadmill'
                        ? `${row.level}%`
                        : `level ${row.level}`
                      : null,
                  ]);
                  const outcomes = joinFacts([
                    row.distanceM != null ? formatCardioDistance(row.distanceM) : null,
                    row.kcal != null ? `${row.kcal} kcal` : null,
                  ]);
                  return (
                    <RegisterLine
                      key={row.id}
                      monoPrefix={formatCardioDuration(row.durationSec)}
                      label={joinFacts([spec.name, prescription || null])}
                      figure={outcomes || null}
                      figureTone="muted"
                      accessibilityLabel={`${spec.name}, ${formatCardioDuration(row.durationSec)}${prescription ? `, ${prescription}` : ''}${outcomes ? `, ${outcomes}` : ''}`}
                      testID={`receipt-cardio-${i}`}
                    />
                  );
                })}
              </View>
            ) : null}

            {/* THE TOTAL — last line of the scroll region: Moved left,
                hero figure + unit right, ink never red. */}
            <View style={[styles.totalRow, { borderTopColor: colors.text }]}>
              <Text style={[styles.totalLabel, { color: colors.textMuted }]}>
                Moved
              </Text>
              <View style={styles.totalFigureGroup}>
                <Text
                  style={[styles.totalFigure, { color: colors.text }]}
                  testID="receipt-tonnage"
                >
                  {formatVolumeWeight(totalKg, unit)}
                </Text>
                <Text style={[styles.totalUnit, { color: colors.textSecondary }]}>
                  {weightUnitLabel(unit)}
                </Text>
              </View>
            </View>
          </ScrollView>

          {/* THE DOCK — full-width "Continue the day" plate + centered
              two-step "Delete session" text button. */}
          <View
            style={[
              styles.dock,
              {
                backgroundColor: colors.backgroundDeep,
                borderTopColor: colors.text,
              },
            ]}
          >
            {!isSessionActive ? (
              <MobilePrimaryButton
                onPress={handleContinue}
                testID="receipt-continue"
              >
                Continue the day
              </MobilePrimaryButton>
            ) : null}
            <Pressable
              onPress={() => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                deleteSessionMutation.mutate(id);
              }}
              disabled={deleteSessionMutation.isPending}
              accessibilityRole="button"
              accessibilityLabel={
                confirmDelete ? 'Tap again to delete session' : 'Delete session'
              }
              style={({ pressed }) => [
                styles.deleteButton,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID="workout-detail-delete"
            >
              <Text style={[styles.deleteLabel, { color: colors.brandText }]}>
                {confirmDelete ? 'Tap again to delete' : 'Delete session'}
              </Text>
            </Pressable>
          </View>

          {/* THE SET EDIT SHEET — square sheet with rule fields. */}
          <MobileSheet
            open={editingSet != null}
            onOpenChange={(open) => {
              if (!open) setEditingSet(null);
            }}
            title={
              editingSet
                ? joinFacts([editingSet.exerciseName, `Set ${editingSet.position}`])
                : undefined
            }
            testID="receipt-set-edit-sheet"
          >
            {editingSet ? (
              <View style={styles.editSheetBody}>
                <View style={styles.editFieldGroup}>
                  <Text style={[styles.editFieldLabel, { color: colors.textMuted }]}>
                    {editingSet.loadBasis === 'per-side' ? 'Weight per hand' : 'Weight total'}
                  </Text>
                  <TextInput
                    value={editingSet.weight}
                    onChangeText={(v) => setEditingSet({ ...editingSet, weight: v })}
                    placeholder={weightUnitLabel(editingSet.unit)}
                    placeholderTextColor={colors.textSecondary}
                    keyboardType="numeric"
                    accessibilityLabel={`Weight in ${weightUnitLabel(editingSet.unit)}`}
                    onFocus={() => setEditFieldFocus('weight')}
                    onBlur={() =>
                      setEditFieldFocus((prev) => (prev === 'weight' ? null : prev))
                    }
                    onSubmitEditing={() => void handleSaveSet()}
                    style={[
                      styles.editRuleInput,
                      {
                        color: colors.text,
                        borderBottomWidth: editFieldFocus === 'weight' ? 2 : 1,
                        borderBottomColor:
                          editFieldFocus === 'weight' ? colors.text : colors.border,
                      },
                    ]}
                    testID="set-edit-weight"
                  />
                </View>

                <View style={styles.editFieldGroup}>
                  <Text style={[styles.editFieldLabel, { color: colors.textMuted }]}>
                    Reps
                  </Text>
                  <TextInput
                    value={editingSet.reps}
                    onChangeText={(v) => setEditingSet({ ...editingSet, reps: v })}
                    placeholder="reps"
                    placeholderTextColor={colors.textSecondary}
                    keyboardType="numeric"
                    accessibilityLabel="Reps"
                    onFocus={() => setEditFieldFocus('reps')}
                    onBlur={() =>
                      setEditFieldFocus((prev) => (prev === 'reps' ? null : prev))
                    }
                    onSubmitEditing={() => void handleSaveSet()}
                    style={[
                      styles.editRuleInput,
                      {
                        color: colors.text,
                        borderBottomWidth: editFieldFocus === 'reps' ? 2 : 1,
                        borderBottomColor:
                          editFieldFocus === 'reps' ? colors.text : colors.border,
                      },
                    ]}
                    testID="set-edit-reps"
                  />
                </View>

                <View style={styles.editSheetActions}>
                  <MobilePrimaryButton
                    onPress={() => void handleSaveSet()}
                    testID="set-edit-save"
                  >
                    Save set
                  </MobilePrimaryButton>
                  <View style={styles.editSecondaryRow}>
                    <Pressable
                      onPress={() => setEditingSet(null)}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel edit"
                      style={({ pressed }) => [
                        styles.editTextBtn,
                        pressed ? { opacity: PRESS_DIP } : null,
                      ]}
                      testID="set-edit-cancel"
                    >
                      <Text style={[styles.editTextBtnLabel, { color: colors.text }]}>
                        Cancel
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        if (confirmDeleteSet) {
                          void handleDeleteSet(editingSet.setId);
                          setConfirmDeleteSet(false);
                        } else {
                          setConfirmDeleteSet(true);
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={
                        confirmDeleteSet ? 'Tap again to delete set' : 'Delete set'
                      }
                      style={({ pressed }) => [
                        styles.editTextBtn,
                        pressed ? { opacity: PRESS_DIP } : null,
                      ]}
                      testID="set-edit-delete"
                    >
                      <Text
                        style={[styles.editTextBtnLabel, { color: colors.brandText }]}
                      >
                        {confirmDeleteSet ? 'Tap again to delete' : 'Delete set'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ) : null}
          </MobileSheet>
        </View>
      )}
    </BoardShell>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  stateWrap: {
    flex: 1,
    paddingHorizontal: PAGE_GUTTER,
    paddingTop: 24,
  },
  scroll: {
    flex: 1,
  },
  bodyContent: {
    paddingHorizontal: PAGE_GUTTER,
    paddingTop: 8,
    paddingBottom: 32,
  },
  head: {
    gap: 8,
    marginBottom: 18,
  },
  heroTitle: {
    ...theme.typography.mobileHero,
  },
  factLine: {
    ...theme.typography.mobileMeta,
  },
  gridWrap: {
    marginTop: 2,
  },
  // THE MARK (train together, P3): the meta type, the muted ink set at
  // the call site.
  loggedBy: {
    ...theme.typography.mobileMeta,
  },
  bwDecl: {
    ...theme.typography.mobileLedger,
  },
  bodyText: {
    ...theme.typography.mobileBody,
  },
  receiptBlock: {
    ...INTERVAL.block,
  },
  totalRow: {
    marginTop: 28,
    paddingTop: 14,
    borderTopWidth: 2,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  totalLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  totalFigureGroup: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  totalFigure: {
    ...theme.typography.mobileHero,
    fontVariant: ['tabular-nums'],
  },
  totalUnit: {
    ...theme.typography.mobileLedger,
  },
  dock: {
    borderTopWidth: 2,
    paddingHorizontal: PAGE_GUTTER,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 6,
  },
  deleteButton: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteLabel: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
  editSheetBody: {
    paddingHorizontal: PAGE_GUTTER,
    paddingBottom: 20,
    gap: 14,
  },
  editFieldGroup: {
    gap: 6,
  },
  editFieldLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  editRuleInput: {
    ...theme.typography.mobileBody,
    borderWidth: 0,
    borderRadius: theme.shapes.control,
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
    paddingVertical: 10,
    height: 54,
  },
  editSheetActions: {
    marginTop: 6,
    gap: 8,
  },
  editSecondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  editTextBtn: {
    minHeight: 44,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editTextBtnLabel: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
});

export default Receipt;
