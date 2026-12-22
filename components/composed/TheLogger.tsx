// components/composed/TheLogger.tsx
//
// THE LOGGER — THE ONE-FIELD INSTRUMENT under THE TIMETABLE (owner-sanctioned
// 2026-12-12): one live figure, one stepper, and the full-bleed red rest band.
//
//   ARMED — top row (`Set {n} · {target}` left, `Step {step}` right; once
//           every planned set is logged, `All sets done · rate the weight`
//           until the verdict is given, then `Set {n} · beyond the plan` —
//           d24),
//           figure row (armed field at 112 with a 4px red rule and its
//           load-basis caption below; unarmed field beside it at 40/500
//           muted with `×` between — tapping the small field swaps sizes
//           by repaint), one helper line on per-hand stations (d22) and
//           on total stations of a lift that takes two implements (run 16)
//           under the slot ("You type one hand's weight. Two are
//           carried." — ending in a "Fix past sets" link when the setup
//           has logged per-hand rows in history, d25, and in the switch
//           action "Count both hands instead" / "Count one hand instead"
//           when the host can switch, run 16: with the action the line
//           is a column, the sentence's row over a wrapping links row
//           (run 16b; one row of two texts clipped on real phones)),
//           one square ruled stepper below adjusting the armed field, and
//           the full-width ink Log set plate.
//   REST  — full-bleed red band (`Rest` / `Skip`, 112 countdown clock as
//           dismiss target, side-by-side 48px `− 15 s` and `+ 15 s` outlined
//           buttons), followed by the next-set row (`Next set`, small 40/700
//           armed + 2px red rule beside 40/500 muted), the same one stepper,
//           and Log set.
//   SETTLED — the band leaves, the armed dock returns, and the top row's
//           right side reads `Rest finished · tap to clear` as a pressable
//           that dismisses it.
//
// The exchange between armed, rest, and settled is a repaint inside a
// constant-height upper slot: nothing above the dock moves (THE STILL SYSTEM).
// Steppers hold-to-repeat (400 ms delay, 80 ms cadence, paired cleanup per R4a),
// predictive arming (`suggestArm`) applies on new sets without stomping an edit,
// and inputs parse digits only (empty string -> null, never 0).

import React, { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Minus, Plus } from '@tamagui/lucide-icons-2';
import { inkSurface } from '../MobilePremium';
import { useAppTheme } from '../../context';
import {
  theme,
  ANIMATION,
  PRESS_DIP,
  PRESS_DIP_PLATE,
} from '../../constants';
import { totalLoadKg, volumeLoadKg, type LoadBasis } from '../../services';
import {
  joinFacts,
  weightStep,
  hapticSelection,
  hapticImpactRigid,
  fromDisplayWeight,
  toDisplayWeight,
  roundDisplayWeight,
} from '../../utils';
import type { WeightUnit } from '../../utils/weight';
import { parseNumber } from './parseNumber';

/** The rest row's read-side shape — Floor owns the clock. */
export interface RestLine {
  readout: string;
  settled: boolean;
  onDismiss: () => void;
  onAdjust?: (deltaSeconds: number) => void;
}

export interface TheLoggerProps {
  /** The next set's ordinal (logged sets + 1) — display only. */
  setNumber: number;
  /** Planned set count for the station; sets beyond it read "beyond the plan". */
  plannedSets?: number | null;
  /**
   * d24 — the station has a verdict. While every planned set is logged
   * (`setNumber > plannedSets`) and this is false, the kicker asks for the
   * rating: "All sets done · rate the weight". Once true, today's words
   * stand ("Set {n} · beyond the plan"). Default false.
   */
  rated?: boolean;
  /** Bodyweight station: the d24 ask reads "rate the set", not the weight. */
  bodyweight?: boolean;
  weight: number | null;
  reps: number | null;
  /** Plain target string from buildStationCopy (e.g. "target 8–10, reps climb"). */
  kickerTarget?: string | null;
  /** THE REST LINE — present while a rest runs or has settled. */
  rest?: RestLine | null;
  /**
   * PREDICTIVE ARMING — the field the recent sets were actually
   * changing ('weight' when reps held, 'reps' when weight held).
   * Applied when a NEW set begins (setNumber changes); never stomps
   * an in-progress edit.
   */
  suggestArm?: 'weight' | 'reps';
  /** The station's unit - the unit printed on the equipment, the one the
   *  typed figure is in and the stepper steps in (2.5 kg / 5 lb). */
  unit?: WeightUnit;
  /** run 18 - the lifter's own unit. When it differs from `unit`, the
   *  caption carries it once after an equals sign (`lb total = 27.2 kg`);
   *  when the two agree (the default), the caption is exactly as before. */
  lifterUnit?: WeightUnit;
  /** Load basis for the weight figure ('total' | 'per-side'). */
  loadBasis?: LoadBasis;
  /** run 20a - the station's sides when a rep is done on each side: the
   *  caption names it with the lift's word and ends in the volume load
   *  of one rep (`30 lb per hand, each leg, 120 lb a rep`). Absent (or
   *  `eachSide: false`) the caption is exactly as before. */
  side?: LoggerSideCaption | null;
  /** d25 — the way in from the gym floor. `canFixPastSets` is true when
   *  the setup sheet's "Fix past sets" button would show (the setup is
   *  per hand and has logged rows in history); then the helper line ends
   *  in a "Fix past sets" link, and `onFixPastSets` opens the shared
   *  relabel sheet on its LOAD BASIS section. */
  canFixPastSets?: boolean;
  onFixPastSets?: () => void;
  /** run 16 — the station's lift takes two implements (a dumbbell lift that
   *  is not a single-implement one). On a total station the helper line
   *  then says so and offers the other count. Default false. */
  twoImplements?: boolean;
  /** run 16 — the helper line's action: switches the station's basis (the
   *  host's own switch path). Absent, the helper line stays a sentence. */
  onSwitchBasis?: (next: LoadBasis) => void;
  /** TRAIN TOGETHER (P2) - the switch: whose set the dock logs. Present
   *  only while the partner's session is attached and running; absent,
   *  the dock renders nothing of it (byte-identical to before). The
   *  cells read `You` and the partner's display name (never invented:
   *  `Partner` without one); one tap flips. */
  who?: LoggerWho | null;
  onLog: () => void;
  onChangeWeight: (weight: number | null) => void;
  onChangeReps: (reps: number | null) => void;
  testID?: string;
}

/** TRAIN TOGETHER (P2) - the switch at the top of the dock: the two
 *  lifters the station shares, whose side is selected, and the flip. */
export interface LoggerWho {
  /** The partner's display name from getUserFacts; `Partner` without one. */
  partner: string;
  selected: 'you' | 'partner';
  onSelect: (who: 'you' | 'partner') => void;
}

/** One stepper cell — 64 wide × 56 tall (56 × 48 on compact <=667 tall
 *  screens), hold-to-repeat (400 ms delay, 80 ms cadence; both timers
 *  paired-cleared per R4a). */
function StepButton({
  dir,
  label,
  onPress,
  compact = false,
  testID,
}: {
  dir: 1 | -1;
  label: string;
  onPress: () => void;
  compact?: boolean;
  testID: string;
}) {
  const { colors } = useAppTheme();
  const delayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  const stop = () => {
    if (delayRef.current != null) clearTimeout(delayRef.current);
    if (intervalRef.current != null) clearInterval(intervalRef.current);
    delayRef.current = null;
    intervalRef.current = null;
  };
  // R4a: a hold that outlives the button still clears.
  useEffect(() => stop, []);

  // The repeat is an ENRICHMENT, never the path: onPress does the work.
  const armHold = () => {
    stop();
    hapticImpactRigid();
    delayRef.current = setTimeout(() => {
      intervalRef.current = setInterval(() => {
        onPressRef.current();
      }, ANIMATION.FAST_INTERVAL);
    }, ANIMATION.LONG_PRESS_DELAY);
  };

  return (
    <Pressable
      onPress={onPress}
      onPressIn={armHold}
      onPressOut={stop}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.stepperCell,
        compact ? styles.stepperCellCompact : null,
        pressed ? { opacity: PRESS_DIP } : null,
      ]}
      testID={testID}
    >
      {dir > 0 ? (
        <Plus size={22} color={colors.text} strokeWidth={2} />
      ) : (
        <Minus size={22} color={colors.text} strokeWidth={2} />
      )}
    </Pressable>
  );
}

/** One figure of the armed pair: printed value or numeric keyboard while
 *  editing. Armed rides mobileCounter (112/700; 96/86 on compact <=667 tall
 *  screens) over a 4px brand rule; unarmed rides mobileHero (40/500 muted).
 *  In the rest next-set row both ride 40 (armed 700 + 2px brand rule,
 *  unarmed 500 muted). */
function ExpressionField({
  value,
  editing,
  armed,
  demoted,
  compact = false,
  unset = false,
  onDraft,
  commitDraft,
  accessibilityLabel,
  inputAccessibilityLabel,
  onPressField,
  testID,
}: {
  value: string;
  editing: boolean;
  armed: boolean;
  /** Next-set row under the rest band: both figures at 40 (armed 700 + 2px rule, unarmed 500 muted). */
  demoted: boolean;
  /** Compact screen (height <= 667): armed counter steps down to 96 / 86. */
  compact?: boolean;
  /** No value yet: dash renders muted even while armed. */
  unset?: boolean;
  onDraft: (text: string) => void;
  commitDraft: () => void;
  accessibilityLabel: string;
  inputAccessibilityLabel: string;
  onPressField: () => void;
  testID: string;
}) {
  const { colors } = useAppTheme();

  if (editing) {
    return (
      <View style={styles.fieldHold}>
        <TextInput
          value={value}
          onChangeText={onDraft}
          onSubmitEditing={commitDraft}
          onBlur={commitDraft}
          keyboardType="number-pad"
          autoFocus
          selectTextOnFocus
          accessibilityLabel={inputAccessibilityLabel}
          style={[
            demoted ? styles.inputDemoted : styles.input,
            !demoted && compact ? styles.figureArmedCompact : null,
            { color: colors.text, outlineWidth: 0 },
          ]}
          testID={`${testID}-input`}
        />
        <View
          style={[
            demoted ? styles.armedRuleDemoted : styles.armedRule,
            { backgroundColor: colors.brand },
          ]}
          accessibilityElementsHidden
        />
      </View>
    );
  }

  const figureStyle = demoted
    ? armed
      ? styles.figureDemotedArmed
      : styles.figureDemotedUnarmed
    : armed
      ? styles.figureArmed
      : styles.figureUnarmed;

  const textColor = armed && !unset ? colors.text : colors.textMuted;

  return (
    <Pressable
      onPress={onPressField}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: armed }}
      style={({ pressed }) => [
        styles.fieldHold,
        pressed ? { opacity: PRESS_DIP } : null,
      ]}
      testID={testID}
    >
      <Text
        style={[
          figureStyle,
          !demoted && armed && compact ? styles.figureArmedCompact : null,
          { color: textColor },
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
      <View
        style={[
          demoted ? styles.armedRuleDemoted : styles.armedRule,
          { backgroundColor: armed ? colors.brand : 'transparent' },
        ]}
        testID={armed ? 'armed-field-mark' : undefined}
        accessibilityElementsHidden
      />
    </Pressable>
  );
}

/** Run 20a - the station's sides as the caption needs them: the fact
 *  (a rep is done on each side) and the lift's word for it. */
export interface LoggerSideCaption {
  eachSide: boolean;
  side: 'each leg' | 'each arm' | 'each side';
}

/** Run 20a - the volume load of one rep in the display unit, through the
 *  app's formatter (whole pounds, one decimal in kilograms): the held
 *  load, both sides counted (`volumeLoadKg`). */
export function loggerRepFigure(
  unit: WeightUnit,
  loadBasis: LoadBasis,
  weight: number,
): number {
  const kg = volumeLoadKg(fromDisplayWeight(weight, unit), loadBasis, true);
  return roundDisplayWeight(toDisplayWeight(kg, unit));
}

/**
 * The caption under the weight figure (d22): `{unit} per hand` on a
 * per-side station — never "per side", which reads as the working leg
 * on a unilateral lift — and `{unit} total` on a total station. With a
 * weight set on a per-hand station the total is said out loud, computed
 * at read from the armed figure (`totalLoadKg`, shown in the display
 * unit): `{unit} per hand, {total} {unit} total`.
 *
 * Run 20a: when the station is each-side the caption says so, with the
 * lift's word, and its last figure is the volume load of one rep (both
 * sides counted, `volumeLoadKg`): `{unit} per hand, each leg, {rep} {unit}
 * a rep` on a per-hand station, `{unit}, each leg, {rep} {unit} a rep` on
 * a total one. Without a typed weight the word still names the side:
 * `{unit} per hand, each leg`. A station that is not each-side prints
 * exactly what it printed before.
 */
export function loggerBasisCaption(
  unit: WeightUnit,
  loadBasis: LoadBasis,
  weight: number | null,
  side?: LoggerSideCaption | null,
): string {
  if (side?.eachSide) {
    const typed = weight == null ? '' : `, ${loggerRepFigure(unit, loadBasis, weight)} ${unit} a rep`;
    return loadBasis === 'per-side'
      ? `${unit} per hand, ${side.side}${typed}`
      : `${unit}, ${side.side}${typed}`;
  }
  if (loadBasis !== 'per-side') return `${unit} total`;
  if (weight == null) return `${unit} per hand`;
  const totalKg = totalLoadKg(fromDisplayWeight(weight, unit), 'per-side');
  const total = roundDisplayWeight(toDisplayWeight(totalKg, unit));
  return `${unit} per hand, ${total} ${unit} total`;
}

/** The helper line on per-hand stations (d22) — the prevention the
 * owner asked for: the entry says which number it wants, in words. */
/**
 * run 18 - the second figure of the caption: the lifter's own unit once,
 * after an equals sign, when the station's unit is not the lifter's. The
 * figure converted is the caption's own (the total on a per-hand station,
 * the typed figure on a total station; run 20a: the one-rep volume load
 * on an each-side station), through the app's formatter (whole pounds,
 * one decimal in kilograms). Null when the two units agree or nothing
 * is typed - then nothing is added, exactly as before.
 */
export function loggerLifterFigure(
  unit: WeightUnit,
  loadBasis: LoadBasis,
  weight: number | null,
  lifterUnit: WeightUnit,
  side?: LoggerSideCaption | null,
): string | null {
  if (weight == null || lifterUnit === unit) return null;
  const figureKg = side?.eachSide
    ? volumeLoadKg(fromDisplayWeight(weight, unit), loadBasis, true)
    : loadBasis === 'per-side'
      ? totalLoadKg(fromDisplayWeight(weight, unit), 'per-side')
      : fromDisplayWeight(weight, unit);
  const figure = roundForUnit(toDisplayWeight(figureKg, lifterUnit), lifterUnit);
  return ` = ${figure} ${lifterUnit}`;
}

/** run 18 - the formatter the second figure reads through: whole pounds
 *  (54.4 kg reads 120 lb, never 119.9), one decimal in kilograms. */
function roundForUnit(value: number, unit: WeightUnit): number {
  if (!Number.isFinite(value)) return 0;
  return unit === 'lb' ? Math.round(value) : roundDisplayWeight(value);
}

/** run 18 - the caption as one line: the station's caption, then the
 *  lifter's figure when there is one. On the small phone the per-hand
 *  caption drops only the word `total` (`lb per hand, 120 lb = 54.4 kg`),
 *  so the line stays whole; the figure it converts does not change. Run
 *  20a: an each-side caption has no `total` word to drop and stays whole. */
export function loggerCaption(
  unit: WeightUnit,
  loadBasis: LoadBasis,
  weight: number | null,
  lifterUnit: WeightUnit = unit,
  compact = false,
  side?: LoggerSideCaption | null,
): { text: string; lifterFigure: string | null } {
  const lifterFigure = loggerLifterFigure(unit, loadBasis, weight, lifterUnit, side);
  let station = loggerBasisCaption(unit, loadBasis, weight, side);
  if (lifterFigure && compact && loadBasis === 'per-side' && !side?.eachSide) {
    const totalKg = totalLoadKg(fromDisplayWeight(weight!, unit), 'per-side');
    const total = roundDisplayWeight(toDisplayWeight(totalKg, unit));
    station = `${unit} per hand, ${total} ${unit}`;
  }
  return { text: `${station}${lifterFigure ?? ''}`, lifterFigure };
}

export const BASIS_HINT_TEXT = "You type one hand's weight. Two are carried.";
/** The link at the helper line's end (d25) — the way in from the gym
 * floor to re-read the setup's past sets, where the problem is noticed. */
export const BASIS_HINT_FIX_TEXT = 'Fix past sets';
/** run 16 — the helper line on a total station whose lift takes two
 *  implements (the catalog modality is dumbbell, not a single-implement
 *  lift): the entry says which number it wants. */
export const BASIS_HINT_TOTAL_TEXT = 'You type the weight both hands carry.';
/** run 16 — the helper line's action, in the lifter's words: the other count. */
export const BASIS_SWITCH_TO_TOTAL_TEXT = 'Count both hands instead';
export const BASIS_SWITCH_TO_PER_HAND_TEXT = 'Count one hand instead';
/** run 16 — the Floor's note after a switch, with its inline UNDO. */
export const BASIS_NOTE_BOTH_HANDS_TEXT = 'Now counting both hands.';
export const BASIS_NOTE_ONE_HAND_TEXT = 'Now counting one hand.';
/** TRAIN TOGETHER (P2) - the switch's first cell; the second is the
 *  partner's display name. */
export const WHO_YOU_TEXT = 'You';
export const WHO_PARTNER_FALLBACK_TEXT = 'Partner';

export interface BasisHintLine {
  /** The sentence, in the lifter's words. */
  text: string;
  /** The action at the sentence's end: its words and the basis it
   *  switches to. Null when the station offers no switch. */
  action: { words: string; to: LoadBasis } | null;
}

/**
 * run 16 — the helper line a station prints, and nothing on the stations
 * that offer no switch: per hand always (its sentence, and the action
 * when the host can switch); total only when the lift takes two
 * implements. A locked basis (barbell) never passes `twoImplements`.
 */
export function loggerBasisHint(
  loadBasis: LoadBasis,
  twoImplements: boolean,
  canSwitch: boolean,
): BasisHintLine | null {
  if (loadBasis === 'per-side') {
    return {
      text: BASIS_HINT_TEXT,
      action: canSwitch ? { words: BASIS_SWITCH_TO_TOTAL_TEXT, to: 'total' } : null,
    };
  }
  if (twoImplements) {
    return {
      text: BASIS_HINT_TOTAL_TEXT,
      action: canSwitch ? { words: BASIS_SWITCH_TO_PER_HAND_TEXT, to: 'per-side' } : null,
    };
  }
  return null;
}

/** run 16 — the Floor's note for a switch to `basis`. */
export function basisSwitchNote(basis: LoadBasis): string {
  return basis === 'per-side' ? BASIS_NOTE_ONE_HAND_TEXT : BASIS_NOTE_BOTH_HANDS_TEXT;
}

export function TheLogger({
  setNumber,
  plannedSets = null,
  rated = false,
  bodyweight = false,
  weight,
  reps,
  kickerTarget = null,
  rest = null,
  suggestArm,
  unit = 'kg',
  lifterUnit,
  loadBasis = 'total',
  side = null,
  canFixPastSets = false,
  onFixPastSets,
  twoImplements = false,
  onSwitchBasis,
  who = null,
  onLog,
  onChangeWeight,
  onChangeReps,
  testID,
}: TheLoggerProps) {
  const { colors } = useAppTheme();
  const { height } = useWindowDimensions();
  const compact = height <= COMPACT_HEIGHT_BREAKPOINT;
  const ready = weight != null && reps != null;
  const tid = testID ?? 'the-logger';

  // THE ONE-FIELD LAW: exactly one armed field at a time. Tapping the
  // unarmed field swaps sizes and arms it; tapping the armed field opens
  // the numeric keyboard. The single stepper below adjusts the armed field.
  const [field, setField] = useState<'weight' | 'reps'>('weight');
  const [editing, setEditing] = useState<'weight' | 'reps' | null>(null);
  const [draftText, setDraftText] = useState('');

  // PREDICTIVE ARMING — applied when a new set begins (the ordinal
  // changes); an in-progress edit always wins.
  useEffect(() => {
    if (editing == null && suggestArm) setField(suggestArm);
    // setNumber is the trigger: each logged set starts a new arming.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setNumber]);

  const openKeyboard = (which: 'weight' | 'reps') => {
    setDraftText(
      which === 'weight'
        ? weight == null
          ? ''
          : String(weight)
        : reps == null
          ? ''
          : String(reps),
    );
    setField(which);
    setEditing(which);
  };

  const commitDraft = () => {
    if (editing === 'weight') onChangeWeight(parseNumber(draftText));
    if (editing === 'reps') onChangeReps(parseNumber(draftText));
    setEditing(null);
  };

  const weightStepLabel = String(weightStep(unit));
  const bump = (which: 'weight' | 'reps', dir: 1 | -1) => {
    if (which === 'weight') {
      const base = weight ?? 0;
      const next = Math.round((base + dir * weightStep(unit)) * 100) / 100;
      onChangeWeight(next <= 0 ? null : next);
    } else {
      const base = reps ?? 0;
      const next = base + dir;
      onChangeReps(next <= 0 ? null : next);
    }
  };

  // Digits only — never an 's' suffix; load basis rides the caption below.
  const weightText = weight == null ? '—' : String(weight);
  const repsText = reps == null ? '—' : String(Math.max(0, Math.round(reps)));

  // run 18 - the caption: the station's unit first, the lifter's own
  // figure once after an equals sign when the two differ. Run 20a: an
  // each-side station says so and ends in the one-rep volume load.
  const caption = loggerCaption(unit, loadBasis, weight, lifterUnit ?? unit, compact, side);
  const resolvedBasisCaption = caption.text;
  const unitWords = unit === 'lb' ? 'pounds' : 'kilograms';
  const basisWords = loadBasis === 'per-side' ? `${unitWords} per hand` : unitWords;

  // d24 — once the plan is reached the kicker names the state before the
  // set: "All sets done · rate the weight" while the verdict is owed, then
  // today's "beyond the plan" words once it is given.
  const isBeyondPlan =
    plannedSets != null && plannedSets > 0 && setNumber > plannedSets;
  const kickerText = isBeyondPlan
    ? rated
      ? joinFacts([`Set ${setNumber}`, 'beyond the plan'])
      : joinFacts(['All sets done', bodyweight ? 'rate the set' : 'rate the weight'])
    : kickerTarget
      ? joinFacts([`Set ${setNumber}`, kickerTarget])
      : `Set ${setNumber}`;

  const armedStepLabel =
    field === 'weight' ? `${weightStepLabel} ${unit}` : '1 rep';
  // The step caption states its basis on a per-hand station (d22), so
  // the step is never mistaken for the total's step.
  const stepCaption =
    field === 'weight' && loadBasis === 'per-side'
      ? `Step ${weightStepLabel} ${unit} per hand`
      : `Step ${armedStepLabel}`;

  const restRunning = rest != null && !rest.settled;
  const restSettled = rest != null && rest.settled;
  // d25 — the helper line's way in shows only when the host says the
  // setup has logged per-hand rows and offers the handler.
  const showFixLink = loadBasis === 'per-side' && canFixPastSets && typeof onFixPastSets === 'function';
  // run 16 — the helper line: its sentence and, when the host can switch,
  // the action at its end (per hand always; total only on a lift that
  // takes two implements). Nothing on the stations that offer no switch.
  const hintLine = loggerBasisHint(loadBasis, twoImplements, typeof onSwitchBasis === 'function');
  const switchAction = typeof onSwitchBasis === 'function' ? (hintLine?.action ?? null) : null;
  const showSwitchLink = switchAction != null;
  const showHint = hintLine != null;
  // The links row: one 44px row whenever either link shows.
  const showLinksRow = showSwitchLink || showFixLink;

  const handlePressWeight = () => {
    if (field === 'weight') openKeyboard('weight');
    else {
      hapticSelection();
      setField('weight');
    }
  };

  const handlePressReps = () => {
    if (field === 'reps') openKeyboard('reps');
    else {
      hapticSelection();
      setField('reps');
    }
  };

  return (
    <View
      testID={testID}
      style={[
        styles.plate,
        {
          borderTopColor: restRunning ? colors.brand : colors.text,
        },
      ]}
      accessibilityLabel={`Logger, set ${setNumber}: weight ${weight == null ? 'not set' : `${weight} ${basisWords}`}, reps ${reps == null ? 'not set' : `${reps} reps`}`}
    >
      {/* THE SWITCH (TRAIN TOGETHER, P2) - whose set this is: `You` and the
          partner, one row at the top of the dock, the kit's segment style
          (the setup sheet's own track and cells), the selected cell a red
          field. It stays put through the rest band, so the dock can be
          flipped mid-rest. Nothing renders without a partner attached. */}
      {who ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Whose set"
          style={[styles.whoTrack, { borderColor: colors.border }]}
          testID="logger-who"
        >
          {([
            { id: 'you' as const, label: WHO_YOU_TEXT },
            { id: 'partner' as const, label: who.partner },
          ]).map((cell, idx) => {
            const selected = who.selected === cell.id;
            // TRAIN TOGETHER (P4) - the selected state for assistive tech
            // on the cell itself: a radio is `checked`, never `selected`
            // (accessibilityState is the native read; RN-web 0.21 renders
            // nothing for it, so the hyphenated aria prop carries the
            // state to the DOM as aria-checked on both cells).
            return (
              <Pressable
                key={cell.id}
                onPress={() => {
                  if (selected) return;
                  hapticSelection();
                  who.onSelect(cell.id);
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                aria-checked={selected}
                accessibilityLabel={`${cell.label}${selected ? ', selected' : ''}`}
                style={({ pressed }) => [
                  styles.whoCell,
                  {
                    backgroundColor: selected ? colors.brand : 'transparent',
                    borderLeftWidth: idx > 0 ? 1 : 0,
                    borderLeftColor: colors.border,
                  },
                  pressed ? { opacity: PRESS_DIP_PLATE } : null,
                ]}
                testID={cell.id === 'you' ? 'logger-who-you' : 'logger-who-partner'}
              >
                <Text
                  style={[styles.whoCellText, { color: selected ? colors.textOnBrand : colors.text }]}
                  numberOfLines={1}
                >
                  {cell.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {/* CONSTANT-HEIGHT EXCHANGE SLOT — armed dock and rest band trade places
          by repaint at one exact height so nothing above the dock moves. */}
      <View
        style={[
          styles.exchangeSlot,
          compact ? styles.exchangeSlotCompact : null,
        ]}
        testID={`${tid}-exchange-slot`}
      >
        {restRunning ? (
          <>
            {/* THE REST BAND — full-bleed red plate taking the counter whole. */}
            <View
              style={[styles.restBand, { backgroundColor: colors.brand }]}
              testID={`${tid}-rest`}
            >
              <View style={styles.bandTop}>
                <Text style={[styles.eyebrowText, { color: colors.textOnBrand }]}>
                  Rest
                </Text>
                <Pressable
                  onPress={rest.onDismiss}
                  accessibilityRole="button"
                  accessibilityLabel="Skip rest"
                  hitSlop={12}
                  style={({ pressed }) => [
                    styles.bandSkip,
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID={`${tid}-rest-skip`}
                >
                  <Text style={[styles.eyebrowText, { color: colors.textOnBrand }]}>
                    Skip
                  </Text>
                </Pressable>
              </View>

              <Pressable
                onPress={rest.onDismiss}
                accessibilityRole="button"
                accessibilityLabel={`Rest ${rest.readout} running — tap to clear`}
                style={({ pressed }) => [
                  styles.bandClockTap,
                  compact ? styles.bandClockTapCompact : null,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`${tid}-rest-readout`}
              >
                <Text
                  style={[
                    styles.clockFigure,
                    compact ? styles.clockFigureCompact : null,
                    { color: colors.textOnBrand },
                  ]}
                  numberOfLines={1}
                >
                  {rest.readout}
                </Text>
              </Pressable>

              <View style={styles.bandControls}>
                <Pressable
                  onPress={() => rest.onAdjust?.(-15)}
                  accessibilityRole="button"
                  accessibilityLabel="Minus 15 s"
                  style={({ pressed }) => [
                    styles.bandControlButton,
                    { borderColor: colors.textOnBrand },
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID={`${tid}-rest-minus-15`}
                >
                  <Minus size={16} color={colors.textOnBrand} strokeWidth={2} />
                  <Text style={[styles.bandControlLabel, { color: colors.textOnBrand }]}>
                    15 s
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => rest.onAdjust?.(15)}
                  accessibilityRole="button"
                  accessibilityLabel="Plus 15 s"
                  style={({ pressed }) => [
                    styles.bandControlButton,
                    { borderColor: colors.textOnBrand },
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID={`${tid}-rest-plus-15`}
                >
                  <Plus size={16} color={colors.textOnBrand} strokeWidth={2} />
                  <Text style={[styles.bandControlLabel, { color: colors.textOnBrand }]}>
                    15 s
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* NEXT-SET ROW — small 40px pair directly below the red band. */}
            <View style={styles.nextSetRow} testID={`${tid}-next-set-row`}>
              <Text style={[styles.eyebrowText, styles.nextSetLabel, { color: colors.textMuted }]}>
                Next set
              </Text>
              <View style={styles.nextSetPair} testID={`${tid}-figure-row`}>
                <ExpressionField
                  value={editing === 'weight' ? draftText : weightText}
                  editing={editing === 'weight'}
                  armed={field === 'weight' && editing === null}
                  demoted
                  unset={weight == null}
                  onDraft={setDraftText}
                  commitDraft={commitDraft}
                  accessibilityLabel={`Weight, currently ${weight == null ? 'not set' : `${weight} ${basisWords}`} — tap to arm weight`}
                  inputAccessibilityLabel={`Weight input in ${basisWords}`}
                  onPressField={handlePressWeight}
                  testID={`${tid}-weight-tap`}
                />
                <Text style={[styles.multiplierDemoted, { color: colors.textMuted }]}>
                  ×
                </Text>
                <ExpressionField
                  value={editing === 'reps' ? draftText : repsText}
                  editing={editing === 'reps'}
                  armed={field === 'reps' && editing === null}
                  demoted
                  unset={reps == null}
                  onDraft={setDraftText}
                  commitDraft={commitDraft}
                  accessibilityLabel={`Reps, currently ${reps == null ? 'not set' : `${reps} reps`} — tap to arm reps`}
                  inputAccessibilityLabel="Reps input in reps"
                  onPressField={handlePressReps}
                  testID={`${tid}-reps-tap`}
                />
              </View>
            </View>
          </>
        ) : (
          <View style={styles.armedBody}>
            {/* TOP ROW — Set {n} · {target} (or beyond the plan) left;
                Step {step} right (or Rest finished · tap to clear when settled). */}
            <View style={styles.kickerRow}>
              <Text
                style={[styles.eyebrowText, styles.kickerLeft, { color: colors.textSecondary }]}
                testID={`${tid}-kicker`}
              >
                {kickerText}
              </Text>
              {restSettled ? (
                <View testID={`${tid}-rest`}>
                  <Pressable
                    onPress={rest.onDismiss}
                    accessibilityRole="button"
                    accessibilityLabel={`Rest ${rest.readout}, finished — tap to clear`}
                    hitSlop={10}
                    style={({ pressed }) => [
                      styles.restSettledTap,
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID={`${tid}-rest-readout`}
                  >
                    <Text style={[styles.eyebrowText, { color: colors.textMuted }]}>
                      {joinFacts(['Rest finished', 'tap to clear'])}
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <Text
                  style={[styles.eyebrowText, styles.kickerRight, { color: colors.textMuted }]}
                  testID={`${tid}-step-hint`}
                >
                  {stepCaption}
                </Text>
              )}
            </View>

            {/* FIGURE ROW — armed field at 112 with 4px brand rule and caption;
                unarmed field beside it at 40/500 muted. Natural sizing never clips. */}
            <View style={styles.expressionStage}>
              <View style={styles.expressionRow} testID={`${tid}-figure-row`}>
                <View style={styles.figWrap}>
                  <ExpressionField
                    value={editing === 'weight' ? draftText : weightText}
                    editing={editing === 'weight'}
                    armed={field === 'weight' && editing === null}
                    demoted={false}
                    compact={compact}
                    unset={weight == null}
                    onDraft={setDraftText}
                    commitDraft={commitDraft}
                    accessibilityLabel={`Weight, currently ${weight == null ? 'not set' : `${weight} ${basisWords}`} — tap to arm weight`}
                    inputAccessibilityLabel={`Weight input in ${basisWords}`}
                    onPressField={handlePressWeight}
                    testID={`${tid}-weight-tap`}
                  />
                  <View style={styles.captionSlot}>
                    {field === 'weight' ? (
                      <Text
                        style={[styles.eyebrowText, { color: colors.textMuted }]}
                        accessibilityLabel={resolvedBasisCaption}
                        testID={`${tid}-basis-caption`}
                      >
                        {caption.lifterFigure == null ? (
                          resolvedBasisCaption
                        ) : (
                          <>
                            {resolvedBasisCaption.slice(0, -caption.lifterFigure.length)}
                            <Text
                              style={[styles.eyebrowText, { color: colors.textMuted }]}
                              testID={`${tid}-basis-caption-lifter`}
                            >
                              {caption.lifterFigure}
                            </Text>
                          </>
                        )}
                      </Text>
                    ) : (
                      <Text style={styles.eyebrowText} accessibilityElementsHidden>
                        {' '}
                      </Text>
                    )}
                  </View>
                </View>

                <Text style={[styles.multiplier, { color: colors.textMuted }]}>
                  ×
                </Text>

                <View style={styles.figWrap}>
                  <ExpressionField
                    value={editing === 'reps' ? draftText : repsText}
                    editing={editing === 'reps'}
                    armed={field === 'reps' && editing === null}
                    demoted={false}
                    compact={compact}
                    unset={reps == null}
                    onDraft={setDraftText}
                    commitDraft={commitDraft}
                    accessibilityLabel={`Reps, currently ${reps == null ? 'not set' : `${reps} reps`} — tap to arm reps`}
                    inputAccessibilityLabel="Reps input in reps"
                    onPressField={handlePressReps}
                    testID={`${tid}-reps-tap`}
                  />
                  <View style={styles.captionSlot}>
                    {field === 'reps' ? (
                      <Text
                        style={[styles.eyebrowText, { color: colors.textMuted }]}
                        testID={`${tid}-reps-caption`}
                      >
                        reps
                      </Text>
                    ) : (
                      <Text style={styles.eyebrowText} accessibilityElementsHidden>
                        {' '}
                      </Text>
                    )}
                  </View>
                </View>
              </View>
            </View>
          </View>
        )}
      </View>

      {/* THE HELPER LINE (d22) - per-hand stations, and (run 16) total stations
          of a lift that takes two implements, in every state: the entry says
          which number it wants. Meta type under the figure's caption; it
          never truncates. d25: with a way in (the setup has logged per-hand
          rows) the line ends in a "Fix past sets" link. run 16: when the host
          can switch, the line carries the action (Count both hands instead /
          Count one hand instead). run 16b: with the action the line is a
          COLUMN of two rows, never one row of two texts (on a 390 and a 375
          phone the one row ran to the edge and cut the words the lifter
          needs): row one, the sentence, a text that wraps freely; row two,
          the links, the action first and "Fix past sets" after it, a row
          that wraps (stacked, the action on top) when the two do not fit
          beside each other. Without the action the line is exactly the
          pre-run-16 line: the sentence and its "Fix past sets" link. The
          kit's link grammar (a text button in sentence case, underlined,
          ink, the same type size), each link its 44px target, no border and
          no background: the keyboard focus ring is the kit's and stays. */}
      {showHint && hintLine ? (
        <View style={styles.basisHintSlot} testID={`${tid}-basis-hint-slot`}>
          {showSwitchLink && switchAction && hintLine ? (
            <>
              {/* ROW ONE - the sentence alone, wrapping freely. */}
              <Text
                style={[styles.basisHint, styles.basisHintSentence, { color: colors.textMuted }]}
                testID="stage-basis-hint"
              >
                {hintLine.text}
              </Text>
              {/* ROW TWO - the links: the action first, then "Fix past sets"
                  when it shows; the row wraps, a link never overflows it. */}
              <View style={styles.basisHintRow} testID="stage-basis-hint-row">
                <Pressable
                  onPress={() => onSwitchBasis?.(switchAction.to)}
                  accessibilityRole="button"
                  accessibilityLabel={switchAction.words}
                  style={({ pressed }) => [
                    styles.basisHintLinkBox,
                    styles.basisHintLinkCell,
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                  testID="stage-basis-hint-switch"
                >
                  <Text
                    style={[styles.basisHint, styles.basisHintLinkWord, { color: colors.text }]}
                    testID="stage-basis-hint-switch-word"
                  >
                    {switchAction.words}
                  </Text>
                </Pressable>
                {showFixLink && onFixPastSets ? (
                  <Pressable
                    onPress={onFixPastSets}
                    accessibilityRole="link"
                    style={({ pressed }) => [
                      styles.basisHintLinkBox,
                      styles.basisHintLinkCell,
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                    testID="stage-basis-hint-fix"
                  >
                    <Text
                      style={[styles.basisHint, styles.basisHintLinkWord, { color: colors.text }]}
                      testID="stage-basis-hint-fix-word"
                    >
                      {BASIS_HINT_FIX_TEXT}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </>
          ) : showFixLink && onFixPastSets ? (
            <Pressable
              onPress={onFixPastSets}
              accessibilityRole="link"
              style={({ pressed }) => [
                styles.basisHintLinkBox,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID="stage-basis-hint-fix"
            >
              <Text
                style={[styles.basisHint, { color: colors.textMuted }]}
                testID="stage-basis-hint"
              >
                {BASIS_HINT_TEXT}{' '}
                <Text
                  style={[styles.basisHintLinkWord, { color: colors.text }]}
                  testID="stage-basis-hint-fix-word"
                >
                  {BASIS_HINT_FIX_TEXT}
                </Text>
              </Text>
            </Pressable>
          ) : (
            <Text
              style={[styles.basisHint, { color: colors.textMuted }]}
              testID="stage-basis-hint"
            >
              {hintLine.text}
            </Text>
          )}
        </View>
      ) : null}

      {/* ONE STEPPER — square, 1px hairline frame and dividers, 56 tall
          (48 tall with 56px cells on compact <=667 tall screens), adjusting
          whichever field is armed (live mid-rest). */}
      <View
        style={[
          styles.stepper,
          compact ? styles.stepperCompact : null,
          { borderColor: colors.border },
        ]}
        testID={`${tid}-stepper`}
      >
        <StepButton
          dir={-1}
          label={
            field === 'weight'
              ? `Decrease weight by ${weightStepLabel} ${unitWords}`
              : 'Decrease reps by 1 rep'
          }
          onPress={() => bump(field, -1)}
          compact={compact}
          testID={field === 'weight' ? `${tid}-weight-dec` : `${tid}-reps-dec`}
        />
        <View
          style={[
            styles.stepperValueCell,
            {
              borderLeftColor: colors.border,
              borderRightColor: colors.border,
            },
          ]}
        >
          <Text
            style={[styles.stepperValue, { color: colors.text }]}
            testID={
              field === 'weight'
                ? `${tid}-weight-step-label`
                : `${tid}-reps-step-label`
            }
            numberOfLines={1}
          >
            {armedStepLabel}
          </Text>
        </View>
        <StepButton
          dir={1}
          label={
            field === 'weight'
              ? `Increase weight by ${weightStepLabel} ${unitWords}`
              : 'Increase reps by 1 rep'
          }
          onPress={() => bump(field, 1)}
          compact={compact}
          testID={field === 'weight' ? `${tid}-weight-inc` : `${tid}-reps-inc`}
        />
      </View>

      {/* Log set — full-width ink plate, unchanged. */}
      <Pressable
        onPress={onLog}
        accessibilityRole="button"
        accessibilityLabel={
          ready
            ? `Log set, weight ${weight} ${basisWords}, ${reps} reps`
            : 'Log set'
        }
        style={({ pressed }) => [
          styles.logButton,
          inkSurface(colors.buttonBackground),
          pressed ? { opacity: PRESS_DIP_PLATE } : null,
        ]}
        testID={`${tid}-log`}
      >
        <Text style={[styles.logLabel, { color: colors.textOnBrand }]}>
          Log set
        </Text>
      </Pressable>
    </View>
  );
}

const COMPACT_HEIGHT_BREAKPOINT = 667;
const COMPACT_COUNTER_SIZE = 96;
const COMPACT_COUNTER_LINE_HEIGHT = 86;
const COMPACT_CLOCK_SIZE = 84;
const COMPACT_CLOCK_LINE_HEIGHT = 79;
const EXCHANGE_SLOT_HEIGHT = 235;
const EXCHANGE_SLOT_HEIGHT_COMPACT = 213;
/** The helper line's height on per-hand stations (one meta line, 19). */
export const BASIS_HINT_HEIGHT = 19;
/** The helper line's height when it ends in a link (d25's "Fix past
 *  sets", run 16's action): the kit's 44px link target around the same meta
 *  line, whether that line runs one line or wraps to two; with both
 *  links, the one row that holds them. */
export const BASIS_HINT_FIX_LINK_HEIGHT = 44;
/** The dock's fixed chrome around the slot: the 2px top rule, the
 * stepper's 8 + 56, the plate's 8 + 48, and the 20 bottom padding. */
export const DOCK_CHROME_HEIGHT = 2 + 8 + 56 + 8 + 48 + 20;
export const DOCK_CHROME_HEIGHT_COMPACT = 2 + 8 + 48 + 8 + 48 + 20;
/** TRAIN TOGETHER (P2) - the switch's row at the top of the dock: the
 *  kit's 48px segment track, the one row the partner adds. */
export const WHO_SWITCH_HEIGHT = 48;

/** The dock's whole height at a window height (what the measurement in
 * the d22 report prints): the slot plus the chrome, plus the helper
 * line where it shows (per hand always; total on a lift that takes two
 * implements, run 16): 19, or 44 with a link in it, as before run 16;
 * with the action (run 16b) the sentence's lines plus one 44px links
 * row (`loggerHintHeight`). Nothing in the
 * dock scrolls, so the Log set plate sits at `height` from the top
 * whatever the screen. */
export function loggerDockHeight(
  windowHeight: number,
  loadBasis: LoadBasis,
  linkRow = false,
  twoImplements = false,
  action = false,
  sentenceLines: 1 | 2 = 1,
  who = false,
): { compact: boolean; dock: number } {
  // run 16b - with the action the helper line is the sentence's lines
  // (one or two by width, 19 each) over one 44px links row; without it,
  // the pre-run-16 line (19, or 44 with the link in it).
  const compact = windowHeight <= COMPACT_HEIGHT_BREAKPOINT;
  const hint = loggerBasisHint(loadBasis, twoImplements, false) == null
    ? 0
    : loggerHintHeight(linkRow, action, sentenceLines);
  const dock =
    (compact ? EXCHANGE_SLOT_HEIGHT_COMPACT : EXCHANGE_SLOT_HEIGHT) +
    (compact ? DOCK_CHROME_HEIGHT_COMPACT : DOCK_CHROME_HEIGHT) +
    hint +
    (who ? WHO_SWITCH_HEIGHT : 0);
  return { compact, dock };
}

/** run 16b - the helper line's height: with the action, the sentence's
 *  lines (one or two, 19 each) over ONE 44px links row, whether the two
 *  links sit beside each other or stack; without it, the pre-run-16 line
 *  (one meta line, or 44 when the "Fix past sets" link is in it). */
export function loggerHintHeight(
  linkRow = false,
  action = false,
  sentenceLines: 1 | 2 = 1,
): number {
  if (action) return sentenceLines * BASIS_HINT_HEIGHT + BASIS_HINT_FIX_LINK_HEIGHT;
  return linkRow ? BASIS_HINT_FIX_LINK_HEIGHT : BASIS_HINT_HEIGHT;
}

const styles = StyleSheet.create({
  plate: {
    borderTopWidth: 2,
    paddingHorizontal: 20,
    paddingTop: 0,
    paddingBottom: 20,
  },
  // TRAIN TOGETHER (P2) - the switch: the setup sheet's own segment
  // track (1px hairline frame, 48 floor) and cells (the kit's 46 floor,
  // the ledger type at 600), the selected cell a red field.
  whoTrack: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: WHO_SWITCH_HEIGHT,
    borderWidth: 1,
    borderRadius: theme.shapes.control,
    backgroundColor: 'transparent',
  },
  whoCell: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.shapes.control,
  },
  whoCellText: {
    ...theme.typography.mobileLedger,
    fontWeight: '600',
  },
  exchangeSlot: {
    height: EXCHANGE_SLOT_HEIGHT,
  },
  exchangeSlotCompact: {
    height: EXCHANGE_SLOT_HEIGHT_COMPACT,
  },
  armedBody: {
    flex: 1,
    paddingTop: 10,
  },
  eyebrowText: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    columnGap: 8,
    rowGap: 2,
    minHeight: 20,
  },
  kickerLeft: {
    flexShrink: 1,
  },
  kickerRight: {
    flexShrink: 0,
  },
  restSettledTap: {
    justifyContent: 'center',
  },
  expressionStage: {
    flex: 1,
    justifyContent: 'center',
  },
  expressionRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    gap: 10,
  },
  figWrap: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    flexShrink: 0,
  },
  fieldHold: {
    alignItems: 'flex-start',
    minWidth: 44,
    flexShrink: 0,
  },
  captionSlot: {
    height: 18,
    marginTop: 2,
    justifyContent: 'center',
  },
  figureArmed: {
    ...theme.typography.mobileCounter,
  },
  figureArmedCompact: {
    fontSize: COMPACT_COUNTER_SIZE,
    lineHeight: COMPACT_COUNTER_LINE_HEIGHT,
  },
  figureUnarmed: {
    ...theme.typography.mobileHero,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  figureDemotedArmed: {
    ...theme.typography.mobileHero,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  figureDemotedUnarmed: {
    ...theme.typography.mobileHero,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  input: {
    ...theme.typography.mobileCounter,
    minWidth: 112,
    padding: 0,
  },
  inputDemoted: {
    ...theme.typography.mobileHero,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    minWidth: 64,
    padding: 0,
  },
  armedRule: {
    width: '100%',
    height: 4,
    marginTop: 2,
  },
  armedRuleDemoted: {
    width: '100%',
    height: 2,
    marginTop: 2,
  },
  multiplier: {
    ...theme.typography.mobileTitle,
    fontWeight: '400',
    marginBottom: 28,
    flexShrink: 0,
  },
  multiplierDemoted: {
    ...theme.typography.mobileFigure,
    fontWeight: '400',
    flexShrink: 0,
  },
  // ── THE HELPER LINE (d22) — one meta line, never truncating ──────────
  basisHintSlot: {
    minHeight: BASIS_HINT_HEIGHT,
    marginTop: 0,
    justifyContent: 'center',
  },
  basisHint: {
    ...theme.typography.mobileMeta,
  },
  // d25 — the "Fix past sets" link at the line's end: the kit's link
  // grammar (register's row): the whole line is the 44px target, the
  // link words are ink and underlined in the same meta type size.
  basisHintLinkBox: {
    minHeight: BASIS_HINT_FIX_LINK_HEIGHT,
    justifyContent: 'center',
  },
  basisHintLinkWord: {
    textDecorationLine: 'underline',
  },
  // run 16b - the links row under the sentence: the action first, then
  // "Fix past sets"; the row wraps (stacked, the action on top) and a
  // link never overflows it. No border, no background: the focus ring on
  // a link is the kit's and stays.
  basisHintRow: {
    minHeight: BASIS_HINT_FIX_LINK_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 8,
  },
  // run 16b - row one with the action: the sentence alone, wrapping
  // freely (numberOfLines unset).
  basisHintSentence: {
    flexShrink: 1,
  },
  // run 16b - a link's cell in the links row: the 44px target, allowed
  // to shrink to the row so its words wrap instead of running past it.
  basisHintLinkCell: {
    flexShrink: 1,
  },
  // ── THE REST BAND ───────────────────────────────────────────────────────
  restBand: {
    marginHorizontal: -20,
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 8,
    borderWidth: 0,
    borderRadius: theme.shapes.control,
  },
  bandTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 18,
  },
  bandSkip: {
    justifyContent: 'center',
  },
  bandClockTap: {
    alignItems: 'flex-start',
    justifyContent: 'center',
    height: 101,
  },
  bandClockTapCompact: {
    height: COMPACT_CLOCK_LINE_HEIGHT,
  },
  clockFigure: {
    ...theme.typography.mobileCounter,
  },
  clockFigureCompact: {
    fontSize: COMPACT_CLOCK_SIZE,
    lineHeight: COMPACT_CLOCK_LINE_HEIGHT,
  },
  bandControls: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  bandControlButton: {
    flex: 1,
    height: 48,
    borderWidth: 1,
    borderRadius: theme.shapes.control,
    backgroundColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  bandControlLabel: {
    ...theme.typography.mobileLedger,
    fontWeight: '600',
  },
  // ── NEXT-SET ROW ────────────────────────────────────────────────────────
  nextSetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 44,
    marginTop: 6,
  },
  nextSetLabel: {
    flexShrink: 0,
  },
  nextSetPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  // ── ONE STEPPER ─────────────────────────────────────────────────────────
  stepper: {
    width: '100%',
    height: 56,
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    borderRadius: theme.shapes.control,
    backgroundColor: 'transparent',
    marginTop: 8,
  },
  stepperCompact: {
    height: 48,
  },
  stepperCell: {
    width: 64,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.shapes.control,
    backgroundColor: 'transparent',
  },
  stepperCellCompact: {
    width: 56,
  },
  stepperValueCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: 8,
  },
  stepperValue: {
    ...theme.typography.mobileLedger,
    fontWeight: '600',
  },
  // ── Log set ─────────────────────────────────────────────────────────────
  logButton: {
    height: 48,
    borderRadius: theme.shapes.control,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  // The plate's words are written sentence case in source; the style
  // uppercases them (the plate grammar — caps by style, never by string).
  logLabel: {
    ...theme.typography.mobileAction,
    textTransform: 'uppercase',
  },
});

export default TheLogger;
