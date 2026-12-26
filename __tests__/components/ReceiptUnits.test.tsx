// __tests__/components/ReceiptUnits.test.tsx
// 19-units-views: the receipt (components/composed/Receipt.tsx) prints
// each station's sets in the unit that lift was typed in, and the block's
// caption names it when it differs from the lifter's. For a kilogram
// lifter a block typed in pounds reads `lb per hand` (or `lb` on a total
// block) while the session total (volume) stays in kilograms. When the two
// units agree the receipt is as it was. The set edit sheet edits the
// number the receipt printed: the field shows it and names its unit.

import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { Receipt } from '../../components/composed/Receipt';
import { useNetworkStore } from '../../stores';
import { fromDisplayWeight } from '../../utils';
import type { SessionWithDetails, WeightUnit } from '../../shared/types';

function makeSession(loadUnit: WeightUnit | null): SessionWithDetails {
  return {
    id: 'sess-1',
    userId: 'user-1',
    startedAt: '2026-12-10T18:00:00.000Z',
    note: null,
    splitDay: 2,
    exercises: [
      {
        id: 'ex-curl', sessionId: 'sess-1', exerciseId: 'ex-1', exerciseName: 'Dumbbell Curl', position: 1,
        tags: [], setupLabel: 'incline bench', loadBasis: 'per-side', loadUnit, eachSide: null, note: null, rating: null,
        sets: [{ id: 'set-curl', loggedExerciseId: 'ex-curl', position: 1, reps: 10, weight: fromDisplayWeight(30, 'lb'), note: null }],
      },
      {
        id: 'ex-lat', sessionId: 'sess-1', exerciseId: 'ex-2', exerciseName: 'Lat Pulldown', position: 2,
        tags: [], setupLabel: null, loadBasis: 'total', loadUnit, eachSide: null, note: null, rating: null,
        sets: [{ id: 'set-lat', loggedExerciseId: 'ex-lat', position: 1, reps: 10, weight: fromDisplayWeight(300, 'lb'), note: null }],
      },
    ],
    cardio: [],
  };
}

async function renderReceipt(weightUnit: WeightUnit, loadUnit: WeightUnit | null) {
  useNetworkStore.setState({ isOnline: true });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } } });
  qc.setQueryData(queryKeys.profile.current(), {
    id: 'user-1', displayName: 'Lifter', restDays: [], dynamicRestDays: 0, daysOff: [], weightUnit, createdAt: 'x',
  });
  qc.setQueryData(queryKeys.workouts.detail('sess-1'), makeSession(loadUnit));
  qc.setQueryData(queryKeys.workouts.history(), []);
  const view = render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <ToastProvider>
          <Receipt id="sess-1" />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => {
    expect(view.container.querySelector('[testid="receipt-set-edit-ex-curl-1"]')).not.toBeNull();
  });
  return view;
}

function text(root: ParentNode, id: string): string | null {
  return root.querySelector(`[testid="${id}"]`)?.textContent ?? null;
}

describe('19-units-views - the receipt leads with the unit the lift was typed in', () => {
  it('prints the pound sets with lb captions for a kilogram lifter, and the total in kilograms', async () => {
    const { container, unmount } = await renderReceipt('kg', 'lb');

    expect(text(container, 'receipt-set-ex-curl-1')).toBe('30');
    expect(text(container, 'receipt-basis-ex-curl')).toBe('lb per hand');
    expect(text(container, 'receipt-set-ex-lat-1')).toBe('300');
    expect(text(container, 'receipt-basis-ex-lat')).toBe('lb');
    expect(
      container.querySelector('[testid="receipt-set-edit-ex-curl-1"]')?.getAttribute('aria-label'),
    ).toBe('Edit set 1: 30 × 10 lb per hand');

    // The total is a sum: storage kg converted once, in the lifter's unit.
    // 30 lb per hand x 10 + 300 lb x 10 = 1632.9 kg.
    expect(text(container, 'receipt-tonnage')).toBe('1,633');
    const totalRow = container.querySelector('[testid="receipt-tonnage"]')?.parentElement;
    expect(totalRow?.textContent).toBe('1,633kg');
    unmount();
  });

  it('is as before when the row unit is the lifter unit (control)', async () => {
    const lb = await renderReceipt('lb', 'lb');
    expect(text(lb.container, 'receipt-set-ex-curl-1')).toBe('30');
    expect(text(lb.container, 'receipt-basis-ex-curl')).toBe('lb per hand');
    expect(text(lb.container, 'receipt-basis-ex-lat')).toBe('lb');
    // 1632.9 kg in pounds.
    expect(text(lb.container, 'receipt-tonnage')).toBe('3,600');
    lb.unmount();

    const kg = await renderReceipt('kg', null);
    expect(text(kg.container, 'receipt-set-ex-curl-1')).toBe('13.6');
    expect(text(kg.container, 'receipt-basis-ex-curl')).toBe('kg per hand');
    expect(text(kg.container, 'receipt-tonnage')).toBe('1,633');
    kg.unmount();
  });

  it('edits the number the receipt printed, in the unit it named', async () => {
    const { container } = await renderReceipt('kg', 'lb');
    fireEvent.click(container.querySelector('[testid="receipt-set-edit-ex-curl-1"]')!);
    await waitFor(() => {
      expect(container.querySelector('[testid="set-edit-weight"]')).not.toBeNull();
    });
    const field = container.querySelector('[testid="set-edit-weight"]')!;
    expect(field.getAttribute('value')).toBe('30');
    expect(field.getAttribute('placeholder')).toBe('lb');
    expect(field.getAttribute('aria-label')).toBe('Weight in lb');
  });
});
