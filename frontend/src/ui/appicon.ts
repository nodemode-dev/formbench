import './appicon.css';
import { withBase } from '../app/base';

const FILES = new Set([
  'formanything', 'format', 'formavatar', 'formblocks', 'formcad', 'formcel', 'formchem', 'formcite', 'formcraft', 'formcut',
  'formdam', 'formdeck', 'formdepth', 'formdesign', 'formencoder', 'formext', 'formfabric', 'formledger', 'formlingo', 'formlit',
  'formmark', 'formmcp', 'formmd', 'formmorpheus', 'formnet', 'formpath', 'formpdf', 'formportal', 'formpromo', 'formpublisher',
  'formrec', 'formref', 'formrig', 'formsculpt', 'formshot', 'formskills', 'formslot', 'formsocial', 'formsubstrate', 'formsurface',
  'formtools', 'formtray', 'formtxt', 'formvfx', 'formvis', 'formwav', 'formweb',
]);

const ALIAS: Record<string, string> = { formai: 'formportal', formslide: 'formdeck', 'form-md': 'formmd' };

export interface AppIconOptions {
  eager?: boolean;
  label?: boolean;
  cls?: string;
}

export function appIconFile(id: string): string | null {
  const key = (ALIAS[id] ?? id).toLowerCase();
  return FILES.has(key) ? key : null;
}

export function hasAppIcon(id: string): boolean {
  return appIconFile(id) !== null;
}

function initial(name: string): string {
  const rest = name.replace(/^form/i, '').replace(/[^a-z0-9]/gi, '');
  return (rest || name).slice(0, 1).toUpperCase() || 'F';
}

function bare(tile: HTMLElement, on: boolean): void {
  if (tile.classList.contains('is-bare') !== on) tile.classList.toggle('is-bare', on);
}

function onFail(this: HTMLImageElement): void {
  const tile = this.parentElement;
  if (tile) bare(tile, true);
}

export function appIcon(id: string, name: string, size = 24, opts: AppIconOptions = {}): HTMLElement {
  const tile = document.createElement('span');
  tile.className = opts.cls ? `fb-ico ${opts.cls}` : 'fb-ico';
  tile.style.setProperty('--fb-ico', `${size}px`);
  if (opts.label) {
    tile.setAttribute('role', 'img');
  } else {
    tile.setAttribute('aria-hidden', 'true');
  }
  const img = document.createElement('img');
  img.width = size;
  img.height = size;
  img.alt = '';
  img.decoding = 'async';
  img.loading = opts.eager ? 'eager' : 'lazy';
  img.draggable = false;
  img.addEventListener('error', onFail);
  tile.appendChild(img);
  setAppIcon(tile, id, name);
  return tile;
}

export function setAppIcon(tile: Element | null | undefined, id: string, name: string): void {
  if (!(tile instanceof HTMLElement)) return;
  if (tile.dataset.app === id && tile.dataset.name === name) return;
  tile.dataset.app = id;
  tile.dataset.name = name;
  tile.dataset.initial = initial(name);
  if (tile.dataset.product !== id) tile.dataset.product = id;
  if (tile.getAttribute('role') === 'img') tile.setAttribute('aria-label', name);
  const img = tile.querySelector('img');
  if (!img) return;
  const file = appIconFile(id);
  if (!file) {
    bare(tile, true);
    if (img.hasAttribute('src')) img.removeAttribute('src');
    return;
  }
  const src = withBase(`/app-icons/${file}.png`);
  if (img.getAttribute('src') !== src) {
    bare(tile, false);
    img.src = src;
  }
}
