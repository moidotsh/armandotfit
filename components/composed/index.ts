// components/composed/index.ts
// Barrel for composed components (domain-specific rows/cards composed
// from MobilePremium primitives).

export { BoardShell, type BoardShellProps } from './BoardShell';
export { SessionStrip } from './SessionStrip';
export {
  SessionDayDialog,
  SESSION_DAY_DIALOG_TITLE,
  buildSessionDayOptions,
  type SessionDayChoice,
  type SessionDayOption,
  type SessionDayDialogProps,
} from './SessionDayDialog';
export { RegisterLine, type RegisterLineProps } from './RegisterLine';
export { TheLogger, type TheLoggerProps } from './TheLogger';
export { TheCardioDock, type TheCardioDockProps } from './TheCardioDock';
export { StationLines, formatPartnerName, type StationLinesProps } from './StationLines';
export {
  SessionTimetable,
  fitColumns,
  SESSION_TIMETABLE_STATION_WIDTH,
  SESSION_TIMETABLE_CELL_FLOOR,
  type FitColumnsResult,
  type SessionTimetableProps,
  type SessionTimetableRow,
  type SessionTimetableCell,
} from './SessionTimetable';
export { SetupSheet, type SetupSheetProps } from './SetupSheet';
export {
  SetupRelabelSheet,
  SetupRelabelResultLine,
  SetupSentenceText,
  PLAIN_SETUP_DISPLAY_LABEL,
  MERGE_WEIGHT_GAP_RATIO,
  formatRelabelSetupDisplay,
  formatLiftCount,
  findRenameCollision,
  deriveRelabelMergeTargets,
  hasMergeWeightGap,
  formatMergeWeightGapLine,
  joinSetupSentenceParts,
  formatRenamePreview,
  formatRenameCollisionWarning,
  formatMergeSentence,
  formatRelabelError,
  formatRelabelOutcomeText,
  formatUndoSuccessText,
  basisFigures,
  formatBasisFactLine,
  formatBasisTotalOption,
  formatBasisHalfOption,
  formatBasisPlateLabel,
  formatBasisResultText,
  formatBasisSessionDate,
  formatBasisSessionLine,
  scopeBasisFigures,
  LOAD_BASIS_EXPLAIN,
  LOAD_BASIS_NONE_PICKED,
  LOAD_BASIS_RESTORED_TEXT,
  BASIS_ARM_WINDOW_MS,
  type SetupLoadBasisOutcome,
  type SetupSentencePart,
  type SetupSentenceTextProps,
  type SetupRelabelRow,
  type SetupRelabelMergeTarget,
  type SetupRelabelOutcome,
  type SetupRelabelRestoredEvent,
  type SetupRelabelSheetProps,
  type SetupRelabelResultLineProps,
} from './SetupRelabelSheet';
export { InkRail, SwapGlyph, zoneStepFor, type InkRailProps } from './InkRail';
export {
  EditToggleGlyph,
  RemoveSlotGlyph,
  RestoreSlotGlyph,
  AddExerciseRow,
  SetupGlyph,
  RxEditSheet,
  SetupPinSheet,
  buildSetupPinChoices,
  AddExerciseSheet,
  type RxEditSheetProps,
  type SetupPinSheetProps,
  type SetupPinChoice,
  type BuildSetupPinChoicesArgs,
  type AddExerciseSheetProps,
  type SlotBench,
} from './ProgramEdit';
export { EditionLine, type EditionLineProps } from './EditionLine';
export { NextStation, type NextStationProps } from './NextStation';
export { WorkoutListSkeleton } from './WorkoutListSkeleton';
export { Floor, finishUnratedListMaxHeight } from './Floor';
export { Receipt, type ReceiptProps } from './Receipt';
export { BoardHead, type BoardHeadProps } from './BoardHead';
export { SectionWhisper, type SectionWhisperProps } from './SectionWhisper';
export { WeekLine, buildWeekLineDays, type WeekLineProps, type WeekDay } from './WeekLine';
export { QueryErrorNote, type QueryErrorNoteProps } from './QueryErrorNote';
export { TrendGraph, type TrendGraphProps, type TrendPoint } from './TheCharts';
export {
  default as PartnerInviteQr,
  PARTNER_QR_SIZE,
  type PartnerInviteQrProps,
} from './PartnerInviteQr';
export {
  PROGRAM_EDITION_LABELS,
  PREFERENCE_LABELS,
  PREFERENCE_ORDER,
  SETTINGS_BODY_STYLE,
  SettingsRow,
  SettingsControlRow,
  SettingsBoardShell,
  SettingsSectionLabel,
  SettingsSegment,
  SettingsDeloadSegment,
  SettingsThemeSegment,
  SettingsProgramSegment,
  SettingsUnitSegment,
  SettingsStaticRestDaysRow,
  SettingsDynamicRestDays,
  SettingsRestDaysWeek,
  UNIT_LABELS,
  formatBodyWeightValue,
  formatMonthDay,
  formatPartnerValue,
  formatSettingsRowLabel,
  settingsStyles,
  type SegmentCell,
} from './SettingsShared';

// Shell composed layer (synced from arqavellum)
export { RootGestureProvider } from './RootGestureProvider';
export { ScreenScaffold } from './ScreenScaffold';
export { SessionSyncWatcher } from './SessionSyncWatcher';
export { ProgramPreferenceSync } from './ProgramPreferenceSync';
