// __tests__/components/TheLogger.test.tsx
// THE LOGGER under THE TIMETABLE: one live figure, one stepper adjusting the
// armed field, the full-bleed red rest band with ±15 s buttons, the next-set
// row, settled-rest clear, beyond-the-plan copy, and constant-height exchange.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import * as RN from 'react-native';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import {
  TheLogger,
  BASIS_HINT_TEXT,
  loggerBasisCaption,
  loggerDockHeight,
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
      { unit: 'lb' as const, loadBasis: 'per-side' as const, caption: 'lb per hand, 60 lb total', a11y: 'pounds per side' },
      { unit: 'kg' as const, loadBasis: 'per-side' as const, caption: 'kg per hand, 60 kg total', a11y: 'kilograms per side' },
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
