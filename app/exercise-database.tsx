// app/exercise-database.tsx
// THE DIRECTORY (docs/architecture/interval-thesis.md §8; redesign run
// d10 + d16, owner 2026-12-13): "Find a lift." The SEARCH FIELD IS THE
// HEADLINE — led by a 22px search glyph (muted while empty and unfocused,
// ink when active), its placeholder printed in ink at the 40 rank over one
// hairline (the rule thickens to 2px ink while armed, the rule field's
// law); once it holds text the query prints at the row rank (17/600),
// still in ink. While a session runs (the add flow from the Floor), the
// field takes focus on open and prints one hint line ("Tap a lift to add
// it to this session.") 4 above the zone chips. Under it the ZONE CHIPS
// speak in whole words (Barbell, Dumbbell, …): 32 tall, wrapping onto a
// second row rather than scrolling, the chosen zone an INK FIELD with
// paper text. The catalog beneath is a ruled list grouped by EQUIPMENT
// ZONE — the gym's geography, free weights first, the mats last. Each
// SECTION HEAD is a label in caps, muted, closed by a rule — 2px ink
// under the first head on the page, a hairline under the rest — and
// the zone tick is gone (the word carries the zone; furniture never
// wore the red). A ROW is 56 tall under a hairline: the name wraps at
// the left, one meta line under it (muscles · the equipment in plain
// words · the setup when the lift has one), and at the right the
// lift's last figure with its unit on one line — nothing at the right
// for a lift never logged. Unfiltered browse leads with "Recently
// logged" (distinct names, recency order) and ends on an honest end
// line ("End of the library · N lifts"; a filtered list ends on
// "End of the results"). During a live session the custom adder sits
// one tap open in sentence case (the kit's rule field).

import React, { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  SectionList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextStyle,
} from 'react-native';
import { Search } from '@tamagui/lucide-icons-2';
import { MobileInput, EmptyState } from '../components/MobilePremium';
import { BoardShell } from '../components/composed';
import { useAppTheme, useToast } from '../context';
import { navigateToExerciseDetail, safeGoBack } from '../navigation';
import { useExercises, useSessionHistory, useWeightUnit } from '../hooks';
import {
  buildSetupSearchIndex,
  matchSetupSearchNames,
  deriveMostRecentSetupNumbers,
} from '../services';
import { SYSTEM_EXERCISES as FULL_CATALOG } from '../shared/exercises';
import { useExerciseStore, useWorkoutStore } from '../stores';
import {
  SYSTEM_EXERCISES,
  ZONES,
  MUSCLE_DISPLAY_NAMES,
  type MuscleSlug,
  type SystemExerciseData,
} from '../shared/exercises';
import { toDisplayWeight, roundDisplayWeight, joinFacts } from '../utils';
import { BLOCK_GAP, PAGE_GUTTER, ROW_GAP, PRESS_DIP, theme } from '../constants';

type Modality = NonNullable<SystemExerciseData['modality']>;

/** The zone's whole word — the chips and the section heads print it.
 *  The ZONES table carries caps furniture and short codes (BB, DB);
 *  the screen speaks in words. The floor zone is the bodyweight
 *  shelf; the sixth zone in this catalog is cardio (there is no band
 *  zone in the data). */
const ZONE_WORD: Record<Modality, string> = {
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  cable: 'Cable',
  machine: 'Machine',
  floor: 'Bodyweight',
  cardio: 'Cardio',
};

/** Group the catalog by equipment zone, in walk order (shared ZONES).
 *  The section KEY stays the zone table's label (it rides the head's
 *  testID, `library-zone-head-{key}`); the head PRINTS the word. */
function groupedByZone(entries: SystemExerciseData[]) {
  return ZONES.map(({ modality, zone }) => ({
    key: zone,
    category: ZONE_WORD[modality],
    data: entries.filter((e) => (e.modality ?? 'machine') === modality),
  })).filter((s) => s.data.length > 0);
}

const RECENT_SECTION_KEY = '__recent';
const RECENT_SECTION_LABEL = 'Recently logged';

/** Distinct recently-logged catalog entries, recency order (a logged
 *  exercise joins identity by NAME — custom names don't resolve). */
function recentCatalogEntries(
  sessions: Array<{ exercises: Array<{ exerciseName: string }> }> | undefined,
  cap = 5,
): SystemExerciseData[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const session of sessions ?? []) {
    for (const e of session.exercises) {
      if (seen.has(e.exerciseName)) continue;
      seen.add(e.exerciseName);
      names.push(e.exerciseName);
      if (names.length >= cap) break;
    }
    if (names.length >= cap) break;
  }
  return names
    .map((n) => SYSTEM_EXERCISES.find((x) => x.name === n))
    .filter((x): x is SystemExerciseData => Boolean(x));
}

export default function ExerciseDatabaseScreen() {
  const { colors } = useAppTheme();
  const { showToast } = useToast();
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  const addExerciseToDraft = useWorkoutStore((s) => s.addExerciseToDraft);
  const [customName, setCustomName] = useState('');
  const [adderOpen, setAdderOpen] = useState(false);
  const [searchArmed, setSearchArmed] = useState(false);
  const filter = useExerciseStore((s) => s.filter);
  const setFilter = useExerciseStore((s) => s.setFilter);
  const resetFilters = useExerciseStore((s) => s.resetFilters);

  const query = useExercises(filter);
  const historyQuery = useSessionHistory();
  const sessions = useMemo(() => historyQuery.data ?? [], [historyQuery.data]);
  // SETUP SEARCH — the query also reaches setup labels from history
  // (e.g. searching "pulley" finds Lat Pulldown logged at "dual pulley").
  // Computed at read from the shared history cache; legacy rows participate
  // through `rowSetupLabel`.
  const setupIndex = useMemo(() => buildSetupSearchIndex(sessions), [sessions]);
  // YOUR NUMBERS — the movement's most recent setup figure (digits only),
  // with its setup label when non-plain and its basis as the unit.
  // Untouched lifts stay clean (no figure at the right).
  const recentNumbers = useMemo(() => deriveMostRecentSetupNumbers(sessions), [sessions]);
  const unit = useWeightUnit();

  // The Recent section only leads the UNFILTERED browse — the moment the
  // user searches or filters, the list answers the query alone.
  const isUnfiltered = !filter.search && !filter.modality;
  const matchedEntries = useMemo(() => {
    let base = query.data ?? [];
    const q = (filter.search ?? '').trim();
    if (q.length > 0) {
      const matchedNames = matchSetupSearchNames(setupIndex, q);
      if (matchedNames.size > 0) {
        const present = new Set(base.map((e) => e.slug));
        const extra = FULL_CATALOG.filter(
          (e) =>
            matchedNames.has(e.name.toLowerCase()) &&
            !present.has(e.slug) &&
            (!filter.modality || (e.modality ?? 'machine') === filter.modality),
        );
        if (extra.length > 0) base = [...base, ...extra];
      }
    }
    return base;
  }, [query.data, setupIndex, filter.search, filter.modality]);

  const sections = useMemo(() => {
    const recent = isUnfiltered ? recentCatalogEntries(sessions.slice(0, 10)) : [];
    const recentSection =
      recent.length > 0
        ? [{ category: RECENT_SECTION_LABEL, data: recent, key: RECENT_SECTION_KEY }]
        : [];
    return [...recentSection, ...groupedByZone(matchedEntries)];
  }, [isUnfiltered, sessions, matchedEntries]);

  useEffect(() => {
    return () => {
      resetFilters();
    };
  }, [resetFilters]);

  const resultCount = matchedEntries.length;
  const searchText = filter.search ?? '';
  const searchActive = searchArmed || searchText.length > 0;
  const firstSectionKey = sections[0]?.key;

  return (
    <BoardShell surface="training" onBack={safeGoBack} noScroll testID="library-body">
      <View style={styles.body}>
        {/* The instrument: the search headline + the zone chips. The
            RAW text rides the store — trimming in onChangeText ate every
            trailing space the instant it was typed (a controlled input
            round-trips), making multi-word searches untypeable.
            Matching trims at use (the `q` above). */}
        <View>
          {/* THE SEARCH IS THE HEADLINE, read as a search: a 22px search
              glyph at the left (muted while empty and unfocused, ink
              otherwise), the placeholder overlaid at the 40 rank in ink
              so the page states its purpose before the first keystroke,
              and the typed query at the row rank in the same slot. One
              hairline under the field thickens to 2px ink while armed. */}
          <View
            style={[
              styles.searchRow,
              {
                borderBottomWidth: searchArmed ? 2 : 1,
                borderBottomColor: searchArmed ? colors.text : colors.border,
                paddingBottom: searchArmed ? 5 : 6,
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
            <View style={styles.searchLine}>
              {searchText.length === 0 ? (
                <Text
                  style={[styles.searchPlaceholder, { color: colors.text }]}
                  pointerEvents="none"
                >
                  Find a lift
                </Text>
              ) : null}
              <TextInput
                value={searchText}
                onChangeText={(text: string) => setFilter({ search: text || undefined })}
                accessibilityLabel="Search exercises"
                style={[
                  styles.searchInput,
                  Platform.OS === 'web' ? styles.searchInputWeb : null,
                  styles.searchFill,
                  { color: colors.text },
                ]}
                autoCorrect={false}
                autoCapitalize="none"
                autoFocus={isSessionActive}
                onFocus={() => setSearchArmed(true)}
                onBlur={() => setSearchArmed(false)}
                testID="exercise-search-field"
                underlineColorAndroid="transparent"
              />
            </View>
          </View>
          {isSessionActive ? (
            <Text style={[styles.addFlowHint, { color: colors.textSecondary }]}>
              Tap a lift to add it to this session.
            </Text>
          ) : null}
          {/* THE ZONE CHIPS — whole words, 32 tall, wrapping. The
              chosen zone is an ink field with paper text; the rest are
              hairline-framed cells on the ground. */}
          <View style={[styles.chips, isSessionActive ? styles.chipsAfterHint : null]}>
            {ZONES.map((z) => {
              const selected = filter.modality === z.modality;
              const word = ZONE_WORD[z.modality];
              return (
                <Pressable
                  key={z.modality}
                  onPress={() =>
                    setFilter({ modality: filter.modality === z.modality ? undefined : z.modality })
                  }
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Filter by ${word}`}
                  hitSlop={{ top: 6, bottom: 6 }}
                  style={({ pressed }) => [
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.text : colors.background,
                      borderColor: selected ? colors.text : colors.border,
                      opacity: pressed ? PRESS_DIP : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: selected ? colors.background : colors.textSecondary },
                    ]}
                  >
                    {word}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {/* The custom adder — one tap open, only while a session
              runs (progressive disclosure; the browse is the page).
              Its input is the kit's rule field; its words are
              sentence case. */}
          {isSessionActive ? (
            adderOpen ? (
              <View style={styles.adder}>
                <MobileInput
                  label=""
                  value={customName}
                  onChangeText={setCustomName}
                  placeholder="Exercise name"
                  autoFocus
                />
                <Pressable
                  onPress={() => {
                    const name = customName.trim();
                    if (name.length < 2) {
                      showToast('error', 'Give the exercise a name (2+ characters).');
                      return;
                    }
                    addExerciseToDraft({ exerciseName: name }, sessions);
                    showToast('success', `Added ${name} to session`);
                    setCustomName('');
                    setAdderOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Add custom exercise to session"
                  style={({ pressed }) => [
                    styles.adderVerb,
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                >
                  <Text style={[styles.adderVerbText, { color: colors.text }]}>
                    Add to session
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                onPress={() => setAdderOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Add a custom exercise"
                style={({ pressed }) => [
                  styles.adderToggle,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
              >
                <Text style={[styles.adderToggleText, { color: colors.text }]}>
                  + Add a custom lift
                </Text>
              </Pressable>
            )
          ) : null}
        </View>

        {/* The catalog — the gym's floor plan. The read is local and
            synchronous (the TS catalog is the sole display source), so
            a zero count is always a TRUE miss — the empty state never
            impersonates a load. It says it once: the kit's empty
            state, the miss in one line, the query echoed in one
            sentence. */}
        {resultCount === 0 ? (
          <EmptyState
            compact
            title="No lift matches."
            message={
              filter.search
                ? `Nothing in the library matches “${filter.search}”.`
                : `Nothing in the library sits in the ${
                    ZONE_WORD[
                      ZONES.find((z) => z.modality === filter.modality)?.modality ?? 'machine'
                    ]
                  } zone.`
            }
            testID="exercise-database-empty"
          />
        ) : (
          <SectionList
            // flex:1 — the list is the screen's remaining height. Without
            // it the section content contributes to the body column's
            // layout and RN-web's default flex-shrink collapses the chip
            // row above it to a sliver.
            style={[{ flex: 1 }, styles.listGap]}
            sections={sections}
            keyExtractor={(e) => e.slug}
            initialNumToRender={12}
            maxToRenderPerBatch={10}
            windowSize={3}
            renderItem={({ item }) => {
              const recent = recentNumbers.get(item.name.toLowerCase());
              const hasWeight = recent != null && recent.weightKg > 0;
              const figure = hasWeight
                ? String(roundDisplayWeight(toDisplayWeight(recent.weightKg, unit)))
                : null;
              // The unit rides the figure; a per-side load says so.
              const unitCaption =
                recent?.loadBasis === 'per-side' ? `${unit} per side` : unit;
              const muscles = item.primaryMuscles
                .map((m) => MUSCLE_DISPLAY_NAMES[m as MuscleSlug])
                .filter(Boolean)
                .join(', ');
              const word = ZONE_WORD[item.modality ?? 'machine'];
              // ONE META LINE: the muscles · the equipment in plain
              // words · the setup when the lift has one.
              const meta = joinFacts([muscles, word, hasWeight ? recent.setupLabel : null]);
              return (
                <Pressable
                  onPress={() => navigateToExerciseDetail(item.slug)}
                  accessibilityRole="button"
                  accessibilityLabel={
                    meta ? `${item.name} — ${meta}` : item.name
                  }
                  style={({ pressed }) => [
                    styles.row,
                    { borderBottomColor: colors.border },
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                >
                  <View style={styles.rowText}>
                    <Text style={[styles.rowName, { color: colors.text }]}>
                      {item.name}
                    </Text>
                    {meta ? (
                      <Text
                        style={[styles.rowMeta, { color: colors.textSecondary }]}
                        testID={hasWeight ? `library-number-caption-${item.slug}` : undefined}
                      >
                        {meta}
                      </Text>
                    ) : null}
                  </View>
                  {figure != null ? (
                    <View style={styles.rowFigure}>
                      <Text style={[styles.figure, { color: colors.text }]}>{figure}</Text>
                      <Text style={[styles.figureUnit, { color: colors.textMuted }]}>
                        {unitCaption}
                      </Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            }}
            renderSectionHeader={({ section }) => {
              // THE SECTION HEAD — a label in caps, muted, closed by a
              // rule: 2px ink under the first head on the page (the
              // section's opening rule), a hairline under the rest.
              const isFirst = section.key === firstSectionKey;
              return (
                <View
                  style={[styles.sectionHeader, { backgroundColor: colors.background }]}
                  testID={`library-zone-head-${section.key}`}
                >
                  <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
                    {section.category}
                  </Text>
                  <View
                    style={[
                      styles.sectionRule,
                      isFirst ? styles.sectionRuleFirst : null,
                      { backgroundColor: isFirst ? colors.text : colors.border },
                    ]}
                  />
                </View>
              );
            }}
            ListFooterComponent={
              /* THE HONEST END LINE — the list ends on a word, never
                 on a cut row. The unfiltered browse ends the library; a
                 search or a zone filter ends its own results. */
              <Text style={[styles.endLine, { color: colors.textMuted }]}>
                {joinFacts([
                  isUnfiltered ? 'End of the library' : 'End of the results',
                  `${resultCount} ${resultCount === 1 ? 'lift' : 'lifts'}`,
                ])}
              </Text>
            }
            stickySectionHeadersEnabled
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          />
        )}
      </View>
    </BoardShell>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    paddingHorizontal: PAGE_GUTTER,
    paddingTop: 4,
  },
  // THE SEARCH HEADLINE — the rule field at headline rank: a 22px
  // search glyph beside a fixed 48 line, over one rule (1px hairline,
  // 2px ink while armed). Nothing moves on focus or first keystroke.
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
  },
  searchGlyph: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchLine: {
    flex: 1,
    height: 48,
    justifyContent: 'center',
    position: 'relative',
  },
  searchFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  searchPlaceholder: {
    ...theme.typography.mobileHero,
    position: 'absolute',
    left: 0,
    right: 0,
  },
  searchInput: {
    ...theme.typography.mobileItemTitle,
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    opacity: 1,
    outlineWidth: 0,
  },
  // WebKit/Chromium UA focus ring uses `outline-style: auto` and ignores
  // `outline-width: 0` alone; kill the style explicitly on web while
  // keeping the field's own 2px ink bottom rule as the focus indicator.
  searchInputWeb: {
    outlineStyle: 'none',
  } as unknown as TextStyle,
  addFlowHint: {
    ...theme.typography.mobileMeta,
    marginTop: 8,
  },
  // THE ZONE CHIPS — 32 tall, wrapping onto a second row rather than
  // scrolling; 8 between chips.
  chips: {
    marginTop: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 8,
    rowGap: 8,
  },
  chipsAfterHint: {
    marginTop: 4,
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
  // The air law between the instrument block and the catalog.
  listGap: {
    marginTop: BLOCK_GAP,
  },
  listContent: { paddingBottom: 0 },
  // THE SECTION HEAD — a page-colored sticky band (zIndex keeps the
  // pinned head above the rows painting over it; the label in caps,
  // muted, closed by its rule).
  sectionHeader: {
    paddingTop: 8,
    paddingBottom: 0,
    zIndex: 10,
  },
  sectionLabel: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  sectionRule: {
    height: 1,
  },
  sectionRuleFirst: {
    height: 2,
  },
  // THE ROW — 56 tall under a hairline: the name wraps at the left,
  // the meta line sits under it, the figure and its unit share one
  // line at the right and never yield space.
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  rowText: {
    flex: 1,
  },
  rowName: {
    ...theme.typography.mobileItemTitle,
  },
  rowMeta: {
    ...theme.typography.mobileMeta,
  },
  rowFigure: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
    flexGrow: 0,
    flexShrink: 0,
  },
  figure: {
    ...theme.typography.mobileFigure,
  },
  figureUnit: {
    ...theme.typography.mobileLedger,
  },
  // THE END LINE — the label style, 16 above and 24 below.
  endLine: {
    ...theme.typography.mobileEyebrow,
    marginTop: 16,
    marginBottom: 24,
  },
  adder: {
    marginTop: ROW_GAP,
    gap: 8,
  },
  adderToggle: {
    minHeight: 44,
    justifyContent: 'center',
  },
  adderToggleText: {
    ...theme.typography.mobileBody,
  },
  adderVerb: {
    minHeight: 44,
    justifyContent: 'center',
  },
  adderVerbText: {
    // The verb is the heaviest ink on its row — sentence case.
    ...theme.typography.mobileItemTitle,
    fontWeight: '700',
  },
});
