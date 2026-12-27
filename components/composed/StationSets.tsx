// components/composed/StationSets.tsx
//
// The Floor's SET ROW — a wrapping strip of TimetableCell cells for the
// active station's sets under THE TIMETABLE: one done cell per logged set
// (tinted, with top-left PR stamp on records and top-right 44×44 remove
// hit target), one red-outlined live cell for the next set, one muted planned
// cell per remaining planned set, and once the plan is passed that live
// cell goes QUIET as the add cell (d24): a hairline, muted ink, reading
// "Add set" over the target range. The offer of a set beyond the plan never
// wears the red of a required one; the count line says the plan is done.
// With the plan exactly done the strip ends at the last set (Q21). Nothing here scrolls sideways (d21):
// the cells share the strip's measured width equally and wrap onto
// further lines — same width on every line — once the equal share would
// fall below the cell floor, all decided by `fitColumns` from
// SessionTimetable (the one arithmetic for both of the session's grids).
// Adjacent cells overlap their 1px frames by a pixel so one hairline runs
// between columns and between lines.

import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { X } from '@tamagui/lucide-icons-2';
import { TimetableCell } from '../primitives';
import { useAppTheme } from '../../context';
import { PRESS_DIP } from '../../constants';
import { COPY_MULTIPLY } from '../../services';
import { fitColumns, useContainerWidth } from './SessionTimetable';

export interface StationSetItem {
  /** Stable local row id passed back to `onRemove`. */
  localId: string;
  /** 1-based set ordinal. */
  position: number;
  /** Weight string formatted by the caller in the station unit (run 18b; e.g. "37.5"). */
  displayWeight: string;
  /** Completed reps count. */
  reps: number;
  /** True when this set beats the all-time top load for the setup. */
  isRecord?: boolean;
  /** False when the signed-in lifter may not take this set back (the
   *  partner's own live draft, a row someone else typed): no X is drawn,
   *  so a control that cannot act is never shown. Absent = removable. */
  removable?: boolean;
}

export interface StationSetsProps {
  /** Logged sets for the active station, in order. */
  sets: ReadonlyArray<StationSetItem>;
  /** Programmed set count (0 for an unplanned/free station). */
  plannedSets: number;
  /** Target rep range string (e.g. "8–10"). */
  targetRange: string;
  /** The station unit (the setup's, else the lifter's; run 18b) for done-cell accessibility labels (e.g. "lb" or "kg"). */
  unit: string;
  /** Bodyweight station: done cells print "× {reps}" over "reps". */
  bodyweight?: boolean;
  /** Removes a logged set by its `localId`. */
  onRemove: (localId: string) => void;
  /** Prefix for cell testIDs (defaults to "stage-set"). */
  testIDPrefix?: string;
}

export function StationSets({
  sets,
  plannedSets,
  targetRange,
  unit,
  bodyweight = false,
  onRemove,
  testIDPrefix = 'stage-set',
}: StationSetsProps) {
  const { colors } = useAppTheme();
  const { width: windowWidth } = useWindowDimensions();
  const { ref, onLayout, width: stripWidth } = useContainerWidth(windowWidth);

  const nextSetNumber = sets.length + 1;
  const planComplete = plannedSets > 0 && sets.length >= plannedSets;
  const rangeFigure = targetRange.length > 0 ? `${COPY_MULTIPLY} ${targetRange}` : '';

  const remainingPlanned: number[] = [];
  for (let n = nextSetNumber + 1; n <= plannedSets; n += 1) {
    remainingPlanned.push(n);
  }

  // Q21 — no extra cell on its own: once the plan is exactly done the
  // strip ends at the last logged set. The cell returns when the target
  // is higher (planned cells), when a set beyond the plan is logged, or
  // on a free station; the dock's Log set is the way to add one.
  const showNext = plannedSets === 0 || sets.length !== plannedSets;

  // The strip has no leading cell: every column is a set cell, and the
  // live cell counts as one.
  const cellCount = sets.length + (showNext ? 1 : 0) + remainingPlanned.length;
  const { columnWidth, lines } = useMemo(
    () => fitColumns(stripWidth, 0, cellCount),
    [stripWidth, cellCount],
  );

  const renderDone = (s: StationSetItem, first: boolean) => {
    const primary = bodyweight ? `${COPY_MULTIPLY} ${s.reps}` : s.displayWeight;
    const secondary = bodyweight ? 'reps' : `${COPY_MULTIPLY} ${s.reps}`;
    const a11yLabel = s.isRecord
      ? `Set ${s.position}, ${s.displayWeight} ${unit} ${COPY_MULTIPLY} ${s.reps} — personal record`
      : `Set ${s.position}, ${s.displayWeight} ${unit} ${COPY_MULTIPLY} ${s.reps}`;
    return (
      <View
        key={s.localId}
        style={[styles.cellSlot, { width: columnWidth }, first ? null : styles.cellOverlap]}
      >
        <TimetableCell
          state="done"
          primary={primary}
          secondary={secondary}
          record={Boolean(s.isRecord)}
          recordCorner="top-left"
          accessibilityLabel={a11yLabel}
          testID={`${testIDPrefix}-row-${s.position}`}
          primaryTestID={`${testIDPrefix}-figure-${s.position}`}
          style={styles.cellFill}
        />
        {s.removable === false ? null : (
          <Pressable
            onPress={() => onRemove(s.localId)}
            accessibilityRole="button"
            accessibilityLabel={`Remove set ${s.position}`}
            style={({ pressed }) => [
              styles.removeButton,
              pressed ? { opacity: PRESS_DIP } : null,
            ]}
            testID={`${testIDPrefix}-remove-${s.position}`}
          >
            <X size={24} color={colors.textMuted} strokeWidth={2} />
          </Pressable>
        )}
      </View>
    );
  };

  const renderLive = (first: boolean) => (
    <View
      key="live"
      style={[
        styles.cellSlot,
        styles.liveSlot,
        { width: columnWidth },
        first ? null : styles.cellOverlap,
      ]}
    >
      <TimetableCell
        state={planComplete ? 'add' : 'live'}
        primary={rangeFigure}
        secondary={planComplete ? 'Add set' : `Set ${nextSetNumber}`}
        testID={`${testIDPrefix}-live`}
        style={styles.cellFill}
      />
    </View>
  );

  const renderPlanned = (n: number, first: boolean) => (
    <View
      key={n}
      style={[styles.cellSlot, { width: columnWidth }, first ? null : styles.cellOverlap]}
    >
      <TimetableCell
        state="planned"
        primary={`Set ${n}`}
        secondary={rangeFigure}
        testID={`${testIDPrefix}-planned-${n}`}
        style={styles.cellFill}
      />
    </View>
  );

  // One strip cell per column index: the logged sets, then the live cell,
  // then the remaining planned sets.
  const renderColumn = (colIdx: number, first: boolean) => {
    if (colIdx < sets.length) return renderDone(sets[colIdx], first);
    if (colIdx === sets.length) return renderLive(first);
    return renderPlanned(remainingPlanned[colIdx - sets.length - 1], first);
  };

  return (
    // The former sideways ScrollView's seat — a plain View, so nothing
    // here can scroll sideways by construction. The testID stays for the
    // tests and the capture harness.
    <View
      ref={ref}
      onLayout={onLayout}
      style={styles.strip}
      testID={`${testIDPrefix}-strip`}
    >
      {lines.map((line, lineIdx) => (
        <View
          key={`line-${lineIdx}`}
          style={[styles.line, lineIdx > 0 ? styles.lineOverlap : null]}
          testID={`${testIDPrefix}-line-${lineIdx}`}
        >
          {line.map((colIdx, slotIdx) => renderColumn(colIdx, slotIdx === 0))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    marginTop: 12,
    width: '100%',
  },
  line: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'stretch',
  },
  // A wrapped line overlaps the line above by its own 1px frame, so one
  // hairline separates line from line.
  lineOverlap: {
    marginTop: -1,
  },
  cellSlot: {
    position: 'relative',
    flexShrink: 0,
    overflow: 'hidden',
  },
  cellOverlap: {
    marginLeft: -1,
  },
  liveSlot: {
    zIndex: 1,
  },
  cellFill: {
    width: '100%',
    height: '100%',
  },
  removeButton: {
    position: 'absolute',
    top: 1,
    right: 2,
    width: 44,
    height: 44,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    paddingTop: 1,
    paddingRight: 0,
  },
});

export default StationSets;
