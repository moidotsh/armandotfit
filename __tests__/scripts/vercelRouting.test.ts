// __tests__/scripts/vercelRouting.test.ts
// Regression tests for Vercel static-export routing contract.
// Expo Router exports one pre-rendered HTML file per route (`web.output: "static"`).
// Serving `/index.html` via a catch-all rewrite for deep routes like `/login`
// delivers Home HTML to the Login route and triggers React hydration error #418.

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');

interface VercelConfig {
  cleanUrls?: boolean;
  outputDirectory?: string;
  rewrites?: Array<{ source: string; destination: string }>;
}

const D3_STATIC_ROUTES = [
  '/',
  '/login',
  '/forgot-password',
  '/register',
  '/settings',
  '/program',
  '/progression',
  '/analytics',
  '/exercise-database',
  '/exercise-detail',
  '/workout-detail',
  '/split-lab',
  '/split-selection',
  '/couple',
] as const;

describe('Vercel static-export routing contract', () => {
  const vercelJson = JSON.parse(
    readFileSync(join(ROOT, 'vercel.json'), 'utf8'),
  ) as VercelConfig;

  it('enables cleanUrls so extensionless routes serve their own static HTML', () => {
    expect(vercelJson.cleanUrls).toBe(true);
    expect(vercelJson.outputDirectory).toBe('dist');
  });

  it('does not rewrite all paths to /index.html', () => {
    const catchAllToIndex = (vercelJson.rewrites ?? []).some(
      (r) => r.destination === '/index.html' || r.destination === '/index',
    );
    expect(catchAllToIndex).toBe(false);
  });

  it('has a matching Expo Router route file for every D3 entry and +not-found', () => {
    for (const route of D3_STATIC_ROUTES) {
      const file = route === '/' ? 'app/index.tsx' : `app${route}.tsx`;
      expect(existsSync(join(ROOT, file)), `missing ${file}`).toBe(true);
    }
    expect(existsSync(join(ROOT, 'app/+not-found.tsx'))).toBe(true);
  });

  it('mirrors +not-found.html to 404.html in scripts/inject-critical-web.ts', () => {
    const injector = readFileSync(
      join(ROOT, 'scripts/inject-critical-web.ts'),
      'utf8',
    );
    expect(injector).toContain('+not-found.html');
    expect(injector).toContain('404.html');
  });
});
