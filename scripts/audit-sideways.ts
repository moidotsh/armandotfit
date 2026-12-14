#!/usr/bin/env bun
/**
 * scripts/audit-sideways.ts
 *
 * SW — THE SIDEWAYS LAW
 *
 * Nothing in the app scrolls sideways unless a written reason says so
 * (owner, 2026-12-14: "i dont want to scroll it (or anything in the app)
 * horizontally unless theres a good reason to"). The session's grids used
 * to be horizontal ScrollViews whose content was sized by the widest cell
 * — the Board's live cell outgrew its column by two pixels and the whole
 * table jiggled sideways. Now the Board, the receipt and the Floor's set
 * strip share their container's width and wrap (components/composed/
 * SessionTimetable.tsx → `fitColumns`), and this audit keeps the next
 * surface honest.
 *
 * Walks app/ and components/ and fails on:
 *
 *   SW1-scrollview — a `horizontal` prop on a ScrollView (any ScrollView
 *                    opening tag: `<ScrollView horizontal …>`, also
 *                    `<Animated.ScrollView …>`). Way out: wrap the row
 *                    (`flexWrap: 'wrap'`, or `fitColumns` for a timetable),
 *                    share the width, or add a reasoned allowlist entry.
 *
 *   SW2-overflow    — `overflowX: 'auto' | 'scroll'` in any style (a
 *                    sideways scroller built by hand). Same ways out.
 *
 *   SW3-stale       — an allowlist entry whose file no longer scrolls
 *                    sideways. The allowlist carries a REASON per entry
 *                    and stays exactly as long as the truth does.
 *
 * The allowlist (ALLOWLIST below) is the one escape hatch, and every
 * entry carries its reason in writing: the Analytics year calendar (the
 * owner-acknowledged exception) and the kit's dormant FilterChipGroup
 * `oneRow` branch (no route opts in; shell-synced). Comment lines are
 * skipped like every other audit (a `//`, `/*`, `*` or `{/*` prefix
 * before the match).
 *
 * Run: `bun run scripts/audit-sideways.ts`
 * Exits 1 on any violation, 0 otherwise. Chained into `lint:structure`.
 *
 * The pure scan functions are exported for
 * __tests__/scripts/audit-sideways.test.ts; importing the module is
 * side-effect-free (`main()` runs only under `import.meta.main`).
 */

import { readdirSync, readFileSync, statSync } from 'fs';
import { extname, join, relative } from 'path';

const ROOT = process.cwd();
const SCOPED_DIRS = ['app', 'components'].map((dir) => join(ROOT, dir));

const EXCLUDE_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.next',
  '.expo',
  '__tests__',
  '__mocks__',
]);

// ── The allowlist — one reasoned entry per written exception ──────────

export interface SidewaysAllowance {
  /** Repo-relative path, POSIX separators. */
  file: string;
  /** The written reason — printed with the PASS line so it stays read. */
  reason: string;
}

export const ALLOWLIST: readonly SidewaysAllowance[] = [
  {
    file: 'app/analytics.tsx',
    reason:
      'the year calendar (weeks across, days down): a year of week columns cannot fold; it fits today and is the one written exception',
  },
  {
    file: 'components/MobilePremium/FilterChipGroup.tsx',
    reason:
      'kit primitive, shell-synced: its `oneRow` sideways branch is opted into by no route (the showcase passes oneRow={false}); dropping the branch is a shell change, taken in arqavellum first',
  },
];

// ── File walking (shared shape with the other audit scripts) ─────────

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry)) continue;
      walk(full, out);
    } else if (st.isFile() && (extname(full) === '.tsx' || extname(full) === '.ts')) {
      out.push(full);
    }
  }
  return out;
}

// ── Shared helpers (mirror audit-component-quality.ts conventions) ───

// A line whose portion before the match starts with `//`, `/*`, `*`
// (JSDoc continuation), or `{/*` (JSX comment) is a comment — not a
// live statement. Same heuristic as audit-component-quality.ts and
// audit-ui-theme.ts.
const COMMENT_PREFIX_REGEX = /^\s*(\/\/|\/\*|\*|\{\/\*)/;

function lineOf(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content[i] === '\n') line++;
  }
  return line;
}

function textBeforeMatchOnLine(content: string, matchIndex: number): string {
  let lineStart = matchIndex;
  while (lineStart > 0 && content[lineStart - 1] !== '\n') lineStart--;
  return content.slice(lineStart, matchIndex);
}

function isCommentLine(content: string, matchIndex: number): boolean {
  return COMMENT_PREFIX_REGEX.test(textBeforeMatchOnLine(content, matchIndex));
}

// ── Detection (exported for the test) ─────────────────────────────────

export type SidewaysCheck = 'SW1-scrollview' | 'SW2-overflow' | 'SW3-stale';

export interface Violation {
  check: SidewaysCheck;
  file: string;
  line: number;
  message: string;
}

const WAY_OUT =
  'Wrap the row onto further lines (`flexWrap: \'wrap\'`, or `fitColumns` from components/composed/SessionTimetable.tsx for a timetable), share the container\'s width, or — only with a written reason — add the file to ALLOWLIST in scripts/audit-sideways.ts.';

/** Any ScrollView opening tag: `<ScrollView`, `<Animated.ScrollView`, `<React.ScrollView`. */
export const SCROLLVIEW_OPEN_REGEX = /<\s*(?:[A-Za-z_$][\w$]*\s*\.\s*)*ScrollView\b/g;

/**
 * The end index (exclusive) of a JSX opening tag that starts at
 * `from` (just past the tag name): the first `>` at brace depth zero
 * outside strings. Returns -1 when the tag never closes.
 */
export function jsxOpeningTagEnd(source: string, from: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = from; i < source.length; i += 1) {
    const ch = source[i];
    if (quote != null) {
      if (ch === '\\') {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      depth += 1;
      continue;
    }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0 && ch === '>') return i + 1;
  }
  return -1;
}

/** Strip quoted strings and `{…}` expressions, leaving attribute names. */
function attributeNamesOnly(tag: string): string {
  let out = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < tag.length; i += 1) {
    const ch = tag[i];
    if (quote != null) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      depth += 1;
      continue;
    }
    if (ch === '}') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0) out += ch;
  }
  return out;
}

const HORIZONTAL_ATTRIBUTE_REGEX = /(^|[\s/])horizontal\b/;

/**
 * A `horizontal` attribute on a ScrollView opening tag. Returns the
 * index of the tag's `<`, or -1.
 */
export function findHorizontalScrollView(source: string, from = 0): number {
  SCROLLVIEW_OPEN_REGEX.lastIndex = Math.max(0, from);
  for (let m = SCROLLVIEW_OPEN_REGEX.exec(source); m != null; m = SCROLLVIEW_OPEN_REGEX.exec(source)) {
    const tagStart = m.index;
    const tagEnd = jsxOpeningTagEnd(source, tagStart + m[0].length);
    if (tagEnd < 0) continue;
    const tag = source.slice(tagStart, tagEnd);
    if (HORIZONTAL_ATTRIBUTE_REGEX.test(attributeNamesOnly(tag))) {
      return tagStart;
    }
  }
  return -1;
}

/** `overflowX: 'auto'` / `'scroll'` — a sideways scroller built by hand. */
export const OVERFLOW_X_REGEX = /\boverflowX\s*:\s*['"](auto|scroll)['"]/g;

// ── Scans (pure; exported for the test) ───────────────────────────────

export function scanHorizontalScrollViews(content: string, fileRel: string): Violation[] {
  const out: Violation[] = [];
  let from = 0;
  for (let idx = findHorizontalScrollView(content, from); idx >= 0; idx = findHorizontalScrollView(content, from)) {
    from = idx + 1;
    if (isCommentLine(content, idx)) continue;
    out.push({
      check: 'SW1-scrollview',
      file: fileRel,
      line: lineOf(content, idx),
      message: `A ScrollView carries the \`horizontal\` prop — the surface scrolls sideways. ${WAY_OUT}`,
    });
  }
  return out;
}

export function scanOverflowX(content: string, fileRel: string): Violation[] {
  const out: Violation[] = [];
  OVERFLOW_X_REGEX.lastIndex = 0;
  for (let m = OVERFLOW_X_REGEX.exec(content); m != null; m = OVERFLOW_X_REGEX.exec(content)) {
    if (isCommentLine(content, m.index)) continue;
    out.push({
      check: 'SW2-overflow',
      file: fileRel,
      line: lineOf(content, m.index),
      message: `\`overflowX: ${m[1]}\` — a sideways scroller built by hand. ${WAY_OUT}`,
    });
  }
  return out;
}

/** An allowlist entry is stale when its file no longer trips either scan. */
export function findStaleAllowances(filesWithViolations: Set<string>): SidewaysAllowance[] {
  return ALLOWLIST.filter((entry) => !filesWithViolations.has(entry.file));
}

export function scanFile(content: string, fileRel: string): Violation[] {
  return [...scanHorizontalScrollViews(content, fileRel), ...scanOverflowX(content, fileRel)];
}

// ── Main ──────────────────────────────────────────────────────────────

function toPosix(p: string): string {
  return p.split('\\').join('/');
}

function main() {
  const files = SCOPED_DIRS.flatMap((dir) => walk(dir));
  const allowed = new Map(ALLOWLIST.map((entry) => [entry.file, entry.reason]));

  const violations: Violation[] = [];
  const reasoned: string[] = [];
  const filesWithViolations = new Set<string>();
  const seenAllowlisted = new Set<string>();

  for (const file of files) {
    const fileRel = toPosix(relative(ROOT, file));
    const content = readFileSync(file, 'utf8');
    const found = scanFile(content, fileRel);
    if (found.length === 0) continue;
    filesWithViolations.add(fileRel);
    const reason = allowed.get(fileRel);
    if (reason != null) {
      const lines = [...new Set(found.map((v) => v.line))].sort((a, b) => a - b);
      reasoned.push(`${fileRel}:${lines.join(', ')} — ${reason}`);
      seenAllowlisted.add(fileRel);
      continue;
    }
    violations.push(...found);
  }

  for (const stale of findStaleAllowances(filesWithViolations)) {
    violations.push({
      check: 'SW3-stale',
      file: 'scripts/audit-sideways.ts',
      line: 1,
      message: `The allowlist entry for ${stale.file} is stale — that file no longer scrolls sideways. Remove the entry so the allowlist stays exactly as long as the truth does.`,
    });
  }

  if (violations.length === 0) {
    const exception =
      reasoned.length > 0
        ? ` (${reasoned.length} written exception${reasoned.length === 1 ? '' : 's'}: ${reasoned.join('; ')})`
        : '';
    console.log(`✓ PASS: Nothing under app/ or components/ scrolls sideways${exception}.`);
    process.exit(0);
  }

  const byFile = new Map<string, Violation[]>();
  for (const v of violations) {
    const list = byFile.get(v.file) ?? [];
    list.push(v);
    byFile.set(v.file, list);
  }

  console.error(
    `✗ FAIL: ${violations.length} sideways-scroll violation(s) found — nothing scrolls sideways without a written reason.\n`,
  );
  for (const [file, fileViolations] of byFile) {
    for (const v of fileViolations) {
      console.error(`  ${file}:${v.line}  [${v.check}]`);
      console.error(`    ${v.message}`);
      console.error('');
    }
  }
  process.exit(1);
}

// When run as a script, execute main(). When imported (by the test),
// skip — the test calls the exported audit functions directly.
if (import.meta.main) {
  main();
}
