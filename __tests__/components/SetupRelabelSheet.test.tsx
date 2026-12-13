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
  type SetupRelabelOutcome,
  type SetupRelabelRow,
  type SetupSentencePart,
} from '../../components/composed';
import { WorkoutService } from '../../services';
import { useNetworkStore } from '../../stores';
import { fromDisplayWeight, joinFacts } from '../../utils';
import type {
  RelabelCounts,
  RepositoryResult,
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
    expect(container.querySelector('[testid="result-undo"]')?.textContent).toBe('UNDO');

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
    expect(container.querySelector('[testid="result-undo"]')?.textContent).toBe('UNDO');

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
