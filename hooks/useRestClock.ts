// hooks/useRestClock.ts
//
// THE REST CLOCK's read side (docs/architecture/gauge-thesis.md
// §7): derives the countdown from the store's endsAt against a
// re-ticking now. `remainingSec` floors to whole seconds (mono
// figures never show sub-second jitter); `settled` is the derived
// rest-over state (the readout persists, muted, until the next log
// or a dismiss). The clock itself NEVER animates — time-driven
// figures render static (thesis §6, F2's law).

import { useCallback, useMemo } from 'react';
import { useRestStore, type RestSide } from '../stores';
import { useNowTick } from './useNowTick';

export function useRestClock(side: RestSide = 'you') {
  const now = useNowTick();
  const endsAt = useRestStore((s) => (side === 'partner' ? s.partnerEndsAt : s.endsAt));
  const start = useRestStore((s) => s.startRest);
  const adjust = useRestStore((s) => s.adjustRest);
  const dismiss = useRestStore((s) => s.dismissRest);
  const startRest = useCallback((sec?: number) => start(sec, side), [start, side]);
  const adjustRest = useCallback(
    (deltaSeconds: number) => adjust(deltaSeconds, side),
    [adjust, side],
  );
  const dismissRest = useCallback(() => dismiss(side), [dismiss, side]);

  const active = endsAt != null;
  const remainingSec = useMemo(() => {
    if (endsAt == null) return 0;
    return Math.max(0, Math.floor((endsAt - now) / 1000));
  }, [endsAt, now]);
  const settled = active && remainingSec <= 0;

  /** The mono readout: m:ss — 1:30, 0:45, 0:00. */
  const readout = useMemo(() => {
    const m = Math.floor(remainingSec / 60);
    const s = remainingSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }, [remainingSec]);

  return { active, remainingSec, settled, readout, startRest, adjustRest, dismissRest };
}
