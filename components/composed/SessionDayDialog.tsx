// components/composed/SessionDayDialog.tsx
// After-midnight session-day dialog (00:00 to 04:59 local time).
// Asks whether a late-night session counts for yesterday evening or today
// morning. No default is preselected: tapping either full-width ruled row
// commits the choice; dismissing any other way starts nothing.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MobileDialog } from '../MobilePremium';
import { useAppTheme } from '../../context';
import { PRESS_DIP, theme } from '../../constants';
import { formatLongDate, formatWeekday, yesterdayEveningDate } from '../../utils';

export type SessionDayChoice = 'yesterday' | 'today';

export interface SessionDayOption {
  choice: SessionDayChoice;
  title: string;
  subtitle: string;
  testID: string;
}

export interface SessionDayDialogProps {
  visible: boolean;
  now: Date;
  onSelect: (choice: SessionDayChoice) => void;
  onOpenChange: (open: boolean) => void;
  testID?: string;
}

export const SESSION_DAY_DIALOG_TITLE = 'Which day is this session for?';

export function buildSessionDayOptions(now: Date): [SessionDayOption, SessionDayOption] {
  const yesterday = yesterdayEveningDate(now);
  const yesterdayWeekday = formatWeekday(yesterday);
  const todayWeekday = formatWeekday(now);
  return [
    {
      choice: 'yesterday',
      title: `Yesterday, ${formatLongDate(yesterday)}`,
      subtitle: `Counts as ${yesterdayWeekday}'s evening session.`,
      testID: 'session-day-yesterday',
    },
    {
      choice: 'today',
      title: `Today, ${formatLongDate(now)}`,
      subtitle: `Counts as ${todayWeekday}'s morning session.`,
      testID: 'session-day-today',
    },
  ];
}

export function SessionDayDialog({
  visible,
  now,
  onSelect,
  onOpenChange,
  testID = 'session-day-dialog',
}: SessionDayDialogProps) {
  const { colors } = useAppTheme();
  const options = buildSessionDayOptions(now);

  return (
    <MobileDialog
      visible={visible}
      onOpenChange={onOpenChange}
      title={SESSION_DAY_DIALOG_TITLE}
      testID={testID}
    >
      <View style={styles.list}>
        {options.map((option, index) => (
          <Pressable
            key={option.choice}
            onPress={() => onSelect(option.choice)}
            accessibilityRole="button"
            accessibilityLabel={`${option.title}. ${option.subtitle}`}
            testID={option.testID}
            style={({ pressed }) => [
              styles.row,
              { borderColor: colors.border },
              index === 0 ? styles.firstRow : null,
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
          >
            <Text style={[styles.rowTitle, { color: colors.text }]}>
              {option.title}
            </Text>
            <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]}>
              {option.subtitle}
            </Text>
          </Pressable>
        ))}
      </View>
    </MobileDialog>
  );
}

const styles = StyleSheet.create({
  list: {
    width: '100%',
  },
  firstRow: {
    borderTopWidth: 1,
  },
  row: {
    width: '100%',
    minHeight: 56,
    justifyContent: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  rowTitle: {
    ...theme.typography.mobileItemTitle,
  },
  rowSubtitle: {
    ...theme.typography.mobileMeta,
    marginTop: 2,
  },
});

export default SessionDayDialog;
