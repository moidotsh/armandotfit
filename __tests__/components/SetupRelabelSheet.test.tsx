// __tests__/components/SetupRelabelSheet.test.tsx
// Pins the shared SetupRelabelSheet + SetupRelabelResultLine (Run B):
// - exact DB count before acting (silent while loading, never 200-session cache)
// - rename collision warning when typing another setup's name
// - merge weight-gap fact line (>= 25% in totalLoadKg) and its absence under a quarter
// - offline state disabling both actions with one honest line
// - inline UNDO after a merge (exact by row id, never expires after 4s, failed undo keeps line)
// - partial failure (complete: false, D10) reporting landed + left and offering restore of landed rows

import React, { type ReactNode } from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import * as RN from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../context';
import { theme } from '../../constants';
import {
  SetupRelabelResultLine,
  SetupRelabelSheet,
  SetupSentenceText,
  formatMergeSentence,
  formatMergeWeightGapLine,
  formatRelabelError,
  formatRelabelOutcomeText,
  formatRenameCollisionWarning,
  formatRenamePreview,
  hasMergeWeightGap,
  joinSetupSentenceParts,
  basisFigures,
  formatBasisFactLine,
  formatBasisHalfOption,
  formatBasisPlateLabel,
  formatBasisResultText,
  formatBasisTotalOption,
  formatBasisSessionDate,
  formatBasisSessionLine,
  scopeBasisFigures,
  LOAD_BASIS_EXPLAIN,
  LOAD_BASIS_NONE_PICKED,
  BASIS_ARM_WINDOW_MS,
  type SetupLoadBasisOutcome,
  type SetupRelabelOutcome,
  type SetupRelabelRow,
  type SetupSentencePart,
} from '../../components/composed';
import { WorkoutService, fromTotalLoadKg } from '../../services';
import { relabelFactSideWord } from '../../components/composed/SetupRelabelSheet';
import { SYSTEM_EXERCISES_BY_SLUG } from '../../shared/exercises';
import { useNetworkStore } from '../../stores';
import { fromDisplayWeight, formatWeight, joinFacts } from '../../utils';
import type {
  RelabelCounts,
  RepositoryResult,
  SetupLoadBasisRead,
  SetupLoadBasisSession,
  SetupLoadBasisSummary,
  TrackedLoadBasisResult,
  TrackedRelabelResult,
} from '../../utils/supabase/repositories';
import { RepositoryErrorCode, err, ok } from '../../utils/supabase/repositories';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
}

function typeIntoTextInput(element: Element, text: string) {
  const propsKey = Object.keys(element).find((k) => k.startsWith('__reactProps$'));
  if (!propsKey) {
    throw new Error('Could not find React props on TextInput element');
  }
  const reactProps = (element as unknown as Record<string, Record<string, unknown>>)[propsKey];
  const onChangeText = reactProps?.onChangeText;
  if (typeof onChangeText !== 'function') {
    throw new Error('TextInput element has no onChangeText prop');
  }
  act(() => {
    (onChangeText as (value: string) => void)(text);
  });
}

function flattenedStyle(el: Element | null): Record<string, unknown> {
  if (!el) return {};
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps'));
  if (!key) return {};
  const raw = (el as unknown as Record<string, { style?: unknown }>)[key]?.style;
  const out: Record<string, unknown> = {};
  const visit = (item: unknown) => {
    if (!item) return;
    if (Array.isArray(item)) {
      for (const child of item) visit(child);
      return;
    }
    if (typeof item === 'object') {
      Object.assign(out, item);
    }
  };
  visit(raw);
  return out;
}

function assertRenderedSentence(
  el: Element | null,
  testId: string,
  expectedPlain: string,
  expectedNames: string[],
) {
  expect(el).not.toBeNull();
  expect(el?.textContent).toBe(expectedPlain);
  expect(el?.getAttribute('aria-label')).toBe(expectedPlain);
  const nameNodes = Array.from(el!.querySelectorAll(`[testid^="${testId}-name-"]`));
  expect(nameNodes.map((node) => node.textContent)).toEqual(expectedNames);
  for (const node of nameNodes) {
    const style = flattenedStyle(node);
    const nextChar = node.nextSibling?.textContent?.[0] ?? '';
    const expectedRightPad = nextChar !== '' && '.,;:!?'.includes(nextChar) ? 0 : 5;
    expect(style.backgroundColor).toBe(theme.colors.light.backgroundAlt);
    expect(style.borderRadius).toBe(0);
    expect(style.paddingLeft).toBe(5);
    expect(style.paddingRight).toBe(expectedRightPad);
    expect(style.paddingVertical).toBe(1);
    expect(style.fontWeight).toBe('600');
    expect(style.boxDecorationBreak).toBe('clone');
    expect(style.color).toBeUndefined();
  }
}

function assertSentenceParts(
  parts: ReadonlyArray<SetupSentencePart>,
  expectedPlain: string,
  expectedNames: string[],
) {
  expect(joinSetupSentenceParts(parts)).toBe(expectedPlain);
  expect(parts.filter((part) => part.kind === 'name').map((part) => part.value)).toEqual(
    expectedNames,
  );
  expect(joinSetupSentenceParts(parts)).not.toContain('"');
}

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const PLAIN_ROW: SetupRelabelRow = {
  key: 'lat pulldown|',
  label: null,
  displayLabel: 'Plain setup',
  basis: 'total',
  lastWeightKg: fromDisplayWeight(165, 'lb'),
  metaLine: joinFacts(['165×10 lb', '5D AGO']),
};

const DUAL_PULLEY_ROW: SetupRelabelRow = {
  key: 'lat pulldown|dual pulley',
  label: 'dual pulley',
  displayLabel: 'dual pulley',
  basis: 'total',
  lastWeightKg: fromDisplayWeight(300, 'lb'),
  metaLine: joinFacts(['300×10 lb', '2D AGO']),
};

const CLOSE_WEIGHT_ROW: SetupRelabelRow = {
  key: 'lat pulldown|wide grip',
  label: 'wide grip',
  displayLabel: 'wide grip',
  basis: 'total',
  lastWeightKg: fromDisplayWeight(240, 'lb'),
  metaLine: joinFacts(['240×10 lb', '3D AGO']),
};

const ALL_SETUPS: SetupRelabelRow[] = [DUAL_PULLEY_ROW, CLOSE_WEIGHT_ROW, PLAIN_ROW];

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  useNetworkStore.getState().setOnline();
});

describe('SetupRelabelSheet — count before acting, collision, weight gap, offline', () => {
  it('shows the exact DB count before acting and prints nothing for the count while loading', async () => {
    const deferred = makeDeferred<RepositoryResult<RelabelCounts>>();
    const countSpy = vi
      .spyOn(WorkoutService, 'countSetupRows')
      .mockReturnValue(deferred.promise);

    const { container } = render(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={() => {}}
          exerciseName="Lat Pulldown"
          setup={PLAIN_ROW}
          setups={ALL_SETUPS}
          unit="lb"
          onRelabeled={() => {}}
          testID="relabel"
        />
      </Wrap>,
    );

    expect(countSpy).toHaveBeenCalledWith('Lat Pulldown', null);

    // While loading: no count prints anywhere, no loading text prints.
    const metaBefore = container.querySelector('[testid="relabel-meta"]')?.textContent ?? '';
    expect(metaBefore).toBe(joinFacts(['Plain setup', PLAIN_ROW.metaLine]));
    expect(metaBefore).not.toContain('lift');
    expect(container.textContent?.toLowerCase()).not.toContain('loading');

    // Type a new name and pick a merge target while still loading: no fake count prints.
    const input = container.querySelector('[testid="relabel-rename-input"] textinput')!;
    typeIntoTextInput(input, 'single pulley');
    expect(container.querySelector('[testid="relabel-rename-preview"]')).toBeNull();

    const mergeOption0 = container.querySelector('[testid="relabel-merge-option-0"]')!;
    fireEvent.click(mergeOption0);
    expect(container.querySelector('[testid="relabel-merge-sentence"]')).toBeNull();

    // Resolve with all-time DB count (16 total rows, 14 lifts with sets).
    await act(async () => {
      deferred.resolve(ok({ total: 16, liftsWithSets: 14 }));
      await deferred.promise;
    });

    const metaAfter = container.querySelector('[testid="relabel-meta"]')?.textContent ?? '';
    expect(metaAfter).toBe(joinFacts(['Plain setup', '14 lifts', PLAIN_ROW.metaLine]));
    assertRenderedSentence(
      container.querySelector('[testid="relabel-rename-preview"]'),
      'relabel-rename-preview',
      '14 logged lifts will be renamed to single pulley.',
      ['single pulley'],
    );
    assertRenderedSentence(
      container.querySelector('[testid="relabel-merge-sentence"]'),
      'relabel-merge-sentence',
      '14 lifts logged as Plain setup will count as dual pulley from now on.',
      ['Plain setup', 'dual pulley'],
    );
  });

  it('warns on rename collision when typing an existing setup name and reports the action as a merge', async () => {
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 14, liftsWithSets: 14 }),
    );
    const trackedResult: TrackedRelabelResult = {
      total: 14,
      liftsWithSets: 14,
      changed: [{ id: 'row-1', previousLabel: null }],
      complete: true,
      failed: [],
    };
    const relabelSpy = vi
      .spyOn(WorkoutService, 'relabelSetupTracked')
      .mockResolvedValue(ok(trackedResult));
    const onRelabeled = vi.fn();
    const onOpenChange = vi.fn();

    const { container } = render(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={onOpenChange}
          exerciseName="Lat Pulldown"
          setup={PLAIN_ROW}
          setups={ALL_SETUPS}
          unit="lb"
          onRelabeled={onRelabeled}
          testID="relabel"
        />
      </Wrap>,
    );

    await waitFor(() => {
      expect(container.querySelector('[testid="relabel-meta"]')?.textContent).toContain('14 lifts');
    });

    // Type an existing setup's name with different casing and extra spaces.
    const input = container.querySelector('[testid="relabel-rename-input"] textinput')!;
    typeIntoTextInput(input, '  Dual   Pulley ');

    const warning = container.querySelector('[testid="relabel-rename-collision"]');
    assertRenderedSentence(
      warning,
      'relabel-rename-collision',
      'dual pulley already exists. This will merge 14 logged lifts into dual pulley.',
      ['dual pulley', 'dual pulley'],
    );
    expect(container.querySelector('[testid="relabel-rename-preview"]')).toBeNull();

    const confirmBtn = container.querySelector('[testid="relabel-rename-confirm"]')!;
    await act(async () => {
      fireEvent.click(confirmBtn);
    });

    expect(relabelSpy).toHaveBeenCalledWith('Lat Pulldown', null, 'dual pulley');
    expect(onRelabeled).toHaveBeenCalledWith({
      mode: 'merge',
      exerciseName: 'Lat Pulldown',
      oldLabel: null,
      targetLabel: 'dual pulley',
      result: trackedResult,
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows the weight-gap line on merge at or above a quarter and omits it under a quarter', async () => {
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 5, liftsWithSets: 5 }),
    );

    // Source is DUAL_PULLEY_ROW (300 lb); targets are wide grip (240 lb, 20% gap) and Plain (165 lb, 45% gap).
    const { container } = render(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={() => {}}
          exerciseName="Lat Pulldown"
          setup={DUAL_PULLEY_ROW}
          setups={ALL_SETUPS}
          unit="lb"
          onRelabeled={() => {}}
          testID="relabel"
        />
      </Wrap>,
    );

    await waitFor(() => {
      expect(container.querySelector('[testid="relabel-meta"]')?.textContent).toContain('5 lifts');
    });

    // Option 0: wide grip (240 lb vs 300 lb = 20% < 25%) -> NO weight-gap line.
    fireEvent.click(container.querySelector('[testid="relabel-merge-option-0"]')!);
    assertRenderedSentence(
      container.querySelector('[testid="relabel-merge-sentence"]'),
      'relabel-merge-sentence',
      '5 lifts logged as dual pulley will count as wide grip from now on.',
      ['dual pulley', 'wide grip'],
    );
    expect(container.querySelector('[testid="relabel-merge-weight-gap"]')).toBeNull();

    // Option 1: Plain setup (165 lb vs 300 lb = 45% >= 25%) -> weight-gap line appears.
    fireEvent.click(container.querySelector('[testid="relabel-merge-option-1"]')!);
    expect(container.querySelector('[testid="relabel-merge-weight-gap"]')?.textContent).toBe(
      'Last weights differ (300 lb vs 165 lb). Merging combines their graph and plan.',
    );

    // Pure boundary checks on totalLoadKg: exact 25% warns, 24% does not, per-side 30 vs total 60 does not.
    expect(
      hasMergeWeightGap(
        { lastWeightKg: 75, basis: 'total' },
        { lastWeightKg: 100, basis: 'total' },
      ),
    ).toBe(true);
    expect(
      hasMergeWeightGap(
        { lastWeightKg: 76, basis: 'total' },
        { lastWeightKg: 100, basis: 'total' },
      ),
    ).toBe(false);
    expect(
      hasMergeWeightGap(
        { lastWeightKg: 30, basis: 'per-side' },
        { lastWeightKg: 60, basis: 'total' },
      ),
    ).toBe(false);
    expect(
      formatMergeWeightGapLine(
        { lastWeightKg: fromDisplayWeight(165, 'lb'), basis: 'total' },
        { lastWeightKg: fromDisplayWeight(300, 'lb'), basis: 'total' },
        'lb',
      ),
    ).toBe('Last weights differ (165 lb vs 300 lb). Merging combines their graph and plan.');
  });

  it('disables both actions offline and prints the honest offline notice', () => {
    const countSpy = vi.spyOn(WorkoutService, 'countSetupRows');
    const relabelSpy = vi.spyOn(WorkoutService, 'relabelSetupTracked');
    useNetworkStore.getState().setOffline();

    const { container } = render(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={() => {}}
          exerciseName="Lat Pulldown"
          setup={PLAIN_ROW}
          setups={ALL_SETUPS}
          unit="lb"
          onRelabeled={() => {}}
          testID="relabel"
        />
      </Wrap>,
    );

    expect(countSpy).not.toHaveBeenCalled();
    expect(container.querySelector('[testid="relabel-offline"]')?.textContent).toBe(
      'Offline. Reconnect to rename or merge setups.',
    );

    const renameBtn = container.querySelector('[testid="relabel-rename-confirm"]')!;
    expect(renameBtn.hasAttribute('disabled')).toBe(true);
    fireEvent.click(renameBtn);

    fireEvent.click(container.querySelector('[testid="relabel-merge-option-0"]')!);
    const mergeBtn = container.querySelector('[testid="relabel-merge-confirm"]')!;
    expect(mergeBtn.hasAttribute('disabled')).toBe(true);
    fireEvent.click(mergeBtn);

    expect(relabelSpy).not.toHaveBeenCalled();
  });

  it('sizes the one scroll container to the viewport on 375x667 and 390x844 and shrinks for the pinned merge footer', async () => {
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 5, liftsWithSets: 5 }),
    );

    const checkViewport = async (width: number, height: number, expectedNoMerge: number, expectedWithMergeGap: number) => {
      const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
        width,
        height,
        scale: 2,
        fontScale: 1,
      });
      try {
        const { container, unmount } = render(
          <Wrap>
            <SetupRelabelSheet
              open
              onOpenChange={() => {}}
              exerciseName="Lat Pulldown"
              setup={DUAL_PULLEY_ROW}
              setups={ALL_SETUPS}
              unit="lb"
              onRelabeled={() => {}}
              testID="relabel"
            />
          </Wrap>,
        );
        await waitFor(() => {
          expect(container.querySelector('[testid="relabel-meta"]')?.textContent).toContain('5 lifts');
        });

        const scrollers = container.querySelectorAll('scrollview');
        expect(scrollers.length).toBe(1);
        const scroll = container.querySelector('[testid="relabel-scroll"]');
        expect(scroll).not.toBeNull();
        expect(flattenedStyle(scroll).maxHeight).toBe(expectedNoMerge);

        // Pick option 1 (Plain setup, 45% weight gap) -> pinned footer appears and scroll shrinks.
        fireEvent.click(container.querySelector('[testid="relabel-merge-option-1"]')!);
        expect(flattenedStyle(scroll).maxHeight).toBe(expectedWithMergeGap);
        expect(expectedWithMergeGap).toBeLessThan(expectedNoMerge);
        unmount();
      } finally {
        spy.mockRestore();
      }
    };

    // 375x667 (iPhone SE): 85% = 566 -> 566 - 120 = 446; minus 188 footer reserve = 258
    await checkViewport(375, 667, 446, 258);
    // 390x844 (iPhone 14): 85% = 717 -> capped at 560; minus 188 footer reserve from 597 = 409
    await checkViewport(390, 844, 560, 409);
  });

  it('pins the merge action footer outside the scroll container when a merge target is picked and removes it when deselected', async () => {
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 5, liftsWithSets: 5 }),
    );
    const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    try {
      const { container } = render(
        <Wrap>
          <SetupRelabelSheet
            open
            onOpenChange={() => {}}
            exerciseName="Lat Pulldown"
            setup={DUAL_PULLEY_ROW}
            setups={ALL_SETUPS}
            unit="lb"
            onRelabeled={() => {}}
            testID="relabel"
          />
        </Wrap>,
      );
      await waitFor(() => {
        expect(container.querySelector('[testid="relabel-meta"]')?.textContent).toContain('5 lifts');
      });

      const scroll = container.querySelector('[testid="relabel-scroll"]')!;
      expect(container.querySelector('[testid="relabel-merge-footer"]')).toBeNull();

      // Pick merge target -> pinned footer mounts as sibling OUTSIDE the scroll container.
      fireEvent.click(container.querySelector('[testid="relabel-merge-option-1"]')!);
      const footer = container.querySelector('[testid="relabel-merge-footer"]')!;
      const confirmBtn = container.querySelector('[testid="relabel-merge-confirm"]')!;
      const sentence = container.querySelector('[testid="relabel-merge-sentence"]')!;
      const weightGap = container.querySelector('[testid="relabel-merge-weight-gap"]')!;

      expect(footer).not.toBeNull();
      expect(scroll.contains(footer)).toBe(false);
      expect(scroll.contains(confirmBtn)).toBe(false);
      expect(footer.contains(confirmBtn)).toBe(true);
      expect(footer.contains(sentence)).toBe(true);
      expect(footer.contains(weightGap)).toBe(true);

      // Tap the same option again -> deselects target and removes pinned footer.
      fireEvent.click(container.querySelector('[testid="relabel-merge-option-1"]')!);
      expect(container.querySelector('[testid="relabel-merge-footer"]')).toBeNull();
      expect(flattenedStyle(scroll).maxHeight).toBe(446);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('SetupRelabelResultLine — exact UNDO after merge, failed undo, partial failure (D10)', () => {
  it('offers persistent inline UNDO after a merge (never expires after 4s) and restores only moved rows', async () => {
    vi.useFakeTimers();
    const movedRows = [
      { id: 'moved-1', previousLabel: null },
      { id: 'moved-2', previousLabel: null },
    ];
    const outcome: SetupRelabelOutcome = {
      mode: 'merge',
      exerciseName: 'Lat Pulldown',
      oldLabel: null,
      targetLabel: 'dual pulley',
      result: {
        total: 2,
        liftsWithSets: 2,
        changed: movedRows,
        complete: true,
        failed: [],
      },
    };
    const restoreSpy = vi
      .spyOn(WorkoutService, 'restoreSetupLabels')
      .mockResolvedValue(ok(2));
    const onRestored = vi.fn();

    const { container } = render(
      <Wrap>
        <SetupRelabelResultLine
          outcome={outcome}
          onRestored={onRestored}
          testID="result"
        />
      </Wrap>,
    );

    assertRenderedSentence(
      container.querySelector('[testid="result-text"]'),
      'result-text',
      'Merged Plain setup into dual pulley (2 lifts).',
      ['Plain setup', 'dual pulley'],
    );
    expect(container.querySelector('[testid="result-undo"]')?.textContent).toBe('Undo');

    // Advance past the 4-second toast window: inline UNDO stays in place.
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(container.querySelector('[testid="result-text"]')).not.toBeNull();
    expect(container.querySelector('[testid="result-undo"]')).not.toBeNull();

    await act(async () => {
      fireEvent.click(container.querySelector('[testid="result-undo"]')!);
    });

    expect(restoreSpy).toHaveBeenCalledWith(movedRows);
    expect(onRestored).toHaveBeenCalledWith({
      outcome,
      restoredRows: 2,
      displayCount: 2,
    });
  });

  it('keeps the result line and UNDO button in place when undo fails (D5)', async () => {
    const outcome: SetupRelabelOutcome = {
      mode: 'rename',
      exerciseName: 'Lat Pulldown',
      oldLabel: 'station 2',
      targetLabel: 'far column',
      result: {
        total: 1,
        liftsWithSets: 1,
        changed: [{ id: 'row-1', previousLabel: 'station 2' }],
        complete: true,
        failed: [],
      },
    };
    vi.spyOn(WorkoutService, 'restoreSetupLabels').mockResolvedValue(
      err('network dropped', RepositoryErrorCode.UNKNOWN),
    );
    const onRestored = vi.fn();

    const { container } = render(
      <Wrap>
        <SetupRelabelResultLine
          outcome={outcome}
          onRestored={onRestored}
          testID="result"
        />
      </Wrap>,
    );

    await act(async () => {
      fireEvent.click(container.querySelector('[testid="result-undo"]')!);
    });

    expect(onRestored).not.toHaveBeenCalled();
    assertRenderedSentence(
      container.querySelector('[testid="result-text"]'),
      'result-text',
      'Renamed station 2 to far column (1 lift).',
      ['station 2', 'far column'],
    );
    expect(container.querySelector('[testid="result-undo"]')).not.toBeNull();
    expect(container.querySelector('[testid="result-undo-error"]')?.textContent).toBe(
      'Could not undo. Please try again.',
    );
  });

  it('D10 — shows partial failure (complete: false) with landed and remaining counts and restores only landed rows', async () => {
    const landed = Array.from({ length: 100 }, (_, i) => ({
      id: `p-${i}`,
      previousLabel: 'station 2',
    }));
    const failed = Array.from({ length: 250 }, (_, i) => `p-${i + 100}`);
    const outcome: SetupRelabelOutcome = {
      mode: 'rename',
      exerciseName: 'Lat Pulldown',
      oldLabel: 'station 2',
      targetLabel: 'far column',
      result: {
        total: 350,
        liftsWithSets: 350,
        changed: landed,
        complete: false,
        failed,
      },
    };
    const restoreSpy = vi
      .spyOn(WorkoutService, 'restoreSetupLabels')
      .mockResolvedValue(ok(100));
    const onRestored = vi.fn();

    const { container } = render(
      <Wrap>
        <SetupRelabelResultLine
          outcome={outcome}
          onRestored={onRestored}
          testID="result"
        />
      </Wrap>,
    );

    assertRenderedSentence(
      container.querySelector('[testid="result-text"]'),
      'result-text',
      'Partially renamed station 2 to far column (100 lifts updated, 250 left).',
      ['station 2', 'far column'],
    );
    expect(container.querySelector('[testid="result-undo"]')?.textContent).toBe('Undo');

    await act(async () => {
      fireEvent.click(container.querySelector('[testid="result-undo"]')!);
    });

    expect(restoreSpy).toHaveBeenCalledWith(landed);
    expect(onRestored).toHaveBeenCalledWith({
      outcome,
      restoredRows: 100,
      displayCount: 100,
    });
  });
});

describe('SetupRelabelSheet sentence part builders (no quotes, exact name parts)', () => {
  it('builds both rename preview variants as structured parts without quotation marks', () => {
    assertSentenceParts(
      formatRenamePreview('far column', 1),
      '1 logged lift will be renamed to far column.',
      ['far column'],
    );
    assertSentenceParts(
      formatRenamePreview('far column', 14),
      '14 logged lifts will be renamed to far column.',
      ['far column'],
    );
  });

  it('builds all three collision warning variants as structured parts without quotation marks', () => {
    const target = 'underhand, lat bar, dual pulley';
    assertSentenceParts(
      formatRenameCollisionWarning(target, null),
      `${target} already exists. This will merge into ${target}.`,
      [target, target],
    );
    assertSentenceParts(
      formatRenameCollisionWarning(target, 1),
      `${target} already exists. This will merge 1 logged lift into ${target}.`,
      [target, target],
    );
    assertSentenceParts(
      formatRenameCollisionWarning(target, 3),
      `${target} already exists. This will merge 3 logged lifts into ${target}.`,
      [target, target],
    );
  });

  it('builds all three merge sentence variants as structured parts without quotation marks', () => {
    const oldName = 'underhand, lat bar, single pulley';
    const targetName = 'underhand, lat bar, dual pulley';
    assertSentenceParts(
      formatMergeSentence(oldName, targetName, null),
      `Every lift logged as ${oldName} will count as ${targetName} from now on.`,
      [oldName, targetName],
    );
    assertSentenceParts(
      formatMergeSentence(oldName, targetName, 1),
      `1 lift logged as ${oldName} will count as ${targetName} from now on.`,
      [oldName, targetName],
    );
    assertSentenceParts(
      formatMergeSentence(oldName, targetName, 5),
      `5 lifts logged as ${oldName} will count as ${targetName} from now on.`,
      [oldName, targetName],
    );
  });

  it('builds all result note variants and error copy as structured parts without quotation marks', () => {
    const mergedOne = formatRelabelOutcomeText({
      mode: 'merge',
      exerciseName: 'Lat Pulldown',
      oldLabel: 'a',
      targetLabel: 'b',
      result: {
        total: 1,
        liftsWithSets: 1,
        changed: [{ id: 'r1', previousLabel: 'a' }],
        complete: true,
        failed: [],
      },
    });
    assertSentenceParts(mergedOne.parts, 'Merged a into b (1 lift).', ['a', 'b']);

    const renamedOne = formatRelabelOutcomeText({
      mode: 'rename',
      exerciseName: 'Lat Pulldown',
      oldLabel: 'a',
      targetLabel: 'b',
      result: {
        total: 1,
        liftsWithSets: 1,
        changed: [{ id: 'r1', previousLabel: 'a' }],
        complete: true,
        failed: [],
      },
    });
    assertSentenceParts(renamedOne.parts, 'Renamed a to b (1 lift).', ['a', 'b']);

    const partialMerge = formatRelabelOutcomeText({
      mode: 'merge',
      exerciseName: 'Lat Pulldown',
      oldLabel: 'a',
      targetLabel: 'b',
      result: {
        total: 3,
        liftsWithSets: 3,
        changed: [{ id: 'r1', previousLabel: 'a' }],
        complete: false,
        failed: ['r2', 'r3'],
      },
    });
    assertSentenceParts(
      partialMerge.parts,
      'Partially merged a into b (1 lift updated, 2 left).',
      ['a', 'b'],
    );

    const partialRename = formatRelabelOutcomeText({
      mode: 'rename',
      exerciseName: 'Lat Pulldown',
      oldLabel: 'a',
      targetLabel: 'b',
      result: {
        total: 3,
        liftsWithSets: 3,
        changed: [
          { id: 'r1', previousLabel: 'a' },
          { id: 'r2', previousLabel: 'a' },
        ],
        complete: false,
        failed: ['r3'],
      },
    });
    assertSentenceParts(
      partialRename.parts,
      'Partially renamed a to b (2 lifts updated, 1 left).',
      ['a', 'b'],
    );

    const noMatch = formatRelabelOutcomeText({
      mode: 'rename',
      exerciseName: 'Lat Pulldown',
      oldLabel: 'a',
      targetLabel: 'b',
      result: {
        total: 0,
        liftsWithSets: 0,
        changed: [],
        complete: true,
        failed: [],
      },
    });
    assertSentenceParts(noMatch.parts, 'No logged lifts matched a. Nothing changed.', ['a']);

    assertSentenceParts(
      formatRelabelError('station 2'),
      'Could not update station 2. Please try again.',
      ['station 2'],
    );
  });
});

describe('SetupSentenceText — trailing punctuation right padding', () => {
  it('removes right padding when a name is followed by a full stop or other punctuation', () => {
    for (const mark of ['.', ',', ';', ':', '!', '?']) {
      const { container, unmount } = render(
        <Wrap>
          <SetupSentenceText
            parts={[
              { kind: 'text', value: 'Merged into ' },
              { kind: 'name', value: 'dual pulley' },
              { kind: 'text', value: mark },
            ]}
            testID="punct-sentence"
          />
        </Wrap>,
      );

      const sentence = container.querySelector('[testid="punct-sentence"]');
      expect(sentence?.textContent).toBe(`Merged into dual pulley${mark}`);
      expect(sentence?.getAttribute('aria-label')).toBe(`Merged into dual pulley${mark}`);

      const nameNode = container.querySelector('[testid="punct-sentence-name-0"]');
      expect(nameNode?.textContent).toBe('dual pulley');
      const style = flattenedStyle(nameNode);
      expect(style.paddingLeft).toBe(5);
      expect(style.paddingRight).toBe(0);
      expect(style.paddingVertical).toBe(1);
      expect(style.backgroundColor).toBe(theme.colors.light.backgroundAlt);
      expect(style.fontWeight).toBe('600');
      unmount();
    }
  });

  it('keeps right padding of 5 when a name is followed by a space', () => {
    const { container } = render(
      <Wrap>
        <SetupSentenceText
          parts={formatRenameCollisionWarning('dual pulley', 1)}
          testID="space-sentence"
        />
      </Wrap>,
    );

    const sentence = container.querySelector('[testid="space-sentence"]');
    expect(sentence?.textContent).toBe(
      'dual pulley already exists. This will merge 1 logged lift into dual pulley.',
    );

    // First name is followed by a space -> keeps paddingRight 5.
    const firstStyle = flattenedStyle(
      container.querySelector('[testid="space-sentence-name-0"]'),
    );
    expect(firstStyle.paddingLeft).toBe(5);
    expect(firstStyle.paddingRight).toBe(5);

    // Second name is followed by a full stop -> paddingRight 0.
    const secondStyle = flattenedStyle(
      container.querySelector('[testid="space-sentence-name-1"]'),
    );
    expect(secondStyle.paddingLeft).toBe(5);
    expect(secondStyle.paddingRight).toBe(0);
  });

  it('keeps right padding of 5 when a name is at the end of its sentence with nothing after it', () => {
    const { container } = render(
      <Wrap>
        <SetupSentenceText
          parts={[
            { kind: 'text', value: 'Active setup: ' },
            { kind: 'name', value: 'dual pulley' },
          ]}
          testID="end-sentence"
        />
      </Wrap>,
    );

    const sentence = container.querySelector('[testid="end-sentence"]');
    expect(sentence?.textContent).toBe('Active setup: dual pulley');

    const nameNode = container.querySelector('[testid="end-sentence-name-0"]');
    expect(nameNode?.textContent).toBe('dual pulley');
    const style = flattenedStyle(nameNode);
    expect(style.paddingLeft).toBe(5);
    expect(style.paddingRight).toBe(5);
    expect(style.paddingVertical).toBe(1);
  });
});

// ── d22: the third section, LOAD BASIS ─────────────────────────────────
// The owner's case: Bulgarian Split Squat opened per side, he typed the
// total of two dumbbells (60), every read doubled it (120). The truth is
// 30 per hand, 60 total. 60 typed, 12 sets across 4 sessions.

const BSS_PER_HAND: SetupRelabelRow = {
  key: 'bulgarian split squat|',
  label: null,
  displayLabel: 'Plain setup',
  basis: 'per-side',
  lastWeightKg: fromDisplayWeight(60, 'lb'),
  metaLine: joinFacts(['60×10 lb per hand', '2D AGO']),
};

const BSS_SUMMARY: SetupLoadBasisSummary = { rows: 4, sessions: 4, sets: 12, bodyweightSets: 0 };

function mockBasisRead(summary: SetupLoadBasisSummary = BSS_SUMMARY) {
  return vi.spyOn(WorkoutService, 'readSetupLoadBasis').mockResolvedValue(ok(summary));
}

function trackedBasisResult(
  mode: 'read-as-total' | 'halve-numbers',
  patch: Partial<TrackedLoadBasisResult> = {},
): TrackedLoadBasisResult {
  const base: TrackedLoadBasisResult =
    mode === 'read-as-total'
      ? {
          mode,
          ...BSS_SUMMARY,
          changedRows: Array.from({ length: 4 }, (_, i) => ({ id: `row-${i}`, previousBasis: 'per-side' as const })),
          changedSets: [],
          complete: true,
          failed: [],
        }
      : {
          mode,
          ...BSS_SUMMARY,
          changedRows: Array.from({ length: 4 }, (_, i) => ({ id: `row-${i}`, previousBasis: 'per-side' as const })),
          changedSets: Array.from({ length: 12 }, (_, i) => ({ id: `set-${i}`, previousWeight: 27.2155 })),
          complete: true,
          failed: [],
        };
  return { ...base, ...patch };
}

async function renderBasisSheet(
  props: Partial<React.ComponentProps<typeof SetupRelabelSheet>> = {},
) {
  const countSpy = vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
    ok({ total: 4, liftsWithSets: 4 }),
  );
  const readSpy = mockBasisRead();
  const changeSpy = vi.spyOn(WorkoutService, 'changeSetupLoadBasisTracked');
  const restoreSpy = vi.spyOn(WorkoutService, 'restoreSetupLoadBasis');
  const onLoadBasisChanged = vi.fn();
  const onLoadBasisRestored = vi.fn();
  const utils = render(
    <Wrap>
      <SetupRelabelSheet
        open
        onOpenChange={() => {}}
        exerciseName="Bulgarian Split Squat"
        setup={BSS_PER_HAND}
        setups={[BSS_PER_HAND]}
        unit="lb"
        onRelabeled={() => {}}
        onLoadBasisChanged={onLoadBasisChanged}
        onLoadBasisRestored={onLoadBasisRestored}
        testID="relabel"
        {...props}
      />
    </Wrap>,
  );
  await waitFor(() => {
    expect(utils.container.querySelector('[testid="relabel-basis-fact"]')).not.toBeNull();
  });
  return { ...utils, countSpy, readSpy, changeSpy, restoreSpy, onLoadBasisChanged, onLoadBasisRestored };
}

describe('d22 — SetupRelabelSheet: the LOAD BASIS section explains itself and never writes on one tap', () => {
  it('pure copy: the figures in the display unit, whole; the fact line; both options\' two consequence lines; the plate; the result', () => {
    expect(basisFigures(fromDisplayWeight(60, 'lb'), 'lb')).toEqual({ weight: '60 lb', half: '30 lb', total: '120 lb', rep: '240 lb' });
    expect(basisFigures(null, 'lb')).toBeNull();
    expect(basisFigures(0, 'lb')).toBeNull();
    expect(basisFigures(27.2155, 'kg')).toEqual({ weight: '27.2 kg', half: '13.6 kg', total: '54.4 kg', rep: '108.9 kg' });
    expect(formatBasisFactLine(BSS_SUMMARY, basisFigures(fromDisplayWeight(60, 'lb'), 'lb')!)).toBe(
      'Per hand. 12 sets in 4 sessions, the latest 60 lb per hand (120 lb total).',
    );
    expect(formatBasisFactLine({ sets: 1, sessions: 1 }, { weight: '60 lb', total: '120 lb' })).toBe(
      'Per hand. 1 set in 1 session, the latest 60 lb per hand (120 lb total).',
    );
    expect(formatBasisTotalOption(12, { weight: '60 lb' })).toEqual({
      first: '60 lb stays 60 lb and now reads as 60 lb total. Same for all 12 sets.',
      second: 'Next sessions open on total: type the weight you carry.',
    });
    expect(formatBasisHalfOption(12, { weight: '60 lb', half: '30 lb' })).toEqual({
      first: '60 lb becomes 30 lb per hand (60 lb total). Same for all 12 sets.',
      second: "Next sessions open per hand: type one hand's weight.",
    });
    expect(formatBasisPlateLabel(12, false)).toBe('Change 12 sets');
    expect(formatBasisPlateLabel(12, true)).toBe('Tap again to change 12 sets');
    expect(formatBasisPlateLabel(1, true)).toBe('Tap again to change 1 set');
    expect(formatBasisResultText('read-as-total', 12, { weight: '60 lb', half: '30 lb' })).toBe(
      'Read 12 sets as totals. 60 lb is now 60 lb total.',
    );
    expect(formatBasisResultText('halve-numbers', 12, { weight: '60 lb', half: '30 lb' })).toBe(
      'Halved 12 sets. 60 lb is now 30 lb per hand.',
    );
    // Plain words, no em dashes anywhere the section speaks.
    for (const text of [
      LOAD_BASIS_EXPLAIN,
      formatBasisFactLine(BSS_SUMMARY, { weight: '60 lb', total: '120 lb' }),
      formatBasisTotalOption(12, { weight: '60 lb' }).first,
      formatBasisTotalOption(12, { weight: '60 lb' }).second,
      formatBasisHalfOption(12, { weight: '60 lb', half: '30 lb' }).first,
      formatBasisHalfOption(12, { weight: '60 lb', half: '30 lb' }).second,
    ]) {
      expect(text).not.toContain('—');
      expect(text).not.toContain('per side');
    }
  });

  it('run 20b - pure: the fact line names the side and says the held load and the volume of one rep (Per hand, each leg. 4 sets in 2 sessions, the latest 30 lb per hand (60 lb held, 120 lb a rep)); without a side it is exactly the d22 line; the side word follows the setup\'s stored fact, else the lift\'s default', () => {
    const figures = basisFigures(fromDisplayWeight(30, 'lb'), 'lb')!;
    expect(figures).toEqual({ weight: '30 lb', half: '15 lb', total: '60 lb', rep: '120 lb' });
    expect(formatBasisFactLine({ sets: 4, sessions: 2 }, figures, 'each leg')).toBe(
      'Per hand, each leg. 4 sets in 2 sessions, the latest 30 lb per hand (60 lb held, 120 lb a rep).',
    );
    expect(formatBasisFactLine({ sets: 1, sessions: 1 }, figures, 'each arm')).toBe(
      'Per hand, each arm. 1 set in 1 session, the latest 30 lb per hand (60 lb held, 120 lb a rep).',
    );
    expect(formatBasisFactLine({ sets: 4, sessions: 2 }, figures, 'each side')).toBe(
      'Per hand, each side. 4 sets in 2 sessions, the latest 30 lb per hand (60 lb held, 120 lb a rep).',
    );
    // Without a side (absent or null): the d22 line, word for word, with or without a rep figure.
    expect(formatBasisFactLine({ sets: 4, sessions: 2 }, figures)).toBe(
      'Per hand. 4 sets in 2 sessions, the latest 30 lb per hand (60 lb total).',
    );
    expect(formatBasisFactLine({ sets: 4, sessions: 2 }, figures, null)).toBe(
      'Per hand. 4 sets in 2 sessions, the latest 30 lb per hand (60 lb total).',
    );
    expect(formatBasisFactLine({ sets: 4, sessions: 2 }, { weight: '30 lb', total: '60 lb' })).toBe(
      'Per hand. 4 sets in 2 sessions, the latest 30 lb per hand (60 lb total).',
    );
    // The side word: the setup's stored sides fact (its latest row's), else the lift's default.
    const rowName = SYSTEM_EXERCISES_BY_SLUG['one-arm-dumbbell-row'].name;
    expect(relabelFactSideWord('Bulgarian Split Squat', null)).toBe('each leg');
    expect(relabelFactSideWord('Bulgarian Split Squat', { eachSide: null })).toBe('each leg');
    expect(relabelFactSideWord('Bulgarian Split Squat', { eachSide: true })).toBe('each leg');
    // A setup whose latest lift was logged both together stays the d22 line.
    expect(relabelFactSideWord('Bulgarian Split Squat', { eachSide: false })).toBeNull();
    expect(relabelFactSideWord(rowName, { eachSide: null })).toBe('each arm');
    expect(relabelFactSideWord('Leg Press', { eachSide: true })).toBe('each leg');
    expect(relabelFactSideWord('Leg Press', { eachSide: null })).toBeNull();
    expect(relabelFactSideWord('Lat Pulldown', { eachSide: null })).toBeNull();
    expect(relabelFactSideWord('Some Unknown Lift', { eachSide: null })).toBeNull();
  });

  it('run 20b - rendered: a stored false keeps the d22 fact line; the each-side fact line adds no row; at 375x667 and 390x844 the scroller keeps its size and the merge footer stays pinned outside it', async () => {
    // The setup's latest lift was logged both together: the d22 line, word for word.
    const together = await renderBasisSheet({
      setup: { ...BSS_PER_HAND, eachSide: false },
      setups: [{ ...BSS_PER_HAND, eachSide: false }],
    });
    expect(together.container.querySelector('[testid="relabel-basis-fact"]')?.textContent).toBe(
      'Per hand. 12 sets in 4 sessions, the latest 60 lb per hand (120 lb total).',
    );
    together.unmount();

    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(
      ok({ total: 4, liftsWithSets: 4 }),
    );
    const checkViewport = async (width: number, height: number, expectedNoMerge: number, expectedWithMergeGap: number) => {
      const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
        width,
        height,
        scale: 2,
        fontScale: 1,
      });
      try {
        const { container, unmount } = render(
          <Wrap>
            <SetupRelabelSheet
              open
              onOpenChange={() => {}}
              exerciseName="Bulgarian Split Squat"
              setup={BSS_PER_HAND}
              setups={[BSS_PER_HAND, { ...BSS_PER_HAND, key: 'bulgarian split squat|dumbbells', label: 'dumbbells', displayLabel: 'dumbbells' }]}
              unit="lb"
              onRelabeled={() => {}}
              testID="relabel"
            />
          </Wrap>,
        );
        await waitFor(() => {
          expect(container.querySelector('[testid="relabel-basis-fact"]')).not.toBeNull();
          expect(container.querySelector('[testid="relabel-meta"]')?.textContent).toContain('4 lifts');
        });
        // The each-side fact line: the words and the two figures, in the one fact row.
        const fact = container.querySelector('[testid="relabel-basis-fact"]')!;
        expect(fact.textContent).toBe(
          'Per hand, each leg. 12 sets in 4 sessions, the latest 60 lb per hand (120 lb held, 240 lb a rep).',
        );
        const scroll = container.querySelector('[testid="relabel-scroll"]')!;
        expect(container.querySelectorAll('scrollview').length).toBe(1);
        expect(scroll.contains(fact)).toBe(true);
        expect(flattenedStyle(scroll).maxHeight).toBe(expectedNoMerge);

        // Pick the merge target: the footer pins OUTSIDE the scroller and the scroller shrinks for it.
        fireEvent.click(container.querySelector('[testid="relabel-merge-option-0"]')!);
        const footer = container.querySelector('[testid="relabel-merge-footer"]')!;
        expect(footer).not.toBeNull();
        expect(scroll.contains(footer)).toBe(false);
        expect(flattenedStyle(scroll).maxHeight).toBe(expectedWithMergeGap);
        expect(expectedWithMergeGap).toBeLessThan(expectedNoMerge);
        unmount();
      } finally {
        spy.mockRestore();
      }
    };
    // The two setups lift the same weight, so the footer carries no weight-gap
    // line: its reserve is the base 72 plus the sentence 64. 375x667 (iPhone
    // SE): 446 without the footer, 310 with it; 390x844: 560, then 597 - 136 = 461.
    await checkViewport(375, 667, 446, 310);
    await checkViewport(390, 844, 560, 461);
  });

  it('hidden for a total basis, for an unknown basis, and while the read is pending', async () => {
    const readSpy = vi.spyOn(WorkoutService, 'readSetupLoadBasis');
    const totalRow = { ...BSS_PER_HAND, basis: 'total' as const };
    const { container, unmount } = render(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={() => {}}
          exerciseName="Lat Pulldown"
          setup={totalRow}
          setups={[totalRow]}
          unit="lb"
          onRelabeled={() => {}}
          testID="relabel"
        />
      </Wrap>,
    );
    expect(container.querySelector('[testid="relabel-basis-section"]')).toBeNull();
    expect(readSpy).not.toHaveBeenCalled();
    unmount();

    const weirdRow = { ...BSS_PER_HAND, basis: 'weird' as unknown as 'total' };
    const weird = render(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={() => {}}
          exerciseName="Lat Pulldown"
          setup={weirdRow}
          setups={[weirdRow]}
          unit="lb"
          onRelabeled={() => {}}
          testID="relabel"
        />
      </Wrap>,
    );
    expect(weird.container.querySelector('[testid="relabel-basis-section"]')).toBeNull();
    weird.unmount();

    // Pending read: the section prints nothing (silent loading).
    const deferred = makeDeferred<RepositoryResult<SetupLoadBasisSummary>>();
    vi.spyOn(WorkoutService, 'readSetupLoadBasis').mockReturnValue(deferred.promise);
    const pending = render(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={() => {}}
          exerciseName="Bulgarian Split Squat"
          setup={BSS_PER_HAND}
          setups={[BSS_PER_HAND]}
          unit="lb"
          onRelabeled={() => {}}
          testID="relabel"
        />
      </Wrap>,
    );
    expect(pending.container.querySelector('[testid="relabel-basis-section"]')).toBeNull();
    expect(pending.container.textContent?.toLowerCase()).not.toContain('loading');
    pending.unmount();
  });

  it('hidden for a setup with no sets', async () => {
    vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(ok({ total: 2, liftsWithSets: 0 }));
    vi.spyOn(WorkoutService, 'readSetupLoadBasis').mockResolvedValue(
      ok({ rows: 2, sessions: 2, sets: 0, bodyweightSets: 0 }),
    );
    const { container } = render(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={() => {}}
          exerciseName="Bulgarian Split Squat"
          setup={{ ...BSS_PER_HAND, lastWeightKg: null }}
          setups={[BSS_PER_HAND]}
          unit="lb"
          onRelabeled={() => {}}
          testID="relabel"
        />
      </Wrap>,
    );
    await waitFor(() => {
      expect(container.querySelector('[testid="relabel-meta"]')?.textContent).toContain('0 lifts');
    });
    expect(container.querySelector('[testid="relabel-basis-section"]')).toBeNull();
  });

  it('shows the explain line, the fact line with real figures, and both options with their two consequence lines; total leads', async () => {
    const { container } = await renderBasisSheet();
    const section = container.querySelector('[testid="relabel-basis-section"]')!;
    // run 16 — the section takes the same title as the setup sheet's.
    expect(section.querySelector('text')?.textContent).toBe('HOW YOU COUNT IT');
    expect(container.querySelector('[testid="relabel-basis-explain"]')?.textContent).toBe(
      'These sets were entered per hand: the number you typed was read as one of two equal weights and doubled.',
    );
    expect(container.querySelector('[testid="relabel-basis-fact"]')?.textContent).toBe(
      'Per hand, each leg. 12 sets in 4 sessions, the latest 60 lb per hand (120 lb held, 240 lb a rep).',
    );
    const options = Array.from(section.querySelectorAll('[testid^="relabel-basis-option-"]')).filter(
      (o) => !o.getAttribute('testid')?.endsWith('-title'),
    );
    expect(options.map((o) => o.getAttribute('testid'))).toEqual([
      'relabel-basis-option-total',
      'relabel-basis-option-half',
    ]);
    expect(container.querySelector('[testid="relabel-basis-option-total-title"]')?.textContent).toBe(
      'Read as totals',
    );
    expect(container.querySelector('[testid="relabel-basis-option-total"]')?.textContent).toBe(
      'Read as totals60 lb stays 60 lb and now reads as 60 lb total. Same for all 12 sets.Next sessions open on total: type the weight you carry.',
    );
    expect(container.querySelector('[testid="relabel-basis-option-half-title"]')?.textContent).toBe(
      'Keep per hand, halve the numbers',
    );
    expect(container.querySelector('[testid="relabel-basis-option-half"]')?.textContent).toBe(
      "Keep per hand, halve the numbers60 lb becomes 30 lb per hand (60 lb total). Same for all 12 sets.Next sessions open per hand: type one hand's weight.",
    );
    // Each option's consequence lines sit under its title in the meta style.
    for (const slug of ['total', 'half']) {
      const row = container.querySelector(`[testid="relabel-basis-option-${slug}"]`)!;
      const lines = row.querySelectorAll('text');
      expect(lines.length).toBe(3);
      const meta = flattenedStyle(lines[1]);
      expect(meta.fontSize).toBe(14);
      expect(flattenedStyle(lines[2]).fontSize).toBe(14);
    }
    // Nothing is picked: no plate yet, and the write was never called.
    expect(container.querySelector('[testid="relabel-basis-confirm"]')).toBeNull();
  });

  it('selection: picking an option makes it the red-selected row (title in red + check) and enables the plate; picking it again deselects', async () => {
    const { container } = await renderBasisSheet();
    const totalTitle = container.querySelector('[testid="relabel-basis-option-total-title"]')!;
    const halfTitle = container.querySelector('[testid="relabel-basis-option-half-title"]')!;
    expect(flattenedStyle(totalTitle).color).toBe(theme.colors.light.text);

    fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
    expect(flattenedStyle(totalTitle).color).toBe(theme.colors.light.brandText);
    expect(flattenedStyle(halfTitle).color).toBe(theme.colors.light.text);
    // The selected row wears the check, like the merge options.
    expect(container.querySelector('[testid="relabel-basis-option-total"] check')).not.toBeNull();
    expect(container.querySelector('[testid="relabel-basis-option-half"] check')).toBeNull();
    const plate = container.querySelector('[testid="relabel-basis-confirm"]')!;
    expect(plate.textContent).toBe('Change 12 sets');
    // The plate's words are sentence case in source (the style uppercases).
    expect(formatBasisPlateLabel(12, false)).toBe('Change 12 sets');

    fireEvent.click(container.querySelector('[testid="relabel-basis-option-half"]')!);
    expect(flattenedStyle(halfTitle).color).toBe(theme.colors.light.brandText);
    expect(flattenedStyle(totalTitle).color).toBe(theme.colors.light.text);

    fireEvent.click(container.querySelector('[testid="relabel-basis-option-half"]')!);
    expect(container.querySelector('[testid="relabel-basis-confirm"]')).toBeNull();
  });

  it('the armed plate: one tap arms ("Tap again to change 12 sets"), a second tap writes with the chosen mode; nothing is written on the first tap', async () => {
    const { container, changeSpy, onLoadBasisChanged } = await renderBasisSheet();
    changeSpy.mockResolvedValue(ok(trackedBasisResult('read-as-total')));

    fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
    const plate = container.querySelector('[testid="relabel-basis-confirm"]')!;
    expect(plate.textContent).toBe('Change 12 sets');

    await act(async () => {
      fireEvent.click(plate);
    });
    expect(changeSpy).not.toHaveBeenCalled();
    expect(container.querySelector('[testid="relabel-basis-confirm"]')?.textContent).toBe(
      'Tap again to change 12 sets',
    );

    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    expect(changeSpy).toHaveBeenCalledTimes(1);
    expect(changeSpy).toHaveBeenCalledWith('Bulgarian Split Squat', null, 'read-as-total');
    expect(onLoadBasisChanged).toHaveBeenCalledTimes(1);
  });

  it('a tap elsewhere (the other option) disarms the plate; 4 seconds disarm it', async () => {
    const { container, changeSpy } = await renderBasisSheet();
    vi.useFakeTimers();
    try {
      fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
      await act(async () => {
        fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
      });
      expect(container.querySelector('[testid="relabel-basis-confirm"]')?.textContent).toBe(
        'Tap again to change 12 sets',
      );

      // Tap the other option: the plate disarms (and now reads the half option).
      fireEvent.click(container.querySelector('[testid="relabel-basis-option-half"]')!);
      expect(container.querySelector('[testid="relabel-basis-confirm"]')?.textContent).toBe(
        'Change 12 sets',
      );
      await act(async () => {
        fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
      });
      expect(container.querySelector('[testid="relabel-basis-confirm"]')?.textContent).toBe(
        'Tap again to change 12 sets',
      );

      // 4 seconds later, disarmed without a tap.
      await act(async () => {
        vi.advanceTimersByTime(BASIS_ARM_WINDOW_MS);
      });
      expect(container.querySelector('[testid="relabel-basis-confirm"]')?.textContent).toBe(
        'Change 12 sets',
      );
      // A tap after the window arms again; still no write.
      await act(async () => {
        fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
      });
      expect(changeSpy).not.toHaveBeenCalled();
      expect(container.querySelector('[testid="relabel-basis-confirm"]')?.textContent).toBe(
        'Tap again to change 12 sets',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('offline: the sheet\'s offline line governs — no read, no section, no plate', async () => {
    useNetworkStore.getState().setOffline();
    const readSpy = vi.spyOn(WorkoutService, 'readSetupLoadBasis');
    const { container } = render(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={() => {}}
          exerciseName="Bulgarian Split Squat"
          setup={BSS_PER_HAND}
          setups={[BSS_PER_HAND]}
          unit="lb"
          onRelabeled={() => {}}
          testID="relabel"
        />
      </Wrap>,
    );
    expect(readSpy).not.toHaveBeenCalled();
    expect(container.querySelector('[testid="relabel-offline"]')?.textContent).toBe(
      'Offline. Reconnect to rename or merge setups.',
    );
    expect(container.querySelector('[testid="relabel-basis-section"]')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-confirm"]')).toBeNull();
  });

  it('the halve write: the result line says what happened with the figures captured at write time, UNDO restores every previous value and prints "Restored."', async () => {
    const { container, changeSpy, restoreSpy, onLoadBasisChanged, onLoadBasisRestored } =
      await renderBasisSheet();
    const result = trackedBasisResult('halve-numbers');
    changeSpy.mockResolvedValue(ok(result));
    restoreSpy.mockResolvedValue(ok(16));

    fireEvent.click(container.querySelector('[testid="relabel-basis-option-half"]')!);
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    expect(changeSpy).toHaveBeenCalledWith('Bulgarian Split Squat', null, 'halve-numbers');
    expect(onLoadBasisChanged).toHaveBeenCalledWith({
      mode: 'halve-numbers',
      exerciseName: 'Bulgarian Split Squat',
      setupLabel: null,
      result,
    });
    const resultLine = container.querySelector('[testid="relabel-basis-result"]')!;
    expect(resultLine).not.toBeNull();
    expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe(
      'Halved 12 sets. 60 lb is now 30 lb per hand.',
    );
    // The options and plate are gone; the section stays for the result.
    expect(container.querySelector('[testid="relabel-basis-option-total"]')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-confirm"]')).toBeNull();

    // UNDO: the exact snapshot goes back, the hosts hear it, "Restored." prints.
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-undo"]')!);
    });
    expect(restoreSpy).toHaveBeenCalledWith({
      mode: 'halve-numbers',
      changedRows: result.changedRows,
      changedSets: result.changedSets,
    });
    expect(onLoadBasisRestored).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe('Restored.');
    expect(container.querySelector('[testid="relabel-undo"]')).toBeNull();
  });

  it('the read-as-total result line; after the setup re-reads as total the section hides but the result and UNDO stay', async () => {
    const { container, changeSpy, rerender, restoreSpy } = await renderBasisSheet();
    changeSpy.mockResolvedValue(ok(trackedBasisResult('read-as-total')));
    restoreSpy.mockResolvedValue(ok(4));

    fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe(
      'Read 12 sets as totals. 60 lb is now 60 lb total.',
    );

    // The host's invalidation re-reads the setup on total: the section's
    // options were gone already; the result line and its UNDO remain.
    rerender(
      <Wrap>
        <SetupRelabelSheet
          open
          onOpenChange={() => {}}
          exerciseName="Bulgarian Split Squat"
          setup={{ ...BSS_PER_HAND, basis: 'total' }}
          setups={[BSS_PER_HAND]}
          unit="lb"
          onRelabeled={() => {}}
          testID="relabel"
        />
      </Wrap>,
    );
    expect(container.querySelector('[testid="relabel-basis-explain"]')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe(
      'Read 12 sets as totals. 60 lb is now 60 lb total.',
    );
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-undo"]')!);
    });
    expect(restoreSpy).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe('Restored.');
  });

  it('a failed write prints the honest error and keeps the choice; nothing is reported upward', async () => {
    const { container, changeSpy, onLoadBasisChanged } = await renderBasisSheet();
    changeSpy.mockResolvedValue(err('network down', RepositoryErrorCode.UNKNOWN));
    fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    expect(container.querySelector('[testid="relabel-basis-error"]')?.textContent).toBe(
      'Could not change these sets. Please try again.',
    );
    expect(onLoadBasisChanged).not.toHaveBeenCalled();
    expect(container.querySelector('[testid="relabel-basis-option-total-title"]')).not.toBeNull();
  });

  it('initialSection="load-basis" renders the section (the Floor\'s way in lands on it); the read asks for the setup\'s label', async () => {
    const { container, readSpy } = await renderBasisSheet({ initialSection: 'load-basis' });
    expect(readSpy).toHaveBeenCalledWith('Bulgarian Split Squat', null);
    expect(container.querySelector('[testid="relabel-basis-section"]')).not.toBeNull();
    expect(container.querySelector('[testid="relabel-basis-option-total"]')).not.toBeNull();
  });
});

// ── d26: the SESSIONS list scopes the fix ──────────────────────────────
// The owner's history: three sessions, newest first, every one checked.
// The newest logged 60 per hand, the one before 55, the oldest 50.

const BSS_READ: SetupLoadBasisRead = {
  rows: 3,
  sessions: 3,
  sets: 12,
  bodyweightSets: 0,
  sessionList: [
    { sessionId: 's-dec13', startedAt: '2026-12-13T10:00:00', sets: 4, weightedSets: 4, latestWeightKg: fromDisplayWeight(60, 'lb'), latestReps: 10 },
    { sessionId: 's-dec08', startedAt: '2026-12-08T18:00:00', sets: 5, weightedSets: 5, latestWeightKg: fromDisplayWeight(55, 'lb'), latestReps: 8 },
    { sessionId: 's-nov21', startedAt: '2026-11-21T09:00:00', sets: 3, weightedSets: 3, latestWeightKg: fromDisplayWeight(50, 'lb'), latestReps: 12 },
  ],
};

function sessionRows(container: HTMLElement) {
  const list = container.querySelector('[testid="relabel-basis-sessions"]')!;
  return Array.from(list.querySelectorAll('[testid^="relabel-basis-session-"]')).filter(
    (el) => !el.getAttribute('testid')?.endsWith('-toggle'),
  );
}

async function renderScopedSheet(read: SetupLoadBasisRead = BSS_READ, props: Partial<React.ComponentProps<typeof SetupRelabelSheet>> = {}) {
  const countSpy = vi.spyOn(WorkoutService, 'countSetupRows').mockResolvedValue(ok({ total: 3, liftsWithSets: 3 }));
  const readSpy = vi.spyOn(WorkoutService, 'readSetupLoadBasis').mockResolvedValue(ok(read));
  const changeSpy = vi.spyOn(WorkoutService, 'changeSetupLoadBasisTracked');
  const restoreSpy = vi.spyOn(WorkoutService, 'restoreSetupLoadBasis');
  const onLoadBasisChanged = vi.fn();
  const utils = render(
    <Wrap>
      <SetupRelabelSheet
        open
        onOpenChange={() => {}}
        exerciseName="Bulgarian Split Squat"
        setup={BSS_PER_HAND}
        setups={[BSS_PER_HAND]}
        unit="lb"
        onRelabeled={() => {}}
        onLoadBasisChanged={onLoadBasisChanged}
        testID="relabel"
        {...props}
      />
    </Wrap>,
  );
  // The fact line and the SESSIONS list land in one commit; a list-less read still prints the fact line.
  await waitFor(() => {
    expect(utils.container.querySelector('[testid="relabel-basis-fact"]')).not.toBeNull();
  });
  return { ...utils, countSpy, readSpy, changeSpy, restoreSpy, onLoadBasisChanged };
}

describe('d26 — SetupRelabelSheet: the SESSIONS list names every session the fix touches and scopes it', () => {
  it('pure copy: a session row\u2019s date and top set line; the scope\u2019s figures over the included sessions', () => {
    expect(formatBasisSessionDate('2026-12-13T10:00:00')).toBe('Sunday 13 December');
    expect(formatBasisSessionDate('')).toBe('');
    expect(formatBasisSessionLine(BSS_READ.sessionList![0], 'lb')).toBe('60 lb per hand · 4 sets');
    // kg prints to the app's tenth (formatWeight), as the merge gap line does.
    expect(formatBasisSessionLine(BSS_READ.sessionList![2], 'kg')).toBe('22.7 kg per hand · 3 sets');
    expect(formatBasisSessionLine({ sets: 2, weightedSets: 0, latestWeightKg: null }, 'lb')).toBe('2 sets, no weight');
    expect(scopeBasisFigures(BSS_READ.sessionList!, [])).toEqual({
      included: BSS_READ.sessionList,
      sets: 12,
      sessions: 3,
      latestWeightKg: fromDisplayWeight(60, 'lb'),
    });
    expect(scopeBasisFigures(BSS_READ.sessionList!, ['s-dec13'])).toMatchObject({
      sets: 8,
      sessions: 2,
      latestWeightKg: fromDisplayWeight(55, 'lb'),
    });
    expect(scopeBasisFigures(BSS_READ.sessionList!, ['s-dec13', 's-dec08', 's-nov21'])).toEqual({
      included: [],
      sets: 0,
      sessions: 0,
      latestWeightKg: null,
    });
    expect(LOAD_BASIS_NONE_PICKED).not.toContain('—');
    expect(LOAD_BASIS_NONE_PICKED).not.toContain('per side');
  });

  it('lists the sessions newest first, every one checked, with the receipt date and its top set in the display unit', async () => {
    const { container } = await renderScopedSheet();
    const rows = sessionRows(container);
    expect(rows.map((row) => row.getAttribute('testid'))).toEqual([
      'relabel-basis-session-s-dec13',
      'relabel-basis-session-s-dec08',
      'relabel-basis-session-s-nov21',
    ]);
    const dates = ['Sunday 13 December', 'Tuesday 8 December', 'Saturday 21 November'];
    const lines = ['60 lb per hand · 4 sets', '55 lb per hand · 5 sets', '50 lb per hand · 3 sets'];
    rows.forEach((row, i) => {
      const toggle = row.querySelector('[testid$="-toggle"]')!;
      expect(toggle.getAttribute('accessibilityrole')).toBe('checkbox');
      const texts = toggle.querySelectorAll('text');
      expect(texts[0].textContent).toBe(dates[i]);
      expect(texts[1].textContent).toBe(lines[i]);
      // Checked: the kit's checkbox item wears the check; the date is a
      // body line and the top set the muted meta style.
      expect(toggle.querySelector('check')).not.toBeNull();
      expect(flattenedStyle(texts[1]).fontSize).toBe(14);
    });
    // Under the fact line, above the options.
    const section = container.querySelector('[testid="relabel-basis-section"]')!;
    const order = ['relabel-basis-fact', 'relabel-basis-sessions', 'relabel-basis-option-total'].map(
      (id) => Array.from(section.querySelectorAll('[testid]')).indexOf(section.querySelector(`[testid="${id}"]`)!),
    );
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  it('all checked is exactly the read\u2019s text, and the write then names every session as its scope', async () => {
    const { container, changeSpy } = await renderScopedSheet();
    changeSpy.mockResolvedValue(ok(trackedBasisResult('read-as-total')));
    expect(container.querySelector('[testid="relabel-basis-fact"]')?.textContent).toBe(
      'Per hand, each leg. 12 sets in 3 sessions, the latest 60 lb per hand (120 lb held, 240 lb a rep).',
    );
    expect(container.querySelector('[testid="relabel-basis-option-total"]')?.textContent).toContain('Same for all 12 sets.');
    fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
    expect(container.querySelector('[testid="relabel-basis-confirm"]')?.textContent).toBe('Change 12 sets');
    fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    expect(changeSpy).toHaveBeenCalledWith('Bulgarian Split Squat', null, 'read-as-total', {
      sessionIds: ['s-dec13', 's-dec08', 's-nov21'],
    });
  });

  it('unchecking a session updates the fact line, both options and the plate count at once; re-checking restores them', async () => {
    const { container } = await renderScopedSheet();
    fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
    const plate = container.querySelector('[testid="relabel-basis-confirm"]')!;
    expect(plate.textContent).toBe('Change 12 sets');
    const newest = container.querySelector('[testid="relabel-basis-session-s-dec13-toggle"]')!;

    fireEvent.click(newest);
    expect(newest.querySelector('check')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-fact"]')?.textContent).toBe(
      'Per hand, each leg. 8 sets in 2 sessions, the latest 55 lb per hand (110 lb held, 220 lb a rep).',
    );
    expect(container.querySelector('[testid="relabel-basis-option-total"]')?.textContent).toBe(
      'Read as totals55 lb stays 55 lb and now reads as 55 lb total. Same for all 8 sets.Next sessions open on total: type the weight you carry.',
    );
    expect(container.querySelector('[testid="relabel-basis-option-half"]')?.textContent).toBe(
      "Keep per hand, halve the numbers55 lb becomes 27.5 lb per hand (55 lb total). Same for all 8 sets.Next sessions open per hand: type one hand's weight.",
    );
    expect(plate.textContent).toBe('Change 8 sets');
    // The other two stay checked.
    expect(container.querySelector('[testid="relabel-basis-session-s-dec08-toggle"] check')).not.toBeNull();

    fireEvent.click(newest);
    expect(container.querySelector('[testid="relabel-basis-fact"]')?.textContent).toBe(
      'Per hand, each leg. 12 sets in 3 sessions, the latest 60 lb per hand (120 lb held, 240 lb a rep).',
    );
    expect(plate.textContent).toBe('Change 12 sets');
  });

  it('unchecking a session disarms the plate: the next tap arms again, it never writes', async () => {
    const { container, changeSpy } = await renderScopedSheet();
    fireEvent.click(container.querySelector('[testid="relabel-basis-option-half"]')!);
    const plate = container.querySelector('[testid="relabel-basis-confirm"]')!;
    fireEvent.click(plate);
    expect(plate.textContent).toBe('Tap again to change 12 sets');
    fireEvent.click(container.querySelector('[testid="relabel-basis-session-s-nov21-toggle"]')!);
    expect(plate.textContent).toBe('Change 9 sets');
    fireEvent.click(plate);
    expect(plate.textContent).toBe('Tap again to change 9 sets');
    expect(changeSpy).not.toHaveBeenCalled();
  });

  it('every session unchecked: the fact line says so in plain words, the options and the plate are gone, the list stays to re-check from', async () => {
    const { container, changeSpy } = await renderScopedSheet();
    fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
    for (const id of ['s-dec13', 's-dec08', 's-nov21']) {
      fireEvent.click(container.querySelector(`[testid="relabel-basis-session-${id}-toggle"]`)!);
    }
    expect(container.querySelector('[testid="relabel-basis-fact"]')?.textContent).toBe(LOAD_BASIS_NONE_PICKED);
    expect(container.querySelector('[testid="relabel-basis-option-total"]')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-option-half"]')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-confirm"]')).toBeNull();
    expect(sessionRows(container)).toHaveLength(3);
    // Re-check one: the figures come back over that session alone.
    fireEvent.click(container.querySelector('[testid="relabel-basis-session-s-dec13-toggle"]')!);
    expect(container.querySelector('[testid="relabel-basis-fact"]')?.textContent).toBe(
      'Per hand, each leg. 4 sets in 1 session, the latest 60 lb per hand (120 lb held, 240 lb a rep).',
    );
    expect(container.querySelector('[testid="relabel-basis-confirm"]')?.textContent).toBe('Change 4 sets');
    expect(changeSpy).not.toHaveBeenCalled();
  });

  it('the write carries the included sessions as its scope and the result line counts what was written', async () => {
    const { container, changeSpy, onLoadBasisChanged } = await renderScopedSheet();
    changeSpy.mockResolvedValue(
      ok(trackedBasisResult('halve-numbers', { rows: 2, sessions: 2, sets: 9 })),
    );
    fireEvent.click(container.querySelector('[testid="relabel-basis-session-s-nov21-toggle"]')!);
    fireEvent.click(container.querySelector('[testid="relabel-basis-option-half"]')!);
    fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    await waitFor(() => {
      expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe(
        'Halved 9 sets. 60 lb is now 30 lb per hand.',
      );
    });
    expect(changeSpy).toHaveBeenCalledWith('Bulgarian Split Squat', null, 'halve-numbers', {
      sessionIds: ['s-dec13', 's-dec08'],
    });
    expect(onLoadBasisChanged).toHaveBeenCalledTimes(1);
  });

  it('a read that carries no session list keeps today\u2019s figures and passes no scope', async () => {
    const summary: SetupLoadBasisSummary = { rows: 3, sessions: 3, sets: 12, bodyweightSets: 0 };
    const { container, changeSpy } = await renderScopedSheet(summary);
    expect(container.querySelector('[testid="relabel-basis-sessions"]')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-fact"]')?.textContent).toBe(
      'Per hand, each leg. 12 sets in 3 sessions, the latest 60 lb per hand (120 lb held, 240 lb a rep).',
    );
    changeSpy.mockResolvedValue(ok(trackedBasisResult('read-as-total')));
    fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
    fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    expect(changeSpy).toHaveBeenCalledWith('Bulgarian Split Squat', null, 'read-as-total');
  });

  it('twelve sessions at 375x667: the list sits inside the one scroll, the scroll cap holds, and the plate is in that same scroll', async () => {
    const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({ width: 375, height: 667, scale: 2, fontScale: 1 });
    try {
      const twelve: SetupLoadBasisSession[] = Array.from({ length: 12 }, (_, i) => ({
        sessionId: `s-${i}`,
        startedAt: `2026-12-${String(13 - i).padStart(2, '0')}T10:00:00`,
        sets: 3,
        weightedSets: 3,
        latestWeightKg: fromDisplayWeight(60, 'lb'),
        latestReps: 10,
      }));
      const { container } = await renderScopedSheet({ ...BSS_READ, rows: 12, sessions: 12, sets: 36, sessionList: twelve });
      expect(sessionRows(container)).toHaveLength(12);
      expect(container.querySelectorAll('scrollview')).toHaveLength(1);
      const scroll = container.querySelector('[testid="relabel-scroll"]')!;
      expect(scroll.contains(container.querySelector('[testid="relabel-basis-sessions"]'))).toBe(true);
      expect(scroll.contains(container.querySelector('[testid="relabel-basis-option-total"]'))).toBe(true);
      // 375x667: 85% of the viewport is 566, less the 120 chrome reserve.
      expect(flattenedStyle(scroll).maxHeight).toBe(446);
      fireEvent.click(container.querySelector('[testid="relabel-basis-option-total"]')!);
      expect(scroll.contains(container.querySelector('[testid="relabel-basis-confirm"]'))).toBe(true);
      expect(flattenedStyle(scroll).maxHeight).toBe(446);
    } finally {
      spy.mockRestore();
    }
  });
});

// ── d25: every figure through the app's formatter, with its unit ───────
// The coordinator's read of d22: a 37.5 kg per-hand set printed as "38",
// with no unit, in the fact line, both options and both result lines.
// Now every load comes from formatWeight followed by the unit word, as
// the sheet's meta line prints — in kg and in lb alike. (The half of
// 37.5 kg is 18.75; the app's formatter carries one decimal, so it
// prints "18.8 kg" — never a hand-rolled round, whole or otherwise.)

describe('d25 — SetupRelabelSheet: every LOAD BASIS figure through the app\'s formatter with its unit', () => {
  const FIXTURE_KG = 37.5;

  it('pure copy: the figures in kg and in lb are formatWeight plus the unit word; the five strings as built', () => {
    const kg = basisFigures(FIXTURE_KG, 'kg')!;
    const lb = basisFigures(FIXTURE_KG, 'lb')!;
    expect(kg).toEqual({ weight: '37.5 kg', half: '18.8 kg', total: '75 kg', rep: '150 kg' });
    expect(lb).toEqual({ weight: '82.7 lb', half: '41.3 lb', total: '165.3 lb', rep: '330.7 lb' });
    // Each figure IS the app's formatter followed by the unit word.
    expect(kg).toEqual({
      weight: `${formatWeight(FIXTURE_KG, 'kg')} kg`,
      half: `${formatWeight(FIXTURE_KG / 2, 'kg')} kg`,
      total: `${formatWeight(FIXTURE_KG * 2, 'kg')} kg`,
      // run 20b - the volume load of one rep on an each-side lift: both sides counted.
      rep: `${formatWeight(FIXTURE_KG * 4, 'kg')} kg`,
    });
    expect(lb).toEqual({
      weight: `${formatWeight(FIXTURE_KG, 'lb')} lb`,
      half: `${formatWeight(FIXTURE_KG / 2, 'lb')} lb`,
      total: `${formatWeight(FIXTURE_KG * 2, 'lb')} lb`,
      rep: `${formatWeight(FIXTURE_KG * 4, 'lb')} lb`,
    });
    for (const figure of [...Object.values(kg), ...Object.values(lb)]) {
      expect(figure).toMatch(/^\d+(\.\d)? (kg|lb)$/);
      expect(figure).not.toContain('38');
    }
    // The half is the write's own halving (fromTotalLoadKg in 'per-side').
    expect(basisFigures(27.2155, 'kg')).toEqual({
      weight: '27.2 kg',
      half: `${formatWeight(fromTotalLoadKg(27.2155, 'per-side'), 'kg')} kg`,
      total: '54.4 kg',
      rep: '108.9 kg',
    });

    // kg.
    expect(formatBasisFactLine({ sets: 6, sessions: 1 }, kg)).toBe(
      'Per hand. 6 sets in 1 session, the latest 37.5 kg per hand (75 kg total).',
    );
    expect(formatBasisTotalOption(6, kg).first).toBe(
      '37.5 kg stays 37.5 kg and now reads as 37.5 kg total. Same for all 6 sets.',
    );
    expect(formatBasisHalfOption(6, kg).first).toBe(
      '37.5 kg becomes 18.8 kg per hand (37.5 kg total). Same for all 6 sets.',
    );
    expect(formatBasisResultText('read-as-total', 6, kg)).toBe(
      'Read 6 sets as totals. 37.5 kg is now 37.5 kg total.',
    );
    expect(formatBasisResultText('halve-numbers', 6, kg)).toBe(
      'Halved 6 sets. 37.5 kg is now 18.8 kg per hand.',
    );
    // lb.
    expect(formatBasisFactLine({ sets: 6, sessions: 1 }, lb)).toBe(
      'Per hand. 6 sets in 1 session, the latest 82.7 lb per hand (165.3 lb total).',
    );
    expect(formatBasisTotalOption(6, lb).first).toBe(
      '82.7 lb stays 82.7 lb and now reads as 82.7 lb total. Same for all 6 sets.',
    );
    expect(formatBasisHalfOption(6, lb).first).toBe(
      '82.7 lb becomes 41.3 lb per hand (82.7 lb total). Same for all 6 sets.',
    );
    expect(formatBasisResultText('read-as-total', 6, lb)).toBe(
      'Read 6 sets as totals. 82.7 lb is now 82.7 lb total.',
    );
    expect(formatBasisResultText('halve-numbers', 6, lb)).toBe(
      'Halved 6 sets. 82.7 lb is now 41.3 lb per hand.',
    );
  });

  it('rendered in kg with a 37.5 kg fixture: the fact line, both options and their accessibility labels, and both result lines carry the unit', async () => {
    const summary: SetupLoadBasisSummary = { rows: 1, sessions: 1, sets: 6, bodyweightSets: 0 };
    const { container, changeSpy, restoreSpy } = await renderScopedSheet(summary, {
      setup: { ...BSS_PER_HAND, lastWeightKg: FIXTURE_KG },
      unit: 'kg',
    });
    const fact = () => container.querySelector('[testid="relabel-basis-fact"]')?.textContent;
    const option = (slug: 'total' | 'half') =>
      container.querySelector(`[testid="relabel-basis-option-${slug}"]`)!;
    expect(fact()).toBe('Per hand, each leg. 6 sets in 1 session, the latest 37.5 kg per hand (75 kg held, 150 kg a rep).');
    expect(option('total').textContent).toBe(
      'Read as totals37.5 kg stays 37.5 kg and now reads as 37.5 kg total. Same for all 6 sets.Next sessions open on total: type the weight you carry.',
    );
    expect(option('total').getAttribute('aria-label')).toBe(
      'Read as totals. 37.5 kg stays 37.5 kg and now reads as 37.5 kg total. Same for all 6 sets. Next sessions open on total: type the weight you carry.',
    );
    expect(option('half').getAttribute('aria-label')).toBe(
      "Keep per hand, halve the numbers. 37.5 kg becomes 18.8 kg per hand (37.5 kg total). Same for all 6 sets. Next sessions open per hand: type one hand's weight.",
    );
    // The plate speaks in sets only; its words are unchanged.
    fireEvent.click(option('half'));
    expect(container.querySelector('[testid="relabel-basis-confirm"]')?.textContent).toBe('Change 6 sets');

    // The halve write: its result line carries the unit.
    changeSpy.mockResolvedValue(
      ok(trackedBasisResult('halve-numbers', { ...summary })),
    );
    fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe(
      'Halved 6 sets. 37.5 kg is now 18.8 kg per hand.',
    );

    // UNDO, then the read-as-total write from the returned section.
    restoreSpy.mockResolvedValue(ok(16));
    changeSpy.mockResolvedValue(
      ok(trackedBasisResult('read-as-total', { ...summary })),
    );
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-undo"]')!);
    });
    await waitFor(() => {
      expect(container.querySelector('[testid="relabel-basis-option-total"]')).not.toBeNull();
    });
    fireEvent.click(option('total'));
    fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe(
      'Read 6 sets as totals. 37.5 kg is now 37.5 kg total.',
    );
  });

  it('d25 — after UNDO the section returns under "Restored.": the read runs again and the explain line, the fact line and both options come back as soon as it answers', async () => {
    const { container, changeSpy, restoreSpy, readSpy } = await renderBasisSheet();
    const result = trackedBasisResult('halve-numbers');
    changeSpy.mockResolvedValue(ok(result));
    restoreSpy.mockResolvedValue(ok(16));
    fireEvent.click(container.querySelector('[testid="relabel-basis-option-half"]')!);
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-basis-confirm"]')!);
    });
    expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe(
      'Halved 12 sets. 60 lb is now 30 lb per hand.',
    );
    expect(readSpy).toHaveBeenCalledTimes(1);

    // The post-undo read is held back: "Restored." prints alone and
    // nothing of the old read stays on screen.
    const deferred = makeDeferred<RepositoryResult<SetupLoadBasisSummary>>();
    readSpy.mockReturnValue(deferred.promise);
    await act(async () => {
      fireEvent.click(container.querySelector('[testid="relabel-undo"]')!);
    });
    expect(readSpy).toHaveBeenCalledTimes(2);
    expect(readSpy).toHaveBeenLastCalledWith('Bulgarian Split Squat', null);
    expect(container.querySelector('[testid="relabel-basis-result-text"]')?.textContent).toBe('Restored.');
    expect(container.querySelector('[testid="relabel-basis-explain"]')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-fact"]')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-option-total"]')).toBeNull();
    expect(container.querySelector('[testid="relabel-basis-option-half"]')).toBeNull();

    // The read answers: the section is whole again under "Restored.".
    await act(async () => {
      deferred.resolve(ok(BSS_SUMMARY));
      await deferred.promise;
    });
    const section = container.querySelector('[testid="relabel-basis-section"]')!;
    const restored = container.querySelector('[testid="relabel-basis-result"]')!;
    const explain = container.querySelector('[testid="relabel-basis-explain"]')!;
    expect(restored.textContent).toBe('Restored.');
    expect(explain.textContent).toBe(LOAD_BASIS_EXPLAIN);
    expect(container.querySelector('[testid="relabel-basis-fact"]')?.textContent).toBe(
      'Per hand, each leg. 12 sets in 4 sessions, the latest 60 lb per hand (120 lb held, 240 lb a rep).',
    );
    expect(container.querySelector('[testid="relabel-basis-option-total"]')?.textContent).toBe(
      'Read as totals60 lb stays 60 lb and now reads as 60 lb total. Same for all 12 sets.Next sessions open on total: type the weight you carry.',
    );
    expect(container.querySelector('[testid="relabel-basis-option-half"]')?.textContent).toBe(
      "Keep per hand, halve the numbers60 lb becomes 30 lb per hand (60 lb total). Same for all 12 sets.Next sessions open per hand: type one hand's weight.",
    );
    // "Restored." sits above the returned body, inside the one section.
    expect(section.contains(restored)).toBe(true);
    expect(restored.compareDocumentPosition(explain) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The restore picks nothing and arms nothing.
    expect(container.querySelector('[testid="relabel-basis-confirm"]')).toBeNull();
  });
});
