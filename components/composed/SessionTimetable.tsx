// components/composed/SessionTimetable.tsx
//
// THE SESSION TIMETABLE — one measured grid shared by the Floor's Board and
// the saved Receipt under THE TIMETABLE: stations down (116px column with a
// two-digit index and wrapping name, plus optional setup/basis note lines and
// control), sets across as EQUAL cells that share the width left of the
// station column and WRAP onto further lines once equal shares would fall
// below the cell floor (SESSION_TIMETABLE_CELL_FLOOR — the narrowest cell
// that still carries "112.5" over "× 12" and the longest range line whole;
// figures never shrink or truncate). Nothing here scrolls sideways by
// construction (d21): the grid is a plain View exactly as wide as its
// container, and `fitColumns` — one pure function, reused by the Floor's set
// strip — decides every column width from the container's measured width.
// A wrapped row keeps one station cell spanning all its lines; the cells'
// own hairlines separate line from line, and a short last line is padded
// with blank cells so the grid closes as a rectangle. Opens on a 2px ink
// rule; hairlines separate rows and columns; every cell delegates to the
// TimetableCell primitive with top-left PR stamps.

import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { TimetableCell, type TimetableCellState } from '../primitives';
import { useAppTheme } from '../../context';
import { PRESS_DIP, theme } from '../../constants';

export const SESSION_TIMETABLE_STATION_WIDTH = 116;

/**
 * The cell floor: the narrowest a set column may be. Measured against the
 * real Archivo file (tabular): the kg figure "112.5" at 16/700 is 43.2px,
 * so with the cell's 8+8 padding and its 1px left hairline it needs 60.2;
 * "× 15–20" at 14/500 (the planned cell's range line) is 50.8px, needing
 * 67.8 with the grid's hairline and 68.8 with the strip's full 1px frame;
 * "Add set" at 14/500 is 48.2px, needing 66.2 inside the add cell's 1px
 * hairline (d24: the add cell went quiet; it was 68.2 at 2px). 69 carries
 * all of them whole. Below it a figure would break
 * mid-number (RN-web Text wraps with `break-word`), which the design laws
 * forbid; the type never shrinks. The one line that still folds below 80
 * is the live cell's own 16/700 range ("× 12–15", 59.7px + 20 = 79.7): it
 * folds after its dash, as it already did at 78 — each number whole.
 */
export const SESSION_TIMETABLE_CELL_FLOOR = 69;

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

export interface FitColumnsResult {
  /** Width of every column in px — equal cells, on every line. */
  columnWidth: number;
  /** The column indexes on each line, in order (every index appears once). */
  lines: number[][];
}

/**
 * THE SIDEWAYS LAW's arithmetic. Decides how `columnCount` equal columns
 * share the width left of a leading cell (`leadingWidth`; the grid's
 * station column, or 0 for the Floor's strip) inside `containerWidth`:
 * all on one line while the equal share stays at or above `floor`; past
 * that, as many columns as fit at `floor` or more go on each line and the
 * rest wrap onto further lines — at the SAME width, so a wrapped line's
 * cells never stretch. A line's columns never exceed the width they share
 * (widths are floored to a hundredth of a px). Pure: no React, no layout.
 */
export function fitColumns(
  containerWidth: number,
  leadingWidth: number,
  columnCount: number,
  floor = SESSION_TIMETABLE_CELL_FLOOR,
): FitColumnsResult {
  const count = Math.max(0, Math.floor(columnCount));
  if (count === 0) return { columnWidth: 0, lines: [] };

  const available = Math.max(0, containerWidth - leadingWidth);
  const minFloor = Math.max(1, floor);
  const hundredths = (value: number) => Math.floor(value * 100) / 100;
  const indexes = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => from + i);

  const equalShare = available / count;
  if (equalShare >= minFloor) {
    return { columnWidth: hundredths(equalShare), lines: [indexes(0, count)] };
  }

  const perLine = Math.max(1, Math.min(count, Math.floor(available / minFloor)));
  const columnWidth = available < minFloor ? minFloor : hundredths(available / perLine);
  const lines: number[][] = [];
  for (let start = 0; start < count; start += perLine) {
    lines.push(indexes(start, Math.min(count, start + perLine)));
  }
  return { columnWidth, lines };
}

/**
 * The width of the frame that holds the columns. Seeded with the window
 * width (the only width known before layout), then read off the frame
 * itself: on web synchronously in a layout effect — react-native-web
 * delivers `onLayout` a task late, after a first paint, and a grid that
 * first painted at the window's width and then re-flowed to its
 * container's would jiggle on open — and everywhere by `onLayout`, which
 * also keeps the columns true on resize.
 */
export function useContainerWidth(fallbackWidth: number) {
  const [width, setWidth] = useState(fallbackWidth);
  const ref = useRef<View>(null);

  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = ref.current as unknown as { getBoundingClientRect?: () => { width: number } } | null;
    const measured = node?.getBoundingClientRect?.().width ?? 0;
    if (measured > 0) setWidth(measured);
  }, []);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setWidth(event.nativeEvent.layout.width);
  }, []);

  return { ref, onLayout, width };
}

export function SessionTimetable({
  rows,
  setColumns,
  showHeader = true,
  testIDPrefix = 'session-timetable',
}: SessionTimetableProps) {
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const { ref, onLayout, width: containerWidth } = useContainerWidth(windowWidth);

  const normalizedSetCols = Math.max(0, Math.floor(setColumns));
  const hasTrailingColumn = rows.some((r) => r.trailingCell != null);
  // THE BOARD RULE (owner, 2026-12-26): the trailing Add set column never
  // earns a new line on its own. When there is no fourth set to print,
  // adding the cell would wrap the grid onto a second line just for "+",
  // so the column is dropped; with four or more sets the second line
  // exists anyway and the cell rides beside them.
  const setOnlyFit = useMemo(
    () => fitColumns(containerWidth, SESSION_TIMETABLE_STATION_WIDTH, normalizedSetCols),
    [containerWidth, normalizedSetCols],
  );
  const trailingFit = useMemo(
    () =>
      fitColumns(
        containerWidth,
        SESSION_TIMETABLE_STATION_WIDTH,
        normalizedSetCols + (hasTrailingColumn ? 1 : 0),
      ),
    [containerWidth, normalizedSetCols, hasTrailingColumn],
  );
  const keepTrailingColumn =
    hasTrailingColumn && trailingFit.lines.length <= setOnlyFit.lines.length;
  const totalColumns = normalizedSetCols + (keepTrailingColumn ? 1 : 0);

  const { columnWidth, lines } = keepTrailingColumn ? trailingFit : setOnlyFit;
  // Every line is laid out to the first line's length; a short last line
  // is padded with blank cells so the row closes as a rectangle and the
  // hairlines run unbroken.
  const perLine = lines.length > 0 ? lines[0].length : 0;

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
          style={[
            styles.cellSlot,
            { width: columnWidth },
            isLiveOrAdd ? styles.cellSlotRaised : null,
          ]}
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
        style={[
          styles.cellSlot,
          { width: columnWidth },
          isLiveOrAdd ? styles.cellSlotRaised : null,
        ]}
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

  // One line of a row: the columns at the line's indexes; the columns
  // past the row's own cells and the trailing add column read as blank.
  const renderBodyLine = (
    row: SessionTimetableRow,
    rowTestID: string,
    line: number[],
    lineIdx: number,
  ) => (
    <View key={`line-${lineIdx}`} style={styles.line} testID={`${rowTestID}-line-${lineIdx}`}>
      {Array.from({ length: perLine }, (_, slotIdx) => {
        const colIdx = line[slotIdx];
        if (colIdx == null) return renderCell(null, `${row.key}-blank-${slotIdx}`);
        if (colIdx < normalizedSetCols) {
          const cell = row.cells[colIdx] ?? null;
          return renderCell(cell, cell?.key ?? `${row.key}-set-${colIdx}`);
        }
        return renderCell(
          row.trailingCell ?? null,
          row.trailingCell?.key ?? `${row.key}-trailing`,
        );
      })}
    </View>
  );

  return (
    <View
      ref={ref}
      onLayout={onLayout}
      style={[styles.frame, { borderTopColor: colors.text }]}
      testID={testIDPrefix}
    >
      {/* The former sideways ScrollView's seat — a plain View, so nothing
          here can scroll sideways by construction. The testID stays for
          the tests and the capture harness. */}
      <View style={styles.sheet} testID={`${testIDPrefix}-scroll`}>
        {showHeader && totalColumns > 0 ? (
          <View
            style={[styles.headRow, { borderBottomColor: colors.border }]}
            testID={`${testIDPrefix}-head`}
          >
            <View style={styles.stationHeadCell} />
            <View style={styles.lines}>
              {lines.map((line, lineIdx) => (
                <View
                  key={`head-line-${lineIdx}`}
                  style={styles.line}
                  testID={`${testIDPrefix}-head-line-${lineIdx}`}
                >
                  {Array.from({ length: perLine }, (_, slotIdx) => {
                    const colIdx = line[slotIdx];
                    return (
                      <View
                        key={`head-${colIdx ?? slotIdx}`}
                        style={[styles.colHeadCell, { width: columnWidth }]}
                        testID={colIdx == null ? undefined : `${testIDPrefix}-col-${colIdx + 1}`}
                      >
                        {colIdx != null && colIdx < normalizedSetCols ? (
                          <Text style={[styles.colHeadText, { color: colors.textMuted }]}>
                            {`Set ${colIdx + 1}`}
                          </Text>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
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

              <View style={styles.lines}>
                {lines.map((line, lineIdx) =>
                  renderBodyLine(row, rowTestID, line, lineIdx),
                )}
              </View>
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
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderTopWidth: 2,
  },
  sheet: {
    width: '100%',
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
  // The lines column: every line of a row stacks here beside the one
  // station cell, which stretches to the whole stack.
  lines: {
    flex: 1,
    minWidth: 0,
  },
  line: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'stretch',
  },
  cellSlot: {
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
