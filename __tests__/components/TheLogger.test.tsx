// __tests__/components/TheLogger.test.tsx
// THE LOGGER under THE TIMETABLE: one live figure, one stepper adjusting the
// armed field, the full-bleed red rest band with ±15 s buttons, the next-set
// row, settled-rest clear, beyond-the-plan copy, constant-height exchange, and
// (d25) the "Fix past sets" link at the helper line's end, and (run 16)
// the helper line's action: the other count, one tap.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import * as RN from 'react-native';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import {
  TheLogger,
  BASIS_HINT_TEXT,
  BASIS_HINT_FIX_TEXT,
  BASIS_HINT_FIX_LINK_HEIGHT,
  BASIS_HINT_TOTAL_TEXT,
  BASIS_SWITCH_TO_TOTAL_TEXT,
  BASIS_SWITCH_TO_PER_HAND_TEXT,
  BASIS_NOTE_BOTH_HANDS_TEXT,
  BASIS_NOTE_ONE_HAND_TEXT,
  loggerBasisCaption,
  loggerLifterFigure,
  loggerCaption,
  loggerBasisHint,
  basisSwitchNote,
  loggerDockHeight,
  loggerHintHeight,
} from '../../components/composed/TheLogger';
import { theme } from '../../constants';
import { joinFacts, weightStep } from '../../utils';

function Wrap({ children }: { children: ReactNode }) {
  return <ThemeProvider>{children}</ThemeProvider>;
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

const base = {
  setNumber: 2,
  weight: 60,
  reps: 8,
  onLog: () => {},
  onChangeWeight: () => {},
  onChangeReps: () => {},
};

describe('TheLogger — one live figure, one stepper, and the red rest band', () => {
  it('renders one stepper for the armed field and switches it when tapping the other figure', () => {
    const onChangeWeight = vi.fn();
    const onChangeReps = vi.fn();
    const step = weightStep('kg');

    const { getByText, queryByText, getByLabelText, container } = render(
      <Wrap>
        <TheLogger
          {...base}
          onChangeWeight={onChangeWeight}
          onChangeReps={onChangeReps}
          testID="log"
        />
      </Wrap>,
    );

    // Weight is armed initially: one stepper shows the weight step, not reps.
    expect(getByText(`${step} kg`)).toBeTruthy();
    expect(getByText(`Step ${step} kg`)).toBeTruthy();
    expect(queryByText('1 rep')).toBeNull();

    // Armed weight figure is 112 with a 4px brand rule; unarmed reps is 40/500 muted.
    const weightText = container.querySelector('[testid="log-weight-tap"] text');
    const repsText = container.querySelector('[testid="log-reps-tap"] text');
    expect(flattenedStyle(weightText).fontSize).toBe(112);
    expect(flattenedStyle(repsText).fontSize).toBe(40);
    expect(flattenedStyle(repsText).fontWeight).toBe('500');
    const armedMark = container.querySelector('[testid="armed-field-mark"]');
    expect(flattenedStyle(armedMark).height).toBe(4);
    expect(flattenedStyle(armedMark).backgroundColor).toBe(theme.colors.light.brand);

    // Stepping adjusts weight.
    fireEvent.click(getByLabelText(`Increase weight by ${step} kilograms`));
    expect(onChangeWeight).toHaveBeenCalledWith(60 + step);
    expect(onChangeReps).not.toHaveBeenCalled();

    // Tapping reps swaps sizes and aims the single stepper at reps.
    fireEvent.click(container.querySelector('[testid="log-reps-tap"]') as HTMLElement);
    expect(getByText('1 rep')).toBeTruthy();
    expect(getByText('Step 1 rep')).toBeTruthy();
    expect(queryByText(`${step} kg`)).toBeNull();
    expect(flattenedStyle(container.querySelector('[testid="log-reps-tap"] text')).fontSize).toBe(112);
    expect(flattenedStyle(container.querySelector('[testid="log-weight-tap"] text')).fontSize).toBe(40);

    fireEvent.click(getByLabelText('Increase reps by 1 rep'));
    expect(onChangeReps).toHaveBeenCalledWith(9);
    fireEvent.click(getByLabelText('Decrease reps by 1 rep'));
    expect(onChangeReps).toHaveBeenCalledWith(7);
  });

  it('prints digits only, all four basis captions, plain target copy, beyond-the-plan, and no EARNED text', () => {
    // d22: a per-hand station says its total out loud once a weight is
    // set (60 here: 30 per hand × 2), in the display unit, whole.
    const cases = [
      { unit: 'lb' as const, loadBasis: 'per-side' as const, caption: 'lb per hand, 60 lb total', a11y: 'pounds per hand' },
      { unit: 'kg' as const, loadBasis: 'per-side' as const, caption: 'kg per hand, 60 kg total', a11y: 'kilograms per hand' },
      { unit: 'lb' as const, loadBasis: 'total' as const, caption: 'lb total', a11y: 'pounds' },
      { unit: 'kg' as const, loadBasis: 'total' as const, caption: 'kg total', a11y: 'kilograms' },
    ];

    for (const c of cases) {
      const { getByText, queryByText, container, unmount } = render(
        <Wrap>
          <TheLogger
            {...base}
            weight={30}
            reps={10}
            unit={c.unit}
            loadBasis={c.loadBasis}
            kickerTarget="target 10–12, reps climb"
            testID="log"
          />
        </Wrap>,
      );
      expect(getByText('30')).toBeTruthy();
      expect(queryByText('30s')).toBeNull();
      expect(getByText(c.caption)).toBeTruthy();
      expect(container.querySelector('[testid="log-kicker"]')?.textContent).toBe(
        joinFacts(['Set 2', 'target 10–12, reps climb']),
      );
      expect(queryByText(/EARNED/i)).toBeNull();
      expect(queryByText(/TGT/i)).toBeNull();
      expect(container.querySelector('[testid="log"]')?.getAttribute('accessibilitylabel')).toContain(
        c.a11y,
      );
      unmount();
    }

    const { container: extraContainer } = render(
      <Wrap>
        <TheLogger
          {...base}
          setNumber={4}
          plannedSets={3}
          rated
          kickerTarget="target 8–10"
          testID="log-extra"
        />
      </Wrap>,
    );
    // d24: "beyond the plan" is the rated read; unrated, the kicker asks.
    expect(extraContainer.querySelector('[testid="log-extra-kicker"]')?.textContent).toBe(
      joinFacts(['Set 4', 'beyond the plan']),
    );
  });

  // d24 — once every planned set is logged the kicker names the state: it
  // asks for the verdict while one is owed ("All sets done · rate the
  // weight", "rate the set" on a bodyweight station), and keeps today's
  // "beyond the plan" words once the verdict is given. Before the plan is
  // reached, nothing changes.
  it('d24 — the kicker: "All sets done · rate the weight" when complete and unrated, "rate the set" bodyweight, "beyond the plan" once rated, and the target before completion', () => {
    const kicker = (props: Partial<Parameters<typeof TheLogger>[0]>) => {
      const { container, unmount } = render(
        <Wrap>
          <TheLogger {...base} setNumber={3} plannedSets={2} kickerTarget="target 8–10" testID="log" {...props} />
        </Wrap>,
      );
      const text = container.querySelector('[testid="log-kicker"]')?.textContent ?? '';
      unmount();
      return text;
    };

    // Complete (set 3 of a 2-set plan) and unrated.
    expect(kicker({})).toBe(joinFacts(['All sets done', 'rate the weight']));
    // Complete and unrated on a bodyweight station.
    expect(kicker({ bodyweight: true })).toBe(joinFacts(['All sets done', 'rate the set']));
    // Complete and rated: today's words stand.
    expect(kicker({ rated: true })).toBe(joinFacts(['Set 3', 'beyond the plan']));
    expect(kicker({ rated: true, bodyweight: true })).toBe(joinFacts(['Set 3', 'beyond the plan']));
    // Not complete: the target kicker is untouched by the new props.
    expect(kicker({ setNumber: 1 })).toBe(joinFacts(['Set 1', 'target 8–10']));
    expect(kicker({ setNumber: 2, rated: false })).toBe(joinFacts(['Set 2', 'target 8–10']));
    // No plan (null): never "All sets done".
    expect(kicker({ plannedSets: null })).toBe(joinFacts(['Set 3', 'target 8–10']));
  });

  it('renders the full-bleed red rest band with Skip, clock dismiss, and ±15 s buttons while keeping next set editable', () => {
    const onDismiss = vi.fn();
    const onAdjust = vi.fn();
    const onChangeReps = vi.fn();

    const { getByText, getByLabelText, container } = render(
      <Wrap>
        <TheLogger
          {...base}
          weight={37.5}
          reps={10}
          rest={{ readout: '1:12', settled: false, onDismiss, onAdjust }}
          onChangeReps={onChangeReps}
          testID="log"
        />
      </Wrap>,
    );

    // Full-bleed red band geometry
    const band = container.querySelector('[testid="log-rest"]');
    expect(band).not.toBeNull();
    const bandStyle = flattenedStyle(band);
    expect(bandStyle.backgroundColor).toBe(theme.colors.light.brand);
    expect(bandStyle.marginHorizontal).toBe(-20);
    expect(bandStyle.borderRadius).toBe(0);

    // Row one: Rest and Skip
    expect(getByText('Rest')).toBeTruthy();
    expect(getByText('Skip')).toBeTruthy();
    fireEvent.click(container.querySelector('[testid="log-rest-skip"]') as HTMLElement);
    expect(onDismiss).toHaveBeenCalledTimes(1);

    // Row two: clock at mobileCounter (112) also dismisses rest
    const clock = container.querySelector('[testid="log-rest-readout"]');
    expect(clock?.textContent).toBe('1:12');
    expect(flattenedStyle(clock?.querySelector('text') ?? null).fontSize).toBe(112);
    fireEvent.click(clock as HTMLElement);
    expect(onDismiss).toHaveBeenCalledTimes(2);

    // Row three: Minus 15 s and Plus 15 s buttons (48 tall, 1px textOnBrand border, transparent fill)
    const minusBtn = container.querySelector('[testid="log-rest-minus-15"]') as HTMLElement;
    const plusBtn = container.querySelector('[testid="log-rest-plus-15"]') as HTMLElement;
    expect(flattenedStyle(minusBtn).height).toBe(48);
    expect(flattenedStyle(minusBtn).borderWidth).toBe(1);
    expect(flattenedStyle(minusBtn).borderColor).toBe(theme.colors.light.textOnBrand);
    expect(flattenedStyle(minusBtn).backgroundColor).toBe('transparent');
    expect(flattenedStyle(plusBtn).height).toBe(48);

    fireEvent.click(minusBtn);
    expect(onAdjust).toHaveBeenCalledWith(-15);
    fireEvent.click(plusBtn);
    expect(onAdjust).toHaveBeenCalledWith(15);

    // Next-set row below the band: 40/700 armed with 2px brand rule, 40/500 muted, stepper live mid-rest
    expect(getByText('Next set')).toBeTruthy();
    const armedMark = container.querySelector('[testid="armed-field-mark"]');
    expect(flattenedStyle(armedMark).height).toBe(2);
    expect(flattenedStyle(armedMark).backgroundColor).toBe(theme.colors.light.brand);
    expect(flattenedStyle(container.querySelector('[testid="log-weight-tap"] text')).fontSize).toBe(40);
    expect(flattenedStyle(container.querySelector('[testid="log-weight-tap"] text')).fontWeight).toBe('700');
    expect(flattenedStyle(container.querySelector('[testid="log-reps-tap"] text')).fontSize).toBe(40);
    expect(flattenedStyle(container.querySelector('[testid="log-reps-tap"] text')).fontWeight).toBe('500');

    // Arm reps mid-rest and step it with the one stepper
    fireEvent.click(container.querySelector('[testid="log-reps-tap"]') as HTMLElement);
    fireEvent.click(getByLabelText('Increase reps by 1 rep'));
    expect(onChangeReps).toHaveBeenCalledWith(11);
  });

  it('returns to the armed dock on rest settle with Rest finished · tap to clear, and keeps constant slot height', () => {
    const onDismiss = vi.fn();

    const armedRender = render(
      <Wrap>
        <TheLogger {...base} testID="a" />
      </Wrap>,
    );
    const armedHeight = flattenedStyle(
      armedRender.container.querySelector('[testid="a-exchange-slot"]'),
    ).height;
    armedRender.unmount();

    const restRender = render(
      <Wrap>
        <TheLogger
          {...base}
          rest={{ readout: '1:05', settled: false, onDismiss }}
          testID="r"
        />
      </Wrap>,
    );
    const restHeight = flattenedStyle(
      restRender.container.querySelector('[testid="r-exchange-slot"]'),
    ).height;
    restRender.unmount();

    const settledRender = render(
      <Wrap>
        <TheLogger
          {...base}
          rest={{ readout: '0:00', settled: true, onDismiss }}
          testID="s"
        />
      </Wrap>,
    );
    const settledHeight = flattenedStyle(
      settledRender.container.querySelector('[testid="s-exchange-slot"]'),
    ).height;

    expect(armedHeight).toBe(restHeight);
    expect(restHeight).toBe(settledHeight);

    const clearBtn = settledRender.container.querySelector('[testid="s-rest-readout"]') as HTMLElement;
    expect(clearBtn.textContent).toBe(joinFacts(['Rest finished', 'tap to clear']));
    fireEvent.click(clearBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    settledRender.unmount();
  });

  it('steps down counter (96/86), rest clock (84/79), and stepper (48 tall, 56 cells) when window height <= 667', () => {
    const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    try {
      const armedRender = render(
        <Wrap>
          <TheLogger {...base} testID="se" />
        </Wrap>,
      );

      const weightStyle = flattenedStyle(
        armedRender.container.querySelector('[testid="se-weight-tap"] text'),
      );
      expect(weightStyle.fontSize).toBe(96);
      expect(weightStyle.lineHeight).toBe(86);

      const stepperStyle = flattenedStyle(
        armedRender.container.querySelector('[testid="se-stepper"]'),
      );
      expect(stepperStyle.height).toBe(48);

      const decStyle = flattenedStyle(
        armedRender.container.querySelector('[testid="se-weight-dec"]'),
      );
      const incStyle = flattenedStyle(
        armedRender.container.querySelector('[testid="se-weight-inc"]'),
      );
      expect(decStyle.width).toBe(56);
      expect(incStyle.width).toBe(56);

      const armedSlotHeight = flattenedStyle(
        armedRender.container.querySelector('[testid="se-exchange-slot"]'),
      ).height;
      armedRender.unmount();

      const restRender = render(
        <Wrap>
          <TheLogger
            {...base}
            rest={{ readout: '1:15', settled: false, onDismiss: () => {} }}
            testID="se-rest"
          />
        </Wrap>,
      );

      const clockStyle = flattenedStyle(
        restRender.container.querySelector('[testid="se-rest-rest-readout"] text'),
      );
      expect(clockStyle.fontSize).toBe(84);
      expect(clockStyle.lineHeight).toBe(79);

      const restSlotHeight = flattenedStyle(
        restRender.container.querySelector('[testid="se-rest-exchange-slot"]'),
      ).height;
      expect(restSlotHeight).toBe(armedSlotHeight);
      restRender.unmount();
    } finally {
      spy.mockRestore();
    }
  });

  // ── d22: the Floor says the total out loud on a per-hand station ──────

  it('d22 — caption: "{unit} per hand" unarmed, "{unit} per hand, {total} {unit} total" once a weight is set; total stations keep "{unit} total"', () => {
    expect(loggerBasisCaption('lb', 'per-side', null)).toBe('lb per hand');
    expect(loggerBasisCaption('kg', 'per-side', null)).toBe('kg per hand');
    expect(loggerBasisCaption('lb', 'per-side', 60)).toBe('lb per hand, 120 lb total');
    expect(loggerBasisCaption('lb', 'per-side', 30)).toBe('lb per hand, 60 lb total');
    expect(loggerBasisCaption('kg', 'per-side', 27.5)).toBe('kg per hand, 55 kg total');
    expect(loggerBasisCaption('lb', 'total', 60)).toBe('lb total');
    expect(loggerBasisCaption('kg', 'total', null)).toBe('kg total');
    // Never the old words on screen.
    expect(loggerBasisCaption('lb', 'per-side', 60)).not.toContain('per side');

    const unarmed = render(
      <Wrap>
        <TheLogger {...base} weight={null} unit="lb" loadBasis="per-side" testID="u" />
      </Wrap>,
    );
    expect(unarmed.container.querySelector('[testid="u-basis-caption"]')?.textContent).toBe(
      'lb per hand',
    );
    unarmed.unmount();

    const armed = render(
      <Wrap>
        <TheLogger {...base} weight={60} unit="lb" loadBasis="per-side" testID="a" />
      </Wrap>,
    );
    expect(armed.container.querySelector('[testid="a-basis-caption"]')?.textContent).toBe(
      'lb per hand, 120 lb total',
    );
    // Same label style (the eyebrow), one line, never truncating.
    const captionStyle = flattenedStyle(armed.container.querySelector('[testid="a-basis-caption"]'));
    expect(captionStyle.fontSize).toBe(12);
    expect(captionStyle.letterSpacing).toBe(1.1);
    expect(armed.container.querySelector('[testid="a-basis-caption"]')?.getAttribute('numberoflines')).toBeNull();
    armed.unmount();
  });

  it('d22 — the helper line shows on per-hand stations in every state (armed, rest, settled) and never on total stations', () => {
    const perSide = render(
      <Wrap>
        <TheLogger {...base} weight={60} unit="lb" loadBasis="per-side" testID="p" />
      </Wrap>,
    );
    const hint = perSide.container.querySelector('[testid="stage-basis-hint"]');
    expect(hint?.textContent).toBe(BASIS_HINT_TEXT);
    expect(hint?.textContent).toBe("You type one hand's weight. Two are carried.");
    const hintStyle = flattenedStyle(hint);
    // The kit's meta style, muted ink, one line (never truncating).
    expect(hintStyle.fontSize).toBe(14);
    expect(hintStyle.fontWeight).toBe('500');
    expect(hint?.getAttribute('numberoflines')).toBeNull();
    expect(hintStyle.color).toBe(theme.colors.light.textMuted);
    // In the armed dock the hint sits under the exchange slot, above the stepper.
    const slot = perSide.container.querySelector('[testid="p-exchange-slot"]')!;
    const stepper = perSide.container.querySelector('[testid="p-stepper"]')!;
    expect(slot.compareDocumentPosition(hint!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hint!.compareDocumentPosition(stepper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    perSide.unmount();

    const rest = render(
      <Wrap>
        <TheLogger
          {...base}
          loadBasis="per-side"
          rest={{ readout: '1:12', settled: false, onDismiss: () => {} }}
          testID="r"
        />
      </Wrap>,
    );
    expect(rest.container.querySelector('[testid="stage-basis-hint"]')?.textContent).toBe(BASIS_HINT_TEXT);
    rest.unmount();

    const settled = render(
      <Wrap>
        <TheLogger
          {...base}
          loadBasis="per-side"
          rest={{ readout: '0:00', settled: true, onDismiss: () => {} }}
          testID="s"
        />
      </Wrap>,
    );
    expect(settled.container.querySelector('[testid="stage-basis-hint"]')).not.toBeNull();
    settled.unmount();

    const total = render(
      <Wrap>
        <TheLogger {...base} loadBasis="total" testID="t" />
      </Wrap>,
    );
    expect(total.container.querySelector('[testid="stage-basis-hint"]')).toBeNull();
    expect(total.container.querySelector('[testid="t-basis-hint-slot"]')).toBeNull();
  });

  it('d22 — the step caption states its basis on a per-hand station ("Step 2.5 kg per hand"); the stepper cell keeps its step', () => {
    const { container, getByText } = render(
      <Wrap>
        <TheLogger {...base} unit="kg" loadBasis="per-side" testID="st" />
      </Wrap>,
    );
    expect(container.querySelector('[testid="st-step-hint"]')?.textContent).toBe('Step 2.5 kg per hand');
    expect(getByText('2.5 kg')).toBeTruthy();
    // With reps armed the step caption is the rep step, as before.
    fireEvent.click(container.querySelector('[testid="st-reps-tap"]') as HTMLElement);
    expect(container.querySelector('[testid="st-step-hint"]')?.textContent).toBe('Step 1 rep');
  });

  it('d22 — the dock at 375: its whole height in armed and rest states with the hint, and the slot never changes', () => {
    // 375x667 (compact): slot 213 + chrome 134 = 347 on a total station;
    // the helper line adds 19 on a per-hand station (366). The dock is
    // pinned under a flex scroller, so the Log set plate sits at `dock`
    // from the bottom whatever the screen — never scrolled away.
    expect(loggerDockHeight(667, 'total')).toEqual({ compact: true, dock: 347 });
    expect(loggerDockHeight(667, 'per-side')).toEqual({ compact: true, dock: 366 });
    expect(loggerDockHeight(844, 'total')).toEqual({ compact: false, dock: 377 });
    expect(loggerDockHeight(844, 'per-side')).toEqual({ compact: false, dock: 396 });

    const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    try {
      const armed = render(
        <Wrap>
          <TheLogger {...base} unit="lb" loadBasis="per-side" testID="h" />
        </Wrap>,
      );
      const slotHeight = flattenedStyle(armed.container.querySelector('[testid="h-exchange-slot"]')).height;
      const hintHeight = flattenedStyle(armed.container.querySelector('[testid="h-basis-hint-slot"]')).minHeight;
      expect(slotHeight).toBe(213);
      expect(hintHeight).toBe(19);
      expect(armed.container.querySelector('[testid="h-log"]')).not.toBeNull();
      armed.unmount();

      const rest = render(
        <Wrap>
          <TheLogger
            {...base}
            unit="lb"
            loadBasis="per-side"
            rest={{ readout: '1:12', settled: false, onDismiss: () => {} }}
            testID="hr"
          />
        </Wrap>,
      );
      // Rest repaints inside the same slot: the dock does not move.
      expect(flattenedStyle(rest.container.querySelector('[testid="hr-exchange-slot"]')).height).toBe(slotHeight);
      expect(flattenedStyle(rest.container.querySelector('[testid="hr-basis-hint-slot"]')).minHeight).toBe(19);
      expect(rest.container.querySelector('[testid="hr-log"]')).not.toBeNull();
      rest.unmount();
    } finally {
      spy.mockRestore();
    }
  });
});

// ── d25: the way in from the gym floor ────────────────────────────────
// The helper line is where a lifter notices the per-hand problem; with a
// way in (the setup has logged per-hand rows) it ends in a "Fix past
// sets" link in the kit's link grammar: ink, underlined, the same type
// size, sentence case, a 44px target (the register row's link).

describe('TheLogger — d25 the helper line ends in "Fix past sets" when the setup can be fixed', () => {
  it('shows the link only on a per-hand station with the flag and the handler; the line reads exactly as before otherwise', () => {
    const onFixPastSets = vi.fn();
    const without = [
      { loadBasis: 'per-side' as const },
      { loadBasis: 'per-side' as const, canFixPastSets: true },
      { loadBasis: 'total' as const, canFixPastSets: true, onFixPastSets },
    ];
    for (const props of without) {
      const { container, unmount } = render(
        <Wrap>
          <TheLogger {...base} {...props} testID="n" />
        </Wrap>,
      );
      expect(container.querySelector('[testid="stage-basis-hint-fix"]')).toBeNull();
      // A per-hand station keeps its plain sentence; a total station has no line at all.
      expect(container.querySelector('[testid="stage-basis-hint"]')?.textContent ?? null).toBe(
        props.loadBasis === 'per-side' ? BASIS_HINT_TEXT : null,
      );
      unmount();
    }
  });

  it('the link: role link, the sentence then "Fix past sets" in ink and underlined at the meta type size, a 44px target, and one call per tap — in the armed dock and in the rest band', () => {
    const onFixPastSets = vi.fn();
    const armed = render(
      <Wrap>
        <TheLogger
          {...base}
          unit="lb"
          loadBasis="per-side"
          canFixPastSets
          onFixPastSets={onFixPastSets}
          testID="f"
        />
      </Wrap>,
    );
    const link = armed.container.querySelector('[testid="stage-basis-hint-fix"]')!;
    expect(link).not.toBeNull();
    expect(link.getAttribute('accessibilityrole')).toBe('link');
    expect(link.getAttribute('role')).toBe('link');
    // The sentence stays whole and the link is its last words; the line never truncates.
    const sentence = armed.container.querySelector('[testid="stage-basis-hint"]')!;
    expect(sentence.textContent).toBe(`${BASIS_HINT_TEXT} ${BASIS_HINT_FIX_TEXT}`);
    expect(sentence.textContent).toBe("You type one hand's weight. Two are carried. Fix past sets");
    expect(sentence.getAttribute('numberoflines')).toBeNull();
    const word = armed.container.querySelector('[testid="stage-basis-hint-fix-word"]')!;
    expect(word.textContent).toBe('Fix past sets');
    const wordStyle = flattenedStyle(word);
    expect(wordStyle.textDecorationLine).toBe('underline');
    expect(wordStyle.color).toBe(theme.colors.light.text);
    expect(wordStyle.fontSize).toBeUndefined();
    // Same type size as the sentence: the kit's meta style.
    const sentenceStyle = flattenedStyle(sentence);
    expect(sentenceStyle.fontSize).toBe(14);
    expect(sentenceStyle.fontWeight).toBe('500');
    // The kit's link target: the whole line, 44 tall.
    expect(flattenedStyle(link).minHeight).toBe(BASIS_HINT_FIX_LINK_HEIGHT);
    expect(BASIS_HINT_FIX_LINK_HEIGHT).toBe(44);
    // In the helper slot, between the exchange slot and the stepper, as before.
    const slot = armed.container.querySelector('[testid="f-basis-hint-slot"]')!;
    const stepper = armed.container.querySelector('[testid="f-stepper"]')!;
    expect(slot.contains(link)).toBe(true);
    expect(slot.compareDocumentPosition(stepper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(link);
    expect(onFixPastSets).toHaveBeenCalledTimes(1);
    armed.unmount();

    const rest = render(
      <Wrap>
        <TheLogger
          {...base}
          unit="lb"
          loadBasis="per-side"
          canFixPastSets
          onFixPastSets={onFixPastSets}
          rest={{ readout: '1:12', settled: false, onDismiss: () => {} }}
          testID="r"
        />
      </Wrap>,
    );
    const restLink = rest.container.querySelector('[testid="stage-basis-hint-fix"]')!;
    expect(restLink).not.toBeNull();
    expect(restLink.textContent).toBe(`${BASIS_HINT_TEXT} ${BASIS_HINT_FIX_TEXT}`);
    fireEvent.click(restLink);
    expect(onFixPastSets).toHaveBeenCalledTimes(2);
    rest.unmount();
  });

  it('the dock at 375 with the link: the helper line is 44 tall (the link target) and the dock height says so; the Log set plate stays', () => {
    // 375x667 (compact): slot 213 + chrome 134 = 347 on a total station;
    // the helper line adds 19, or 44 with the link (391). At 390x844:
    // 377 + 19 = 396, or 421 with the link.
    expect(loggerDockHeight(667, 'per-side', true)).toEqual({ compact: true, dock: 391 });
    expect(loggerDockHeight(844, 'per-side', true)).toEqual({ compact: false, dock: 421 });
    expect(loggerDockHeight(667, 'per-side', false)).toEqual({ compact: true, dock: 366 });
    expect(loggerDockHeight(667, 'total', true)).toEqual({ compact: true, dock: 347 });

    const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    try {
      const withLink = render(
        <Wrap>
          <TheLogger
            {...base}
            unit="lb"
            loadBasis="per-side"
            canFixPastSets
            onFixPastSets={() => {}}
            testID="l"
          />
        </Wrap>,
      );
      const link = withLink.container.querySelector('[testid="stage-basis-hint-fix"]')!;
      expect(flattenedStyle(link).minHeight).toBe(44);
      // The slot's own floor is the one meta line; the link box sets the height.
      expect(flattenedStyle(withLink.container.querySelector('[testid="l-basis-hint-slot"]')).minHeight).toBe(19);
      // The exchange slot is untouched: the rest band repaints inside it.
      expect(flattenedStyle(withLink.container.querySelector('[testid="l-exchange-slot"]')).height).toBe(213);
      const log = withLink.container.querySelector('[testid="l-log"]')!;
      expect(log).not.toBeNull();
      const stepper = withLink.container.querySelector('[testid="l-stepper"]')!;
      expect(link.compareDocumentPosition(stepper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(stepper.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      withLink.unmount();
    } finally {
      spy.mockRestore();
    }
  });
});

// ── run 16: the helper line's action — the other count, one tap ──────
// On a per-hand station, and on a total station of a lift that takes two
// implements, the helper line ends in the action (Count both hands
// instead / Count one hand instead) when the host can switch: the kit's
// link grammar (ink, underlined, the same type size, sentence case), a
// 44px target, role button labelled with its words. Every other station
// prints neither the line nor the action. run 16b: the two links sit in
// one wrapping row of their own, below the sentence, the action first.

describe('TheLogger — run 16 the helper line ends in the action when the host can switch', () => {
  const actionGrammar = (el: Element, words: string) => {
    expect(el.getAttribute('accessibilityrole')).toBe('button');
    expect(el.getAttribute('accessibilitylabel')).toBe(words);
    expect(flattenedStyle(el).minHeight).toBe(44);
    const word = el.querySelector('[testid$="-switch-word"]')!;
    expect(word.textContent).toBe(words);
    const wordStyle = flattenedStyle(word);
    expect(wordStyle.textDecorationLine).toBe('underline');
    expect(wordStyle.color).toBe(theme.colors.light.text);
    // The same type size as the sentence: the kit's meta style (run 16b: the
    // word is its own text now, so it carries the size itself).
    expect(wordStyle.fontSize).toBe(14);
    expect(wordStyle.fontWeight).toBe('500');
  };

  it('pure: the line per basis — per hand always, total on a two-implement lift, nothing elsewhere; no action without a switch', () => {
    expect(loggerBasisHint('per-side', false, true)).toEqual({
      text: BASIS_HINT_TEXT,
      action: { words: BASIS_SWITCH_TO_TOTAL_TEXT, to: 'total' },
    });
    expect(loggerBasisHint('per-side', true, false)).toEqual({ text: BASIS_HINT_TEXT, action: null });
    expect(loggerBasisHint('total', true, true)).toEqual({
      text: BASIS_HINT_TOTAL_TEXT,
      action: { words: BASIS_SWITCH_TO_PER_HAND_TEXT, to: 'per-side' },
    });
    expect(loggerBasisHint('total', true, false)).toEqual({ text: BASIS_HINT_TOTAL_TEXT, action: null });
    // A total station of a machine, cable, barbell or single-implement lift: nothing.
    expect(loggerBasisHint('total', false, true)).toBeNull();
    expect(loggerBasisHint('total', false, false)).toBeNull();
    // The strings, as shipped.
    expect(BASIS_HINT_TOTAL_TEXT).toBe('You type the weight both hands carry.');
    expect(BASIS_SWITCH_TO_TOTAL_TEXT).toBe('Count both hands instead');
    expect(BASIS_SWITCH_TO_PER_HAND_TEXT).toBe('Count one hand instead');
    expect(BASIS_NOTE_BOTH_HANDS_TEXT).toBe('Now counting both hands.');
    expect(BASIS_NOTE_ONE_HAND_TEXT).toBe('Now counting one hand.');
    expect(basisSwitchNote('total')).toBe(BASIS_NOTE_BOTH_HANDS_TEXT);
    expect(basisSwitchNote('per-side')).toBe(BASIS_NOTE_ONE_HAND_TEXT);
  });

  it('a per-hand station: the sentence then "Count both hands instead", role button labelled with its words, one call per tap with total', () => {
    const onSwitchBasis = vi.fn();
    const { container, unmount } = render(
      <Wrap>
        <TheLogger {...base} unit="lb" loadBasis="per-side" onSwitchBasis={onSwitchBasis} testID="a" />
      </Wrap>,
    );
    const link = container.querySelector('[testid="stage-basis-hint-switch"]')!;
    expect(link).not.toBeNull();
    actionGrammar(link, 'Count both hands instead');
    // run 16b: the sentence is its own text node; the action's words are the link's, in the row below it.
    const sentence = container.querySelector('[testid="stage-basis-hint"]')!;
    expect(sentence.textContent).toBe(BASIS_HINT_TEXT);
    expect(
      sentence.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // No "Fix past sets" here: the fix link is not offered, and the row is the action's own.
    expect(container.querySelector('[testid="stage-basis-hint-fix"]')).toBeNull();
    expect(container.querySelector('[testid="stage-basis-hint-row"]')).not.toBeNull();
    fireEvent.click(link);
    expect(onSwitchBasis).toHaveBeenCalledTimes(1);
    expect(onSwitchBasis).toHaveBeenCalledWith('total');
    unmount();
  });

  it('a total station of a two-implement lift: "You type the weight both hands carry." then "Count one hand instead", switching to per hand', () => {
    const onSwitchBasis = vi.fn();
    const { container, unmount } = render(
      <Wrap>
        <TheLogger {...base} unit="lb" loadBasis="total" twoImplements onSwitchBasis={onSwitchBasis} testID="b" />
      </Wrap>,
    );
    const link = container.querySelector('[testid="stage-basis-hint-switch"]')!;
    actionGrammar(link, 'Count one hand instead');
    // run 16b: the sentence is its own text node above the links row.
    expect(container.querySelector('[testid="stage-basis-hint"]')?.textContent).toBe(BASIS_HINT_TOTAL_TEXT);
    expect(container.querySelector('[testid="stage-basis-hint-switch-word"]')?.textContent).toBe(
      BASIS_SWITCH_TO_PER_HAND_TEXT,
    );
    fireEvent.click(link);
    expect(onSwitchBasis).toHaveBeenCalledWith('per-side');
    unmount();
  });

  it('every other station prints neither the line nor the action: total without two implements, total with a locked basis, and no handler', () => {
    const cases: Array<Partial<Parameters<typeof TheLogger>[0]>> = [
      { loadBasis: 'total' },
      // A handler alone never makes the line: a total station of a machine, a cable,
      // a barbell or a single-implement lift (twoImplements false) prints nothing.
      { loadBasis: 'total', onSwitchBasis: () => {} },
      // Per hand without a handler: the sentence stays, the action never shows.
      { loadBasis: 'per-side' },
    ];
    for (const props of cases) {
      const { container, unmount } = render(
        <Wrap>
          <TheLogger {...base} {...props} testID="n" />
        </Wrap>,
      );
      expect(container.querySelector('[testid="stage-basis-hint-switch"]')).toBeNull();
      expect(container.querySelector('[testid="stage-basis-hint-fix"]')).toBeNull();
      unmount();
    }
    // A total station with no handler and no two implements: no line at all.
    const plain = render(
      <Wrap>
        <TheLogger {...base} loadBasis="total" testID="p" />
      </Wrap>,
    );
    expect(plain.container.querySelector('[testid="p-basis-hint-slot"]')).toBeNull();
    plain.unmount();
  });

  it('with both links: ONE row, the action first, then "Fix past sets" (role link, unchanged); each fires its own handler', () => {
    const onSwitchBasis = vi.fn();
    const onFixPastSets = vi.fn();
    const { container } = render(
      <Wrap>
        <TheLogger
          {...base}
          unit="lb"
          loadBasis="per-side"
          canFixPastSets
          onFixPastSets={onFixPastSets}
          onSwitchBasis={onSwitchBasis}
          testID="c"
        />
      </Wrap>,
    );
    const row = container.querySelector('[testid="stage-basis-hint-row"]')!;
    expect(flattenedStyle(row).minHeight).toBe(44);
    expect(flattenedStyle(row).flexDirection).toBe('row');
    const action = container.querySelector('[testid="stage-basis-hint-switch"]')!;
    const fix = container.querySelector('[testid="stage-basis-hint-fix"]')!;
    expect(row.contains(action)).toBe(true);
    expect(row.contains(fix)).toBe(true);
    expect(action.compareDocumentPosition(fix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fix.getAttribute('accessibilityrole')).toBe('link');
    expect(container.querySelector('[testid="stage-basis-hint-fix-word"]')?.textContent).toBe(BASIS_HINT_FIX_TEXT);
    fireEvent.click(action);
    expect(onSwitchBasis).toHaveBeenCalledTimes(1);
    expect(onFixPastSets).not.toHaveBeenCalled();
    fireEvent.click(fix);
    expect(onFixPastSets).toHaveBeenCalledTimes(1);
    expect(onSwitchBasis).toHaveBeenCalledTimes(1);
  });

  it('the dock height with the action: one 44px row on a per-hand station and on a two-implement total station; a plain total station unchanged', () => {
    // 375x667: 347 + 19 = 366, with the link 391; 390x844: 377 + 19 = 396, with the link 421.
    // With the action (run 16b): the sentence's line(s) + one 44px links row, 63 or 82.
    expect(loggerDockHeight(667, 'per-side', true)).toEqual({ compact: true, dock: 391 });
    expect(loggerDockHeight(844, 'per-side', true)).toEqual({ compact: false, dock: 421 });
    expect(loggerDockHeight(667, 'total', false, true)).toEqual({ compact: true, dock: 366 });
    expect(loggerDockHeight(667, 'total', true, true, true)).toEqual({ compact: true, dock: 410 });
    expect(loggerDockHeight(844, 'total', true, true, true)).toEqual({ compact: false, dock: 440 });
    expect(loggerDockHeight(667, 'total')).toEqual({ compact: true, dock: 347 });
    expect(loggerDockHeight(844, 'total')).toEqual({ compact: false, dock: 377 });

    const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    try {
      const { container } = render(
        <Wrap>
          <TheLogger {...base} unit="lb" loadBasis="total" twoImplements onSwitchBasis={() => {}} testID="d" />
        </Wrap>,
      );
      expect(flattenedStyle(container.querySelector('[testid="stage-basis-hint-row"]')).minHeight).toBe(44);
      expect(flattenedStyle(container.querySelector('[testid="d-exchange-slot"]')).height).toBe(213);
      expect(container.querySelector('[testid="d-log"]')).not.toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});

// ── run 16b: the helper line is a column of two rows ─────────────────
// On real phones the one row of run 16 (the sentence, then the action
// inside the same text) ran to the edge and cut the action's words. When
// the action shows, the sentence is its own wrapping text node and the
// links sit in a wrapping 44px row below it, the action first; nothing
// clips at 320, 375 or 390 wide. With no action the line is exactly the
// pre-run-16 line: the sentence and its "Fix past sets" link. The row
// has no border, no background, and keeps the kit's focus ring.

describe('TheLogger - run 16b the helper line is a column of two rows, never one row of two texts', () => {
  const noBorder = (el: Element) => {
    const style = flattenedStyle(el);
    for (const prop of [
      'borderWidth',
      'borderTopWidth',
      'borderBottomWidth',
      'borderLeftWidth',
      'borderRightWidth',
      'backgroundColor',
      'outlineWidth',
    ]) {
      expect(style[prop], `${el.getAttribute('testid')}: ${prop}`).toBeUndefined();
    }
  };
  const bothLinks = (onSwitchBasis: (next: 'total' | 'per-side') => void, onFixPastSets: () => void) => (
    <Wrap>
      <TheLogger
        {...base}
        unit="lb"
        loadBasis="per-side"
        canFixPastSets
        onFixPastSets={onFixPastSets}
        onSwitchBasis={onSwitchBasis}
        testID="w"
      />
    </Wrap>
  );

  it('with both links: the sentence is one text node of its own and the two links sit in their own row below it, the action first; the row wraps and has no border', () => {
    const onSwitchBasis = vi.fn();
    const onFixPastSets = vi.fn();
    const { container } = render(bothLinks(onSwitchBasis, onFixPastSets));
    const slot = container.querySelector('[testid="w-basis-hint-slot"]')!;
    const sentence = container.querySelector('[testid="stage-basis-hint"]')!;
    const row = container.querySelector('[testid="stage-basis-hint-row"]')!;
    const action = container.querySelector('[testid="stage-basis-hint-switch"]')!;
    const fix = container.querySelector('[testid="stage-basis-hint-fix"]')!;

    // Row one: the sentence alone, one text node that wraps freely (numberOfLines unset, flexShrink 1).
    expect(sentence.tagName.toLowerCase()).toBe('text');
    expect(sentence.textContent).toBe(BASIS_HINT_TEXT);
    expect(sentence.getAttribute('numberoflines')).toBeNull();
    expect(flattenedStyle(sentence).flexShrink).toBe(1);
    expect(flattenedStyle(sentence).fontSize).toBe(14);
    // Row two: the links only, the action first, "Fix past sets" after it.
    expect(row.contains(sentence)).toBe(false);
    expect(row.contains(action)).toBe(true);
    expect(row.contains(fix)).toBe(true);
    expect(action.compareDocumentPosition(fix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(action.textContent).toBe(BASIS_SWITCH_TO_TOTAL_TEXT);
    expect(fix.textContent).toBe(BASIS_HINT_FIX_TEXT);
    expect(action.getAttribute('accessibilityrole')).toBe('button');
    expect(action.getAttribute('accessibilitylabel')).toBe(BASIS_SWITCH_TO_TOTAL_TEXT);
    expect(fix.getAttribute('accessibilityrole')).toBe('link');
    expect(flattenedStyle(action).minHeight).toBe(44);
    expect(flattenedStyle(fix).minHeight).toBe(44);
    expect(flattenedStyle(action).flexShrink).toBe(1);
    expect(flattenedStyle(fix).flexShrink).toBe(1);
    // The row is a wrapping row, a sibling under the sentence inside the slot.
    expect(slot.contains(sentence)).toBe(true);
    expect(slot.contains(row)).toBe(true);
    expect(sentence.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const rowStyle = flattenedStyle(row);
    expect(rowStyle.flexDirection).toBe('row');
    expect(rowStyle.flexWrap).toBe('wrap');
    expect(rowStyle.minHeight).toBe(44);
    // The links keep the kit's link grammar: ink, underlined, the meta type size.
    const word = flattenedStyle(container.querySelector('[testid="stage-basis-hint-switch-word"]')!);
    expect(word.textDecorationLine).toBe('underline');
    expect(word.color).toBe(theme.colors.light.text);
    expect(word.fontSize).toBe(14);
    expect(word.fontWeight).toBe('500');
    // D4: no border, no background, no outline override on the row or its links.
    noBorder(row);
    noBorder(action);
    noBorder(fix);
    noBorder(slot);
    // Each link fires its own handler; the sentence is not a target.
    fireEvent.click(action);
    expect(onSwitchBasis).toHaveBeenCalledTimes(1);
    expect(onSwitchBasis).toHaveBeenCalledWith('total');
    expect(onFixPastSets).not.toHaveBeenCalled();
    fireEvent.click(fix);
    expect(onFixPastSets).toHaveBeenCalledTimes(1);
    expect(onSwitchBasis).toHaveBeenCalledTimes(1);
  });

  it('the action alone: the sentence is its own text node above the links row, on a per-hand station and on a two-implement total station', () => {
    const cases: Array<{ props: Partial<Parameters<typeof TheLogger>[0]>; sentence: string; words: string }> = [
      { props: { loadBasis: 'per-side' }, sentence: BASIS_HINT_TEXT, words: BASIS_SWITCH_TO_TOTAL_TEXT },
      { props: { loadBasis: 'total', twoImplements: true }, sentence: BASIS_HINT_TOTAL_TEXT, words: BASIS_SWITCH_TO_PER_HAND_TEXT },
    ];
    for (const c of cases) {
      const { container, unmount } = render(
        <Wrap>
          <TheLogger {...base} unit="lb" onSwitchBasis={() => {}} testID="o" {...c.props} />
        </Wrap>,
      );
      const sentence = container.querySelector('[testid="stage-basis-hint"]')!;
      const row = container.querySelector('[testid="stage-basis-hint-row"]')!;
      expect(sentence.textContent).toBe(c.sentence);
      expect(sentence.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(row.contains(sentence)).toBe(false);
      expect(container.querySelector('[testid="stage-basis-hint-switch-word"]')?.textContent).toBe(c.words);
      expect(container.querySelector('[testid="stage-basis-hint-fix"]')).toBeNull();
      noBorder(row);
      unmount();
    }
  });

  it('without an action the line is the sentence and "Fix past sets", as before run 16: no links row, no sentence row, the link the whole line', () => {
    // Per hand with the way in but no switch: the pre-run-16 markup, inline.
    const onFixPastSets = vi.fn();
    const withFix = render(
      <Wrap>
        <TheLogger
          {...base}
          unit="lb"
          loadBasis="per-side"
          canFixPastSets
          onFixPastSets={onFixPastSets}
          testID="x"
        />
      </Wrap>,
    );
    const fix = withFix.container.querySelector('[testid="stage-basis-hint-fix"]')!;
    const sentence = withFix.container.querySelector('[testid="stage-basis-hint"]')!;
    expect(withFix.container.querySelector('[testid="stage-basis-hint-row"]')).toBeNull();
    expect(withFix.container.querySelector('[testid="stage-basis-hint-switch"]')).toBeNull();
    expect(fix.getAttribute('accessibilityrole')).toBe('link');
    expect(fix.contains(sentence)).toBe(true);
    expect(sentence.textContent).toBe(`${BASIS_HINT_TEXT} ${BASIS_HINT_FIX_TEXT}`);
    expect(sentence.getAttribute('numberoflines')).toBeNull();
    expect(flattenedStyle(fix).minHeight).toBe(44);
    expect(flattenedStyle(withFix.container.querySelector('[testid="x-basis-hint-slot"]')).minHeight).toBe(19);
    expect(withFix.container.querySelector('[testid="x-log"]')).not.toBeNull();
    fireEvent.click(fix);
    expect(onFixPastSets).toHaveBeenCalledTimes(1);
    withFix.unmount();

    // Per hand with neither, and a two-implement total station whose host cannot
    // switch (or whose basis is locked): the bare sentence, no row.
    for (const props of [{ loadBasis: 'per-side' as const }, { loadBasis: 'total' as const, twoImplements: true }]) {
      const plain = render(
        <Wrap>
          <TheLogger {...base} unit="lb" testID="y" {...props} />
        </Wrap>,
      );
      expect(plain.container.querySelector('[testid="stage-basis-hint-row"]')).toBeNull();
      expect(plain.container.querySelector('[testid="stage-basis-hint-fix"]')).toBeNull();
      expect(plain.container.querySelector('[testid="stage-basis-hint-switch"]')).toBeNull();
      expect(plain.container.querySelector('[testid="stage-basis-hint"]')?.textContent).toBe(
        props.loadBasis === 'per-side' ? BASIS_HINT_TEXT : BASIS_HINT_TOTAL_TEXT,
      );
      plain.unmount();
    }
  });

  it('the dock height counts the sentence\'s lines plus one 44px links row (19 + 44, or 38 + 44 on two lines); the small phone stays inside the 490 budget; no-action numbers unchanged', () => {
    // The helper line's height: with the action, the sentence's lines over one links row.
    expect(loggerHintHeight(false, true, 1)).toBe(19 + 44);
    expect(loggerHintHeight(true, true, 1)).toBe(19 + 44);
    expect(loggerHintHeight(false, true, 2)).toBe(38 + 44);
    expect(loggerHintHeight(false, false)).toBe(19);
    expect(loggerHintHeight(true, false)).toBe(44);

    // BEFORE run 16b (one row, the action inside the sentence): 391 / 421.
    // AFTER, with the action, one sentence line: 375x667 -> 347 + 63 = 410; 390x844 -> 377 + 63 = 440.
    expect(loggerDockHeight(667, 'per-side', false, false, true, 1)).toEqual({ compact: true, dock: 410 });
    expect(loggerDockHeight(844, 'per-side', false, false, true, 1)).toEqual({ compact: false, dock: 440 });
    expect(loggerDockHeight(667, 'total', false, true, true, 1)).toEqual({ compact: true, dock: 410 });
    expect(loggerDockHeight(844, 'total', false, true, true, 1)).toEqual({ compact: false, dock: 440 });
    // AFTER, the sentence wrapping to two lines (a narrow phone or a large text size): 347 + 82 = 429; 377 + 82 = 459.
    expect(loggerDockHeight(667, 'per-side', true, false, true, 2)).toEqual({ compact: true, dock: 429 });
    expect(loggerDockHeight(844, 'per-side', true, false, true, 2)).toEqual({ compact: false, dock: 459 });
    // The 490px SE budget: the whole dock, Log set included, at its tallest on the small phone.
    expect(loggerDockHeight(667, 'per-side', true, false, true, 2).dock).toBeLessThanOrEqual(490);
    expect(loggerDockHeight(667, 'total', true, true, true, 2).dock).toBeLessThanOrEqual(490);
    // Without the action: the pre-run-16 numbers, unchanged.
    expect(loggerDockHeight(667, 'per-side')).toEqual({ compact: true, dock: 366 });
    expect(loggerDockHeight(844, 'per-side')).toEqual({ compact: false, dock: 396 });
    expect(loggerDockHeight(667, 'per-side', true)).toEqual({ compact: true, dock: 391 });
    expect(loggerDockHeight(844, 'per-side', true)).toEqual({ compact: false, dock: 421 });
    expect(loggerDockHeight(667, 'total', false, true)).toEqual({ compact: true, dock: 366 });
    expect(loggerDockHeight(667, 'total')).toEqual({ compact: true, dock: 347 });
    expect(loggerDockHeight(844, 'total')).toEqual({ compact: false, dock: 377 });

    // On the 375x667 phone with both links: the slot, the row, and Log set inside the dock, after the stepper.
    const spy = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    try {
      const { container } = render(bothLinks(() => {}, () => {}));
      expect(flattenedStyle(container.querySelector('[testid="w-exchange-slot"]')).height).toBe(213);
      expect(flattenedStyle(container.querySelector('[testid="w-basis-hint-slot"]')).minHeight).toBe(19);
      expect(flattenedStyle(container.querySelector('[testid="stage-basis-hint-row"]')).minHeight).toBe(44);
      const row = container.querySelector('[testid="stage-basis-hint-row"]')!;
      const stepper = container.querySelector('[testid="w-stepper"]')!;
      const log = container.querySelector('[testid="w-log"]')!;
      expect(log).not.toBeNull();
      expect(row.compareDocumentPosition(stepper) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(stepper.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(flattenedStyle(log).height).toBe(48);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('TheLogger - run 18 the dock speaks the station\'s unit, and the caption carries the lifter\'s once', () => {
  it('pure: the second figure after an equals sign through the app\'s formatter (the total on a per-hand station), nothing when the units agree or nothing is typed; the small phone drops "total"', () => {
    // A pound station for a kilogram lifter: 60 lb per hand is 120 lb total, 54.4 kg.
    expect(loggerLifterFigure('lb', 'per-side', 60, 'kg')).toBe(' = 54.4 kg');
    expect(loggerCaption('lb', 'per-side', 60, 'kg')).toEqual({
      text: 'lb per hand, 120 lb total = 54.4 kg',
      lifterFigure: ' = 54.4 kg',
    });
    // On a total station the typed figure converts: 60 lb is 27.2 kg.
    expect(loggerCaption('lb', 'total', 60, 'kg')).toEqual({
      text: 'lb total = 27.2 kg',
      lifterFigure: ' = 27.2 kg',
    });
    // The other way round: 27.2 kg for a pound lifter is 60 lb (whole pounds stay whole).
    expect(loggerCaption('kg', 'total', 27.2, 'lb').text).toBe('kg total = 60 lb');
    expect(loggerCaption('kg', 'per-side', 27.2, 'lb').text).toBe('kg per hand, 54.4 kg total = 120 lb');

    // The two units agree: exactly the run 16 caption, no second figure.
    expect(loggerLifterFigure('lb', 'per-side', 60, 'lb')).toBeNull();
    expect(loggerCaption('lb', 'per-side', 60, 'lb')).toEqual({
      text: 'lb per hand, 120 lb total',
      lifterFigure: null,
    });
    expect(loggerCaption('lb', 'per-side', 60).text).toBe(loggerBasisCaption('lb', 'per-side', 60));
    expect(loggerCaption('kg', 'total', 27.5).text).toBe('kg total');
    // Nothing typed: no figure to convert, so nothing is added.
    expect(loggerLifterFigure('lb', 'per-side', null, 'kg')).toBeNull();
    expect(loggerCaption('lb', 'per-side', null, 'kg').text).toBe('lb per hand');
    expect(loggerCaption('lb', 'total', null, 'kg').text).toBe('lb total');

    // The small phone: the per-hand line drops "total" to stay one line; the rest is unchanged.
    expect(loggerCaption('lb', 'per-side', 60, 'kg', true).text).toBe('lb per hand, 120 lb = 54.4 kg');
    expect(loggerCaption('lb', 'total', 60, 'kg', true).text).toBe('lb total = 27.2 kg');
    expect(loggerCaption('lb', 'per-side', 60, 'lb', true).text).toBe('lb per hand, 120 lb total');
    // Never the other dashes, never quotation marks: a plain equals sign.
    expect(loggerCaption('lb', 'total', 60, 'kg').text).not.toMatch(/[\u2013\u2014"]/);
  });

  it('a pound station for a kilogram lifter: the field label, the step plate, the step caption and the basis caption say lb, and the caption carries "= 54.4 kg" at the caption\'s type in the muted ink, read whole by its label', () => {
    const { container } = render(
      <Wrap>
        <TheLogger {...base} weight={60} unit="lb" lifterUnit="kg" loadBasis="per-side" testID="p" />
      </Wrap>,
    );
    expect(container.querySelector('[testid="p-weight-step-label"]')?.textContent).toBe('5 lb');
    expect(container.querySelector('[testid="p-step-hint"]')?.textContent).toBe('Step 5 lb per hand');
    expect(container.querySelector('[testid="p-weight-tap"]')?.getAttribute('accessibilitylabel')).toBe(
      'Weight, currently 60 pounds per hand — tap to arm weight',
    );
    expect(container.querySelector('[testid="p-log"]')?.getAttribute('accessibilitylabel')).toBe(
      'Log set, weight 60 pounds per hand, 8 reps',
    );
    expect(container.querySelector('[testid="p-weight-inc"]')?.getAttribute('accessibilitylabel')).toBe(
      'Increase weight by 5 pounds',
    );
    const caption = container.querySelector('[testid="p-basis-caption"]')!;
    expect(caption.textContent).toBe('lb per hand, 120 lb total = 54.4 kg');
    expect(caption.getAttribute('accessibilitylabel')).toBe('lb per hand, 120 lb total = 54.4 kg');
    // The second figure: the caption's type (the eyebrow) at the muted ink, inside the caption.
    const second = container.querySelector('[testid="p-basis-caption-lifter"]')!;
    expect(second.textContent).toBe(' = 54.4 kg');
    expect(caption.contains(second)).toBe(true);
    const secondStyle = flattenedStyle(second);
    expect(secondStyle.fontSize).toBe(theme.typography.mobileEyebrow.fontSize);
    expect(secondStyle.letterSpacing).toBe(theme.typography.mobileEyebrow.letterSpacing);
    expect(secondStyle.color).toBe(theme.colors.light.textMuted);
    expect(flattenedStyle(caption).color).toBe(theme.colors.light.textMuted);
    // One line, never truncating: the slot keeps its 18.
    expect(flattenedStyle(caption).height).toBeUndefined();
    expect(caption.getAttribute('numberoflines')).toBeNull();
  });

  it('on a total station the caption reads "lb total = 27.2 kg"; at 375x667 the per-hand line drops "total" and stays one line', () => {
    const total = render(
      <Wrap>
        <TheLogger {...base} weight={60} unit="lb" lifterUnit="kg" loadBasis="total" testID="t" />
      </Wrap>,
    );
    expect(total.container.querySelector('[testid="t-basis-caption"]')?.textContent).toBe('lb total = 27.2 kg');
    expect(total.container.querySelector('[testid="t-step-hint"]')?.textContent).toBe('Step 5 lb');
    total.unmount();

    const dims = vi.spyOn(RN, 'useWindowDimensions').mockReturnValue({
      width: 375,
      height: 667,
      scale: 2,
      fontScale: 1,
    });
    try {
      const { container } = render(
        <Wrap>
          <TheLogger {...base} weight={60} unit="lb" lifterUnit="kg" loadBasis="per-side" testID="c" />
        </Wrap>,
      );
      expect(container.querySelector('[testid="c-basis-caption"]')?.textContent).toBe('lb per hand, 120 lb = 54.4 kg');
      expect(container.querySelector('[testid="c-basis-caption-lifter"]')?.textContent).toBe(' = 54.4 kg');
      // The dock keeps its budgets: the slot and the chrome are the same as before.
      expect(flattenedStyle(container.querySelector('[testid="c-exchange-slot"]')).height).toBe(213);
      expect(loggerDockHeight(667, 'per-side', false, false).dock).toBe(366);
    } finally {
      dims.mockRestore();
    }
  });

  it('a lifter whose station speaks the lifter\'s unit sees no second figure and no new words: the caption is exactly as after run 16', () => {
    const same = render(
      <Wrap>
        <TheLogger {...base} weight={60} unit="lb" lifterUnit="lb" loadBasis="per-side" testID="s" />
      </Wrap>,
    );
    expect(same.container.querySelector('[testid="s-basis-caption"]')?.textContent).toBe('lb per hand, 120 lb total');
    expect(same.container.querySelector('[testid="s-basis-caption-lifter"]')).toBeNull();
    expect(same.container.querySelector('[testid="the-logger"], [testid="s"]')?.textContent ?? '').not.toContain('=');
    same.unmount();

    // Without the prop at all (the default is the station's own unit): the same.
    const bare = render(
      <Wrap>
        <TheLogger {...base} weight={60} unit="lb" loadBasis="per-side" testID="b" />
      </Wrap>,
    );
    expect(bare.container.querySelector('[testid="b-basis-caption"]')?.textContent).toBe('lb per hand, 120 lb total');
    expect(bare.container.querySelector('[testid="b-basis-caption-lifter"]')).toBeNull();
  });
});

describe('TheLogger - run 20a an each-side station says so, with the lift\'s word, and ends in the one-rep volume load', () => {
  const leg = { eachSide: true, side: 'each leg' as const };
  const arm = { eachSide: true, side: 'each arm' as const };

  it('pure: "30 lb per hand, each leg, 120 lb a rep" and "60 lb, each leg, 120 lb a rep"; the owner\'s example, both ways', () => {
    expect(loggerBasisCaption('lb', 'per-side', 30, leg)).toBe('lb per hand, each leg, 120 lb a rep');
    expect(loggerBasisCaption('lb', 'total', 60, leg)).toBe('lb, each leg, 120 lb a rep');
    // One hand's 30 lb, each leg: 60 a rep.
    expect(loggerBasisCaption('lb', 'total', 30, leg)).toBe('lb, each leg, 60 lb a rep');
    // The word alone when nothing is typed.
    expect(loggerBasisCaption('lb', 'per-side', null, leg)).toBe('lb per hand, each leg');
    expect(loggerBasisCaption('kg', 'total', null, leg)).toBe('kg, each leg');
    // Kilograms through the app's formatter: 27.5 kg per hand, each arm, is 110 kg a rep.
    expect(loggerBasisCaption('kg', 'per-side', 27.5, arm)).toBe('kg per hand, each arm, 110 kg a rep');
  });

  it('pure: each arm on a one-arm row, each side when the lift names neither', () => {
    // 30 lb per hand, each arm: 60 held, 120 lb a rep.
    expect(loggerBasisCaption('lb', 'per-side', 30, arm)).toBe('lb per hand, each arm, 120 lb a rep');
    expect(loggerBasisCaption('lb', 'per-side', 30, { eachSide: true, side: 'each side' })).toBe(
      'lb per hand, each side, 120 lb a rep',
    );
  });

  it('pure: the caption of a bilateral lift is unchanged word for word (no side, or eachSide false)', () => {
    for (const [basis, weight, expected] of [
      ['per-side', null, 'lb per hand'],
      ['per-side', 60, 'lb per hand, 120 lb total'],
      ['total', 60, 'lb total'],
      ['total', null, 'kg total'],
    ] as const) {
      const unit = basis === 'total' && weight === null ? 'kg' : 'lb';
      expect(loggerBasisCaption(unit, basis, weight, null)).toBe(expected);
      expect(loggerBasisCaption(unit, basis, weight, undefined)).toBe(expected);
      expect(loggerBasisCaption(unit, basis, weight, { eachSide: false, side: 'each leg' })).toBe(expected);
    }
  });

  it('pure: run 18\'s second figure converts the last figure - the one-rep load - and the small phone drops nothing', () => {
    // 30 lb per hand, each leg: 120 lb a rep, 54.4 kg.
    expect(loggerLifterFigure('lb', 'per-side', 30, 'kg', leg)).toBe(' = 54.4 kg');
    expect(loggerCaption('lb', 'per-side', 30, 'kg', false, leg)).toEqual({
      text: 'lb per hand, each leg, 120 lb a rep = 54.4 kg',
      lifterFigure: ' = 54.4 kg',
    });
    // On a total station: 60 lb, each leg, 120 lb a rep = 54.4 kg.
    expect(loggerCaption('lb', 'total', 60, 'kg', false, leg).text).toBe('lb, each leg, 120 lb a rep = 54.4 kg');
    // The other way round: 27.2 kg, each leg, is 54.4 kg a rep, 120 lb.
    expect(loggerCaption('kg', 'total', 27.2, 'lb', false, leg).text).toBe('kg, each leg, 54.4 kg a rep = 120 lb');
    // Nothing typed: no figure to convert.
    expect(loggerCaption('lb', 'per-side', null, 'kg', false, leg).text).toBe('lb per hand, each leg');
    // The units agree: no second figure.
    expect(loggerCaption('lb', 'per-side', 30, 'lb', false, leg).text).toBe('lb per hand, each leg, 120 lb a rep');
    // The small phone has no "total" word to drop here: the line stays whole.
    expect(loggerCaption('lb', 'per-side', 30, 'kg', true, leg).text).toBe('lb per hand, each leg, 120 lb a rep = 54.4 kg');
  });

  it('rendered: the caption slot reads the each-side caption and the lifter figure sits in the muted ink', () => {
    const { container } = render(
      <Wrap>
        <TheLogger
          {...base}
          weight={30}
          unit="lb"
          lifterUnit="kg"
          loadBasis="per-side"
          side={leg}
          testID="e"
        />
      </Wrap>,
    );
    expect(container.querySelector('[testid="e-basis-caption"]')?.textContent).toBe(
      'lb per hand, each leg, 120 lb a rep = 54.4 kg',
    );
    expect(container.querySelector('[testid="e-basis-caption-lifter"]')?.textContent).toBe(' = 54.4 kg');
  });

  it('rendered: without the side prop the dock is exactly the run 18 dock', () => {
    const bare = render(
      <Wrap>
        <TheLogger {...base} weight={30} unit="lb" loadBasis="per-side" testID="b" />
      </Wrap>,
    );
    expect(bare.container.querySelector('[testid="b-basis-caption"]')?.textContent).toBe('lb per hand, 60 lb total');
  });
});
