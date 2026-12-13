// scripts/verify-design.ts
// THE DESIGN LAW AS A GATE — THE TIMETABLE (dated 2026-12-12,
// owner-sanctioned). Token arithmetic, single-voice font law, tabular
// figure law, square cut, wire invariance, full WCAG contrast matrix
// from theme.ts hexes in both modes, AND the call-site / red-ration /
// press scans. Chained into `lint:structure` so any drift fails the
// commit like any structural audit.

import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { theme } from '../constants/theme';

const failures: string[] = [];
function check(ok: boolean, label: string) {
  if (ok) {
    console.log(`✓ ${label}`);
  } else {
    failures.push(label);
    console.log(`✗ ${label}`);
  }
}

// ── WCAG 2.1 contrast (pure) ─────────────────────────────────────────
function channelLin(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * channelLin(rgb[0]) + 0.7152 * channelLin(rgb[1]) + 0.0722 * channelLin(rgb[2]);
}
function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

// ── 1. ONE VOICE (THE TIMETABLE, 2026-12-12) ─────────────────────────
// Every typography token rides Archivo or Archivo Condensed; every
// fonts slot resolves to Archivo.
const ALLOWED_FAMILIES = new Set(['Archivo', 'Archivo Condensed']);
for (const [slot, family] of Object.entries(theme.fonts)) {
  check(family === 'Archivo', `one voice: fonts.${slot} is Archivo (${family})`);
}
for (const [name, token] of Object.entries(theme.typography)) {
  check(
    token.fontFamily != null && ALLOWED_FAMILIES.has(token.fontFamily),
    `one voice: ${name} fontFamily ${String(token.fontFamily)} ∈ {Archivo, Archivo Condensed}`,
  );
}

// ── 2. FIGURES ARE TABULAR ───────────────────────────────────────────
const TABULAR_TOKENS = ['mobileCounter', 'mobileFigure', 'mobileLedger', 'mobileMeta'] as const;
for (const name of TABULAR_TOKENS) {
  check(
    theme.typography[name].fontVariant?.includes('tabular-nums') === true,
    `figures: ${name} carries tabular-nums`,
  );
}

// ── 3–5. THE TIMETABLE RAMP, EXACT TRACKING, EXACT LINE HEIGHT ───────
const RAMP = new Set([112, 40, 28, 22, 17, 15, 14, 12, 11]);
const EXPECTED_TOKENS: Record<
  keyof typeof theme.typography,
  { fontSize: number; lineHeight: number; letterSpacing: number }
> = {
  mobileCounter: { fontSize: 112, lineHeight: 101, letterSpacing: -5 },
  mobileHero: { fontSize: 40, lineHeight: 40, letterSpacing: -1.4 },
  mobileDisplay: { fontSize: 40, lineHeight: 40, letterSpacing: -1.4 },
  mobileTitleCondensed: { fontSize: 40, lineHeight: 40, letterSpacing: -1.4 },
  mobileTitle: { fontSize: 28, lineHeight: 30, letterSpacing: -0.85 },
  mobileSubtitle: { fontSize: 22, lineHeight: 25, letterSpacing: -0.45 },
  mobileItemTitle: { fontSize: 17, lineHeight: 24, letterSpacing: -0.2 },
  mobileBody: { fontSize: 17, lineHeight: 24, letterSpacing: -0.2 },
  mobileAction: { fontSize: 15, lineHeight: 20, letterSpacing: 1.8 },
  mobileEyebrow: { fontSize: 12, lineHeight: 18, letterSpacing: 1.1 },
  mobileFieldLabel: { fontSize: 12, lineHeight: 18, letterSpacing: 1.1 },
  mobileFigure: { fontSize: 17, lineHeight: 24, letterSpacing: -0.2 },
  mobileLedger: { fontSize: 14, lineHeight: 19, letterSpacing: -0.1 },
  mobileMeta: { fontSize: 14, lineHeight: 19, letterSpacing: -0.1 },
  mobileTag: { fontSize: 11, lineHeight: 11, letterSpacing: 0.9 },
};
const TRACKING_SET = new Set(Object.values(EXPECTED_TOKENS).map((t) => t.letterSpacing));

for (const [name, token] of Object.entries(theme.typography)) {
  const expected = EXPECTED_TOKENS[name as keyof typeof theme.typography];
  check(
    RAMP.has(token.fontSize),
    `ramp: ${name} size ${token.fontSize} ∈ {112,40,28,22,17,15,14,12,11}`,
  );
  check(
    expected != null && token.fontSize === expected.fontSize,
    `ramp: ${name} fontSize === ${expected?.fontSize} (got ${token.fontSize})`,
  );
  check(
    expected != null && token.lineHeight === expected.lineHeight,
    `lineHeight: ${name} === ${expected?.lineHeight} (got ${token.lineHeight})`,
  );
  check(
    expected != null &&
      token.letterSpacing !== undefined &&
      Math.abs(token.letterSpacing - expected.letterSpacing) < 1e-9,
    `tracking: ${name} === ${expected?.letterSpacing} (got ${token.letterSpacing})`,
  );
}

// ── 6a. THE SQUARE CUT + RETIRED LIFT ────────────────────────────────
for (const [name, r] of Object.entries(theme.shapes)) {
  check(r === 0, `square cut: shapes.${name} = 0`);
}
check(theme.colors.light.mobilePremium.instrumentShadow === 'none', 'light: instrumentShadow retired');
check(theme.colors.dark.mobilePremium.instrumentShadow === 'none', 'dark: instrumentShadow retired');

// ── 6b. THE WIRE IS MODE-INDEPENDENT ─────────────────────────────────
check(
  JSON.stringify(theme.colors.light.focus) === JSON.stringify(theme.colors.dark.focus),
  'the wire is identical in both modes',
);

// ── 7. THE CONTRAST MATRIX (both modes) ──────────────────────────────
for (const mode of ['light', 'dark'] as const) {
  const p = theme.colors[mode];
  const pairs: Array<[string, string, string, number]> = [
    ['text/background', p.text, p.background, 14],
    ['textSecondary/background', p.textSecondary, p.background, 4.5],
    ['textSecondary/cardAlt', p.textSecondary, p.cardAlt, 4.5],
    ['textMuted/background', p.textMuted, p.background, 4.5],
    ['textMuted/cardAlt', p.textMuted, p.cardAlt, 4.5],
    ['brand/background', p.brand, p.background, 4.5],
    ['brandText/background', p.brandText, p.background, 4.5],
    ['brandText/cardAlt', p.brandText, p.cardAlt, 4.5],
    ['textOnBrand/buttonBackground', p.textOnBrand, p.buttonBackground, 4.5],
    ['textOnBrand/brand', p.textOnBrand, p.brand, 4.5],
  ];
  for (const [pairLabel, fg, bg, floor] of pairs) {
    const ratio = contrast(fg, bg);
    check(
      ratio >= floor,
      `${mode}: ${pairLabel} ≥${floor} (${ratio.toFixed(2)})`,
    );
  }
}

// ── 6c. THE CALL-SITE LAW, RED-RATION SCAN & PRESS SCAN ──────────────
// No ad-hoc type or rounded plates in the consumer-authored layer or
// rendered kit primitives. The call-site allowlist keeps THE TIMETABLE
// ramp and tracking defined in constants/theme.ts plus the two system
// text sizes without a named typography token (13 for text-button, 16
// for cell-figure). Two legacy values remain temporarily because
// existing call sites have no matching timetable token: 18
// (theme-free AppErrorBoundary fallback) and tracking 0 (split-lab
// glyph bars and RouteCurtain stamp).
const CALL_SITE_RAMP = new Set([...RAMP, 13, 16, 18]);
const CALL_SITE_TRACKING = new Set([...TRACKING_SET, 0]);

const SCRIPT_DIR = new URL('.', import.meta.url).pathname;
const REPO_ROOT = join(SCRIPT_DIR, '..');
function* tsxFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      yield* tsxFiles(full);
    } else if (/\.(tsx|ts)$/.test(entry)) {
      yield full;
    }
  }
}
const SCAN_DIRS = ['app', 'components/composed', 'components/primitives'];
const CLEAN_KIT_FILES = [
  'components/MobilePremium/EmptyState.tsx',
  'components/MobilePremium/FilterChip.tsx',
  'components/MobilePremium/MobileActionFooter.tsx',
  'components/MobilePremium/MobileAlert.tsx',
  'components/MobilePremium/MobileAtmosphere.tsx',
  'components/MobilePremium/MobileHeader.tsx',
  'components/MobilePremium/MobileInput.tsx',
  'components/MobilePremium/MobilePrimaryButton.tsx',
  'components/MobilePremium/MobileSelect.tsx',
  'components/MobilePremium/MobileSheet.tsx',
  'components/MobilePremium/DatePickerField.tsx',
  'components/MobilePremium/OfflineBanner.tsx',
  'components/MobilePremium/RouteCurtain.tsx',
  'components/MobilePremium/SearchField.tsx',
  'components/MobilePremium/SegmentedControl.tsx',
  'components/premium/shared/Motion.tsx',
];
const FONT_SIZE_RE = /fontSize:\s*(-?\d+(?:\.\d+)?)/g;
const LETTER_SPACING_RE = /letterSpacing:\s*(-?\d+(?:\.\d+)?)/g;
const BORDER_RADIUS_RE = /borderRadius:\s*(-?\d+(?:\.\d+)?)/g;
const MARK_SCALE_RADIUS = 4;
const WIRE_SANCTIONED = new Set(['components/primitives/Toast.tsx']);
function isAuthoredLayer(relName: string): boolean {
  return (
    relName.startsWith('app/') ||
    relName.startsWith('components/composed/') ||
    relName.startsWith('components/primitives/')
  );
}
const PRESS_DIP_RES = [
  /pressed\s*\?\s*\{\s*opacity:\s*\d*\.?\d+/g,
  /opacity:\s*pressed\s*\?\s*\d*\.?\d+/g,
];
let scanned = 0;
for (const rel of [...SCAN_DIRS, ...CLEAN_KIT_FILES]) {
  const full = join(REPO_ROOT, rel);
  const files = statSync(full).isDirectory() ? [...tsxFiles(full)] : [full];
  for (const file of files) {
    scanned += 1;
    const src = readFileSync(file, 'utf8');
    const relName = file.slice(REPO_ROOT.length + 1);
    for (const m of src.matchAll(FONT_SIZE_RE)) {
      const size = Number(m[1]);
      check(
        CALL_SITE_RAMP.has(size),
        `call-site: ${relName} fontSize ${size} ∈ timetable ramp`,
      );
    }
    for (const m of src.matchAll(LETTER_SPACING_RE)) {
      const ls = Number(m[1]);
      check(
        [...CALL_SITE_TRACKING].some((t) => Math.abs(t - ls) < 1e-9),
        `call-site: ${relName} letterSpacing ${ls} ∈ timetable tracking`,
      );
    }
    for (const m of src.matchAll(BORDER_RADIUS_RE)) {
      const r = Number(m[1]);
      if (r <= MARK_SCALE_RADIUS) continue;
      const at = m.index ?? 0;
      const lineStart = src.lastIndexOf('\n', at) + 1;
      const lineEnd = src.indexOf('\n', at);
      const line = src.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
      if (line.includes('mark-exempt:')) continue;
      check(
        false,
        `square cut: ${relName} borderRadius ${r} ≤ mark scale (${MARK_SCALE_RADIUS})`,
      );
    }
    if (isAuthoredLayer(relName)) {
      if (/accentColor=\{[^}]*colors\.alert/.test(src)) {
        check(
          false,
          `red ration: ${relName} — the verb never wears the status red (arm by ink)`,
        );
      }
      if (src.includes('colors.focus.') && !WIRE_SANCTIONED.has(relName)) {
        check(
          false,
          `the wire: ${relName} — colors.focus.* belongs to the chit and the curtain only`,
        );
      }
      for (const re of PRESS_DIP_RES) {
        if (re.test(src)) {
          check(
            false,
            `the press: ${relName} — the dip depth is authored (PRESS_DIP / PRESS_DIP_PLATE), never a literal`,
          );
        }
      }
    }
  }
}
check(scanned > 20, `call-site scan covered the authored layer (${scanned} files)`);

if (failures.length > 0) {
  console.error(`\nverify-design: ${failures.length} FAILURES`);
  process.exit(1);
}
console.log('\nverify-design: the law holds.');
