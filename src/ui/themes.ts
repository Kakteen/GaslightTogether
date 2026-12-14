export type ThemeId =
  | 'aegis-orbital'
  | 'pathogen-lab'
  | 'cryo-cleanroom'
  | 'amber-terminal'
  | 'void-cobalt';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  subtitle: string;
  isLight: boolean;
  ui: {
    bg: string;
    bgRadial: string;
    panel: string;
    surface: string;
    surfaceAlt: string;
    inputBg: string;
    text: string;
    textStrong: string;
    muted: string;
    line: string;
    accent: string;
    accentText: string;
    danger: string;
    mint: string;
  };
  world: {
    spaceBg: string;
    hullColor: string;
    floorA: string;
    floorB: string;
    floorGrid: string;
    wallFill: string;
    wallTrim: string;
    labelColor: string;
    darknessColor: string;
    sabotageDarkness: string;
  };
}

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  'aegis-orbital': {
    id: 'aegis-orbital',
    name: 'Aegis Orbital',
    subtitle: 'Deep slate hull with chartreuse telemetry',
    isLight: false,
    ui: {
      bg: '#0d1316',
      bgRadial: 'radial-gradient(ellipse at 50% 35%, #1d2b2c 0%, #10181a 48%, #0b1012 85%)',
      panel: 'rgba(20, 29, 31, 0.94)',
      surface: '#162022',
      surfaceAlt: '#1b282a',
      inputBg: '#0e1517',
      text: '#e8ede8',
      textStrong: '#f4f8ef',
      muted: '#82928c',
      line: '#313f3c',
      accent: '#c3ef79',
      accentText: '#131d17',
      danger: '#f06b55',
      mint: '#4cc9a5',
    },
    world: {
      spaceBg: '#070b10',
      hullColor: '#2c3844',
      floorA: '#6c7a86',
      floorB: '#768491',
      floorGrid: '#54616d',
      wallFill: '#242d36',
      wallTrim: '#98aebf',
      labelColor: '#f3f7fa',
      darknessColor: '#05080c',
      sabotageDarkness: '#120507',
    },
  },
  'pathogen-lab': {
    id: 'pathogen-lab',
    name: 'Pathogen Lab',
    subtitle: 'Biohazard containment crimson and obsidian',
    isLight: false,
    ui: {
      bg: '#0d090b',
      bgRadial: 'radial-gradient(ellipse at 50% 35%, #2b161b 0%, #160c0f 50%, #0b0709 85%)',
      panel: 'rgba(26, 15, 19, 0.95)',
      surface: '#1f1216',
      surfaceAlt: '#2a181e',
      inputBg: '#120a0d',
      text: '#f3e9ec',
      textStrong: '#fff4f6',
      muted: '#a48890',
      line: '#472c34',
      accent: '#ff5c6c',
      accentText: '#1b090c',
      danger: '#f5a623',
      mint: '#52d6a6',
    },
    world: {
      spaceBg: '#080507',
      hullColor: '#362129',
      floorA: '#694e56',
      floorB: '#735760',
      floorGrid: '#523b42',
      wallFill: '#2b181e',
      wallTrim: '#b87d8d',
      labelColor: '#fff0f3',
      darknessColor: '#070305',
      sabotageDarkness: '#170307',
    },
  },
  'cryo-cleanroom': {
    id: 'cryo-cleanroom',
    name: 'Cryo Cleanroom',
    subtitle: 'Clinical daylight deck with medical teal',
    isLight: true,
    ui: {
      bg: '#e8eff1',
      bgRadial: 'radial-gradient(ellipse at 50% 30%, #f7fafb 0%, #e6eef0 55%, #d6e2e5 100%)',
      panel: 'rgba(255, 255, 255, 0.96)',
      surface: '#f2f7f8',
      surfaceAlt: '#e4ecef',
      inputBg: '#ffffff',
      text: '#162529',
      textStrong: '#0b1619',
      muted: '#53676d',
      line: '#bfd0d4',
      accent: '#0f766e',
      accentText: '#ffffff',
      danger: '#dc2626',
      mint: '#059669',
    },
    world: {
      spaceBg: '#0f1b24',
      hullColor: '#566d78',
      floorA: '#b9cad1',
      floorB: '#c5d4da',
      floorGrid: '#9eb1b8',
      wallFill: '#3b4e57',
      wallTrim: '#dce8ec',
      labelColor: '#122229',
      darknessColor: '#091418',
      sabotageDarkness: '#1f080a',
    },
  },
  'amber-terminal': {
    id: 'amber-terminal',
    name: 'Amber Terminal',
    subtitle: 'Retro phosphor console with warm bronze',
    isLight: false,
    ui: {
      bg: '#100e09',
      bgRadial: 'radial-gradient(ellipse at 50% 35%, #272115 0%, #15120b 52%, #0c0a06 85%)',
      panel: 'rgba(24, 20, 13, 0.95)',
      surface: '#1d1810',
      surfaceAlt: '#262015',
      inputBg: '#100d08',
      text: '#f2ead9',
      textStrong: '#fff9eb',
      muted: '#9c8f73',
      line: '#453b27',
      accent: '#f3bd55',
      accentText: '#1a1407',
      danger: '#eb6c47',
      mint: '#88c973',
    },
    world: {
      spaceBg: '#090704',
      hullColor: '#362e20',
      floorA: '#6b6049',
      floorB: '#756951',
      floorGrid: '#544b38',
      wallFill: '#292217',
      wallTrim: '#b59d6f',
      labelColor: '#fff6e0',
      darknessColor: '#070503',
      sabotageDarkness: '#140703',
    },
  },
  'void-cobalt': {
    id: 'void-cobalt',
    name: 'Void Cobalt',
    subtitle: 'Midnight orbital navy with electric ice',
    isLight: false,
    ui: {
      bg: '#080e18',
      bgRadial: 'radial-gradient(ellipse at 50% 35%, #16243b 0%, #0d1524 50%, #070b14 85%)',
      panel: 'rgba(15, 24, 39, 0.95)',
      surface: '#131f33',
      surfaceAlt: '#192842',
      inputBg: '#0a111d',
      text: '#e6eef8',
      textStrong: '#f5f9ff',
      muted: '#8498b5',
      line: '#2a3d5c',
      accent: '#55b9e8',
      accentText: '#081521',
      danger: '#f06b85',
      mint: '#4cc9a5',
    },
    world: {
      spaceBg: '#050912',
      hullColor: '#25354f',
      floorA: '#5b6f8f',
      floorB: '#657b9e',
      floorGrid: '#475975',
      wallFill: '#1e2c42',
      wallTrim: '#8eb1e3',
      labelColor: '#eef5ff',
      darknessColor: '#03060c',
      sabotageDarkness: '#0e040a',
    },
  },
};

export type TouchPadMode = 'auto' | 'always' | 'off';
export type TouchControlStyle = 'dynamic' | 'fixed' | 'dpad';
export type TouchHandedness = 'left-stick' | 'right-stick';

export interface TouchControlConfig {
  mode: TouchPadMode;
  style: TouchControlStyle;
  handedness: TouchHandedness;
  stickScale: number;
  buttonScale: number;
  opacity: number;
  deadzone: number;
  haptics: boolean;
}

export interface AppPreferences {
  theme: ThemeId;
  showRoomLabels: boolean;
  touchPadMode: TouchPadMode;
  touch: TouchControlConfig;
  reducedMotion: boolean;
  highContrastOutlines: boolean;
  muted: boolean;
}

const PREFS_KEY = 'gaslighttogether-prefs-v1';

export const DEFAULT_TOUCH_CONFIG: TouchControlConfig = {
  mode: 'auto',
  style: 'dynamic',
  handedness: 'left-stick',
  stickScale: 1,
  buttonScale: 1,
  opacity: 0.88,
  deadzone: 8,
  haptics: true,
};

export const DEFAULT_PREFS: AppPreferences = {
  theme: 'aegis-orbital',
  showRoomLabels: true,
  touchPadMode: 'auto',
  touch: { ...DEFAULT_TOUCH_CONFIG },
  reducedMotion: false,
  highContrastOutlines: false,
  muted: false,
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function normalizeTouchConfig(
  raw: Partial<TouchControlConfig> | undefined,
  legacyMode?: TouchPadMode,
): TouchControlConfig {
  const modeRaw = raw?.mode ?? legacyMode;
  const mode: TouchPadMode =
    modeRaw === 'always' || modeRaw === 'off' ? modeRaw : 'auto';
  const style: TouchControlStyle =
    raw?.style === 'fixed' || raw?.style === 'dpad' ? raw.style : 'dynamic';
  const handedness: TouchHandedness =
    raw?.handedness === 'right-stick' ? 'right-stick' : 'left-stick';
  return {
    mode,
    style,
    handedness,
    stickScale: Number(clampNumber(raw?.stickScale, 0.75, 1.35, DEFAULT_TOUCH_CONFIG.stickScale).toFixed(2)),
    buttonScale: Number(clampNumber(raw?.buttonScale, 0.75, 1.35, DEFAULT_TOUCH_CONFIG.buttonScale).toFixed(2)),
    opacity: Number(clampNumber(raw?.opacity, 0.4, 1, DEFAULT_TOUCH_CONFIG.opacity).toFixed(2)),
    deadzone: Math.round(clampNumber(raw?.deadzone, 4, 20, DEFAULT_TOUCH_CONFIG.deadzone)),
    haptics: typeof raw?.haptics === 'boolean' ? raw.haptics : DEFAULT_TOUCH_CONFIG.haptics,
  };
}

export function loadPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS, touch: { ...DEFAULT_TOUCH_CONFIG } };
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    const theme = parsed.theme && parsed.theme in THEMES ? parsed.theme : DEFAULT_PREFS.theme;
    const legacyMode: TouchPadMode =
      parsed.touchPadMode === 'always' || parsed.touchPadMode === 'off'
        ? parsed.touchPadMode
        : 'auto';
    const touch = normalizeTouchConfig(parsed.touch, legacyMode);
    return {
      theme,
      showRoomLabels:
        typeof parsed.showRoomLabels === 'boolean'
          ? parsed.showRoomLabels
          : DEFAULT_PREFS.showRoomLabels,
      touchPadMode: touch.mode,
      touch,
      reducedMotion: Boolean(parsed.reducedMotion),
      highContrastOutlines: Boolean(parsed.highContrastOutlines),
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { ...DEFAULT_PREFS, touch: { ...DEFAULT_TOUCH_CONFIG } };
  }
}

export function savePreferences(prefs: AppPreferences): void {
  localStorage.setItem(
    PREFS_KEY,
    JSON.stringify({
      ...prefs,
      touchPadMode: prefs.touch.mode,
    }),
  );
}

export function applyThemeToDocument(prefs: AppPreferences): ThemeDefinition {
  const theme = THEMES[prefs.theme] ?? THEMES['aegis-orbital'];
  const root = document.documentElement;
  root.classList.toggle('theme-light', theme.isLight);
  root.classList.toggle('reduced-motion', prefs.reducedMotion);
  const { ui } = theme;
  root.style.setProperty('--bg', ui.bg);
  root.style.setProperty('--bg-radial', ui.bgRadial);
  root.style.setProperty('--panel', ui.panel);
  root.style.setProperty('--surface', ui.surface);
  root.style.setProperty('--surface-alt', ui.surfaceAlt);
  root.style.setProperty('--input-bg', ui.inputBg);
  root.style.setProperty('--text', ui.text);
  root.style.setProperty('--text-strong', ui.textStrong);
  root.style.setProperty('--muted', ui.muted);
  root.style.setProperty('--line', ui.line);
  root.style.setProperty('--acid', ui.accent);
  root.style.setProperty('--accent-text', ui.accentText);
  root.style.setProperty('--coral', ui.danger);
  root.style.setProperty('--mint', ui.mint);
  return theme;
}
