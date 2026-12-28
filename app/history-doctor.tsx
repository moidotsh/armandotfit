// app/history-doctor.tsx
// THE HISTORY DOCTOR - the list (owner, 2026-12-28): the exercises with
// doubled or halved sessions first (the red dot, N of M sessions), then
// every exercise with a history behind a search; a row opens the
// exercise's Doctor screen. Reached from Settings (Your setups) and from
// Progress. The candidates are scanHistory over the shared history query
// (services/historyDoctor.ts); nothing is computed or written here. The
// guest gate is SettingsBoardShell's: the page reads history.

import React, { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronRight } from '@tamagui/lucide-icons-2';
import { MobileInput } from '../components/MobilePremium';
import { SettingsBoardShell, SettingsSectionLabel, settingsStyles } from '../components/composed';
import { PRESS_DIP } from '../constants';
import { useAppTheme } from '../context';
import { useSessionHistory } from '../hooks';
import { navigateToHistoryDoctorExercise } from '../navigation';
import { scanHistory, type Candidate } from '../services';

/** One ruled row: the exercise name, its note in the muted ink, the
 *  chevron; a suspect row carries the red dot at the left. The name
 *  wraps (a name is never cut off). */
function DoctorRow({ candidate, suspect }: { candidate: Candidate; suspect: boolean }) {
  const { colors } = useAppTheme();
  const { series } = candidate;
  const note = suspect
    ? `${candidate.suspectCount} of ${series.points.length} sessions`
    : `${series.points.length} sessions`;
  return (
    <Pressable
      onPress={() => navigateToHistoryDoctorExercise(series.exerciseName, series.setupLabel ?? '')}
      accessibilityRole="button"
      accessibilityLabel={`${series.exerciseName}, ${note}`}
      testID={`history-doctor-${suspect ? 'suspect' : 'row'}-${series.key}`}
      style={({ pressed }) => [
        settingsStyles.ruledRow,
        { borderBottomColor: colors.border },
        pressed ? { opacity: PRESS_DIP } : null,
      ]}
    >
      {suspect ? (
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brand }} />
      ) : null}
      <Text style={[settingsStyles.rowTitle, { color: colors.text }]}>{series.exerciseName}</Text>
      <Text
        style={[settingsStyles.rowValue, { color: colors.textMuted }]}
        numberOfLines={1}
      >
        {note}
      </Text>
      <ChevronRight size={20} color={colors.textMuted} />
    </Pressable>
  );
}

export default function HistoryDoctorScreen() {
  const { colors } = useAppTheme();
  const historyQuery = useSessionHistory();
  const [search, setSearch] = useState('');
  const history = historyQuery.data;
  const candidates = useMemo(() => scanHistory(history ?? []), [history]);
  const suspects = candidates.filter((c) => c.suspectCount > 0);
  const needle = search.trim().toLowerCase();
  const rest = candidates.filter(
    (c) => c.suspectCount === 0 && c.series.exerciseName.toLowerCase().includes(needle),
  );
  const note = [settingsStyles.note, { color: colors.textSecondary }];

  return (
    <SettingsBoardShell title="History doctor" testID="history-doctor-scroll">
      <Text style={note}>
        Sessions that doubled or halved against the one before, by exercise. Tick what to fix;
        the Doctor proposes the direction.
      </Text>
      {/* Nothing while the read is in flight (loading asserts nothing);
          no sessions is the one note. */}
      {!historyQuery.isSuccess ? null : !history || history.length === 0 ? (
        <Text style={[note, settingsStyles.noteSpaced]}>No sessions yet.</Text>
      ) : (
        <>
          {suspects.length > 0 ? (
            <View style={settingsStyles.block} testID="history-doctor-suspects">
              <SettingsSectionLabel>{`${suspects.length} to look at`}</SettingsSectionLabel>
              {suspects.map((candidate) => (
                <DoctorRow key={candidate.series.key} candidate={candidate} suspect />
              ))}
            </View>
          ) : null}
          <View style={settingsStyles.block} testID="history-doctor-all">
            <SettingsSectionLabel>Everything with a history</SettingsSectionLabel>
            <MobileInput
              label=""
              value={search}
              onChangeText={setSearch}
              placeholder="Search exercises"
              testID="history-doctor-search"
              style={[settingsStyles.bareField, { marginBottom: 8 }]}
            />
            {needle !== '' && rest.length === 0 ? (
              <Text style={note}>Nothing matches.</Text>
            ) : (
              rest.map((candidate) => (
                <DoctorRow key={candidate.series.key} candidate={candidate} suspect={false} />
              ))
            )}
          </View>
        </>
      )}
    </SettingsBoardShell>
  );
}
