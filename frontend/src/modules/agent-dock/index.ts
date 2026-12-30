import './agent-dock.css';
import { publicConfig } from '../../engine/client';
import { setAttr } from '../../ui/dom';
import type { Dock } from '../../dock/dock';
import { DOCK_KEY, benchDock, dockChord, type BenchAgent } from './adapter';

const root = document.documentElement;
let made: Promise<Dock<BenchAgent> | null> | null = null;

function startClosed(): void {
  try {
    const held: unknown = JSON.parse(localStorage.getItem(DOCK_KEY) ?? 'null');
    if (held && typeof held === 'object') localStorage.setItem(DOCK_KEY, JSON.stringify({ ...held, open: false }));
  } catch {
    return;
  }
}

function mark(): void {
  const open = root.dataset.ftDock === 'open';
  const button = document.getElementById('fb-dock-btn');
  setAttr(button, 'aria-expanded', String(open));
}

async function build(): Promise<Dock<BenchAgent> | null> {
  const shell = document.getElementById('app');
  if (!shell || !(await publicConfig()).local) return null;
  const [{ Dock }] = await Promise.all([import('../../dock/dock'), import('../../dock/dock.css')]);
  const dock = new Dock<BenchAgent>(benchDock());
  dock.onChange = mark;
  dock.mount(shell);
  return dock;
}

export async function toggleDock(): Promise<void> {
  made ??= build().catch(() => null);
  const dock = await made;
  if (!dock) { made = null; return; }
  dock.toggle(!dock.isOpen(), 'none');
}

function start(): void {
  startClosed();
  void publicConfig().then((cfg) => root.toggleAttribute('data-local', Boolean(cfg.local))).catch(() => undefined);
  document.getElementById('fb-dock-btn')?.addEventListener('click', () => void toggleDock());
  window.addEventListener('fb:dock-toggle', () => void toggleDock());
  document.addEventListener('keydown', (e) => {
    if (!dockChord(e) || !root.hasAttribute('data-local') || document.querySelector('.dialog-wrap')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) void toggleDock();
  }, true);
}

start();
