// __tests__/components/SessionStrip.test.tsx
// Render and behaviour tests for the SessionStrip ticker under THE TIMETABLE:
// LIVE line, REST countdown line, unclamped station name, Resume › action, and a11y.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { router } from 'expo-router';
import { ThemeProvider } from '../../context';
import { SessionStrip } from '../../components/composed';
import { useWorkoutStore, useRestStore } from '../../stores';
import { theme } from '../../constants';
import { joinFacts } from '../../utils';

function Wrap({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <ThemeProvider>{children}</ThemeProvider>
    </QueryClientProvider>
  );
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

describe('SessionStrip — THE TIMETABLE ticker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T10:09:00.000Z'));
    useRestStore.setState({ endsAt: null });
    useWorkoutStore.setState({
      isSessionActive: true,
      sessionStartedAt: '2026-12-12T10:00:00.000Z',
      draft: {
        date: '2026-12-12T10:00:00.000Z',
        program: { kind: 'edition', split: 'twoADay' },
        day: 1,
        adHoc: false,
        sessionMode: 'am',
        notes: null,
        cardio: [],
        exercises: [
          {
            localId: 'ex-1',
            exerciseSlug: 'standing-machine-calf-raise',
            exerciseName: 'Standing Machine Calf Raise',
            position: 1,
            authoredLabel: null,
            setupLabel: null,
            loadBasis: 'total',
            loadUnit: null,
            eachSide: null,
            targetRx: '3 × 10–15',
            rating: null,
            note: null,
            sets: [
              { localId: 's-1', position: 1, weight: 100, reps: 15, note: null },
              { localId: 's-2', position: 2, weight: 100, reps: 15, note: null },
            ],
          },
        ],
      },
    });
    vi.mocked(router.replace).mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    useRestStore.setState({ endsAt: null });
    useWorkoutStore.getState().resetSession();
  });

  it('renders the red plate with LIVE elapsed, Set n of m, unclamped station name, and Resume ›', () => {
    const { container, getByText } = render(
      <Wrap>
        <SessionStrip />
      </Wrap>,
    );

    const strip = container.querySelector('[testid="session-strip"]');
    expect(strip).not.toBeNull();
    const stripStyle = flattenedStyle(strip);
    expect(stripStyle.backgroundColor).toBe(theme.colors.light.brand);
    expect(stripStyle.minHeight).toBe(58);
    expect(stripStyle.borderRadius).toBe(0);

    const texts = strip?.querySelectorAll('text') ?? [];
    expect(texts[0]?.textContent).toBe(joinFacts(['LIVE', '09:00', 'Set 2 of 3']));

    const station = getByText('Standing Machine Calf Raise');
    expect(station.getAttribute('numberoflines')).toBeNull();
    const stationStyle = flattenedStyle(station);
    expect(stationStyle.fontSize).toBe(15);
    expect(stationStyle.fontWeight).toBe('600');
    expect(stationStyle.lineHeight).toBe(19);

    expect(getByText('Resume ›')).toBeTruthy();

    const a11yLabel = strip?.getAttribute('accessibilitylabel') ?? '';
    expect(a11yLabel.startsWith('Session in progress')).toBe(true);
    expect(a11yLabel.endsWith('Resume session')).toBe(true);
  });

  it('switches line one to REST with real countdown and no Next set figure while resting', () => {
    useRestStore.setState({ endsAt: Date.now() + 89_000 });

    const { container } = render(
      <Wrap>
        <SessionStrip />
      </Wrap>,
    );

    const strip = container.querySelector('[testid="session-strip"]');
    const texts = strip?.querySelectorAll('text') ?? [];
    expect(texts[0]?.textContent).toBe(joinFacts(['REST', '1:29']));
    expect(texts[0]?.textContent).not.toContain('Next set');

    const a11yLabel = strip?.getAttribute('accessibilitylabel') ?? '';
    expect(a11yLabel.startsWith('Session in progress')).toBe(true);
    expect(a11yLabel.endsWith('Resume session')).toBe(true);
  });

  it('shows REST and countdown during rest when current station has no logged set', () => {
    useRestStore.setState({ endsAt: Date.now() + 60_000 });
    const draft = useWorkoutStore.getState().draft!;
    useWorkoutStore.setState({
      draft: {
        ...draft,
        exercises: [{ ...draft.exercises[0], sets: [] }],
      },
    });

    const { container } = render(
      <Wrap>
        <SessionStrip />
      </Wrap>,
    );

    const strip = container.querySelector('[testid="session-strip"]');
    const texts = strip?.querySelectorAll('text') ?? [];
    expect(texts[0]?.textContent).toBe(joinFacts(['REST', '1:00']));
  });

  it('triggers navigation back to workout detail on press', () => {
    const { container } = render(
      <Wrap>
        <SessionStrip />
      </Wrap>,
    );

    const strip = container.querySelector('[testid="session-strip"]') as HTMLElement;
    fireEvent.click(strip);
    expect(router.replace).toHaveBeenCalled();
  });
});
