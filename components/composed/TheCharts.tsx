// components/composed/TheCharts.tsx
// Line graphs for exercise progression and bodyweight trend. The
// ink law holds: theme ink for the line, hairline for the baseline,
// zero shadows, square cut, no font literals.

import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { useAppTheme } from '../../context';

// ── THE TREND GRAPH — one polyline, ink on the ground ─────────────────

export interface TrendPoint {
  /** Epoch ms (x). */
  at: number;
  /** The value (y) in display units. */
  value: number;
}

export interface TrendGraphProps {
  points: readonly TrendPoint[];
  /** Viewport height of the drawn graph (px). */
  height?: number;
  accessibilityLabel: string;
  testID?: string;
}

export function TrendGraph({ points, height = 88, accessibilityLabel, testID }: TrendGraphProps) {
  const { colors } = useAppTheme();
  const W = 320;
  const H = height;

  const geom = useMemo(() => {
    if (points.length < 2) return null;
    const values = points.map((p) => p.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const pad = 6;
    const x = (i: number) => (i / (points.length - 1)) * (W - 2 * pad) + pad;
    const y = (v: number) => H - pad - ((v - min) / span) * (H - 2 * pad);
    const coords = points.map((p, i) => ({ x: x(i), y: y(p.value) }));
    return {
      line: coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' '),
      first: coords[0],
      last: coords[coords.length - 1],
    };
  }, [points, H]);

  if (!geom) return null;
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={styles.graphHold}
    >
      <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {/* The ground's hairline — the floor the values walk on. */}
        <Polyline
          points={`${6},${H - 6} ${W - 6},${H - 6}`}
          stroke={colors.mobilePremium.hairlineBorder}
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
        <Polyline
          points={geom.line}
          fill="none"
          stroke={colors.text}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
        <Circle cx={geom.first.x} cy={geom.first.y} r={2.4} fill={colors.textMuted} />
        <Circle cx={geom.last.x} cy={geom.last.y} r={3} fill={colors.text} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  graphHold: {
    width: '100%',
  },
});
