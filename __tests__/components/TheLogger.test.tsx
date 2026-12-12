// __tests__/components/TheLogger.test.tsx
// THE LOGGER under THE TIMETABLE: one live figure, one stepper adjusting the
// armed field, the full-bleed red rest band with ±15 s buttons, the next-set
// row, settled-rest clear, beyond-the-plan copy, and constant-height exchange.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import * as RN from 'react-native';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../context';
import { TheLogger } from '../../components/composed/TheLogger';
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
    const cases = [
      { unit: 'lb' as const, loadBasis: 'per-side' as const, caption: 'lb per side', a11y: 'pounds per side' },
      { unit: 'kg' as const, loadBasis: 'per-side' as const, caption: 'kg per side', a11y: 'kilograms per side' },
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
          kickerTarget="target 8–10"
          testID="log-extra"
        />
      </Wrap>,
    );
    expect(extraContainer.querySelector('[testid="log-extra-kicker"]')?.textContent).toBe(
      joinFacts(['Set 4', 'beyond the plan']),
    );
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
});
