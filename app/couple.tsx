// app/couple.tsx
//
// THE COUPLES PAGE — THE TIMETABLE's side-by-side view of both
// editions so two lifters sharing a rotation can see where they meet
// (the shared positions, marked by an 8×8 brand-red square at the
// row's right) and where each runs their own lift. Toggles between
// Two-a-day and One-a-day via the kit's ruled SegmentedControl (red
// selection fill). Each day opens with a 40/700 hero heading and a
// secondary-ink shared count, Morning and Evening window labels for
// two-a-day, Male and Female label-style column heads over a 2px ink
// rule, and 56px hairline-ruled rows (wrapping mobileItemTitle names
// over mobileFigure prescriptions). Followed by partner recent
// sessions (when linked) and The Work muscle balance comparison.

import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { ChevronRight } from '@tamagui/lucide-icons-2';
import { SegmentedControl } from '../components/MobilePremium';
import { BoardShell } from '../components/composed';
import { useAppTheme } from '../context';
import { useHydrated, usePartnerSession } from '../hooks';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/react-query';
import { getPartner, getPartnerRecentSessions } from '../utils/supabase/repositories';
import { useWorkoutStore } from '../stores';
import { BLOCK_GAP, HALO, PAGE_GUTTER, PRESS_DIP, ROW_GAP, theme } from '../constants';
import { joinFacts } from '../utils';
import {
  TWO_A_DAY_SPLITS,
  FEMALE_TWO_A_DAY_SPLITS,
  ONE_A_DAY_SPLITS,
  FEMALE_ONE_A_DAY_SPLITS,
  SYSTEM_EXERCISES_BY_SLUG,
  MUSCLE_DISPLAY_NAMES,
} from '../shared/exercises';
import {
  navigateToExerciseDetail,
  navigateToSplitSelection,
  navigateToWorkoutDetail,
  safeGoBack,
} from '../navigation';

type Mode = 'twoADay' | 'oneADay';

// TRAIN TOGETHER (P3, the way in): the same row as Home's, the same
// words (app/index.tsx owns the shape; this is its twin at the top of
// the live section).
const TRAIN_TOGETHER_TEXT = 'Train together';
const TRAIN_TOGETHER_FALLBACK_NAME = 'Partner';
const trainTogetherCaption = (name: string): string =>
  `${name}'s session is running.`;
const trainTogetherLabel = (name: string): string =>
  `${trainTogetherCaption(name)} ${TRAIN_TOGETHER_TEXT}`;

const isMode = (v: string | undefined): v is Mode =>
  v === 'twoADay' || v === 'oneADay';

const displayName = (slug: string): string =>
  SYSTEM_EXERCISES_BY_SLUG[slug]?.name ?? slug;

const rxLabel = (sets: [number, number], reps: [number, number]): string => {
  const s = sets[0] === sets[1] ? `${sets[0]}` : `${sets[0]}–${sets[1]}`;
  const r = reps[0] === reps[1] ? `${reps[0]}` : `${reps[0]}–${reps[1]}`;
  return `${s} × ${r}`;
};

/** Primary set-credits per muscle — THE WORK's math, compact. */
const muscleShare = (
  slots: { exercise: string; sets: [number, number] }[],
): { muscle: string; pct: number }[] => {
  const tally = new Map<string, number>();
  let total = 0;
  for (const slot of slots) {
    const e = SYSTEM_EXERCISES_BY_SLUG[slot.exercise];
    if (!e) continue;
    const sets = slot.sets[1] > 0 ? slot.sets[1] : slot.sets[0];
    for (const m of e.primaryMuscles) {
      tally.set(m, (tally.get(m) ?? 0) + sets);
      total += sets;
    }
  }
  return [...tally.entries()]
    .map(([muscle, sets]) => ({ muscle, pct: Math.round((sets / total) * 100) }))
    .sort((a, b) => b.pct - a.pct);
};

/** Shared-position count for a day across both windows. */
const countShared = (
  maleSlots: { exercise: string }[],
  femaleSlots: { exercise: string }[],
): number =>
  maleSlots.filter((m, i) => femaleSlots[i]?.exercise === m.exercise).length;

const MODE_SEGMENTS = [
  {
    value: 'twoADay' as const,
    label: joinFacts(['Two-a-day', '64 lifts']),
    accessibilityLabel: 'Two a day',
  },
  {
    value: 'oneADay' as const,
    label: joinFacts(['One-a-day', '28 lifts']),
    accessibilityLabel: 'One a day',
  },
] as const;

export default function CoupleScreen() {
  const { colors } = useAppTheme();
  const hydrated = useHydrated();
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<Mode>(() =>
    hydrated && isMode(params.mode) ? params.mode : 'twoADay',
  );
  useEffect(() => {
    if (hydrated && isMode(params.mode)) {
      setMode(params.mode);
    }
  }, [hydrated, params.mode]);
  const [sortBy, setSortBy] = useState<'male' | 'female'>('male');

  // THE LIVE SECTION — partner data (only when connected + signed in).
  const partnerQuery = useQuery({
    queryKey: queryKeys.partner.current(),
    queryFn: async () => {
      const r = await getPartner();
      if (!r.success) throw r.error;
      return r.data;
    },
  });
  const partnerSessionsQuery = useQuery({
    queryKey: queryKeys.partner.sessions(),
    queryFn: async () => {
      const r = await getPartnerRecentSessions(5);
      if (!r.success) throw r.error;
      return r.data;
    },
    enabled: partnerQuery.data != null,
  });

  // THE WAY IN (train together, P3): the partner's context, the same
  // rule as Home's row - the partner's session runs and the lifter's own
  // session (open or not) has none attached. Without a linked partner
  // the context is empty and nothing renders.
  const partner = usePartnerSession();
  const activeDraft = useWorkoutStore((s) => s.draft);
  const isSessionActive = useWorkoutStore((s) => s.isSessionActive);
  const attachPartnerSession = useWorkoutStore((s) => s.attachPartnerSession);
  const partnerName = partner.name ?? TRAIN_TOGETHER_FALLBACK_NAME;
  const showTrainTogether =
    partner.running &&
    partner.session != null &&
    activeDraft?.partnerSessionId == null;
  const handleTrainTogether = () => {
    const partnerSessionId = partner.session?.id;
    if (!partnerSessionId) return;
    attachPartnerSession(partnerSessionId);
    if (isSessionActive) navigateToWorkoutDetail();
    else navigateToSplitSelection();
  };

  const days = useMemo(() => {
    if (mode === 'oneADay') {
      return ONE_A_DAY_SPLITS.map((m, i) => ({
        day: m.day,
        title: m.title,
        male: m.session,
        female: FEMALE_ONE_A_DAY_SPLITS[i]?.session ?? [],
      }));
    }
    return TWO_A_DAY_SPLITS.map((m, i) => ({
      day: m.day,
      title: m.title,
      male: m.am,
      female: FEMALE_TWO_A_DAY_SPLITS[i]?.am ?? [],
      window: 'AM' as const,
      malePm: m.pm,
      femalePm: FEMALE_TWO_A_DAY_SPLITS[i]?.pm ?? [],
    }));
  }, [mode]);

  // THE SHARED COUNT — the page's headline number.
  const sharedStats = useMemo(() => {
    if (mode === 'oneADay') {
      let shared = 0;
      let total = 0;
      for (let i = 0; i < ONE_A_DAY_SPLITS.length; i++) {
        const m = ONE_A_DAY_SPLITS[i].session;
        const f = FEMALE_ONE_A_DAY_SPLITS[i]?.session ?? [];
        shared += countShared(m, f);
        total += Math.max(m.length, f.length);
      }
      return { shared, total, pct: Math.round((shared / total) * 100) };
    }
    let shared = 0;
    for (let i = 0; i < TWO_A_DAY_SPLITS.length; i++) {
      const m = TWO_A_DAY_SPLITS[i];
      const f = FEMALE_TWO_A_DAY_SPLITS[i];
      shared +=
        countShared(m.am, f.am ?? []) + countShared(m.pm, f.pm ?? []);
    }
    return { shared, total: 32, pct: Math.round((shared / 32) * 100) };
  }, [mode]);

  const styles = useMemo(
    () =>
      StyleSheet.create({
        statement: {
          ...theme.typography.mobileHero,
          textWrap: 'balance',
          color: colors.text,
          marginTop: ROW_GAP,
        } as unknown as TextStyle,
        fact: {
          ...theme.typography.mobileMeta,
          color: colors.textSecondary,
          marginTop: 8,
          marginBottom: 20,
        },
        modeRow: {
          marginBottom: 8,
        },
        segment: {
          height: 48,
        },
        dayBlock: {
          marginTop: BLOCK_GAP,
        },
        dayHead: {
          ...theme.typography.mobileHero,
          textWrap: 'balance',
          color: colors.text,
        } as unknown as TextStyle,
        dayFact: {
          ...theme.typography.mobileMeta,
          color: colors.textSecondary,
          marginTop: 6,
          marginBottom: 12,
        },
        windowLabel: {
          ...theme.typography.mobileEyebrow,
          textTransform: 'uppercase',
          color: colors.textMuted,
          marginTop: 12,
          marginBottom: 4,
        },
        windowLabelNotFirst: {
          marginTop: 20,
        },
        headerRow: {
          flexDirection: 'row',
          paddingVertical: 6,
          borderBottomWidth: 2,
          borderBottomColor: colors.text,
        },
        headerCell: {
          ...theme.typography.mobileEyebrow,
          textTransform: 'uppercase',
          flex: 1,
          color: colors.text,
        },
        headerCellLeft: {
          paddingRight: 8,
        },
        workHeaderRow: {
          flexDirection: 'row',
          alignItems: 'center',
          borderBottomWidth: 2,
          borderBottomColor: colors.text,
        },
        workHeaderGutter: { width: 96 },
        workHeadButton: {
          flex: 1,
          minHeight: 44,
          justifyContent: 'center',
        },
        workHeadLabel: {
          ...theme.typography.mobileEyebrow,
          textTransform: 'uppercase',
        },
        row: {
          position: 'relative',
          flexDirection: 'row',
          minHeight: 56,
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          alignItems: 'center',
        },
        cell: {
          flex: 1,
          minWidth: 0,
          minHeight: 44,
          justifyContent: 'center',
          paddingRight: 8,
        },
        cellRight: {
          paddingRight: 16,
        },
        exerciseName: {
          ...theme.typography.mobileItemTitle,
          color: colors.text,
        },
        rx: {
          ...theme.typography.mobileFigure,
          color: colors.textSecondary,
          marginTop: 2,
        },
        // THE WAY IN (train together, P3): the row's caption, the index
        // row's right-aligned figure slot, wrapping so no name is cut.
        trainTogetherCaption: {
          ...theme.typography.mobileFigure,
          flex: 1,
          textAlign: 'right',
          color: colors.textSecondary,
          marginLeft: 12,
        },
        sharedMark: {
          position: 'absolute',
          right: 0,
          top: '50%',
          marginTop: -4,
          width: 8,
          height: 8,
          backgroundColor: colors.brand,
        },
        // THE WORK — muscle share bars, side by side
        workBarRow: {
          flexDirection: 'row',
          alignItems: 'center',
          minHeight: 32,
          paddingVertical: 6,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        },
        workBarLabel: {
          ...theme.typography.mobileMeta,
          width: 96,
          paddingRight: 8,
          flexShrink: 0,
          color: colors.textSecondary,
        },
        workCol: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
        },
        workColGap: { width: 12 },
        workBarTrack: {
          flex: 1,
          height: 8,
          backgroundColor: colors.mobilePremium.railTrack,
        },
        workBarFill: { height: 8 },
        workBarPct: {
          ...theme.typography.mobileMeta,
          minWidth: 36,
          marginLeft: 6,
          textAlign: 'right',
          flexShrink: 0,
          color: colors.textMuted,
        },
      }),
    [colors],
  );

  const renderRow = (
    maleEx: string | undefined,
    maleRx: [number, number] | undefined,
    maleReps: [number, number] | undefined,
    femaleEx: string | undefined,
    femaleRx: [number, number] | undefined,
    femaleReps: [number, number] | undefined,
    key: string,
  ) => {
    const shared = maleEx === femaleEx && maleEx !== undefined;
    const maleSlug = maleEx;
    const femaleSlug = femaleEx;
    return (
      <View key={key} style={styles.row}>
        <Pressable
          style={({ pressed }) => [
            styles.cell,
            pressed ? { opacity: PRESS_DIP } : null,
          ]}
          onPress={maleSlug ? () => navigateToExerciseDetail(maleSlug) : undefined}
          accessibilityRole={maleSlug ? 'button' : undefined}
          accessibilityLabel={maleSlug ? `${displayName(maleSlug)} — view details` : undefined}
        >
          {maleSlug ? (
            <>
              <Text style={styles.exerciseName}>
                {displayName(maleSlug)}
              </Text>
              {maleRx && maleReps ? (
                <Text style={styles.rx} numberOfLines={1}>
                  {rxLabel(maleRx, maleReps)}
                </Text>
              ) : null}
            </>
          ) : null}
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.cell,
            styles.cellRight,
            pressed ? { opacity: PRESS_DIP } : null,
          ]}
          onPress={femaleSlug ? () => navigateToExerciseDetail(femaleSlug) : undefined}
          accessibilityRole={femaleSlug ? 'button' : undefined}
          accessibilityLabel={femaleSlug ? `${displayName(femaleSlug)} — view details` : undefined}
        >
          {femaleSlug ? (
            <>
              <Text style={styles.exerciseName}>
                {displayName(femaleSlug)}
              </Text>
              {femaleRx && femaleReps ? (
                <Text style={styles.rx} numberOfLines={1}>
                  {rxLabel(femaleRx, femaleReps)}
                </Text>
              ) : null}
            </>
          ) : null}
        </Pressable>
        {shared ? (
          <View style={styles.sharedMark} testID={`couple-shared-${key}`} />
        ) : null}
      </View>
    );
  };

  return (
    <BoardShell
      onBack={safeGoBack}
      contentContainerStyle={{ paddingHorizontal: PAGE_GUTTER, paddingBottom: HALO * 2 }}
    >
      <>
        <Text style={styles.statement}>Two lifters, one rotation.</Text>
        <Text style={styles.fact}>
          {joinFacts([
            `${sharedStats.shared} of ${sharedStats.total} lifts together`,
            `${sharedStats.pct}%`,
          ])}
        </Text>

        {/* THE MODE TOGGLE — kit's ruled segment: red field on active pick. */}
        <View style={styles.modeRow}>
          <SegmentedControl<Mode>
            variant="selection"
            segments={MODE_SEGMENTS}
            value={mode}
            onChange={setMode}
            accessibilityLabel="Split mode"
            testID="couple-mode"
            style={styles.segment}
          />
        </View>

        {/* THE DAYS */}
        {days.map((day) => {
          if (mode === 'oneADay') {
            const d = day as {
              day: number;
              title: string;
              male: { exercise: string; sets: [number, number]; reps: [number, number] }[];
              female: { exercise: string; sets: [number, number]; reps: [number, number] }[];
            };
            const maxLen = Math.max(d.male.length, d.female.length);
            return (
              <View key={`d${d.day}`} style={styles.dayBlock}>
                <Text style={styles.dayHead}>{d.title}</Text>
                <Text style={styles.dayFact}>
                  {`${countShared(d.male, d.female)} of ${maxLen} together`}
                </Text>
                <View style={styles.headerRow}>
                  <Text style={[styles.headerCell, styles.headerCellLeft]}>
                    Male
                  </Text>
                  <Text style={styles.headerCell}>Female</Text>
                </View>
                {Array.from({ length: maxLen }, (_, i) =>
                  renderRow(
                    d.male[i]?.exercise,
                    d.male[i]?.sets,
                    d.male[i]?.reps,
                    d.female[i]?.exercise,
                    d.female[i]?.sets,
                    d.female[i]?.reps,
                    `d${d.day}-s${i}`,
                  ),
                )}
              </View>
            );
          }

          const d = day as unknown as {
            day: number;
            title: string;
            male: { exercise: string; sets: [number, number]; reps: [number, number] }[];
            female: { exercise: string; sets: [number, number]; reps: [number, number] }[];
            window: 'AM';
            malePm: { exercise: string; sets: [number, number]; reps: [number, number] }[];
            femalePm: { exercise: string; sets: [number, number]; reps: [number, number] }[];
          };
          return (
            <View key={`d${d.day}`} style={styles.dayBlock}>
              <Text style={styles.dayHead}>{d.title}</Text>
              <Text style={styles.dayFact}>
                {`${countShared(d.male, d.female) + countShared(d.malePm, d.femalePm)} of 8 together`}
              </Text>

              <Text style={styles.windowLabel}>Morning</Text>
              <View style={styles.headerRow}>
                <Text style={[styles.headerCell, styles.headerCellLeft]}>
                  Male
                </Text>
                <Text style={styles.headerCell}>Female</Text>
              </View>
              {Array.from({ length: 4 }, (_, i) =>
                renderRow(
                  d.male[i]?.exercise,
                  d.male[i]?.sets,
                  d.male[i]?.reps,
                  d.female[i]?.exercise,
                  d.female[i]?.sets,
                  d.female[i]?.reps,
                  `d${d.day}-am${i}`,
                ),
              )}

              <Text style={[styles.windowLabel, styles.windowLabelNotFirst]}>Evening</Text>
              <View style={styles.headerRow}>
                <Text style={[styles.headerCell, styles.headerCellLeft]}>
                  Male
                </Text>
                <Text style={styles.headerCell}>Female</Text>
              </View>
              {Array.from({ length: 4 }, (_, i) =>
                renderRow(
                  d.malePm[i]?.exercise,
                  d.malePm[i]?.sets,
                  d.malePm[i]?.reps,
                  d.femalePm[i]?.exercise,
                  d.femalePm[i]?.sets,
                  d.femalePm[i]?.reps,
                  `d${d.day}-pm${i}`,
                ),
              )}
            </View>
          );
        })}

        {/* THE LIVE SECTION — the partner's recent sessions (only
            when connected; the static plan above is public). */}
        {partnerQuery.data ? (
          <View style={styles.dayBlock}>
            <Text style={styles.dayHead}>The Training</Text>
            <Text style={styles.dayFact}>
              {joinFacts([
                partnerQuery.data.partnerDisplayName || 'Partner',
                'Recent sessions',
              ])}
            </Text>
            {/* THE WAY IN - the same row as Home's, the first row of the
                live section while the partner's session runs. */}
            {showTrainTogether ? (
              <Pressable
                onPress={handleTrainTogether}
                accessibilityRole="button"
                accessibilityLabel={trainTogetherLabel(partnerName)}
                testID="couple-train-together"
                style={({ pressed }) => [
                  styles.row,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
              >
                <Text style={styles.exerciseName}>{TRAIN_TOGETHER_TEXT}</Text>
                <Text style={styles.trainTogetherCaption}>
                  {trainTogetherCaption(partnerName)}
                </Text>
                <ChevronRight size={20} color={colors.textMuted} />
              </Pressable>
            ) : null}
            {(partnerSessionsQuery.data ?? []).map((sess) => (
              <View key={sess.sessionId} style={styles.row}>
                <View style={styles.cell}>
                  <Text style={styles.exerciseName}>
                    {new Date(sess.startedAt).toLocaleDateString(undefined, {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </Text>
                  <Text style={styles.rx}>
                    {sess.splitDay ? `Day ${sess.splitDay}` : 'Ad-hoc'}
                  </Text>
                </View>
                <View style={styles.cell}>
                  <Text style={styles.exerciseName}>
                    {sess.totalSets} sets
                  </Text>
                  <Text style={styles.rx}>{sess.tonnageKg} kg</Text>
                </View>
              </View>
            ))}
            {(partnerSessionsQuery.data ?? []).length === 0 ? (
              <Text style={styles.dayFact}>No sessions yet</Text>
            ) : null}
          </View>
        ) : null}

        {/* THE WORK — both editions' muscle distribution, side by side */}
        <View style={styles.dayBlock}>
          <Text style={styles.dayHead}>The Work</Text>
          <Text style={styles.dayFact}>Where the volume lands — tap a column to sort.</Text>
          <View style={styles.workHeaderRow}>
            <View style={styles.workHeaderGutter} />
            <Pressable
              style={({ pressed }) => [
                styles.workHeadButton,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              onPress={() => setSortBy('male')}
              accessibilityRole="button"
              accessibilityLabel="Sort by male percentage"
            >
              <Text
                style={[
                  styles.workHeadLabel,
                  sortBy === 'male' ? { color: colors.text } : { color: colors.textMuted },
                ]}
              >
                Male
              </Text>
            </Pressable>
            <View style={styles.workColGap} />
            <Pressable
              style={({ pressed }) => [
                styles.workHeadButton,
                pressed ? { opacity: PRESS_DIP } : null,
              ]}
              onPress={() => setSortBy('female')}
              accessibilityRole="button"
              accessibilityLabel="Sort by female percentage"
            >
              <Text
                style={[
                  styles.workHeadLabel,
                  sortBy === 'female' ? { color: colors.text } : { color: colors.textMuted },
                ]}
              >
                Female
              </Text>
            </Pressable>
          </View>
          {(() => {
            const maleSlots =
              mode === 'oneADay'
                ? ONE_A_DAY_SPLITS.flatMap((d) => d.session)
                : TWO_A_DAY_SPLITS.flatMap((d) => [...d.am, ...d.pm]);
            const femaleSlots =
              mode === 'oneADay'
                ? FEMALE_ONE_A_DAY_SPLITS.flatMap((d) => d.session)
                : FEMALE_TWO_A_DAY_SPLITS.flatMap((d) => [...d.am, ...d.pm]);
            const maleShare = muscleShare(maleSlots);
            const femaleShare = muscleShare(femaleSlots);
            const maxPct = Math.max(
              maleShare[0]?.pct ?? 1,
              femaleShare[0]?.pct ?? 1,
            );

            const byMuscle = new Map<string, { male: number; female: number }>();
            for (const s of maleShare) {
              byMuscle.set(s.muscle, { male: s.pct, female: 0 });
            }
            for (const s of femaleShare) {
              const cur = byMuscle.get(s.muscle);
              byMuscle.set(s.muscle, { male: cur?.male ?? 0, female: s.pct });
            }
            const sorted = [...byMuscle.entries()].sort(
              ([, a], [, b]) =>
                (sortBy === 'male' ? b.male - a.male : b.female - a.female) ||
                (sortBy === 'male' ? b.female - a.female : b.male - a.male),
            );

            return sorted.map(([muscle, pcts]) => {
              const label =
                MUSCLE_DISPLAY_NAMES[muscle as keyof typeof MUSCLE_DISPLAY_NAMES] ??
                muscle;
              return (
                <View key={muscle} style={styles.workBarRow}>
                  <Text style={styles.workBarLabel}>
                    {label}
                  </Text>
                  <View style={styles.workCol}>
                    <View style={styles.workBarTrack}>
                      {pcts.male > 0 ? (
                        <View
                          style={[
                            styles.workBarFill,
                            {
                              width: `${(pcts.male / maxPct) * 100}%`,
                              backgroundColor: colors.text,
                            },
                          ]}
                        />
                      ) : null}
                    </View>
                    <Text style={styles.workBarPct} numberOfLines={1}>
                      {pcts.male > 0 ? `${pcts.male}%` : '—'}
                    </Text>
                  </View>
                  <View style={styles.workColGap} />
                  <View style={styles.workCol}>
                    <View style={styles.workBarTrack}>
                      {pcts.female > 0 ? (
                        <View
                          style={[
                            styles.workBarFill,
                            {
                              width: `${(pcts.female / maxPct) * 100}%`,
                              backgroundColor: colors.text,
                            },
                          ]}
                        />
                      ) : null}
                    </View>
                    <Text style={styles.workBarPct} numberOfLines={1}>
                      {pcts.female > 0 ? `${pcts.female}%` : '—'}
                    </Text>
                  </View>
                </View>
              );
            });
          })()}
        </View>
      </>
    </BoardShell>
  );
}
