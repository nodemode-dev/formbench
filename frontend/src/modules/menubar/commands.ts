import { stripBase } from '../../app/base';
import { navigate } from '../../app/router';
import { cmd } from '../../engine/client';
import { atLeast, atLeastOrOwner } from '../../engine/session';
import type { ReleaseStatusDTO } from '../../engine/types';
import { toast } from '../../ui/overlay';
import { THEMES, applyTheme, currentTheme, toggleTheme } from '../../ui/themes';
import { noteRelease } from '../parity/release';
import { openAbout } from '../system/about';

export type Os = 'macos' | 'windows' | 'linux' | 'web';

export interface Command {
  id: string;
  run: () => void;
  enabled?: () => boolean;
  editing?: boolean;
  keyElsewhere?: boolean;
}

const BENCHMARKS = 'https://formai.tools/benchmarks/';
const GITHUB = 'https://github.com/nodemode-dev';

function prefs(panel?: string): void {
  window.dispatchEvent(new CustomEvent('fb:prefs-open', { detail: panel ? { category: panel } : {} }));
}

function outside(url: string): void {
  window.open(url, '_blank', 'noopener');
}

function edit(command: string): void {
  try {
    document.execCommand(command);
  } catch {
    return;
  }
}

async function paste(): Promise<void> {
  try {
    const text = await navigator.clipboard.readText();
    if (text) document.execCommand('insertText', false, text);
  } catch {
    edit('paste');
  }
}

function findBox(): void {
  const input = document.querySelector<HTMLInputElement>('#fb-topbar input[type="search"], #fb-search-input');
  if (!input) return;
  document.documentElement.setAttribute('data-search-open', '');
  input.focus();
  input.select();
}

function sidebar(): void {
  document.getElementById('fb-side-fold')?.click();
}

function stepTheme(by: number): void {
  const at = THEMES.findIndex((t) => t.id === currentTheme());
  const next = THEMES[(at + by + THEMES.length) % THEMES.length];
  applyTheme(next.id);
  toast(`Theme: ${next.label}`);
}

function refreshRelease(): void {
  if (!atLeastOrOwner('maintainer')) return;
  toast('Checking formai.tools for a newer parity release');
  void cmd<ReleaseStatusDTO>('parity.release.refresh')
    .then((s) => {
      noteRelease(s);
      if (s.error) toast(`Kept v${s.version}: ${s.error}`, 'fault');
      else toast(`Parity data v${s.version} is loaded`, 'ok');
    })
    .catch((err: Error) => toast(err.message || 'Could not refresh the parity data', 'fault'));
}

function maintain(): void {
  const found = /^\/compare\/([^/?#]+)/.exec(stripBase(location.pathname));
  if (found) {
    navigate(`/compare/${found[1]}?maintain=1`);
    return;
  }
  navigate('/compare');
  toast('Open an app, then use Maintain to build a proposal');
}

const go = (path: string) => () => navigate(path);
const dock = (what: string) => () => void window.dispatchEvent(new CustomEvent('fb:dock', { detail: what }));
const hasDock = () => document.documentElement.hasAttribute('data-local');

export const COMMANDS: Command[] = [
  { id: 'prefs', run: () => prefs() },
  { id: 'about', run: openAbout },
  { id: 'report-new', run: go('/reports/new') },
  { id: 'test', run: go('/test') },
  { id: 'undo', run: () => edit('undo'), editing: true },
  { id: 'redo', run: () => edit('redo'), editing: true },
  { id: 'cut', run: () => edit('cut'), editing: true },
  { id: 'copy', run: () => edit('copy'), editing: true },
  { id: 'paste', run: () => void paste(), editing: true },
  { id: 'select-all', run: () => edit('selectAll'), editing: true },
  { id: 'find', run: findBox },
  { id: 'go-home', run: go('/') },
  { id: 'go-board', run: go('/board') },
  { id: 'go-rankings', run: go('/rankings') },
  { id: 'go-compare', run: go('/compare') },
  { id: 'go-stage', run: go('/stage') },
  { id: 'sidebar', run: sidebar, keyElsewhere: true },
  { id: 'agent-dock', run: dock('toggle'), enabled: hasDock, keyElsewhere: true },
  { id: 'agent-claude', run: dock('claude'), enabled: hasDock },
  { id: 'agent-chat', run: dock('chat'), enabled: hasDock },
  { id: 'agent-shell', run: dock('new'), enabled: hasDock },
  { id: 'theme-next', run: () => stepTheme(1) },
  { id: 'theme-prev', run: () => stepTheme(-1) },
  { id: 'theme-mode', run: toggleTheme },
  { id: 'theme-choose', run: () => prefs('appearance') },
  { id: 'fullscreen', run: () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined) },
  { id: 'release-refresh', run: refreshRelease, enabled: () => atLeastOrOwner('maintainer') },
  { id: 'benchmarks', run: () => outside(BENCHMARKS) },
  { id: 'maintain', run: maintain, enabled: () => atLeast('admin') },
  { id: 'scoring', run: go('/about') },
  { id: 'github', run: () => outside(GITHUB) },
];

export function command(id: string): Command | undefined {
  return COMMANDS.find((c) => c.id === id);
}

export function runCommand(id: string): boolean {
  const c = command(id);
  if (!c || (c.enabled && !c.enabled())) return false;
  c.run();
  return true;
}

export function desktopOs(): Os {
  const given = (window as unknown as { __FORMBENCH_OS?: unknown }).__FORMBENCH_OS;
  if (given === 'macos' || given === 'windows' || given === 'linux') return given;
  const marked = document.documentElement.getAttribute('data-desktop');
  if (marked === 'macos' || marked === 'windows' || marked === 'linux') return marked;
  return 'web';
}

export function hostOs(): Exclude<Os, 'web'> {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const name = (nav.userAgentData?.platform || navigator.platform || navigator.userAgent).toLowerCase();
  if (name.includes('mac')) return 'macos';
  if (name.includes('win')) return 'windows';
  return 'linux';
}
