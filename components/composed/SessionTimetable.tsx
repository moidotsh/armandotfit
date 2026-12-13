// components/composed/SessionTimetable.tsx
//
// THE SESSION TIMETABLE — one measured grid shared by the Floor's Board and
// the saved Receipt under THE TIMETABLE: stations down (116px column with a
// two-digit index and wrapping name, plus optional setup/basis note lines and
// control), sets across (equal columns >= 58px; 78px floor so three set
// columns fit cleanly on a 390px phone and the rest scroll sideways without
// wrapping). Opens on a 2px ink rule; hairlines separate rows and columns;
// every cell delegates to the TimetableCell primitive with top-left PR stamps.

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { TimetableCell, type TimetableCellState } from '../primitives';
import { useAppTheme } from '../../context';
import { PRESS_DIP, theme } from '../../constants';

export const SESSION_TIMETABLE_STATION_WIDTH = 116;
export const SESSION_TIMETABLE_CELL_MIN_WIDTH = 78;

export interface SessionTimetableCell {
  /** Optional stable key for the cell. */
  key?: string;
  /** Visual state forwarded to `TimetableCell`. */
  state: TimetableCellState;
  /** Primary figure (display weight, or "× {reps}" for bodyweight). */
  primary: string;
  /** Secondary figure ("× {reps}", "reps", target range, or "Add set"). */
  secondary: string;
  /** Stamp the red PR tag in the top-left corner. */
  record?: boolean;
  /** Optional cell-level press handler (e.g. Receipt edit or add set). */
  onPress?: () => void;
  /** Accessibility label on the cell (or its pressable wrapper). */
  accessibilityLabel?: string;
  /** Test ID on the cell (or its pressable wrapper when `onPress` is set). */
  testID?: string;
  /** Test ID on the cell's primary figure text. */
  primaryTestID?: string;
}

export interface SessionTimetableRow {
  /** Stable React key for this station row. */
  key: string;
  /** 1-based station ordinal (rendered as two digits: "01", "02", ...). */
  index: number;
  /** Station / exercise name (wraps freely, never truncates). */
  name: string;
  /** Highlights the two-digit index in brand red (Board current station). */
  current?: boolean;
  /** Optional note line under the name (e.g. setup label). */
  note?: string | React.ReactNode | null;
  /** Optional test ID for `note` when provided as a string. */
  noteTestID?: string;
  /** Optional second note line under `note` (e.g. load-basis label). */
  noteSecondary?: string | React.ReactNode | null;
  /** Optional test ID for `noteSecondary` when provided as a string. */
  noteSecondaryTestID?: string;
  /** Optional small control rendered under the name/notes (e.g. bodyweight declaration). */
  control?: React.ReactNode;
  /** Set cells for this station row. */
  cells: ReadonlyArray<SessionTimetableCell>;
  /** Optional trailing cell at the end of the row (e.g. Receipt's "Add set"). */
  trailingCell?: SessionTimetableCell | null;
  /** Optional row press handler (Board row jump). */
  onPress?: () => void;
  /** Accessibility label for a pressable row. */
  accessibilityLabel?: string;
  /** Explicit test ID for the row (e.g. `floor-map-row-{i}`). */
  testID?: string;
}

export interface SessionTimetableProps {
  /** One row per station in session order. */
  rows: ReadonlyArray<SessionTimetableRow>;
  /** Number of set columns across the grid (usually the max cells in any row). */
  setColumns: number;
  /** Whether to print the "Set 1", "Set 2", ... header row. Default true. */
  showHeader?: boolean;
  /** Prefix for generated grid testIDs. Default 'session-timetable'. */
  testIDPrefix?: string;
}

export function SessionTimetable({
  rows,
  setColumns,
  showHeader = true,
  testIDPrefix = 'session-timetable',
}: SessionTimetableProps) {
  const { colors } = useAppTheme();

  const normalizedSetCols = Math.max(0, Math.floor(setColumns));
  const hasTrailingColumn = rows.some((r) => r.trailingCell != null);
  const totalColumns = normalizedSetCols + (hasTrailingColumn ? 1 : 0);

  const renderCell = (cell: SessionTimetableCell | null, key: string) => {
    const resolved: SessionTimetableCell = cell ?? {
      state: 'empty',
      primary: '',
      secondary: '',
    };
    const isLiveOrAdd = resolved.state === 'live' || resolved.state === 'add';
    const cellStyle = isLiveOrAdd
      ? styles.cellFill
      : [styles.cellFill, styles.cellHairline];

    if (resolved.onPress) {
      return (
        <View
          key={key}
          style={[styles.cellSlot, isLiveOrAdd ? styles.cellSlotRaised : null]}
        >
          <Pressable
            onPress={resolved.onPress}
            accessibilityRole="button"
            accessibilityLabel={resolved.accessibilityLabel}
            testID={resolved.testID}
            style={({ pressed }) => [
              styles.cellPressable,
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
          >
            <TimetableCell
              state={resolved.state}
              primary={resolved.primary}
              secondary={resolved.secondary}
              record={Boolean(resolved.record)}
              recordCorner="top-left"
              primaryTestID={resolved.primaryTestID}
              style={cellStyle}
            />
          </Pressable>
        </View>
      );
    }

    return (
      <View
        key={key}
        style={[styles.cellSlot, isLiveOrAdd ? styles.cellSlotRaised : null]}
      >
        <TimetableCell
          state={resolved.state}
          primary={resolved.primary}
          secondary={resolved.secondary}
          record={Boolean(resolved.record)}
          recordCorner="top-left"
          accessibilityLabel={resolved.accessibilityLabel}
          testID={resolved.testID}
          primaryTestID={resolved.primaryTestID}
          style={cellStyle}
        />
      </View>
    );
  };

  return (
    <View
      style={[styles.frame, { borderTopColor: colors.text }]}
      testID={testIDPrefix}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        testID={`${testIDPrefix}-scroll`}
      >
        <View style={styles.table}>
          {showHeader && totalColumns > 0 ? (
            <View
              style={[styles.headRow, { borderBottomColor: colors.border }]}
              testID={`${testIDPrefix}-head`}
            >
              <View style={styles.stationHeadCell} />
              {Array.from({ length: normalizedSetCols }, (_, colIdx) => (
                <View
                  key={`head-${colIdx + 1}`}
                  style={styles.colHeadCell}
                  testID={`${testIDPrefix}-col-${colIdx + 1}`}
                >
                  <Text style={[styles.colHeadText, { color: colors.textMuted }]}>
                    {`Set ${colIdx + 1}`}
                  </Text>
                </View>
              ))}
              {hasTrailingColumn ? <View style={styles.colHeadCell} /> : null}
            </View>
          ) : null}

          {rows.map((row, rowIdx) => {
            const rowTestID = row.testID ?? `${testIDPrefix}-row-${rowIdx}`;
            const indexText = String(row.index).padStart(2, '0');

            const rowContent = (
              <>
                <View
                  style={[
                    styles.stationCell,
                    { borderBottomColor: colors.border },
                  ]}
                  testID={`${rowTestID}-station`}
                >
                  <Text
                    style={[
                      styles.stationIndex,
                      { color: row.current ? colors.brand : colors.textMuted },
                    ]}
                    testID={`${rowTestID}-index`}
                  >
                    {indexText}
                  </Text>
                  <View style={styles.stationBody}>
                    <Text
                      style={[styles.stationName, { color: colors.text }]}
                      testID={`${rowTestID}-name`}
                    >
                      {row.name}
                    </Text>
                    {row.note != null ? (
                      typeof row.note === 'string' ? (
                        <Text
                          style={[
                            styles.stationNote,
                            { color: colors.textSecondary },
                          ]}
                          testID={row.noteTestID}
                        >
                          {row.note}
                        </Text>
                      ) : (
                        row.note
                      )
                    ) : null}
                    {row.noteSecondary != null ? (
                      typeof row.noteSecondary === 'string' ? (
                        <Text
                          style={[
                            styles.stationNote,
                            { color: colors.textSecondary },
                          ]}
                          testID={row.noteSecondaryTestID}
                        >
                          {row.noteSecondary}
                        </Text>
                      ) : (
                        row.noteSecondary
                      )
                    ) : null}
                    {row.control != null ? (
                      <View style={styles.stationControl}>{row.control}</View>
                    ) : null}
                  </View>
                </View>

                {Array.from({ length: normalizedSetCols }, (_, colIdx) => {
                  const cell = row.cells[colIdx] ?? null;
                  const cellKey = cell?.key ?? `${row.key}-set-${colIdx}`;
                  return renderCell(cell, cellKey);
                })}

                {hasTrailingColumn
                  ? renderCell(
                      row.trailingCell ?? null,
                      row.trailingCell?.key ?? `${row.key}-trailing`,
                    )
                  : null}
              </>
            );

            if (row.onPress) {
              return (
                <Pressable
                  key={row.key}
                  onPress={row.onPress}
                  accessibilityRole="button"
                  accessibilityLabel={row.accessibilityLabel}
                  testID={rowTestID}
                  style={({ pressed }) => [
                    styles.row,
                    pressed ? { opacity: PRESS_DIP } : null,
                  ]}
                >
                  {rowContent}
                </Pressable>
              );
            }

            return (
              <View key={row.key} style={styles.row} testID={rowTestID}>
                {rowContent}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderTopWidth: 2,
  },
  scrollContent: {
    flexGrow: 1,
    minWidth: '100%',
  },
  table: {
    flexGrow: 1,
    minWidth: '100%',
  },
  headRow: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'flex-end',
    borderBottomWidth: 1,
  },
  stationHeadCell: {
    width: SESSION_TIMETABLE_STATION_WIDTH,
    flexShrink: 0,
  },
  colHeadCell: {
    flex: 1,
    flexBasis: SESSION_TIMETABLE_CELL_MIN_WIDTH,
    minWidth: SESSION_TIMETABLE_CELL_MIN_WIDTH,
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 6,
    alignItems: 'flex-start',
    justifyContent: 'flex-end',
  },
  colHeadText: {
    ...theme.typography.mobileEyebrow,
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'stretch',
  },
  stationCell: {
    width: SESSION_TIMETABLE_STATION_WIDTH,
    flexShrink: 0,
    minHeight: 64,
    paddingVertical: 8,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    borderBottomWidth: 1,
  },
  stationIndex: {
    ...theme.typography.mobileMeta,
    fontWeight: '700',
  },
  stationBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  stationName: {
    ...theme.typography.mobileMeta,
    fontWeight: '600',
  },
  stationNote: {
    ...theme.typography.mobileMeta,
  },
  stationControl: {
    marginTop: 2,
  },
  cellSlot: {
    flex: 1,
    flexBasis: SESSION_TIMETABLE_CELL_MIN_WIDTH,
    minWidth: SESSION_TIMETABLE_CELL_MIN_WIDTH,
    flexShrink: 0,
    alignSelf: 'stretch',
  },
  cellSlotRaised: {
    zIndex: 2,
  },
  cellPressable: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  cellFill: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  cellHairline: {
    borderTopWidth: 0,
    borderRightWidth: 0,
  },
});

export default SessionTimetable;
