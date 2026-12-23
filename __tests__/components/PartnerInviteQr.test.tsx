// __tests__/components/PartnerInviteQr.test.tsx
// The invite QR (Q2): the link's modules come from qrcode.create and
// every dark module is exactly one rect - counted against the module
// data, with a hairline frame around the paper.

import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { create as createQr } from 'qrcode';
import { afterEach, describe, expect, it } from 'vitest';
import { ThemeProvider } from '../../context';
import { PartnerInviteQr } from '../../components/composed';

const LINK = 'https://armandotfit.com/partner?code=pc_TINA_2026';

afterEach(cleanup);

describe('PartnerInviteQr', () => {
  it('renders one rect per dark module, exactly where the module data puts it', () => {
    const modules = createQr(LINK, { errorCorrectionLevel: 'M' }).modules;
    const n = modules.size;
    const dark: Array<{ x: number; y: number }> = [];
    for (let y = 0; y < n; y += 1) {
      for (let x = 0; x < n; x += 1) {
        if (modules.data[y * n + x] & 1) dark.push({ x, y });
      }
    }
    // The matrix is size * size modules; the dark ones are the ones drawn.
    expect(modules.data.length).toBe(n * n);
    expect(n * n).toBeGreaterThan(dark.length);

    const { container } = render(
      <ThemeProvider>
        <PartnerInviteQr url={LINK} testID="settings-partner-qr" />
      </ThemeProvider>,
    );

    const rects = container.querySelectorAll('rect');
    expect(rects.length).toBe(dark.length);

    // The unit is the box over the matrix plus the quiet margin.
    const unit = 200 / (n + 2);
    const pad = unit;
    const first = dark[0];
    const last = dark[dark.length - 1];
    expect(rects[0].getAttribute('x')).toBeCloseTo(pad + first.x * unit, 5);
    expect(rects[0].getAttribute('y')).toBeCloseTo(pad + first.y * unit, 5);
    expect(rects[rects.length - 1].getAttribute('x')).toBeCloseTo(pad + last.x * unit, 5);
    for (const rect of Array.from(rects)) {
      expect(Number(rect.getAttribute('width'))).toBeCloseTo(unit, 5);
    }

    // The frame is the host view (not an svg rect), under the given testID.
    const frame = container.querySelector('[testid="settings-partner-qr"]');
    expect(frame).toBeTruthy();
    expect(frame?.querySelectorAll('rect').length).toBe(dark.length);
  });
});
