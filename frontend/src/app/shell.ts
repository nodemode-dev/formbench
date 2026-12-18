import { cmd } from '../engine/client';
import type { SearchDTO } from '../engine/types';
import { h, keyed, setAttr } from '../ui/dom';
import { icon } from '../ui/icons';
import { openPopover, type PopoverHandle } from '../ui/overlay';
import { gradePill } from '../ui/badges';
import { has, render } from './registry';
import { navigate, onRoute } from './router';

const THEME_KEY = 'formbench-theme';

function setupTheme(): void {
  const btn = document.getElementById('fb-theme');
  btn?.addEventListener('click', () => {
    const root = document.documentElement;
    const light = root.getAttribute('data-theme') !== 'light';
    if (light) root.setAttribute('data-theme', 'light');
    else root.removeAttribute('data-theme');
    try {
      localStorage.setItem(THEME_KEY, light ? 'light' : 'dark');
    } catch {
      return;
    }
  });
}

function setupNav(): void {
  const root = document.documentElement;
  const toggle = document.getElementById('fb-nav-toggle');
  const scrim = document.getElementById('fb-side-scrim');
  const close = () => {
    if (!root.hasAttribute('data-nav-open')) return;
    root.removeAttribute('data-nav-open');
    setAttr(toggle, 'aria-expanded', 'false');
  };
  toggle?.addEventListener('click', () => {
    const open = !root.hasAttribute('data-nav-open');
    if (open) root.setAttribute('data-nav-open', '');
    else root.removeAttribute('data-nav-open');
    setAttr(toggle, 'aria-expanded', String(open));
  });
  scrim?.addEventListener('click', close);
  document.getElementById('fb-side')?.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a[href]')) close();
  });
  onRoute(() => close());
}

function setupSearch(): void {
  const input = document.getElementById('fb-search-input') as HTMLInputElement | null;
  const box = document.getElementById('fb-search');
  const toggle = document.getElementById('fb-search-toggle');
  if (!input || !box) return;
  let pop: PopoverHandle | null = null;
  let timer = 0;
  let seq = 0;
  const list = h('div', { class: 'search-results', role: 'listbox' });
  const footer = h('a', { class: 'menu-item', href: '/reports' }, icon('bug', 's'), h('span', { class: 'search-reports' }), h('span'));
  const content = h('div', null, list, h('div', { class: 'menu' }, footer));

  const close = () => {
    pop?.close();
    pop = null;
  };
  const open = () => {
    if (!pop) pop = openPopover(box, content, { align: 'start', width: `${Math.max(box.getBoundingClientRect().width, 320)}px`, onClose: () => { pop = null; } });
  };
  const run = async (q: string) => {
    const mine = ++seq;
    footer.setAttribute('href', `/reports?q=${encodeURIComponent(q)}`);
    (footer.querySelector('.search-reports') as HTMLElement).textContent = `Search reports for "${q}"`;
    let found: SearchDTO = { products: [], rows: [] };
    try {
      found = await cmd<SearchDTO>('search.query', { q, limit: 8 });
    } catch {
      found = { products: [], rows: [] };
    }
    if (mine !== seq) return;
    const items: { key: string; el: () => HTMLElement }[] = [];
    if (found.products.length) items.push({ key: 'g-products', el: () => h('div', { class: 'search-group', text: 'Apps' }) });
    for (const p of found.products) {
      items.push({ key: `p-${p.id}`, el: () => h('a', { class: 'menu-item', href: `/compare/${p.id}`, 'data-product': p.id }, h('i', { class: 'chip-dot', 'aria-hidden': 'true' }), h('span', { text: p.name }), h('span', { class: 'fine', text: typeof p.official?.pct === 'number' ? `${p.official.pct}%` : 'untested' })) });
    }
    if (found.rows.length) items.push({ key: 'g-rows', el: () => h('div', { class: 'search-group', text: 'Capabilities' }) });
    for (const r of found.rows) {
      const own = r.row.grades?.[r.product];
      items.push({ key: `r-${r.row.id}`, el: () => h('a', { class: 'menu-item', href: `/compare/${r.product}?row=${encodeURIComponent(r.row.id)}` }, icon('compare', 's'), h('span', { text: r.row.feature }), own ? gradePill(own.grade) : h('span')) });
    }
    keyed(list, items, { key: (i) => i.key, create: (i) => i.el() });
    open();
  };
  input.addEventListener('input', () => {
    window.clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) {
      close();
      return;
    }
    timer = window.setTimeout(() => void run(q), 160);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = list.querySelector<HTMLAnchorElement>('a.menu-item');
      if (first) {
        e.preventDefault();
        navigate(first.getAttribute('href') ?? '/');
        close();
        input.blur();
      }
    }
  });
  content.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a[href]')) {
      close();
      input.value = '';
      document.documentElement.removeAttribute('data-search-open');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !(e.target as Element).closest('input, textarea, select, [contenteditable]')) {
      e.preventDefault();
      input.focus();
    }
  });
  toggle?.addEventListener('click', () => {
    const root = document.documentElement;
    const on = !root.hasAttribute('data-search-open');
    if (on) root.setAttribute('data-search-open', '');
    else root.removeAttribute('data-search-open');
    setAttr(toggle, 'aria-expanded', String(on));
    if (on) input.focus();
  });
}

function mountSlots(): void {
  const bell = document.getElementById('fb-slot-bell');
  const account = document.getElementById('fb-slot-account-in');
  if (bell && has('bell')) bell.appendChild(render('bell'));
  if (account && has('account')) account.appendChild(render('account'));
}

export function mountShell(): void {
  setupTheme();
  setupNav();
  setupSearch();
  mountSlots();
}
