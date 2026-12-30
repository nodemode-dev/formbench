import { cmd } from '../engine/client';
import type { BoardItemDTO, SearchDTO } from '../engine/types';
import { ready, onMe } from '../engine/session';
import { h, keyed, setAttr, setText } from '../ui/dom';
import { icon } from '../ui/icons';
import { appIcon, hasAppIcon, setAppIcon } from '../ui/appicon';
import { openPopover, type PopoverHandle } from '../ui/overlay';
import { gradePill } from '../ui/badges';
import { toggleTheme } from '../ui/themes';
import { loadOverview, onOverview } from '../modules/parity/store';
import { stripBase } from './base';
import { has, render } from './registry';
import { navigate, onRoute } from './router';

const FOLD_KEY = 'formbench-nav';
const root = document.documentElement;
const drawerQuery = window.matchMedia('(max-width: 900px)');
const isMac = /Mac|iPhone|iPad/.test((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? '');

function setupTheme(): void {
  document.getElementById('fb-theme')?.addEventListener('click', toggleTheme);
}

function setupNav(): void {
  const toggle = document.getElementById('fb-nav-toggle');
  const scrim = document.getElementById('fb-side-scrim');
  const side = document.getElementById('fb-sidebar');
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
  side?.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a[href]')) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  drawerQuery.addEventListener('change', close);
  onRoute(() => close());
}

function setupFold(): void {
  const fold = document.getElementById('fb-side-fold');
  const side = document.getElementById('fb-sidebar');
  let settle = 0;
  const paint = () => {
    const folded = root.dataset.nav === 'folded';
    const label = folded ? 'Expand the sidebar' : 'Collapse the sidebar to icons';
    setAttr(fold, 'aria-expanded', String(!folded));
    setAttr(fold, 'aria-label', label);
    setAttr(fold, 'title', `${label} (${isMac ? 'Cmd' : 'Ctrl'} B)`);
  };
  const flip = () => {
    const folded = root.dataset.nav !== 'folded';
    root.setAttribute('data-side-moving', '');
    window.clearTimeout(settle);
    settle = window.setTimeout(() => root.removeAttribute('data-side-moving'), 400);
    if (folded) root.dataset.nav = 'folded';
    else delete root.dataset.nav;
    try {
      if (folded) localStorage.setItem(FOLD_KEY, 'folded');
      else localStorage.removeItem(FOLD_KEY);
    } catch {
      paint();
      return;
    }
    paint();
  };
  fold?.addEventListener('click', flip);
  side?.addEventListener('transitionend', (e) => {
    if (e.target === side && e.propertyName === 'inline-size') root.removeAttribute('data-side-moving');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() === 'b' && (isMac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && !drawerQuery.matches) {
      if ((e.target as Element).closest('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      flip();
    }
  });
  new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ['data-nav'] });
  paint();
}

let lent = false;
export function lendSidebar(on: boolean): void {
  if (on === lent || (on && (root.dataset.nav === 'folded' || drawerQuery.matches))) return;
  lent = on;
  if (on) {
    root.dataset.nav = 'folded';
    return;
  }
  let kept = false;
  try {
    kept = localStorage.getItem(FOLD_KEY) === 'folded';
  } catch {
    kept = false;
  }
  if (!kept) delete root.dataset.nav;
}

function setupSearch(): void {
  const input = document.getElementById('fb-search-input') as HTMLInputElement | null;
  const box = document.getElementById('fb-search');
  const toggle = document.getElementById('fb-search-toggle');
  if (!input || !box) return;
  setText(document.getElementById('fb-search-kbd'), isMac ? '\u2318K' : 'Ctrl K');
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
  const closeMobile = () => {
    if (!root.hasAttribute('data-search-open')) return;
    root.removeAttribute('data-search-open');
    setAttr(toggle, 'aria-expanded', 'false');
  };
  const focusSearch = () => {
    if (drawerQuery.matches && !root.hasAttribute('data-search-open')) {
      root.setAttribute('data-search-open', '');
      setAttr(toggle, 'aria-expanded', 'true');
    }
    input.focus();
    input.select();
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
      items.push({ key: `p-${p.id}`, el: () => h('a', { class: 'menu-item', href: `/compare/${p.id}`, 'data-product': p.id }, hasAppIcon(p.id) ? appIcon(p.id, p.name, 16, { eager: true }) : h('i', { class: 'chip-dot', 'aria-hidden': 'true' }), h('span', { text: p.name }), h('span', { class: 'fine', text: typeof p.official?.pct === 'number' ? `${p.official.pct}%` : 'untested' })) });
    }
    if (found.rows.length) items.push({ key: 'g-rows', el: () => h('div', { class: 'search-group', text: 'Capabilities' }) });
    for (const r of found.rows) {
      const own = r.row.grades?.[r.product];
      items.push({ key: `r-${r.row.id}`, el: () => h('a', { class: 'menu-item', href: `/compare/${r.product}?row=${encodeURIComponent(r.row.id)}` }, hasAppIcon(r.product) ? appIcon(r.product, r.product, 16, { eager: true }) : icon('compare', 's'), h('span', { text: r.row.feature }), own ? gradePill(own.grade, own.starred) : h('span')) });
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
        closeMobile();
      }
    } else if (e.key === 'Escape') {
      close();
      input.blur();
      closeMobile();
    }
  });
  content.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a[href]')) {
      close();
      input.value = '';
      closeMobile();
    }
  });
  document.addEventListener('keydown', (e) => {
    const inField = Boolean((e.target as Element).closest('input, textarea, select, [contenteditable]'));
    if (e.key === '/' && !inField) {
      e.preventDefault();
      focusSearch();
    } else if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      focusSearch();
    }
  });
  toggle?.addEventListener('click', () => {
    const on = !root.hasAttribute('data-search-open');
    if (on) root.setAttribute('data-search-open', '');
    else root.removeAttribute('data-search-open');
    setAttr(toggle, 'aria-expanded', String(on));
    if (on) input.focus();
  });
}

function appParts(name: string): [string, string] {
  return /^Form[A-Z0-9]/.test(name) ? ['Form', name.slice(4)] : [name, ''];
}

function pctLabel(v: number | null): string {
  return v === null ? 'n/a' : `${Math.round(v)}%`;
}

function paintApp(a: HTMLElement, item: BoardItemDTO): void {
  const [head, tail] = appParts(item.name);
  setAppIcon(a.querySelector('.fb-sideapp-ico'), item.product, item.name);
  setText(a.querySelector('.fb-sideapp-head'), head);
  setText(a.querySelector('.fb-sideapp-tail'), tail);
  setText(a.querySelector('.fb-sideapp-pct'), pctLabel(item.parity));
  const fill = a.querySelector<HTMLElement>('.fb-sideapp-fill');
  fill?.style.setProperty('--fb-sideapp-p', String(Math.max(0, Math.min(100, item.parity ?? 0)) / 100));
  const thin = item.unranked === 'coverage' ? `, not ranked, graded on ${item.n ?? 0} of ${item.total ?? 0} rows` : '';
  setAttr(a, 'title', item.parity === null ? `${item.name}, not graded yet` : `${item.name}, ${item.parity.toFixed(1)}% parity${thin}${item.starred && item.read !== null && item.read !== undefined ? `, ${item.read.toFixed(1)}% with three sources for every grade` : ''}`);
  setAttr(a, 'aria-label', item.parity === null ? `${item.name}, not graded yet` : `${item.name}, ${Math.round(item.parity)} percent parity${thin}`);
}

function setupApps(): void {
  const list = document.getElementById('fb-sideapps');
  if (!list) return;
  const mark = () => {
    const m = /^\/compare\/([^/]+)\/?$/.exec(stripBase(location.pathname));
    const id = m ? decodeURIComponent(m[1]) : '';
    list.querySelectorAll<HTMLAnchorElement>('a.fb-sideapp').forEach((a) => setAttr(a, 'aria-current', a.dataset.product === id ? 'page' : null));
  };
  const fill = (items: BoardItemDTO[]) => {
    keyed(list, items, {
      key: (i) => i.product,
      create: (i) => {
        const a = h('a', { class: 'fb-sideapp', href: `/compare/${encodeURIComponent(i.product)}`, 'data-product': i.product },
          appIcon(i.product, i.name, 20, { cls: 'fb-sideapp-ico', eager: true }),
          h('span', { class: 'fb-sideapp-name', 'aria-hidden': 'true' }, h('span', { class: 'fb-sideapp-head' }), h('span', { class: 'fb-sideapp-tail' })),
          h('span', { class: 'fb-sideapp-pct', 'aria-hidden': 'true' }),
          h('span', { class: 'fb-sideapp-bar', 'aria-hidden': 'true' }, h('i', { class: 'fb-sideapp-fill' })));
        paintApp(a, i);
        return h('li', null, a);
      },
      update: (li, i) => {
        const a = li.querySelector<HTMLElement>('a.fb-sideapp');
        if (a) paintApp(a, i);
      },
    });
    list.removeAttribute('aria-busy');
    mark();
  };
  let have = false;
  const load = () => {
    if (have) return;
    loadOverview()
      .then((o) => {
        have = true;
        fill(o.board);
      })
      .catch(() => undefined);
  };
  onOverview((o) => {
    have = true;
    fill(o.board);
  });
  void ready.then(load);
  onMe(load);
  onRoute(mark);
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
  setupFold();
  setupSearch();
  setupApps();
  mountSlots();
}
