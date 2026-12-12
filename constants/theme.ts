// constants/theme.ts
// armandotfit theme — "THE TIMETABLE" (owner-sanctioned 2026-12-12).
//
// The logbook as a Swiss timetable: one face (Archivo, variable —
// condensed to 88% width on the two 12px label tokens), two inks
// (primary ink + secondary/muted ink on paper), and one red for what
// is live (selection, rest, record, change, error). Flat paper and
// rules only: radius 0, zero shadows, no gradients, no textures.
//
//   • TYPE RAMP — nine sizes {112, 40, 28, 22, 17, 15, 14, 12, 11},
//     exact per-token lineHeight and letterSpacing, tabular numerals
//     on every figure token (mobileCounter, mobileFigure,
//     mobileLedger, mobileMeta).
//   • PALETTE — Light default (paper #F6F5F2, ink #0A0A0A, red
//     #D42319) and Dark opt-in (paper #0C0C0C, ink #F2F1EC, red
//     #FF3B2A). The primary verb is ink (`buttonBackground` = text).
//   • THE WIRE (colors.focus.*) — mode-independent near-black
//     register for the chit toast and the route curtain only.
//
// Structure + axes (dialect/shapes/fonts/typography/atmosphere/drawer/
// toast/transition + TypeFaces + focus + meter) stay shell-compatible
// with arqavellum; only the palette values, the DIALECT pick, and the
// timetable type ramp are armandotfit's own.

import type { TextStyle } from 'react-native';

// TextStyle-shaped typography tokens. Typing these explicitly avoids the
// `fontWeight: string` widening that breaks spread-into-<Text> calls
// (RN's TextStyle.fontWeight is a union of string literals, not `string`).
type TypographyToken = Pick<
  TextStyle,
  | 'fontSize'
  | 'fontWeight'
  | 'lineHeight'
  | 'letterSpacing'
  | 'fontFamily'
  | 'fontVariant'
>;

// ── Type families ───────────────────────────────────────────────────────
// The optional display pair, hoisted so typography tokens can reference
// it inside the same object literal. A consumer whose design language is
// printed matter declares a display face (poster titles, hero figures,
// totals) and/or a mono face (every figure that reads as ledger output —
// prices, stock, dates, metrics, eyebrows); body/UI text stays on the
// platform sans for legibility. All default to undefined — the starter
// renders the platform sans everywhere, and every read below is a no-op
// until a consumer fills them, so declaring the axis never moves the
// default look.
//
// Self-hosting recipe (web): OFL/compatible files in `public/fonts/`
// (woff2 first, TTF fallback), the @font-face block in an id'd <style>
// in `index.html`, restored at runtime from `app/_layout.tsx` (static
// export strips <head> styles), plus <link rel="preload" as="font"
// crossorigin> lines — the build-time injector copies both into every
// exported route. Native extension: load the same files through
// expo-font instead of the <style> block.
export interface TypeFaces {
  /** Primary face — Archivo across all display and body ranks. */
  display?: string;
  /** Kept for shell key parity; resolves to Archivo under THE TIMETABLE. */
  serif?: string;
  /** Kept for shell key parity; resolves to Archivo under THE TIMETABLE. */
  displayCondensed?: string;
  /** Kept for shell key parity; resolves to Archivo (tabular numerals). */
  mono?: string;
  /** Kept for shell key parity; resolves to Archivo under THE TIMETABLE. */
  monoCondensed?: string;
}

// Condensed width cut (88%) of the same Archivo variable file, registered
// as its own @font-face in index.html / app/_layout.tsx because RN's
// TextStyle does not expose fontStretch. Used by the two 12px label tokens.
const LABEL_FONT = 'Archivo Condensed';

const FONTS = {
  // THE TIMETABLE: one typeface, Archivo (self-hosted variable woff2,
  // wght 100–900, wdth 62%–125%). Every TypeFaces key stays present
  // for shell parity and resolves to Archivo.
  serif: 'Archivo',
  display: 'Archivo',
  displayCondensed: 'Archivo',
  mono: 'Archivo',
  monoCondensed: 'Archivo',
} as TypeFaces;

// ── Design dialect ──────────────────────────────────────────────────────
// The ONE family declaration. A consumer's design language is not four
// independent flags that must agree by convention — it is one dialect
// that presets every surface-language point below (atmosphere, drawer,
// toast, transition). Sub-points remain as explicit overrides: writing a
// literal `style` on any of them beats the preset, for consumers whose
// taste mixes deliberately.
//   • 'glass' (default) — the starter's own look: drifting aurora orbs,
//     the glass-scrim sheet drawer, the bordered-card toast, no route
//     transition.
//   • 'ink' — flat air (no orbs), the InkPanel drawer, the ink chit
//     toast, and the ink route curtain. The curtain is
//     consumer-implemented machinery that READS the transition axis
//     below — the shell ships no transition primitive of its own (a
//     future one would read the same declaration).
const DIALECT = 'ink' as 'glass' | 'ink';
const DIALECT_PRESETS = {
  glass: { atmosphere: 'aurora', drawer: 'sheet', toast: 'card', transition: 'none' },
  ink: { atmosphere: 'flat', drawer: 'ink', toast: 'chit', transition: 'curtain' },
} as const;

// THE WIRE — everything that must interrupt renders as the heaviest
// ink in the system, in BOTH modes (the chit toast, the route
// curtain). Identical values in both palettes BY DESIGN; it is a
// surface family (like `glass` / `mobilePremium`), not a third color
// scheme — `useAppTheme()` still resolves exactly two.
const WIRE = {
  background: '#0A0A0A',
  surface: '#111110',
  surfaceAlt: '#191918',
  border: '#2A2A28',
  text: '#F2F1EC',
  muted: '#8E8E88',
  signal: '#FF3B2A',
  onSignal: '#0C0C0C',
  track: '#262625',
  signalSoft: 'rgba(255, 59, 42, 0.16)',
} as const;

// The categorical meter ramp — six steps + the rim that guarantees
// each step's edge on light grounds. Structure is the shell's (same
// keys both repos); armandotfit's values are the ZONE RAMP (thesis
// §4.2): the gym's geography — barbell oxide red / dumbbell brass /
// cable blue / machine green / bodyweight violet / steel (unchanged
// from THE GAUGE — the zone ramp is data encoding, not identity).
// Arqavellum keeps its own (indigo-tinted) values.
const METER_LIGHT = {
  step1: '#B02A1C',
  step2: '#8F6A12',
  step3: '#2559B7',
  step4: '#256B4A',
  step5: '#6D44B5',
  step6: '#7C858E',
  rim: '#251F18',
} as const;

const METER_DARK = {
  step1: '#E4604F',
  step2: '#E0B44F',
  step3: '#6C9EF2',
  step4: '#4DB87E',
  step5: '#B18CF2',
  step6: '#A5ADB5',
  rim: '#141110',
} as const;

export const theme = {
  colors: {
    // ── Light (default) ─────────────────────────────────────────────
    // Paper #F6F5F2, ink #0A0A0A, secondary #4A4A48, muted #666660,
    // tint #ECEBE6, red #D42319 (small-text companion #C02015).
    // Every informative pair clears WCAG AA (4.5:1) on ground and
    // cardAlt; primary ink clears 18.16:1 on paper.
    light: {
      // UI element colors
      background: '#F6F5F2',
      backgroundAlt: '#ECEBE6',
      card: '#F6F5F2',
      cardAlt: '#ECEBE6',
      border: '#D8D7D2',

      // Panel edge colors — a 1px rule is the only edge a card has.
      cardBorder: 'rgba(10, 10, 10, 0.13)',
      cardBorderHover: 'rgba(10, 10, 10, 0.34)',

      // Text colors. Every informative slot clears WCAG AA (4.5:1) on
      // both background and cardAlt.
      text: '#0A0A0A',
      textMuted: '#666660',
      textSecondary: '#4A4A48',

      // Interactive element colors — the `brand` slot: live red.
      brand: '#D42319',
      brandHover: '#C42017',
      brandPress: '#B31D14',
      brandMuted: 'rgba(212, 35, 25, 0.08)',
      brandSoft: 'rgba(212, 35, 25, 0.12)',
      // THE VERB IS INK: the primary action plate is primary ink with
      // paper text (18.16:1).
      buttonBackground: '#0A0A0A',
      buttonBackgroundDisabled: 'rgba(10, 10, 10, 0.4)',

      // Small-text companion of `brand` (5.57:1 on background, 5.09:1
      // on cardAlt).
      brandText: '#C02015',

      // Brand-hue accent for wire plates (the chit, the curtain).
      brandOnInk: '#FF3B2A',

      // Semantic status colors. Two inks and one red: a state that is
      // not an error is secondary ink.
      status: {
        success: '#4A4A48',
        warning: '#4A4A48',
        error: '#D42319',
        info: '#4A4A48',
      },

      // Re-export aliases matching `status.success` / `brand`.
      success: '#4A4A48',
      alert: '#D42319',

      // Text color on ink fills (primary button) and red fills.
      textOnBrand: '#F6F5F2',
      textOnBrandMuted: '#F6F5F2',

      // Deeper background for full-bleed screens — tint well.
      backgroundDeep: '#ECEBE6',

      // Text color variants. `tertiary` stays decorative by convention
      // and equals `textMuted` so it also passes as text.
      textColors: {
        muted: '#666660',
        secondary: '#4A4A48',
        tertiary: '#666660',
      },

      // Icon background tints — neutral ink wash across all five keys.
      iconBackground: {
        blue: 'rgba(10, 10, 10, 0.06)',
        green: 'rgba(10, 10, 10, 0.06)',
        purple: 'rgba(10, 10, 10, 0.06)',
        orange: 'rgba(10, 10, 10, 0.06)',
        white: 'rgba(10, 10, 10, 0.06)',
      },

      // Glass tokens (kept for shell parity — neutral paper/ink tints).
      glass: {
        background: 'rgba(246, 245, 242, 0.72)',
        backgroundLight: 'rgba(246, 245, 242, 0.55)',
        border: 'rgba(10, 10, 10, 0.13)',
        borderHighlight: 'rgba(10, 10, 10, 0.22)',
        borderHover: 'rgba(10, 10, 10, 0.17)',
        emptyInputBorder: 'rgba(10, 10, 10, 0.22)',
        panelBackground: 'rgba(236, 235, 230, 0.6)',
        inputBackground: 'rgba(10, 10, 10, 0.04)',
        inputFocusBackground: 'rgba(10, 10, 10, 0.07)',
      },

      // Alert background tint for error containers.
      alertBackground: 'rgba(212, 35, 25, 0.08)',

      // ── Mobile premium primitive kit tokens ───────────────────────────
      // Flat paper and rules: radius 0, zero shadows, no gradients, no
      // vignette.
      mobilePremium: {
        // Hairline border (inner) — ink at low opacity.
        hairlineBorder: 'rgba(10, 10, 10, 0.13)',
        hairlineBorderStrong: 'rgba(10, 10, 10, 0.34)',

        // Surface gradient stops — flat (both stops zero).
        surfaceGradientTop: 'rgba(10, 10, 10, 0.0)',
        surfaceGradientBottom: 'rgba(10, 10, 10, 0.0)',

        // Contact shadow — none. Nothing is lifted.
        surfaceGlow: 'none',

        // Retired lift — stays 'none'.
        instrumentShadow: 'none',

        // Backdrop blur for web.
        surfaceBackdropBlur: 'blur(24px) saturate(160%)',

        // Android Chrome fallback — near-solid surface + milder blur.
        androidChromeSurfaceBackground: 'rgba(246, 245, 242, 0.88)',
        androidChromeSurfaceBlur: 'blur(12px)',

        // Nav drawer (shell parity; unwired).
        navScrimBackdropBlur: 'blur(8px)',
        navScrimAlpha: 'dd',
        navPanelShadow: 'none',

        // Flat paper: no vignette, no gradient, no texture.
        atmosphereVignette: 'none',

        // Rail (progress) — fill travels across a 2px track.
        railTrack: 'rgba(10, 10, 10, 0.10)',
        railFillShadow: 'none',
      },

      // ── The meter ramp (see METER_LIGHT above) ────────────────────────
      meter: METER_LIGHT,

      // ── The wire (see WIRE above) ─────────────────────────────────────
      focus: WIRE,
    },

    // ── Dark (opt-in) ───────────────────────────────────────────────
    // Mirror of `light` with identical keys: paper #0C0C0C, ink
    // #F2F1EC, secondary #B9B8B2, muted #8E8E88, tint #191918, red
    // #FF3B2A. Primary ink clears 17.30:1 on paper.
    dark: {
      background: '#0C0C0C',
      backgroundAlt: '#191918',
      card: '#0C0C0C',
      cardAlt: '#191918',
      border: '#2A2A28',

      // Panel edge colors — ink rules on dark paper.
      cardBorder: 'rgba(242, 241, 236, 0.14)',
      cardBorderHover: 'rgba(242, 241, 236, 0.34)',

      // Text colors — text 17.30, secondary 9.84, muted 5.94 on paper
      // (5.34 on cardAlt).
      text: '#F2F1EC',
      textMuted: '#8E8E88',
      textSecondary: '#B9B8B2',

      // The `brand` slot in dark mode: live red (#FF3B2A, 5.51:1 on
      // background, 4.95:1 on cardAlt).
      brand: '#FF3B2A',
      brandHover: '#FF4D3D',
      brandPress: '#E9352A',
      brandMuted: 'rgba(255, 59, 42, 0.14)',
      brandSoft: 'rgba(255, 59, 42, 0.18)',
      // THE VERB IS INK: inverted plate in dark mode (17.30:1).
      buttonBackground: '#F2F1EC',
      buttonBackgroundDisabled: 'rgba(242, 241, 236, 0.4)',

      // Text companion of `brand` (same red in dark mode; clears AA on
      // background and cardAlt).
      brandText: '#FF3B2A',

      // Brand-hue accent for wire plates (identical in both modes).
      brandOnInk: '#FF3B2A',

      // Semantic status colors — two inks and one red.
      status: {
        success: '#B9B8B2',
        warning: '#B9B8B2',
        error: '#FF3B2A',
        info: '#B9B8B2',
      },

      // Aliases matching `light`.
      success: '#B9B8B2',
      alert: '#FF3B2A',

      // Paper on ink/red fills.
      textOnBrand: '#0C0C0C',
      textOnBrandMuted: '#0C0C0C',

      // Page tone for full-bleed screens.
      backgroundDeep: '#0C0C0C',

      // Text color variants. `tertiary` stays decorative by convention
      // and equals `textMuted` so it also passes as text.
      textColors: {
        muted: '#8E8E88',
        secondary: '#B9B8B2',
        tertiary: '#8E8E88',
      },

      // Icon background tints — neutral ink wash across all five keys.
      iconBackground: {
        blue: 'rgba(242, 241, 236, 0.08)',
        green: 'rgba(242, 241, 236, 0.08)',
        purple: 'rgba(242, 241, 236, 0.08)',
        orange: 'rgba(242, 241, 236, 0.08)',
        white: 'rgba(242, 241, 236, 0.08)',
      },

      // Glass tokens (dark) — smoked ground tints.
      glass: {
        background: 'rgba(12, 12, 12, 0.72)',
        backgroundLight: 'rgba(12, 12, 12, 0.55)',
        border: 'rgba(242, 241, 236, 0.14)',
        borderHighlight: 'rgba(242, 241, 236, 0.22)',
        borderHover: 'rgba(242, 241, 236, 0.18)',
        emptyInputBorder: 'rgba(242, 241, 236, 0.22)',
        panelBackground: 'rgba(25, 25, 24, 0.6)',
        inputBackground: 'rgba(242, 241, 236, 0.05)',
        inputFocusBackground: 'rgba(242, 241, 236, 0.09)',
      },

      // Alert background tint for error containers.
      alertBackground: 'rgba(255, 59, 42, 0.12)',

      // ── Mobile premium primitive kit tokens (dark) ───────────────────
      mobilePremium: {
        hairlineBorder: 'rgba(242, 241, 236, 0.14)',
        hairlineBorderStrong: 'rgba(242, 241, 236, 0.32)',

        surfaceGradientTop: 'rgba(242, 241, 236, 0.0)',
        surfaceGradientBottom: 'rgba(242, 241, 236, 0.0)',

        surfaceGlow: 'none',

        instrumentShadow: 'none',

        surfaceBackdropBlur: 'blur(24px) saturate(140%)',

        androidChromeSurfaceBackground: 'rgba(12, 12, 12, 0.88)',
        androidChromeSurfaceBlur: 'blur(12px)',

        navScrimBackdropBlur: 'blur(8px)',
        navScrimAlpha: 'cc',
        navPanelShadow: 'none',

        atmosphereVignette: 'none',

        railTrack: 'rgba(242, 241, 236, 0.12)',
        railFillShadow: 'none',
      },

      // ── The meter ramp (see METER_DARK above) ─────────────────────────
      meter: METER_DARK,

      // ── The wire (identical to light — see above) ─────────────────────
      focus: WIRE,
    },
  },

  // Spacing system
  spacing: {
    xxs: 2,
    xs: 4,
    small: 8,
    medium: 16,
    large: 24,
    xlarge: 32,
    xxlarge: 48,
  },

  // Font sizes
  fontSize: {
    xs: 12,
    small: 14,
    medium: 16,
    large: 18,
    xlarge: 24,
    xxlarge: 32,
  },

  // Border radius
  borderRadius: {
    small: 8,
    medium: 12,
    large: 16,
    pill: 9999,
  },

  // ── Shape tokens ────────────────────────────────────────────────────
  // Semantic corner radii for the MobilePremium kit. THE SCOREBOARD
  // runs THE SQUARE CUT: radius 0 everywhere — a square cut is a
  // decision, a rounded corner is a default (thesis §5). No machined
  // corners, no pills.
  shapes: {
    /** Cards + section surfaces (MobileSurface, StatCard, alerts). */
    surface: 0,
    /** Portal panels — bottom sheets, calendar/dialog bodies. */
    sheet: 0,
    /** Inputs, buttons, selects — interactive controls. */
    control: 0,
    /** Small tiles — selection rows, option containers, thumbnails. */
    tile: 0,
    /** Chips, tags, badges. */
    tag: 0,
  },

  // ── Atmosphere tokens ────────────────────────────────────────────────
  // The atmosphere-language override point — the same discipline as
  // `shapes`: the consumer declares the background style ONCE here and
  // every MobileAtmosphere (scaffolds, drawers, auth screens) follows,
  // with no per-callsite prop threading. `MobileAtmosphere`'s
  // `showOrbs` prop remains as the explicit per-callsite override
  // (the dev showcase uses it to demo both styles under one theme).
  atmosphere: {
    /**
      * The background style the atmosphere renders.
      * - 'aurora': drifting color-field orbs over the base tint — the
      *   starter's premium read, the glass dialect's preset.
      * - 'flat': base tint + vignette only, no orbs — the ruled-field
      *   read for consumers whose design language wants a continuous
      *   page. Orb drift stops too (nothing left to animate).
      *
      * Defaults to the dialect preset; write a literal to override.
      */
    style: DIALECT_PRESETS[DIALECT].atmosphere,
  },

  // ── Drawer tokens ────────────────────────────────────────────────────
  // The nav-drawer surface language override point — the same
  // discipline as `shapes`/`atmosphere`: declare it once here and the
  // drawer follows, no per-callsite props.
  //   • 'sheet': the glass-scrim iOS sheet this component shipped as —
  //     blur scrim, atmosphere body, hairline edge (the glass dialect's
  //     preset).
  //   • 'ink': the inverted plate (InkPanel) — text-color plate + brand
  //     edge rule, flat dim scrim (no blur), the masthead riding ON the
  //     plate (MobileHomeHeader onPlate). Defaults to the dialect
  //     preset; write a literal to override.
  drawer: {
    style: DIALECT_PRESETS[DIALECT].drawer,
  },

  // ── Toast tokens ────────────────────────────────────────────────────
  // The transient-message surface language, same discipline as the
  // family above. 'card' is the bordered card with colored icons — the
  // glass dialect's default. 'chit' is the interrupt treatment: the
  // iron plate (near-black in both modes), chalk type, one 7px status
  // dot, mono message when `fonts.mono` is declared, flat air (no
  // shadow, no stripe, no icon triad). Defaults to the dialect preset;
  // write a literal to override.
  toast: {
    style: DIALECT_PRESETS[DIALECT].toast,
  },

  // ── Transition tokens ────────────────────────────────────────────────
  // The route-transition axis — the one motion declaration. 'none' (the
  // glass dialect's preset): the curtain machinery stays retired —
  // withRouteCurtain passes straight through and the overlay never
  // mounts. 'curtain' (the ink preset): the shell's RouteCurtain plays
  // — the iron sweep (interrupt-page cover, 2px strike leading edge,
  // destination title stamped in the display face), wired through
  // NavigationHelper. Write a literal to override the preset.
  transition: {
    style: DIALECT_PRESETS[DIALECT].transition,
  },

  // ── Type families ───────────────────────────────────────────────────
  // The same discipline as shapes/atmosphere/drawer: declare the pair
  // ONCE here and every face-aware read (typography tokens, eyebrows,
  // figure styles) follows — no per-callsite fontFamily threading. See
  // the TypeFaces block above for the self-hosting recipe.
  fonts: FONTS,

  // ── Named type styles ─────────────────────────────────────────────────
  // THE TIMETABLE ramp (owner-sanctioned 2026-12-12):
  // Nine sizes — {112, 40, 28, 22, 17, 15, 14, 12, 11}. One family
  // (Archivo), with Archivo Condensed (wdth 88%) on the two 12px label
  // tokens. Weights are hundreds only (RN TextStyle). Tabular numerals
  // on every figure token (mobileCounter, mobileFigure, mobileLedger,
  // mobileMeta). Tracking and lineHeight are exact per token and gated
  // by scripts/verify-design.ts.
  typography: {
    mobileTitle: {
      fontSize: 28,
      fontWeight: '700',
      lineHeight: 30,
      letterSpacing: -0.85,
      fontFamily: FONTS.display,
    } satisfies TypographyToken,
    mobileSubtitle: {
      fontSize: 22,
      fontWeight: '700',
      lineHeight: 25,
      letterSpacing: -0.45,
      fontFamily: FONTS.display,
    } satisfies TypographyToken,
    mobileBody: {
      fontSize: 17,
      fontWeight: '500',
      lineHeight: 24,
      letterSpacing: -0.2,
      fontFamily: FONTS.display,
    } satisfies TypographyToken,
    mobileAction: {
      fontSize: 15,
      fontWeight: '600',
      lineHeight: 20,
      letterSpacing: 1.8,
      fontFamily: FONTS.display,
    } satisfies TypographyToken,
    mobileEyebrow: {
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 18,
      letterSpacing: 1.1,
      fontFamily: LABEL_FONT,
    } satisfies TypographyToken,
    mobileFieldLabel: {
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 18,
      letterSpacing: 1.1,
      fontFamily: LABEL_FONT,
    } satisfies TypographyToken,
    // ── Display & figure language ──────────────────────────────────────
    mobileHero: {
      fontSize: 40,
      fontWeight: '700',
      lineHeight: 40,
      letterSpacing: -1.4,
      fontFamily: FONTS.display,
    } satisfies TypographyToken,
    mobileDisplay: {
      fontSize: 40,
      fontWeight: '700',
      lineHeight: 40,
      letterSpacing: -1.4,
      fontFamily: FONTS.display,
    } satisfies TypographyToken,
    mobileFigure: {
      fontSize: 17,
      fontWeight: '600',
      lineHeight: 24,
      letterSpacing: -0.2,
      fontVariant: ['tabular-nums'],
      fontFamily: FONTS.mono,
    } satisfies TypographyToken,
    mobileItemTitle: {
      fontSize: 17,
      fontWeight: '600',
      lineHeight: 24,
      letterSpacing: -0.2,
      fontFamily: FONTS.display,
    } satisfies TypographyToken,
    mobileTitleCondensed: {
      fontSize: 40,
      fontWeight: '700',
      lineHeight: 40,
      letterSpacing: -1.4,
      fontFamily: FONTS.display,
    } satisfies TypographyToken,
    mobileCounter: {
      fontSize: 112,
      fontWeight: '700',
      lineHeight: 101,
      letterSpacing: -5,
      fontVariant: ['tabular-nums'],
      fontFamily: FONTS.mono,
    } satisfies TypographyToken,
    mobileLedger: {
      fontSize: 14,
      fontWeight: '500',
      lineHeight: 19,
      letterSpacing: -0.1,
      fontVariant: ['tabular-nums'],
      fontFamily: FONTS.mono,
    } satisfies TypographyToken,
    mobileMeta: {
      fontSize: 14,
      fontWeight: '500',
      lineHeight: 19,
      letterSpacing: -0.1,
      fontVariant: ['tabular-nums'],
      fontFamily: FONTS.mono,
    } satisfies TypographyToken,
    mobileTag: {
      fontSize: 11,
      fontWeight: '700',
      lineHeight: 11,
      letterSpacing: 0.9,
      fontFamily: FONTS.display,
    } satisfies TypographyToken,
  },
};

// The two color schemes arqavellum supports. `light` is the default. Type-wide
// so consumers can type their own APIs (`onChangeColorScheme(next: ColorScheme)`).
export type ColorScheme = 'light' | 'dark';

// The atmosphere background styles (`theme.atmosphere.style`). 'aurora' is
// the starter default; a consumer declares 'flat' to turn the orbs off
// app-wide in one place.
export type AtmosphereStyle = 'aurora' | 'flat';

// The toast surface styles (`theme.toast.style`) — the bordered card the
// glass dialect presets vs the iron interrupt chit the ink dialect
// presets.
export type ToastStyle = 'card' | 'chit';

// Convenience aliases — the resolved palette shape for either mode. Both
// `light` and `dark` are structurally identical, so the union collapses to
// a single shape.
export type ColorPalette = typeof theme.colors.light;
