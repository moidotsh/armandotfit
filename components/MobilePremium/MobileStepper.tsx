// components/MobilePremium/MobileStepper.tsx
// Square, ruled stepper under THE TIMETABLE: 56px tall with 64px minus/plus
// cells and a centered ledger value with its unit. Preserves long-press timers.

import React, { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Minus, Plus } from '@tamagui/lucide-icons-2';
import { ANIMATION, PRESS_DIP, theme } from '../../constants';
import { useAppTheme } from '../../context';

export interface MobileStepperProps {
  /** Current value. */
  value: number;
  /** Minimum allowed value (default Number.NaN = no lower bound). */
  min?: number;
  /** Maximum allowed value (default Number.NaN = no upper bound). */
  max?: number;
  /** Step size for a single tap (default 1). */
  step?: number;
  /** Step size for long-press / fast increment (default 10). */
  fastStep?: number;
  /** Accent color (kept for API parity; defaults to ink). */
  accentColor?: string;
  /** Optional unit label rendered beside the value (e.g. 'lb', 'seconds'). */
  unitLabel?: string;
  /** Suffix appended beside the value (e.g. 'lb', '×', ' units'). */
  suffix?: string;
  /** Decimal places to display (default 0). */
  decimalPlaces?: number;
  /** Change handler (preferred — works with min/max/step). */
  onChange?: (value: number) => void;
  /** Legacy increment handler. Used when `onChange` is not provided. */
  onIncrement?: () => void;
  /** Legacy decrement handler. Used when `onChange` is not provided. */
  onDecrement?: () => void;
  /** Legacy: disable the decrement button. */
  decrementDisabled?: boolean;
  /** Legacy: disable the increment button. */
  incrementDisabled?: boolean;
  /** Test ID. */
  testID?: string;
  /** Outer style pass-through. */
  style?: StyleProp<ViewStyle>;
}

function formatUnit(displayValue: string, unit: string | undefined): string {
  if (!unit) return displayValue;
  if (unit.startsWith(' ') || unit === '×') return `${displayValue}${unit}`;
  return `${displayValue} ${unit}`;
}

export function MobileStepper({
  value,
  min = Number.NaN,
  max = Number.NaN,
  step = 1,
  fastStep = 10,
  accentColor,
  unitLabel,
  suffix,
  decimalPlaces = 0,
  onChange,
  onIncrement,
  onDecrement,
  decrementDisabled = false,
  incrementDisabled = false,
  testID,
  style,
}: MobileStepperProps) {
  const { colors } = useAppTheme();
  const valueInk = accentColor ?? colors.text;

  const longPressTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fastIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Timestamp of the last single-tap action to debounce touch bounce.
  const lastTapRef = useRef(0);

  // Ref mirror of the current value so interval callbacks always read fresh state.
  const valueRef = useRef(value);
  valueRef.current = value;

  const cleanup = useCallback(() => {
    if (longPressTimeoutRef.current) {
      clearTimeout(longPressTimeoutRef.current);
      longPressTimeoutRef.current = null;
    }
    if (fastIntervalRef.current) {
      clearInterval(fastIntervalRef.current);
      fastIntervalRef.current = null;
    }
  }, []);

  // R4a: pair every timer with its clearer and tear down on unmount.
  useEffect(() => {
    return cleanup;
  }, [cleanup]);

  const decrement = useCallback(() => {
    if (onChange) {
      const next = Number.isNaN(min) ? valueRef.current - step : Math.max(min, valueRef.current - step);
      onChange(next);
    } else {
      onDecrement?.();
    }
  }, [onChange, onDecrement, min, step]);

  const increment = useCallback(() => {
    if (onChange) {
      const next = Number.isNaN(max) ? valueRef.current + step : Math.min(max, valueRef.current + step);
      onChange(next);
    } else {
      onIncrement?.();
    }
  }, [onChange, onIncrement, max, step]);

  const fastDecrement = useCallback(() => {
    if (!onChange) return;
    const next = Number.isNaN(min) ? valueRef.current - fastStep : Math.max(min, valueRef.current - fastStep);
    onChange(next);
  }, [onChange, min, fastStep]);

  const fastIncrement = useCallback(() => {
    if (!onChange) return;
    const next = Number.isNaN(max) ? valueRef.current + fastStep : Math.min(max, valueRef.current + fastStep);
    onChange(next);
  }, [onChange, max, fastStep]);

  const startLongPress = useCallback(
    (action: () => void, fastAction: () => void) => {
      const now = Date.now();
      // Debounce: ignore presses arriving within 300ms of the last single-tap.
      if (now - lastTapRef.current < 300) return;
      lastTapRef.current = now;

      action();
      if (!onChange) return;

      longPressTimeoutRef.current = setTimeout(() => {
        fastAction();
        fastIntervalRef.current = setInterval(fastAction, ANIMATION.FAST_INTERVAL);
      }, ANIMATION.LONG_PRESS_DELAY);
    },
    [onChange],
  );

  const endLongPress = useCallback(() => {
    cleanup();
  }, [cleanup]);

  const canDecrement = onChange ? value > min : !decrementDisabled;
  const canIncrement = onChange ? value < max : !incrementDisabled;

  const displayValue =
    decimalPlaces === 0 ? Math.round(value).toString() : value.toFixed(decimalPlaces);
  const resolvedUnit = suffix ?? unitLabel;
  const readout = formatUnit(displayValue, resolvedUnit);

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        { borderColor: colors.border },
        style,
      ]}
    >
      <Pressable
        onPressIn={() => canDecrement && startLongPress(decrement, fastDecrement)}
        onPressOut={endLongPress}
        disabled={!canDecrement}
        accessibilityRole="button"
        accessibilityLabel="decrement"
        style={({ pressed }) => [
          styles.button,
          {
            opacity: !canDecrement ? 0.4 : pressed ? PRESS_DIP : 1,
          },
        ]}
      >
        <Minus size={22} color={canDecrement ? colors.text : colors.textMuted} strokeWidth={2} />
      </Pressable>

      <View
        style={[
          styles.valueCell,
          {
            borderLeftColor: colors.border,
            borderRightColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.value, { color: valueInk }]} numberOfLines={1}>
          {readout}
        </Text>
      </View>

      <Pressable
        onPressIn={() => canIncrement && startLongPress(increment, fastIncrement)}
        onPressOut={endLongPress}
        disabled={!canIncrement}
        accessibilityRole="button"
        accessibilityLabel="increment"
        style={({ pressed }) => [
          styles.button,
          {
            opacity: !canIncrement ? 0.4 : pressed ? PRESS_DIP : 1,
          },
        ]}
      >
        <Plus size={22} color={canIncrement ? colors.text : colors.textMuted} strokeWidth={2} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    height: 56,
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    borderRadius: theme.shapes.control,
    backgroundColor: 'transparent',
  },
  button: {
    width: 64,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.shapes.control,
    backgroundColor: 'transparent',
  },
  valueCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: 8,
  },
  value: {
    ...theme.typography.mobileLedger,
    fontWeight: '600',
  },
});

export default MobileStepper;
