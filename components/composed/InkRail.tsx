// components/composed/InkRail.tsx
// The SWAP BENCH — the substitution picker, invisible until needed. The
// exercise row stays perfectly clean; one small ⇄ glyph sits in the
// station meta. Tap it and the bench slides up as a ruled sheet on the
// field (mode-following — chalk or iron per the user's preference):
// under the title sits a rule-field search ("Search the catalog", 22px
// search glyph, label "Search all lifts"). Under the search, a wrapping
// row of BODY-PART CHIPS browses by region (d21): `Same muscles` first
// and selected on every open, then the app's seven regions — Chest,
// Back, Shoulders, Arms, Legs, Calves, Core — in the library's chip
// treatment (eyebrow text, hairline frame, square, 32 tall, the chosen
// chip an ink field with paper text; a 44px touch box through hitSlop).
// They wrap, never scroll. `Same muscles` is exactly the old bench:
// with an empty query it shows the current exercise, the slot's DEFAULT
// — what the program authored there, present whenever the slot has
// strayed (a swap, or a prescription edit) — and ranked alternatives as
// ruled bench rows with a WHY line per row: the shared muscles and
// equipment that earned the rank; with a query it searches the full
// catalog (case-insensitive, excluding the current exercise), ranked
// matches first and the rest after with their own muscles and equipment
// as their WHY line. A region chip keeps the current exercise's row on
// top and lists under it every catalog lift whose primary muscles
// include a muscle of that region (REGION_MUSCLES / MUSCLE_TO_REGION in
// shared/exercises/splitRules.ts — the single source), the current
// exercise excluded, ranked by closeness through the one scorer
// (`rankCandidates` in services/substitutionService.ts), each with its
// catalog WHY line; a query narrows to name matches inside the region,
// and a query with no match prints one honest line. The default row is
// not offered under a region. Names and WHY lines wrap without
// truncation. Picking the default clears the slot's standing edit whole
// (exercise AND Rx — the original is a function of the program, never
// stored). Tap a name, done.

import React, { useEffect, useMemo, useState } from 'react';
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
import { Search } from '@tamagui/lucide-icons-2';
import { MobileSheet } from '../MobilePremium';
import { SettingsSegment } from './SettingsShared';
import { useAppTheme } from '../../context';
import { joinFacts } from '../../utils';
import { rankAlternatives, rankCandidates } from '../../services';
import {
  SYSTEM_EXERCISES,
  SYSTEM_EXERCISES_BY_SLUG,
  MUSCLE_DISPLAY_NAMES,
  EQUIPMENT_DISPLAY_NAMES,
  MUSCLE_TO_REGION,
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
  /** Q18: present only on a shared attached station — the Swap for row. */
  swapScope?: 'me' | 'both';
  onSwapScopeChange?: (next: 'me' | 'both') => void;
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
}

/** The bench's seven regions: REGION_MUSCLES' keys in display order with
 *  their whole words. The muscle lists themselves stay in
 *  shared/exercises/splitRules.ts (REGION_MUSCLES / MUSCLE_TO_REGION) —
 *  this table only names the keys; it never restates a muscle. */
export const REGION_CHIPS: ReadonlyArray<{ key: string; word: string }> = [
  { key: 'Chest', word: 'Chest' },
  { key: 'Back', word: 'Back' },
  { key: 'Delt', word: 'Shoulders' },
  { key: 'Arm', word: 'Arms' },
  { key: 'Upper Leg', word: 'Legs' },
  { key: 'Lower Leg', word: 'Calves' },
  { key: 'Core', word: 'Core' },
];

/** A region key's testID slug: "Upper Leg" → "upper-leg". */
export function regionChipSlug(key: string): string {
  return key.toLowerCase().replace(/\s+/g, '-');
}

/** The lifts whose PRIMARY muscles include a muscle of `region`. */
export function liftsOfRegion(region: string): SystemExerciseData[] {
  return SYSTEM_EXERCISES.filter((e) =>
    e.primaryMuscles.some((m) => MUSCLE_TO_REGION[m] === region),
  );
}

/** The honest line for a query that found nothing inside a region. */
export function regionMissLine(regionWord: string, query: string): string {
  return `No ${regionWord} lifts match "${query}".`;
}

/** Equipment modality → the meter ramp's step (the zone ramp). Kept
 * exported for barrel compatibility; swap-bench rows no longer draw ticks. */
const ZONE_STEP: Record<string, MeterStep> = {
  barbell: 'step1',
  dumbbell: 'step2',
  cable: 'step3',
  machine: 'step4',
  bodyweight: 'step5',
};
/** A slug's equipment zone step. Retained as an export for
 * `components/composed/index.ts`. */
export const zoneStepFor = (slug: string): MeterStep => {
  const m = SYSTEM_EXERCISES_BY_SLUG[slug]?.modality ?? 'machine';
  return ZONE_STEP[m] ?? 'step6';
};

export function InkRail({
  currentSlug,
  onSwap,
  programmed,
  onRestore,
  open,
  onOpenChange,
  swapScope,
  onSwapScopeChange,
  testID,
}: InkRailProps) {
  const { colors } = useAppTheme();
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  // null = `Same muscles`, the default view; a REGION_MUSCLES key otherwise.
  const [region, setRegion] = useState<string | null>(null);

  // Every open starts over: Same muscles, no query, the field at rest.
  useEffect(() => {
    if (open) {
      setQuery('');
      setSearchFocused(false);
      setRegion(null);
    }
  }, [open, currentSlug]);

  const trimmedQuery = query.trim().toLowerCase();
  const searchActive = searchFocused || query.length > 0;

  const items = useMemo<{ rows: BenchRow[]; current: SystemExerciseData | undefined }>(() => {
    const current = currentSlug
      ? SYSTEM_EXERCISES_BY_SLUG[currentSlug]
      : undefined;
    if (!current) return { rows: [], current: undefined };

    // A region chip: the current row stays on top; under it every lift of
    // the region, ranked by the one scorer, each with its catalog WHY
    // line. A query narrows to name matches inside the region. The
    // default row is a Same-muscles offer only.
    if (region != null) {
      const inRegion = liftsOfRegion(region);
      const matching = trimmedQuery
        ? inRegion.filter((e) => e.name.toLowerCase().includes(trimmedQuery))
        : inRegion;
      const rows: BenchRow[] = [
        { slug: current.slug, name: current.name, isCurrent: true, isProgrammed: false, why: null },
      ];
      for (const alt of rankCandidates(matching, current)) {
        rows.push({
          slug: alt.exercise.slug,
          name: alt.exercise.name,
          isCurrent: false,
          isProgrammed: false,
          why: catalogWhyLine(alt.exercise) || null,
        });
      }
      return { rows, current };
    }

    const rankedAlts = rankAlternatives(current, 6);

    if (!trimmedQuery) {
      const rows: BenchRow[] = [
        { slug: current.slug, name: current.name, isCurrent: true, isProgrammed: false, why: null },
      ];
      if (programmed && programmed.slug !== current.slug) {
        rows.push({
          slug: programmed.slug,
          name: programmed.name,
          isCurrent: false,
          isProgrammed: true,
          why: null,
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
      });
    }

    return { rows, current };
  }, [currentSlug, programmed, trimmedQuery, region]);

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
              style={[
                styles.searchInput,
                Platform.OS === 'web' ? styles.searchInputWeb : null,
                { color: colors.text },
              ]}
              testID={testID ? `${testID}-search` : undefined}
              underlineColorAndroid="transparent"
            />
          </View>
        </View>
        {swapScope && onSwapScopeChange ? (
          <View style={styles.scopeHold} testID={testID ? `${testID}-scope` : undefined}>
            <Text style={[styles.scopeLabel, { color: colors.textMuted }]}>Swap for</Text>
            <SettingsSegment<'me' | 'both'>
              label="Swap for"
              value={swapScope}
              onChange={onSwapScopeChange}
              cells={[
                { value: 'me', label: 'Just me', accessibilityLabel: 'Just me', testID: 'swap-scope-me' },
                { value: 'both', label: 'Both of us', accessibilityLabel: 'Both of us', testID: 'swap-scope-both' },
              ]}
            />
          </View>
        ) : null}
        <ScrollView
          style={styles.listScroll}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* THE BODY-PART CHIPS — the library's chip treatment, wrapping
              (never scrolling) at the top of the bench's scroll so the
              sheet's height cap holds on a 667px phone. hitSlop gives each
              32-tall chip a 44px touch box (design law 3). */}
          {items.current ? (
            <View
              style={styles.chips}
              testID={testID ? `${testID}-chips` : undefined}
            >
              <Pressable
                onPress={() => setRegion(null)}
                accessibilityRole="button"
                accessibilityLabel="Show same-muscle lifts"
                accessibilityState={{ selected: region == null }}
                hitSlop={{ top: 6, bottom: 6 }}
                testID={testID ? `${testID}-chip-same` : undefined}
                style={({ pressed }) => [
                  styles.chip,
                  {
                    backgroundColor: region == null ? colors.text : colors.card,
                    borderColor: region == null ? colors.text : colors.border,
                  },
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    { color: region == null ? colors.background : colors.textSecondary },
                  ]}
                >
                  Same muscles
                </Text>
              </Pressable>
              {REGION_CHIPS.map((r) => {
                const selected = region === r.key;
                return (
                  <Pressable
                    key={r.key}
                    onPress={() => setRegion(r.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`Show ${r.word} lifts`}
                    accessibilityState={{ selected }}
                    hitSlop={{ top: 6, bottom: 6 }}
                    testID={testID ? `${testID}-chip-${regionChipSlug(r.key)}` : undefined}
                    style={({ pressed }) => [
                      styles.chip,
                      {
                        backgroundColor: selected ? colors.text : colors.card,
                        borderColor: selected ? colors.text : colors.border,
                      },
                      pressed ? { opacity: PRESS_DIP } : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: selected ? colors.background : colors.textSecondary },
                      ]}
                    >
                      {r.word}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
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
          {/* A region always has lifts; only a query can come back empty,
              and then one honest line says so — never a blank list. */}
          {region != null &&
          trimmedQuery.length > 0 &&
          items.rows.every((r) => r.isCurrent) ? (
            <Text
              style={[styles.emptyNote, { color: colors.textMuted }]}
              testID={testID ? `${testID}-region-miss` : undefined}
            >
              {regionMissLine(REGION_CHIPS.find((r) => r.key === region)?.word ?? region, query.trim())}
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
  scopeHold: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 6,
  },
  scopeLabel: {
    ...theme.typography.mobileFieldLabel,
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
  // WebKit/Chromium UA focus ring uses `outline-style: auto` and ignores
  // `outline-width: 0` alone; kill the style explicitly on web while
  // keeping the field's own 2px ink bottom rule as the focus indicator.
  searchInputWeb: {
    outlineStyle: 'none',
  } as unknown as TextStyle,
  listScroll: {
    maxHeight: 420,
  },
  list: {
    paddingBottom: 8,
  },
  // THE BODY-PART CHIPS — the library's chip treatment (app/
  // exercise-database.tsx): eyebrow text, hairline frame, square, 32
  // tall, 8 between; they wrap onto further rows rather than scroll.
  chips: {
    paddingHorizontal: 20,
    paddingBottom: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 8,
    rowGap: 8,
  },
  chip: {
    minHeight: 32,
    paddingHorizontal: 12,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 0,
  },
  chipText: {
    ...theme.typography.mobileEyebrow,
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
