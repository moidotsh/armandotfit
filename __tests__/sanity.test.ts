import { describe, it, expect } from 'vitest';
import { theme } from '../constants';

// THE TIMETABLE theme law (owner-sanctioned 2026-12-12):
// one typeface (Archivo, with Archivo Condensed at 12px labels),
// nine-size ramp {112, 40, 28, 22, 17, 15, 14, 12, 11}, two inks
// and one live red on flat paper, ink verb, mode-independent wire.

const TIMETABLE_RAMP: Record<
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

describe('theme', () => {
  it('exports both light and dark palettes', () => {
    expect(theme.colors.light).toBeDefined();
    expect(theme.colors.dark).toBeDefined();
  });

  it('has matching structural keys between light and dark', () => {
    const lightKeys = Object.keys(theme.colors.light).sort();
    const darkKeys = Object.keys(theme.colors.dark).sort();
    expect(lightKeys).toEqual(darkKeys);
  });

  it('uses the timetable live red + ink verb in light mode', () => {
    expect(theme.colors.light.brand).toBe('#D42319');
    expect(theme.colors.light.brandText).toBe('#C02015');
    expect(theme.colors.light.buttonBackground).toBe(theme.colors.light.text);
    expect(theme.colors.light.textOnBrand).toBe('#F6F5F2');
  });

  it('ships the mode-independent wire in both palettes', () => {
    expect(theme.colors.light.focus).toEqual(theme.colors.dark.focus);
    expect(theme.colors.light.focus.text).toBe('#F2F1EC');
    expect(theme.colors.light.focus.background).toBe('#0A0A0A');
  });

  it('ships the zone ramp as the meter ramp', () => {
    expect(Object.keys(theme.colors.light.meter)).toEqual(
      Object.keys(theme.colors.dark.meter),
    );
    expect(theme.colors.light.meter.step1).toBe('#B02A1C');
    expect(theme.colors.light.meter.step3).toBe('#2559B7');
  });

  it('runs the square cut — every shape radius is 0', () => {
    for (const r of Object.values(theme.shapes)) {
      expect(r).toBe(0);
    }
  });

  it('retires the instrument lift — no shadow in the kit tokens', () => {
    expect(theme.colors.light.mobilePremium.instrumentShadow).toBe('none');
    expect(theme.colors.dark.mobilePremium.instrumentShadow).toBe('none');
  });

  it('exports Archivo across all fonts slots and typography tokens', () => {
    for (const family of Object.values(theme.fonts)) {
      expect(family).toBe('Archivo');
    }
    expect(theme.typography.mobileTitle.fontSize).toBe(28);
    expect(theme.typography.mobileTitle.fontFamily).toBe('Archivo');
    expect(theme.typography.mobileDisplay.fontSize).toBe(40);
    expect(theme.typography.mobileDisplay.fontFamily).toBe('Archivo');
    expect(theme.typography.mobileHero.fontSize).toBe(40);
    expect(theme.typography.mobileAction.fontWeight).toBe('600');
    expect(theme.typography.mobileAction.fontFamily).toBe('Archivo');
    expect(theme.typography.mobileEyebrow.fontFamily).toBe('Archivo Condensed');
    expect(theme.typography.mobileFieldLabel.fontFamily).toBe('Archivo Condensed');
    expect(theme.typography.mobileCounter.fontSize).toBe(112);
    expect(theme.typography.mobileCounter.fontFamily).toBe('Archivo');
    expect(theme.typography.mobileCounter.fontVariant).toEqual(['tabular-nums']);
    expect(theme.typography.mobileFigure.fontSize).toBe(17);
    expect(theme.typography.mobileFigure.fontVariant).toEqual(['tabular-nums']);
    expect(theme.typography.mobileFigure.fontFamily).toBe('Archivo');
    expect(theme.typography.mobileLedger.fontSize).toBe(14);
    expect(theme.typography.mobileLedger.fontVariant).toEqual(['tabular-nums']);
    expect(theme.typography.mobileMeta.fontSize).toBe(14);
    expect(theme.typography.mobileMeta.fontVariant).toEqual(['tabular-nums']);
  });

  it('holds the timetable ramp, lineHeight, and tracking on every token', () => {
    const allowedSizes = [112, 40, 28, 22, 17, 15, 14, 12, 11];
    for (const [name, token] of Object.entries(theme.typography)) {
      const expected = TIMETABLE_RAMP[name as keyof typeof theme.typography];
      expect(allowedSizes).toContain(token.fontSize);
      expect(token.fontSize).toBe(expected.fontSize);
      expect(token.lineHeight).toBe(expected.lineHeight);
      expect(token.letterSpacing).toBe(expected.letterSpacing);
      expect(['Archivo', 'Archivo Condensed']).toContain(token.fontFamily);
    }
  });
});
