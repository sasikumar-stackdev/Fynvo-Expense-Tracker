import { Injectable, signal } from '@angular/core';
import { FontPresetId, FontScale, ThemeMode } from '@fynvo/shared';

export interface FontPreset {
  id: FontPresetId;
  name: string;
  tagline: string;
  stack: string;
  badge: string;
}

export interface FontScaleOption {
  id: FontScale;
  label: string;
  multiplier: number;
  pctLabel: string;
}

export const FONT_PRESETS: readonly FontPreset[] = [
  {
    id: 'jakarta',
    name: 'Plus Jakarta Sans',
    tagline: 'Modern geometric fintech (Default)',
    stack: "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    badge: 'Fintech'
  },
  {
    id: 'inter',
    name: 'Inter',
    tagline: 'Crisp Swiss UI & tabular ledger clarity',
    stack: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    badge: 'Precision'
  },
  {
    id: 'manrope',
    name: 'Manrope',
    tagline: 'Sleek architectural curves & clean numbers',
    stack: "'Manrope', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    badge: 'Minimal'
  },
  {
    id: 'poppins',
    name: 'Poppins',
    tagline: 'Warm rounded geometric & bold headers',
    stack: "'Poppins', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    badge: 'Friendly'
  },
  {
    id: 'dm-sans',
    name: 'DM Sans',
    tagline: 'Balanced low-contrast editorial elegance',
    stack: "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    badge: 'Editorial'
  },
  {
    id: 'space-grotesk',
    name: 'Space Grotesk',
    tagline: 'Sharp neo-bank character & display style',
    stack: "'Space Grotesk', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    badge: 'Neo-Bank'
  },
  {
    id: 'system',
    name: 'Device System Font',
    tagline: 'Native Android / Windows interface font',
    stack: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    badge: 'Native'
  }
];

export const FONT_SCALES: readonly FontScaleOption[] = [
  { id: 'compact', label: 'Compact', multiplier: 0.92, pctLabel: '92%' },
  { id: 'default', label: 'Default', multiplier: 1, pctLabel: '100%' },
  { id: 'comfortable', label: 'Comfortable', multiplier: 1.08, pctLabel: '108%' },
  { id: 'large', label: 'Large', multiplier: 1.16, pctLabel: '116%' }
];

export interface AccentPreset {
  name: string;
  hex: string;
  shade: string;
  gradient: string;
  darkHeader: string;
  darkHeaderGradient: string;
  darkPrimary: string;
  lightBg: string;
  darkBg: string;
}

export const ACCENT_PRESETS: readonly AccentPreset[] = [
  {
    name: 'Emerald Mint',
    hex: '#1b6b46',
    shade: '#145235',
    gradient: 'linear-gradient(135deg, #145437 0%, #218557 100%)',
    darkHeader: '#102119',
    darkHeaderGradient: 'linear-gradient(135deg, #0d1c15 0%, #163024 100%)',
    darkPrimary: '#34d399',
    lightBg: '#eef3f0',
    darkBg: '#0a0f0d'
  },
  {
    name: 'Oceanic Teal',
    hex: '#0d7a7f',
    shade: '#095a5e',
    gradient: 'linear-gradient(135deg, #0b5d61 0%, #12949a 100%)',
    darkHeader: '#0d2124',
    darkHeaderGradient: 'linear-gradient(135deg, #0a1b1e 0%, #112d31 100%)',
    darkPrimary: '#2dd4bf',
    lightBg: '#edf4f4',
    darkBg: '#090e10'
  },
  {
    name: 'Midnight Indigo',
    hex: '#364fc7',
    shade: '#2b3fa3',
    gradient: 'linear-gradient(135deg, #283ba3 0%, #4c66e0 100%)',
    darkHeader: '#141a33',
    darkHeaderGradient: 'linear-gradient(135deg, #10152a 0%, #1c2547 100%)',
    darkPrimary: '#818cf8',
    lightBg: '#eff1f7',
    darkBg: '#0a0c14'
  },
  {
    name: 'Azure Cobalt',
    hex: '#1565c0',
    shade: '#0d47a1',
    gradient: 'linear-gradient(135deg, #0f4c96 0%, #217ce0 100%)',
    darkHeader: '#101f33',
    darkHeaderGradient: 'linear-gradient(135deg, #0c192b 0%, #162c48 100%)',
    darkPrimary: '#60a5fa',
    lightBg: '#edf2f8',
    darkBg: '#090d14'
  },
  {
    name: 'Royal Violet',
    hex: '#6d28d9',
    shade: '#5b21b6',
    gradient: 'linear-gradient(135deg, #561fb0 0%, #8b5cf6 100%)',
    darkHeader: '#1e1433',
    darkHeaderGradient: 'linear-gradient(135deg, #170f28 0%, #2a1c47 100%)',
    darkPrimary: '#c084fc',
    lightBg: '#f3eff9',
    darkBg: '#0d0a14'
  },
  {
    name: 'Sunset Coral',
    hex: '#d63f31',
    shade: '#b53124',
    gradient: 'linear-gradient(135deg, #b83225 0%, #e85b4c 100%)',
    darkHeader: '#2c1514',
    darkHeaderGradient: 'linear-gradient(135deg, #23100f 0%, #3a1b19 100%)',
    darkPrimary: '#fb7185',
    lightBg: '#f7f0ef',
    darkBg: '#120b0c'
  },
  {
    name: 'Terracotta',
    hex: '#c84b31',
    shade: '#a33923',
    gradient: 'linear-gradient(135deg, #a63b24 0%, #de6045 100%)',
    darkHeader: '#2a1713',
    darkHeaderGradient: 'linear-gradient(135deg, #21120f 0%, #381e18 100%)',
    darkPrimary: '#ff876b',
    lightBg: '#f6f1ef',
    darkBg: '#110c0b'
  },
  {
    name: 'Plum Berry',
    hex: '#6a1b9a',
    shade: '#4e1373',
    gradient: 'linear-gradient(135deg, #511378 0%, #8e24aa 100%)',
    darkHeader: '#241430',
    darkHeaderGradient: 'linear-gradient(135deg, #1b0f24 0%, #311b42 100%)',
    darkPrimary: '#d8b4fe',
    lightBg: '#f4eff7',
    darkBg: '#0e0a12'
  },
  {
    name: 'Nordic Slate',
    hex: '#263238',
    shade: '#1b2429',
    gradient: 'linear-gradient(135deg, #1c252a 0%, #37474f 100%)',
    darkHeader: '#14191e',
    darkHeaderGradient: 'linear-gradient(135deg, #101418 0%, #1d252c 100%)',
    darkPrimary: '#94a3b8',
    lightBg: '#eff2f4',
    darkBg: '#0a0d10'
  }
];

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly isDark = signal(false);
  readonly activeFontFamily = signal<FontPresetId>('jakarta');
  readonly activeFontScale = signal<FontScale>('default');
  private mediaQuery = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  private currentMode: ThemeMode = 'system';
  private currentAccent = ACCENT_PRESETS[0].hex;
  private currentFontFamily: FontPresetId = 'jakarta';
  private currentFontScale: FontScale = 'default';

  constructor() {
    this.mediaQuery?.addEventListener('change', () => {
      if (this.currentMode === 'system') {
        this.applyMode('system', this.currentAccent, this.currentFontFamily, this.currentFontScale);
      }
    });
  }

  applyMode(
    mode: ThemeMode,
    accentColor?: string,
    fontFamily?: FontPresetId,
    fontScale?: FontScale
  ): void {
    this.currentMode = mode;
    if (accentColor) {
      this.currentAccent = accentColor;
    }
    if (fontFamily) {
      this.currentFontFamily = fontFamily;
    }
    if (fontScale) {
      this.currentFontScale = fontScale;
    }

    const prefersDark = this.mediaQuery?.matches ?? false;
    const shouldUseDark = mode === 'dark' || (mode === 'system' && prefersDark);

    this.isDark.set(shouldUseDark);
    document.documentElement.classList.toggle('ion-palette-dark', shouldUseDark);

    const preset = ACCENT_PRESETS.find((p) => p.hex.toLowerCase() === this.currentAccent.toLowerCase());
    const primary = preset?.hex ?? this.currentAccent;
    const shade = preset?.shade ?? primary;
    const darkHeaderSolid = preset?.darkHeader ?? '#151b22';
    const headerGradient = shouldUseDark
      ? (preset?.darkHeaderGradient ?? `linear-gradient(135deg, ${darkHeaderSolid} 0%, #1d2530 100%)`)
      : (preset?.gradient ?? `linear-gradient(135deg, ${shade} 0%, ${primary} 100%)`);
    const darkPrimary = preset?.darkPrimary ?? '#34d399';
    const bgColor = shouldUseDark
      ? (preset?.darkBg ?? '#0b0e13')
      : (preset?.lightBg ?? '#eff3f1');

    const fontPreset = FONT_PRESETS.find((f) => f.id === this.currentFontFamily) ?? FONT_PRESETS[0];
    const scaleOption = FONT_SCALES.find((s) => s.id === this.currentFontScale) ?? FONT_SCALES[1];
    this.activeFontFamily.set(fontPreset.id);
    this.activeFontScale.set(scaleOption.id);

    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('color-scheme', shouldUseDark ? 'dark' : 'light');
    rootStyle.setProperty('--ion-color-primary', primary);
    rootStyle.setProperty('--ion-color-primary-shade', shade);
    rootStyle.setProperty('--ion-color-primary-tint', primary);
    rootStyle.setProperty('--mm-header-solid', shouldUseDark ? darkHeaderSolid : primary);
    rootStyle.setProperty('--mm-header-bg', headerGradient);
    rootStyle.setProperty('--mm-accent-readable', shouldUseDark ? darkPrimary : primary);
    rootStyle.setProperty('--mm-bg', bgColor);
    rootStyle.setProperty('--ion-background-color', bgColor);
    rootStyle.setProperty('--mm-font-sans', fontPreset.stack);
    rootStyle.setProperty('--mm-font-num', fontPreset.stack);
    rootStyle.setProperty('--ion-font-family', fontPreset.stack);
    rootStyle.setProperty('--mm-font-scale', String(scaleOption.multiplier));
  }
}
