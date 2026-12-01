// Every color in the app comes from these tokens (docs: "Visual design").
// Components read them as CSS variables (--bg, --accent, ...) and never hard-code a color.

export interface ThemeTokens {
  name: string;
  /** App background */
  bg: string;
  /** Cards, inputs */
  card: string;
  /** Card borders, dividers */
  edge: string;
  /** Titles, level badge, primary button, active tab */
  accent: string;
  /** Text on accent fills */
  onAccent: string;
  /** "QUEST" label, Log button, current-level marker */
  label: string;
  /** Filled progress segments, cleared items */
  xp: string;
  /** Empty progress segments */
  xpOff: string;
  /** Stalled skill border and text */
  warn: string;
  /** Body text */
  text: string;
  /** Secondary text, mono labels */
  muted: string;
  /** Locked levels, future quests */
  dim: string;
  /** Bottom bar background */
  nav: string;
  /** Top-of-screen radial glow */
  glow: string;
  /** 24 px background grid lines */
  grid: string;
  /** Soft glow behind screen titles and the active nav tab */
  titleGlow: string;
}

export type ThemeKey = 'lime' | 'neon' | 'uv';

export const THEMES: Record<ThemeKey, ThemeTokens> = {
  lime: {
    name: 'Lime HUD',
    bg: '#0E1016',
    card: '#161922',
    edge: '#2C3142',
    accent: '#C6F432',
    onAccent: '#0E1016',
    label: '#C6F432',
    xp: '#C6F432',
    xpOff: '#262A38',
    warn: '#FF8A5B',
    text: '#ECEEF5',
    muted: '#9AA0B4',
    dim: '#7E8499',
    nav: '#0B0D12',
    glow: 'rgba(198,244,50,0.14)',
    grid: 'rgba(198,244,50,0.045)',
    titleGlow: 'rgba(198,244,50,0.45)',
  },
  neon: {
    name: 'Neon grid',
    bg: '#070B18',
    card: '#0F1528',
    edge: '#22305A',
    accent: '#3DE0FF',
    onAccent: '#070B18',
    label: '#FF4FA3',
    xp: '#3DE0FF',
    xpOff: '#1C2547',
    warn: '#FFB547',
    text: '#EAF2FF',
    muted: '#8E9BC2',
    dim: '#7884AA',
    nav: '#050813',
    glow: 'rgba(255,79,163,0.16)',
    grid: 'rgba(61,224,255,0.05)',
    titleGlow: 'rgba(61,224,255,0.5)',
  },
  uv: {
    name: 'Ultraviolet',
    bg: '#0C0A17',
    card: '#16122A',
    edge: '#30285A',
    accent: '#B79CFF',
    onAccent: '#0C0A17',
    label: '#5CF2B5',
    xp: '#5CF2B5',
    xpOff: '#2A2350',
    warn: '#FF7A8A',
    text: '#EFEAFF',
    muted: '#A39BC6',
    dim: '#8C84B0',
    nav: '#090713',
    glow: 'rgba(183,156,255,0.18)',
    grid: 'rgba(183,156,255,0.05)',
    titleGlow: 'rgba(183,156,255,0.5)',
  },
};

export const THEME_ORDER: readonly ThemeKey[] = ['lime', 'neon', 'uv'];
export const DEFAULT_THEME: ThemeKey = 'lime';

const STORAGE_KEY = 'skill-tracker.theme';

const cssVar = (token: string): string => `--${token.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

export function isThemeKey(v: unknown): v is ThemeKey {
  return typeof v === 'string' && (THEME_ORDER as readonly string[]).includes(v);
}

/** The theme is a per-device choice, so it lives outside the synced event log. */
export function loadTheme(): ThemeKey {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return isThemeKey(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

export function applyTheme(key: ThemeKey): void {
  const { name: _name, ...tokens } = THEMES[key];
  const root = document.documentElement;
  for (const [token, value] of Object.entries(tokens)) root.style.setProperty(cssVar(token), value);
  root.dataset.theme = key;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tokens.bg);
}

export function saveTheme(key: ThemeKey): void {
  try {
    localStorage.setItem(STORAGE_KEY, key);
  } catch {
    // Private mode etc.: the theme still applies for this session.
  }
}
