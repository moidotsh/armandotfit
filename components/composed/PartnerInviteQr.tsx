// components/composed/PartnerInviteQr.tsx
//
// THE INVITE QR (Q2, 2026-12-22) - the invite link drawn as dark
// modules on the paper. qrcode's create() gives the module matrix
// (level M); react-native-svg draws each dark module as one ink rect.
// No image, no logo, no library at runtime beyond qrcode. The frame is
// a quiet hairline; the paper is the page's own. The matrix is
// computed once per link (memoised on the URL), so re-renders of the
// page never redraw the code.

import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { create as createQr } from 'qrcode';
import { useAppTheme } from '../../context';

/** About 200 x 200, as designed. */
export const PARTNER_QR_SIZE = 200;

/** One quiet module of margin inside the frame. */
const QUIET_MODULES = 1;

export interface PartnerInviteQrProps {
  /** The invite link (buildPartnerInviteUrl). */
  url: string;
  /** Drawn size in dp; square. */
  size?: number;
  testID?: string;
}

export default function PartnerInviteQr({
  url,
  size = PARTNER_QR_SIZE,
  testID,
}: PartnerInviteQrProps) {
  const { colors } = useAppTheme();

  // The module matrix, once per link.
  const modules = useMemo(() => createQr(url, { errorCorrectionLevel: 'M' }).modules, [url]);

  // The dark cells as unit coordinates, once per matrix.
  const darkCells = useMemo(() => {
    const n = modules.size;
    const cells: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < n; y += 1) {
      for (let x = 0; x < n; x += 1) {
        if (modules.data[y * n + x] & 1) cells.push({ x, y });
      }
    }
    return cells;
  }, [modules]);

  // Every module (plus the quiet margin on both sides) fits the box.
  const unit = size / (modules.size + QUIET_MODULES * 2);
  const pad = unit * QUIET_MODULES;

  return (
    <View testID={testID} style={[styles.frame, { borderColor: colors.border }]}>
      <Svg width={size} height={size}>
        {darkCells.map(({ x, y }) => (
          <Rect
            key={`${x}-${y}`}
            x={pad + x * unit}
            y={pad + y * unit}
            width={unit}
            height={unit}
            fill={colors.text}
          />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  // A quiet hairline frame around the paper the code sits on.
  frame: {
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
});
