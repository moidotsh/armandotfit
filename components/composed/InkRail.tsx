// components/composed/InkRail.tsx
// The SWAP BENCH — the substitution picker, invisible until needed. The
// exercise row stays perfectly clean; one small ⇄ glyph sits in the
// station meta. Tap it and the bench slides up as a ruled sheet on the
// field (mode-following — chalk or iron per the user's preference):
// under the title sits a rule-field search ("Search the catalog", 22px
// search glyph, label "Search all lifts"). With an empty query it shows
// the current exercise, the slot's DEFAULT — what the program authored
// there, present whenever the slot has strayed (a swap, or a
// prescription edit) — and ranked alternatives as ruled bench rows with
// a WHY line per row: the shared muscles and equipment that earned the
// rank. With a query it searches the full catalog (case-insensitive,
// excluding the current exercise), ranked matches first and the rest
// after with their own muscles and equipment as their WHY line. Names
// and WHY lines wrap without truncation. Picking the default clears the
// slot's standing edit whole (exercise AND Rx — the original is a
// function of the program, never stored). Tap a name, done.

import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Search } from '@tamagui/lucide-icons-2';
import { MobileSheet } from '../MobilePremium';
import { useAppTheme } from '../../context';
import { joinFacts } from '../../utils';
import { rankAlternatives } from '../../services';
import {
  SYSTEM_EXERCISES,
  SYSTEM_EXERCISES_BY_SLUG,
  MUSCLE_DISPLAY_NAMES,
  EQUIPMENT_DISPLAY_NAMES,
  equipmentSlugs,
  type MuscleSlug,
  type EquipmentSlug,
  type SystemExerciseData,
} from '../../shared/exercises';
import { theme, type MeterStep,
  PRESS_DIP
} from '../../constants';

export interface InkRailProps {
  currentSlug: string;
  onSwap: (next: { exerciseName: string; exerciseSlug: string }) => void;
  /** The slot's DEFAULT — the authored exercise, passed by the parent
   * whenever the slot has strayed (a swap, or a prescription-only
   * edit that the default row also clears whole). */
  programmed?: { slug: string; name: string } | null;
  onRestore?: () => void;
  /** Controlled open state — the parent owns the single sheet. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  testID?: string;
}

/** The ⇄ trigger — a 44×44 target wearing a small glyph. */
export function SwapGlyph({ onPress, label }: { onPress: () => void; label: string }) {
  const { colors } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Change ${label}`}
      style={({ pressed }) => [styles.glyphBox, pressed ? { opacity: PRESS_DIP } : null]}
    >
      <Text style={[styles.glyph, { color: colors.textMuted }]}>⇄</Text>
    </Pressable>
  );
}

/** The WHY line: shared primary muscles + shared equipment, mono micro. */
function whyLine(candidate: SystemExerciseData, current: SystemExerciseData): string {
  const sharedMuscles = candidate.primaryMuscles
    .filter((m) => current.primaryMuscles.includes(m))
    .map((m) => MUSCLE_DISPLAY_NAMES[m as MuscleSlug]);
  const currentEquipment = new Set(equipmentSlugs(current));
  const sharedEquipment = equipmentSlugs(candidate)
    .filter((e) => currentEquipment.has(e))
    .map((e) => EQUIPMENT_DISPLAY_NAMES[e as EquipmentSlug]);
  return joinFacts(
    [...sharedMuscles.slice(0, 2), ...sharedEquipment.slice(0, 1)]
      .filter(Boolean)
      .map((s) => s.toLowerCase()),
  );
}

/** The WHY line for a catalog search match that is not a ranked alternative:
 *  its own primary muscles + equipment via the same joinFacts, without
 *  inventing a rank. */
function catalogWhyLine(candidate: SystemExerciseData): string {
  const muscles = candidate.primaryMuscles
    .map((m) => MUSCLE_DISPLAY_NAMES[m as MuscleSlug])
    .filter(Boolean);
  const equipment = equipmentSlugs(candidate)
    .map((e) => EQUIPMENT_DISPLAY_NAMES[e as EquipmentSlug])
    .filter(Boolean);
  return joinFacts(
    [...muscles.slice(0, 2), ...equipment.slice(0, 1)]
      .filter(Boolean)
      .map((s) => s.toLowerCase()),
  );
}

interface BenchRow {
  slug: string;
  name: string;
  isCurrent: boolean;
  isProgrammed: boolean;
  why: string | null;
  /** The row's equipment zone — the tick's hue (the zone ramp). */
  step: MeterStep;
}

/** Equipment modality → the meter ramp's step (the zone ramp). */
const ZONE_STEP: Record<string, MeterStep> = {
  barbell: 'step1',
  dumbbell: 'step2',
  cable: 'step3',
  machine: 'step4',
  bodyweight: 'step5',
};
/** A slug's equipment zone — the tick's hue. Shared with the edit
 * bench's add picker (one geography, one ramp). */
export const zoneStepFor = (slug: string): MeterStep => {
  const m = SYSTEM_EXERCISES_BY_SLUG[slug]?.modality ?? 'machine';
  return ZONE_STEP[m] ?? 'step6';
};
const stepFor = zoneStepFor;

export function InkRail({
  currentSlug,
  onSwap,
  programmed,
  onRestore,
  open,
  onOpenChange,
  testID,
}: InkRailProps) {
  const { colors } = useAppTheme();
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSearchFocused(false);
    }
  }, [open, currentSlug]);

  const trimmedQuery = query.trim().toLowerCase();
  const searchActive = searchFocused || query.length > 0;

  const items = useMemo<{ rows: BenchRow[]; current: SystemExerciseData | undefined }>(() => {
    const current = currentSlug
      ? SYSTEM_EXERCISES_BY_SLUG[currentSlug]
      : undefined;
    if (!current) return { rows: [], current: undefined };

    const rankedAlts = rankAlternatives(current, 6);

    if (!trimmedQuery) {
      const rows: BenchRow[] = [
        { slug: current.slug, name: current.name, isCurrent: true, isProgrammed: false, why: null, step: stepFor(current.slug) },
      ];
      if (programmed && programmed.slug !== current.slug) {
        rows.push({
          slug: programmed.slug,
          name: programmed.name,
          isCurrent: false,
          isProgrammed: true,
          why: null,
          step: stepFor(programmed.slug),
        });
      }
      for (const alt of rankedAlts) {
        if (programmed && alt.exercise.slug === programmed.slug) continue;
        rows.push({
          slug: alt.exercise.slug,
          name: alt.exercise.name,
          isCurrent: false,
          isProgrammed: false,
          why: whyLine(alt.exercise, current),
          step: stepFor(alt.exercise.slug),
        });
      }
      return { rows, current };
    }

    const rows: BenchRow[] = [];
    const seen = new Set<string>([current.slug]);

    if (
      programmed &&
      programmed.slug !== current.slug &&
      programmed.name.toLowerCase().includes(trimmedQuery)
    ) {
      seen.add(programmed.slug);
      rows.push({
        slug: programmed.slug,
        name: programmed.name,
        isCurrent: false,
        isProgrammed: true,
        why: null,
        step: stepFor(programmed.slug),
      });
    }

    for (const alt of rankedAlts) {
      if (seen.has(alt.exercise.slug)) continue;
      if (!alt.exercise.name.toLowerCase().includes(trimmedQuery)) continue;
      seen.add(alt.exercise.slug);
      rows.push({
        slug: alt.exercise.slug,
        name: alt.exercise.name,
        isCurrent: false,
        isProgrammed: false,
        why: whyLine(alt.exercise, current),
        step: stepFor(alt.exercise.slug),
      });
    }

    for (const exercise of SYSTEM_EXERCISES) {
      if (seen.has(exercise.slug)) continue;
      if (!exercise.name.toLowerCase().includes(trimmedQuery)) continue;
      seen.add(exercise.slug);
      rows.push({
        slug: exercise.slug,
        name: exercise.name,
        isCurrent: false,
        isProgrammed: false,
        why: catalogWhyLine(exercise) || null,
        step: stepFor(exercise.slug),
      });
    }

    return { rows, current };
  }, [currentSlug, programmed, trimmedQuery]);

  return (
    <MobileSheet
      open={open}
      onOpenChange={onOpenChange}
      showHandle={false}
      showCloseButton={false}
      testID={testID}
    >
      <View style={[styles.plate, { backgroundColor: colors.card }]}>
        <Text style={[styles.plateEyebrow, { color: colors.textMuted }]}>
          THE SWAP BENCH
        </Text>
        <View style={styles.searchHold}>
          <View
            style={[
              styles.searchField,
              {
                borderBottomWidth: searchFocused ? 2 : 1,
                borderBottomColor: searchFocused ? colors.text : colors.border,
                paddingBottom: searchFocused ? 0 : 1,
              },
            ]}
          >
            <View style={styles.searchGlyph} pointerEvents="none">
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
              accessibilityLabel="Search all lifts"
              autoCapitalize="none"
              autoCorrect={false}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              style={[styles.searchInput, { color: colors.text }]}
              testID={testID ? `${testID}-search` : undefined}
              underlineColorAndroid="transparent"
            />
          </View>
        </View>
        <ScrollView
          style={styles.listScroll}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {items.rows.map((item, i) => (
            <Pressable
              key={item.slug}
              onPress={() => {
                onOpenChange(false);
                if (item.isCurrent) return;
                if (item.isProgrammed && onRestore) {
                  onRestore();
                } else {
                  onSwap({ exerciseName: item.name, exerciseSlug: item.slug });
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={
                item.isCurrent
                  ? `${item.name}, current`
                  : item.isProgrammed
                    ? `Back to the default — ${item.name}`
                    : `Swap to ${item.name}`
              }
              style={({ pressed }) => [
                styles.row,
                { borderBottomColor: colors.mobilePremium.hairlineBorder },
                // The LAST row draws no rule — a hairline under the
                // final bench row is a rule to nowhere.
                i === items.rows.length - 1 ? { borderBottomWidth: 0 } : null,
                // The current pick reads as ink emphasis (quiet plate),
                // not a brand wash — the bench has no strike moment.
                item.isCurrent ? { backgroundColor: colors.cardAlt } : null,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
            >
              <View
                style={[styles.zoneTick, { backgroundColor: colors.meter[item.step] }]}
                testID={testID ? `${testID}-tick-${item.slug}` : undefined}
              />
              <View style={styles.rowMain}>
                <Text style={[styles.name, { color: colors.text }]}>
                  {item.isProgrammed ? `↺ ${item.name}` : item.name}
                </Text>
                {item.why ? (
                  <Text style={[styles.why, { color: colors.textMuted }]}>
                    {item.why}
                  </Text>
                ) : null}
              </View>
              {item.isCurrent || item.isProgrammed ? (
                <Text
                  style={[
                    styles.meta,
                    { color: item.isCurrent ? colors.textSecondary : colors.textMuted },
                  ]}
                >
                  {item.isCurrent ? 'CURRENT' : 'DEFAULT'}
                </Text>
              ) : null}
            </Pressable>
          ))}
          {trimmedQuery.length > 0 && items.rows.length === 0 ? (
            <Text style={[styles.emptyNote, { color: colors.textMuted }]}>
              Nothing in the catalog matches.
            </Text>
          ) : null}
        </ScrollView>
      </View>
    </MobileSheet>
  );
}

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
  searchHold: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  searchField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
  },
  searchGlyph: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchInput: {
    ...theme.typography.mobileItemTitle,
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 0,
    paddingVertical: 8,
    borderWidth: 0,
    backgroundColor: 'transparent',
    outlineWidth: 0,
  },
  listScroll: {
    maxHeight: 420,
  },
  list: {
    paddingBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 60,
    paddingHorizontal: 20,
    paddingVertical: 10,
    gap: 12,
    borderBottomWidth: 1,
  },
  // The row's zone tick — walking distance reads in hue (the zone
  // ramp), the same line the library's geography draws.
  zoneTick: {
    width: 3,
    height: 26,
    borderRadius: 1,
  },
  rowMain: {
    flex: 1,
    gap: 2,
  },
  name: {
    // Bench rows are body voice (platform sans) — the display face is
    // reserved for statements, and these are choices, not statements.
    ...theme.typography.mobileItemTitle,
  },
  why: {
    ...theme.typography.mobileTag,
    lineHeight: 15,
  },
  meta: {
    ...theme.typography.mobileEyebrow,
    flexShrink: 0,
  },
  emptyNote: {
    ...theme.typography.mobileMeta,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
});

export default InkRail;
