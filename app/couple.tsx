// app/couple.tsx
//
// THE COUPLES PAGE — both editions side by side, so two people
// training the same rotation can see where they meet (the shared
// positions, marked) and where each runs their own exercise.
// Toggles between the two-a-day (AM/PM) and one-a-day editions
// with the same two-tile grammar as the split selector.

import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { BoardShell } from '../components/composed';
import { useAppTheme } from '../context';
import { useHydrated } from '../hooks';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/react-query';
import { getPartner, getPartnerRecentSessions } from '../utils/supabase/repositories';
import { INTERVAL, ROW_GAP, HALO, BLOCK_GAP, theme, PAGE_GUTTER, PRESS_DIP } from '../constants';
import {
  TWO_A_DAY_SPLITS,
  FEMALE_TWO_A_DAY_SPLITS,
  ONE_A_DAY_SPLITS,
  FEMALE_ONE_A_DAY_SPLITS,
} from '../shared/exercises/splits';
import { SYSTEM_EXERCISES_BY_SLUG, MUSCLE_DISPLAY_NAMES } from '../shared/exercises/data';
import { navigateToExerciseDetail, safeGoBack } from '../navigation';

type Mode = 'twoADay' | 'oneADay';

const isMode = (v: string | undefined): v is Mode =>
  v === 'twoADay' || v === 'oneADay';

const displayName = (slug: string): string =>
  SYSTEM_EXERCISES_BY_SLUG[slug]?.name ?? slug;

const rxLabel = (sets: [number, number], reps: [number, number]): string => {
  const s = sets[0] === sets[1] ? `${sets[0]}` : `${sets[0]}–${sets[1]}`;
  const r = reps[0] === reps[1] ? `${reps[0]}` : `${reps[0]}–${reps[1]}`;
  return `${s}×${r}`;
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
        scroll: { flex: 1 },
        scrollContent: { paddingHorizontal: PAGE_GUTTER, paddingBottom: HALO * 2 },
        statement: {
          ...INTERVAL.statement,
          color: colors.text,
          marginTop: ROW_GAP * 2,
          marginBottom: PAGE_GUTTER,
        } as const,
        whisper: {
          ...INTERVAL.whisper,
          color: colors.textMuted,
          marginBottom: ROW_GAP * 2,
        } as const,
        modeRow: { flexDirection: 'row', marginBottom: PAGE_GUTTER },
        modeTile: {
          flex: 1,
          paddingVertical: ROW_GAP * 2,
          alignItems: 'center' as const,
          borderWidth: 1,
          borderColor: colors.mobilePremium.hairlineBorder,
        },
        modeTileFirst: { marginRight: ROW_GAP * 2 },
        modeTileActive: { backgroundColor: colors.text },
        modeTileLabel: {
          ...INTERVAL.whisper,
          color: colors.text,
        } as const,
        modeTileLabelActive: { color: colors.background },
        dayHead: {
          ...INTERVAL.statement,
          color: colors.text,
          marginTop: BLOCK_GAP,
          marginBottom: ROW_GAP * 2,
        } as const,
        windowWhisper: {
          ...INTERVAL.whisper,
          color: colors.textMuted,
          marginTop: ROW_GAP * 2,
          marginBottom: ROW_GAP / 2,
        } as const,
        headerRow: {
          flexDirection: 'row',
          paddingVertical: ROW_GAP / 2,
          borderBottomWidth: 2,
          borderBottomColor: colors.text,
        },
        headerCell: {
          ...INTERVAL.whisper,
          flex: 1,
          color: colors.text,
        } as const,
        workHeaderRow: {
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: ROW_GAP / 2,
          borderBottomWidth: 2,
          borderBottomColor: colors.text,
        },
        workHeaderGutter: { width: 88 },
        workHeadLabel: {
          ...INTERVAL.whisper,
        } as const,
        row: {
          position: 'relative' as const,
          flexDirection: 'row',
          paddingVertical: ROW_GAP,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.mobilePremium.hairlineBorder,
          alignItems: 'center',
        },
        cell: { flex: 1, paddingRight: ROW_GAP / 2 },
        exerciseName: {
          ...INTERVAL.row,
          color: colors.text,
        } as const,
        rx: {
          ...INTERVAL.figure,
          color: colors.textMuted,
          marginTop: 2,
        } as const,
        sharedMark: {
          position: 'absolute' as const,
          right: ROW_GAP,
          top: '50%' as const,
          marginTop: -4,
          width: 8,
          height: 8,
          backgroundColor: colors.brandText,
        },
        // THE WORK — muscle share bars, side by side
        workBarRow: {
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: ROW_GAP / 2,
        },
        workBarLabel: {
          ...INTERVAL.whisper,
          width: 88,
          color: colors.text,
        } as const,
        workCol: {
          flex: 1,
          flexDirection: 'row',
          alignItems: 'center',
        },
        workColGap: { width: ROW_GAP * 2 },
        workBarTrack: {
          flex: 1,
          height: 8,
          backgroundColor: colors.mobilePremium.hairlineBorder,
        },
        workBarFill: { height: 8 },
        workBarPct: {
          ...INTERVAL.figure,
          width: 40,
          marginLeft: ROW_GAP / 2,
          textAlign: 'right' as const,
          color: colors.textMuted,
        } as const,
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
              <Text style={styles.exerciseName} numberOfLines={2}>
                {displayName(maleSlug)}
              </Text>
              {maleRx && maleReps ? (
                <Text style={styles.rx}>{rxLabel(maleRx, maleReps)}</Text>
              ) : null}
            </>
          ) : null}
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.cell,
            pressed ? { opacity: PRESS_DIP } : null,
          ]}
          onPress={femaleSlug ? () => navigateToExerciseDetail(femaleSlug) : undefined}
          accessibilityRole={femaleSlug ? 'button' : undefined}
          accessibilityLabel={femaleSlug ? `${displayName(femaleSlug)} — view details` : undefined}
        >
          {femaleSlug ? (
            <>
              <Text style={styles.exerciseName} numberOfLines={2}>
                {displayName(femaleSlug)}
              </Text>
              {femaleRx && femaleReps ? (
                <Text style={styles.rx}>{rxLabel(femaleRx, femaleReps)}</Text>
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
        <Text style={styles.whisper}>
          {sharedStats.shared} of {sharedStats.total} lifts together ·{' '}
          {sharedStats.pct}%
        </Text>

        {/* THE MODE TOGGLE — two-a-day vs one-a-day */}
        <View style={styles.modeRow}>
          {(['twoADay', 'oneADay'] as const).map((m) => {
            const isActive = mode === m;
            return (
              <Pressable
                key={m}
                onPress={() => setMode(m)}
                accessibilityRole="radio"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={m === 'twoADay' ? 'Two a day' : 'One a day'}
                style={({ pressed }) => [
                  styles.modeTile,
                  isActive ? styles.modeTileActive : null,
                  m === 'twoADay' ? styles.modeTileFirst : null,
                  pressed ? { opacity: PRESS_DIP } : null,
                ]}
                testID={`couple-mode-${m}`}
              >
                <Text
                  style={[
                    styles.modeTileLabel,
                    isActive ? styles.modeTileLabelActive : null,
                  ]}
                >
                  {m === 'twoADay' ? 'AM / PM · 64 LIFTS' : 'ONE A DAY · 28 LIFTS'}
                </Text>
              </Pressable>
            );
          })}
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
              <View key={`d${d.day}`}>
                <Text style={styles.dayHead}>{d.title}</Text>
                <Text style={styles.whisper}>
                  {countShared(d.male, d.female)} of{' '}
                  {Math.max(d.male.length, d.female.length)} together
                </Text>
                <View style={styles.headerRow}>
                  <Text style={[styles.headerCell, { paddingRight: ROW_GAP / 2 }]}>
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
            <View key={`d${d.day}`}>
              <Text style={styles.dayHead}>{d.title}</Text>
              <Text style={styles.whisper}>
                {countShared(d.male, d.female) +
                  countShared(d.malePm, d.femalePm)}{' '}
                of 8 together
              </Text>

              <Text style={styles.windowWhisper}>AM</Text>
              <View style={styles.headerRow}>
                <Text style={[styles.headerCell, { paddingRight: ROW_GAP / 2 }]}>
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

              <Text style={styles.windowWhisper}>PM</Text>
              <View style={styles.headerRow}>
                <Text style={[styles.headerCell, { paddingRight: ROW_GAP / 2 }]}>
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
          <>
            <Text style={styles.dayHead}>The Training</Text>
            <Text style={styles.whisper}>
              {partnerQuery.data.partnerDisplayName || 'Partner'} — recent sessions
            </Text>
            {(partnerSessionsQuery.data ?? []).map((sess) => (
              <View key={sess.sessionId} style={styles.row}>
                <View style={styles.cell}>
                  <Text style={styles.exerciseName} numberOfLines={1}>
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
                  <Text style={styles.exerciseName} numberOfLines={1}>
                    {sess.totalSets} sets
                  </Text>
                  <Text style={styles.rx}>{sess.tonnageKg} kg</Text>
                </View>
              </View>
            ))}
            {(partnerSessionsQuery.data ?? []).length === 0 ? (
              <Text style={styles.whisper}>No sessions yet</Text>
            ) : null}
          </>
        ) : null}

        {/* THE WORK — both editions' muscle distribution, side by side */}
        <Text style={styles.dayHead}>The Work</Text>
        <Text style={styles.whisper}>Where the volume lands — tap a column to sort.</Text>
        <View style={styles.workHeaderRow}>
          <View style={styles.workHeaderGutter} />
          <Pressable
            style={styles.workCol}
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
            style={styles.workCol}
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
                <Text style={styles.workBarLabel} numberOfLines={1}>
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
                  <Text style={styles.workBarPct}>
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
                  <Text style={styles.workBarPct}>
                    {pcts.female > 0 ? `${pcts.female}%` : '—'}
                  </Text>
                </View>
              </View>
            );
          });
        })()}

      </>
    </BoardShell>
  );
}
