import { accentColor, currentTheme, onAccentChange, onThemeChange, themeMode } from '../../ui/themes';
import { STAGE_THEME_EVENT, framesFollowTheme } from '../stage-bench/theme-follow';

const TOKENS: [string, string][] = [
  ['--bg-primary', '--ground'],
  ['--bg-secondary', '--pane'],
  ['--bg-tertiary', '--control'],
  ['--bg-hover', '--control-hover'],
  ['--border-color', '--edge'],
  ['--border-light', '--edge-strong'],
  ['--text-primary', '--ink'],
  ['--text-secondary', '--ink-soft'],
  ['--text-muted', '--ink-faint'],
  ['--accent-color', '--accent'],
  ['--text-on-accent', '--on-accent'],
];
const LOCAL = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/;
const targets = new Set<HTMLIFrameElement>();

function message(): Record<string, unknown> {
  const style = getComputedStyle(document.documentElement);
  const tokens: Record<string, string> = {};
  for (const [name, own] of TOKENS) {
    const value = style.getPropertyValue(own).trim();
    if (value) tokens[name] = value;
  }
  const id = currentTheme();
  return { type: 'theme', source: 'formbench', follow: framesFollowTheme(), theme: id, light: themeMode(id) === 'light', accent: accentColor(), tokens };
}

function send(frame: HTMLIFrameElement): void {
  if (!frame.isConnected) {
    targets.delete(frame);
    return;
  }
  let origin = '';
  try {
    origin = new URL(frame.src).origin;
  } catch {
    return;
  }
  if (!LOCAL.test(origin)) return;
  try {
    frame.contentWindow?.postMessage(message(), origin);
  } catch {
    return;
  }
}

function sendAll(): void {
  for (const frame of targets) send(frame);
}

export function followTheme(frame: HTMLIFrameElement): void {
  targets.add(frame);
  frame.addEventListener('load', () => send(frame));
}

onThemeChange(sendAll);
onAccentChange(sendAll);
window.addEventListener(STAGE_THEME_EVENT, sendAll);
