import './menubar.css';
import { mountMenubar } from './bar';
import { desktopOs, hostOs, runCommand } from './commands';

function host(): HTMLElement {
  const found = document.getElementById('fb-menubar');
  if (found) return found;
  const made = document.createElement('div');
  made.id = 'fb-menubar';
  document.body.prepend(made);
  return made;
}

function start(): void {
  const root = document.documentElement;
  const os = desktopOs();
  if (os !== 'web' && root.getAttribute('data-desktop') !== os) root.setAttribute('data-desktop', os);
  if (!root.hasAttribute('data-os')) root.setAttribute('data-os', os === 'web' ? hostOs() : os);
  window.addEventListener('fb:menu', (e) => {
    const id = (e as CustomEvent<unknown>).detail;
    if (typeof id === 'string') runCommand(id);
  });
  if (os === 'windows' || os === 'linux') mountMenubar(host(), os);
}

start();
