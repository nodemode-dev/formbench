import { withBase } from '../../app/base';
import { h, setAttr, setText, toggle } from '../dom';
import { openPopover, type PopoverHandle } from '../overlay';
import { glyph } from './glyphs';
import './dashkit.css';

export { glyph } from './glyphs';

export interface DashTab {
  id: string;
  label: string;
  icon?: string;
  href?: string;
}

export interface MenuItem {
  label: string;
  icon?: string;
  onClick: () => void;
}

export interface DateOption {
  id: string;
  label: string;
}

export interface ToolbarOpts {
  filter?: boolean | ((anchor: HTMLElement) => void);
  dateRange?: boolean | { options?: DateOption[]; value?: string; onChange?: (id: string) => void };
  search?: boolean | { placeholder?: string; onInput?: (q: string) => void };
  more?: boolean | MenuItem[];
  primary?: { label: string; onClick: () => void; menu?: MenuItem[] };
}

export interface PageHeaderOpts {
  title: string;
  subtitle?: string;
  tabs: DashTab[];
  active: string;
  toolbar?: ToolbarOpts;
  onTab?: (id: string) => void;
}

export interface PageHeader {
  el: HTMLElement;
  setActive: (id: string) => void;
  setTitle: (title: string) => void;
  setSubtitle: (text: string) => void;
  setDateRange: (id: string) => void;
  search: HTMLInputElement | null;
}

export const DATE_RANGES: DateOption[] = [
  { id: '7d', label: 'Past 7 days' },
  { id: '30d', label: 'Past 30 days' },
  { id: '90d', label: 'Past 90 days' },
  { id: 'release', label: 'Since last release' },
  { id: 'all', label: 'All time' },
];

function menu(items: MenuItem[], close: () => void): HTMLElement {
  return h('div', { class: 'menu', role: 'menu' }, items.map((item) =>
    h('button', {
      type: 'button',
      class: 'menu-item',
      role: 'menuitem',
      onclick: () => {
        close();
        item.onClick();
      },
    }, item.icon ? glyph(item.icon) : h('span'), h('span', { text: item.label }), h('span'))));
}

function popMenu(anchor: HTMLElement, items: MenuItem[]): void {
  let handle: PopoverHandle | null = null;
  const close = () => handle?.close();
  handle = openPopover(anchor, menu(items, close), { align: 'end', width: '15rem' });
}

function toolButton(iconName: string, label: string, onClick: (btn: HTMLButtonElement) => void): HTMLButtonElement {
  const btn: HTMLButtonElement = h('button', { type: 'button', class: 'dk-tool', 'aria-label': label, title: label },
    glyph(iconName), h('span', { class: 'dk-tool-label', text: label }));
  btn.addEventListener('click', () => onClick(btn));
  return btn;
}

function tabEl(tab: DashTab, active: boolean, onTab?: (id: string) => void): HTMLElement {
  const inner = [tab.icon ? glyph(tab.icon) : null, h('span', { text: tab.label })];
  if (tab.href) {
    return h('a', { class: 'dk-tab', href: withBase(tab.href), 'data-tab': tab.id, 'aria-current': active ? 'page' : null }, inner);
  }
  return h('button', {
    type: 'button',
    class: 'dk-tab',
    role: 'tab',
    'data-tab': tab.id,
    'aria-selected': active ? 'true' : 'false',
    tabindex: active ? '0' : '-1',
    onclick: () => onTab?.(tab.id),
  }, inner);
}

function markTabs(strip: HTMLElement, id: string): void {
  strip.querySelectorAll<HTMLElement>('.dk-tab').forEach((el) => {
    const on = el.dataset.tab === id;
    if (el.tagName === 'A') setAttr(el, 'aria-current', on ? 'page' : null);
    else {
      setAttr(el, 'aria-selected', on ? 'true' : 'false');
      setAttr(el, 'tabindex', on ? '0' : '-1');
    }
  });
  const current = strip.querySelector<HTMLElement>(`.dk-tab[data-tab="${CSS.escape(id)}"]`);
  if (current && strip.scrollWidth > strip.clientWidth) {
    const left = current.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
    if (left < strip.scrollLeft || left + current.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: Math.max(0, left - 16), behavior: 'auto' });
    }
  }
}

function tabStrip(tabs: DashTab[], active: string, label: string, onTab?: (id: string) => void): HTMLElement {
  const links = tabs.some((t) => t.href);
  const strip = h(links ? 'nav' : 'div', { class: 'dk-tabs', 'aria-label': label, role: links ? null : 'tablist' },
    tabs.map((t) => tabEl(t, t.id === active, onTab)));
  let seen = 0;
  new ResizeObserver(() => {
    const w = strip.clientWidth;
    if (!w || w === seen) return;
    seen = w;
    const on = strip.querySelector<HTMLElement>('.dk-tab[aria-current="page"], .dk-tab[aria-selected="true"]');
    if (on?.dataset.tab) markTabs(strip, on.dataset.tab);
  }).observe(strip);
  if (!links) {
    strip.addEventListener('keydown', (ev) => {
      const e = ev as KeyboardEvent;
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const all = Array.from(strip.querySelectorAll<HTMLElement>('.dk-tab'));
      const at = all.indexOf(document.activeElement as HTMLElement);
      if (at < 0) return;
      e.preventDefault();
      const next = all[(at + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
      next.focus();
      onTab?.(next.dataset.tab ?? '');
    });
  }
  return strip;
}

function toolbar(opts: ToolbarOpts, header: { dateLabel: HTMLElement | null; search: HTMLInputElement | null; dateValue: string; dateOptions: DateOption[]; onDate?: (id: string) => void }): HTMLElement {
  const bar = h('div', { class: 'dk-toolbar' });
  if (opts.filter) {
    const fn = typeof opts.filter === 'function' ? opts.filter : null;
    const btn = toolButton('dk-filter', 'Filter', (b) => fn?.(b));
    if (!fn) btn.disabled = true;
    bar.appendChild(btn);
  }
  if (opts.dateRange) {
    const conf = typeof opts.dateRange === 'object' ? opts.dateRange : {};
    header.dateOptions = conf.options ?? DATE_RANGES;
    header.dateValue = conf.value ?? '';
    header.onDate = conf.onChange;
    const btn = toolButton('calendar', 'Date range', (b) => {
      popMenu(b, header.dateOptions.map((o) => ({
        label: o.label,
        icon: o.id === header.dateValue ? 'check' : undefined,
        onClick: () => {
          header.dateValue = o.id;
          setText(header.dateLabel, o.label);
          header.onDate?.(o.id);
        },
      })));
    });
    header.dateLabel = btn.querySelector('.dk-tool-label');
    const picked = header.dateOptions.find((o) => o.id === header.dateValue);
    if (picked) setText(header.dateLabel, picked.label);
    bar.appendChild(btn);
  }
  if (opts.search) {
    const conf = typeof opts.search === 'object' ? opts.search : {};
    const input = h('input', { type: 'search', class: 'dk-search-input', placeholder: conf.placeholder ?? 'Search', 'aria-label': conf.placeholder ?? 'Search' });
    const wrap = h('div', { class: 'dk-search' });
    const btn = toolButton('dk-search', 'Search', () => {
      toggle(wrap, 'is-open', true);
      input.focus();
    });
    input.addEventListener('input', () => conf.onInput?.(input.value.trim()));
    input.addEventListener('blur', () => {
      if (!input.value) toggle(wrap, 'is-open', false);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        input.value = '';
        conf.onInput?.('');
        input.blur();
        btn.focus();
      }
    });
    wrap.append(btn, input);
    header.search = input;
    bar.appendChild(wrap);
  }
  if (opts.more) {
    const items = Array.isArray(opts.more) ? opts.more : [];
    const btn = toolButton('dk-more', 'More', (b) => {
      if (items.length) popMenu(b, items);
    });
    btn.setAttribute('aria-haspopup', 'menu');
    if (!items.length) btn.disabled = true;
    bar.appendChild(btn);
  }
  if (opts.primary) {
    const p = opts.primary;
    const split = h('div', { class: 'dk-split', 'data-menu': p.menu?.length ? '' : null },
      h('button', { type: 'button', class: 'dk-split-main', onclick: () => p.onClick() }, glyph('dk-plus'), h('span', { text: p.label })));
    if (p.menu?.length) {
      const items = p.menu;
      const caret: HTMLButtonElement = h('button', { type: 'button', class: 'dk-split-caret', 'aria-label': `More ${p.label} options`, 'aria-haspopup': 'menu' }, glyph('caret'));
      caret.addEventListener('click', () => popMenu(caret, items));
      split.appendChild(caret);
    }
    bar.appendChild(split);
  }
  return bar;
}

export function pageHeader(root: HTMLElement, opts: PageHeaderOpts): PageHeader {
  const title = h('h1', { class: 'dk-title', text: opts.title });
  const subtitle = h('p', { class: 'dk-subtitle', text: opts.subtitle ?? '', hidden: !opts.subtitle });
  const strip = tabStrip(opts.tabs, opts.active, `${opts.title} views`, opts.onTab);
  const state = { dateLabel: null as HTMLElement | null, search: null as HTMLInputElement | null, dateValue: '', dateOptions: DATE_RANGES, onDate: undefined as ((id: string) => void) | undefined };
  const tools = opts.toolbar ? toolbar(opts.toolbar, state) : null;
  const el = h('header', { class: 'dk-head' }, h('div', { class: 'dk-titles' }, title, subtitle), h('div', { class: 'dk-bar' }, strip, tools));
  root.appendChild(el);
  return {
    el,
    setActive: (id) => markTabs(strip, id),
    setTitle: (text) => setText(title, text),
    setSubtitle: (text) => {
      setText(subtitle, text);
      if (subtitle.hidden === Boolean(text)) subtitle.hidden = !text;
    },
    setDateRange: (id) => {
      state.dateValue = id;
      const picked = state.dateOptions.find((o) => o.id === id);
      if (picked) setText(state.dateLabel, picked.label);
    },
    search: state.search,
  };
}

export interface KpiDelta {
  value: number;
  suffix: string;
}

export interface KpiOpts {
  label: string;
  value: number | string;
  caption: string;
  delta?: KpiDelta | null;
  spark?: number[];
}

export interface KpiCard {
  el: HTMLElement;
  spark: HTMLElement;
  update: (opts: Partial<KpiOpts>) => void;
}

const SVG = 'http://www.w3.org/2000/svg';

function sparkPaths(values: number[]): { line: string; area: string } {
  if (values.length < 2) return { line: '', area: '' };
  const max = Math.max(...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const step = 100 / (values.length - 1);
  const pts = values.map((v, i) => [i * step, 38 - ((v - min) / span) * 34]);
  let line = `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2;
    line += `C${mx.toFixed(2)} ${y0.toFixed(2)} ${mx.toFixed(2)} ${y1.toFixed(2)} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  }
  return { line, area: `${line}L100 40L0 40Z` };
}

function fmtValue(v: number | string): string {
  return typeof v === 'number' ? v.toLocaleString('en-US') : v;
}

function fmtDelta(d: KpiDelta): string {
  const n = Math.round(d.value * 10) / 10;
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toLocaleString('en-US')}${d.suffix.startsWith('%') ? '' : ' '}${d.suffix}`;
}

export function kpiCard(host: HTMLElement, opts: KpiOpts): KpiCard {
  let current: KpiOpts = { ...opts };
  const label = h('div', { class: 'dk-kpi-label' });
  const value = h('div', { class: 'dk-kpi-value' });
  const caption = h('div', { class: 'dk-kpi-caption' });
  const delta = h('div', { class: 'dk-kpi-delta' });
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 100 40');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const area = document.createElementNS(SVG, 'path');
  area.setAttribute('class', 'dk-spark-area');
  const line = document.createElementNS(SVG, 'path');
  line.setAttribute('class', 'dk-spark-line');
  svg.append(area, line);
  const spark = h('div', { class: 'dk-kpi-spark' });
  spark.appendChild(svg);
  const el = h('article', { class: 'dk-card dk-kpi' }, label, h('div', { class: 'dk-kpi-main' }, value, caption), delta, spark);
  host.appendChild(el);

  const paint = () => {
    setText(label, current.label);
    setText(value, fmtValue(current.value));
    setText(caption, current.caption);
    const d = current.delta;
    setAttr(el, 'data-layout', current.spark ? 'spark' : 'centre');
    if (d && Number.isFinite(d.value)) {
      setText(delta, fmtDelta(d));
      setAttr(delta, 'data-tone', d.value > 0 ? 'up' : d.value < 0 ? 'down' : 'flat');
      if (delta.hidden) delta.hidden = false;
    } else if (!delta.hidden) {
      delta.hidden = true;
    }
    const p = sparkPaths(current.spark ?? []);
    setAttr(area, 'd', p.area || null);
    setAttr(line, 'd', p.line || null);
    if (spark.hidden === Boolean(current.spark)) spark.hidden = !current.spark;
  };
  paint();
  return {
    el,
    spark,
    update(next) {
      current = { ...current, ...next };
      paint();
    },
  };
}

export function cardGrid(root: HTMLElement, opts: { columns: number }): HTMLElement {
  const grid = h('div', { class: 'dk-grid' });
  grid.style.setProperty('--dk-cols', String(Math.max(1, Math.round(opts.columns))));
  root.appendChild(grid);
  return grid;
}

export interface CardOpts {
  title: string;
  span?: number;
  height?: number;
  subtitle?: string;
}

export function card(grid: HTMLElement, opts: CardOpts): HTMLElement {
  const body = h('div', { class: 'dk-card-body' });
  if (opts.height) body.style.minBlockSize = `${opts.height}px`;
  const el = h('article', { class: 'dk-card', 'data-span': opts.span && opts.span > 1 ? String(opts.span) : null },
    h('header', { class: 'dk-card-head' },
      h('h3', { class: 'dk-card-title', text: opts.title }),
      opts.subtitle ? h('p', { class: 'dk-card-sub', text: opts.subtitle }) : null),
    body);
  grid.appendChild(el);
  return body;
}

export interface SectionOpts {
  title: string;
  subtitle?: string;
  tabs?: DashTab[];
  active?: string;
  onTab?: (id: string) => void;
  toolbar?: ToolbarOpts;
}

export interface SectionEl extends HTMLElement {
  setActive?: (id: string) => void;
}

export function section(root: HTMLElement, opts: SectionOpts): SectionEl {
  const body: SectionEl = h('div', { class: 'dk-section-body' });
  const strip = opts.tabs?.length ? tabStrip(opts.tabs, opts.active ?? opts.tabs[0].id, `${opts.title} views`, (id) => {
    markTabs(strip as HTMLElement, id);
    opts.onTab?.(id);
  }) : null;
  const state = { dateLabel: null as HTMLElement | null, search: null as HTMLInputElement | null, dateValue: '', dateOptions: DATE_RANGES, onDate: undefined as ((id: string) => void) | undefined };
  const tools = opts.toolbar ? toolbar(opts.toolbar, state) : null;
  const el = h('section', { class: 'dk-section' },
    h('header', { class: 'dk-section-head' },
      h('h2', { class: 'dk-section-title', text: opts.title }),
      opts.subtitle ? h('p', { class: 'dk-subtitle', text: opts.subtitle }) : null,
      strip || tools ? h('div', { class: 'dk-bar dk-bar-sub' }, strip ?? h('div', { class: 'dk-tabs' }), tools) : null),
    body);
  if (strip) body.setActive = (id) => markTabs(strip, id);
  root.appendChild(el);
  return body;
}

export interface LegendItem {
  key: string;
  label: string;
  color?: string;
}

export function legendChips(host: HTMLElement, opts: { items: LegendItem[] }): HTMLElement {
  const list = h('ul', { class: 'dk-legend', 'aria-label': 'Legend' }, opts.items.map((item, i) => {
    const sw = h('span', { class: 'dk-legend-sw', 'aria-hidden': 'true' });
    sw.style.background = item.color ?? `var(--fb-series-${(i % 10) + 1}, var(--fb-dash-primary))`;
    return h('li', { class: 'dk-legend-item', 'data-key': item.key }, sw, h('span', { text: item.label }));
  }));
  host.appendChild(list);
  return list;
}

export function skeleton(host: HTMLElement, height: number): HTMLElement {
  const el = h('div', { class: 'dk-skel', 'aria-hidden': 'true' });
  el.style.blockSize = `${height}px`;
  host.appendChild(el);
  return el;
}

export function emptyState(host: HTMLElement, opts: { title: string; body?: string; icon?: string; height?: number }): HTMLElement {
  const el = h('div', { class: 'dk-empty', role: 'status' },
    h('span', { class: 'dk-empty-ic' }, glyph(opts.icon ?? 'dk-bars', 'm')),
    h('p', { class: 'dk-empty-title', text: opts.title }),
    opts.body ? h('p', { class: 'dk-empty-body', text: opts.body }) : null);
  if (opts.height) el.style.minBlockSize = `${opts.height}px`;
  host.appendChild(el);
  return el;
}

export function dashPage(root: HTMLElement): HTMLElement {
  const page = h('div', { class: 'page page-wide dk-page' });
  root.appendChild(page);
  return page;
}
