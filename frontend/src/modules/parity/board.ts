import { registerView } from '../../app/registry';
import { setQuery } from '../../app/router';
import type { BoardItemDTO, OverviewDTO } from '../../engine/types';
import { delayedIndicator, h, keyed, setAttr, setText, show, toggle } from '../../ui/dom';
import { num, plural } from '../../ui/format';
import { noteRelease, releaseBadge } from './release';
import { freshText, loadOverview, onOverview, pctText, STATUS_LABEL } from './store';

type SortKey = 'name' | 'baseline' | 'parity' | 'rank' | 'reference' | 'beyond' | 'untested' | 'freshness' | 'status';

const COLUMNS: { key: SortKey; label: string; numeric: boolean; first: 'asc' | 'desc' }[] = [
  { key: 'name', label: 'Form app', numeric: false, first: 'asc' },
  { key: 'baseline', label: 'Measured against', numeric: false, first: 'asc' },
  { key: 'parity', label: 'Parity', numeric: true, first: 'desc' },
  { key: 'rank', label: 'Rank', numeric: true, first: 'asc' },
  { key: 'reference', label: 'Reference', numeric: true, first: 'desc' },
  { key: 'beyond', label: 'Beyond', numeric: true, first: 'desc' },
  { key: 'untested', label: 'Untested', numeric: true, first: 'desc' },
  { key: 'freshness', label: 'Tested', numeric: true, first: 'asc' },
  { key: 'status', label: 'Status', numeric: false, first: 'asc' },
];

const ROWS_KEY = 'formbench-board-rows';

function sortValue(b: BoardItemDTO, key: SortKey): number | string | null {
  switch (key) {
    case 'name': return b.name.toLowerCase();
    case 'baseline': return b.rivals_only ? '~' : (b.baseline?.name ?? '').toLowerCase();
    case 'parity': return b.parity;
    case 'rank': return b.rank;
    case 'reference': return b.reference;
    case 'beyond': return b.beyond;
    case 'untested': return b.untested;
    case 'freshness': return b.freshness_days;
    case 'status': return b.status;
  }
}

function sorted(items: BoardItemDTO[], key: SortKey, dir: 'asc' | 'desc'): BoardItemDTO[] {
  const sign = dir === 'asc' ? 1 : -1;
  return items.slice().sort((a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va === null && vb === null) return a.name.localeCompare(b.name);
    if (va === null) return 1;
    if (vb === null) return -1;
    if (va < vb) return -sign;
    if (va > vb) return sign;
    return a.name.localeCompare(b.name);
  });
}

function boardRow(b: BoardItemDTO): HTMLElement {
  const name = h('a', { class: 'fb-bd-name', href: `/compare/${b.product}`, 'data-fb-prefetch': b.product });
  const wave = h('small', { class: 'fb-bd-wave' });
  const base = h('span', { class: 'fb-bd-base' });
  const bar = h('i');
  const parity = h('span', { class: 'fb-bd-num' });
  const rank = h('span', { class: 'fb-bd-num' });
  const reference = h('span', { class: 'fb-bd-num' });
  const beyond = h('span', { class: 'fb-bd-num' });
  const untested = h('span', { class: 'fb-bd-num' });
  const fresh = h('span', { class: 'fb-fresh' });
  const status = h('span', { class: 'pill fb-status' });
  return h('tr', { class: 'fb-bd-row' },
    h('th', { scope: 'row', class: 'fb-bd-app' }, name, wave),
    h('td', null, base),
    h('td', { class: 'fb-bd-parity' }, parity, h('span', { class: 'fb-bd-bar', 'aria-hidden': 'true' }, bar)),
    h('td', null, rank),
    h('td', null, reference),
    h('td', null, beyond),
    h('td', null, untested),
    h('td', null, fresh),
    h('td', null, status));
}

function updateRow(tr: HTMLElement, b: BoardItemDTO): void {
  const name = tr.querySelector('.fb-bd-name');
  setText(name, b.name);
  setText(tr.querySelector('.fb-bd-wave'), b.wave || '');
  const base = tr.querySelector('.fb-bd-base');
  setText(base, b.rivals_only ? 'Rivals only' : b.baseline?.name ?? 'No baseline');
  toggle(base, 'fb-muted', b.rivals_only || !b.baseline);
  const cells = tr.querySelectorAll<HTMLElement>('.fb-bd-num');
  setText(cells[0], pctText(b.parity));
  setText(cells[1], b.rank !== null && b.of !== null ? `${b.rank} of ${b.of}` : 'n/a');
  setText(cells[2], b.reference === null ? '' : pctText(b.reference));
  setText(cells[3], num(b.beyond));
  setText(cells[4], b.untested ? num(b.untested) : '0');
  toggle(cells[4], 'fb-warn', b.untested > 0);
  const bar = tr.querySelector<HTMLElement>('.fb-bd-bar i');
  const width = `${Math.max(0, Math.min(100, b.parity ?? 0)).toFixed(1)}%`;
  if (bar && bar.style.inlineSize !== width) bar.style.inlineSize = width;
  const fresh = tr.querySelector('.fb-fresh');
  const d = b.freshness_days;
  setText(fresh, `${d === null ? 'No date' : d === 0 ? 'Today' : d === 1 ? '1 day' : `${d} days`}${b.stale ? ' · stale' : ''}`);
  setAttr(fresh, 'title', freshText(d, b.stale));
  setAttr(fresh, 'data-stale', b.stale ? '' : null);
  const status = tr.querySelector('.fb-status');
  setText(status, STATUS_LABEL[b.status] ?? b.status);
  setAttr(status, 'data-status', b.status);
}

function mountBoard(root: HTMLElement): { load: () => void } {
  let reserve = 47;
  try {
    reserve = Number(localStorage.getItem(ROWS_KEY)) || 47;
  } catch {
    reserve = 47;
  }
  const summary = h('p', { class: 'fb-bd-summary', text: '\u00a0' });
  const head = h('header', { class: 'page-head fb-bd-head' },
    h('p', { class: 'eyebrow', text: 'Browse' }),
    h('h1', { class: 'page-title', text: 'Parity board' }),
    h('p', { class: 'lede', text: 'Every Form app, graded row by row against the paid product it replaces and ranked among the open rivals in its lane. Sort by any column; open an app for every grade, its evidence and sources.' }),
    h('div', { class: 'fb-bd-meta' }, summary, releaseBadge()));

  let sortKey: SortKey = 'parity';
  let sortDir: 'asc' | 'desc' = 'desc';
  const q = new URLSearchParams(location.search);
  const qs = q.get('sort') as SortKey | null;
  if (qs && COLUMNS.some((c) => c.key === qs)) {
    sortKey = qs;
    sortDir = q.get('dir') === 'asc' ? 'asc' : q.get('dir') === 'desc' ? 'desc' : COLUMNS.find((c) => c.key === qs)!.first;
  }

  const headCells = COLUMNS.map((c) => {
    const btn = h('button', { class: 'fb-bd-sort', type: 'button', 'data-sort': c.key }, c.label, h('i', { class: 'fb-bd-arrow', 'aria-hidden': 'true' }));
    const th = h('th', { scope: 'col', class: c.numeric ? 'fb-num-col' : '' }, btn);
    btn.addEventListener('click', () => {
      if (sortKey === c.key) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      else {
        sortKey = c.key;
        sortDir = c.first;
      }
      setQuery({ sort: sortKey, dir: sortDir });
      arrange();
    });
    return th;
  });
  const tbody = h('tbody');
  const table = h('table', { class: 'fb-bd-table' }, h('thead', null, h('tr', null, ...headCells)), tbody);
  const wait = h('div', { class: 'fb-wait', role: 'status', hidden: true }, h('span', { class: 'fb-wait-bar', 'aria-hidden': 'true' }), h('span', { text: 'Loading the board' }));
  const failed = h('p', { class: 'fb-fail', hidden: true, text: 'The board could not be loaded. It will try again when the engine answers.' });
  const wrap = h('div', { class: 'fb-bd-wrap', style: `--fb-rows: ${reserve}` }, table, wait, failed);
  root.appendChild(h('div', { class: 'page page-wide fb-board' }, head, h('section', { class: 'section fb-bd-section', 'aria-label': 'Every Form app' }, wrap)));

  let items: BoardItemDTO[] = [];

  function arrange(): void {
    headCells.forEach((th, i) => setAttr(th, 'aria-sort', COLUMNS[i].key === sortKey ? (sortDir === 'asc' ? 'ascending' : 'descending') : null));
    keyed(tbody, sorted(items, sortKey, sortDir), {
      key: (b) => b.product,
      create: (b) => {
        const tr = boardRow(b);
        updateRow(tr, b);
        return tr;
      },
      update: updateRow,
    });
  }

  function apply(o: OverviewDTO): void {
    items = o.board;
    const stale = items.filter((b) => b.stale).length;
    const rows = items.reduce((n, b) => n + b.rows, 0);
    setText(summary, `${plural(items.length, 'Form app')} · ${plural(rows, 'row')} · ${num(stale)} with a stale lane`);
    arrange();
    try {
      localStorage.setItem(ROWS_KEY, String(items.length));
    } catch {
      return;
    }
  }

  onOverview(apply);
  let first = true;
  return {
    load() {
      const done = first ? delayedIndicator(() => show(wait, true), () => show(wait, false)) : () => undefined;
      first = false;
      loadOverview()
        .then((o) => {
          show(failed, false);
          noteRelease(o.release);
          apply(o);
        })
        .catch(() => show(failed, items.length === 0))
        .finally(done);
    },
  };
}

export function registerBoard(): void {
  let board: { load: () => void } | null = null;
  registerView({
    id: 'overview',
    path: '/board',
    nav: 'overview',
    title: () => 'Parity board',
    mount: (root) => {
      board = mountBoard(root);
    },
    enter: () => board?.load(),
  });
}
