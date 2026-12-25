import { setText } from '../dom';

export interface Chart<O> {
  update(opts: O): void;
  destroy(): void;
}

export interface BaseOpts {
  height: number;
  label?: string;
  format?: (n: number) => string;
}

const NS = 'http://www.w3.org/2000/svg';
export const CHAR_W = 6.7;
export const WIDEST = 48;
const SERIES_FALLBACK = ['var(--accent)', '#6f9be0', '#6fd29b', '#e7b553', '#b48cf2', '#5fd1c4', '#e24d8b', '#8aab2a', '#4aa8dc', '#8a8f99'];
const GRADES = new Set(['full', 'partial', 'none', 'untested']);
const full = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export function fmt(n: number): string {
  return Number.isFinite(n) ? full.format(n) : '';
}

export function fmtAxis(n: number): string {
  return Math.abs(n) >= 1000 ? compact.format(n) : full.format(n);
}

export function svg<K extends keyof SVGElementTagNameMap>(tag: K, cls?: string, parent?: Element): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  if (cls) el.setAttribute('class', cls);
  if (parent) parent.appendChild(el);
  return el;
}

export function set(el: Element, name: string, value: string | number): void {
  const v = typeof value === 'number' ? String(Math.round(value * 100) / 100) : value;
  if (el.getAttribute(name) !== v) el.setAttribute(name, v);
}

export function pool<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, n: number, cls?: string): SVGElementTagNameMap[K][] {
  while (parent.childElementCount > n) parent.lastElementChild?.remove();
  while (parent.childElementCount < n) svg(tag, cls, parent);
  return Array.from(parent.children) as SVGElementTagNameMap[K][];
}

export function htmlPool<K extends keyof HTMLElementTagNameMap>(parent: Element, tag: K, n: number, make?: (el: HTMLElementTagNameMap[K]) => void): HTMLElementTagNameMap[K][] {
  while (parent.childElementCount > n) parent.lastElementChild?.remove();
  while (parent.childElementCount < n) {
    const el = document.createElement(tag);
    make?.(el);
    parent.appendChild(el);
  }
  return Array.from(parent.children) as HTMLElementTagNameMap[K][];
}

export function seriesColor(key: string | undefined, i: number, color?: string): string {
  if (color) return color;
  const grade = key?.split(':').pop();
  if (grade && GRADES.has(grade)) return `var(--fb-grade-${grade})`;
  const n = Math.min(Math.max(i, 0), 9);
  return `var(--fb-series-${n + 1}, ${SERIES_FALLBACK[n]})`;
}

export function ticks(max: number, count = 4, min = 0): number[] {
  const span = max - min;
  if (!(span > 0)) return [min, min + 1];
  let step = span / count;
  const mag = 10 ** Math.floor(Math.log10(step));
  const norm = step / mag;
  step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  if (step < 1 && span >= count) step = 1;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}

export function clip(text: string, width: number): string {
  const room = Math.max(1, Math.floor(width / CHAR_W));
  return text.length <= room ? text : `${text.slice(0, Math.max(1, room - 1))}\u2026`;
}

export function smooth(pts: [number, number][]): string {
  const n = pts.length;
  if (!n) return '';
  const r = (v: number) => Math.round(v * 100) / 100;
  let d = `M${r(pts[0][0])},${r(pts[0][1])}`;
  if (n === 1) return d;
  if (n === 2) return `${d}L${r(pts[1][0])},${r(pts[1][1])}`;
  const dx: number[] = [];
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0] || 1e-6;
    s[i] = (pts[i + 1][1] - pts[i][1]) / dx[i];
  }
  const t: number[] = [s[0]];
  for (let i = 1; i < n - 1; i++) {
    t[i] = s[i - 1] * s[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / s[i - 1] + (dx[i] + 2 * dx[i - 1]) / s[i]);
  }
  t[n - 1] = s[n - 2];
  for (let i = 0; i < n - 1; i++) {
    const h3 = dx[i] / 3;
    d += `C${r(pts[i][0] + h3)},${r(pts[i][1] + t[i] * h3)},${r(pts[i + 1][0] - h3)},${r(pts[i + 1][1] - t[i + 1] * h3)},${r(pts[i + 1][0])},${r(pts[i + 1][1])}`;
  }
  return d;
}

export function barPath(x: number, y: number, w: number, h: number, horizontal = false): string {
  if (w <= 0 || h <= 0) return '';
  const r = Math.min(4, (horizontal ? h : w) / 2, horizontal ? w : h);
  const f = (v: number) => Math.round(v * 100) / 100;
  if (horizontal) {
    return `M${f(x)},${f(y)}H${f(x + w - r)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}V${f(y + h - r)}Q${f(x + w)},${f(y + h)} ${f(x + w - r)},${f(y + h)}H${f(x)}Z`;
  }
  return `M${f(x)},${f(y + h)}V${f(y + r)}Q${f(x)},${f(y)} ${f(x + r)},${f(y)}H${f(x + w - r)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}V${f(y + h)}Z`;
}

export function rectPath(x: number, y: number, w: number, h: number): string {
  if (w <= 0 || h <= 0) return '';
  const f = (v: number) => Math.round(v * 100) / 100;
  return `M${f(x)},${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`;
}

function data(el: Element, text: string): void {
  const node = el.firstChild;
  if (node && node.nodeType === Node.TEXT_NODE && !node.nextSibling) {
    if ((node as Text).data !== text) (node as Text).data = text;
  } else setText(el, text);
}

export interface TipRow {
  color?: string;
  label: string;
  value: string;
}

export class Tip {
  readonly el: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private key = '';
  private w = 0;
  private h = 0;

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'fb-chart-tip';
    this.el.setAttribute('aria-hidden', 'true');
    this.title = document.createElement('div');
    this.title.className = 'fb-chart-tip-title';
    this.body = document.createElement('div');
    this.el.append(this.title, this.body);
    parent.appendChild(this.el);
  }

  show(x: number, y: number, title: string, rows: TipRow[], boundW: number, boundH: number): void {
    const key = title + rows.map((r) => `${r.label}\u0000${r.value}\u0000${r.color ?? ''}`).join('\u0001');
    if (key !== this.key) {
      this.key = key;
      data(this.title, title);
      if (this.title.hidden !== !title) this.title.hidden = !title;
      const els = htmlPool(this.body, 'div', rows.length, (row) => {
        row.className = 'fb-chart-tip-row';
        row.append(document.createElement('i'), document.createElement('span'), document.createElement('b'));
      });
      rows.forEach((r, i) => {
        const row = els[i];
        const chip = row.children[0] as HTMLElement;
        if (chip.hidden !== !r.color) chip.hidden = !r.color;
        if (r.color && chip.style.getPropertyValue('--chip') !== r.color) chip.style.setProperty('--chip', r.color);
        data(row.children[1], r.label);
        data(row.children[2], r.value);
      });
      this.w = this.el.offsetWidth;
      this.h = this.el.offsetHeight;
    }
    const gap = 12;
    let left = x + gap;
    if (left + this.w > boundW) left = x - gap - this.w;
    left = Math.max(0, Math.min(left, boundW - this.w));
    let top = y - this.h / 2;
    top = Math.max(-this.h / 2, Math.min(top, boundH - this.h / 2));
    this.el.style.transform = `translate3d(${Math.round(left)}px,${Math.round(top)}px,0)`;
    if (!this.el.hasAttribute('data-show')) this.el.setAttribute('data-show', '');
  }

  hide(): void {
    if (this.el.hasAttribute('data-show')) this.el.removeAttribute('data-show');
  }
}

export class Band {
  readonly el: HTMLDivElement;
  private size = '';

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'fb-chart-hover';
    this.el.setAttribute('aria-hidden', 'true');
    parent.insertBefore(this.el, parent.firstChild);
  }

  show(x: number, y: number, w: number, h: number): void {
    const size = `${Math.max(0, Math.round(w * 10) / 10)}x${Math.max(0, Math.round(h * 10) / 10)}`;
    if (size !== this.size) {
      this.size = size;
      this.el.style.inlineSize = `${Math.max(0, w)}px`;
      this.el.style.blockSize = `${Math.max(0, h)}px`;
    }
    this.el.style.transform = `translate3d(${Math.round(x * 10) / 10}px,${Math.round(y * 10) / 10}px,0)`;
    if (!this.el.hasAttribute('data-show')) this.el.setAttribute('data-show', '');
  }

  hide(): void {
    if (this.el.hasAttribute('data-show')) this.el.removeAttribute('data-show');
  }
}

export interface Frame {
  root: HTMLDivElement;
  band: Band;
  head: HTMLDivElement;
  plot: HTMLDivElement;
  svg: SVGSVGElement;
  tip: Tip;
  table: HTMLTableElement;
  w: number;
  h: number;
  setHeight(height: number): void;
  setLabel(label: string): void;
  start(): void;
  destroy(): void;
}

export function frame(host: HTMLElement, kind: string, height: number, draw: () => void): Frame {
  const root = document.createElement('div');
  root.className = `fb-chart fb-chart-${kind}`;
  const head = document.createElement('div');
  head.className = 'fb-chart-head';
  const plot = document.createElement('div');
  plot.className = 'fb-chart-plot';
  const s = svg('svg', 'fb-chart-svg');
  s.setAttribute('role', 'img');
  s.setAttribute('tabindex', '0');
  s.setAttribute('focusable', 'true');
  plot.appendChild(s);
  const table = document.createElement('table');
  table.className = 'fb-chart-sr';
  table.append(document.createElement('caption'), document.createElement('thead'), document.createElement('tbody'));
  root.append(head, plot, table);
  const tip = new Tip(plot);
  const band = new Band(plot);
  const f: Frame = {
    root,
    band,
    head,
    plot,
    svg: s,
    tip,
    table,
    w: 0,
    h: 0,
    setHeight(next: number) {
      const v = `${Math.max(0, Math.round(next))}px`;
      if (root.style.blockSize !== v) root.style.blockSize = v;
    },
    setLabel(label: string) {
      set(s, 'aria-label', label);
      setText(table.caption, label);
    },
    start() {},
    destroy() {
      ro.disconnect();
      root.remove();
    },
  };
  f.setHeight(height);
  host.appendChild(root);
  const measure = (w: number, h: number) => {
    const nw = Math.round(w);
    const nh = Math.round(h);
    if (nw === f.w && nh === f.h) return;
    f.w = nw;
    f.h = nh;
    set(s, 'viewBox', `0 0 ${Math.max(1, nw)} ${Math.max(1, nh)}`);
    if (nw > 0 && nh > 0) draw();
  };
  const ro = new ResizeObserver((entries) => {
    const box = entries[entries.length - 1].contentRect;
    measure(box.width, box.height);
  });
  f.start = () => {
    ro.observe(plot);
    if (root.isConnected) {
      const box = plot.getBoundingClientRect();
      measure(box.width, box.height);
    }
  };
  return f;
}

export function fillTable(f: Frame, head: string[], rows: (string | number)[][]): void {
  const thead = f.table.tHead;
  const tbody = f.table.tBodies[0];
  if (!thead || !tbody) return;
  const hr = htmlPool(thead, 'tr', 1)[0];
  htmlPool(hr, 'th', head.length).forEach((th, i) => {
    setText(th, head[i]);
    if (th.getAttribute('scope') !== 'col') th.setAttribute('scope', 'col');
  });
  const trs = htmlPool(tbody, 'tr', rows.length);
  rows.forEach((row, r) => {
    const cells = trs[r];
    while (cells.childElementCount > row.length) cells.lastElementChild?.remove();
    while (cells.childElementCount < row.length) cells.appendChild(document.createElement(cells.childElementCount === 0 ? 'th' : 'td'));
    Array.from(cells.children).forEach((c, i) => setText(c, row[i]));
  });
}

export interface HoverSpec {
  count(): number;
  at(x: number, y: number): number;
  show(i: number): void;
  hide(): void;
}

export interface Hover {
  active(): number;
  refresh(): void;
  clear(): void;
}

export function interact(f: Frame, spec: HoverSpec, vertical = false): Hover {
  let cur = -1;
  let raf = 0;
  let px = 0;
  let py = 0;
  const go = (i: number) => {
    const n = spec.count();
    if (i < 0 || i >= n) {
      clear();
      return;
    }
    cur = i;
    if (!f.root.hasAttribute('data-hot')) f.root.setAttribute('data-hot', '');
    spec.show(i);
  };
  const clear = () => {
    cur = -1;
    if (f.root.hasAttribute('data-hot')) f.root.removeAttribute('data-hot');
    spec.hide();
    f.tip.hide();
    f.band.hide();
  };
  const tick = () => {
    raf = 0;
    const box = f.svg.getBoundingClientRect();
    const i = spec.at(px - box.left, py - box.top);
    if (i !== cur) go(i);
  };
  f.svg.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' && e.buttons === 0) return;
    px = e.clientX;
    py = e.clientY;
    if (!raf) raf = requestAnimationFrame(tick);
  });
  f.svg.addEventListener('pointerdown', (e) => {
    px = e.clientX;
    py = e.clientY;
    if (!raf) raf = requestAnimationFrame(tick);
  });
  f.svg.addEventListener('pointerleave', () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (document.activeElement !== f.svg) clear();
  });
  f.svg.addEventListener('focus', () => {
    if (cur < 0 && spec.count() > 0) go(0);
  });
  f.svg.addEventListener('blur', clear);
  f.svg.addEventListener('keydown', (e) => {
    const n = spec.count();
    if (!n) return;
    const back = vertical ? 'ArrowUp' : 'ArrowLeft';
    const fwd = vertical ? 'ArrowDown' : 'ArrowRight';
    let next = cur;
    if (e.key === fwd || e.key === (vertical ? 'ArrowRight' : 'ArrowDown')) next = Math.min(n - 1, cur + 1);
    else if (e.key === back || e.key === (vertical ? 'ArrowLeft' : 'ArrowUp')) next = Math.max(0, cur - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    else if (e.key === 'Escape') {
      clear();
      return;
    } else return;
    e.preventDefault();
    go(next);
  });
  return {
    active: () => cur,
    refresh() {
      if (cur >= 0) go(Math.min(cur, spec.count() - 1));
    },
    clear,
  };
}

export function mark(group: Element, i: number): void {
  const prev = group.querySelector(':scope > [data-on]');
  if (prev && prev !== group.children[i]) prev.removeAttribute('data-on');
  const next = i >= 0 ? group.children[i] : null;
  if (next && !next.hasAttribute('data-on')) next.setAttribute('data-on', '');
}

export function indexMarks(els: Element[]): void {
  els.forEach((el, i) => set(el, 'data-i', String(i)));
}

export interface Axes {
  grid: SVGGElement;
  y: SVGGElement;
  x: SVGGElement;
}

export function axes(parent: SVGElement): Axes {
  const grid = svg('g', 'fb-chart-grid', parent);
  const g = svg('g', 'fb-chart-axis', parent);
  return { grid, y: svg('g', '', g), x: svg('g', '', g) };
}

export function clearAxes(ax: Axes, values: boolean, cats: boolean, horizontal: boolean): void {
  if (values) {
    pool(ax.grid, 'line', 0);
    pool(horizontal ? ax.x : ax.y, 'text', 0);
  }
  if (cats) pool(horizontal ? ax.y : ax.x, 'text', 0);
}

export function valueGrid(ax: Axes, tv: number[], pos: (v: number) => number, from: number, to: number, horizontal: boolean, labelAt: number, format: (n: number) => string): void {
  const lines = pool(ax.grid, 'line', tv.length);
  const labels = pool(horizontal ? ax.x : ax.y, 'text', tv.length);
  tv.forEach((v, i) => {
    const p = Math.round(pos(v)) + 0.5;
    const line = lines[i];
    const text = labels[i];
    if (horizontal) {
      set(line, 'x1', p);
      set(line, 'x2', p);
      set(line, 'y1', from);
      set(line, 'y2', to);
      set(text, 'x', p);
      set(text, 'y', labelAt);
      set(text, 'text-anchor', i === 0 && tv.length > 1 ? 'start' : 'middle');
      set(text, 'dominant-baseline', 'hanging');
    } else {
      set(line, 'y1', p);
      set(line, 'y2', p);
      set(line, 'x1', from);
      set(line, 'x2', to);
      set(text, 'x', labelAt);
      set(text, 'y', p);
      set(text, 'text-anchor', 'end');
      set(text, 'dominant-baseline', 'middle');
    }
    setText(text, format(v));
  });
}

export function catLabels(group: SVGGElement, labels: string[], centres: number[], at: number, band: number, horizontal: boolean, gutter = 0): void {
  if (horizontal) {
    const step = Math.max(1, Math.ceil(14 / Math.max(1, band)));
    const shown = labels.map((_, i) => i).filter((i) => i % step === 0);
    const els = pool(group, 'text', shown.length, 'fb-chart-cat');
    shown.forEach((idx, k) => {
      const t = els[k];
      set(t, 'x', at);
      set(t, 'y', centres[idx]);
      set(t, 'text-anchor', 'end');
      set(t, 'dominant-baseline', 'middle');
      setText(t, clip(labels[idx], gutter));
    });
    return;
  }
  const widest = labels.reduce((m, l) => Math.max(m, l.length), 0) * CHAR_W + 12;
  const step = Math.max(1, Math.ceil(widest / Math.max(1, band)));
  const shown = labels.map((_, i) => i).filter((i) => i % step === 0);
  const els = pool(group, 'text', shown.length);
  shown.forEach((idx, k) => {
    const t = els[k];
    set(t, 'x', centres[idx]);
    set(t, 'y', at);
    set(t, 'text-anchor', 'middle');
    set(t, 'dominant-baseline', 'hanging');
    setText(t, labels[idx]);
  });
}

export function yGutter(tv: number[], format: (n: number) => string): number {
  return Math.ceil(tv.reduce((m, v) => Math.max(m, format(v).length), 1) * CHAR_W) + 10;
}
