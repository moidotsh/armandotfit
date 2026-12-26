// __tests__/components/ReceiptEditLabel.test.tsx
// d22 — the receipt's set edit sheet states its basis: the weight
// field's label reads "Weight per hand" on a per-side row and "Weight
// total" on a total row, so the number being edited is never mistaken
// for the other reading. testIDs unchanged.

import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import { Receipt } from '../../components/composed/Receipt';
import { useNetworkStore } from '../../stores';
import { fromDisplayWeight } from '../../utils';
import type { SessionWithDetails } from '../../shared/types';

const SESSION: SessionWithDetails = {
  id: 'sess-1',
  userId: 'user-1',
  startedAt: '2026-12-10T18:00:00.000Z',
  note: null,
  splitDay: 1,
  exercises: [
    {
      id: 'ex-ps', sessionId: 'sess-1', exerciseId: 'ex-1', exerciseName: 'Bulgarian Split Squat', position: 1,
      tags: [], setupLabel: null, loadBasis: 'per-side', loadUnit: null, eachSide: null, note: null, rating: null,
      sets: [{ id: 'set-ps', loggedExerciseId: 'ex-ps', position: 1, reps: 10, weight: fromDisplayWeight(30, 'lb'), note: null }],
    },
    {
      id: 'ex-t', sessionId: 'sess-1', exerciseId: 'ex-2', exerciseName: 'Lat Pulldown', position: 2,
      tags: [], setupLabel: null, loadBasis: 'total', loadUnit: null, eachSide: null, note: null, rating: null,
      sets: [{ id: 'set-t', loggedExerciseId: 'ex-t', position: 1, reps: 10, weight: fromDisplayWeight(100, 'lb'), note: null }],
    },
  ],
  cardio: [],
};

describe('d22 — the set edit sheet labels the weight field with its basis', () => {
  it('reads "Weight per hand" on a per-side row and "Weight total" on a total row (testIDs unchanged)', async () => {
    useNetworkStore.setState({ isOnline: true });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0, staleTime: Infinity } } });
    qc.setQueryData(queryKeys.profile.current(), { id: 'user-1', displayName: 'Lifter', restDays: [], dynamicRestDays: 0, daysOff: [], weightUnit: 'lb', createdAt: 'x' });
    qc.setQueryData(queryKeys.workouts.detail('sess-1'), SESSION);
    qc.setQueryData(queryKeys.workouts.history(), []);

    const { container, unmount } = render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <ToastProvider>
            <Receipt id="sess-1" />
          </ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(container.querySelector('[testid="receipt-set-edit-ex-ps-1"]')).not.toBeNull();
    });

    const weightLabel = () => {
      const input = container.querySelector('[testid="set-edit-weight"]')!;
      const group = input.parentElement!;
      return group.querySelector('text')?.textContent;
    };

    fireEvent.click(container.querySelector('[testid="receipt-set-edit-ex-ps-1"]')!);
    await waitFor(() => {
      expect(container.querySelector('[testid="set-edit-weight"]')).not.toBeNull();
    });
    expect(weightLabel()).toBe('Weight per hand');
    // The label style: the eyebrow.
    expect(container.querySelector('[testid="receipt-set-edit-sheet"]')).not.toBeNull();

    fireEvent.click(container.querySelector('[testid="receipt-set-edit-ex-t-1"]')!);
    expect(weightLabel()).toBe('Weight total');
    unmount();
  });
});
