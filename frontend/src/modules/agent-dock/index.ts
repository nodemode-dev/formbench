import './agent-dock.css';
import { onAndroid } from '../../app/android';
import { publicConfig } from '../../engine/client';
import { setAttr } from '../../ui/dom';
import type { DockKind } from '../../dock/adapter';
import type { Dock } from '../../dock/dock';
import { benchDock, dockChord, type BenchAgent } from './adapter';

const root = document.documentElement;
const BUTTONS: [string, DockKind][] = [['fb-dock-claude', 'claude'], ['fb-dock-chat', 'chat'], ['fb-dock-shell', 'shell']];
let made: Promise<Dock<BenchAgent> | null> | null = null;

function mark(dock: Dock<BenchAgent>): void {
  for (const [id, kind] of BUTTONS) setAttr(document.getElementById(id), 'aria-pressed', String(dock.isShowing(kind)));
}

async function build(): Promise<Dock<BenchAgent> | null> {
  const shell = document.getElementById('app');
  if (!shell || !(await publicConfig()).local) return null;
  const [{ Dock }] = await Promise.all([import('../../dock/dock'), import('../../dock/dock.css')]);
  const dock = new Dock<BenchAgent>(benchDock());
  dock.onChange = () => mark(dock);
  dock.onTab = () => mark(dock);
  dock.mount(shell);
  mark(dock);
  return dock;
}

async function withDock(use: (dock: Dock<BenchAgent>) => void | Promise<void>): Promise<void> {
  made ??= build().catch(() => null);
  const dock = await made;
  if (dock) await use(dock);
  else made = null;
}

export function toggleDock(): Promise<void> {
  return withDock((dock) => dock.toggle());
}

function run(what: string): Promise<void> {
  if (what === 'claude' || what === 'chat') return withDock((dock) => dock.toggleKind(what));
  if (what === 'new') return withDock((dock) => dock.newTerminal());
  return toggleDock();
}

function start(): void {
  void publicConfig().then((cfg) => {
    root.toggleAttribute('data-local', Boolean(cfg.local));
    if (!cfg.local) root.setAttribute('data-ft-dock', 'closed');
    else if (root.dataset.ftDock === 'open') void withDock(() => undefined);
  }).catch(() => undefined);
  for (const [id, kind] of BUTTONS) document.getElementById(id)?.addEventListener('click', () => void withDock((dock) => dock.toggleKind(kind)));
  window.addEventListener('fb:dock', (e) => void run(String((e as CustomEvent<unknown>).detail)));
  document.addEventListener('keydown', (e) => {
    if (!dockChord(e) || !root.hasAttribute('data-local') || document.querySelector('.dialog-wrap')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) void toggleDock();
  }, true);
}

if (!onAndroid()) start();
