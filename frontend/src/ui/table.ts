import './table.css';
import { h, keyed, setAttr, setText, show, toggle } from './dom';
import { icon } from './icons';

export type SortDir = 'asc' | 'desc';

export interface TableColumn<T> {
  key: string;
  label: string;
  icon?: string;
  numeric?: boolean;
  width?: string;
  rowHead?: boolean;
  sort?: (row: T) => number | string | null;
  first?: SortDir;
  hideable?: boolean;
  hidden?: boolean;
  create: () => Node | Node[];
  update: (cell: HTMLTableCellElement, row: T) => void;
}

export interface DataTableOptions<T> {
  id: string;
  label: string;
  columns: TableColumn<T>[];
  key: (row: T) => string;
  sortKey?: string;
  sortDir?: SortDir;
  external?: boolean;
  onSort?: (key: string, dir: SortDir) => void;
  rowAttrs?: (tr: HTMLTableRowElement, row: T) => void;
  reserveRows?: number;
  empty?: string;
}

export interface DataTable<T> {
  el: HTMLElement;
  table: HTMLTableElement;
  setRows: (rows: T[]) => void;
  setSort: (key: string, dir: SortDir) => void;
  sortState: () => { key: string; dir: SortDir };
  setFilter: (fn: ((row: T) => boolean) | null) => void;
  setHidden: (keys: string[]) => void;
  hiddenKeys: () => string[];
  ordered: () => T[];
  visible: () => T[];
  onChange: (fn: () => void) => void;
  columnPicker: () => HTMLElement;
  sortMenu: () => HTMLElement;
}

export function compareValues(va: number | string | null, vb: number | string | null): number {
  if (va === null && vb === null) return 0;
  if (va === null) return 1;
  if (vb === null) return -1;
  if (va < vb) return -1;
  if (va > vb) return 1;
  return 0;
}

export function sortRows<T>(rows: T[], value: (r: T) => number | string | null, dir: SortDir, tie: (r: T) => string): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return rows.slice().sort((a, b) => {
    const va = value(a);
    const vb = value(b);
    const n = va === null || vb === null ? compareValues(va, vb) : compareValues(va, vb) * sign;
    return n || tie(a).localeCompare(tie(b));
  });
}

let openPop: { pop: HTMLElement; btn: HTMLElement } | null = null;
let popBound = false;

function closePop(): void {
  if (!openPop) return;
  show(openPop.pop, false);
  setAttr(openPop.btn, 'aria-expanded', 'false');
  openPop = null;
}

function bindPops(): void {
  if (popBound) return;
  popBound = true;
  document.addEventListener('pointerdown', (e) => {
    if (!openPop) return;
    const t = e.target as Node;
    if (openPop.pop.contains(t) || openPop.btn.contains(t)) return;
    closePop();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !openPop) return;
    const btn = openPop.btn;
    closePop();
    btn.focus();
  });
}

export function toolButton(name: string, label: string, opts: { primary?: boolean; disabled?: boolean; iconOnly?: boolean } = {}): HTMLButtonElement {
  return h('button', { type: 'button', class: `fb-tb-btn${opts.primary ? ' fb-tb-primary' : ''}`, disabled: opts.disabled, 'aria-label': opts.iconOnly ? label : null },
    icon(name, 's'), opts.iconOnly ? null : h('span', { class: 'fb-tb-label', text: label }), h('span', { class: 'fb-tb-count', hidden: true }));
}

export function setButtonCount(btn: HTMLElement, n: number): void {
  const c = btn.querySelector<HTMLElement>('.fb-tb-count');
  setText(c, n ? String(n) : '');
  show(c, n > 0);
  toggle(btn, 'fb-tb-on', n > 0);
}

export function popover(btn: HTMLElement, body: HTMLElement, label: string, align: 'start' | 'end' = 'end'): HTMLElement {
  bindPops();
  const pop = h('div', { class: 'fb-pop', role: 'dialog', 'aria-label': label, hidden: true, 'data-align': align }, body);
  setAttr(btn, 'aria-haspopup', 'dialog');
  setAttr(btn, 'aria-expanded', 'false');
  btn.addEventListener('click', () => {
    if (openPop?.pop === pop) {
      closePop();
      return;
    }
    closePop();
    show(pop, true);
    setAttr(btn, 'aria-expanded', 'true');
    openPop = { pop, btn };
    pop.querySelector<HTMLElement>('input, button, a')?.focus();
  });
  return h('div', { class: 'fb-pop-anchor' }, btn, pop);
}

export interface ViewTab {
  id: string;
  label: string;
  icon?: string;
  href?: string;
}

export function viewTabs(tabs: ViewTab[], active: string, onChange: (id: string) => void, label = 'Views'): { el: HTMLElement; set: (id: string) => void } {
  const el = h('div', { class: 'fb-vtabs', role: 'tablist', 'aria-label': label });
  const items = tabs.map((t) => {
    const inner = [t.icon ? icon(t.icon, 's') : null, h('span', { text: t.label })];
    const node = t.href
      ? h('a', { class: 'fb-vtab', href: t.href, 'data-tab': t.id, 'aria-current': t.id === active ? 'page' : null }, ...inner)
      : h('button', { class: 'fb-vtab', type: 'button', role: 'tab', 'data-tab': t.id, 'aria-selected': String(t.id === active) }, ...inner);
    if (!t.href) node.addEventListener('click', () => {
      set(t.id);
      onChange(t.id);
    });
    el.appendChild(node);
    return node;
  });
  const set = (id: string) => {
    for (const n of items) if (n.getAttribute('role') === 'tab') setAttr(n, 'aria-selected', String(n.dataset.tab === id));
  };
  return { el, set };
}

export function searchField(placeholder: string, onInput: (q: string) => void, value = ''): { el: HTMLElement; input: HTMLInputElement } {
  const input = h('input', { type: 'search', class: 'fb-tb-search-input', placeholder, 'aria-label': placeholder, value, autocomplete: 'off', spellcheck: 'false' });
  let timer = 0;
  input.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => onInput(input.value.trim().toLowerCase()), 90);
  });
  return { el: h('label', { class: 'fb-tb-search' }, icon('search', 's'), input), input };
}

export function checkGroup(title: string, options: { value: string; label: string }[], selected: Set<string>, onChange: () => void): HTMLElement {
  const box = h('fieldset', { class: 'fb-pop-group' }, h('legend', { class: 'fb-pop-title', text: title }));
  for (const o of options) {
    const input = h('input', { type: 'checkbox', class: 'check', checked: selected.has(o.value), value: o.value });
    input.addEventListener('change', () => {
      if (input.checked) selected.add(o.value);
      else selected.delete(o.value);
      onChange();
    });
    box.appendChild(h('label', { class: 'fb-pop-row' }, input, h('span', { text: o.label })));
  }
  return box;
}

export function chip(text = '', tone?: string): HTMLElement {
  return h('span', { class: 'fb-chip', 'data-tone': tone ?? null, text });
}

export function setChip(el: Element | null | undefined, text: string, tone: string | null): void {
  setText(el, text);
  setAttr(el, 'data-tone', tone);
}

export function dataTable<T>(o: DataTableOptions<T>): DataTable<T> {
  const storeKey = `formbench-cols-${o.id}`;
  let hidden = new Set(o.columns.filter((c) => c.hidden).map((c) => c.key));
  try {
    const saved = localStorage.getItem(storeKey);
    if (saved) hidden = new Set((JSON.parse(saved) as string[]).filter((k) => o.columns.some((c) => c.key === k && c.hideable !== false)));
  } catch {
    hidden = new Set(hidden);
  }
  let sortKey = o.sortKey ?? '';
  let sortDir: SortDir = o.sortDir ?? 'asc';
  let rows: T[] = [];
  let order: T[] = [];
  let filter: ((row: T) => boolean) | null = null;
  const listeners: (() => void)[] = [];
  const rowEls = new Map<string, HTMLElement>();

  const cols = h('colgroup', null, ...o.columns.map((c) => h('col', { 'data-col': c.key, style: c.width ? `inline-size: ${c.width}` : null })));
  const heads = o.columns.map((c) => {
    const inner = [c.icon ? icon(c.icon, 's', 'fb-th-icon') : null, h('span', { class: 'fb-th-label', text: c.label }), c.sort ? h('i', { class: 'fb-th-arrow', 'aria-hidden': 'true' }) : null];
    const btn = c.sort ? h('button', { type: 'button', class: 'fb-th-btn' }, ...inner) : h('span', { class: 'fb-th-btn fb-th-static' }, ...inner);
    const th = h('th', { scope: 'col', class: c.numeric ? 'fb-num' : null, 'data-col': c.key }, btn);
    if (c.sort) btn.addEventListener('click', () => {
      const dir: SortDir = sortKey === c.key ? (sortDir === 'asc' ? 'desc' : 'asc') : c.first ?? 'asc';
      if (!o.external) setSort(c.key, dir);
      o.onSort?.(c.key, dir);
    });
    return th;
  });
  const tbody = h('tbody');
  const empty = h('tr', { class: 'fb-tbl-empty', hidden: true }, h('td', { colspan: String(o.columns.length), text: o.empty ?? 'No rows match.' }));
  const table = h('table', { class: 'fb-tbl', 'aria-label': o.label }, cols, h('thead', null, h('tr', null, ...heads)), tbody, h('tbody', { class: 'fb-tbl-foot' }, empty));
  const el = h('div', { class: 'fb-tbl-wrap', style: o.reserveRows ? `--fb-tbl-reserve: ${o.reserveRows}` : null }, table);
  if (o.reserveRows) el.classList.add('fb-tbl-reserving');
  const fit = () => {
    const need = parseFloat(getComputedStyle(table).minInlineSize) || 0;
    toggle(el, 'fb-tbl-fits', el.offsetWidth >= need);
  };
  new ResizeObserver(fit).observe(el);

  function createRow(): HTMLElement {
    const tr = h('tr', { class: 'fb-tbl-row' });
    for (const c of o.columns) {
      const cell = h(c.rowHead ? 'th' : 'td', { 'data-col': c.key, class: c.numeric ? 'fb-num' : null, scope: c.rowHead ? 'row' : null });
      const made = c.create();
      for (const n of Array.isArray(made) ? made : [made]) cell.appendChild(n);
      if (hidden.has(c.key)) cell.hidden = true;
      tr.appendChild(cell);
    }
    return tr;
  }

  function patchRow(tr: HTMLElement, row: T): void {
    const cells = tr.children;
    o.columns.forEach((c, i) => c.update(cells[i] as HTMLTableCellElement, row));
    o.rowAttrs?.(tr as HTMLTableRowElement, row);
  }

  function applyFilter(): void {
    let shown = 0;
    for (const r of order) {
      const on = !filter || filter(r);
      if (on) shown += 1;
      show(rowEls.get(o.key(r)), on);
    }
    show(empty, rows.length > 0 && shown === 0);
    listeners.forEach((fn) => fn());
  }

  function arrange(): void {
    heads.forEach((th, i) => setAttr(th, 'aria-sort', o.columns[i].key === sortKey && o.columns[i].sort ? (sortDir === 'asc' ? 'ascending' : 'descending') : null));
    const col = o.columns.find((c) => c.key === sortKey);
    order = !o.external && col?.sort ? sortRows(rows, col.sort, sortDir, o.key) : rows.slice();
    keyed(tbody, order, {
      key: o.key,
      create: (r) => {
        const tr = createRow();
        patchRow(tr, r);
        rowEls.set(o.key(r), tr);
        return tr;
      },
      update: patchRow,
    });
    for (const [k, tr] of rowEls) if (tr.parentNode !== tbody) rowEls.delete(k);
    applyFilter();
  }

  function setSort(key: string, dir: SortDir): void {
    sortKey = key;
    sortDir = dir;
    arrange();
  }

  function applyHidden(): void {
    for (const c of o.columns) {
      const off = hidden.has(c.key);
      table.querySelectorAll<HTMLElement>(`[data-col="${c.key}"]`).forEach((n) => show(n, !off));
    }
  }

  function setHidden(keys: string[]): void {
    hidden = new Set(keys);
    applyHidden();
    try {
      localStorage.setItem(storeKey, JSON.stringify(Array.from(hidden)));
    } catch {
      return;
    }
  }

  applyHidden();

  return {
    el,
    table,
    setRows(next) {
      rows = next;
      arrange();
      el.classList.remove('fb-tbl-reserving');
    },
    setSort,
    sortState: () => ({ key: sortKey, dir: sortDir }),
    setFilter(fn) {
      filter = fn;
      applyFilter();
    },
    setHidden,
    hiddenKeys: () => Array.from(hidden),
    ordered: () => order,
    visible: () => order.filter((r) => !filter || filter(r)),
    onChange: (fn) => {
      listeners.push(fn);
    },
    columnPicker() {
      const btn = toolButton('eye', 'Columns');
      const list = h('fieldset', { class: 'fb-pop-group' }, h('legend', { class: 'fb-pop-title', text: 'Shown columns' }));
      for (const c of o.columns) {
        if (c.hideable === false) continue;
        const input = h('input', { type: 'checkbox', class: 'check', checked: !hidden.has(c.key) });
        input.addEventListener('change', () => {
          const next = new Set(hidden);
          if (input.checked) next.delete(c.key);
          else next.add(c.key);
          setHidden(Array.from(next));
          setButtonCount(btn, hidden.size);
        });
        list.appendChild(h('label', { class: 'fb-pop-row' }, input, h('span', { text: c.label })));
      }
      setButtonCount(btn, hidden.size);
      return popover(btn, list, 'Shown columns');
    },
    sortMenu() {
      const btn = toolButton('sort', 'Sort');
      const name = `fb-sort-${o.id}`;
      const radios: HTMLInputElement[] = [];
      const box = h('fieldset', { class: 'fb-pop-group' }, h('legend', { class: 'fb-pop-title', text: 'Sort by' }));
      const pick = (key: string, dir: SortDir) => {
        if (!o.external) setSort(key, dir);
        o.onSort?.(key, dir);
        syncDir();
      };
      for (const c of o.columns) {
        if (!c.sort) continue;
        const r = h('input', { type: 'radio', class: 'check', name, value: c.key, checked: c.key === sortKey });
        r.addEventListener('change', () => {
          if (r.checked) pick(c.key, c.first ?? 'asc');
        });
        radios.push(r);
        box.appendChild(h('label', { class: 'fb-pop-row' }, r, h('span', { text: c.label })));
      }
      const asc = h('button', { type: 'button', class: 'fb-pop-dir', 'data-dir': 'asc', text: 'Ascending' });
      const desc = h('button', { type: 'button', class: 'fb-pop-dir', 'data-dir': 'desc', text: 'Descending' });
      const syncDir = () => {
        setAttr(asc, 'aria-pressed', String(sortDir === 'asc'));
        setAttr(desc, 'aria-pressed', String(sortDir === 'desc'));
        for (const r of radios) if (r.checked !== (r.value === sortKey)) r.checked = r.value === sortKey;
      };
      for (const b of [asc, desc]) b.addEventListener('click', () => pick(sortKey, b.dataset.dir as SortDir));
      listeners.push(syncDir);
      syncDir();
      return popover(btn, h('div', { class: 'fb-pop-stack' }, box, h('div', { class: 'fb-pop-dirs' }, asc, desc)), 'Sort');
    },
  };
}
