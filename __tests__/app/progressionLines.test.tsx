// __tests__/app/progressionLines.test.tsx
// Pins Run 03 (progression lines count reps) across Analytics (THE PROGRESSION),
// Exercise Detail (TRAJECTORY summary + two-frame plate), and Records (THE BESTS):
// - 300 x 9 then 300 x 10 rises (e1RM 390 -> 400 lb, +3%)
// - a fall in weight falls (300 x 10 -> 270 x 10: 400 -> 360 lb, -10%)
// - a per-side lift is estimated on both sides together (30 x 10 -> 30 x 12: 80 -> 84 lb, +5%)
// - a first value of zero prints no percent (0 -> 400 lb, no "%")
// - each line names its axis (Est. 1RM / est. 1RM) and its unit (lb / kg)
// - trajectory session lines stay unchanged (weight x reps)
// - the records screen's bests are unchanged
// - the exercise page plate renders without stray quotation marks

import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, ThemeProvider, ToastProvider } from '../../context';
import { queryKeys } from '../../lib/react-query';
import {
  computePersonalBests,
  effectiveE1rmKg,
  sessionSaveQueue,
} from '../../services';
import {
  useAuthStore,
  useNetworkStore,
  useProgramOverrideStore,
  useWorkoutStore,
} from '../../stores';
import { AuthService } from '../../utils/supabase';
import { fromDisplayWeight, joinFacts } from '../../utils';
import { SYSTEM_EXERCISES_BY_SLUG } from '../../shared/exercises';
import AnalyticsScreen from '../../app/analytics';
import ExerciseDetailScreen from '../../app/exercise-detail';
import { BestsRow, formatBestsMeta } from '../../app/progression';
import type { LoadBasis, Profile, SessionWithDetails, TrainingSession } from '../../shared/types';

const SIGNED_IN_PROFILE: Profile = {
  id: 'user-1',
  displayName: 'Lifter',
  restDays: [],
  dynamicRestDays: 0,
  daysOff: [],
  weightUnit: 'lb',
  programPreference: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

function byTestId(root: ParentNode, id: string): Element | null {
  return root.querySelector(`[testid="${id}"]`);
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function makeSession(args: {
  id: string;
  startedAt: string;
  exerciseName: string;
  setupLabel: string | null;
  loadBasis?: LoadBasis;
  weightLb: number;
  reps: number;
}): SessionWithDetails {
  const weightKg = fromDisplayWeight(args.weightLb, 'lb');
  return {
    id: args.id,
    userId: 'user-1',
    startedAt: args.startedAt,
    splitDay: 1,
    note: null,
    cardio: [],
    exercises: [
      {
        id: `row-${args.id}`,
        sessionId: args.id,
        exerciseId: `ex-${args.exerciseName.toLowerCase().replace(/\s+/g, '-')}`,
        exerciseName: args.exerciseName,
        position: 1,
        tags: [],
        setupLabel: args.setupLabel,
        loadBasis: args.loadBasis ?? 'total',
        loadUnit: null,
        eachSide: null,
        rating: null,
        note: null,
        sets: [
          {
            id: `set-${args.id}-1`,
            loggedExerciseId: `row-${args.id}`,
            position: 1,
            reps: args.reps,
            weight: weightKg,
            note: null,
          },
        ],
      },
    ],
  };
}

function toActivityLog(sessions: SessionWithDetails[]): TrainingSession[] {
  return sessions.map((s) => ({
    id: s.id,
    userId: s.userId,
    startedAt: s.startedAt,
    splitDay: s.splitDay,
    note: s.note,
  }));
}

function makeQueryClient(history: SessionWithDetails[], profile: Profile = SIGNED_IN_PROFILE) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0, staleTime: Infinity },
    },
  });
  qc.setQueryData(queryKeys.profile.current(), profile);
  qc.setQueryData(queryKeys.workouts.history(), history);
  qc.setQueryData(queryKeys.workouts.activity(), toActivityLog(history));
  qc.setQueryData(queryKeys.bodyWeight.history(), []);
  return qc;
}

function renderWithProviders(qc: QueryClient, ui: React.ReactElement) {
  return render(
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <ThemeProvider>
          <ToastProvider>{ui}</ToastProvider>
        </ThemeProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

/** Extract numeric [x, y] pairs from the second (data) Polyline inside a TrendGraph. */
function graphDataCoords(graphEl: Element | null): Array<[number, number]> {
  if (!graphEl) return [];
  const polylines = Array.from(graphEl.querySelectorAll('polyline'));
  // First polyline is the floor hairline; second polyline is the progression series.
  const series = polylines[1];
  const pointsAttr = series?.getAttribute('points') ?? '';
  return pointsAttr
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((pair) => {
      const [x, y] = pair.split(',').map(Number);
      return [x, y] as [number, number];
    });
}

function setSignedIn() {
  vi.spyOn(AuthService, 'restoreSession').mockResolvedValue({
    userId: 'user-1',
    email: 'lifter@example.com',
    accessToken: 'tok',
    refreshToken: 'ref',
  });
  useAuthStore.getState().setSession({
    userId: 'user-1',
    email: 'lifter@example.com',
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'lat-pulldown' });
  useAuthStore.getState().reset();
  useNetworkStore.getState().setOnline();
  useWorkoutStore.getState().resetSession();
  useProgramOverrideStore.setState({ overrides: {} });
  sessionSaveQueue.reset();
  vi.spyOn(AuthService, 'onAuthStateChange').mockReturnValue(() => {});
  setSignedIn();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(useLocalSearchParams).mockReturnValue({});
  useWorkoutStore.getState().resetSession();
  useProgramOverrideStore.setState({ overrides: {} });
  sessionSaveQueue.reset();
});

describe('Progression lines count reps (Analytics + Exercise Detail)', () => {
  it('300 x 9 then 300 x 10 rises on Analytics and Exercise Detail while session lines stay weight x reps', async () => {
    const t0 = daysAgoIso(10);
    const t1 = daysAgoIso(2);
    const history = [
      makeSession({
        id: 's-2',
        startedAt: t1,
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 300,
        reps: 10,
      }),
      makeSession({
        id: 's-1',
        startedAt: t0,
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 300,
        reps: 9,
      }),
    ];

    // 1. Analytics — Top lifts
    const analyticsRender = renderWithProviders(makeQueryClient(history), <AnalyticsScreen />);
    await waitFor(() => {
      expect(byTestId(analyticsRender.container, 'analytics-lift-lat-pulldown-dual-pulley')).toBeTruthy();
    });

    const whisperEl = byTestId(analyticsRender.container, 'analytics-progression-whisper');
    const whisperTexts = Array.from(whisperEl?.querySelectorAll('text') ?? []).map((t) => t.textContent);
    expect(whisperTexts).toEqual(['Top lifts', joinFacts(['Est. 1RM', 'lb'])]);
    const row = byTestId(analyticsRender.container, 'analytics-lift-row-lat-pulldown-dual-pulley');
    const fig = byTestId(analyticsRender.container, 'analytics-lift-figure-lat-pulldown-dual-pulley');
    expect(fig?.textContent).toBe(joinFacts(['390 → 400 lb', '+3%']));
    expect(row?.textContent).toContain(joinFacts(['dual pulley', 'est. 1RM']));

    // SVG y increases downward, so a rising line has y1 < y0.
    const coords = graphDataCoords(
      byTestId(analyticsRender.container, 'analytics-lift-graph-lat-pulldown-dual-pulley'),
    );
    expect(coords).toHaveLength(2);
    expect(coords[1][1]).toBeLessThan(coords[0][1]);
    analyticsRender.unmount();

    // 2. Exercise Detail — TRAJECTORY summary rises; session lines stay weight x reps
    vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'lat-pulldown' });
    const detailRender = renderWithProviders(makeQueryClient(history), <ExerciseDetailScreen />);
    await waitFor(() => {
      expect(byTestId(detailRender.container, 'entry-trend')).toBeTruthy();
    });

    expect(byTestId(detailRender.container, 'entry-trend')?.textContent).toBe(
      joinFacts(['Est. 1RM 390 → 400 lb', '+3%']),
    );
    expect(
      byTestId(detailRender.container, `entry-trajectory-line-${new Date(t1).getTime()}`)?.textContent,
    ).toContain('300 × 10');
    expect(
      byTestId(detailRender.container, `entry-trajectory-line-${new Date(t0).getTime()}`)?.textContent,
    ).toContain('300 × 9');
  });

  it('a fall in weight falls on Analytics and Exercise Detail', async () => {
    const history = [
      makeSession({
        id: 's-2',
        startedAt: daysAgoIso(2),
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 270,
        reps: 10,
      }),
      makeSession({
        id: 's-1',
        startedAt: daysAgoIso(10),
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 300,
        reps: 10,
      }),
    ];

    const analyticsRender = renderWithProviders(makeQueryClient(history), <AnalyticsScreen />);
    await waitFor(() => {
      expect(byTestId(analyticsRender.container, 'analytics-lift-figure-lat-pulldown-dual-pulley')).toBeTruthy();
    });

    expect(
      byTestId(analyticsRender.container, 'analytics-lift-figure-lat-pulldown-dual-pulley')?.textContent,
    ).toBe(joinFacts(['400 → 360 lb', '-10%']));
    const coords = graphDataCoords(
      byTestId(analyticsRender.container, 'analytics-lift-graph-lat-pulldown-dual-pulley'),
    );
    expect(coords).toHaveLength(2);
    // SVG y increases downward, so a falling line has y1 > y0.
    expect(coords[1][1]).toBeGreaterThan(coords[0][1]);
    analyticsRender.unmount();

    vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'lat-pulldown' });
    const detailRender = renderWithProviders(makeQueryClient(history), <ExerciseDetailScreen />);
    await waitFor(() => {
      expect(byTestId(detailRender.container, 'entry-trend')).toBeTruthy();
    });
    expect(byTestId(detailRender.container, 'entry-trend')?.textContent).toBe(
      joinFacts(['Est. 1RM 400 → 360 lb', '-10%']),
    );
  });

  it('a per-side lift is estimated on both sides on Analytics and Exercise Detail while session lines stay per-side', async () => {
    const t0 = daysAgoIso(10);
    const t1 = daysAgoIso(2);
    const history = [
      makeSession({
        id: 's-2',
        startedAt: t1,
        exerciseName: 'Dumbbell Curl',
        setupLabel: null,
        loadBasis: 'per-side',
        weightLb: 30,
        reps: 12,
      }),
      makeSession({
        id: 's-1',
        startedAt: t0,
        exerciseName: 'Dumbbell Curl',
        setupLabel: null,
        loadBasis: 'per-side',
        weightLb: 30,
        reps: 10,
      }),
    ];

    // 30 lb per side = 60 lb total load -> e1RM(60, 10) = 80 lb, e1RM(60, 12) = 84 lb (+5%).
    const analyticsRender = renderWithProviders(makeQueryClient(history), <AnalyticsScreen />);
    await waitFor(() => {
      expect(byTestId(analyticsRender.container, 'analytics-lift-figure-dumbbell-curl-')).toBeTruthy();
    });

    expect(
      byTestId(analyticsRender.container, 'analytics-lift-figure-dumbbell-curl-')?.textContent,
    ).toBe(joinFacts(['80 → 84 lb', '+5%']));
    expect(
      byTestId(analyticsRender.container, 'analytics-lift-row-dumbbell-curl-')?.textContent,
    ).toContain('est. 1RM');
    analyticsRender.unmount();

    vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'dumbbell-curl' });
    const detailRender = renderWithProviders(makeQueryClient(history), <ExerciseDetailScreen />);
    await waitFor(() => {
      expect(byTestId(detailRender.container, 'entry-trend')).toBeTruthy();
    });

    expect(byTestId(detailRender.container, 'entry-trend')?.textContent).toBe(
      joinFacts(['Est. 1RM 80 → 84 lb', '+5%']),
    );
    // Session lines beneath still print the per-side logged set weight x reps.
    expect(
      byTestId(detailRender.container, `entry-trajectory-line-${new Date(t1).getTime()}`)?.textContent,
    ).toContain('30 × 12');
    expect(
      byTestId(detailRender.container, `entry-trajectory-line-${new Date(t0).getTime()}`)?.textContent,
    ).toContain('30 × 10');
  });

  it('a first value of zero prints no percent on Analytics and Exercise Detail', async () => {
    const history = [
      makeSession({
        id: 's-2',
        startedAt: daysAgoIso(2),
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 300,
        reps: 10,
      }),
      makeSession({
        id: 's-1',
        startedAt: daysAgoIso(10),
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 0,
        reps: 10,
      }),
    ];

    const analyticsRender = renderWithProviders(makeQueryClient(history), <AnalyticsScreen />);
    await waitFor(() => {
      expect(byTestId(analyticsRender.container, 'analytics-lift-figure-lat-pulldown-dual-pulley')).toBeTruthy();
    });

    const analyticsFig = byTestId(
      analyticsRender.container,
      'analytics-lift-figure-lat-pulldown-dual-pulley',
    );
    const analyticsRow = byTestId(
      analyticsRender.container,
      'analytics-lift-row-lat-pulldown-dual-pulley',
    );
    expect(analyticsFig?.textContent).toBe('0 → 400 lb');
    expect(analyticsFig?.textContent).not.toContain('%');
    expect(analyticsRow?.getAttribute('aria-label')).not.toContain('percent');
    analyticsRender.unmount();

    vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'lat-pulldown' });
    const detailRender = renderWithProviders(makeQueryClient(history), <ExerciseDetailScreen />);
    await waitFor(() => {
      expect(byTestId(detailRender.container, 'entry-trend')).toBeTruthy();
    });

    const trendEl = byTestId(detailRender.container, 'entry-trend');
    expect(trendEl?.textContent).toBe('Est. 1RM 0 → 400 lb');
    expect(trendEl?.textContent).not.toContain('%');
    expect(trendEl?.getAttribute('aria-label')).not.toContain('percent');
  });

  it('the records screen bests are unchanged', () => {
    const history = [
      makeSession({
        id: 's-2',
        startedAt: '2026-12-10T12:00:00.000Z',
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 300,
        reps: 10,
      }),
      makeSession({
        id: 's-1',
        startedAt: '2026-12-03T12:00:00.000Z',
        exerciseName: 'Lat Pulldown',
        setupLabel: 'dual pulley',
        weightLb: 300,
        reps: 9,
      }),
    ];

    const bests = computePersonalBests(history);
    expect(bests).toHaveLength(1);
    const pb = bests[0];
    expect(pb.bestReps).toBe(10);
    expect(pb.bestE1rm).toBeCloseTo(
      effectiveE1rmKg({
        weightKg: fromDisplayWeight(300, 'lb'),
        reps: 10,
        loadBasis: 'total',
      }),
      6,
    );

    const { container } = render(
      <ThemeProvider>
        <BestsRow pb={pb} unit="lb" adjustedE1rm={pb.bestE1rm} />
      </ThemeProvider>,
    );

    expect(byTestId(container, `gauge-wall-figure-${pb.key}`)?.textContent).toBe('400');
    expect(byTestId(container, `gauge-wall-meta-${pb.key}`)?.textContent).toBe(
      formatBestsMeta({
        bestAt: pb.bestAt,
        displayWeight: '300',
        unit: 'lb',
        bestReps: 10,
      }),
    );
  });

  it('the plate counter prints without quotation marks on the exercise page', async () => {
    const entry = SYSTEM_EXERCISES_BY_SLUG['lat-pulldown'];
    expect(entry?.image).toBeTruthy();
    expect(entry?.imageB).toBeTruthy();

    vi.mocked(useLocalSearchParams).mockReturnValue({ slug: 'lat-pulldown' });
    const { container } = renderWithProviders(makeQueryClient([]), <ExerciseDetailScreen />);

    await waitFor(() => {
      expect(byTestId(container, 'entry-plate')).toBeTruthy();
    });

    const plate = byTestId(container, 'entry-plate')!;
    expect(byTestId(container, 'entry-plate-image-a')).toBeTruthy();
    expect(byTestId(container, 'entry-plate-image-b')).toBeTruthy();
    expect(plate.textContent ?? '').not.toContain("'");
    expect(plate.textContent ?? '').not.toContain('"');
  });

  it('a long lift name on Analytics wraps full width without truncation above the figure and est. 1RM note', async () => {
    const kgProfile: Profile = { ...SIGNED_IN_PROFILE, weightUnit: 'kg' };
    const history = [
      makeSession({
        id: 's-2',
        startedAt: daysAgoIso(2),
        exerciseName: 'Straight-Arm Pulldown',
        setupLabel: null,
        weightLb: 100,
        reps: 10,
      }),
      makeSession({
        id: 's-1',
        startedAt: daysAgoIso(10),
        exerciseName: 'Straight-Arm Pulldown',
        setupLabel: null,
        weightLb: 88,
        reps: 10,
      }),
    ];

    const analyticsRender = renderWithProviders(
      makeQueryClient(history, kgProfile),
      <AnalyticsScreen />,
    );
    await waitFor(() => {
      expect(
        byTestId(analyticsRender.container, 'analytics-lift-row-straight-arm-pulldown-'),
      ).toBeTruthy();
    });

    const whisperEl = byTestId(analyticsRender.container, 'analytics-progression-whisper');
    const whisperTexts = Array.from(whisperEl?.querySelectorAll('text') ?? []).map(
      (t) => t.textContent,
    );
    expect(whisperTexts).toEqual(['Top lifts', joinFacts(['Est. 1RM', 'kg'])]);

    const row = byTestId(analyticsRender.container, 'analytics-lift-row-straight-arm-pulldown-')!;
    const texts = Array.from(row.querySelectorAll('text'));
    expect(texts[0]?.textContent).toBe('Straight-Arm Pulldown');
    const nameKey = Object.keys(texts[0]!).find((k) => k.startsWith('__reactProps'));
    const nameProps = nameKey
      ? ((texts[0] as unknown as Record<string, Record<string, unknown>>)[nameKey] ?? {})
      : {};
    expect(nameProps.numberOfLines).toBeUndefined();

    const fig = byTestId(analyticsRender.container, 'analytics-lift-figure-straight-arm-pulldown-');
    expect(fig?.textContent).toContain('→');
    expect(fig?.textContent).toContain('kg');
    expect(texts[2]?.textContent).toBe('est. 1RM');
  });
});
