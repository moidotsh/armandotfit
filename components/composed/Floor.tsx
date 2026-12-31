// components/composed/Floor.tsx
//
// THE FLOOR — the live session, the flagship (docs/architecture/
// interval-thesis.md §8). ONE scrollable document: the session
// board sits ABOVE the station as RULED ROWS under a hairline (name
// left · air · the done/target figure right — position is the
// order, the figure is the progress; status words and tiles are
// gone, and so is the board's title-row toggle: MAP is the board's
// ONE toggle), the station follows (name statement, TARGET whisper
// + THE COUNT figure — a filled ink "All sets done" tag once every
// planned set is logged, d24 — SWAP / REMOVE furniture — removing a
// station or a logged set confirms in a MobileDialog with a 400 ms
// double-tap guard on the confirm action), the ledger audits
// in ruled rows (ordinal left · air · weight × reps right), and THE
// LOGGER — THE ONE-FIELD INSTRUMENT — docks below it all under the
// screen's one 2px rule. THE LIVE FIGURE alternates by the current
// question: the rest clock while rest runs, the armed expression
// otherwise (the logger never scrolls away). The finish sheet lists
// the stations that logged sets but carry no verdict and rates them
// there, says which logged nothing, and never blocks Save (d24). The
// per-hand helper line on the dock ends in "Fix past sets" when the
// setup has logged per-hand rows (d25), and when the active station
// completes unrated the scroller moves once, without animation, so the
// rating row sits above the dock (d25): the question is on screen when
// it is asked.
//
// Self-sufficient: reads the workout store directly (no prop drilling
// of store actions) and composes useFloorSession for the draft
// lifecycle, stats, and prefills. Draft set rows exist only once
// logged (the armed-set model); a logged set is a done set, weight
// null → 0 (bodyweight) at commit.

import React, {useEffect, useMemo, useRef, useState, useCallback} from 'react';
import {
  Animated,
  AppState,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type ImageStyle,
  type TextStyle,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus } from '@tamagui/lucide-icons-2';
import {
  MobilePrimaryButton,
  MobileDialog,
} from '../MobilePremium';
import { useToast, useAppTheme } from '../../context';
import { queryKeys } from '../../lib/react-query';
import {
  navigateToExerciseDatabase,
  navigateToWorkoutDetail,
  replaceWithHome,
} from '../../navigation';
import {
  useLogWorkout,
  useFloorSession,
  useRestClock,
  useWeightUnit,
  usePartnerSession,
  usePartnerLoggedForMe,
} from '../../hooks';
import { toDisplayWeight, fromDisplayWeight, roundDisplayWeight, weightUnitLabel, formatVolumeWeight, weightStep, hapticImpactLight, hapticImpactMedium, hapticNotificationSuccess, hapticSelection, joinFacts, logger, type WeightUnit } from '../../utils';
import {
  useAuthStore,
  useWorkoutStore,
  useIsOnline,
  useDeloadStore,
  useSplitPreferenceStore,
  useProgramOverrideStore,
  buildLiveDraftSnapshot,
  syncHoldersWithRelabel,
  restoreMovedHolders,
  syncHoldersWithLoadBasis,
  restoreHoldersLoadBasis,
  type MovedHolders,
  type HolderLoadBasisSnapshot,
} from '../../stores';
import {
  WorkoutService,
  sessionSaveQueue,
  resolveLiveSlots,
  programWindows,
  derivePlan,
  derivePlanWithCurrentBlock,
  resolvePlanBand,
  applyDeloadToPlan,
  deriveSetupList,
  deriveSetupRecords,
  resolveStationUnit,
  resolveEachSide,
  sideWord,
  buildStationCopy,
  boardRowLabel,
  COPY_MIDDOT,
  COPY_MULTIPLY,
  COPY_RANGE_DASH,
  convertLoadForBasis,
  fromTotalLoadKg,
  rangeLabel,
  rowSetupLabel,
  rowLoadBasis,
  defaultLoadBasis,
  setupKey,
  partnerSwapsToday,
  swapTagName,
  totalLoadKg,
  currentStationIndex,
  SINGLE_IMPLEMENT_DUMBBELL_SLUGS,
  type BoardRowItem,
  type LoadBasis,
  type PlanResult,
  type PartnerSetLogArgs,
  type PartnerSwap,
  type PartnerSwapRead,
  type PendingPartnerSet,
  type StationCopy,
} from '../../services';
import { RepositoryErrorCode } from '../../utils/supabase';
import { SYSTEM_EXERCISES_BY_SLUG, plateUrl } from '../../shared/exercises';
import type { EffortRating, LoggedExerciseWithSets, SessionWithDetails } from '../../shared/types';
import { useSyncExternalStore } from 'react';
import { plateOffsetFor } from '../../shared/exercises/plateOffsets';
import { IS_WEB, injectPlateKeyframes, plateLoopCss } from '../../shared/exercises/plateLoop';
import {
  nextDefaultSessionMode,
  theme,
  MOBILE_CONTENT_WIDTH_STYLE,
  BLOCK_GAP,
  INTERVAL,
  PRESS_DIP,
  paperToothStyle
} from '../../constants';
import { TheLogger, basisSwitchNote, WHO_PARTNER_FALLBACK_TEXT, WHO_YOU_TEXT, WHO_SWITCH_HEIGHT, type RestLine } from './TheLogger';
import { SettingsSegment } from './SettingsShared';
import { TheCardioDock } from './TheCardioDock';
import {
  CARDIO_STATIONS,
  formatCardioDuration,
  formatCardioDistance,
  type CardioStationKey,
} from '../../shared/exercises/cardio';
import { RegisterLine } from './RegisterLine';
import { appBuildId } from './UpdateBanner';
import { StationLines, formatPartnerName } from './StationLines';
import { StationSets } from './StationSets';
import {
  SessionTimetable,
  type SessionTimetableCell,
  type SessionTimetableRow,
} from './SessionTimetable';
import { VerdictRow } from './VerdictRow';
import {
  SetupSheet,
  OFFLINE_FIRST_SETUP_MESSAGE,
  formatFirstSetupFloorNote,
  type FirstSetupRelabelOutcome,
} from './SetupSheet';
import {
  SetupRelabelSheet,
  SetupSentenceText,
  formatRelabelSetupDisplay,
  formatUndoSuccessText,
  type SetupLoadBasisOutcome,
  type SetupRelabelOutcome,
  type SetupRelabelRow,
} from './SetupRelabelSheet';
import { InkRail, SwapGlyph } from './InkRail';
import { NextStation } from './NextStation';

/** The armed set's editable values. */
interface Armed {
  weight: number | null;
  reps: number | null;
}

/** PREDICTIVE ARMING - the field the recent sets were actually changing:
 *  reps held while weight moved -> weight; weight held while reps moved
 *  -> reps. Two-set lookback; default weight. Shared by both sides of
 *  the station (the signed-in lifter's sets, the partner's). */
export function suggestArmFor(
  sets: ReadonlyArray<{ weight: number | null; reps: number | null }>,
): 'weight' | 'reps' {
  if (sets.length < 2) return 'weight';
  const a = sets[sets.length - 2];
  const b = sets[sets.length - 1];
  if (a.reps === b.reps && a.weight !== b.weight) return 'weight';
  if (a.weight === b.weight && a.reps !== b.reps) return 'reps';
  return 'weight';
}

type PendingStationRemove =
  | {
      kind: 'exercise';
      localId: string;
      name: string;
      count: number;
    }
  | {
      kind: 'cardio';
      localId: string;
      name: string;
      count: number;
    };

/**
 * Which set the remove dialog is confirming:
 *  - draft:   a set in my own local draft (removed from the draft);
 *  - mine:    a server row the partner typed into MY running session
 *             (deleted from my session);
 *  - partner: a server row in the partner's running session that I
 *             typed (deleted from her session);
 *  - queue:   a partner set still waiting in the offline queue (dropped
 *             from the queue, never written).
 */
interface PendingSetRemove {
  kind: 'draft' | 'mine' | 'partner' | 'queue';
  exerciseLocalId: string;
  setLocalId: string;
  position: number;
  summary: string;
}

type FloorContinuityNote =
  | {
      kind: 'relabeled';
      stationLocalId: string;
      outcome: FirstSetupRelabelOutcome;
      movedHolders: MovedHolders | null;
    }
  | {
      kind: 'restored';
      stationLocalId: string;
      message: string;
    }
  | {
      kind: 'offline';
      stationLocalId: string;
      message: string;
    }
  | {
      /** run 16 — the dock's link switched the station's basis. UNDO goes
       *  back to `previousBasis`; when the switch started a new station
       *  block, UNDO removes that block (while it has no sets) and
       *  returns to `previousStationLocalId`. */
      kind: 'basis';
      stationLocalId: string;
      message: string;
      previousBasis: LoadBasis;
      previousStationLocalId: string | null;
    };

/** Split a session board row into its movement name and optional setup sublabel. */
export function floorBoardRowParts(
  blocks: ReadonlyArray<BoardRowItem>,
  index: number,
): { label: string; sublabel: string | null; fullLabel: string } {
  const block = blocks[index];
  if (!block) return { label: '', sublabel: null, fullLabel: '' };
  const fullLabel = boardRowLabel(blocks, index);
  const setupPrefix = `${block.exerciseName} ${COPY_MIDDOT} `;
  const sublabel = fullLabel.startsWith(setupPrefix)
    ? fullLabel.slice(setupPrefix.length)
    : null;
  return { label: block.exerciseName, sublabel, fullLabel };
}

/** TRAIN TOGETHER (P2) - her queued sets on her side of the set row. */
export const PARTNER_SYNCING_TEXT = 'syncing';
const COMPACT_HEIGHT_BREAKPOINT = 667;
// Q14: stable empties, so the partner-swap memo does not churn.
const NO_SWAPS: PartnerSwapRead[] = [];
const NO_SWAP_IDS: string[] = [];
const COMPACT_TITLE_SIZE = 26;
const COMPACT_TITLE_LINE_HEIGHT = 28;
const REMOVE_CONFIRM_GUARD_MS = 400;
// d24 — one Not rated row in the finish sheet, top to bottom: the name
// line (mobileItemTitle, 24) + 4 air + the compact segment (1 + 44 + 1) +
// 12 air under it, measured 86 in Chrome. The list's cap is three rows on a
// 667-tall window and grows with the window; below 667 it gives back what
// the window lacks so the Save plate stays in the first view (design law
// 5). The chrome is the sheet's own fixed parts around the list at 375
// (measured in Chrome: with no list the plate's top sits at 461.5, i.e.
// 667 − 258 = 409 above the list's bottom edge); the optional Cardio fact
// row (56) and the no-sets line (31) are subtracted when they are shown.
const FINISH_UNRATED_ROW_HEIGHT = 86;
const FINISH_UNRATED_LIST_MAX_ROWS = 3;
const FINISH_UNRATED_LIST_FULL_HEIGHT = FINISH_UNRATED_LIST_MAX_ROWS * FINISH_UNRATED_ROW_HEIGHT;
const FINISH_SHEET_CHROME_HEIGHT = 409;
const FINISH_CARDIO_ROW_HEIGHT = 56;
const FINISH_NOSETS_LINE_HEIGHT = 31;

/**
 * The Not rated list's height cap for a window `height` tall, given the
 * sheet's optional extras (`cardioRow`, `noSetsLine`).
 */
export function finishUnratedListMaxHeight(
  windowHeight: number,
  extras: { cardioRow?: boolean; noSetsLine?: boolean } = {},
): number {
  const full = FINISH_UNRATED_LIST_FULL_HEIGHT;
  const chrome =
    FINISH_SHEET_CHROME_HEIGHT +
    (extras.cardioRow ? FINISH_CARDIO_ROW_HEIGHT : 0) +
    (extras.noSetsLine ? FINISH_NOSETS_LINE_HEIGHT : 0);
  const room = windowHeight - chrome;
  return Math.max(FINISH_UNRATED_ROW_HEIGHT, Math.min(full, room));
}

export function Floor() {
  const { colors, colorScheme } = useAppTheme();
  const { showToast } = useToast();
  const { height: windowHeight } = useWindowDimensions();
  const compact = windowHeight <= COMPACT_HEIGHT_BREAKPOINT;

  // THE WEIGHT UNIT — the display conversion (storage stays kg; the
  // armed values live in DISPLAY units and cross the store boundary
  // through fromDisplayWeight at log time). This is the LIFTER's unit;
  // a station's own unit (its setup's, else this one) is resolved once
  // per station below, beside the setup summaries the sheet lists.
  const unit = useWeightUnit();

  // Session lifecycle + stats + full 200-session cached history.
  const {
    draft,
    isSaving: storeSaving,
    sessionError,
    sessionSets,
    sessionKg,
    elapsed,
    history,
  } = useFloorSession();

  // THE REST CLOCK — recovery counts after every log (thesis §7);
  // while it runs the clock takes the logger's counter at the one
  // default interval (1:30). No tuning, no per-station memory — it
  // starts, it runs, it ends.
  const restClock = useRestClock();
  // The partner's own rest clock (owner, 2026-12-26): logging for Tina
  // runs HER rest, never visible on my side; switching back to her
  // shows what remains of it.
  const partnerRestClock = useRestClock('partner');

  // THE DELOAD WEEK — while set, the TARGET rests at the Rx low end
  // and the earned-load suggestion stays off (program stays TS-only;
  // this is UI-state).
  const deload = useDeloadStore((s) => s.active);

  // THE ANNOUNCEMENT LINE — the polite live region: screen readers
  // hear the log and the rest instrument's state changes (start,
  // settle) without a toast mid-set and without announcing every
  // countdown tick.
  const [announcement, setAnnouncement] = useState<string | null>(null);

  // Store actions — read directly, not drilled.
  const setSaving = useWorkoutStore((s) => s.setSaving);
  const setSessionError = useWorkoutStore((s) => s.setSessionError);
  const setDraftNotes = useWorkoutStore((s) => s.setDraftNotes);
  const resetSession = useWorkoutStore((s) => s.resetSession);
  const discardSession = useWorkoutStore((s) => s.discardSession);
  const toLogSessionDTO = useWorkoutStore((s) => s.toLogSessionDTO);
  const addSetToDraft = useWorkoutStore((s) => s.addSetToDraft);
  const removeSetFromDraft = useWorkoutStore((s) => s.removeSetFromDraft);
  const removeExerciseFromDraft = useWorkoutStore(
    (s) => s.removeExerciseFromDraft,
  );
  const appendDraftSlots = useWorkoutStore((s) => s.appendDraftSlots);
  const setDraftExerciseRating = useWorkoutStore((s) => s.setDraftExerciseRating);
  const draftSession = useWorkoutStore((s) => s.draft);
  const attachPartnerSession = useWorkoutStore((s) => s.attachPartnerSession);
  const detachPartnerSession = useWorkoutStore((s) => s.detachPartnerSession);
  const forceShareStation = useWorkoutStore((s) => s.forceShareStation);
  const programEdition = useSplitPreferenceStore((s) => s.edition);
  const setSplitPreference = useSplitPreferenceStore((s) => s.setPreference);
  const swapScope = useSplitPreferenceStore((s) => s.swapScope);
  const programOverrides = useProgramOverrideStore((s) => s.overrides);
  // THE OTHER WINDOW — the Floor's one big session: on a two-window
  // shape (the two-a-day edition, the HF generated board), the window
  // you did NOT start is one quiet link away (an 8pm AM offers PM —
  // rotation, not clock). Hidden once its stations ride the draft.
  const otherWindow =
    draftSession != null &&
    programWindows(draftSession.program).length === 2 &&
    draftSession.day != null &&
    !draftSession.adHoc
      ? draftSession.sessionMode === 'am'
        ? ('pm' as const)
        : ('am' as const)
      : null;
  const otherSlots =
    otherWindow && draftSession?.day != null
      ? resolveLiveSlots(draftSession.program, draftSession.day, otherWindow, programOverrides, programEdition)
      : [];
  const setDraftExerciseSetup = useWorkoutStore(
    (s) => s.setDraftExerciseSetup,
  );
  const insertSetupBlockAfter = useWorkoutStore(
    (s) => s.insertSetupBlockAfter,
  );
  const setDraftExerciseNote = useWorkoutStore(
    (s) => s.setDraftExerciseNote,
  );
  const swapDraftExercise = useWorkoutStore((s) => s.swapDraftExercise);
  const applyPartnerSwap = useWorkoutStore((s) => s.applyPartnerSwap);
  // CARDIO (pass C2): the machines' stations + their dock actions.
  const cardioDrafts = useWorkoutStore((s) => s.draft?.cardio) ?? [];
  const updateCardioArmed = useWorkoutStore((s) => s.updateCardioArmed);
  const commitCardioRow = useWorkoutStore((s) => s.commitCardioRow);
  const removeCardioRow = useWorkoutStore((s) => s.removeCardioRow);
  const removeCardioStation = useWorkoutStore((s) => s.removeCardioStation);

  // ONE dock slot, two instruments: the logger (iron) or the cardio
  // dock — the focus follows the last board tap, so ONE counter answers
  // ONE question at a time (the thesis's law, spent on instrument
  // choice). A cardio-only session opens focused on the machines.
  const [instrument, setInstrument] = useState<'iron' | 'cardio'>(() => {
    const d = useWorkoutStore.getState().draft;
    return d && d.exercises.length === 0 && d.cardio.length > 0 ? 'cardio' : 'iron';
  });
  const [activeCardioId, setActiveCardioId] = useState<string | null>(null);
  // The active machine defaults to the newest station (the adder's way
  // in lands focused on what it just added).
  const activeCardio =
    cardioDrafts.find((c) => c.localId === activeCardioId) ??
    cardioDrafts[cardioDrafts.length - 1] ??
    null;
  const cardioRowsTotal = cardioDrafts.reduce((n, c) => n + c.rows.length, 0);
  const cardioSecTotal = cardioDrafts.reduce(
    (n, c) => n + c.rows.reduce((m, r) => m + r.durationSec, 0),
    0,
  );

  // WHERE YOU LEFT OFF — a mount opens at the session's living edge
  // (the first station still owed sets, else the last): minimizing
  // and returning lands on the working station, never station one.
  // A fresh session's empty draft reads 0, which is right anyway.
  const [stationIndex, setStationIndex] = useState(() =>
    currentStationIndex(useWorkoutStore.getState().draft?.exercises ?? []),
  );
  // THE BOARD IS ASKED FOR, NEVER AMBIENT (the owner's correction):
  // collapsed by default — MAP reveals it, a row pick (or scrolling
  // away) folds it. Scrolling up shows nothing the user didn't ask
  // to see.
  const [mapCollapsed, setMapCollapsed] = useState(true);
  const [finishOpen, setFinishOpen] = useState(false);
  const [notesFocused, setNotesFocused] = useState(false);
  const [confirmAddWindow, setConfirmAddWindow] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [setupSheetOpen, setSetupSheetOpen] = useState(false);
  // The shared relabel sheet opened from the Floor's "Fix past sets"
  // (d22), landing on its LOAD BASIS section — from the setup sheet's
  // button and from the dock's helper line (d25), one handler.
  const [basisSheetOpen, setBasisSheetOpen] = useState(false);
  const basisHoldersRef = useRef<HolderLoadBasisSnapshot | null>(null);
  const openFixPastSets = useCallback(() => {
    setSetupSheetOpen(false);
    setBasisSheetOpen(true);
  }, []);
  const [pendingStationRemove, setPendingStationRemove] =
    useState<PendingStationRemove | null>(null);
  const stationRemoveOpenedAtRef = useRef(0);
  const [pendingSetRemove, setPendingSetRemove] =
    useState<PendingSetRemove | null>(null);
  const setRemoveOpenedAtRef = useRef(0);
  // THE FORM CHECK — the station's plate + cues; the reset lives in an
  // effect below (after `exercise` exists), closing all three when the
  // station changes.
  const [formOpen, setFormOpen] = useState(false);
  const [readingOpen, setReadingOpen] = useState(false);
  // The plate's hold state: one tap freezes the loop mid-frame, one
  // more releases it (a new station starts fresh). Web pauses through
  // animationPlayState; native stops the Animated loop in the effect
  // below.
  const [platePaused, setPlatePaused] = useState(false);
  // THE PLATE LOOP — the pair auto-animates: frame A holds ~1s,
  // crossfades to B, B holds ~1s, fades back. The movement reads as
  // a continuous range without any tap. Still-system compliant: the
  // fade is the opacity dip, nothing else moves.
  const plateBOpacity = useRef(new Animated.Value(0)).current;
  const plateLoop = useRef<Animated.CompositeAnimation | null>(null);
  const startPlateLoop = useCallback(() => {
    plateLoop.current?.stop();
    plateBOpacity.setValue(0);
    plateLoop.current = Animated.loop(
      Animated.sequence([
        Animated.timing(plateBOpacity, {
          toValue: 1,
          duration: 600,
          delay: 1000,
          useNativeDriver: false,
        }),
        Animated.timing(plateBOpacity, {
          toValue: 0,
          duration: 600,
          delay: 1000,
          useNativeDriver: false,
        }),
      ]),
    );
    plateLoop.current.start();
  }, [plateBOpacity]);
  const stopPlateLoop = useCallback(() => {
    plateLoop.current?.stop();
    plateBOpacity.setValue(0);
  }, [plateBOpacity]);
  const [armedByExercise, setArmedByExercise] = useState<
    Record<string, Armed>
  >({});
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const [continuityNote, setContinuityNote] = useState<FloorContinuityNote | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);

  const queryClient = useQueryClient();
  const authStatus = useAuthStore((s) => s.status);
  const authUserId = useAuthStore((s) => s.userId);
  const isAuthenticated = authStatus === 'authenticated' && Boolean(authUserId);
  const logMutation = useLogWorkout();
  const isSaving = storeSaving || logMutation.isPending;
  const isOnline = useIsOnline();

  // Reflect mutation state into the store so the UI shows saving state.
  useEffect(() => {
    setSaving(logMutation.isPending);
  }, [logMutation.isPending, setSaving]);

  // THE FINISH MOMENT (the atelier pass): the save's celebration is
  // the RECEIPT — the day's tonnage as a printed artifact under the
  // lifted curtain — plus the one success haptic you feel with the
  // screen off. The receipt is id-keyed, so the session resets one
  // beat BEHIND the navigation (the redirect is !id-guarded; there is
  // no window to race — the stranded-spinner lesson, honored).
  useEffect(() => {
    if (logMutation.isSuccess) {
      // THE ROTATION rides the SAVE, never the start — a discarded AM
      // is not under your belt, so it never flips the picker's
      // default. The window is read from the draft BEFORE the reset
      // below tears it down.
      const savedDraft = useWorkoutStore.getState().draft;
      if (savedDraft) {
        setSplitPreference({
          sessionMode: nextDefaultSessionMode(
            programWindows(savedDraft.program).length === 2,
            savedDraft.sessionMode,
          ),
        });
      }
      const savedId = logMutation.data?.id;
      showToast('success', 'Session saved');
      if (savedId) {
        hapticNotificationSuccess();
        navigateToWorkoutDetail(savedId);
        setTimeout(() => resetSession(), 50);
      } else {
        resetSession();
      }
    }
  }, [logMutation.isSuccess, logMutation.data, showToast, resetSession, setSplitPreference]);

  // Surface mutation errors via the store.
  useEffect(() => {
    if (logMutation.isError) {
      setSessionError(
        logMutation.error instanceof Error
          ? logMutation.error.message
          : 'Save failed',
      );
    }
  }, [logMutation.isError, logMutation.error, setSessionError]);

  // THE BOARD — one document, the board above the station. The
  // scroller opens AT the station (scrolled past the board); the MAP
  // chip and the board's rows are the two ways to move.
  const scrollRef = useRef<ScrollView>(null);
  const formBlockRef = useRef<View>(null);
  const formBlockYRef = useRef(0);
  const mapHeightRef = useRef(0);
  const userScrolledRef = useRef(false);
  // The opening phase ends for good after the hydration settle (or
  // the first MAP press / drag): the auto-jump must NEVER re-fire on
  // a later board-height change — a collapse would otherwise snap
  // the view back down to the station and fight the toggle.
  const openingSettledRef = useRef(false);
  const [mapHeight, setMapHeight] = useState(0);
  const [scrollerH, setScrollerH] = useState(0);
  useEffect(() => {
    if (mapHeight <= 0 || openingSettledRef.current) return;
    // Re-jump on every growth DURING THE OPENING: the board first
    // lays out before slot hydration fills its rows (and again when
    // the self-hosted faces settle), so the opening position follows
    // the FINAL height. A user who scrolled meanwhile owns the
    // position. After the settle timer completes once, the jump is
    // retired permanently.
    const jump = () => {
      if (!userScrolledRef.current) {
        scrollRef.current?.scrollTo({ y: mapHeightRef.current, animated: false });
      }
    };
    jump();
    const t = setTimeout(() => {
      jump();
      openingSettledRef.current = true;
    }, 650);
    return () => clearTimeout(t);
  }, [mapHeight]);

  // The scroller's position, for the MAP chip's toggle rule (at the
  // top the chip folds the board; anywhere else it reveals the board).
  const scrollYRef = useRef(0);
  const [atTop, setAtTop] = useState(true);
  // The reveal flight: a MAP reveal scrolls to the top, and the flight
  // itself passes y > 40 — the same zone the scroller reads as
  // "scrolling away". The guard holds the fold off until the flight
  // lands (y < 40) or the user takes the scroller by hand — without
  // it the reveal re-collapses the board mid-flight and MAP appears
  // to do nothing.
  const revealScrollingRef = useRef(false);
  const handleScroll = React.useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = event.nativeEvent.contentOffset.y;
      scrollYRef.current = y;
      setAtTop((prev) => {
        const next = y < 40;
        return prev === next ? prev : next;
      });
      if (revealScrollingRef.current) {
        if (y < 40) revealScrollingRef.current = false;
        return;
      }
      // Scrolling away folds an open board — but only once the
      // scroller has LEFT the board: a drag that is still inside the
      // board's own measured height keeps it open (scrolling down
      // through the board must not exit the board). Leaving the map
      // (past its height) still closes it — the board never lingers
      // as ambient content.
      if (y > Math.max(40, mapHeightRef.current)) setMapCollapsed(true);
    },
    [],
  );

  const exercises = draft?.exercises ?? [];
  // d24 — THE FINISH SHEET'S TWO LISTS, in session order: the stations that
  // logged at least one set and carry no verdict (the sheet rates them
  // there), and the stations that logged nothing at all (said, never
  // forced). Free stations (no Rx) are rated like any other: a verdict is
  // asked wherever a set was done.
  const unratedStations = exercises.filter((e) => e.sets.length > 0 && e.rating == null);
  const noSetsStations = exercises.filter((e) => e.sets.length === 0);
  // The other window's stations are missing until one of them rides
  // the draft (the ADD link's visibility rule).
  const otherMissing =
    otherSlots.length > 0 &&
    !exercises.some((e) => otherSlots.some((slot) => slot.exercise === e.exerciseSlug));
  const index = Math.min(stationIndex, Math.max(0, exercises.length - 1));
  const exercise = exercises[index] ?? null;
  const plateOffset = plateOffsetFor(exercise?.exerciseSlug ?? '');
  // The station's plate entry, hoisted: the loop effect reads it, the
  // HOW-TO panel renders it — one source, no drift.
  const plateEntry = exercise?.exerciseSlug
    ? SYSTEM_EXERCISES_BY_SLUG[exercise.exerciseSlug]
    : undefined;
  const platePaired = Boolean(plateEntry?.image && plateEntry?.imageB);
  const pickerExercise = draft?.exercises.find((e) => e.localId === pickerFor) ?? null;

  // THE FORM CHECK RESET — close the plate/cues when the station
  // changes (a mid-set reference never lingers into the next station).
  const formStationKey = exercise?.localId ?? null;
  const formStationRef = useRef<string | null>(formStationKey);
  if (formStationRef.current !== formStationKey) {
    formStationRef.current = formStationKey;
    setFormOpen(false);;
    setReadingOpen(false);
    setPlatePaused(false);
  }

  // THE PLATE LOOP WIRING — web injects the keyframes once (the same
  // rule Library's plate runs) and pauses through animationPlayState;
  // native has no CSS engine, so the loop lives here: running while
  // the HOW-TO shows a paired plate, stopped on pause, unmount, or
  // station change.
  injectPlateKeyframes();
  useEffect(() => {
    if (IS_WEB) return;
    if (!formOpen || !platePaired || platePaused) {
      stopPlateLoop();
      return;
    }
    startPlateLoop();
  }, [formOpen, platePaired, platePaused, startPlateLoop, stopPlateLoop]);

  // Opening the form check brings its block to the top of the scroll view;
  // closing it leaves the scroll position untouched.
  useEffect(() => {
    if (!formOpen) return;
    userScrolledRef.current = true;
    if (Platform.OS === 'web') {
      const node = formBlockRef.current as unknown as {
        scrollIntoView?: (opts: { block: 'start' }) => void;
      } | null;
      if (typeof node?.scrollIntoView === 'function') {
        node.scrollIntoView({ block: 'start' });
        return;
      }
    }
    scrollRef.current?.scrollTo({
      y: mapHeightRef.current + formBlockYRef.current,
      animated: true,
    });
  }, [formOpen]);

  // The program's own ask for this station: the SET count and the LOW
  // end of the rep range ("4×8-10" -> 4 sets, 8 reps) — the pips
  // draw the ask; the default arms to its low end.
  const targetRx = exercise?.targetRx ?? null;
  const targetSets = useMemo(() => {
    const head = targetRx?.split('×')[0]?.trim();
    const n = head ? parseInt(head, 10) : NaN;
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [targetRx]);
  const targetRepsLow = useMemo(() => {
    const hint = targetRx?.split('×')[1]?.trim();
    if (!hint) return null;
    const low = parseInt(hint.split(/[\u2013\u2014-]/)[0], 10);
    return Number.isFinite(low) && low > 0 ? low : null;
  }, [targetRx]);

  // The Rx ceiling ("4×8–10" → 10) — the double-progression bar.
  const targetRepsHigh = useMemo(() => {
    const hint = targetRx?.split('×')[1]?.trim();
    if (!hint) return null;
    const parts = hint.split(/[\u2013\u2014-]/);
    const high = parts.length > 1 ? parseInt(parts[1], 10) : parseInt(parts[0], 10);
    return Number.isFinite(high) && high > 0 ? high : null;
  }, [targetRx]);

  // The band (Q36 + Q37): the origin is the slot's Rx, else the lift's band
  // origin, else 8–10; the cap is the slot's `repsCap` (found by exercise
  // across the day's windows), else the band's cap. Resolved once, so every
  // plan read on the Floor — hers, the Next time lines, the copy — shares
  // the same two numbers (`resolvePlanBand`, services/setupPlan.ts).
  const { originRange, repsCap } = useMemo(() => {
    const slotCap =
      !exercise || draftSession?.day == null
        ? undefined
        : programWindows(draftSession.program)
            .flatMap((w) =>
              resolveLiveSlots(draftSession.program, draftSession.day!, w, programOverrides, programEdition),
            )
            .find((slot) => slot.exercise === exercise.exerciseSlug)?.repsCap;
    return resolvePlanBand({
      exerciseName: exercise?.exerciseName,
      originRange:
        targetRepsLow != null && targetRepsHigh != null ? [targetRepsLow, targetRepsHigh] : undefined,
      repsCap: slotCap,
    });
  }, [exercise?.exerciseSlug, exercise?.exerciseName, draftSession?.program, draftSession?.day, programOverrides, programEdition, targetRepsLow, targetRepsHigh]);

  // ── THE SETUP PLAN (per-setup replay over the full 200-session cache) ──
  // Weight, rep range, last-session line, and arming all derive from one
  // source of truth (`derivePlan` + `buildStationCopy`).

  // All setups for the current movement (feeds SetupSheet).
  const movementSetups = useMemo(
    () => (exercise ? deriveSetupList(history, exercise.exerciseName) : []),
    [history, exercise?.exerciseName],
  );

  // THE STATION UNIT - resolved once per station: the unit the lifter
  // chose on the station (run 18, the draft's loadUnit), else the setup's
  // own unit (the unit printed on its equipment, the unit of its most
  // recent row, from the summaries the sheet lists), else the lifter's.
  // Every figure and every step of this station converts through it;
  // the plan itself keeps working in kilograms and total load.
  const stationUnit = useMemo(() => {
    if (!exercise) return unit;
    const key = setupKey(exercise.exerciseName, exercise.setupLabel);
    const setupUnit = movementSetups.find((item) => item.key === key)?.unit ?? null;
    return resolveStationUnit(exercise.loadUnit ?? setupUnit, unit);
  }, [movementSetups, exercise?.exerciseName, exercise?.setupLabel, exercise?.loadUnit, unit]);

  // THE STATION'S SIDES (run 20a) - resolved once per station: the value
  // chosen on the station (none until run 20b), else the setup's most
  // recent row's stored fact, else the lift's default from the catalog.
  // The caption names it with the lift's word (`sideWord`) and the live
  // tonnage counts both sides; the plan and the records never read it.
  const stationEachSide = useMemo(() => {
    if (!exercise) return false;
    const key = setupKey(exercise.exerciseName, exercise.setupLabel);
    const setupValue = movementSetups.find((item) => item.key === key)?.eachSide ?? null;
    return resolveEachSide(exercise.eachSide ?? setupValue, plateEntry);
  }, [movementSetups, exercise?.exerciseName, exercise?.setupLabel, exercise?.eachSide, plateEntry]);
  const stationSideWord = useMemo(
    () => (plateEntry ? sideWord(plateEntry) : 'each side'),
    [plateEntry],
  );
  const stationSide = stationEachSide
    ? { eachSide: true, side: stationSideWord }
    : null;

  const toArmed = (kg: number | null) =>
    kg == null ? null : roundDisplayWeight(toDisplayWeight(kg, stationUnit));

  const stepKg = fromDisplayWeight(weightStep(stationUnit), stationUnit);
  const rawPlan = useMemo(() => {
    if (!exercise) return null;
    return derivePlan({
      sessions: history,
      exerciseName: exercise.exerciseName,
      setupLabel: exercise.setupLabel,
      loadBasis: exercise.loadBasis,
      originRange,
      stepKg,
      repsCap,
      deload,
    });
  }, [
    history,
    repsCap,
    exercise?.exerciseName,
    exercise?.setupLabel,
    exercise?.loadBasis,
    originRange[0],
    originRange[1],
    stepKg,
    deload,
  ]);
  const plan = useMemo(
    () => (rawPlan ? applyDeloadToPlan(rawPlan, originRange, deload) : null),
    [rawPlan, originRange[0], originRange[1], deload],
  );

  const formatDisplayWeight = (kg: number | null): string | null =>
    kg == null ? null : String(roundDisplayWeight(toDisplayWeight(kg, stationUnit)));

  const buildCopyForPlan = (
    targetPlan: PlanResult,
    targetExercise: NonNullable<typeof exercise>,
  ) =>
    buildStationCopy({
      setupLabel: targetExercise.setupLabel,
      last: targetPlan.last
        ? {
            weightDisplay: formatDisplayWeight(targetPlan.last.weightKg) ?? '-',
            reps: targetPlan.last.reps,
            range: targetPlan.last.range,
            rating: targetPlan.last.rating,
            at: targetPlan.last.at,
          }
        : null,
      stall: targetPlan.stall,
      originRange,
      rangeWas: targetPlan.rangeWas,
      today: {
        weightDisplay: formatDisplayWeight(targetPlan.today.weightKg),
        range: targetPlan.today.range,
        reason: targetPlan.today.reason,
        prevRange: targetPlan.today.prevRange,
      },
      stepDisplay: String(weightStep(stationUnit)),
      unit: stationUnit,
      targetSets: targetSets > 0 ? targetSets : null,
      loadBasis: targetExercise.loadBasis,
      side: stationSide,
      nowMs: Date.now(),
    });

  const stationCopy = useMemo(() => {
    if (!exercise || !plan) return null;
    return buildCopyForPlan(plan, exercise);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercise?.setupLabel, exercise?.loadBasis, plan, stationUnit, targetSets, stationSide]);

  // ── THE PARTNER'S SIDE OF THE STATION (TRAIN TOGETHER, P2) ─────────────
  // One station, two lifters. The switch shows while the partner's
  // running session is attached (DraftSession.partnerSessionId, set by the
  // way in) and runs; on her side every fact is HERS, read from her rows
  // and never copied (D2): her unit (her today row's, else her setup's
  // most recent row's, else her profile's), her setup's basis and sides
  // (her today lift, else her setup's most recent row, else the lift's
  // defaults), her plan (derivePlan over her history). Nothing of hers
  // enters the draft but a swap on a shared station (Q14, by her own
  // hand); nothing of the signed-in lifter's enters her write.
  const partner = usePartnerSession();
  const partnerAttachedId = draftSession?.partnerSessionId ?? null;
  const partnerAttached = partnerAttachedId != null;
  // Q6, the switch appears by itself: the intent set by the way in on
  // Home. While it stands and nothing is attached, the Floor attaches
  // the partner's session the moment the context says it runs (Q5's
  // re-read brings the news within 20 seconds, no tap, no app switch),
  // and prints one muted line while it does not. The detach clears
  // the intent with the attach, so nothing re-attaches on its own.
  const trainTogetherWanted = draftSession?.trainTogetherWanted ?? false;
  // Attached: the partner's running session is the one the draft holds.
  // The switch shows only then; on her side (`onPartnerSide`) the dock
  // is hers. Every station opens on You.
  const [whoByStation, setWhoByStation] = useState<Record<string, 'you' | 'partner'>>({});
  const [partnerRatingPending, setPartnerRatingPending] = useState<Record<string, EffortRating | null>>({});
  // Q46 (owner, 2026-12-26): the swap-scope question asked again at the
  // moment of the swap — "doesn't prompt me if I'm swapping for both of
  // us". A shared attached station swapped while the remembered scope is
  // "Just me" opens this prompt instead of silently dropping the partner
  // switch on the new lift.
  const [swapBothPrompt, setSwapBothPrompt] = useState<{
    targetLocalId: string;
    next: { exerciseName: string; exerciseSlug: string };
    fromName: string;
    partnerSessionId: string | null;
    position: number;
    setupLabel: string | null;
    loadBasis: LoadBasis;
    loadUnit: WeightUnit | null;
    eachSide: boolean | null;
  } | null>(null);
  const partnerRunning =
    partnerAttached && partner.known && partner.session != null && partner.session.id === partnerAttachedId;
  const attached = partnerAttached && partnerRunning;
  // THE BOARD'S LIFTER (owner, 2026-12-28): the segment on the board's
  // fact line, You | the partner, only while attached; the detach puts
  // the board back on You.
  const [boardLifter, setBoardLifter] = useState<'you' | 'partner'>('you');
  useEffect(() => {
    if (!attached) setBoardLifter('you');
  }, [attached]);
  const boardOnPartner = attached && boardLifter === 'partner';
  const who: 'you' | 'partner' =
    attached && exercise ? (whoByStation[exercise.localId] ?? 'you') : 'you';
  const onPartnerSide = attached && who === 'partner';
  const sideRestClock = onPartnerSide ? partnerRestClock : restClock;
  const partnerName = formatPartnerName(partner.name ?? WHO_PARTNER_FALLBACK_TEXT);
  // Rest complete and its one MEDIUM pulse fire for either clock, the
  // announcement naming whose (owner, 2026-12-27: hers settled in silence
  // since it became a second clock). Each log path pre-advances its own
  // ref so its Set logged announcement stands; hers fires whether or not
  // her side is on screen (owner confirmed).
  const restPrevRef = useRef({ active: false, settled: false });
  const partnerRestPrevRef = useRef({ active: false, settled: false });
  useEffect(() => {
    const prev = restPrevRef.current;
    const partnerPrev = partnerRestPrevRef.current;
    if (restClock.active && !prev.active) {
      setAnnouncement(`Rest ${restClock.readout}`);
    } else if (restClock.settled && !prev.settled) {
      setAnnouncement('Rest complete');
      // The settle pulse - the one MEDIUM impact in the grammar (the
      // atelier pass): rest is over, the next set is yours - grace you
      // feel with the screen off.
      hapticImpactMedium();
    }
    if (partnerRestClock.settled && !partnerPrev.settled) {
      setAnnouncement(`${partnerName}'s rest complete`);
      hapticImpactMedium();
    }
    restPrevRef.current = { active: restClock.active, settled: restClock.settled };
    partnerRestPrevRef.current = {
      active: partnerRestClock.active,
      settled: partnerRestClock.settled,
    };
  }, [
    restClock.active,
    restClock.settled,
    restClock.readout,
    partnerRestClock.active,
    partnerRestClock.settled,
    partnerName,
  ]);
  const activeLocalIdForPartner = exercise?.localId ?? '';
  const movementName = exercise?.exerciseName.trim().toLowerCase() ?? '';

  const partnerLiftsToday: LoggedExerciseWithSets[] = useMemo(
    () =>
      partnerAttached && exercise && partner.session
        ? partner.session.exercises.filter(
            (lift) => lift.exerciseName.trim().toLowerCase() === movementName,
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [partnerAttached, partner.session, movementName],
  );
  const partnerSetups = useMemo(
    () => (partnerAttached && exercise ? deriveSetupList(partner.history, exercise.exerciseName) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [partnerAttached, partner.history, movementName],
  );
  // The setup facts chosen on her side of the SETUP sheet, per station;
  // absent, her today lift decides, else her history, else the station.
  const [partnerSetupChoice, setPartnerSetupChoice] = useState<
    Record<string, { setupLabel: string | null; loadBasis: LoadBasis; eachSide: boolean }>
  >({});

  const partnerStation = useMemo(() => {
    if (!partnerAttached || !exercise) return null;
    const choice = partnerSetupChoice[activeLocalIdForPartner];
    const todayLifts = partnerLiftsToday;
    const latestToday = todayLifts[todayLifts.length - 1] ?? null;
    const recentSummary = partnerSetups[0] ?? null;
    // Her live draft's station for this movement (Q47b, republished on
    // every change) is her side's truth ahead of her history; a lift
    // logged today still wins over both (owner, 2026-12-28).
    const liveStation =
      partner.session?.liveDraft?.stations.find(
        (st) => st.exerciseName.trim().toLowerCase() === movementName,
      ) ?? null;
    const setupLabel =
      choice?.setupLabel !== undefined
        ? choice.setupLabel
        : latestToday
          ? rowSetupLabel(latestToday)
          : (liveStation?.setupLabel ?? recentSummary?.label ?? exercise.setupLabel);
    const forLabel = partnerSetups.find((item) => item.key === setupKey(exercise.exerciseName, setupLabel)) ?? null;
    const todayForLabel = todayLifts.find((lift) => rowSetupLabel(lift) === setupLabel) ?? null;
    const loadBasis: LoadBasis =
      choice?.loadBasis ??
      (todayForLabel
        ? rowLoadBasis(todayForLabel)
        : (liveStation?.loadBasis ??
          forLabel?.basis ??
          defaultLoadBasis({
            slug: plateEntry?.slug ?? exercise.exerciseSlug,
            name: exercise.exerciseName,
            modality: plateEntry?.modality ?? '',
          })));
    const unit = resolveStationUnit(
      todayForLabel?.loadUnit ?? liveStation?.loadUnit ?? forLabel?.unit ?? null,
      partner.unit,
    );
    const eachSide = resolveEachSide(
      choice?.eachSide ?? todayForLabel?.eachSide ?? liveStation?.eachSide ?? forLabel?.eachSide ?? null,
      plateEntry,
    );
    return { setupLabel, loadBasis, unit, eachSide, lift: todayForLabel };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerAttached, partnerSetupChoice, partnerLiftsToday, partnerSetups, partner.unit, activeLocalIdForPartner, plateEntry, partner.session?.liveDraft]);

  // Q47b: the partner's own live draft snapshot for this station (her
  // own sets and rating, before she taps Finish).
  const partnerLiveStation = useMemo(() => {
    if (!partnerAttached || !exercise) return null;
    const stations = partner.session?.liveDraft?.stations ?? [];
    return (
      stations.find(
        (st) =>
          st.exerciseName.trim().toLowerCase() === movementName &&
          (st.setupLabel ?? null) === (partnerStation?.setupLabel ?? null),
      ) ??
      stations.find((st) => st.exerciseName.trim().toLowerCase() === movementName) ??
      null
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerAttached, partner.session?.liveDraft, exercise, movementName, partnerStation?.setupLabel]);
  const partnerUnit = partnerStation?.unit ?? partner.unit;
  const partnerStepKg = fromDisplayWeight(weightStep(partnerUnit), partnerUnit);
  const partnerSide = partnerStation?.eachSide
    ? { eachSide: true, side: stationSideWord }
    : null;
  const toPartnerArmed = (kg: number | null) =>
    kg == null ? null : roundDisplayWeight(toDisplayWeight(kg, partnerUnit));
  const formatPartnerWeight = (kg: number | null): string | null =>
    kg == null ? null : String(roundDisplayWeight(toDisplayWeight(kg, partnerUnit)));

  const partnerPlan = useMemo(() => {
    if (!partnerAttached || !exercise || !partnerStation) return null;
    return derivePlan({
      sessions: partner.history,
      exerciseName: exercise.exerciseName,
      setupLabel: partnerStation.setupLabel,
      loadBasis: partnerStation.loadBasis,
      originRange,
      stepKg: partnerStepKg,
      repsCap,
      deload: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerAttached, partner.history, partnerStation, originRange[0], originRange[1], partnerStepKg]);

  const buildPartnerCopy = (targetPlan: PlanResult): StationCopy =>
    buildStationCopy({
      setupLabel: partnerStation?.setupLabel ?? null,
      last: targetPlan.last
        ? {
            weightDisplay: formatPartnerWeight(targetPlan.last.weightKg) ?? '-',
            reps: targetPlan.last.reps,
            range: targetPlan.last.range,
            rating: targetPlan.last.rating,
            at: targetPlan.last.at,
          }
        : null,
      stall: targetPlan.stall,
      originRange,
      rangeWas: targetPlan.rangeWas,
      today: {
        weightDisplay: formatPartnerWeight(targetPlan.today.weightKg),
        range: targetPlan.today.range,
        reason: targetPlan.today.reason,
        prevRange: targetPlan.today.prevRange,
      },
      stepDisplay: String(weightStep(partnerUnit)),
      unit: partnerUnit,
      targetSets: targetSets > 0 ? targetSets : null,
      loadBasis: partnerStation?.loadBasis ?? 'total',
      side: partnerSide,
      nowMs: Date.now(),
    });

  const partnerStationCopy = useMemo(
    () => (partnerAttached && partnerPlan ? buildPartnerCopy(partnerPlan) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [partnerAttached, partnerPlan, partnerUnit, targetSets, partnerSide],
  );

  // The station lines' partner figures: hers, in her unit, the unit named
  // when it differs from the signed-in lifter's (run 19's rule); a lift
  // she does not have reads `Tina not today` on both rows.
  // TRAIN TOGETHER (P4): the figures come from the SAME derived plan the
  // dock uses on her side (derivePlan over her history), so they print on
  // the first paint of the station - before any write of ours creates a
  // row for the lift in her running session - and follow every refresh.
  // Her rows today are not the test (they exist only once a set is
  // logged): no history of hers for the lift is.
  const partnerUnitWord = partnerUnit !== stationUnit ? ` ${partnerUnit}` : '';
  const partnerLines = useMemo(() => {
    if (!partnerAttached || !exercise || !partnerPlan) return null;
    const last = partnerPlan.last;
    if (!last) return { name: partnerName, last: null, today: null };
    const todayRange = partnerPlan.today.reason === 'deload'
      ? String(partnerPlan.today.range[0])
      : rangeLabel(partnerPlan.today.range);
    return {
      name: partnerName,
      last: last
        ? `${formatPartnerWeight(last.weightKg) ?? '-'}${partnerUnitWord} ${COPY_MULTIPLY} ${last.reps}`
        : null,
      today: partnerPlan.today.reason === 'first_time'
        ? `${targetSets > 0 ? targetSets : '-'} ${COPY_MULTIPLY} ${todayRange}`
        : `${formatPartnerWeight(partnerPlan.today.weightKg) ?? '-'}${partnerUnitWord} ${COPY_MULTIPLY} ${todayRange}`,
      stallLine: partnerStationCopy?.stallLine?.replace(/( at [\d.]+) /, `$1${partnerUnitWord} `) ?? null,
      rangeWas: partnerStationCopy?.rangeWas ?? null,
      nudgeLine: partnerStationCopy?.nudgeLine ?? null,
      rated: partnerStation?.lift?.rating != null || partnerRatingPending[activeLocalIdForPartner] != null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerAttached, partnerPlan, partnerName, partnerUnitWord, targetSets, partnerStationCopy]);

  // Her sets today for this lift (her running session's rows), plus the
  // ones the phone queued for her (D6: shown as pending, `syncing`).
  const partnerPendingCount = useSyncExternalStore(
    (onChange) => sessionSaveQueue.subscribe(onChange),
    () =>
      partnerAttachedId == null
        ? 0
        : sessionSaveQueue
            .getAll()
            .filter((item) => item.kind === 'partner-set' && item.args.sessionId === partnerAttachedId).length,
    () => 0,
  );
  const partnerPendingItems = useMemo<PendingPartnerSet[]>(() => {
    if (partnerAttachedId == null || !exercise || !partnerStation) return [];
    return sessionSaveQueue
      .getAll()
      .filter(
        (item): item is Extract<typeof item, { kind: 'partner-set' }> =>
          item.kind === 'partner-set' &&
          item.args.sessionId === partnerAttachedId &&
          item.args.exercise.exerciseName === exercise.exerciseName &&
          (item.args.setup.setupLabel ?? null) === partnerStation.setupLabel,
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerPendingCount, partnerAttachedId, partnerStation, movementName]);
  const partnerPendingSets = useMemo<PartnerSetLogArgs[]>(
    () => partnerPendingItems.map((item) => item.args),
    [partnerPendingItems],
  );
  const partnerServerSets = partnerStation?.lift?.sets ?? [];
  const partnerLoggedSets = [
    ...partnerServerSets,
    ...(partnerLiveStation?.sets ?? []).map((set, i) => ({
      id: `live-${i}`,
      loggedExerciseId: `live-${i}`,
      position: partnerServerSets.length + i + 1,
      reps: set.reps,
      weight: set.weight,
      note: set.note ?? null,
    })),
  ];
  const partnerSetCount = partnerLoggedSets.length + partnerPendingSets.length;
  // Shared stations only: the switch, her due set and her writes exist
  // only where her session holds this station's lift - shared by hand
  // (forcedSharedMovements, owner 2026-12-28), on her live draft
  // (Q47b, republished on every change: the truth about her stations, so
  // a missing plan never reads not today - owner, 2026-12-28), on her
  // plan (Q15, from the moment she starts) or, with no plan at all, as a
  // logged lift (an older session).
  const partnerHasStation = (name: string) =>
    (draftSession?.forcedSharedMovements ?? []).includes(name) ||
    (partner.session?.liveDraft?.stations ?? []).some(
      (st) => st.exerciseName.trim().toLowerCase() === name,
    ) ||
    (partner.plan ?? []).some((s) => s.exerciseName.trim().toLowerCase() === name) ||
    ((partner.plan ?? []).length === 0 && partnerLiftsToday.length > 0);
  const sharedStation = attached && partnerHasStation(movementName);

  // A STATION OUT OF SYNC (owner, 2026-12-28): the draft holds her
  // session, yet the station is not shared - no read of her session ever
  // answered, or the read holds no trace of this lift. The station lines
  // say why and offer the two ways back. Never mid-read (the block must
  // not blink under a re-read, so a failed last read keeps it), never
  // before the link is read, and the frame in which her session ENDED
  // (a read answered, no session) is the detach's.
  const stationOutOfSync =
    partnerAttached &&
    partner.partnerId != null &&
    (attached
      ? !partnerHasStation(movementName)
      : !partner.known && (!partner.loading || partner.lastError != null));
  // The reason, from the reads: no session read / plan missing or
  // empty / otherwise.
  const stationOutOfSyncReason =
    partner.session == null
      ? 'Her session is not being read.'
      : (partner.plan ?? []).length === 0
        ? 'Her plan is not on her session yet.'
        : 'She does not have this lift today.';

  // THE PARTNER'S SETS IN MY OWN SESSION, LIVE (owner, 2026-12-26): his
  // phone writes sets into my running session (logged_by = him); they
  // read back here and stand as done sets on my station, so I see what
  // he logged for me while I stand at the bench.
  const ownPartnerLiftsFull = usePartnerLoggedForMe(
    draftSession?.serverSessionId ?? null,
    true,
  );
  const ownPartnerLifts = ownPartnerLiftsFull.lifts;
  const reloadOwnPartnerLifts = ownPartnerLiftsFull.reload;
  const myPartnerLoggedLifts = useMemo(
    () =>
      exercise
        ? ownPartnerLifts.filter(
            (lift) => lift.exerciseName.trim().toLowerCase() === movementName,
          )
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exercise, ownPartnerLifts, movementName],
  );
  const myPartnerLoggedSets = useMemo(
    () => myPartnerLoggedLifts.flatMap((lift) => lift.sets),
    [myPartnerLoggedLifts],
  );
  // The sets the partner logged into MY session, across stations (they
  // count toward the finish sheet and the finish gate: nothing to insert
  // for them, the server already holds them).
  const partnerLoggedNames = useMemo(
    () =>
      new Set(
        ownPartnerLifts
          .filter((lift) => lift.sets.length > 0)
          .map((lift) => lift.exerciseName.trim().toLowerCase()),
      ),
    [ownPartnerLifts],
  );
  const partnerLoggedSetCount = useMemo(
    () => ownPartnerLifts.reduce((n, lift) => n + lift.sets.length, 0),
    [ownPartnerLifts],
  );
  // Discard tells the truth (owner, 2026-12-28): the server row goes
  // with its sets, his included - the confirmation names them.
  const discardConfirmLabel =
    partnerLoggedSetCount > 0
      ? `Tap again: deletes the ${partnerLoggedSetCount} ${partnerLoggedSetCount === 1 ? 'set' : 'sets'} ${partnerName} logged`
      : null;
  const finishSets = sessionSets + partnerLoggedSetCount;
  const myPartnerRating = useMemo(
    () =>
      myPartnerLoggedLifts.length > 0
        ? (myPartnerLoggedLifts[myPartnerLoggedLifts.length - 1].rating ?? null)
        : null,
    [myPartnerLoggedLifts],
  );

  // Q47b: my running draft as ONE snapshot on my session row - the
  // linked partner reads my own live sets and rating from the running-
  // session read (one small write per draft change, debounced). Only
  // with a linked partner and a server session; the finish path is
  // untouched and endSession clears it. The snapshot is the store's
  // builder - the same shape the server open puts on the new row - plus
  // the build that publishes it, so her phone can compare builds.
  const liveDraftSnapshot = useMemo(
    () => ({ ...buildLiveDraftSnapshot(draftSession?.exercises), build: appBuildId() }),
    [draftSession?.exercises],
  );
  const liveDraftKey = JSON.stringify(liveDraftSnapshot);
  useEffect(() => {
    const serverSessionId = draftSession?.serverSessionId ?? null;
    if (!partner.partnerId || !serverSessionId) return;
    const timer = setTimeout(() => {
      void WorkoutService.publishLiveDraft(serverSessionId, liveDraftSnapshot);
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partner.partnerId, draftSession?.serverSessionId, liveDraftKey]);

  // Q15: the plan republishes on every return to the front - a publish
  // that died (offline, refused, a swap while the socket was down)
  // heals without a tap, so the partner's same-day check never reads a
  // stale plan. Fire and forget, as the publish is.
  // Owner, 2026-12-28: the live draft rides along, and once on mount -
  // a publish that died (a reload, a refused write) heals with no draft
  // change, so her stations never sit stale until the next set. Reads
  // the store fresh, as the plan republish does; the partner link it
  // guards on too, from this ref (the listener registers once).
  const partnerIdRef = useRef(partner.partnerId);
  partnerIdRef.current = partner.partnerId;
  useEffect(() => {
    const republishLiveDraft = () => {
      const draft = useWorkoutStore.getState().draft;
      if (!partnerIdRef.current || !draft?.serverSessionId) return;
      void WorkoutService.publishLiveDraft(draft.serverSessionId, {
        ...buildLiveDraftSnapshot(draft.exercises),
        build: appBuildId(),
      });
    };
    republishLiveDraft();
    // r4-exempt: the subscription is removed in the cleanup right below (the paired remove, by the subscription's own handle).
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      useWorkoutStore.getState().republishSessionPlan();
      republishLiveDraft();
    });
    return () => subscription.remove();
  }, []);

  // Q46: the one apply path for a mid-workout swap ("both" also writes
  // the tagged row into the partner's running session).
  const applySessionSwap = (
    args: {
      targetLocalId: string;
      next: { exerciseName: string; exerciseSlug: string };
      fromName: string;
      partnerSessionId: string | null;
      position: number;
      setupLabel: string | null;
      loadBasis: LoadBasis;
      loadUnit: WeightUnit | null;
      eachSide: boolean | null;
    },
    scope: 'me' | 'both',
  ) => {
    const partnerSessionId = args.partnerSessionId;
    if (scope === 'both' && partnerSessionId) {
      const swap: PartnerSwap = {
        position: args.position,
        fromName: args.fromName,
        toName: args.next.exerciseName,
        setupLabel: args.setupLabel,
        loadBasis: args.loadBasis,
        loadUnit: args.loadUnit,
        eachSide: args.eachSide,
      };
      // Her row is written behind the own swap and never silently lost
      // (owner, 2026-12-28): a write the wire did not take is queued
      // for the next flush and said; a refusal is said as an error.
      void WorkoutService.recordPartnerSwap(partnerSessionId, swap).then((res) => {
        if (res.success) return;
        if (
          res.error.code === RepositoryErrorCode.NETWORK_ERROR ||
          res.error.code === RepositoryErrorCode.UNKNOWN
        ) {
          sessionSaveQueue.enqueuePartnerSwap(partnerSessionId, swap);
          showToast('warning', 'Swap saved, syncs when back online');
        } else {
          showToast('error', res.error.message);
        }
      });
    }
    swapDraftExercise(args.targetLocalId, args.next, history);
    showToast('success', args.next.exerciseName);
  };

  // Q14: a swap she made on a station I share. Pending while my station
  // still holds the old lift; after it applies the note follows the
  // remembered row (the station now holds the new lift). It leaves with
  // her session.
  const appliedSwapIds = draftSession?.appliedPartnerSwapIds ?? NO_SWAP_IDS;
  // Q47: a Both of us swap made on the partner's phone lands as a
  // tagged row in MY session; ownPartnerLifts reads it back (logged_by =
  // partner), so my station carries the swap too. The partner's session
  // swaps stay the other side of the same read.
  const partnerSwaps = exercise
    ? [
        ...(attached ? partnerSwapsToday(partner.session) : NO_SWAPS),
        ...partnerSwapsToday({ exercises: ownPartnerLifts }),
      ]
    : NO_SWAPS;
  const partnerSwap = useMemo(
    () =>
      partnerSwaps.find(
        (swap) =>
          swapTagName(swap.fromName) === movementName && !appliedSwapIds.includes(swap.rowId),
      ) ??
      partnerSwaps.find(
        (swap) => swapTagName(swap.toName) === movementName && appliedSwapIds.includes(swap.rowId),
      ) ??
      null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [partnerSwaps, movementName, appliedSwapIds],
  );
  const partnerSwapPending = partnerSwap != null && !appliedSwapIds.includes(partnerSwap.rowId);
  const carryPartnerSwap = useCallback(() => {
    if (!partnerSwap) return;
    applyPartnerSwap(exercise!.localId, partnerSwap.toName, partnerSwap.rowId, history);
  }, [partnerSwap, applyPartnerSwap, exercise, history]);
  // Never over a set I logged on the old lift: the note's Swap does it.
  useEffect(() => {
    if (!partnerSwapPending || (exercise?.sets.length ?? 0) > 0) return;
    carryPartnerSwap();
  }, [partnerSwapPending, exercise, carryPartnerSwap]);
  const partnerSetDue = sharedStation && targetSets > 0 && partnerSetCount < targetSets;
  // Who typed her station's server lift: only the writer may take a set
  // back from her session through the partner policy (her own live draft
  // is hers alone, so those cells carry no X here).
  const partnerLiftMine =
    partnerStation?.lift?.loggedBy != null && partnerStation.lift.loggedBy === authUserId;
  const partnerSetItems = useMemo(() => {
    const server = partnerServerSets.map((set) => ({
      localId: set.id,
      position: set.position,
      displayWeight: formatPartnerWeight(set.weight) ?? '0',
      reps: set.reps,
      isRecord: false,
      removable: partnerLiftMine,
    }));
    const live = (partnerLiveStation?.sets ?? []).map((set, i) => ({
      localId: `live-${i}`,
      position: server.length + i + 1,
      displayWeight: formatPartnerWeight(set.weight) ?? '0',
      reps: set.reps,
      isRecord: false,
      removable: false,
    }));
    const pending = partnerPendingItems.map((item, i) => ({
      localId: item.id,
      position: server.length + live.length + i + 1,
      displayWeight: formatPartnerWeight(item.args.set.weight ?? 0) ?? '0',
      reps: item.args.set.reps,
      isRecord: false,
      removable: true,
    }));
    return [...server, ...live, ...pending];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerServerSets, partnerLiveStation, partnerPendingItems, partnerUnit, partnerLiftMine]);

  // Projected next-session prescription once the station has a rating and
  // at least one filled set, derived through the one plan ladder.
  const nextStationCopy = useMemo(() => {
    if (!exercise || !exercise.rating) return null;
    const filledSets = exercise.sets.filter(
      (s) => s.weight != null && s.reps != null,
    );
    if (filledSets.length === 0) return null;
    const projectedRaw = derivePlanWithCurrentBlock({
      sessions: history,
      currentBlock: {
        exerciseName: exercise.exerciseName,
        setupLabel: exercise.setupLabel,
        loadBasis: exercise.loadBasis,
        rating: exercise.rating,
        sets: filledSets,
      },
      exerciseName: exercise.exerciseName,
      setupLabel: exercise.setupLabel,
      loadBasis: exercise.loadBasis,
      originRange,
      repsCap,
      stepKg,
      deload,
    });
    const projected = applyDeloadToPlan(projectedRaw, originRange, deload);
    if (projected.today.reason === 'first_time') return null;
    return buildCopyForPlan(projected, exercise);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    history,
    exercise,
    originRange[0],
    originRange[1],
    repsCap,
    stepKg,
    deload,
    stationUnit,
    targetSets,
  ]);

  // Her Next time line: her block (her rating and her filled sets today)
  // through the one plan ladder, over her history.
  const partnerNextCopy = useMemo(() => {
    const lift = partnerStation?.lift;
    const rating =
      lift?.rating ??
      partnerRatingPending[activeLocalIdForPartner] ??
      partnerLiveStation?.rating ??
      null;
    if (!partnerAttached || !exercise || !partnerStation || !rating) return null;
    const filledSets = partnerLoggedSets.filter((set) => set.weight != null && set.reps != null);
    if (filledSets.length === 0) return null;
    const projectedRaw = derivePlanWithCurrentBlock({
      sessions: partner.history,
      currentBlock: {
        exerciseName: exercise.exerciseName,
        setupLabel: partnerStation.setupLabel,
        loadBasis: partnerStation.loadBasis,
        rating,
        sets: filledSets,
      },
      exerciseName: exercise.exerciseName,
      setupLabel: partnerStation.setupLabel,
      loadBasis: partnerStation.loadBasis,
      originRange,
      repsCap,
      stepKg: partnerStepKg,
      deload: false,
    });
    if (projectedRaw.today.reason === 'first_time') return null;
    return buildPartnerCopy(projectedRaw);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerAttached, partnerStation, partner.history, partnerLoggedSets, partnerRatingPending, originRange, repsCap, partnerStepKg]);

  // The armed set for the current station: whatever the user manually set
  // (kept until setup or basis changes), else carry-forward from this
  // station's last logged set, else the plan's derived weight and reps.
  const armed: Armed = useMemo(() => {
    const explicit = armedByExercise[exercise?.localId ?? ''];
    if (explicit) return explicit;
    const lastSet = exercise && exercise.sets.length > 0
      ? exercise.sets[exercise.sets.length - 1]
      : null;
    if (lastSet) return { weight: toArmed(lastSet.weight), reps: lastSet.reps };
    if (plan) {
      return {
        weight: toArmed(plan.today.weightKg),
        reps: plan.today.reps,
      };
    }
    return { weight: null, reps: targetRepsLow };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armedByExercise, exercise, plan, targetRepsLow, stationUnit]);

  const setArmed = (next: Armed) => {
    if (!exercise) return;
    setArmedByExercise((prev) => ({ ...prev, [exercise.localId]: next }));
  };

  // Switching setup on a station (D6):
  // - 0 sets logged -> update in place and clear manual armed entry so
  //   the plan re-arms immediately.
  // - >= 1 set logged -> insert a new station block directly after the
  //   current one (old block keeps its sets) and advance to it.
  const handleSelectSetup = (next: {
    setupLabel: string | null;
    loadBasis: LoadBasis;
  }) => {
    if (!exercise) return;
    const sameSetup =
      setupKey(exercise.exerciseName, exercise.setupLabel) ===
        setupKey(exercise.exerciseName, next.setupLabel) &&
      exercise.loadBasis === next.loadBasis;
    if (sameSetup) return;

    // run 18 - the station's chosen unit (the equipment's) is the
    // station's, not the basis's: it carries into either path.
    const setup: { setupLabel: string | null; loadBasis: LoadBasis; loadUnit: WeightUnit | null } = {
      ...next,
      loadUnit: exercise.loadUnit ?? null,
    };
    if (exercise.sets.length === 0) {
      setDraftExerciseSetup(exercise.localId, setup);
      setArmedByExercise((prev) => {
        if (!(exercise.localId in prev)) return prev;
        const copy = { ...prev };
        delete copy[exercise.localId];
        return copy;
      });
      setContinuityNote((prev) =>
        prev && prev.stationLocalId === exercise.localId ? null : prev,
      );
      setUndoError(null);
      return;
    }

    insertSetupBlockAfter(exercise.localId, setup);
    setStationIndex(index + 1);
  };

  // run 20b - choosing the sides (one side at a time, or both together,
  // from the SETUP sheet's ONE SIDE AT A TIME): the station takes the
  // fact in place, like a basis chosen by hand, and nothing else moves.
  // The typed figure is what one hand holds or what both hold, whatever
  // the sides, so it does not change; the sets logged stay; no new block
  // starts; no history is written. The caption under the weight restates
  // on its own (stationEachSide reads the draft first).
  const handleChangeEachSide = (nextEachSide: boolean) => {
    if (!exercise || nextEachSide === stationEachSide) return;
    setDraftExerciseSetup(exercise.localId, {
      setupLabel: exercise.setupLabel,
      loadBasis: exercise.loadBasis,
      eachSide: nextEachSide,
    });
  };

  // run 18 - choosing the unit printed on the equipment (kg or lb, from
  // the SETUP sheet): the typed figure converts on the spot (27.2 kg
  // becomes 60 lb), the station takes the unit in place - never a new
  // block, a set's weight is stored in kilograms whatever unit it was
  // typed in - and no history is written. The step, Last time, Today and
  // the Next time line restate through the station unit on their own.
  const handleChangeLoadUnit = (nextUnit: WeightUnit) => {
    if (!exercise || nextUnit === stationUnit) return;
    if (armed.weight != null) {
      const converted = roundDisplayWeight(
        toDisplayWeight(fromDisplayWeight(armed.weight, stationUnit), nextUnit),
      );
      setArmedByExercise((prev) => ({
        ...prev,
        [exercise.localId]: { weight: converted, reps: armed.reps },
      }));
    }
    setDraftExerciseSetup(exercise.localId, {
      setupLabel: exercise.setupLabel,
      loadBasis: exercise.loadBasis,
      loadUnit: nextUnit,
    });
  };


  const movementLoggedSetsCount = useMemo(() => {
    if (!exercise) return 0;
    const target = exercise.exerciseName.trim().toLowerCase();
    return exercises.reduce(
      (sum, item) =>
        item.exerciseName.trim().toLowerCase() === target
          ? sum + item.sets.length
          : sum,
      0,
    );
  }, [exercises, exercise]);

  const activeContinuityNote =
    continuityNote && exercise && continuityNote.stationLocalId === exercise.localId
      ? continuityNote
      : null;

  // First-setup transition (Run D / D5): apply today's new setup first,
  // sync any remaining plain holders (other draft blocks, pins, queued
  // saves) via Run A's helper, show the inline Floor note with UNDO, and
  // re-read history so plan and Last time reflect the relabel immediately.
  const handleFirstSetupRelabeled = async (outcome: FirstSetupRelabelOutcome) => {
    if (!exercise) return;
    const stationLocalId = exercise.localId;
    setDraftExerciseSetup(stationLocalId, outcome.newSetup);
    setArmedByExercise((prev) => {
      if (!(stationLocalId in prev)) return prev;
      const copy = { ...prev };
      delete copy[stationLocalId];
      return copy;
    });

    const movedHolders: MovedHolders | null =
      outcome.result.changed.length > 0
        ? syncHoldersWithRelabel(
            outcome.exerciseName,
            null,
            outcome.relabelTarget,
          )
        : null;

    setContinuityNote({
      kind: 'relabeled',
      stationLocalId,
      outcome,
      movedHolders,
    });
    setUndoError(null);
    setUndoBusy(false);

    await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
  };

  const handleOfflineFirstSetup = () => {
    if (!exercise) return;
    setContinuityNote({
      kind: 'offline',
      stationLocalId: exercise.localId,
      message: OFFLINE_FIRST_SETUP_MESSAGE,
    });
    setUndoError(null);
    setUndoBusy(false);
  };

  const handleUndoFirstSetupRelabel = async () => {
    if (
      !activeContinuityNote ||
      activeContinuityNote.kind !== 'relabeled' ||
      undoBusy ||
      !isOnline ||
      activeContinuityNote.outcome.result.changed.length === 0
    ) {
      return;
    }
    const { outcome, movedHolders, stationLocalId } = activeContinuityNote;
    setUndoBusy(true);
    setUndoError(null);
    try {
      const res = await WorkoutService.restoreSetupLabels(outcome.result.changed);
      if (!res.success) {
        setUndoError('Could not undo. Please try again.');
        return;
      }
      if (movedHolders) {
        restoreMovedHolders(movedHolders, null);
      }
      if (exercise && exercise.localId === stationLocalId && exercise.sets.length === 0) {
        setArmedByExercise((prev) => {
          if (!(stationLocalId in prev)) return prev;
          const copy = { ...prev };
          delete copy[stationLocalId];
          return copy;
        });
      }
      const displayCount =
        outcome.result.complete && res.data === outcome.result.changed.length
          ? outcome.result.liftsWithSets
          : res.data;
      setContinuityNote({
        kind: 'restored',
        stationLocalId,
        message: formatUndoSuccessText(displayCount),
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
    } catch (e) {
      logger.warn('mutations', 'restore first-setup relabel failed:', e);
      setUndoError('Could not undo. Please try again.');
    } finally {
      setUndoBusy(false);
    }
  };

  // Switching load basis (D7): convert the armed weight between pair total
  // and one side (60 -> 30, 30 -> 60) and update the station's basis.
  const handleChangeLoadBasis = (nextBasis: LoadBasis) => {
    if (!exercise || exercise.loadBasis === nextBasis) return;
    if (armed.weight != null) {
      const converted = convertLoadForBasis(
        armed.weight,
        exercise.loadBasis,
        nextBasis,
      );
      setArmedByExercise((prev) => ({
        ...prev,
        [exercise.localId]: { weight: converted, reps: armed.reps },
      }));
    }
    setDraftExerciseSetup(exercise.localId, {
      setupLabel: exercise.setupLabel,
      loadBasis: nextBasis,
    });
  };

  // run 16 — the dock's link: the other count, through the sheet switch's
  // own code paths. No set logged: the station changes in place and the
  // typed number converts on the spot (28 per hand becomes 56 total).
  // Sets logged: a new station block starts and the old one keeps its
  // sets and its basis. Either way the Floor prints its note with UNDO.
  const handleSwitchBasisFromDock = (nextBasis: LoadBasis) => {
    if (!exercise || exercise.loadBasis === nextBasis) return;
    const previousBasis = exercise.loadBasis;
    if (exercise.sets.length === 0) {
      handleChangeLoadBasis(nextBasis);
      setContinuityNote({
        kind: 'basis',
        stationLocalId: exercise.localId,
        message: basisSwitchNote(nextBasis),
        previousBasis,
        previousStationLocalId: null,
      });
    } else {
      const previousStationLocalId = exercise.localId;
      handleSelectSetup({ setupLabel: exercise.setupLabel, loadBasis: nextBasis });
      const nextBlock = useWorkoutStore.getState().draft?.exercises[index + 1];
      if (!nextBlock) return;
      setContinuityNote({
        kind: 'basis',
        stationLocalId: nextBlock.localId,
        message: basisSwitchNote(nextBasis),
        previousBasis,
        previousStationLocalId,
      });
    }
    setUndoError(null);
    setUndoBusy(false);
  };

  // run 16 — UNDO: in place, the same switch back (the figure converts
  // back with it: 56 total becomes 28 per hand); after a block, the
  // empty new block leaves and the old one returns, exactly as it was.
  const canUndoBasisSwitch =
    activeContinuityNote?.kind === 'basis' &&
    (activeContinuityNote.previousStationLocalId == null || (exercise?.sets.length ?? 0) === 0);
  const handleUndoBasisSwitch = () => {
    if (!activeContinuityNote || activeContinuityNote.kind !== 'basis' || !exercise) return;
    const { previousBasis, previousStationLocalId } = activeContinuityNote;
    if (previousStationLocalId == null) {
      handleChangeLoadBasis(previousBasis);
    } else {
      const previousIndex = useWorkoutStore
        .getState()
        .draft?.exercises.findIndex((item) => item.localId === previousStationLocalId);
      removeExerciseFromDraft(exercise.localId);
      if (previousIndex != null && previousIndex >= 0) setStationIndex(previousIndex);
    }
    setContinuityNote(null);
    setUndoError(null);
  };

  // LOAD BASIS FROM THE FLOOR (d22): the shared relabel sheet's write
  // landed — the in-flight holders follow it exactly as a relabel's do
  // (draft blocks and queued saves take the new reading), the armed
  // figure follows the typed number's meaning (read-as-total: the typed
  // number stays and now reads as the total; halve-numbers: it halves
  // through fromTotalLoadKg so the TRUE total does not move), and the
  // history re-reads so plan and Last time reflect the write at once.
  const handleLoadBasisChanged = async (outcome: SetupLoadBasisOutcome) => {
    if (outcome.result.changedRows.length > 0 || outcome.result.changedSets.length > 0) {
      basisHoldersRef.current = syncHoldersWithLoadBasis(
        outcome.exerciseName,
        outcome.setupLabel,
        outcome.mode,
      );
      if (
        exercise &&
        exercise.loadBasis === 'per-side' &&
        setupKey(exercise.exerciseName, exercise.setupLabel) ===
          setupKey(outcome.exerciseName, outcome.setupLabel) &&
        outcome.mode === 'halve-numbers'
      ) {
        setArmedByExercise((prev) => {
          const explicit = prev[exercise.localId];
          if (!explicit || explicit.weight == null) return prev;
          const halved = Math.round(fromTotalLoadKg(explicit.weight, 'per-side') * 100) / 100;
          return { ...prev, [exercise.localId]: { ...explicit, weight: halved } };
        });
      }
    } else {
      basisHoldersRef.current = null;
    }
    await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
  };

  const handleLoadBasisRestored = async (_outcome: SetupLoadBasisOutcome) => {
    const moved = basisHoldersRef.current;
    basisHoldersRef.current = null;
    if (moved) {
      restoreHoldersLoadBasis(moved);
      if (exercise && moved.mode === 'halve-numbers') {
        setArmedByExercise((prev) => {
          const explicit = prev[exercise.localId];
          if (!explicit || explicit.weight == null) return prev;
          const doubled = Math.round(totalLoadKg(explicit.weight, 'per-side') * 100) / 100;
          return { ...prev, [exercise.localId]: { ...explicit, weight: doubled } };
        });
      }
    }
    await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
  };

  // The Floor's row for the shared relabel sheet: the station's setup as
  // the sheet reads it, the latest figure from the station's last set
  // or the setup's history.
  const basisSheetSetup = useMemo<SetupRelabelRow | null>(() => {
    if (!exercise) return null;
    const key = setupKey(exercise.exerciseName, exercise.setupLabel);
    const summary = movementSetups.find((item) => item.key === key);
    const lastSet = exercise.sets.length > 0 ? exercise.sets[exercise.sets.length - 1] : null;
    return {
      key,
      label: exercise.setupLabel,
      displayLabel: formatRelabelSetupDisplay(exercise.setupLabel),
      basis: exercise.loadBasis,
      lastWeightKg: lastSet ? lastSet.weight : (summary?.lastWeightKg ?? null),
      // run 20b - the fact line reads the setup's stored sides fact,
      // never the station's choice (no history fix for sides exists).
      eachSide: summary?.eachSide ?? null,
    };
  }, [exercise, movementSetups]);

  const basisSheetRows = useMemo<SetupRelabelRow[]>(
    () =>
      movementSetups.map((item) => ({
        key: item.key,
        label: item.label,
        displayLabel: formatRelabelSetupDisplay(item.label),
        basis: item.basis,
        lastWeightKg: item.lastWeightKg,
        eachSide: item.eachSide,
      })),
    [movementSetups],
  );

  // d25 — the dock's way in under the setup sheet's own rule: the
  // station's setup is per hand and its summary counts rows with sets
  // in history (SetupSheet's `showFixPastSets`, same list, same key).
  const canFixPastSets = useMemo(
    () =>
      exercise != null &&
      exercise.loadBasis === 'per-side' &&
      (movementSetups.find((item) => item.key === setupKey(exercise.exerciseName, exercise.setupLabel))
        ?.instanceCount ??
        0) > 0,
    [exercise?.exerciseName, exercise?.setupLabel, exercise?.loadBasis, movementSetups],
  );

  const handleFloorSheetRelabeled = async (outcome: SetupRelabelOutcome) => {
    if (outcome.result.changed.length > 0) {
      syncHoldersWithRelabel(outcome.exerciseName, outcome.oldLabel, outcome.targetLabel);
    }
    await queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all });
  };

  // THE RECORD IN THE ROOM (D12) — all-time top load for THIS setup from
  // settled history (compared in totalLoadKg so basis switches stay honest).
  const setupRecords = useMemo(() => deriveSetupRecords(history), [history]);
  const recordTotalKg = exercise
    ? (setupRecords.get(setupKey(exercise.exerciseName, exercise.setupLabel))
        ?.bestTotalKg ?? null)
    : null;

  // PREDICTIVE ARMING — the field the recent sets were actually
  // changing: reps held while weight moved → arm weight (you're
  // loading); weight held while reps moved → arm reps (you're
  // rep-ing out). Two-set lookback; default weight.
  const suggestArm: 'weight' | 'reps' = useMemo(() => {
    const sets = exercise?.sets ?? [];
    return suggestArmFor(sets);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exercise]);
  const suggestPartnerArm: 'weight' | 'reps' = useMemo(
    () => suggestArmFor(partnerLoggedSets),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [partnerLoggedSets],
  );

  const isBodyweight =
    plateEntry?.modality === 'floor' &&
    (exercise?.sets.every((s) => (s.weight ?? 0) <= 0) ?? true);

  // run 16 — the lift takes two implements: the catalog modality is
  // dumbbell and the lift is not a single-implement one. On a total
  // station the dock then says what is typed and offers the other
  // count; barbells, machines, cables and single-implement lifts never.
  const twoImplements =
    plateEntry?.modality === 'dumbbell' &&
    exercise?.exerciseSlug != null &&
    !SINGLE_IMPLEMENT_DUMBBELL_SLUGS.includes(exercise.exerciseSlug);

  const targetRangeText = useMemo(() => {
    if (plan) {
      return plan.today.reason === 'deload'
        ? String(plan.today.range[0])
        : rangeLabel(plan.today.range);
    }
    if (targetRepsLow != null) {
      return targetRepsHigh != null && targetRepsHigh !== targetRepsLow
        ? `${targetRepsLow}${COPY_RANGE_DASH}${targetRepsHigh}`
        : String(targetRepsLow);
    }
    return '';
  }, [plan, targetRepsLow, targetRepsHigh]);

  // The active side's words: her target range and her Next time line on
  // her side of the switch, the signed-in lifter's on You.
  const activeSuggestArm = onPartnerSide ? suggestPartnerArm : suggestArm;
  const activeTargetRangeText = useMemo(() => {
    if (!onPartnerSide || !partnerPlan) return targetRangeText;
    return partnerPlan.today.reason === 'deload'
      ? String(partnerPlan.today.range[0])
      : rangeLabel(partnerPlan.today.range);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onPartnerSide, partnerPlan, targetRangeText]);
  const activeNextCopy = onPartnerSide ? partnerNextCopy : nextStationCopy;
  // run 18b - the station's logged set rows speak the station unit (the
  // setup's, else the lifter's), through the dock's own formatter, once
  // from kilograms. No unit word: the dock above names it (D1). With the
  // two units equal the figure is the one printed before.
  const stationSetItems = useMemo(() => {
    if (!exercise) return [];
    const own = exercise.sets.map((s) => {
      const setTotalKg = totalLoadKg(s.weight ?? 0, exercise.loadBasis);
      const isRecord =
        recordTotalKg != null && setTotalKg > recordTotalKg && setTotalKg > 0;
      return {
        localId: s.localId,
        position: s.position,
        displayWeight: String(roundDisplayWeight(toDisplayWeight(s.weight ?? 0, stationUnit))),
        reps: s.reps ?? 0,
        isRecord,
      };
    });
    // The partner's rows in my session (logged_by = him) stand beside my
    // own sets as done cells, after them; nothing enters my draft.
    const partnerForMe = myPartnerLoggedSets.map((s, i) => {
      const setTotalKg = totalLoadKg(s.weight ?? 0, exercise.loadBasis);
      const isRecord =
        recordTotalKg != null && setTotalKg > recordTotalKg && setTotalKg > 0;
      return {
        localId: s.id,
        position: own.length + i + 1,
        displayWeight: String(roundDisplayWeight(toDisplayWeight(s.weight ?? 0, stationUnit))),
        reps: s.reps,
        isRecord,
      };
    });
    return [...own, ...partnerForMe];
  }, [exercise, recordTotalKg, stationUnit, myPartnerLoggedSets]);

  // REMOVE CONFIRMATION DIALOGS (station & logged set):
  // Keep each dialog bound to the live session and active station so it
  // closes automatically when the session ends or the station changes.
  const activeStationRemove = useMemo(() => {
    if (!draft || !pendingStationRemove) return null;
    if (pendingStationRemove.kind === 'exercise') {
      if (!exercise || exercise.localId !== pendingStationRemove.localId) return null;
      return {
        ...pendingStationRemove,
        name: exercise.exerciseName,
        count: exercise.sets.length,
      };
    }
    const liveCardio = cardioDrafts.find((c) => c.localId === pendingStationRemove.localId);
    if (!liveCardio) return null;
    return {
      ...pendingStationRemove,
      count: liveCardio.rows.length,
    };
  }, [draft, pendingStationRemove, exercise, cardioDrafts]);

  useEffect(() => {
    if (pendingStationRemove && !activeStationRemove) {
      setPendingStationRemove(null);
    }
  }, [pendingStationRemove, activeStationRemove]);

  const activeSetRemove = useMemo(() => {
    if (!draft || !exercise || !pendingSetRemove) return null;
    if (exercise.localId !== pendingSetRemove.exerciseLocalId) return null;
    const target = pendingSetRemove;
    let stillPresent = false;
    if (target.kind === 'draft') {
      stillPresent = exercise.sets.some((s) => s.localId === target.setLocalId);
    } else if (target.kind === 'mine') {
      stillPresent = myPartnerLoggedSets.some((s) => s.id === target.setLocalId);
    } else if (target.kind === 'partner') {
      stillPresent = (partnerStation?.lift?.sets ?? []).some((s) => s.id === target.setLocalId);
    } else {
      stillPresent = sessionSaveQueue
        .getAll()
        .some((item) => item.kind === 'partner-set' && item.id === target.setLocalId);
    }
    return stillPresent ? target : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, exercise, pendingSetRemove, myPartnerLoggedSets, partnerStation, partnerPendingCount]);

  useEffect(() => {
    if (pendingSetRemove && !activeSetRemove) {
      setPendingSetRemove(null);
    }
  }, [pendingSetRemove, activeSetRemove]);

  const stationRemoveLine = activeStationRemove
    ? activeStationRemove.count === 0
      ? 'Nothing is logged on it yet.'
      : activeStationRemove.count === 1
        ? '1 set logged on it goes with it.'
        : `${activeStationRemove.count} sets logged on them go with it.`
    : '';

  const openExerciseRemoveDialog = () => {
    if (!exercise) return;
    stationRemoveOpenedAtRef.current = Date.now();
    setPendingStationRemove({
      kind: 'exercise',
      localId: exercise.localId,
      name: exercise.exerciseName,
      count: exercise.sets.length,
    });
  };

  const openCardioRemoveDialog = (cardioLocalId: string, name: string, count: number) => {
    stationRemoveOpenedAtRef.current = Date.now();
    setPendingStationRemove({
      kind: 'cardio',
      localId: cardioLocalId,
      name,
      count,
    });
  };

  const closeStationRemoveDialog = () => {
    setPendingStationRemove(null);
  };

  const confirmStationRemove = () => {
    if (!activeStationRemove) return;
    if (Date.now() - stationRemoveOpenedAtRef.current < REMOVE_CONFIRM_GUARD_MS) return;
    const target = activeStationRemove;
    setPendingStationRemove(null);
    if (target.kind === 'exercise') {
      removeExerciseFromDraft(target.localId);
      setStationIndex((i) => Math.max(0, i - 1));
    } else {
      removeCardioStation(target.localId);
    }
  };

  const openSetRemoveDialog = (setLocalId: string) => {
    if (!exercise) return;
    const draftSet = exercise.sets.find((s) => s.localId === setLocalId);
    const partnerMineSet = myPartnerLoggedSets.find((s) => s.id === setLocalId);
    const partnerServerSet = partnerServerSets.find((s) => s.id === setLocalId);
    const queuedItem = partnerPendingItems.find((item) => item.id === setLocalId);
    const stationItem = stationSetItems.find((s) => s.localId === setLocalId);
    const partnerSideItem = partnerSetItems.find((s) => s.localId === setLocalId);

    let target: PendingSetRemove | null = null;
    if (draftSet && stationItem) {
      const isBwSet = isBodyweight || draftSet.weight == null || draftSet.weight <= 0;
      target = {
        kind: 'draft',
        exerciseLocalId: exercise.localId,
        setLocalId: stationItem.localId,
        position: stationItem.position,
        summary: isBwSet
          ? `${stationItem.reps} reps`
          : `${stationItem.displayWeight} ${weightUnitLabel(stationUnit)} ${COPY_MULTIPLY} ${stationItem.reps}`,
      };
    } else if (partnerMineSet && stationItem) {
      const isBwSet = isBodyweight || partnerMineSet.weight == null || partnerMineSet.weight <= 0;
      target = {
        kind: 'mine',
        exerciseLocalId: exercise.localId,
        setLocalId: stationItem.localId,
        position: stationItem.position,
        summary: isBwSet
          ? `${stationItem.reps} reps`
          : `${stationItem.displayWeight} ${weightUnitLabel(stationUnit)} ${COPY_MULTIPLY} ${stationItem.reps}`,
      };
    } else if (partnerServerSet && partnerSideItem && partnerLiftMine) {
      const isBwSet = partnerServerSet.weight == null || partnerServerSet.weight <= 0;
      target = {
        kind: 'partner',
        exerciseLocalId: exercise.localId,
        setLocalId: partnerSideItem.localId,
        position: partnerSideItem.position,
        summary: isBwSet
          ? `${partnerSideItem.reps} reps`
          : `${partnerSideItem.displayWeight} ${weightUnitLabel(partnerUnit)} ${COPY_MULTIPLY} ${partnerSideItem.reps}`,
      };
    } else if (queuedItem && partnerSideItem) {
      const queuedWeight = queuedItem.args.set.weight ?? 0;
      target = {
        kind: 'queue',
        exerciseLocalId: exercise.localId,
        setLocalId: queuedItem.id,
        position: partnerSideItem.position,
        summary:
          queuedWeight <= 0
            ? `${queuedItem.args.set.reps} reps`
            : `${partnerSideItem.displayWeight} ${weightUnitLabel(partnerUnit)} ${COPY_MULTIPLY} ${queuedItem.args.set.reps}`,
      };
    }
    if (!target) return;
    setRemoveOpenedAtRef.current = Date.now();
    setPendingSetRemove(target);
  };

  const closeSetRemoveDialog = () => {
    setPendingSetRemove(null);
  };

  // A set that lives on the server (mine or hers) comes off through the
  // service; the ping makes the other phone re-read at once and the
  // writer reloads its own read (a phone's own ping is not sent back).
  const removeSetFromServerSession = async (target: PendingSetRemove) => {
    const sessionId =
      target.kind === 'mine' ? (draftSession?.serverSessionId ?? null) : partnerAttachedId;
    const res = await WorkoutService.deleteSessionSet(target.setLocalId, sessionId);
    if (!res.success) {
      showToast('error', 'Could not remove the set');
      return;
    }
    hapticImpactLight();
    setAnnouncement('Set removed');
    if (target.kind === 'mine') {
      void reloadOwnPartnerLifts();
    } else {
      void partner.refresh();
    }
  };

  const confirmSetRemove = () => {
    if (!activeSetRemove) return;
    if (Date.now() - setRemoveOpenedAtRef.current < REMOVE_CONFIRM_GUARD_MS) return;
    const target = activeSetRemove;
    setPendingSetRemove(null);
    if (target.kind === 'draft') {
      removeSetFromDraft(target.exerciseLocalId, target.setLocalId);
      return;
    }
    if (target.kind === 'queue') {
      if (sessionSaveQueue.removePartnerSet(target.setLocalId)) {
        setAnnouncement('Set removed');
      }
      return;
    }
    void removeSetFromServerSession(target);
  };

  // THE SESSION BOARD — timetable grid rows and draft counts.
  const boardSummary = useMemo(() => {
    let logged = 0;
    let planned = 0;
    let prs = 0;

    const rows: SessionTimetableRow[] = exercises.map((ex, i) => {
      const isCurrent = i === index;
      const done = ex.sets.length;
      logged += done;

      const rxParts = ex.targetRx?.split('×') ?? [];
      const parsedTarget = parseInt(rxParts[0]?.trim() ?? '', 10);
      const exPlanned = Number.isFinite(parsedTarget) && parsedTarget > 0 ? parsedTarget : 0;
      planned += exPlanned;

      const exRxRange = rxParts[1]?.trim() ?? '';
      const exTargetRange = isCurrent && targetRangeText ? targetRangeText : exRxRange;

      const exPlate = ex.exerciseSlug ? SYSTEM_EXERCISES_BY_SLUG[ex.exerciseSlug] : undefined;
      const exBodyweight =
        exPlate?.modality === 'floor' && ex.sets.every((s) => (s.weight ?? 0) <= 0);
      const exRecordKg =
        setupRecords.get(setupKey(ex.exerciseName, ex.setupLabel))?.bestTotalKg ?? null;

      const cells: SessionTimetableCell[] = ex.sets.map((s) => {
        const setTotalKg = totalLoadKg(s.weight ?? 0, ex.loadBasis);
        const isRecord =
          exRecordKg != null && setTotalKg > exRecordKg && setTotalKg > 0;
        if (isRecord) prs += 1;
        const displayWeight = String(roundDisplayWeight(toDisplayWeight(s.weight ?? 0, unit)));
        const reps = s.reps ?? 0;
        return {
          key: s.localId,
          state: 'done',
          primary: exBodyweight ? `${COPY_MULTIPLY} ${reps}` : displayWeight,
          secondary: exBodyweight ? 'reps' : `${COPY_MULTIPLY} ${reps}`,
          record: isRecord,
        };
      });

      // Q21 — the current station's live cell leaves the board once the
      // plan is exactly done, so a finished 3-set lift keeps one row (the
      // fourth column is what wrapped every row); it returns with a set
      // beyond the plan, a higher target, or on a free station.
      if (isCurrent && (exPlanned === 0 || done !== exPlanned)) {
        const nextNum = done + 1;
        cells.push({
          key: `${ex.localId}-live`,
          state: 'live',
          primary: exTargetRange ? `${COPY_MULTIPLY} ${exTargetRange}` : '',
          secondary: `Set ${nextNum}`,
        });
      }

      const plannedStart = isCurrent ? done + 2 : done + 1;
      for (let n = plannedStart; n <= exPlanned; n += 1) {
        cells.push({
          key: `${ex.localId}-plan-${n}`,
          state: 'planned',
          primary: '',
          secondary: exTargetRange ? `${COPY_MULTIPLY} ${exTargetRange}` : '',
        });
      }

      const { label: rowLabel, sublabel: rowSublabel, fullLabel } =
        floorBoardRowParts(exercises, i);

      return {
        key: ex.localId,
        index: i + 1,
        name: rowLabel,
        note: rowSublabel,
        current: isCurrent,
        cells,
        testID: `floor-map-row-${i}`,
        accessibilityLabel: `Station ${i + 1}, ${fullLabel}, ${done} sets logged. Go to station`,
        onPress: () => {
          openingSettledRef.current = true;
          userScrolledRef.current = true;
          setStationIndex(i);
          setInstrument('iron');
          setMapCollapsed(true);
          scrollRef.current?.scrollTo({ y: 0, animated: true });
        },
      };
    });

    const maxCols = rows.reduce((max, r) => Math.max(max, r.cells.length), 0);
    return { rows, maxCols, logged, planned, prs };
  }, [exercises, index, setupRecords, unit, targetRangeText]);

  // THE BOARD ON TINA (owner, 2026-12-28): her stations in her order - the
  // live draft's (the truth about her stations, Q47b), else her published
  // plan's - each cell her planned weight for that set in her unit (the
  // figure her station's Today line prints: derivePlan over her history
  // for that exercise and setup), in ink once the set is done (her live
  // draft sets and her logged lifts today); then my stations she does
  // not carry by name, in red with the reason. Nothing is written.
  const partnerBoard = useMemo(() => {
    if (!boardOnPartner) return null;
    const live = partner.session?.liveDraft?.stations ?? null;
    const hers: Array<{ exerciseName: string; setupLabel: string | null }> =
      live && live.length > 0
        ? live
        : (partner.plan ?? []).map((s) => ({ exerciseName: s.exerciseName, setupLabel: s.setupLabel }));
    const unitWord = partner.unit !== unit ? ` ${partner.unit}` : '';
    let logged = 0;
    let planned = 0;
    const rows: SessionTimetableRow[] = hers.map((st, i) => {
      const key = setupKey(st.exerciseName, st.setupLabel);
      const todayLift = partner.session?.exercises.find((lift) => setupKey(lift.exerciseName, rowSetupLabel(lift)) === key) ?? null;
      const liveStation = live?.find((station) => setupKey(station.exerciseName, station.setupLabel) === key) ?? null;
      const setup = deriveSetupList(partner.history, st.exerciseName).find((item) => item.key === key) ?? null;
      const herUnit = resolveStationUnit(todayLift?.loadUnit ?? liveStation?.loadUnit ?? setup?.unit ?? null, partner.unit);
      const plan = derivePlan({
        sessions: partner.history,
        exerciseName: st.exerciseName,
        setupLabel: st.setupLabel,
        loadBasis: todayLift ? rowLoadBasis(todayLift) : (liveStation?.loadBasis ?? setup?.basis ?? 'total'),
        stepKg: fromDisplayWeight(weightStep(herUnit), herUnit),
        deload: false,
      });
      // Her set count: the lift's Rx on my side when I carry it, else
      // her done sets, and never fewer than one cell.
      const mine = exercises.find((ex) => ex.exerciseName.trim().toLowerCase() === st.exerciseName.trim().toLowerCase()) ?? null;
      const mySets = parseInt(mine?.targetRx?.split(COPY_MULTIPLY)[0]?.trim() ?? '', 10) || 0;
      const done = (todayLift?.sets.length ?? 0) + (liveStation?.sets.length ?? 0);
      const sets = Math.max(done, mySets, 1);
      logged += done;
      planned += sets;
      const weight = plan.today.weightKg;
      const bodyweight = weight != null && weight <= 0;
      const figure = weight == null ? '' : bodyweight ? `${COPY_MULTIPLY} ${plan.today.reps}` : String(roundDisplayWeight(toDisplayWeight(weight, herUnit)));
      const range = rangeLabel(plan.today.range);
      return {
        key: `partner-${i}`,
        index: i + 1,
        name: st.exerciseName,
        note: st.setupLabel,
        noteSecondary: weight == null
          ? `${sets} ${COPY_MULTIPLY} ${range}`
          : bodyweight
            ? `${COPY_MULTIPLY} ${range}`
            : `${figure}${unitWord} ${COPY_MULTIPLY} ${range}`,
        cells: Array.from({ length: sets }, (_, n): SessionTimetableCell => ({
          key: `partner-${i}-${n}`,
          state: n < done ? 'done' : 'planned',
          primary: figure,
          secondary: bodyweight ? 'reps' : `${COPY_MULTIPLY} ${range}`,
        })),
      };
    });
    const herNames = new Set(hers.map((st) => st.exerciseName.trim().toLowerCase()));
    const missing: SessionTimetableRow[] = [];
    exercises.forEach((ex, i) => {
      const name = ex.exerciseName.trim().toLowerCase();
      if (herNames.has(name)) return;
      const at = hers.length + missing.length;
      const tid = `floor-map-partner-row-${at}`;
      // Her station at my station's position, when it carries another
      // lift: she is doing something else there.
      const otherLift = hers[i] != null && hers[i].exerciseName.trim().toLowerCase() !== name;
      missing.push({
        key: `missing-${ex.localId}`,
        index: at + 1,
        // The grid prints every name in ink, so the red name and the
        // reason ride the note lines.
        name: '',
        note: (
          <Text style={[styles.boardPartnerMissing, { color: colors.brandText }]} testID={`${tid}-missing`}>
            {ex.exerciseName}
          </Text>
        ),
        noteSecondary: (
          <Text style={[styles.boardPartnerMissing, { color: colors.brandText }]} testID={`${tid}-reason`}>
            {`${partnerName}: ${otherLift ? 'other lift' : 'not today'}`}
          </Text>
        ),
        cells: [],
      });
    });
    const all = [...rows, ...missing];
    return {
      rows: all,
      maxCols: all.reduce((max, r) => Math.max(max, r.cells.length), 0),
      logged,
      planned,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardOnPartner, partner.session, partner.plan, partner.history, partner.unit, partnerName, exercises, unit, colors.brandText]);

  // The rest line — the clock's read side; runs the default interval
  // and accepts ±15 s adjustments from the rest band.
  const restLine: RestLine | null = sideRestClock.active
    ? {
        readout: sideRestClock.readout,
        settled: sideRestClock.settled,
        onDismiss: sideRestClock.dismissRest,
        onAdjust: sideRestClock.adjustRest,
      }
    : null;

  const handleLog = () => {
    if (!exercise) return;
    if (armed.reps == null) {
      showToast('error', 'Set the reps first');
      return;
    }
    // A logged set is a done set: weight null → 0 (bodyweight), and
    // the DISPLAY units cross into storage kilograms HERE — the one
    // conversion boundary on the Floor, in the STATION's unit (the
    // figure the lifter typed is the figure on the equipment). The
    // armed values CARRY — the next set defaults to what just worked.
    addSetToDraft(exercise.localId, {
      weight: fromDisplayWeight(armed.weight ?? 0, stationUnit),
      reps: armed.reps,
    });
    setArmedByExercise((prev) => ({
      ...prev,
      [exercise.localId]: { weight: armed.weight ?? 0, reps: armed.reps },
    }));
    // THE REST CLOCK starts with the log (thesis §7), at the one
    // default interval.
    hapticImpactLight();
    restClock.startRest();
    // The screen reader's record of the log (the live region below —
    // no toast mid-set, no visual change). The log announcement
    // carries the rest start: restPrevRef is pre-advanced so the
    // transition effect below doesn't overwrite this message with a
    // bare 'Rest …' in the same render.
    restPrevRef.current = { active: true, settled: false };
    setAnnouncement(`Set logged — ${armed.weight ?? 0} ${stationUnit} × ${armed.reps} · rest started`);
    // TRAIN TOGETHER (P2): after a set on You, the dock flips to the
    // partner when she has a set due on this station.
    flipAfterLog('you');
  };

  // ── THE SWITCH (TRAIN TOGETHER, P2) ───────────────────────────────────
  // Whose set the dock logs, per station; every station opens on You. A
  // flip by hand is honoured on that station until the next set (the
  // auto-flip after a set stands down once); the set after it flips
  // again by the rule.
  const manualFlipRef = useRef<Record<string, boolean>>({});
  const [armedByPartner, setArmedByExercisePartner] = useState<Record<string, Armed>>({});

  // The partner's session ended: the switch leaves, what was typed for
  // her is flushed first (the queue's partner sets), the state clears,
  // and it is said (owner, 2026-12-28) - another session of hers runs,
  // or none does. The partner's session is never ended from here.
  useEffect(() => {
    if (!partnerAttachedId || !partner.known) return;
    if (partner.session != null && partner.session.id === partnerAttachedId) return;
    void sessionSaveQueue.flush();
    setHeldFlip(null);
    detachPartnerSession();
    showToast(
      'warning',
      partner.session != null
        ? `${partnerName}'s session ended`
        : `${partnerName}'s session is no longer there`,
    );
  }, [partnerAttachedId, partner.known, partner.session, detachPartnerSession, partnerName, showToast]);

  // Q6, the switch appears by itself: the intent is set, her session
  // runs, nothing is attached - attach it. One effect, no tap: the
  // context flips to running on Q5's tick and this is the whole move.
  useEffect(() => {
    if (!trainTogetherWanted) return;
    if (draftSession?.partnerSessionId != null) return;
    if (!partner.known || !partner.running || !partner.session) return;
    attachPartnerSession(partner.session.id);
  }, [
    trainTogetherWanted,
    draftSession?.partnerSessionId,
    partner.known,
    partner.running,
    partner.session,
    attachPartnerSession,
  ]);

  // Q16, do her day: the intent is set and her plan is known (after
  // the split hydration above) - the unlogged stations become hers, once.
  const adoptPartnerDayWanted = draftSession?.adoptPartnerDayWanted ?? false;
  const adoptPartnerDay = useWorkoutStore((s) => s.adoptPartnerDay);
  useEffect(() => {
    if (!adoptPartnerDayWanted || !partner.plan) return;
    adoptPartnerDay(partner.plan);
  }, [adoptPartnerDayWanted, partner.plan, adoptPartnerDay]);

  // While the intent stands, a partner is linked and her session is not
  // the one attached: one muted line in the note slot. It leaves when
  // she starts (the attach above) or when the intent clears.
  const partnerWaiting =
    trainTogetherWanted && partner.partnerId != null && !partnerAttached;

  // TRAIN TOGETHER (P4) - THE FLIP WAITS FOR THE RATING: after a log the
  // dock stays on the side that logged while that set's rating row is the
  // one thing left (the row opened with this set, or the set completed
  // the plan - the d24 ask), and flips when the verdict is given. A set
  // logged in between without a verdict flips as before (the ask moment
  // has passed); a flip by hand stands, as before.
  const [heldFlip, setHeldFlip] = useState<{
    key: string;
    side: 'you' | 'partner';
    to: 'you' | 'partner';
  } | null>(null);

  const handleSelectWho = (next: 'you' | 'partner') => {
    if (!exercise || !attached || next === who) return;
    manualFlipRef.current[exercise.localId] = true;
    // A hand flip is the way out of the wait: nothing fires later.
    setHeldFlip((prev) => (prev && prev.key === exercise.localId ? null : prev));
    setWhoByStation((prev) => ({ ...prev, [exercise.localId]: next }));
  };

  const flipAfterLog = (side: 'you' | 'partner') => {
    const key = activeLocalIdForPartner;
    if (!attached || !key) return;
    const wasManual = manualFlipRef.current[key] === true;
    manualFlipRef.current[key] = false;
    if (wasManual) return;
    const liveCount =
      useWorkoutStore.getState().draft?.exercises.find((item) => item.localId === key)?.sets.length ?? 0;
    const youDue = targetSets > 0 && liveCount < targetSets;
    const to = side === 'you' ? (partnerSetDue ? 'partner' : null) : youDue ? 'you' : null;
    if (to == null) return;
    // Whatever was held for this station is spent: this log decides anew.
    setHeldFlip((prev) => (prev && prev.key === key ? null : prev));
    const countAfter = side === 'you' ? liveCount : partnerSetCount + 1;
    const opened = countAfter === 1;
    const completed = targetSets > 0 && countAfter === targetSets;
    const rated = side === 'you' ? exercise?.rating != null : partnerRating != null;
    if ((opened || completed) && !rated) {
      setHeldFlip({ key, side, to });
      return;
    }
    setWhoByStation((prev) => ({ ...prev, [key]: to }));
  };

  // Her armed set: what was typed on her side of this station, else her
  // last set today, else her plan's figure - in her unit, which the
  // typed figure crosses through at log time (the one boundary).
  const partnerArmed: Armed = useMemo(() => {
    const explicit = armedByPartner[activeLocalIdForPartner];
    if (explicit) return explicit;
    const lastSet = partnerLoggedSets.length > 0 ? partnerLoggedSets[partnerLoggedSets.length - 1] : null;
    if (lastSet) return { weight: toPartnerArmed(lastSet.weight), reps: lastSet.reps };
    if (partnerPlan) return { weight: toPartnerArmed(partnerPlan.today.weightKg), reps: partnerPlan.today.reps };
    return { weight: null, reps: targetRepsLow };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [armedByPartner, activeLocalIdForPartner, partnerLoggedSets, partnerPlan, partnerUnit, targetRepsLow]);
  const setPartnerArmed = (next: Armed) => {
    setArmedByExercisePartner((prev) => ({ ...prev, [activeLocalIdForPartner]: next }));
  };

  const setPartnerStation = (patch: { setupLabel?: string | null; loadBasis?: LoadBasis; eachSide?: boolean }) => {
    if (!partnerStation) return;
    const next = {
      setupLabel: patch.setupLabel ?? partnerStation.setupLabel,
      loadBasis: patch.loadBasis ?? partnerStation.loadBasis,
      eachSide: patch.eachSide ?? partnerStation.eachSide,
    };
    setPartnerSetupChoice((prev) => ({ ...prev, [activeLocalIdForPartner]: next }));
  };

  // The SETUP sheet on her side: her station facts for the write (they go
  // into the lift row the partner write creates); no history is written.
  const handlePartnerSelectSetup = (next: { setupLabel: string | null; loadBasis: LoadBasis }) => {
    setPartnerSetupChoice((prev) => ({
      ...prev,
      [activeLocalIdForPartner]: { setupLabel: next.setupLabel, loadBasis: next.loadBasis, eachSide: partnerStation?.eachSide ?? false },
    }));
    setArmedByExercisePartner((prev) => {
      if (!(activeLocalIdForPartner in prev)) return prev;
      const copy = { ...prev };
      delete copy[activeLocalIdForPartner];
      return copy;
    });
  };
  const handlePartnerChangeBasis = (nextBasis: LoadBasis) => {
    if (!partnerStation || nextBasis === partnerStation.loadBasis) return;
    if (partnerArmed.weight != null) {
      const converted = convertLoadForBasis(partnerArmed.weight, partnerStation.loadBasis, nextBasis);
      setPartnerArmed({ weight: converted, reps: partnerArmed.reps });
    }
    setPartnerStation({ loadBasis: nextBasis });
  };
  const handlePartnerChangeEachSide = (nextEachSide: boolean) => {
    if (!partnerStation || nextEachSide === partnerStation.eachSide) return;
    setPartnerStation({ eachSide: nextEachSide });
  };

  // Logging on her side: P1's write path, into her running session only -
  // the exercise, her setup facts and the set (kg, crossed at this one
  // boundary through her unit). Nothing reaches the signed-in lifter's
  // session; the rest clock is the bench's one clock.
  const handlePartnerLog = async () => {
    if (!exercise || !sharedStation || !partnerStation || !partnerAttachedId) return;
    if (partnerArmed.reps == null) {
      showToast('error', 'Set the reps first');
      return;
    }
    const stationKey = activeLocalIdForPartner;
    const rating = partnerRatingPending[stationKey] ?? null;
    const res = await WorkoutService.logSetForPartner(
      partnerAttachedId,
      { exerciseName: exercise.exerciseName },
      {
        setupLabel: partnerStation.setupLabel,
        loadBasis: partnerStation.loadBasis,
        loadUnit: partnerUnit,
        eachSide: partnerStation.eachSide,
      },
      { weight: fromDisplayWeight(partnerArmed.weight ?? 0, partnerUnit), reps: partnerArmed.reps },
      rating,
    );
    if (!res.success) {
      // A write the database refused is reported (P1's contract), in the
      // Floor's own existing words - never queued, never dropped.
      setSessionError('Save failed');
      return;
    }
    // A set the phone could not write is queued, not logged: the lifter
    // is told so, and her rest and the flip go on as before.
    const queued = res.data.queued;
    if (queued) showToast('warning', `Set for ${partnerName} queued, syncing`);
    else setPartnerRatingPending((prev) => ({ ...prev, [stationKey]: null }));
    setArmedByExercisePartner((prev) => ({
      ...prev,
      [stationKey]: { weight: partnerArmed.weight ?? 0, reps: partnerArmed.reps },
    }));
    hapticImpactLight();
    partnerRestClock.startRest();
    // Her ref is pre-advanced as the own path does, so the Set logged
    // announcement below stands over the two-clock effect.
    partnerRestPrevRef.current = { active: true, settled: false };
    setAnnouncement(
      queued
        ? `Set for ${partnerName} queued, syncing, rest started`
        : `Set logged for ${partnerName} — ${partnerArmed.weight ?? 0} ${partnerUnit} × ${partnerArmed.reps} · rest started`,
    );
    void partner.refresh();
    // After her set, back to You when a set is due there.
    flipAfterLog('partner');
  };

  // The feel rating on her side: updateLiftFields carries it on her lift;
  // with no lift yet (her sets are queued) it rides the next set write.
  const partnerRating =
    partnerStation?.lift?.rating ??
    partnerRatingPending[activeLocalIdForPartner] ??
    partnerLiveStation?.rating ??
    null;
  const handlePartnerRate = async (rating: EffortRating) => {
    if (!sharedStation) return;
    const stationKey = activeLocalIdForPartner;
    const lift = partnerStation?.lift;
    if (!lift) {
      setPartnerRatingPending((prev) => ({ ...prev, [stationKey]: rating }));
      return;
    }
    const res = await WorkoutService.updateLiftFields(lift.id, { rating }, partnerAttachedId);
    if (!res.success) {
      setPartnerRatingPending((prev) => ({ ...prev, [stationKey]: rating }));
      return;
    }
    setPartnerRatingPending((prev) => ({ ...prev, [stationKey]: null }));
    void partner.refresh();
  };

  // The dock's helper line action on her side: switches HER station's
  // basis the same way (the typed figure converts, no block, no history,
  // and no Floor note: the note's UNDO is the signed-in lifter's).
  const handleSwitchBasisForDock = (nextBasis: LoadBasis) => {
    if (onPartnerSide) {
      handlePartnerChangeBasis(nextBasis);
      return;
    }
    handleSwitchBasisFromDock(nextBasis);
  };

  const handleSave = async () => {
    // The range a lift remembers is the range its station printed: the
    // same slot `repsCap` the band memo resolves, keyed by exercise slug.
    const slotCaps = Object.fromEntries(
      (draftSession?.day == null
        ? []
        : programWindows(draftSession.program).flatMap((w) =>
            resolveLiveSlots(draftSession.program, draftSession.day!, w, programOverrides, programEdition),
          )
      ).flatMap((slot) => (slot.repsCap ? [[slot.exercise, slot.repsCap] as const] : [])),
    );
    const dto = toLogSessionDTO({ lifterUnit: unit, sessions: history, deload, slotCaps });
    if (!dto) {
      setFinishOpen(false);
      return;
    }
    setFinishOpen(false);
    // Finish reads her rows once more before the save is built (owner,
    // 2026-12-28): the hook's own read, so a set she typed seconds ago
    // is seen. A failed read keeps the last one.
    let loggedNames = partnerLoggedNames;
    const serverSessionId = draftSession?.serverSessionId ?? null;
    if (serverSessionId) {
      const fresh = await WorkoutService.getSessionDetail(serverSessionId);
      if (fresh.success && fresh.data) {
        loggedNames = new Set(
          fresh.data.exercises
            .filter((lift) => lift.loggedBy != null && lift.sets.length > 0)
            .map((lift) => lift.exerciseName.trim().toLowerCase()),
        );
      }
    }
    // Q47: stations whose sets the partner logged into my running session
    // already live on the server - my save must not insert empty lift rows
    // beside them (and when every set was his, Finish just closes it).
    const exercisesToSave = dto.exercises.filter(
      (e) => e.sets.length > 0 || !loggedNames.has(e.exerciseName.trim().toLowerCase()),
    );
    const hasLoggedSets =
      exercisesToSave.some((e) => e.sets.length > 0) || (dto.cardio?.length ?? 0) > 0;
    if (!hasLoggedSets) {
      if (loggedNames.size > 0 && draftSession != null && serverSessionId) {
        // The same rotation every save makes (the success effect above),
        // read from the draft BEFORE the reset tears it down.
        setSplitPreference({
          sessionMode: nextDefaultSessionMode(
            programWindows(draftSession.program).length === 2,
            draftSession.sessionMode,
          ),
        });
        showToast('success', 'Session saved');
        hapticNotificationSuccess();
        navigateToWorkoutDetail(serverSessionId);
        setTimeout(() => resetSession(), 50);
        return;
      }
      showToast('error', 'Log a set or a cardio sitting first.');
      return;
    }
    const dtoToSave = { ...dto, exercises: exercisesToSave };
    // Dead zone at FINISH: the completed session queues locally and
    // syncs on reconnect (D4). The draft resets here and only here —
    // the queue and the mutation are the two save paths and they are
    // mutually exclusive per session (the stable id dedups anyway).
    if (!isOnline) {
      sessionSaveQueue.enqueue(dtoToSave);
      showToast('success', 'Session saved — syncs when back online');
      // The reset alone exits — the dispatcher's redirect is the one
      // navigation (see the save-success effect above).
      resetSession();
      return;
    }
    logMutation.mutate(dtoToSave);
  };


  // The pips' ask: the program's set count when present, extended as
  // extra sets land; a free draw when the station has no Rx.
  // THE GATE — a station that finished its sets and gave no verdict
  // holds the way forward (the map stays the escape hatch for the
  // rare deliberate skip). Free stations (no target) never gate.
  const stationNeedsRating =
    targetSets > 0 &&
    (exercise?.sets.length ?? 0) + myPartnerLoggedSets.length >= targetSets &&
    exercise != null &&
    exercise.rating == null &&
    myPartnerRating == null;
  // The partner's sets into my session count here too, as loggedSets
  // counts them (owner, 2026-12-27); her side keeps her own count.
  const stationComplete =
    targetSets > 0 &&
    (exercise?.sets.length ?? 0) + (onPartnerSide ? 0 : myPartnerLoggedSets.length) >=
      targetSets;

  // d25 — THE QUESTION ON SCREEN: when the active station becomes
  // complete (every planned set logged) and carries no verdict, the
  // kicker asks for the rating, so the rating row must be visible. The
  // row's frame and the dock's top edge are measured in window
  // coordinates; when the row is not fully visible above the dock the
  // scroller moves once, just enough to bring it there (the row keeps
  // the air the layout already gives it), without animation. Never
  // when the row is already visible, never on any other state change.
  const ratingRowRef = useRef<View>(null);
  const dockRef = useRef<View>(null);
  const ratingAskRef = useRef<{ key: string | null; complete: boolean } | null>(null);
  const activeLocalId = exercise?.localId ?? null;
  const activeRating = exercise?.rating ?? myPartnerRating;
  // The one scroll: both measurements answer asynchronously in window
  // coordinates and the move waits for them; by exactly the amount the
  // row hides under the dock (or sits above the scroller's top).
  const bringRatingRowAboveDock = () => {
    const row = ratingRowRef.current;
    const dock = dockRef.current;
    if (!row || !dock) return;
    if (typeof row.measureInWindow !== 'function' || typeof dock.measureInWindow !== 'function') {
      return;
    }
    const frames: { row?: { y: number; h: number }; dock?: { y: number } } = {};
    const decide = () => {
      if (!frames.row || !frames.dock) return;
      const dockTop = frames.dock.y;
      const rowTop = frames.row.y;
      const rowBottom = frames.row.y + frames.row.h;
      let delta = 0;
      if (rowBottom > dockTop) delta = rowBottom - dockTop;
      else if (rowTop < dockTop - scrollerH) delta = rowTop - (dockTop - scrollerH);
      if (delta === 0) return;
      scrollRef.current?.scrollTo({
        y: Math.max(0, scrollYRef.current + delta),
        animated: false,
      });
    };
    row.measureInWindow((_x, y, _w, h) => {
      frames.row = { y, h };
      decide();
    });
    dock.measureInWindow((_x, y) => {
      frames.dock = { y };
      decide();
    });
  };
  useEffect(() => {
    const prev = ratingAskRef.current;
    ratingAskRef.current = { key: activeLocalId, complete: stationComplete };
    // The first run only records the opening state; a station that was
    // already complete does not count as becoming complete.
    if (!prev || !stationComplete || prev.complete) return;
    if (activeRating != null || scrollerH <= 0) return;
    bringRatingRowAboveDock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLocalId, activeRating, stationComplete, scrollerH]);

  // TRAIN TOGETHER (P4) - THE ASK ON BOTH SIDES. With the switch the dock
  // is one row taller and the rating row shows the side the switch names,
  // so the question must be brought above the dock on her side too (d25
  // only ever asked for the signed-in lifter's own station): when the row
  // opens on the showing side (the first set, hers or ours), when that
  // side's station completes unrated, and when the side flips while the
  // row is open. Measured like d25, one scroll, never without a partner.
  const sideSetCount = onPartnerSide ? partnerSetCount : (exercise?.sets.length ?? 0);
  const sideRating = onPartnerSide ? partnerRating : activeRating;
  const sideComplete = onPartnerSide
    ? targetSets > 0 && partnerSetCount >= targetSets
    : stationComplete;
  const sideRowOpen = attached && sideSetCount > 0 && sideRating == null;
  const sideAskRef = useRef<{ key: string; who: 'you' | 'partner'; open: boolean; complete: boolean } | null>(null);
  useEffect(() => {
    const prev = sideAskRef.current;
    const next = {
      key: activeLocalIdForPartner,
      who,
      open: sideRowOpen,
      complete: sideRowOpen && sideComplete,
    };
    sideAskRef.current = next;
    if (!sideRowOpen || !prev || scrollerH <= 0) return;
    const sameStation = prev.key === next.key;
    const opened = sameStation && !prev.open;
    const completed = next.complete && !prev.complete;
    const flipped = sameStation && prev.who !== next.who;
    if (!opened && !completed && !flipped) return;
    bringRatingRowAboveDock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sideRowOpen, sideComplete, who, activeLocalIdForPartner, scrollerH]);

  // TRAIN TOGETHER (P4) - the held flip fires when the verdict lands on
  // the side that logged (the row closes); the station must be the one
  // on screen, where its row is.
  useEffect(() => {
    if (!heldFlip || !attached || heldFlip.key !== activeLocalIdForPartner) return;
    const rated = heldFlip.side === 'you' ? activeRating != null : partnerRating != null;
    if (!rated) return;
    const to = heldFlip.to;
    const key = heldFlip.key;
    setHeldFlip(null);
    setWhoByStation((prev) => ({ ...prev, [key]: to }));
  }, [heldFlip, attached, activeLocalIdForPartner, activeRating, partnerRating]);
  // d24 — THE COUNT: before completion it is the muted fact ("Sets · 1 of 2
  // done"); once every planned set is logged it becomes a filled ink tag
  // ("All sets done", the PR tag's shape in ink instead of red) with the
  // count beside it, and the count keeps following any set beyond the plan.
  const loggedSets =
    (exercise?.sets.length ?? 0) + (onPartnerSide ? 0 : myPartnerLoggedSets.length);
  const countLabel = stationComplete
    ? `${loggedSets} of ${targetSets}`
    : targetSets > 0
      ? joinFacts(['Sets', `${loggedSets} of ${targetSets} done`])
      : joinFacts(['Sets', `${loggedSets} done`]);
  const countAccessibilityLabel = stationComplete
    ? `All sets done, ${loggedSets} of ${targetSets}`
    : countLabel;
  const plateFilterStyle =
    Platform.OS === 'web'
      ? colorScheme === 'dark'
        ? styles.formPlateFilterDarkWeb
        : styles.formPlateFilterWeb
      : null;

  return (
    <SafeAreaView
      style={[styles.shell, { backgroundColor: colors.backgroundDeep }]}
      edges={['top', 'bottom']}
    >
      {/* THE PAPER'S TOOTH — the Floor's stage ground wears the same
          stock as every Desk page (the atelier pass). */}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, paperToothStyle(colorScheme)]}
      />
      {/* The announcement line — visually quiet (1×1, transparent),
          politely live for screen readers. */}
      <Text
        accessibilityLiveRegion="polite"
        style={styles.announceLine}
        testID="floor-announcement"
      >
        {announcement ?? ''}
      </Text>
      {/* The Floor rides the mobile column like every Desk screen —
          the concrete bleeds full-viewport, the content does not. */}
      <View style={[styles.stageColumn, MOBILE_CONTENT_WIDTH_STYLE]}>
        {/* Floor header — minimize, the board, the clock, finish. One
            number running, three words to move by. */}
        <View style={styles.stageHeader} testID="stage-header">
          <Pressable
            onPress={replaceWithHome}
            accessibilityRole="button"
            accessibilityLabel="Minimize session"
            style={({ pressed }) => [styles.iconButton, pressed ? { opacity: PRESS_DIP } : null]}
            testID="stage-minimize"
          >
            <ChevronLeft size={24} color={colors.text} />
          </Pressable>
          {/* THE MAP CHIP — the board's one toggle: folded or scrolled
              away, it reveals the board (expand + scroll to top); board
              showing at the top, it folds the board away. Touching MAP
              ends the opening phase — the auto-jump never fights the
              toggle. */}
          <Pressable
            onPress={() => {
              openingSettledRef.current = true;
              if (mapCollapsed || !atTop) {
                setMapCollapsed(false);
                revealScrollingRef.current = true;
                scrollRef.current?.scrollTo({ y: 0, animated: true });
              } else {
                setMapCollapsed(true);
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={
              mapCollapsed || !atTop ? 'Show session board' : 'Collapse session board'
            }
            style={({ pressed }) => [styles.mapChipButton, pressed ? { opacity: PRESS_DIP } : null]}
            testID="stage-map"
          >
            <Text style={[styles.headerWord, { color: colors.text }]} numberOfLines={1}>
              {/* The chip's word is its action: Board reveals the day's
                  board; Station folds back to the active station. */}
              {mapCollapsed || !atTop ? 'Board' : 'Station'}
            </Text>
          </Pressable>
          <View style={styles.stageHeaderCenter}>
            <Text style={[styles.stageClock, { color: colors.text }]} numberOfLines={1}>
              {elapsed}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              setConfirmDiscard(false);
              setFinishOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Finish session"
            style={({ pressed }) => [
              styles.finishButton,
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
            testID="stage-finish"
          >
            <Text style={[styles.headerWord, { color: colors.text }]}>
              FINISH
            </Text>
          </Pressable>
        </View>

        {/* THE FLOOR — one document: the board above, the station
            below, the logger docked out of the scroller. */}
        <ScrollView
          ref={scrollRef}
          style={styles.stationScroll}
          contentContainerStyle={[
            styles.stationContent,
            compact ? styles.stationContentCompact : null,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={() => {
            userScrolledRef.current = true;
            revealScrollingRef.current = false;
          }}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          onLayout={(e) => setScrollerH(Math.floor(e.nativeEvent.layout.height))}
          testID="floor-scroll"
        >
          {/* THE SESSION BOARD — the whole session on one timetable grid:
              one fact line above ("{logged} of {planned} sets done · {n} PR"),
              stations down, sets across (done tinted with top-left PR tag,
              current station's next set outlined in red, planned sets muted),
              then ruled rows for adding the other window or another lift. */}
          <View
            style={mapCollapsed ? styles.boardPanelCollapsed : styles.boardPanel}
            onLayout={(e) => {
              const h = Math.ceil(e.nativeEvent.layout.height);
              mapHeightRef.current = h;
              setMapHeight(h);
            }}
            testID="floor-map"
          >
            {mapCollapsed ? null : (
              <>
                <View style={styles.boardFactRow}>
                  <Text
                    style={[styles.boardFactLine, { color: colors.textSecondary }]}
                    testID="floor-map-summary"
                  >
                    {joinFacts([
                      boardOnPartner && partnerBoard
                        ? `${partnerBoard.logged} of ${partnerBoard.planned} sets done`
                        : `${boardSummary.logged} of ${boardSummary.planned} sets done`,
                      boardOnPartner || boardSummary.prs === 0 ? null : `${boardSummary.prs} PR`,
                    ])}
                  </Text>
                  {/* THE BOARD'S LIFTER - You | the partner, the kit's ruled
                      segment in ink, only while attached. */}
                  {attached ? (
                    <View style={styles.boardLifterHold}>
                      <SettingsSegment<'you' | 'partner'>
                        label="Board lifter"
                        tone="ink"
                        height={WHO_SWITCH_HEIGHT}
                        testID="floor-board-lifter"
                        value={boardOnPartner ? 'partner' : 'you'}
                        onChange={(next) => {
                          if (next === boardLifter) return;
                          hapticSelection();
                          setBoardLifter(next);
                        }}
                        cells={[
                          {
                            value: 'you' as const,
                            label: WHO_YOU_TEXT,
                            accessibilityLabel: `${WHO_YOU_TEXT}, board`,
                            testID: 'floor-board-lifter-you',
                          },
                          {
                            value: 'partner' as const,
                            label: partnerName,
                            accessibilityLabel: `${partnerName}, board`,
                            testID: 'floor-board-lifter-partner',
                          },
                        ]}
                      />
                    </View>
                  ) : null}
                </View>
                {boardOnPartner && partnerBoard ? (
                  partnerBoard.rows.length > 0 ? (
                    <SessionTimetable
                      rows={partnerBoard.rows}
                      setColumns={partnerBoard.maxCols}
                      showHeader={partnerBoard.maxCols > 0}
                      testIDPrefix="floor-map-partner"
                    />
                  ) : null
                ) : boardSummary.rows.length > 0 ? (
                  <SessionTimetable
                    rows={boardSummary.rows}
                    setColumns={boardSummary.maxCols}
                    showHeader={boardSummary.maxCols > 0}
                    testIDPrefix="floor-map-grid"
                  />
                ) : null}
                {/* THE OTHER WINDOW'S TAIL — ruled row under the grid with
                    two-step confirm and a chevron. */}
                {otherMissing && otherWindow ? (
                  <Pressable
                    onPress={() => {
                      if (confirmAddWindow) {
                        appendDraftSlots(otherSlots, {
                          sessions: history,
                          overrides: programOverrides,
                          window: otherWindow,
                        });
                        setConfirmAddWindow(false);
                      } else {
                        setConfirmAddWindow(true);
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Add the ${otherWindow.toUpperCase()} exercises to this session${confirmAddWindow ? ', tap again to confirm' : ''}`}
                    style={({ pressed }) => [
                      styles.boardRuledRow,
                      { borderBottomColor: colors.border },
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID={`floor-add-${otherWindow}`}
                  >
                    <Text
                      style={[
                        styles.boardRuledWord,
                        { color: confirmAddWindow ? colors.brandText : colors.text },
                      ]}
                    >
                      {confirmAddWindow
                        ? `Tap again · add ${otherWindow.toUpperCase()} block`
                        : `+ Add ${otherWindow.toUpperCase()} exercises`}
                    </Text>
                    <ChevronRight size={20} color={colors.textMuted} />
                  </Pressable>
                ) : null}
                {/* The board's own add-exercise ruled row. */}
                <Pressable
                  onPress={navigateToExerciseDatabase}
                  accessibilityRole="button"
                  accessibilityLabel="Add exercise from library"
                  style={({ pressed }) => [
                    styles.boardRuledRow,
                    { borderBottomColor: colors.border },
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID="floor-map-add-exercise"
                >
                  <View style={styles.boardRuledLead}>
                    <Plus size={16} color={colors.textMuted} strokeWidth={2} />
                    <Text style={[styles.boardRuledWord, { color: colors.text }]}>
                      Add exercise
                    </Text>
                  </View>
                  <ChevronRight size={20} color={colors.textMuted} />
                </Pressable>
                {cardioDrafts.map((c, i) => {
                  const isActive = instrument === 'cardio' && activeCardio?.localId === c.localId;
                  const total = c.rows.reduce((n, r) => n + r.durationSec, 0);
                  return (
                    <RegisterLine
                      key={c.localId}
                      label={CARDIO_STATIONS[c.station].name}
                      figure={c.rows.length > 0 ? formatCardioDuration(total) : null}
                      muted={!isActive}
                      bold={isActive}
                      onPress={() => {
                        openingSettledRef.current = true;
                        userScrolledRef.current = true;
                        setActiveCardioId(c.localId);
                        setInstrument('cardio');
                        setMapCollapsed(true);
                        scrollRef.current?.scrollToEnd({ animated: true });
                      }}
                      accessibilityLabel={`Cardio, ${CARDIO_STATIONS[c.station].name}, ${c.rows.length} sittings. Focus the machine`}
                      testID={`floor-map-cardio-${i}`}
                      figureTestID={`floor-map-cardio-figure-${i}`}
                    />
                  );
                })}
              </>
            )}
          </View>

          {/* THE STATION — its wrapper floors at the scroller's height
              so the board can ALWAYS clear above the fold, even before
              the ledger grows. */}
          <View style={{ minHeight: scrollerH }}>
          {exercise ? (
            <>
              <View
                style={[
                  styles.stationHead,
                  compact ? styles.stationHeadCompact : null,
                ]}
              >
                <Text
                  style={[
                    styles.stationName,
                    compact ? styles.stationNameCompact : null,
                    Platform.OS === 'web' ? styles.stationNameWeb : null,
                    { color: colors.text },
                  ]}
                  testID="stage-station-name"
                >
                  {exercise.exerciseName}
                </Text>
                <View style={styles.stationMeta}>
                  {/* THE COUNT — done sets of the program's ask; once every
                      planned set is logged (d24) a filled ink tag says so
                      ("All sets done", the PR tag's shape in ink instead of
                      red) with the count beside it. */}
                  <View
                    style={styles.countWrap}
                    accessibilityLabel={countAccessibilityLabel}
                    testID="stage-count"
                  >
                    {stationComplete ? (
                      <View
                        style={[styles.countDoneTag, { backgroundColor: colors.text }]}
                        testID="stage-count-done-tag"
                      >
                        <Text
                          style={[styles.countDoneTagText, { color: colors.background }]}
                        >
                          All sets done
                        </Text>
                      </View>
                    ) : null}
                    <Text
                      style={[styles.countLabel, { color: colors.textMuted }]}
                    >
                      {stationComplete ? `${COPY_MIDDOT} ${countLabel}` : countLabel}
                    </Text>
                  </View>
                  <SwapGlyph
                    onPress={() => setPickerFor(exercise.localId)}
                    label={exercise.exerciseName}
                  />
                  <Pressable
                    onPress={openExerciseRemoveDialog}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${exercise.exerciseName} from session`}
                    style={({ pressed }) => [styles.removeCta, pressed ? { opacity: PRESS_DIP } : null]}
                  >
                    <Text style={[styles.furnitureWord, { color: colors.textMuted }]}>
                      Remove
                    </Text>
                  </Pressable>
                </View>
              </View>

              {/* SETUP, PLAN and LAST — rendered by StationLines from
                  buildStationCopy, replacing + TAGS and the static TARGET
                  whisper 1-for-1. */}
              {stationCopy ? (
                <StationLines
                  copy={stationCopy}
                  setupLabel={exercise.setupLabel}
                  onPressSetup={() => setSetupSheetOpen(true)}
                  partner={attached ? partnerLines : null}
                  stallLine={stationCopy.stallLine}
                  rangeWas={stationCopy.rangeWas}
                  nudgeLine={stationCopy.nudgeLine}
                  rated={exercise.rating != null}
                  testID="stage-station-lines"
                />
              ) : null}

              {/* A STATION OUT OF SYNC (owner, 2026-12-28): the partner
                  line keeps `Tina not today`; under it the reason, from
                  the reads, and the two ways back - the kit's text
                  button (Floor's continuity undo is the same grammar). */}
              {stationOutOfSync ? (
                <View style={styles.continuityNoteWrap} testID="station-out-of-sync">
                  <Text
                    style={[styles.continuityNoteText, { color: colors.textMuted }]}
                    testID="station-out-of-sync-reason"
                  >
                    {stationOutOfSyncReason}
                  </Text>
                  <View style={styles.continuityNoteRow}>
                    <Pressable
                      onPress={() => forceShareStation(movementName)}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.continuityUndoButton,
                        pressed ? { opacity: PRESS_DIP } : null,
                      ]}
                      testID="station-share-anyway"
                    >
                      <Text style={[styles.continuityUndoWord, { color: colors.text }]}>
                        Share this station anyway
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void partner.refresh()}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.continuityUndoButton,
                        pressed ? { opacity: PRESS_DIP } : null,
                      ]}
                      testID="station-reread-plan"
                    >
                      <Text style={[styles.continuityUndoWord, { color: colors.text }]}>
                        Re-read her plan
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              {/* First-setup transition feedback — one quiet note with inline
                  UNDO after SAME SETUP / NAME OLD LIFTS, or the offline honest
                  line (Run D). Renders nothing on the idle Floor. */}
              {activeContinuityNote ? (() => {
                if (activeContinuityNote.kind === 'basis') {
                  // run 16 — the dock's switch, in one sentence, with its UNDO.
                  return (
                    <View
                      style={styles.continuityNoteWrap}
                      testID="stage-setup-continuity-note"
                    >
                      <View style={styles.continuityNoteRow}>
                        <Text
                          style={[
                            styles.continuityNoteText,
                            { color: colors.textSecondary },
                          ]}
                          testID="stage-setup-continuity-note-text"
                        >
                          {activeContinuityNote.message}
                        </Text>
                        {canUndoBasisSwitch ? (
                          <Pressable
                            onPress={handleUndoBasisSwitch}
                            accessibilityRole="button"
                            accessibilityLabel="Undo basis change"
                            style={({ pressed }) => [
                              styles.continuityUndoButton,
                              pressed ? { opacity: PRESS_DIP } : null,
                            ]}
                            testID="stage-setup-continuity-undo"
                          >
                            <Text
                              style={[
                                styles.continuityUndoWord,
                                { color: colors.text },
                              ]}
                            >
                              Undo
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  );
                }
                if (activeContinuityNote.kind !== 'relabeled') {
                  return (
                    <View
                      style={styles.continuityNoteWrap}
                      testID="stage-setup-continuity-note"
                    >
                      <Text
                        style={[
                          styles.continuityNoteText,
                          { color: colors.textSecondary },
                        ]}
                        testID="stage-setup-continuity-note-text"
                      >
                        {activeContinuityNote.message}
                      </Text>
                    </View>
                  );
                }
                const formatted = formatFirstSetupFloorNote(activeContinuityNote.outcome);
                const undoDisabled = undoBusy || !isOnline;
                return (
                  <View
                    style={styles.continuityNoteWrap}
                    testID="stage-setup-continuity-note"
                  >
                    <View style={styles.continuityNoteRow}>
                      <SetupSentenceText
                        parts={formatted.parts}
                        style={[
                          styles.continuityNoteText,
                          {
                            color: formatted.isPartial
                              ? colors.brandText
                              : colors.textSecondary,
                          },
                        ]}
                        testID="stage-setup-continuity-note-text"
                      />
                      {formatted.canUndo ? (
                        <Pressable
                          onPress={() => void handleUndoFirstSetupRelabel()}
                          disabled={undoDisabled}
                          accessibilityRole="button"
                          accessibilityLabel="Undo setup change"
                          accessibilityState={{ disabled: undoDisabled }}
                          style={({ pressed }) => [
                            styles.continuityUndoButton,
                            pressed && !undoDisabled ? { opacity: PRESS_DIP } : null,
                          ]}
                          testID="stage-setup-continuity-undo"
                        >
                          <Text
                            style={[
                              styles.continuityUndoWord,
                              { color: undoDisabled ? colors.textMuted : colors.text },
                            ]}
                          >
                            {undoBusy ? 'Undoing' : 'Undo'}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                    {undoError ? (
                      <Text
                        style={[styles.continuityUndoError, { color: colors.brandText }]}
                        testID="stage-setup-continuity-undo-error"
                      >
                        {undoError}
                      </Text>
                    ) : null}
                  </View>
                );
              })() : null}

              {/* Q14: the swap she made here, carried to my station. */}
              {partnerSwap ? (
                <View style={styles.continuityNoteWrap} testID="stage-partner-swap-note">
                  <View style={styles.continuityNoteRow}>
                    <Text
                      style={[styles.continuityNoteText, { color: colors.textMuted }]}
                      testID="stage-partner-swap-note-text"
                    >
                      {`Swapped with ${partnerName}: ${partnerSwap.toName}`}
                    </Text>
                    {partnerSwapPending ? (
                      <Pressable
                        onPress={carryPartnerSwap}
                        accessibilityRole="button"
                        accessibilityLabel="Swap"
                        style={({ pressed }) => [
                          styles.continuityUndoButton,
                          pressed ? { opacity: PRESS_DIP } : null,
                        ]}
                        testID="stage-partner-swap-apply"
                      >
                        <Text style={[styles.continuityUndoWord, { color: colors.text }]}>Swap</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              ) : null}

              {/* Q6: the switch is wanted and her session is not the one
                  attached - one muted meta line in the note slot. It
                  leaves when she starts or when the intent clears. */}
              {partnerWaiting ? (
                <View style={styles.continuityNoteWrap} testID="stage-partner-waiting">
                  <View style={styles.continuityNoteRow}>
                    <Text
                      style={[styles.continuityNoteText, { color: colors.textMuted }]}
                      testID="stage-partner-waiting-text"
                    >
                      {`Waiting for ${partnerName}'s session. The switch appears when she starts.`}
                    </Text>
                    <Pressable
                      onPress={() => void partner.refresh()}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.continuityUndoButton,
                        pressed ? { opacity: PRESS_DIP } : null,
                      ]}
                      testID="waiting-reread"
                    >
                      <Text style={[styles.continuityUndoWord, { color: colors.text }]}>
                        Re-read
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              {/* THE FORM CHECK — the mid-workout reference: the
                  station's plate (monochrome, collapsed strip, tap to
                  open the full engraving) + its cues truncated at
                  three lines with READ MORE. One furniture word opens
                  the whole thing; it closes when the station changes
                  (mid-set, the answer is one tap, never a scroll). */}
              {(() => {
                const entry = plateEntry;
                if (!entry?.image && !entry?.instructions) return null;
                return (
                  <View
                    ref={formBlockRef}
                    onLayout={(e) => {
                      formBlockYRef.current = e.nativeEvent.layout.y;
                    }}
                    testID={`form-check-${exercise.localId}`}
                  >
                    <Pressable
                      onPress={() => setFormOpen((o) => !o)}
                      accessibilityRole="button"
                      accessibilityLabel={formOpen ? 'Hide form check' : 'Show form check — plate and cues'}
                      style={({ pressed }) => [
                        styles.formToggle,
                        compact ? styles.formToggleCompact : null,
                        { borderTopColor: colors.border },
                        pressed ? { opacity: PRESS_DIP } : null,
                      ]}
                      testID="form-check-toggle"
                    >
                      <Text style={[styles.formToggleWord, { color: colors.text }]}>
                        How to do it
                      </Text>
                      <ChevronRight size={20} color={colors.textMuted} />
                    </Pressable>
                    {formOpen ? (
                      <View style={styles.formPanel}>
                        {/* The plate — fully open inside the HOW-TO, no
                            second toggle (the owner's call: opening the
                            how-to IS asking for the picture). The loop
                            answers to the owner too: one tap holds the
                            frame, one more releases it. */}
                        {entry.image ? (
                          <Pressable
                            onPress={entry.imageB ? () => setPlatePaused((p) => !p) : undefined}
                            accessibilityRole="imagebutton"
                            accessibilityLabel={
                              entry.imageB
                                ? `Plate: ${exercise.exerciseName} — ${platePaused ? 'held; tap to resume' : 'tap to hold'}`
                                : `Plate: ${exercise.exerciseName}`
                            }
                            style={({ pressed }) => [
                              styles.formPlate,
                              { borderColor: colors.border },
                              pressed ? { opacity: PRESS_DIP } : null,
                            ]}
                            testID="form-plate"
                          >
                            <View style={styles.formPlateStack}>
                              <Image
                                source={{ uri: plateUrl(entry.image) }}
                                style={[
                                  StyleSheet.absoluteFillObject,
                                  plateFilterStyle,
                                ] as unknown as ImageStyle[]}
                                accessibilityElementsHidden
                                testID="form-plate-image-a"
                                resizeMode="cover"
                              />
                              {entry.imageB ? (
                                <Animated.View
                                  style={[
                                    StyleSheet.absoluteFillObject,
                                    IS_WEB
                                      ? ([
                                          plateLoopCss,
                                          { animationPlayState: platePaused ? 'paused' : 'running' },
                                        ] as unknown as import('react-native').ViewStyle)
                                      : ({ opacity: plateBOpacity } as unknown as import('react-native').ViewStyle),
                                    {
                                      transform: plateOffset
                                        ? ([{ translateX: -plateOffset.dx, translateY: -plateOffset.dy }] as unknown as import('react-native').ViewStyle['transform'])
                                        : undefined,
                                    },
                                  ]}
                                >
                                  <Image
                                    source={{ uri: plateUrl(entry.imageB) }}
                                    style={[
                                      StyleSheet.absoluteFillObject,
                                      plateFilterStyle,
                                    ] as unknown as ImageStyle[]}
                                    accessibilityElementsHidden
                                    testID="form-plate-image-b"
                                    resizeMode="cover"
                                  />
                                </Animated.View>
                              ) : null}
                            </View>
                            {entry.imageB ? (
                              <Text style={[styles.formPlateWord, { color: colors.textMuted }]}>
                                {platePaused ? 'HELD' : '1 · 2'}
                              </Text>
                            ) : null}
                          </Pressable>
                        ) : null}
                        {entry.instructions ? (
                          <View>
                            <Text
                              style={[styles.formCues, { color: colors.text }]}
                              numberOfLines={readingOpen ? undefined : 3}
                            >
                              {entry.instructions}
                            </Text>
                            {entry.instructions.length > 140 ? (
                              <Pressable
                                onPress={() => setReadingOpen((o) => !o)}
                                accessibilityRole="button"
                                accessibilityLabel={readingOpen ? 'Show less' : 'Read more'}
                                style={({ pressed }) => [
                                  styles.readMoreHold,
                                  pressed ? { opacity: PRESS_DIP } : null,
                                ]}
                                testID="form-read-more"
                              >
                                <Text style={[styles.readMoreWord, { color: colors.brandText }]}>
                                  {readingOpen ? 'READ LESS' : 'READ MORE'}
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })()}

              {/* THE SET ROW — horizontal timetable strip: one done cell per
                  logged set (PR stamp top-left on records, remove top-right),
                  one red-outlined live cell for the next set (the quiet add
                  cell, "Add set", once the plan is reached — d24), and muted
                  planned cells. */}
              <StationSets
                sets={onPartnerSide ? partnerSetItems : stationSetItems}
                plannedSets={targetSets}
                targetRange={activeTargetRangeText}
                unit={onPartnerSide ? partnerUnit : stationUnit}
                bodyweight={isBodyweight}
                onRemove={openSetRemoveDialog}
                testIDPrefix="stage-set"
              />
              {/* Her queued sets (D6): pending on her side, never blocking
                  the bench - the set row says so under the strip. */}
              {onPartnerSide && partnerPendingSets.length > 0 ? (
                <Text
                  style={[styles.countLabel, { color: colors.textMuted }]}
                  testID="stage-set-syncing"
                >
                  {PARTNER_SYNCING_TEXT}
                </Text>
              ) : null}

              {/* THE VERDICT — renders once the station has a logged set:
                  question over three 60px cells (glyph + word); while every
                  planned set is logged and no verdict is given, the label
                  gives way to the body-type statement "{n} of {n} sets done.
                  How did the weight feel?" (d24); chosen cell fills red and a
                  ruled Next time line replaces the question when the plan can
                  project next session (sentence fallback otherwise). */}
              {(onPartnerSide
                ? partnerSetCount > 0
                : exercise.sets.length + myPartnerLoggedSets.length > 0) ? (
                <View ref={ratingRowRef}>
                  <VerdictRow
                    rating={onPartnerSide ? partnerRating : activeRating}
                    bodyweight={isBodyweight}
                    nextCopy={activeNextCopy}
                    nudge={
                      (activeNextCopy ?? (onPartnerSide ? partnerStationCopy : stationCopy))
                        ?.nudgeLine ?? null
                    }
                    onRate={(r) => {
                      if (onPartnerSide) void handlePartnerRate(r);
                      else {
                        setDraftExerciseRating(exercise.localId, r);
                        // A rating the partner typed for me lives on his
                        // row of my session: my tap updates that row too
                        // (live on his phone, and the receipt agrees).
                        const mine = myPartnerLoggedLifts[myPartnerLoggedLifts.length - 1];
                        if (mine && mine.rating !== r && draftSession?.serverSessionId) {
                          void WorkoutService.updateLiftFields(
                            mine.id,
                            { rating: r },
                            draftSession.serverSessionId,
                          );
                        }
                      }
                    }}
                    complete={
                      onPartnerSide
                        ? targetSets > 0 && partnerSetCount >= targetSets
                        : stationComplete
                    }
                    plannedSets={targetSets}
                    testID={`stage-rating-${exercise.localId}`}
                  />
                </View>
              ) : null}

              {index < exercises.length - 1 ?(
                <NextStation
                  name={
                    stationNeedsRating
                      ? 'Rate the weight to continue'
                      : exercises[index + 1].exerciseName
                  }
                  onPress={() => setStationIndex(index + 1)}
                  bright={sideRestClock.settled}
                  gated={stationNeedsRating}
                  gatedInk={stationNeedsRating}
                  testID="stage-next-station"
                />
              ) : null}

              {/* THE CARDIO SECTION — the machines' stations: name + the
                  total-time figure, every committed sitting a ruled row
                  (duration · the prescription → the outcomes), remove
                  per row, remove per station. The DOCK rides the bottom
                  plate when a machine is focused. */}
              {cardioDrafts.map((c) => {
                const spec = CARDIO_STATIONS[c.station];
                const total = c.rows.reduce((n, r) => n + r.durationSec, 0);
                return (
                  <View key={c.localId} style={styles.cardioStation} testID={`cardio-station-${c.station}`}>
                    <View style={styles.cardioHead}>
                      <Text style={[styles.cardioName, { color: colors.text }]} numberOfLines={1}>
                        {spec.name}
                      </Text>
                      <Text style={[styles.cardioTotal, { color: colors.textMuted }]}>
                        {c.rows.length > 0 ? formatCardioDuration(total) : 'READY'}
                      </Text>
                      <Pressable
                        onPress={() => openCardioRemoveDialog(c.localId, spec.name, c.rows.length)}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${spec.name} from session`}
                        style={({ pressed }) => [styles.removeCta, pressed ? { opacity: PRESS_DIP } : null]}
                      >
                        <Text style={[styles.furnitureWord, { color: colors.textMuted }]}>
                          REMOVE
                        </Text>
                      </Pressable>
                    </View>
                    {c.rows.map((r, ri) => (
                      <View key={r.localId} style={styles.ledgerLine}>
                        <View style={styles.ledgerLineFlex}>
                          <RegisterLine
                            monoLabel
                            label={`${String(ri + 1).padStart(2, '0')} · ${formatCardioDuration(r.durationSec)}`}
                            figure={
                              r.distanceM != null || r.kcal != null
                                ? joinFacts([
                                    r.distanceM != null ? formatCardioDistance(r.distanceM) : null,
                                    r.kcal != null ? `${r.kcal} kcal` : null,
                                  ])
                                : null
                            }
                            muted
                            testID={`cardio-row-${c.station}-${ri}`}
                          />
                        </View>
                        <Pressable
                          onPress={() => removeCardioRow(c.localId, r.localId)}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove cardio sitting ${ri + 1}`}
                          style={({ pressed }) => [
                            styles.ledgerRemove,
                            pressed ? { opacity: PRESS_DIP } : null,
                          ]}
                          testID={`cardio-row-remove-${c.station}-${ri}`}
                        >
                          <Text style={[styles.ledgerRemoveGlyph, { color: colors.textMuted }]}>×</Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                );
              })}

              {/* The adder — 44 tall, plus glyph and "Add exercise" in sentence case. */}
              <Pressable
                onPress={navigateToExerciseDatabase}
                accessibilityRole="button"
                accessibilityLabel="Add exercise from library"
                style={({ pressed }) => [styles.addExerciseCta, pressed ? { opacity: PRESS_DIP } : null]}
                testID="stage-add-exercise"
              >
                <Plus size={16} color={colors.textMuted} strokeWidth={2} />
                <Text style={[styles.addExerciseWord, { color: colors.textMuted }]}>
                  Add exercise
                </Text>
              </Pressable>

              {sessionError ? (
                <Text style={[styles.errorText, { color: colors.alert }]}>
                  {sessionError}
                </Text>
              ) : null}
            </>
          ) : cardioDrafts.length === 0 ? (
            <View>
              <Text style={[styles.ledgerEmpty, { color: colors.textMuted }]}>
                No exercises in this session.
              </Text>
              <Pressable
                onPress={navigateToExerciseDatabase}
                accessibilityRole="button"
                accessibilityLabel="Add exercise from library"
                style={({ pressed }) => [styles.addExerciseCta, pressed ? { opacity: PRESS_DIP } : null]}
                testID="stage-add-exercise"
              >
                <Plus size={16} color={colors.textMuted} strokeWidth={2} />
                <Text style={[styles.addExerciseWord, { color: colors.textMuted }]}>
                  Add exercise
                </Text>
              </Pressable>
            </View>
          ) : null}
          </View>
        </ScrollView>

        {/* THE DOCK ZONE — ONE instrument under the screen's one 2px
            rule, never scrolling away: the logger (iron) or the cardio
            dock (the machines). The focus follows the last board tap —
            one counter, one question at a time. The zone's own frame is
            the dock's top edge, measured so the rating row can be
            brought above it (d25). */}
        <View ref={dockRef}>
        {instrument === 'cardio' && activeCardio ? (
          <TheCardioDock
            station={activeCardio.station}
            armed={activeCardio.armed}
            rowCount={activeCardio.rows.length}
            onArmedChange={(patch) => updateCardioArmed(activeCardio.localId, patch)}
            onLog={() => {
              if (activeCardio.armed.durationSec == null) {
                showToast('error', 'Set the time first');
                return;
              }
              commitCardioRow(activeCardio.localId);
              hapticImpactLight();
            }}
            testID="cardio-dock"
          />
        ) : exercise ? (
          <TheLogger
            setNumber={
              (onPartnerSide
                ? partnerSetCount
                : exercise.sets.length + myPartnerLoggedSets.length) + 1
            }
            plannedSets={targetSets > 0 ? targetSets : null}
            rated={onPartnerSide ? partnerRating != null : exercise.rating != null}
            bodyweight={isBodyweight}
            weight={onPartnerSide ? partnerArmed.weight : armed.weight}
            reps={onPartnerSide ? partnerArmed.reps : armed.reps}
            kickerTarget={(onPartnerSide ? partnerStationCopy : stationCopy)?.kickerTarget ?? null}
            loadBasis={onPartnerSide ? (partnerStation?.loadBasis ?? exercise.loadBasis) : exercise.loadBasis}
            side={onPartnerSide ? partnerSide : stationSide}
            rest={restLine}
            suggestArm={activeSuggestArm}
            unit={onPartnerSide ? partnerUnit : stationUnit}
            lifterUnit={onPartnerSide ? partner.unit : unit}
            canFixPastSets={onPartnerSide ? false : canFixPastSets}
            onFixPastSets={openFixPastSets}
            twoImplements={twoImplements}
            onSwitchBasis={handleSwitchBasisForDock}
            who={
              sharedStation
                ? { partner: partnerName, selected: who, onSelect: handleSelectWho }
                : null
            }
            onLog={onPartnerSide ? () => void handlePartnerLog() : handleLog}
            onChangeWeight={(weight) =>
              onPartnerSide ? setPartnerArmed({ ...partnerArmed, weight }) : setArmed({ ...armed, weight })
            }
            onChangeReps={(reps) =>
              onPartnerSide ? setPartnerArmed({ ...partnerArmed, reps }) : setArmed({ ...armed, reps })
            }
            testID="armed-set"
          />
        ) : null}
        </View>

        {/* Finish — the summary sheet. */}
        <MobileDialog
          visible={finishOpen}
          onOpenChange={(open) => {
            if (!open) setFinishOpen(false);
          }}
          title="Finish session"
          testID="stage-finish-dialog"
        >
          {/* d24 — NOT RATED: every station that logged a set and carries
              no verdict, in session order, each with the three verdict
              cells under its name. A tap rates it there; the row leaves
              the list and the count falls; the section goes when none
              remain. Never a block on Save. */}
          {unratedStations.length > 0 ? (
            <View style={styles.finishUnrated} testID="stage-finish-unrated">
              <Text
                style={[styles.finishRowLabel, { color: colors.textMuted }]}
                testID="stage-finish-unrated-count"
              >
                {`Not rated ${COPY_MIDDOT} ${unratedStations.length}`}
              </Text>
              <View
                style={[
                  styles.finishUnratedListCap,
                  {
                    maxHeight: finishUnratedListMaxHeight(windowHeight, {
                      cardioRow: cardioRowsTotal > 0,
                      noSetsLine: noSetsStations.length > 0,
                    }),
                  },
                ]}
              >
                <ScrollView style={styles.finishUnratedList} testID="stage-finish-unrated-list">
                  {unratedStations.map((st) => (
                    <View
                      key={st.localId}
                      style={styles.finishUnratedRow}
                      testID={`stage-finish-unrated-${st.localId}`}
                    >
                      <Text style={[styles.finishUnratedName, { color: colors.text }]}>
                        {st.exerciseName}
                      </Text>
                      <VerdictRow
                        rating={st.rating}
                        compact
                        onRate={(r) => setDraftExerciseRating(st.localId, r)}
                        testID={`stage-finish-rating-${st.localId}`}
                      />
                    </View>
                  ))}
                </ScrollView>
              </View>
            </View>
          ) : null}
          {/* d24 — NO SETS LOGGED: said in the muted meta style, one line
              that wraps; information only. */}
          {noSetsStations.length > 0 ? (
            <Text
              style={[styles.finishNoSets, { color: colors.textMuted }]}
              testID="stage-finish-nosets"
            >
              {`No sets logged: ${noSetsStations.map((st) => st.exerciseName).join(', ')}`}
            </Text>
          ) : null}
          <View style={styles.finishSummary}>
            {([
              { label: 'Sets', value: String(finishSets) },
              { label: 'Time', value: elapsed },
              {
                label: 'Moved',
                value: `${formatVolumeWeight(sessionKg, unit)} ${weightUnitLabel(unit)}`,
              },
              ...(cardioRowsTotal > 0
                ? [{ label: 'Cardio', value: formatCardioDuration(cardioSecTotal) }]
                : []),
            ]).map((row, rowIdx) => (
              <View
                key={row.label}
                style={[
                  styles.finishRow,
                  rowIdx > 0
                    ? [styles.finishRowRule, { borderTopColor: colors.border }]
                    : null,
                ]}
              >
                <Text style={[styles.finishRowLabel, { color: colors.textMuted }]}>
                  {row.label}
                </Text>
                <Text style={[styles.finishRowValue, { color: colors.text }]}>
                  {row.value}
                </Text>
              </View>
            ))}
          </View>
          <View style={styles.finishNotesGroup}>
            <Text style={[styles.finishRowLabel, { color: colors.textMuted }]}>
              Notes
            </Text>
            <TextInput
              value={draft?.notes ?? ''}
              onChangeText={setDraftNotes}
              placeholder="How did it feel?"
              placeholderTextColor={colors.textSecondary}
              accessibilityLabel="Notes"
              onFocus={() => setNotesFocused(true)}
              onBlur={() => setNotesFocused(false)}
              style={[
                styles.finishNotesInput,
                {
                  color: colors.text,
                  borderBottomWidth: notesFocused ? 2 : 1,
                  borderBottomColor: notesFocused ? colors.text : colors.border,
                },
              ]}
            />
          </View>
          <View style={{ height: 16 }} />
          <MobilePrimaryButton
            onPress={handleSave}
            loading={isSaving}
            disabled={finishSets === 0 && cardioRowsTotal === 0}
            testID="stage-save"
          >
            {finishSets > 0 || cardioRowsTotal > 0
              ? joinFacts([
                  'Save session',
                  finishSets > 0
                    ? `${finishSets} ${finishSets === 1 ? 'set' : 'sets'}`
                    : `${Math.round(cardioSecTotal / 60)} min`,
                ])
              : 'Log a set first'}
          </MobilePrimaryButton>
          <View style={{ height: 8 }} />
          <Pressable
            onPress={() => {
              if (!confirmDiscard) {
                setConfirmDiscard(true);
                return;
              }
              setFinishOpen(false);
              // Q47c: discard deletes the server row too; the reset
              // alone exits — the dispatcher's redirect is the one
              // navigation.
              discardSession();
            }}
            accessibilityRole="button"
            accessibilityLabel={
              confirmDiscard
                ? (discardConfirmLabel ?? 'Tap again to discard session')
                : 'Discard session'
            }
            style={({ pressed }) => [
              styles.discardButton,
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
            testID="stage-discard"
          >
            <Text style={[styles.discardLabel, { color: colors.brandText }]}>
              {confirmDiscard ? (discardConfirmLabel ?? 'Tap again to discard') : 'Discard session'}
            </Text>
          </Pressable>
        </MobileDialog>

        {/* Remove station — confirms before dropping the station and its sets. */}
        <MobileDialog
          visible={activeStationRemove !== null}
          onOpenChange={(open) => {
            if (!open) closeStationRemoveDialog();
          }}
          testID="stage-remove-dialog"
        >
          {activeStationRemove ? (
            <>
              <Text
                accessibilityRole="header"
                style={[styles.confirmTitle, { color: colors.text }]}
                testID="stage-remove-title"
              >
                {`Remove ${activeStationRemove.name}?`}
              </Text>
              <Text
                style={[styles.confirmBody, { color: colors.textSecondary }]}
                testID="stage-remove-message"
              >
                {stationRemoveLine}
              </Text>
              <MobilePrimaryButton
                onPress={closeStationRemoveDialog}
                testID="stage-remove-cancel"
              >
                Keep it
              </MobilePrimaryButton>
              <View style={styles.confirmActionGap} />
              <Pressable
                onPress={confirmStationRemove}
                accessibilityRole="button"
                accessibilityLabel="Remove"
                style={({ pressed }) => [
                  styles.discardButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="stage-remove-confirm"
              >
                <Text style={[styles.discardLabel, { color: colors.brandText }]}>
                  Remove
                </Text>
              </Pressable>
            </>
          ) : null}
        </MobileDialog>

        {/* Remove logged set — confirms before dropping a done set from the strip. */}
        <MobileDialog
          visible={activeSetRemove !== null}
          onOpenChange={(open) => {
            if (!open) closeSetRemoveDialog();
          }}
          testID="stage-set-remove-dialog"
        >
          {activeSetRemove ? (
            <>
              <Text
                accessibilityRole="header"
                style={[styles.confirmTitle, { color: colors.text }]}
                testID="stage-set-remove-title"
              >
                {`Remove set ${activeSetRemove.position}?`}
              </Text>
              <Text
                style={[styles.confirmBody, { color: colors.textSecondary }]}
                testID="stage-set-remove-message"
              >
                {activeSetRemove.summary}
              </Text>
              <MobilePrimaryButton
                onPress={closeSetRemoveDialog}
                testID="stage-set-remove-cancel"
              >
                Keep it
              </MobilePrimaryButton>
              <View style={styles.confirmActionGap} />
              <Pressable
                onPress={confirmSetRemove}
                accessibilityRole="button"
                accessibilityLabel="Remove set"
                style={({ pressed }) => [
                  styles.discardButton,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID="stage-set-remove-confirm"
              >
                <Text style={[styles.discardLabel, { color: colors.brandText }]}>
                  Remove set
                </Text>
              </Pressable>
            </>
          ) : null}
        </MobileDialog>

        {/* Mid-workout swap — the swap bench over the floor. Catalog
            exercises rank alternatives; custom-named lifts (no slug) have
            nothing to rank and swap from the library instead. */}
        {pickerExercise && pickerExercise.exerciseSlug ? (
          <InkRail
            currentSlug={pickerExercise.exerciseSlug}
            open={pickerFor !== null}
            onOpenChange={(next) => {
              if (!next) setPickerFor(null);
            }}
            onSwap={(next) => {
              const target = pickerFor;
              if (!target) return;
              setPickerFor(null);
              if (!exercise) return;
              const args = {
                targetLocalId: target,
                next,
                fromName: exercise.exerciseName,
                partnerSessionId: partnerAttachedId,
                position: exercise.position,
                setupLabel: exercise.setupLabel,
                loadBasis: exercise.loadBasis,
                loadUnit: exercise.loadUnit,
                eachSide: exercise.eachSide,
              };
              // Q13: a swap on a shared attached station is written to
              // the partner's running session as one tagged row, so her
              // phone reads the change too. Q18: scope "Both of us" does
              // it, "Just me" leaves her station alone. Q46 (owner,
              // 2026-12-26): a shared swap while the remembered scope is
              // "Just me" is asked once here instead of silently losing
              // the partner switch on the new lift.
              if (exercise && sharedStation && partnerAttachedId && swapScope !== 'both') {
                setSwapBothPrompt(args);
                return;
              }
              applySessionSwap(
                args,
                sharedStation && partnerAttachedId && swapScope === 'both' ? 'both' : 'me',
              );
            }}
            swapScope={sharedStation && partnerAttachedId ? swapScope : undefined}
            onSwapScopeChange={(next) => setSplitPreference({ swapScope: next })}
            testID="live-swap-picker"
          />
        ) : null}

        {/* Q46: the swap-scope prompt at the moment of the swap. */}
        <MobileDialog
          visible={swapBothPrompt !== null}
          onOpenChange={(open) => {
            if (!open) setSwapBothPrompt(null);
          }}
          title="Swap for both of us?"
          testID="swap-both-dialog"
        >
          {swapBothPrompt ? (
            <>
              <Text
                accessibilityRole="header"
                style={[styles.confirmTitle, { color: colors.text }]}
                testID="swap-both-title"
              >
                Swap for both of us?
              </Text>
              <Text
                style={[styles.confirmBody, { color: colors.textSecondary }]}
                testID="swap-both-message"
              >
                {`${partnerName} also has ${swapBothPrompt.fromName} on this station. Swapping for both keeps the partner switch here; just you leaves ${partnerName} on the old lift.`}
              </Text>
              <MobilePrimaryButton
                onPress={() => {
                  const pending = swapBothPrompt;
                  setSwapBothPrompt(null);
                  if (!pending) return;
                  setSplitPreference({ swapScope: 'both' });
                  applySessionSwap(pending, 'both');
                }}
                testID="swap-both-both"
              >
                Both of us
              </MobilePrimaryButton>
              <View style={styles.confirmActionGap} />
              <MobilePrimaryButton
                variant="secondary"
                onPress={() => {
                  const pending = swapBothPrompt;
                  setSwapBothPrompt(null);
                  if (!pending) return;
                  setSplitPreference({ swapScope: 'me' });
                  applySessionSwap(pending, 'me');
                }}
                testID="swap-both-me"
              >
                Just me
              </MobilePrimaryButton>
            </>
          ) : null}
        </MobileDialog>

        {/* Setup switcher, load-basis toggle, and station note (D6, D7, D10, D11). */}
        {exercise ? (
          <SetupSheet
            open={setupSheetOpen}
            onOpenChange={setSetupSheetOpen}
            exerciseName={exercise.exerciseName}
            modality={plateEntry?.modality}
            currentSetupLabel={onPartnerSide ? (partnerStation?.setupLabel ?? null) : exercise.setupLabel}
            currentLoadBasis={onPartnerSide ? (partnerStation?.loadBasis ?? 'total') : exercise.loadBasis}
            armedWeight={onPartnerSide ? partnerArmed.weight : armed.weight}
            currentLoadUnit={onPartnerSide ? partnerUnit : stationUnit}
            note={exercise.note}
            setups={onPartnerSide ? partnerSetups : movementSetups}
            unit={onPartnerSide ? partner.unit : unit}
            loggedSetsCount={onPartnerSide ? partnerSetCount : exercise.sets.length}
            movementLoggedSetsCount={
              onPartnerSide
                ? partnerLiftsToday.reduce((sum, lift) => sum + lift.sets.length, 0)
                : movementLoggedSetsCount
            }
            // Her side: the sheet edits her station facts for the write
            // only - no first-setup relabel, no history written.
            isAuthenticated={onPartnerSide ? false : isAuthenticated}
            isOnline={isOnline}
            onSelectSetup={onPartnerSide ? handlePartnerSelectSetup : handleSelectSetup}
            onFirstSetupRelabeled={handleFirstSetupRelabeled}
            onOfflineFirstSetup={handleOfflineFirstSetup}
            onChangeLoadBasis={onPartnerSide ? handlePartnerChangeBasis : handleChangeLoadBasis}
            onChangeLoadUnit={handleChangeLoadUnit}
            currentEachSide={onPartnerSide ? (partnerStation?.eachSide ?? false) : stationEachSide}
            sideWord={stationSideWord}
            onChangeEachSide={onPartnerSide ? handlePartnerChangeEachSide : handleChangeEachSide}
            onChangeNote={(nextNote) => setDraftExerciseNote(exercise.localId, nextNote)}
            onFixPastSets={onPartnerSide ? undefined : openFixPastSets}
            testID="stage-setup-sheet"
          />
        ) : null}

        {/* The shared relabel sheet, opened from "Fix past sets" on its
            LOAD BASIS section (d22): re-read this setup's whole history
            in the other basis, with the exact UNDO. */}
        {exercise ? (
          <SetupRelabelSheet
            open={basisSheetOpen}
            onOpenChange={setBasisSheetOpen}
            exerciseName={exercise.exerciseName}
            setup={basisSheetSetup}
            setups={basisSheetRows}
            unit={unit}
            isOnline={isOnline}
            onRelabeled={handleFloorSheetRelabeled}
            onLoadBasisChanged={handleLoadBasisChanged}
            onLoadBasisRestored={handleLoadBasisRestored}
            initialSection="load-basis"
            testID="stage-setup-sheet-basis"
          />
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  boardFactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  boardFactLine: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    flex: 1,
  },
  // The board's You | partner segment: two even cells, the dock switch's height.
  boardLifterHold: {
    width: 144,
  },
  // My station the partner does not carry: the name and the reason, in red.
  boardPartnerMissing: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
  boardRuledRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: 1,
  },
  boardRuledLead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  boardRuledWord: {
    ...theme.typography.mobileBody,
  },
  announceLine: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
  stageColumn: {
    flex: 1,
  },
  shell: {
    flex: 1,
    // iOS 27 LIQUID GLASS GUARD — matches BoardShell's shift so the
    // Floor's header clears the frosted zone on every iPhone.
    paddingTop: 24,
  },
  stageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    paddingHorizontal: 8,
    gap: 4,
  },
  stageHeaderCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The clock — the Floor's only running figure in the chrome. It
  // NEVER animates (time-driven figures render static — thesis §6).
  stageClock: {
    ...theme.typography.mobileFigure,
    fontWeight: '700',
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapChipButton: {
    minWidth: 44,
    height: 44,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerWord: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  finishButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 4,
  },
  stationScroll: { flex: 1 },
  stationContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
  },
  stationContentCompact: {
    paddingTop: 0,
  },
  // THE SESSION BOARD — timetable grid + ruled tail rows.
  boardPanel: {
    paddingTop: 4,
    paddingBottom: 12,
  },
  boardPanelCollapsed: {
    paddingVertical: 0,
  },
  stationHead: {
    gap: 4,
    marginBottom: 0,
    marginTop: BLOCK_GAP,
  },
  stationHeadCompact: {
    marginTop: 0,
    gap: 0,
  },
  stationName: {
    ...theme.typography.mobileTitle,
  },
  stationNameCompact: {
    fontSize: COMPACT_TITLE_SIZE,
    lineHeight: COMPACT_TITLE_LINE_HEIGHT,
  },
  stationNameWeb: {
    textWrap: 'balance',
  } as unknown as TextStyle,
  stationMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
  },
  // THE COUNT — done sets of the program's ask, sitting left in the count row.
  countWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  countLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
  // d24 — THE DONE TAG: the PR tag's shape in ink instead of red (11px, 700,
  // caps by style, 4 by 6, square). Completion is a state, said in ink.
  countDoneTag: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderRadius: theme.shapes.tag,
  },
  countDoneTagText: {
    ...theme.typography.mobileTag,
    textTransform: 'uppercase',
  },
  furnitureWord: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  removeCta: {
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  // One cardio sitting line: the register + the remove affordance at the
  // right edge (a mis-log needs its undo).
  ledgerLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  ledgerLineFlex: {
    flex: 1,
  },
  ledgerRemove: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ledgerRemoveGlyph: {
    ...theme.typography.mobileFigure,
    fontWeight: '600',
  },
  // ── THE FORM CHECK (mid-workout reference) ─────────────────────────
  formToggle: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderTopWidth: 1,
    marginTop: 12,
  },
  formToggleCompact: {
    minHeight: 44,
    marginTop: 2,
  },
  formToggleWord: {
    ...theme.typography.mobileBody,
  },
  formPanel: {
    marginTop: 2,
    marginBottom: 6,
  },
  formPlate: {
    borderWidth: 1,
    paddingVertical: 8,
    marginBottom: 8,
  },
  formPlateWord: {
    ...theme.typography.mobileEyebrow,
    marginTop: 4,
    textAlign: 'center',
  },
  // The plate inside the HOW-TO: the full 220 figure, monochrome.
  formPlateStack: {
    position: 'relative' as const,
    height: 220,
    width: '100%',
  },
  formPlateFilterWeb: {
    filter: 'grayscale(1) contrast(1.08)',
  } as unknown as ImageStyle,
  formPlateFilterDarkWeb: {
    filter: 'grayscale(1) invert(1) contrast(1.04)',
  } as unknown as ImageStyle,
  // The cues — the body voice, truncated to three lines; READ MORE
  // wears the link red (the sanctioned second job).
  formCues: {
    ...theme.typography.mobileBody,
  },
  readMoreHold: {
    minHeight: 44,
    justifyContent: 'center',
  },
  readMoreWord: {
    ...theme.typography.mobileEyebrow,
  },
  ledgerEmpty: {
    ...theme.typography.mobileMeta,
    marginTop: 12,
    marginBottom: 12,
  },
  addExerciseCta: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 6,
    marginTop: 28,
  },
  addExerciseWord: {
    ...theme.typography.mobileMeta,
  },
  errorText: { ...theme.typography.mobileMeta, marginTop: 12 },
  // d24 — the Not rated section: label, then a capped, scrolling list of
  // rows (name over the compact 44px segment). The cap sits on a plain
  // View around the ScrollView (RN's ScrollView does not honour maxHeight
  // itself), so the Save plate below it stays in the first view at 375×667
  // (design law 5); a longer list scrolls inside the cap and never moves
  // the plate. Measured at 375×667: three rows show whole, plate at 605–660.
  finishUnrated: {
    marginBottom: 12,
  },
  // The cap is set inline from the window height (finishUnratedListMaxHeight).
  finishUnratedListCap: {
    maxHeight: FINISH_UNRATED_LIST_FULL_HEIGHT,
  },
  finishUnratedList: {
    flexGrow: 0,
  },
  finishUnratedRow: {
    paddingBottom: 12,
    gap: 4,
  },
  finishUnratedName: {
    ...theme.typography.mobileItemTitle,
  },
  finishNoSets: {
    ...theme.typography.mobileMeta,
    marginBottom: 12,
  },
  finishSummary: {
    marginBottom: 12,
  },
  finishRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  finishRowRule: {
    borderTopWidth: 1,
  },
  finishRowLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  finishRowValue: {
    ...theme.typography.mobileItemTitle,
    fontVariant: ['tabular-nums'],
  },
  finishNotesGroup: {
    gap: 6,
    marginBottom: 16,
  },
  finishNotesInput: {
    ...theme.typography.mobileBody,
    borderWidth: 0,
    borderRadius: theme.shapes.control,
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
    paddingVertical: 10,
    height: 54,
  },
  discardButton: {
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardLabel: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
  confirmTitle: {
    ...theme.typography.mobileItemTitle,
  },
  confirmBody: {
    ...theme.typography.mobileBody,
    marginTop: 6,
    marginBottom: 20,
  },
  confirmActionGap: {
    height: 8,
  },
  // ── THE CARDIO SECTION (pass C2) ─────────────────────────────────
  cardioStation: {
    marginTop: BLOCK_GAP,
  },
  cardioHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
  },
  cardioName: {
    ...INTERVAL.row,
    flex: 1,
  },
  cardioTotal: {
    ...theme.typography.mobileFigure,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    flexGrow: 0,
    flexShrink: 0,
  },
  // ── FIRST-SETUP TRANSITION NOTE (Run D) ──────────────────────────
  continuityNoteWrap: {
    marginTop: 8,
    gap: 4,
  },
  continuityNoteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  continuityNoteText: {
    ...theme.typography.mobileMeta,
    flex: 1,
  },
  continuityUndoButton: {
    height: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  continuityUndoWord: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  continuityUndoError: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
});

export default Floor;
