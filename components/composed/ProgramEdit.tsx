// components/composed/ProgramEdit.tsx
// THE EDIT BENCH — the Edit Mode machinery shared by the three program
// previews (the edition days, the starter days, the Split Lab board):
//
//   EditToggleGlyph   the pencil in the page head (✎ editing / ✓ done)
//   RemoveSlotGlyph   the row's ✕ — two-tap confirm (the receipt-delete
//                     grammar), writing removed:true
//   RestoreSlotGlyph  the ↺ on a removed row's ghost — clears the edit
//   AddExerciseRow    the window's + Add exercise line (edit mode only)
//   RxEditSheet       the prescription bench: set range + rep range as
//                     steppers, the slot's DEFAULT one tap back
//   SetupPinSheet     the setup bench: pin one setup label (or plain
//                     setup) on the slot, or clear the pin back to the
//                     program's own setup
//   AddExerciseSheet  the catalog picker for adds — rule-field search,
//                     wrapping names with plain-word zones, tap to add
//                     at the window's next free position
//
// Every write lands in the programOverrideStore as a ProgramSlotOverride;
// the authored program stays the DEFAULT and restoring is always one
// tap — the slot's DEFAULT row in the swap bench, the ghost row's ↺,
// or the page's RESTORE TO DEFAULTS.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle,
} from 'react-native';
import { Check, Pencil, Plus, Search } from '@tamagui/lucide-icons-2';
import {
  MobileInput,
  MobilePrimaryButton,
  MobileSheet,
  MobileStepper,
} from '../MobilePremium';
import { useAppTheme } from '../../context';
import { SYSTEM_EXERCISES, type SystemExerciseData } from '../../shared/exercises';
import {
  MAX_SETUP_LABEL_LENGTH,
  normalizeSetupLabel,
  setupKey,
  type SetupSummary,
} from '../../services';
import { theme, PRESS_DIP } from '../../constants';

// ── THE HEAD'S PENCIL ─────────────────────────────────────────────────

/** The edit sheets' captured state — everything about a slot at open
 * time, so the swap bench, the Rx bench, and the setup bench never
 * re-resolve or parse keys. `default*` is the AUTHORED slot (the
 * ↺ DEFAULT row); an empty defaultSlug marks an added slot (no
 * default — removing is its restore). Shared by the program page's
 * two previews and the lab. */
export interface SlotBench {
  mode: 'swap' | 'rx' | 'setup';
  key: string;
  currentSlug: string;
  currentName: string;
  sets: [number, number];
  reps: [number, number];
  /** The slot's current effective setup label (pinned or authored; null = plain). */
  setupLabel: string | null;
  defaultSlug: string;
  defaultName: string;
  defaultSets: [number, number];
  defaultReps: [number, number];
  /** The AUTHORED setup label — shown on the clear-pin row. */
  defaultSetupLabel: string | null;
  /** True when this slot has a standing setup pin on its override. */
  isSetupPinned: boolean;
  isEdited: boolean;
}

/** The Edit Mode toggle — a 44×44 target; the pencil while reading,
 * the check while editing (the state the glyph names). */
export function EditToggleGlyph({
  editing,
  onPress,
  testID,
}: {
  editing: boolean;
  onPress: () => void;
  testID?: string;
}) {
  const { colors } = useAppTheme();
  const Icon = editing ? Check : Pencil;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={editing ? 'Done editing' : 'Edit this program'}
      accessibilityState={{ selected: editing }}
      style={({ pressed }) => [styles.glyphBox, pressed ? { opacity: PRESS_DIP } : null]}
      testID={testID}
    >
      <Icon size={18} color={editing ? colors.brandText : colors.textMuted} />
    </Pressable>
  );
}

// ── THE ROW'S REMOVE / RESTORE ────────────────────────────────────────

/** The two-tap remove (the receipt-delete grammar): the first tap arms
 * the ✕ into an alert chip, the second — within a breath — removes. */
export function RemoveSlotGlyph({
  name,
  onRemove,
  testID,
}: {
  name: string;
  onRemove: () => void;
  testID?: string;
}) {
  const { colors } = useAppTheme();
  const [armed, setArmed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const press = () => {
    if (armed) {
      if (timer.current) clearTimeout(timer.current);
      setArmed(false);
      onRemove();
      return;
    }
    setArmed(true);
    timer.current = setTimeout(() => setArmed(false), 2600);
  };
  return (
    <Pressable
      onPress={press}
      accessibilityRole="button"
      accessibilityLabel={armed ? `Tap again to remove ${name}` : `Remove ${name}`}
      style={({ pressed }) => [
        styles.glyphBox,
        armed ? { backgroundColor: colors.alert, borderRadius: 4 } : null,
        pressed ? { opacity: PRESS_DIP } : null,
      ]}
      testID={testID}
    >
      <Text style={[styles.glyph, { color: armed ? colors.background : colors.alert }]}>
        {armed ? '!' : '\u2715'}
      </Text>
    </Pressable>
  );
}

/** The ↺ on a removed row's ghost — clears the slot's edit and the
 * programmed lift walks back in. */
export function RestoreSlotGlyph({
  name,
  onRestore,
  testID,
}: {
  name: string;
  onRestore: () => void;
  testID?: string;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onRestore}
      accessibilityRole="button"
      accessibilityLabel={`Restore ${name}`}
      style={({ pressed }) => [styles.glyphBox, pressed ? { opacity: PRESS_DIP } : null]}
      testID={testID}
    >
      <Text style={[styles.glyph, { color: colors.textMuted }]}>{'\u21BA'}</Text>
    </Pressable>
  );
}

// ── THE WINDOW'S ADD LINE ─────────────────────────────────────────────

/** The + Add exercise line — edit mode only, closing each window's
 * slot list. */
export function AddExerciseRow({
  onPress,
  testID,
}: {
  onPress: () => void;
  testID?: string;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Add an exercise to this session"
      style={({ pressed }) => [styles.addRow, pressed ? { opacity: PRESS_DIP } : null]}
      testID={testID}
    >
      <Plus size={16} color={colors.textMuted} />
      <Text style={[styles.addRowLabel, { color: colors.textSecondary }]}>Add exercise</Text>
    </Pressable>
  );
}

// ── THE SETUP TRIGGER ─────────────────────────────────────────────────

/** The @ trigger — the slot's setup pin bench (edit mode only). A standing
 *  setup pin wears the brand ink (the edited rx's law). */
export function SetupGlyph({
  onPress,
  label,
  active = false,
  testID,
}: {
  onPress: () => void;
  label: string;
  active?: boolean;
  testID?: string;
}) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Pin a setup for ${label}`}
      style={({ pressed }) => [styles.glyphBox, pressed ? { opacity: PRESS_DIP } : null]}
      testID={testID}
    >
      <Text style={[styles.glyph, { color: active ? colors.brandText : colors.textMuted }]}>
        {'@'}
      </Text>
    </Pressable>
  );
}

export interface RxEditSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exerciseName: string;
  /** The slot's current prescription (edited or authored). */
  sets: [number, number];
  reps: [number, number];
  /** The authored prescription — the DEFAULT row restores it whole. */
  defaultSets: [number, number];
  defaultReps: [number, number];
  /** Whether a prescription edit is live (the DEFAULT row shows). */
  isEdited: boolean;
  onSave: (sets: [number, number], reps: [number, number]) => void;
  onRestoreDefault: () => void;
  testID?: string;
}

const rxWord = (sets: [number, number], reps: [number, number]): string =>
  `${sets[1] > 0 ? sets[1] : sets[0]}×${reps[0]}–${reps[1]}`;

/** Stepper row: the bound's name left, the value's − / + right. */
function RxBound({
  label,
  value,
  min,
  max,
  onChange,
  testID,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  testID?: string;
}) {
  const { colors } = useAppTheme();
  return (
    <View
      style={[styles.rxBoundRow, { borderBottomColor: colors.mobilePremium.hairlineBorder }]}
    >
      <Text style={[styles.rxBoundLabel, { color: colors.textSecondary }]}>{label}</Text>
      <MobileStepper
        value={value}
        min={min}
        max={max}
        onChange={onChange}
        testID={testID}
      />
    </View>
  );
}

export function RxEditSheet({
  open,
  onOpenChange,
  exerciseName,
  sets: setsProp,
  reps: repsProp,
  defaultSets,
  defaultReps,
  isEdited,
  onSave,
  onRestoreDefault,
  testID,
}: RxEditSheetProps) {
  const { colors } = useAppTheme();
  const [sets, setSets] = useState<[number, number]>(setsProp);
  const [reps, setReps] = useState<[number, number]>(repsProp);
  // Re-sync the draft each time the bench opens (possibly for a
  // different slot) — the props are the resolved truth at open time.
  useEffect(() => {
    if (open) {
      setSets(setsProp);
      setReps(repsProp);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, exerciseName]);

  return (
    <MobileSheet
      open={open}
      onOpenChange={onOpenChange}
      showHandle={false}
      showCloseButton={false}
      testID={testID}
    >
      <View style={[styles.plate, { backgroundColor: colors.card }]}>
        <Text style={[styles.plateEyebrow, { color: colors.textMuted }]}>THE PRESCRIPTION</Text>
        <Text numberOfLines={1} style={[styles.sheetName, { color: colors.text }]}>
          {exerciseName}
        </Text>
        <View style={styles.list}>
          <RxBound
            label="SETS FROM"
            value={sets[0]}
            min={1}
            max={9}
            onChange={(v) => setSets([v, Math.max(v, sets[1])])}
            testID={testID ? `${testID}-sets-min` : undefined}
          />
          <RxBound
            label="SETS TO"
            value={sets[1]}
            min={1}
            max={9}
            onChange={(v) => setSets([Math.min(sets[0], v), v])}
            testID={testID ? `${testID}-sets-max` : undefined}
          />
          <RxBound
            label="REPS FROM"
            value={reps[0]}
            min={1}
            max={40}
            onChange={(v) => setReps([v, Math.max(v, reps[1])])}
            testID={testID ? `${testID}-reps-min` : undefined}
          />
          <RxBound
            label="REPS TO"
            value={reps[1]}
            min={1}
            max={40}
            onChange={(v) => setReps([Math.min(reps[0], v), v])}
            testID={testID ? `${testID}-reps-max` : undefined}
          />
        </View>
        {isEdited ? (
          <Pressable
            onPress={() => {
              onOpenChange(false);
              onRestoreDefault();
            }}
            accessibilityRole="button"
            accessibilityLabel={`Back to the default — ${rxWord(defaultSets, defaultReps)}`}
            style={({ pressed }) => [styles.defaultRow, pressed ? { opacity: PRESS_DIP } : null]}
            testID={testID ? `${testID}-default` : undefined}
          >
            <Text style={[styles.defaultGlyph, { color: colors.textMuted }]}>{'\u21BA'}</Text>
            <Text style={[styles.defaultWord, { color: colors.textMuted }]}>DEFAULT</Text>
            <Text style={[styles.defaultRx, { color: colors.textSecondary }]}>
              {rxWord(defaultSets, defaultReps)}
            </Text>
          </Pressable>
        ) : null}
        <MobilePrimaryButton
          onPress={() => {
            onSave(sets, reps);
            onOpenChange(false);
          }}
          testID={testID ? `${testID}-save` : undefined}
        >
          {`SAVE ${rxWord(sets, reps)}`}
        </MobilePrimaryButton>
      </View>
    </MobileSheet>
  );
}

// ── THE SETUP PIN BENCH ───────────────────────────────────────────────

export interface SetupPinChoice {
  kind: 'history' | 'plain';
  /** Stable key for list rendering. */
  key: string;
  /** Value stored on ProgramSlotOverride.setupLabel (`null` = plain setup). */
  label: string | null;
  /** Label printed in the choice row. */
  display: string;
  /** True when this choice matches the slot's current effective setup. */
  isCurrent: boolean;
  /** Matching history summary when present. */
  summary?: SetupSummary;
}

export interface BuildSetupPinChoicesArgs {
  exerciseName: string;
  /** Setups this movement already has in history (from deriveSetupList). */
  historySetups: ReadonlyArray<SetupSummary>;
  /** The slot's current effective setup label (pinned or authored; null = plain). */
  currentSetupLabel: string | null;
}

/** Pure helper building the SetupPinSheet choice list: every labelled setup
 * this movement already has in history (most-recent-first, deduplicated),
 * followed by a single `Plain setup` choice. Each choice marks whether it
 * matches the slot's current setup. */
export function buildSetupPinChoices({
  exerciseName,
  historySetups,
  currentSetupLabel,
}: BuildSetupPinChoicesArgs): SetupPinChoice[] {
  const currentKey = setupKey(exerciseName, currentSetupLabel);
  const seen = new Set<string>();
  const choices: SetupPinChoice[] = [];
  let plainSummary: SetupSummary | undefined;

  for (const item of historySetups) {
    if (item.label === null) {
      if (!plainSummary) plainSummary = item;
      continue;
    }
    const normalized = normalizeSetupLabel(item.label);
    if (!normalized) continue;
    const key = setupKey(exerciseName, normalized);
    if (seen.has(key)) continue;
    seen.add(key);
    choices.push({
      kind: 'history',
      key,
      label: normalized,
      display: normalized,
      isCurrent: key === currentKey,
      summary: item,
    });
  }

  choices.push({
    kind: 'plain',
    key: 'plain',
    label: null,
    display: 'Plain setup',
    isCurrent: setupKey(exerciseName, null) === currentKey,
    ...(plainSummary ? { summary: plainSummary } : {}),
  });

  return choices;
}

export interface SetupPinSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exerciseName: string;
  /** The slot's current effective setup label (pinned or authored; null = plain). */
  currentSetupLabel: string | null;
  /** The AUTHORED slot's setup label (null = plain). */
  defaultSetupLabel: string | null;
  /** Whether a standing setup pin lives on this slot. */
  isPinned: boolean;
  /** Setups this movement already has in history (from deriveSetupList). */
  historySetups: ReadonlyArray<SetupSummary>;
  /** Pin a setup label (`null` pins the plain setup). */
  onPin: (setupLabel: string | null) => void;
  /** Clear the setup pin so the slot uses the program's own setup again. */
  onClearPin: () => void;
  testID?: string;
}

/** THE SETUP PIN BENCH — pin one setup label (from this movement's history,
 * `Plain setup`, or a typed new label capped at 48 chars) onto the slot's
 * override, or clear the pin with `Use the program's own setup`. */
export function SetupPinSheet({
  open,
  onOpenChange,
  exerciseName,
  currentSetupLabel,
  defaultSetupLabel,
  isPinned,
  historySetups,
  onPin,
  onClearPin,
  testID,
}: SetupPinSheetProps) {
  const { colors } = useAppTheme();
  const [newLabel, setNewLabel] = useState('');

  useEffect(() => {
    if (open) setNewLabel('');
  }, [open, exerciseName]);

  const choices = useMemo(
    () =>
      buildSetupPinChoices({
        exerciseName,
        historySetups,
        currentSetupLabel,
      }),
    [exerciseName, historySetups, currentSetupLabel],
  );

  const normalizedDraft = normalizeSetupLabel(newLabel);
  const currentDisplay = currentSetupLabel ?? 'Plain setup';
  const defaultDisplay = defaultSetupLabel ?? 'Plain setup';

  const handlePinTyped = () => {
    if (!normalizedDraft) return;
    onPin(normalizedDraft);
    setNewLabel('');
    onOpenChange(false);
  };

  return (
    <MobileSheet
      open={open}
      onOpenChange={onOpenChange}
      showHandle={false}
      showCloseButton={false}
      testID={testID}
    >
      <ScrollView
        style={[styles.plate, styles.setupScroll, { backgroundColor: colors.card }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.plateEyebrow, { color: colors.textMuted }]}>THE SETUP</Text>
        <Text numberOfLines={1} style={[styles.sheetName, { color: colors.text }]}>
          {exerciseName}
        </Text>
        <Text
          style={[styles.currentSetupLine, { color: colors.textSecondary }]}
          testID={testID ? `${testID}-current` : undefined}
        >
          {`CURRENT: ${currentDisplay}`}
        </Text>
        <View style={styles.list}>
          {choices.map((choice, i) => (
            <Pressable
              key={choice.key}
              onPress={() => {
                onPin(choice.label);
                onOpenChange(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: choice.isCurrent }}
              accessibilityLabel={`${choice.display}${choice.isCurrent ? ', current' : ''}`}
              style={({ pressed }) => [
                styles.row,
                { borderBottomColor: colors.mobilePremium.hairlineBorder },
                i === choices.length - 1 ? { borderBottomWidth: 0 } : null,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID={
                testID
                  ? choice.kind === 'plain'
                    ? `${testID}-choice-plain`
                    : `${testID}-choice-${i}`
                  : undefined
              }
            >
              <Text
                style={[
                  styles.name,
                  { color: choice.isCurrent ? colors.text : colors.textSecondary },
                  choice.isCurrent ? styles.choiceCurrentName : null,
                ]}
              >
                {choice.display}
              </Text>
              {choice.isCurrent ? (
                <Text style={[styles.meta, { color: colors.text }]}>CURRENT</Text>
              ) : null}
            </Pressable>
          ))}
        </View>
        <View style={styles.newSetupBlock}>
          <MobileInput
            label="New setup"
            value={newLabel}
            onChangeText={setNewLabel}
            onSubmitEditing={handlePinTyped}
            maxLength={MAX_SETUP_LABEL_LENGTH}
            placeholder="e.g. dual pulley, rope"
            testID={testID ? `${testID}-new-input` : undefined}
          />
          <View style={styles.newSetupAction}>
            <MobilePrimaryButton
              onPress={handlePinTyped}
              disabled={normalizedDraft === null}
              testID={testID ? `${testID}-save` : undefined}
            >
              PIN SETUP
            </MobilePrimaryButton>
          </View>
        </View>
        {isPinned ? (
          <Pressable
            onPress={() => {
              onClearPin();
              onOpenChange(false);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Use the program's own setup — ${defaultDisplay}`}
            style={({ pressed }) => [styles.defaultRow, pressed ? { opacity: PRESS_DIP } : null]}
            testID={testID ? `${testID}-clear-pin` : undefined}
          >
            <Text style={[styles.defaultGlyph, { color: colors.textMuted }]}>{'\u21BA'}</Text>
            <Text style={[styles.defaultWord, { color: colors.textMuted }]}>
              {"Use the program's own setup"}
            </Text>
            <Text style={[styles.defaultRx, { color: colors.textSecondary }]} numberOfLines={1}>
              {defaultDisplay}
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </MobileSheet>
  );
}

// ── THE CATALOG PICKER (adds) ─────────────────────────────────────────

export interface AddExerciseSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Slugs already in the session — the picker excludes them. */
  excludeSlugs: ReadonlySet<string>;
  onPick: (slug: string, name: string) => void;
  testID?: string;
}

const PICKER_ROW_CAP = 40;

type PickerModality = NonNullable<SystemExerciseData['modality']>;

const ZONE_WORD: Record<PickerModality, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  cable: 'Cable',
  machine: 'Machine',
  floor: 'Bodyweight',
  cardio: 'Cardio',
};

export function AddExerciseSheet({
  open,
  onOpenChange,
  excludeSlugs,
  onPick,
  testID,
}: AddExerciseSheetProps) {
  const { colors } = useAppTheme();
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  useEffect(() => {
    if (open) {
      setQuery('');
      setSearchFocused(false);
    }
  }, [open]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SYSTEM_EXERCISES.filter((e) => !excludeSlugs.has(e.slug)).filter(
      (e) => !q || e.name.toLowerCase().includes(q),
    );
  }, [query, excludeSlugs]);

  const searchActive = searchFocused || query.length > 0;

  return (
    <MobileSheet
      open={open}
      onOpenChange={onOpenChange}
      showHandle={false}
      showCloseButton={false}
      testID={testID}
    >
      <View style={[styles.plate, { backgroundColor: colors.card }]}>
        <Text style={[styles.plateEyebrow, { color: colors.textMuted }]}>Add exercise</Text>
        <View style={styles.searchHold}>
          <View
            style={[
              styles.pickerSearchField,
              {
                borderBottomWidth: searchFocused ? 2 : 1,
                borderBottomColor: searchFocused ? colors.text : colors.border,
                paddingBottom: searchFocused ? 0 : 1,
              },
            ]}
          >
            <View style={styles.pickerSearchGlyph} pointerEvents="none">
              <Search
                size={22}
                strokeWidth={2}
                color={searchActive ? colors.text : colors.textMuted}
              />
            </View>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search the catalog"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Search the catalog"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              style={[
                styles.pickerSearchInput,
                Platform.OS === 'web' ? styles.pickerSearchInputWeb : null,
                { color: colors.text },
              ]}
              testID={testID ? `${testID}-search` : undefined}
              underlineColorAndroid="transparent"
            />
          </View>
        </View>
        <ScrollView
          style={styles.pickerList}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {rows.slice(0, PICKER_ROW_CAP).map((e) => (
            <Pressable
              key={e.slug}
              onPress={() => {
                onOpenChange(false);
                onPick(e.slug, e.name);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Add ${e.name}`}
              style={({ pressed }) => [
                styles.pickerRow,
                { borderBottomColor: colors.border },
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              testID={testID ? `${testID}-pick-${e.slug}` : undefined}
            >
              <Text style={[styles.name, { color: colors.text }]}>
                {e.name}
              </Text>
              <Text style={[styles.pickerZone, { color: colors.textMuted }]}>
                {ZONE_WORD[e.modality ?? 'machine']}
              </Text>
            </Pressable>
          ))}
          {rows.length === 0 ? (
            <Text style={[styles.emptyNote, { color: colors.textMuted }]}>
              Nothing in the catalog matches.
            </Text>
          ) : null}
          {rows.length > PICKER_ROW_CAP ? (
            <Text style={[styles.emptyNote, { color: colors.textMuted }]}>
              {`Narrow the search: ${rows.length - PICKER_ROW_CAP} more hidden.`}
            </Text>
          ) : null}
        </ScrollView>
      </View>
    </MobileSheet>
  );
}

// ── THE STYLES (the bench's own plate grammar — InkRail's kin) ────────

const styles = StyleSheet.create({
  glyphBox: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: {
    ...theme.typography.mobileFigure,
    fontWeight: '600',
  },
  addRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addRowLabel: {
    ...theme.typography.mobileEyebrow,
  },
  plate: {
    borderRadius: 0,
    paddingBottom: 16,
  },
  plateEyebrow: {
    ...theme.typography.mobileEyebrow,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 6,
  },
  sheetName: {
    ...theme.typography.mobileItemTitle,
    fontWeight: '700',
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  searchHold: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  pickerSearchField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
  },
  pickerSearchGlyph: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickerSearchInput: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 0,
    paddingVertical: 8,
    borderWidth: 0,
    backgroundColor: 'transparent',
    outlineWidth: 0,
  },
  // WebKit/Chromium UA focus ring uses `outline-style: auto` and ignores
  // `outline-width: 0` alone; kill the style explicitly on web while
  // keeping the field's own 2px ink bottom rule as the focus indicator.
  pickerSearchInputWeb: {
    outlineStyle: 'none',
  } as unknown as TextStyle,
  pickerList: {
    maxHeight: 420,
  },
  list: {
    paddingBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: 20,
    gap: 12,
    borderBottomWidth: 1,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingHorizontal: 20,
    paddingVertical: 8,
    gap: 12,
    borderBottomWidth: 1,
  },
  name: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
  },
  pickerZone: {
    ...theme.typography.mobileMeta,
    flexShrink: 0,
  },
  meta: {
    ...theme.typography.mobileEyebrow,
  },
  emptyNote: {
    ...theme.typography.mobileMeta,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  rxBoundRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 60,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
  },
  rxBoundLabel: {
    ...theme.typography.mobileEyebrow,
  },
  defaultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  defaultGlyph: {
    ...theme.typography.mobileFigure,
    fontWeight: '600',
  },
  defaultWord: {
    ...theme.typography.mobileEyebrow,
  },
  defaultRx: {
    ...theme.typography.mobileFigure,
    fontWeight: '600',
    marginLeft: 'auto',
    fontVariant: ['tabular-nums'],
  },
  setupScroll: {
    maxHeight: 560,
  },
  currentSetupLine: {
    ...theme.typography.mobileLedger,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  choiceCurrentName: {
    fontWeight: '600',
  },
  newSetupBlock: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
  },
  newSetupAction: {
    marginTop: 2,
  },
});
