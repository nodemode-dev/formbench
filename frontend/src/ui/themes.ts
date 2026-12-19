export type ThemeMode = 'dark' | 'light';
export interface ThemeDef { id: string; label: string; light?: boolean; oled?: boolean }
export interface AccentDef { id: string; label: string; hex: string }

export const THEMES: ThemeDef[] = [
  { id: 'form-dark', label: 'FORM-DARK', oled: true },
  { id: 'studio', label: 'Studio Dark' },
  { id: 'nodemode-dark', label: 'NodeMode Dark' },
  { id: 'light', label: 'Light', light: true },
  { id: 'harbor-dark', label: 'Harbor Dark' },
  { id: 'midnight', label: 'Midnight Blue' },
  { id: 'forest', label: 'Forest' },
  { id: 'ember', label: 'Ember' },
  { id: 'violet', label: 'Violet Haze' },
  { id: 'slate', label: 'Slate' },
  { id: 'mono', label: 'Mono Ink' },
  { id: 'sand', label: 'Sand', light: true },
  { id: 'ocean', label: 'Deep Ocean' },
  { id: 'rose', label: 'Rose Noir' },
  { id: 'terminal', label: 'Terminal Green' },
  { id: 'contrast', label: 'High Contrast' },
  { id: 'amoled', label: 'AMOLED Black', oled: true },
  { id: 'paper', label: 'Paper', light: true },
  { id: 'mist', label: 'Mist', light: true },
  { id: 'sage', label: 'Sage', light: true },
  { id: 'blossom', label: 'Blossom', light: true },
  { id: 'graphite', label: 'Graphite' },
  { id: 'dusk', label: 'Dusk' },
  { id: 'fjord', label: 'Fjord' },
  { id: 'aurora', label: 'Aurora' },
  { id: 'cocoa', label: 'Cocoa' },
];

export const DEFAULT_DARK = 'form-dark';
export const DEFAULT_LIGHT = 'light';
export const APP_HUE = '#f07a2e';

export const ACCENTS: AccentDef[] = [
  { id: 'formbench', label: 'FormBench orange', hex: APP_HUE },
  { id: 'formdirector', label: 'Orchid', hex: '#f25fd6' },
  { id: 'formcut', label: 'Sky', hex: '#6fb6f2' },
  { id: 'formvis', label: 'Teal', hex: '#5fd1c4' },
  { id: 'formdam', label: 'Lime', hex: '#7fdc6a' },
  { id: 'formsocial', label: 'Gold', hex: '#e7cf62' },
  { id: 'formpromo', label: 'Coral', hex: '#f27d8f' },
  { id: 'formvfx', label: 'Lilac', hex: '#b48cf2' },
  { id: 'formref', label: 'Periwinkle', hex: '#9fb4ff' },
];

const KEY = 'formbench-theme';
const ACCENT_KEY = 'formbench-accent';
const LAST_DARK_KEY = 'formbench-theme-dark';
const LAST_LIGHT_KEY = 'formbench-theme-light';
const LEGACY: Record<string, string> = { dark: 'studio' };
const LIGHT_SHADE = 0.68;

type ThemeListener = (id: string, mode: ThemeMode) => void;
const themeListeners = new Set<ThemeListener>();
const accentListeners = new Set<(accent: string) => void>();

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    return;
  }
}

function themeDef(id: string): ThemeDef | undefined {
  return THEMES.find((t) => t.id === id);
}

function known(value: string | null): string | null {
  if (!value) return null;
  const id = LEGACY[value] ?? value;
  return themeDef(id) ? id : null;
}

const systemLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;

function systemTheme(): string {
  return systemLight?.matches ? DEFAULT_LIGHT : DEFAULT_DARK;
}

export function themeMode(id: string = currentTheme()): ThemeMode {
  return themeDef(id)?.light ? 'light' : 'dark';
}

export function currentTheme(): string {
  return known(document.documentElement.dataset.theme ?? null) ?? systemTheme();
}

export function currentMode(): ThemeMode {
  return themeMode(currentTheme());
}

export function savedTheme(): string | null {
  return known(read(KEY));
}

function hexValue(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : null;
}

function accentHex(): string {
  return hexValue(read(ACCENT_KEY)) ?? APP_HUE;
}

function shown(hex: string, mode: ThemeMode): string {
  if (mode === 'dark') return hex;
  const n = parseInt(hex.slice(1), 16);
  return '#' + [16, 8, 0].map((s) => Math.round(((n >> s) & 255) * LIGHT_SHADE).toString(16).padStart(2, '0')).join('');
}

export function accentInk(hex: string): '#000000' | '#ffffff' {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number): number => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const lum = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (lum + 0.05) / 0.05 >= 1.05 / (lum + 0.05) ? '#000000' : '#ffffff';
}

function paintAccent(mode: ThemeMode): void {
  const root = document.documentElement;
  const hex = accentHex();
  if (hex === APP_HUE) root.style.removeProperty('--fb-hue');
  else if (root.style.getPropertyValue('--fb-hue') !== hex) root.style.setProperty('--fb-hue', hex);
  const ink = accentInk(shown(hex, mode));
  if (root.style.getPropertyValue('--on-accent') !== ink) root.style.setProperty('--on-accent', ink);
}

function paint(id: string): void {
  const root = document.documentElement;
  const def = themeDef(id) ?? THEMES[0];
  const mode: ThemeMode = def.light ? 'light' : 'dark';
  const changed = root.dataset.theme !== def.id;
  if (changed) root.dataset.theme = def.id;
  if (root.dataset.mode !== mode) root.dataset.mode = mode;
  if (def.oled) root.setAttribute('data-oled', '');
  else root.removeAttribute('data-oled');
  if (root.style.colorScheme !== mode) root.style.colorScheme = mode;
  paintAccent(mode);
  if (changed) for (const fn of themeListeners) fn(def.id, mode);
}

export function applyTheme(id: string): void {
  const theme = known(id) ?? DEFAULT_DARK;
  write(KEY, theme);
  write(themeMode(theme) === 'light' ? LAST_LIGHT_KEY : LAST_DARK_KEY, theme);
  paint(theme);
}

export function followSystem(): void {
  write(KEY, null);
  paint(systemTheme());
}

export function toggleTheme(): void {
  const now = currentTheme();
  write(themeMode(now) === 'light' ? LAST_LIGHT_KEY : LAST_DARK_KEY, now);
  if (themeMode(now) === 'light') {
    const back = known(read(LAST_DARK_KEY));
    applyTheme(back && themeMode(back) === 'dark' ? back : DEFAULT_DARK);
  } else {
    const back = known(read(LAST_LIGHT_KEY));
    applyTheme(back && themeMode(back) === 'light' ? back : DEFAULT_LIGHT);
  }
}

export function onThemeChange(cb: ThemeListener): () => void {
  themeListeners.add(cb);
  return () => { themeListeners.delete(cb); };
}

export function currentAccent(): string {
  const hex = accentHex();
  return ACCENTS.find((a) => a.hex === hex)?.id ?? hex;
}

export function accentColor(): string {
  return accentHex();
}

export function applyAccent(id: string | null): void {
  const hex = id === null ? APP_HUE : (ACCENTS.find((a) => a.id === id)?.hex ?? hexValue(id));
  if (!hex) return;
  const before = currentAccent();
  write(ACCENT_KEY, hex === APP_HUE ? null : hex);
  paintAccent(currentMode());
  const after = currentAccent();
  if (after !== before) for (const fn of accentListeners) fn(after);
}

export function onAccentChange(cb: (accent: string) => void): () => void {
  accentListeners.add(cb);
  return () => { accentListeners.delete(cb); };
}

systemLight?.addEventListener('change', () => {
  if (!savedTheme()) paint(systemTheme());
});

window.addEventListener('storage', (e) => {
  if (e.key === KEY) paint(known(e.newValue) ?? systemTheme());
  if (e.key === ACCENT_KEY) {
    paintAccent(currentMode());
    const now = currentAccent();
    for (const fn of accentListeners) fn(now);
  }
});
