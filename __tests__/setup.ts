import { vi } from 'vitest';

// Import jest-dom with vitest setup - must come after vi import.
import '@testing-library/jest-dom/vitest';

// Define React Native globals expected by utils/logger.ts and several
// hooks/contexts. Vitest's jsdom env does not define __DEV__, so any
// module that references it bare would throw `ReferenceError: __DEV__ is not
// defined` at import time — failing every test that transitively pulls in
// utils/, services/, context/, or stores. `false` mirrors the production code path.
(globalThis as any).__DEV__ = false;

// Mock AsyncStorage.
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(() => Promise.resolve(null)),
    setItem: vi.fn(() => Promise.resolve()),
    removeItem: vi.fn(() => Promise.resolve()),
    clear: vi.fn(() => Promise.resolve()),
    getAllKeys: vi.fn(() => Promise.resolve([])),
    multiGet: vi.fn(() => Promise.resolve([])),
    multiSet: vi.fn(() => Promise.resolve()),
    multiRemove: vi.fn(() => Promise.resolve()),
  },
}));

// React Native is mocked via resolve.alias → __mocks__/react-native.ts in
// vitest.config.ts. Do NOT add a vi.mock('react-native', ...) here: the two
// would race and the inline factory would shadow the alias-resolved file,
// which is where the host-component forwardRef mocks live (the ones that
// resolve function-style `style` props and stringify accessibilityState).
// Keep this file for the modules that don't have a dedicated __mocks__ file.

// Mock react-native-safe-area-context. Required the moment any test pulls
// in the MobilePremium barrel: MobileNavDrawer imports useSafeAreaInsets,
// and the real package's JS distribution pulls in react-native's Flow-
// syntax index.js, which vitest's transform can't parse. Mock must
// register before the first indirect import resolves.
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: vi.fn(() => ({ top: 0, bottom: 0, left: 0, right: 0 })),
  useSafeAreaFrame: vi.fn(() => ({ x: 0, y: 0, width: 1024, height: 768 })),
}));

// Mock expo modules.
vi.mock('expo-router', () => ({
  useRouter: vi.fn(() => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    navigate: vi.fn(),
  })),
  useLocalSearchParams: vi.fn(() => ({})),
  useGlobalSearchParams: vi.fn(() => ({})),
  usePathname: vi.fn(() => '/'),
  useSegments: vi.fn(() => ['/']),
  Link: 'Link',
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    navigate: vi.fn(),
  },
  Stack: {
    Screen: 'Screen',
  },
  Tabs: {
    Screen: 'Screen',
  },
}));

vi.mock('expo-constants', () => ({
  default: {
    expoConfig: {
      extra: {
        supabaseUrl: 'https://test.supabase.co',
        supabaseAnonKey: 'test-anon-key',
      },
    },
  },
}));

vi.mock('expo-crypto', () => ({
  digestStringAsync: vi.fn(() => Promise.resolve('hashed-value')),
  CryptoDigestAlgorithm: {
    SHA256: 'SHA256',
  },
  CryptoEncoding: {
    HEX: 'HEX',
  },
}));

vi.mock('expo-haptics', () => {
  const api = {
    impactAsync: vi.fn(),
    notificationAsync: vi.fn(),
    selectionAsync: vi.fn(),
    ImpactFeedbackStyle: {
      Light: 'Light',
      Medium: 'Medium',
      Heavy: 'Heavy',
      Rigid: 'Rigid',
      Soft: 'Soft',
    },
    NotificationFeedbackType: {
      Success: 'success',
      Warning: 'warning',
      Error: 'error',
    },
  };
  // Both shapes: `import * as Haptics` reads the named exports (utils/
  // haptics.ts does), default-import consumers read `default`.
  return { ...api, default: api };
});

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(() => Promise.resolve(null)),
  setItemAsync: vi.fn(() => Promise.resolve()),
  deleteItemAsync: vi.fn(() => Promise.resolve()),
}));

// Mock expo-clipboard. Required because the hooks barrel re-exports
// useCopyForAi, which imports expo-clipboard. Without this mock, any
// test that pulls in @hooks/ would try to load expo-modules-core's
// EventEmitter, which vitest's jsdom env can't resolve.
vi.mock('expo-clipboard', () => ({
  setStringAsync: vi.fn(() => Promise.resolve(true)),
  getStringAsync: vi.fn(() => Promise.resolve('')),
}));

// Mock expo-linking. The partner invite (Q2, utils/partnerInvite.ts)
// builds its native origin through createURL; expo-linking pulls
// expo-modules-core, which vitest's jsdom env cannot resolve.
vi.mock('expo-linking', () => ({
  createURL: (path: string) => `armandotfit://${path.replace(/^\//, '')}`,
}));

// Mock tamagui.
vi.mock('tamagui', () => ({
  View: 'View',
  Text: 'Text',
  XStack: 'XStack',
  YStack: 'YStack',
  ZStack: 'ZStack',
  Spacer: 'Spacer',
  ScrollView: 'ScrollView',
  Input: 'Input',
  TextArea: 'TextArea',
  Button: 'Button',
  Switch: 'Switch',
  Label: 'Label',
  Paragraph: 'Paragraph',
  H1: 'H1',
  H2: 'H2',
  H3: 'H3',
  H4: 'H4',
  H5: 'H5',
  H6: 'H6',
  Spinner: 'Spinner',
  Image: 'Image',
  useTheme: vi.fn(() => ({
    name: 'light',
  })),
  useMedia: vi.fn(() => ({
    sm: false,
    md: true,
    lg: false,
    xl: false,
  })),
  // Identity pass-through: components use it to resolve theme variable
  // objects to plain values; the mock theme only holds plain strings.
  getVariableValue: vi.fn((value: unknown) => value),
  // Stable viewport for components that measure (charts, gauges, grids).
  useWindowDimensions: vi.fn(() => ({
    width: 1024,
    height: 768,
    scale: 1,
    fontScale: 1,
  })),
  themed: vi.fn((component) => component),
  createTamagui: vi.fn((config) => config),
  config: {},
  TamaguiProvider: ({ children }: { children: React.ReactNode }) => children,
  SizableText: 'SizableText',
  Circle: 'Circle',
  Square: 'Square',
  Stack: 'Stack',
  Theme: 'Theme',
}));

// Mock @tamagui/lucide-icons-2: every icon the installed package exports
// answers its own name (a string). The list derives from the package's
// type declarations — the runtime module can't execute under jsdom (its
// dependency chain carries react-native-only syntax), and a hand-kept
// list grows one entry per icon.
vi.mock('@tamagui/lucide-icons-2', async () => {
  const { readFileSync } = await import('node:fs');
  const dts = readFileSync(
    'node_modules/@tamagui/lucide-icons-2/types/index.d.ts',
    'utf8',
  );
  const mocked: Record<string, string> = {};
  for (const match of dts.matchAll(/export \{ (\w+) \} from/g)) {
    mocked[match[1]] = match[1];
  }
  return mocked;
});

// Mock @supabase/supabase-js.
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: {
      signInWithPassword: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
      signOut: vi.fn(() => Promise.resolve({ error: null })),
      getSession: vi.fn(() => Promise.resolve({ data: { session: null }, error: null })),
      getUser: vi.fn(() => Promise.resolve({ data: { user: null }, error: null })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      recoverSession: vi.fn(() => Promise.resolve({ data: { session: null }, error: null })),
      setSession: vi.fn(() => Promise.resolve({ data: { session: null }, error: null })),
    },
    functions: {
      invoke: vi.fn(() => Promise.resolve({ data: null, error: null })),
    },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          single: vi.fn(() => Promise.resolve({ data: null, error: null })),
          maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
          limit: vi.fn(() => Promise.resolve({ data: [], error: null })),
        })),
        order: vi.fn(() => ({
          limit: vi.fn(() => Promise.resolve({ data: [], error: null })),
        })),
      })),
      insert: vi.fn(() => Promise.resolve({ data: null, error: null })),
      update: vi.fn(() => ({
        eq: vi.fn(() => Promise.resolve({ data: null, error: null })),
      })),
      delete: vi.fn(() => ({
        eq: vi.fn(() => Promise.resolve({ data: null, error: null })),
      })),
      upsert: vi.fn(() => Promise.resolve({ data: null, error: null })),
    })),
    rpc: vi.fn(() => Promise.resolve({ data: null, error: null })),
    channel: vi.fn(() => ({
      on: vi.fn(() => ({ subscribe: vi.fn() })),
    })),
    removeChannel: vi.fn(),
  })),
}));

// Global test utilities.
// Class form (not vi.fn().mockImplementation) so `new ResizeObserver(...)` is
// a real constructor call — required by hooks/useContainerQuery.ts. Vitest's
// mock-implementation fn is not constructable in newer V8 under jsdom.
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// Mock window.matchMedia.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// Polyfill window.localStorage when missing or throwing. On Node 26 without
// --localstorage-file, globalThis.localStorage is a built-in accessor that
// returns undefined, so Vitest's jsdom populateGlobal sees the key as taken
// and skips copying jsdom's Storage onto globalThis/window.
const hasWorkingStorage = (target: { localStorage?: unknown }): boolean => {
  try {
    const storage = target.localStorage as Partial<Storage> | undefined;
    return (
      storage != null &&
      typeof storage.getItem === 'function' &&
      typeof storage.setItem === 'function' &&
      typeof storage.removeItem === 'function' &&
      typeof storage.clear === 'function'
    );
  } catch {
    return false;
  }
};

const createMemoryStorage = (): Storage => {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(String(key)) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(String(key));
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
};

if (!hasWorkingStorage(window)) {
  const memoryStorage = createMemoryStorage();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    writable: true,
    value: memoryStorage,
  });
  if (!hasWorkingStorage(globalThis)) {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: memoryStorage,
    });
  }
}

// Suppress console errors in tests unless explicitly asserted.
vi.spyOn(console, 'error').mockImplementation(() => {});

// No fetch leaves the test process. Home mounts the update banner (Q6),
// which probes `/` at runtime on the web; under jsdom the probe rejects
// and the banner renders nothing. A test that puts the banner under
// test stubs `fetch` with its own answer (vi.stubGlobal).
vi.stubGlobal(
  'fetch',
  vi.fn(() => Promise.reject(new TypeError('fetch is not available in tests'))),
);
