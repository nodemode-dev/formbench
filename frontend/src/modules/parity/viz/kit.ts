import './viz.css';
import { h, setAttr, setText, show } from '../../../ui/dom';
import { icon } from '../../../ui/icons';
import { popover, toolButton, viewTabs, type ViewTab } from '../../../ui/table';
import { sparkArea, type Chart, type SparkOpts } from './charts';

export interface HeaderToolbar {
  filter?: HTMLElement;
  dateRange?: HTMLElement;
  search?: HTMLElement;
  more?: HTMLElement;
  primary?: { label: string; onClick?: () => void; href?: string; menu?: HTMLElement };
}

export interface HeaderOpts {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  meta?: HTMLElement;
  tabs: ViewTab[];
  active: string;
  onTab?: (id: string) => void;
  toolbar?: HeaderToolbar;
}

export function pageHeader(root: HTMLElement, o: HeaderOpts): { el: HTMLElement; tabs: { el: HTMLElement; set: (id: string) => void } } {
  const tabs = viewTabs(o.tabs, o.active, (id) => o.onTab?.(id), 'Dashboard views');
  const tools = h('div', { class: 'fb-tools' });
  const t = o.toolbar;
  if (t) {
    for (const n of [t.filter, t.dateRange, t.search, t.more]) if (n) tools.appendChild(n);
    if (t.primary) {
      const main = t.primary.href
        ? h('a', { class: 'fb-tb-btn fb-tb-primary', href: t.primary.href }, icon('plus', 's'), h('span', { text: t.primary.label }))
        : h('button', { type: 'button', class: 'fb-tb-btn fb-tb-primary' }, icon('plus', 's'), h('span', { text: t.primary.label }));
      if (t.primary.onClick) main.addEventListener('click', t.primary.onClick);
      const split = h('div', { class: 'fb-split' }, main);
      if (t.primary.menu) split.appendChild(popover(toolButton('down', 'More ways to add', { primary: true, iconOnly: true }), t.primary.menu, 'Add'));
      tools.appendChild(split);
    }
  }
  const el = h('header', { class: 'fb-dbhead fb-kit-head' },
    o.eyebrow ? h('p', { class: 'eyebrow', text: o.eyebrow }) : null,
    h('h1', { class: 'fb-dbhead-title', text: o.title }),
    o.subtitle ? h('p', { class: 'fb-dbhead-lede', text: o.subtitle }) : null,
    o.meta ?? null,
    h('div', { class: 'fb-dbbar' }, tabs.el, tools));
  root.appendChild(el);
  return { el, tabs };
}

export interface KpiOpts {
  label: string;
  value: number | string;
  caption: string;
  delta?: { value: number; suffix: string } | null;
  spark?: number[];
  sparkLabels?: string[];
}

const kpiFmt = new Intl.NumberFormat('en-US');

export function kpiCard(host: HTMLElement, o: KpiOpts): { update: (o: KpiOpts) => void } {
  const label = h('p', { class: 'fb-kpi-label' });
  const value = h('p', { class: 'fb-kpi-value' });
  const cap = h('p', { class: 'fb-kpi-cap' });
  const delta = h('p', { class: 'fb-kpi-delta', hidden: true });
  const sparkHost = h('div', { class: 'fb-kpi-spark', hidden: !o.spark });
  const card = h('article', { class: 'fb-kpi', 'data-centred': o.spark ? null : '' }, label, value, cap, delta, sparkHost);
  host.appendChild(card);
  let spark: Chart<SparkOpts> | null = null;
  const update = (n: KpiOpts) => {
    setText(label, n.label);
    setAttr(card, 'title', n.label);
    setText(value, typeof n.value === 'number' ? kpiFmt.format(n.value) : n.value);
    setText(cap, n.caption);
    if (n.delta) {
      const v = n.delta.value;
      setText(delta, `${v > 0 ? '+' : ''}${Number.isInteger(v) ? v : v.toFixed(1)}${n.delta.suffix}`);
      setAttr(delta, 'data-dir', v > 0 ? 'up' : v < 0 ? 'down' : null);
    }
    show(delta, Boolean(n.delta));
    if (n.spark) {
      const opts = { values: n.spark, height: 64, labels: n.sparkLabels };
      if (spark) spark.update(opts);
      else spark = sparkArea(sparkHost, opts);
    }
  };
  update(o);
  return { update };
}

export function cardGrid(root: HTMLElement, o: { columns: number }): HTMLElement {
  const grid = h('div', { class: 'fb-kit-grid', style: `--fb-kit-cols: ${o.columns}` });
  root.appendChild(grid);
  return grid;
}

export function card(grid: HTMLElement, o: { title: string; span?: number; note?: string | HTMLElement }): HTMLElement {
  const body = h('div', { class: 'fb-kit-card-body' });
  grid.appendChild(h('section', { class: 'fb-kit-card', 'data-span': o.span ? String(o.span) : null, 'aria-label': o.title },
    h('header', { class: 'fb-kit-card-head' }, h('h3', { class: 'fb-kit-card-title', text: o.title }),
      o.note ? (typeof o.note === 'string' ? h('p', { class: 'fb-kit-card-note', text: o.note }) : h('p', { class: 'fb-kit-card-note' }, o.note)) : null),
    body));
  return body;
}

export function section(root: HTMLElement, o: { title: string; tabs?: HTMLElement }): HTMLElement {
  const body = h('div', { class: 'fb-kit-section-body' });
  root.appendChild(h('section', { class: 'fb-kit-section', 'aria-label': o.title }, h('h2', { class: 'fb-kit-section-title', text: o.title }), o.tabs ?? null, body));
  return body;
}

export function skeleton(host: HTMLElement, height: number): void {
  host.style.minBlockSize = `${height}px`;
}
