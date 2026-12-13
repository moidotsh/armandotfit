// components/composed/WeekLine.tsx
//
// THE WEEK LINE — Home's weekly consistency chart under THE TIMETABLE:
// seven columns, Sunday-first, 44 tall. Each logged session on a day is
// one vertical bar (12×22, ink; today's bars wear colors.brand); a day
// without a session shows a 2px hairline tick (colors.border) at the
// bars' foot. Under each column sits the weekday's first letter in the
// label style (today in colors.text, others in colors.textMuted).
// Computed at read from the shared activity log; one tap opens Analytics.

import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../../context';
import { theme, PRESS_DIP } from '../../constants';

/** Local calendar key ('YYYY-MM-DD') — a session counts for its day. */
function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const RAIL = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MAX_BARS_PER_DAY = 4;

/** One column of the week line (the derivation is pure for tests). */
export interface WeekDay {
  /** Local calendar key ('YYYY-MM-DD'). */
  key: string;
  isToday: boolean;
  /** After today — prints no bars. */
  future: boolean;
  count: number;
}

/**
 * The current week as seven columns, Sunday-first (the analytics
 * grid's column grammar). Pure: `now` is a parameter so tests pin
 * the calendar.
 */
export function buildWeekLineDays(
  sessions: ReadonlyArray<{ startedAt: string }>,
  now: Date = new Date(),
): WeekDay[] {
  const todayKey = localDayKey(now);
  const counts = new Map<string, number>();
  for (const s of sessions) {
    const key = localDayKey(new Date(s.startedAt));
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const sunday = new Date(now);
  sunday.setDate(sunday.getDate() - sunday.getDay());
  sunday.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + i);
    const key = localDayKey(d);
    return {
      key,
      isToday: key === todayKey,
      // The future prints nothing — only the past may state a fact.
      future: key !== todayKey && d.getTime() > now.getTime(),
      count: counts.get(key) ?? 0,
    };
  });
}

export interface WeekLineProps {
  /** Session headers (startedAt only) — the shared activity log. */
  sessions: ReadonlyArray<{ startedAt: string }>;
  /** One tap opens analytics (THE LEDGER). */
  onPress: () => void;
  /** The calendar's anchor — a seam for deterministic tests. */
  now?: Date;
  testID?: string;
}

export function WeekLine({ sessions, onPress, now, testID }: WeekLineProps) {
  const { colors } = useAppTheme();

  const days = useMemo(() => buildWeekLineDays(sessions, now), [sessions, now]);

  const doneSoFar = days.filter((d) => !d.future).reduce((n, d) => n + d.count, 0);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`This week so far: ${doneSoFar} session${doneSoFar === 1 ? '' : 's'}. Open analytics.`}
      testID={testID}
      style={({ pressed }) => [styles.hold, pressed ? { opacity: PRESS_DIP } : null]}
    >
      <View style={styles.columns}>
        {days.map((d, i) => {
          const barCount = d.future ? 0 : Math.min(d.count, MAX_BARS_PER_DAY);
          const barColor = d.isToday ? colors.brand : colors.text;
          return (
            <View
              key={d.key}
              testID={testID ? `${testID}-day-${d.key}` : undefined}
              style={styles.column}
            >
              <View style={styles.barsArea}>
                {barCount > 0 ? (
                  Array.from({ length: barCount }, (_, barIdx) => (
                    <View
                      key={`${d.key}-bar-${barIdx}`}
                      testID={testID ? `${testID}-bar-${d.key}-${barIdx}` : undefined}
                      style={[styles.bar, { backgroundColor: barColor }]}
                    />
                  ))
                ) : (
                  <View
                    testID={testID ? `${testID}-tick-${d.key}` : undefined}
                    style={[styles.tick, { backgroundColor: colors.border }]}
                  />
                )}
              </View>
              <Text
                style={[
                  styles.dayLetter,
                  { color: d.isToday ? colors.text : colors.textMuted },
                ]}
              >
                {RAIL[i]}
              </Text>
            </View>
          );
        })}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hold: {
    height: 44,
  },
  columns: {
    flexDirection: 'row',
    height: 44,
  },
  column: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  barsArea: {
    height: 22,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 2,
  },
  bar: {
    width: 12,
    height: 22,
  },
  tick: {
    width: 12,
    height: 2,
  },
  dayLetter: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
});

export default WeekLine;
