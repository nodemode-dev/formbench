import { accentColor, onAccentChange, savedTheme, type ThemeDef } from '../../ui/themes';

export { ACCENTS, APP_HUE, THEMES, applyAccent, applyTheme, currentAccent, currentTheme, followSystem, onAccentChange, onThemeChange, savedTheme, type ThemeDef } from '../../ui/themes';

export interface Swatch {
  ground: string;
  pane: string;
  ink: string;
  edge: string;
}

const KEYS: (keyof Swatch)[] = ['ground', 'pane', 'ink', 'edge'];
const LIGHT_BASE = ':root[data-mode="light"]';
let declared: Map<string, Partial<Swatch>> | null = null;

function collect(rules: CSSRuleList, into: Map<string, Partial<Swatch>>): void {
  for (const rule of Array.from(rules)) {
    if (rule instanceof CSSStyleRule) {
      for (const part of rule.selectorText.split(',')) {
        const sel = part.trim();
        const m = /^:root\[data-theme="([^"]+)"\]$/.exec(sel);
        const key = m ? m[1] : sel === ':root' || sel === LIGHT_BASE ? sel : null;
        if (!key) continue;
        const slot = into.get(key) ?? {};
        for (const k of KEYS) {
          const v = rule.style.getPropertyValue(`--${k}`).trim();
          if (v && !v.includes('var(')) slot[k] = v;
        }
        into.set(key, slot);
      }
    } else if (rule instanceof CSSGroupingRule) {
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
  const base = map.get(theme.light ? LIGHT_BASE : ':root') ?? {};
  const out = {} as Swatch;
  for (const k of KEYS) out[k] = own[k] ?? base[k] ?? 'transparent';
  return out;
}

export function followsSystem(): boolean {
  return savedTheme() === null;
}

export function liveAccent(): string {
  return accentColor();
}

export function onAccent(cb: () => void): () => void {
  return onAccentChange(() => cb());
}
