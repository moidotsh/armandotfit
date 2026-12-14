// __tests__/scripts/audit-sideways.test.ts
//
// Focused unit tests for the SW audit's pure check functions. The audit
// script exports its scanner and allowlist; these tests pin the detection
// contract so future tweaks don't silently widen or narrow the gate.
//
// Test scope:
//   - SW1-scrollview: `horizontal` on a ScrollView tag, in every spelling
//     (bare, `={true}`, multi-line, `Animated.ScrollView`), and the
//     non-matches (`accessibilityLabel="horizontal"`, a `horizontal` key
//     inside an expression, comment lines)
//   - SW2-overflow: overflowX auto/scroll, not 'hidden'/'visible'
//   - SW3-stale: the allowlist is exactly as long as the truth
//   - The live tree: nothing under app/ or components/ scrolls sideways
//     outside the reasoned allowlist (the audit is the guard — the
//     components carry no `horizontal` prop by construction)
//
// These tests do NOT spawn the script as a subprocess.

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, extname } from 'path';
import {
  ALLOWLIST,
  findHorizontalScrollView,
  findStaleAllowances,
  jsxOpeningTagEnd,
  scanFile,
  scanHorizontalScrollViews,
  scanOverflowX,
} from '../../scripts/audit-sideways';

describe('audit-sideways (the sideways law)', () => {
  it('finds a horizontal ScrollView in every spelling and names its line', () => {
    const source = [
      "import { ScrollView, Animated } from 'react-native';",
      '<ScrollView horizontal />',
      '<ScrollView',
      '  horizontal={true}',
      '  showsHorizontalScrollIndicator={false}',
      '/>',
      '<Animated.ScrollView horizontal />',
    ].join('\n');
    const violations = scanHorizontalScrollViews(source, 'app/x.tsx');
    expect(violations.map((v) => [v.check, v.line])).toEqual([
      ['SW1-scrollview', 2],
      ['SW1-scrollview', 3],
      ['SW1-scrollview', 7],
    ]);
    expect(violations.map((v) => v.file)).toEqual(['app/x.tsx', 'app/x.tsx', 'app/x.tsx']);
  });

  it('does not flag a vertical ScrollView, a `horizontal` word inside a string or expression, or a comment', () => {
    const clean = [
      "import { ScrollView } from 'react-native';",
      '<ScrollView accessibilityLabel="horizontal" showsHorizontalScrollIndicator={false} />',
      '<ScrollView style={{ flexDirection: isHorizontal ? "row" : "column" }} />',
      '// <ScrollView horizontal /> in prose',
      '{/* <ScrollView horizontal /> */}',
      '<ScrollView>{items.map((i) => <Row key={i} />)}</ScrollView>',
    ].join('\n');
    expect(scanHorizontalScrollViews(clean, 'app/x.tsx')).toEqual([]);
    // The raw finder reads prose too; the comment-line skip is the scan's.
    const uncommented = clean
      .split('\n')
      .filter((l) => !l.includes('in prose') && !l.includes('{/*'))
      .join('\n');
    expect(findHorizontalScrollView(uncommented)).toBe(-1);
  });

  it('reads a JSX opening tag to its own close, past strings and nested braces', () => {
    const source = '<ScrollView label="a > b" style={{ a: { b: ">" } }} horizontal />';
    expect(jsxOpeningTagEnd(source, '<ScrollView'.length)).toBe(source.length);
    expect(findHorizontalScrollView(source)).toBe(0);
    expect(findHorizontalScrollView('<ScrollView><View /></ScrollView> horizontal')).toBe(-1);
  });

  it('flags overflowX auto and scroll, not hidden or visible', () => {
    const source = [
      "const s = StyleSheet.create({",
      "  a: { overflowX: 'auto' },",
      '  b: { overflowX: "scroll" },',
      "  c: { overflowX: 'hidden' },",
      "  d: { overflowX: 'visible' },",
      "  // e: { overflowX: 'scroll' },",
      '});',
    ].join('\n');
    const violations = scanOverflowX(source, 'components/y.tsx');
    expect(violations.map((v) => v.line)).toEqual([2, 3]);
    expect(violations[0].check).toBe('SW2-overflow');
    expect(violations[0].message).toContain("overflowX: auto");
  });

  it('keeps the allowlist honest: a reason per entry, and an entry goes stale when its file stops scrolling', () => {
    expect(ALLOWLIST.length).toBeGreaterThanOrEqual(1);
    for (const entry of ALLOWLIST) {
      expect(entry.file).toMatch(/^(app|components)\//);
      expect(entry.reason.length).toBeGreaterThan(20);
    }
    const analytics = ALLOWLIST.find((e) => e.file === 'app/analytics.tsx');
    expect(analytics?.reason).toContain('year calendar');

    const files = new Set(ALLOWLIST.map((e) => e.file));
    expect(findStaleAllowances(files)).toEqual([]);
    expect(findStaleAllowances(new Set())).toHaveLength(ALLOWLIST.length);
    files.delete('app/analytics.tsx');
    expect(findStaleAllowances(files).map((e) => e.file)).toEqual(['app/analytics.tsx']);
  });

  it('guards the live tree: nothing under app/ or components/ scrolls sideways outside the reasoned allowlist', () => {
    const root = process.cwd();
    const excluded = new Set(['node_modules', 'dist', '.git', '.next', '.expo', '__tests__', '__mocks__']);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) {
          if (!excluded.has(entry)) walk(full);
        } else if (extname(full) === '.ts' || extname(full) === '.tsx') {
          files.push(full);
        }
      }
    };
    walk(join(root, 'app'));
    walk(join(root, 'components'));

    const allowed = new Set(ALLOWLIST.map((e) => e.file));
    const offenders: string[] = [];
    const tripped = new Set<string>();
    for (const file of files) {
      const rel = relative(root, file).split('\\').join('/');
      const found = scanFile(readFileSync(file, 'utf8'), rel);
      if (found.length > 0) tripped.add(rel);
      if (found.length > 0 && !allowed.has(rel)) offenders.push(`${rel}:${found[0].line}`);
    }
    expect(offenders).toEqual([]);
    // And every allowlisted file is still an actual exception.
    for (const entry of ALLOWLIST) expect(tripped.has(entry.file)).toBe(true);

    // The two grids and the strip carry no sideways scroller by construction.
    for (const rel of [
      'components/composed/SessionTimetable.tsx',
      'components/composed/StationSets.tsx',
    ]) {
      const content = readFileSync(join(root, rel), 'utf8');
      expect(scanFile(content, rel)).toEqual([]);
      expect(content).not.toMatch(/\bhorizontal\b/);
    }
  });
});
