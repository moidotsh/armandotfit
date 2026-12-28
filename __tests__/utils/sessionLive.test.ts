// __tests__/utils/sessionLive.test.ts
//
// The front rule for the realtime socket: returning to the app rebuilds
// the socket at once (a socket that died while the app was away would
// wait 25-50 s for the heartbeat to notice). With no channel open there
// is nothing to rebuild, and however many hooks ask, one AppState
// listener is registered for the app's life.
//
// The supabase client is the setup-file vi.mock singleton (it carries no
// realtime piece); each test sets the realtime piece on that instance.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppState } from 'react-native';
import { supabase } from '../../utils/supabase/client';
import { ensureRealtimeAfterForeground, reconnectRealtimeNow } from '../../utils/supabase/sessionLive';

interface RealtimeStub {
  channels: unknown[];
  disconnect: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn>;
}

function stubRealtime(channels: unknown[]): RealtimeStub {
  const realtime: RealtimeStub = { channels, disconnect: vi.fn(), connect: vi.fn() };
  (supabase as unknown as Record<string, unknown>).realtime = realtime;
  return realtime;
}

let onAppState: ((state: string) => void) | null = null;

beforeEach(() => {
  onAppState = null;
  vi.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    onAppState = handler as (state: string) => void;
    return { remove: () => {} };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Let the handler's fire-and-forget reconnect run to its end. */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('reconnectRealtimeNow', () => {
  it('with a channel open it disconnects, then connects', async () => {
    const realtime = stubRealtime([{ topic: 'at-user:user-2' }]);
    await reconnectRealtimeNow();
    expect(realtime.disconnect).toHaveBeenCalledTimes(1);
    expect(realtime.connect).toHaveBeenCalledTimes(1);
    expect(realtime.disconnect.mock.invocationCallOrder[0]).toBeLessThan(
      realtime.connect.mock.invocationCallOrder[0],
    );
  });

  it('with no channel open it touches neither', async () => {
    const realtime = stubRealtime([]);
    await reconnectRealtimeNow();
    expect(realtime.disconnect).not.toHaveBeenCalled();
    expect(realtime.connect).not.toHaveBeenCalled();
  });
});

describe('ensureRealtimeAfterForeground', () => {
  it('registers one listener: an active event reconnects while a channel is open, does nothing with none, and a second call adds no listener', async () => {
    const open = stubRealtime([{ topic: 'at-live:s-run' }]);
    ensureRealtimeAfterForeground();
    expect(AppState.addEventListener).toHaveBeenCalledTimes(1);

    onAppState?.('active');
    await flush();
    expect(open.disconnect).toHaveBeenCalledTimes(1);
    expect(open.connect).toHaveBeenCalledTimes(1);

    // Not the front: nothing.
    onAppState?.('background');
    await flush();
    expect(open.disconnect).toHaveBeenCalledTimes(1);

    // The channels closed meanwhile: nothing to rebuild.
    const closed = stubRealtime([]);
    onAppState?.('active');
    await flush();
    expect(closed.disconnect).not.toHaveBeenCalled();
    expect(closed.connect).not.toHaveBeenCalled();

    // A second ask registers no second listener.
    ensureRealtimeAfterForeground();
    ensureRealtimeAfterForeground();
    expect(AppState.addEventListener).toHaveBeenCalledTimes(1);
  });
});
