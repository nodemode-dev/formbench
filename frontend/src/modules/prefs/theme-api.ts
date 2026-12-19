export interface ThemeDef {
  id: string;
  label: string;
  light?: boolean;
  oled?: boolean;
}

export type AccentDef = string | { id: string; label?: string; color?: string; hex?: string; value?: string };

interface ThemeModule {
  THEMES?: ThemeDef[];
  currentTheme?: () => string;
  applyTheme?: (id: string) => void;
  onThemeChange?: (cb: (id: string) => void) => () => void;
  ACCENTS?: readonly AccentDef[];
  currentAccent?: () => string;
  applyAccent?: (id: string) => void;
}

export interface Swatch {
  ground: string;
  pane: string;
  ink: string;
  accent: string;
  edge: string;
}

const found = import.meta.glob<ThemeModule>('../../ui/themes.ts', { eager: true });
const api: ThemeModule = Object.values(found)[0] ?? {};
const LEGACY_KEY = 'formbench-theme';

const LEGACY_THEMES: ThemeDef[] = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light', light: true },
];

export const hasThemeApi = Array.isArray(api.THEMES) && api.THEMES.length > 0 && typeof api.applyTheme === 'function';

export function themes(): ThemeDef[] {
  return hasThemeApi ? (api.THEMES as ThemeDef[]) : LEGACY_THEMES;
}

export function currentTheme(): string {
  if (hasThemeApi && api.currentTheme) return api.currentTheme();
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

export function applyTheme(id: string): void {
  if (hasThemeApi && api.applyTheme) {
    api.applyTheme(id);
    return;
  }
  const root = document.documentElement;
  if (id === 'light') root.setAttribute('data-theme', 'light');
  else root.removeAttribute('data-theme');
  try {
    localStorage.setItem(LEGACY_KEY, id === 'light' ? 'light' : 'dark');
  } catch {
    return;
  }
}

export function onThemeChange(cb: (id: string) => void): () => void {
  const offApi = hasThemeApi && api.onThemeChange ? api.onThemeChange(cb) : null;
  const watcher = new MutationObserver(() => cb(currentTheme()));
  watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => {
    offApi?.();
    watcher.disconnect();
  };
}

export function accents(): { id: string; label: string; color: string }[] {
  if (!Array.isArray(api.ACCENTS) || typeof api.applyAccent !== 'function') return [];
  return api.ACCENTS.map((a) => {
    if (typeof a === 'string') return { id: a, label: a, color: a };
    const color = a.color ?? a.hex ?? a.value ?? a.id;
    return { id: a.id, label: a.label ?? a.id, color };
  });
}

export function currentAccent(): string {
  return api.currentAccent ? api.currentAccent() : '';
}

export function applyAccent(id: string): void {
  api.applyAccent?.(id);
}

const KEYS: (keyof Swatch)[] = ['ground', 'pane', 'ink', 'accent', 'edge'];
let declared: Map<string, Partial<Swatch>> | null = null;

function collect(rules: CSSRuleList, into: Map<string, Partial<Swatch>>): void {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      for (const part of rule.selectorText.split(',')) {
        const sel = part.trim();
        const m = /\[data-theme="([^"]+)"\]$/.exec(sel);
        const key = m ? m[1] : sel === ':root' ? ':root' : null;
        if (!key) continue;
        const slot = into.get(key) ?? {};
        for (const k of KEYS) {
          const v = rule.style.getPropertyValue(`--${k}`).trim();
          if (v && !v.includes('var(')) slot[k] = v;
        }
        into.set(key, slot);
      }
    } else if ('cssRules' in rule && rule instanceof CSSGroupingRule) {
      collect(rule.cssRules, into);
    }
  }
}

function declarations(): Map<string, Partial<Swatch>> {
  if (declared) return declared;
  const map = new Map<string, Partial<Swatch>>();
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      collect(sheet.cssRules, map);
    } catch {
      continue;
    }
  }
  declared = map;
  return map;
}

export function swatchOf(theme: ThemeDef): Swatch {
  const map = declarations();
  const own = map.get(theme.id) ?? {};
  const base = theme.light ? map.get('light') ?? {} : {};
  const root = map.get(':root') ?? {};
  const live = getComputedStyle(document.documentElement);
  const out = {} as Swatch;
  for (const k of KEYS) out[k] = own[k] ?? base[k] ?? (theme.light ? undefined : root[k]) ?? live.getPropertyValue(`--${k}`).trim();
  return out;
}
