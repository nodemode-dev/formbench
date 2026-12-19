import type { ComparisonDTO, ParityGrade, ParityRowDTO } from '../../engine/types';
import { h, keyed, setAttr, setText } from '../../ui/dom';
import { daysSince, gradeOf } from './store';

const NS = 'http://www.w3.org/2000/svg';

function svg(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function sattr(el: Element | null | undefined, name: string, value: string | number): void {
  if (!el) return;
  const next = String(value);
  if (el.getAttribute(name) !== next) el.setAttribute(name, next);
}

function srTable(host: HTMLElement, head: string[], rows: (string | number)[][]): void {
  let table = host.querySelector<HTMLTableElement>(':scope > .fb-ap-sr');
  if (!table) {
    table = h('table', { class: 'fb-ap-sr' }, h('thead'), h('tbody'));
    host.appendChild(table);
  }
  const thead = table.tHead as HTMLTableSectionElement;
  if (thead.textContent !== head.join('')) thead.replaceChildren(h('tr', null, ...head.map((x) => h('th', { text: x }))));
  const tbody = table.tBodies[0];
  keyed(tbody, rows, {
    key: (r) => String(r[0]),
    create: (r) => h('tr', null, ...r.map((x) => h('td', { text: String(x) }))),
    update: (tr, r) => r.forEach((x, i) => setText(tr.children[i], String(x))),
  });
}

function reserve(host: HTMLElement, height: number | undefined): void {
  if (height) host.style.setProperty('--fb-ap-h', `${height}px`);
}

export interface Chart<O> {
  update: (opts: O) => void;
  destroy: () => void;
}

export const GRADE_POINTS: Record<ParityGrade, number> = { full: 1, partial: 0.5, none: 0, untested: 0 };
export const GRADE_KEYS: ParityGrade[] = ['full', 'partial', 'none', 'untested'];

export interface CategoryScore {
  id: string;
  name: string;
  short: string;
  pct: number | null;
  graded: number;
  rows: number;
}

export function categoryScores(c: ComparisonDTO, lane: string, rows?: ParityRowDTO[]): CategoryScore[] {
  const list = (rows ?? c.rows).filter((r) => r.section === 'parity' && r.scored && !r.retired_in);
  return c.categories
    .map((cat) => {
      const mine = list.filter((r) => r.category === cat.id);
      let pts = 0;
      let graded = 0;
      for (const r of mine) {
        const g = gradeOf(r.grades[lane]);
        if (g === 'untested') continue;
        graded += 1;
        pts += GRADE_POINTS[g];
      }
      return { id: cat.id, name: cat.name, short: cat.short ?? cat.name, pct: graded ? (100 * pts) / graded : null, graded, rows: mine.length };
    })
    .filter((s) => s.rows > 0);
}

export function tallyOf(c: ComparisonDTO, lane: string, rows?: ParityRowDTO[]): Record<ParityGrade, number> {
  const t: Record<ParityGrade, number> = { full: 0, partial: 0, none: 0, untested: 0 };
  for (const r of rows ?? c.rows) {
    if (r.section !== 'parity' || !r.scored || r.retired_in) continue;
    t[gradeOf(r.grades[lane])] += 1;
  }
  return t;
}

export function changesByDay(c: ComparisonDTO, days: number, lane?: string): number[] {
  const out = new Array<number>(days).fill(0);
  for (const r of c.rows) {
    for (const x of r.history) {
      if (lane && x.lane !== lane) continue;
      const d = daysSince(x.date);
      if (d === null || d >= days) continue;
      out[days - 1 - d] += 1;
    }
  }
  return out;
}

export interface DonutOpts {
  data: { key: string; label: string; value: number }[];
  centreLabel: string;
  centreValue: string | number;
  height: number;
}

export function donut(host: HTMLElement, opts: DonutOpts): Chart<DonutOpts> {
  const size = opts.height;
  const thickness = Math.max(6, Math.round(size * 0.14));
  const r = (size - thickness) / 2;
  const circ = 2 * Math.PI * r;
  const ring = svg('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'fb-ap-donut-svg', 'aria-hidden': 'true' });
  ring.appendChild(svg('circle', { cx: size / 2, cy: size / 2, r, class: 'fb-ap-track', 'stroke-width': thickness, fill: 'none' }));
  const segs = svg('g', { transform: `rotate(-90 ${size / 2} ${size / 2})` });
  ring.appendChild(segs);
  const value = h('strong', { class: 'fb-ap-donut-value' });
  const caption = h('small', { class: 'fb-ap-donut-cap' });
  const el = h('div', { class: 'fb-ap-donut', style: { inlineSize: `${size}px`, blockSize: `${size}px` } }, ring as unknown as HTMLElement, h('span', { class: 'fb-ap-donut-mid' }, value, caption));
  host.appendChild(el);
  const byKey = new Map<string, SVGElement>();
  const update = (o: DonutOpts) => {
    const total = o.data.reduce((s, p) => s + Math.max(0, p.value), 0);
    const live = o.data.filter((x) => x.value > 0).length;
    let at = 0;
    o.data.forEach((p, i) => {
      let seg = byKey.get(p.key);
      if (!seg) {
        seg = svg('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': thickness, class: 'fb-ap-seg', 'data-k': p.key, 'data-s': i + 1 });
        seg.appendChild(svg('title'));
        segs.appendChild(seg);
        byKey.set(p.key, seg);
      }
      const len = total ? (circ * Math.max(0, p.value)) / total : 0;
      const gap = len > 2 && live > 1 ? 1.5 : 0;
      sattr(seg, 'stroke-dasharray', `${Math.max(0, len - gap).toFixed(2)} ${circ.toFixed(2)}`);
      sattr(seg, 'stroke-dashoffset', (-at).toFixed(2));
      setText(seg.firstElementChild, `${p.label}: ${p.value}${total ? ` (${Math.round((100 * p.value) / total)}%)` : ''}`);
      at += len;
    });
    setText(value, String(o.centreValue));
    setText(caption, o.centreLabel);
    srTable(el, ['Part', 'Value'], o.data.map((p) => [p.label, p.value]));
  };
  update(opts);
  return { update, destroy: () => el.remove() };
}

export interface StackOpts {
  categories: string[];
  series: { key: string; label: string; values: number[] }[];
  height?: number;
  orientation?: 'h' | 'v';
}

export function stackedBars(host: HTMLElement, opts: StackOpts): Chart<StackOpts> {
  const el = h('div', { class: 'fb-ap-stacks', role: 'img' });
  host.appendChild(el);
  reserve(el, opts.height);
  const update = (o: StackOpts) => {
    keyed(el, o.categories, {
      key: (cat) => cat,
      create: () => {
        const s = svg('svg', { viewBox: '0 0 100 10', preserveAspectRatio: 'none', class: 'fb-ap-stack', 'aria-hidden': 'true' });
        return h('div', { class: 'fb-ap-srow' }, h('span', { class: 'fb-ap-hlabel' }), s as unknown as HTMLElement, h('span', { class: 'fb-ap-hval' }));
      },
    });
    o.categories.forEach((cat, ci) => {
      const row = el.children[ci] as HTMLElement;
      const s = row.children[1];
      const total = o.series.reduce((a, sr) => a + Math.max(0, sr.values[ci] ?? 0), 0);
      let x = 0;
      o.series.forEach((sr, si) => {
        let rect = s.children[si] as SVGElement | undefined;
        if (!rect) {
          rect = svg('rect', { y: 0, height: 10, class: 'fb-ap-seg', 'data-k': sr.key, 'data-s': si + 1 });
          rect.appendChild(svg('title'));
          s.appendChild(rect);
        }
        const v = Math.max(0, sr.values[ci] ?? 0);
        const w = total ? (100 * v) / total : 0;
        sattr(rect, 'x', x.toFixed(3));
        sattr(rect, 'width', w.toFixed(3));
        setText(rect.firstElementChild, `${cat}, ${sr.label}: ${v}`);
        x += w;
      });
      setText(row.firstElementChild, cat);
      setText(row.lastElementChild, String(total));
    });
    setAttr(el, 'aria-label', o.categories.map((cat, ci) => `${cat}: ${o.series.map((sr) => `${sr.values[ci] ?? 0} ${sr.label}`).join(', ')}`).join('; '));
    srTable(host, ['', ...o.series.map((s) => s.label)], o.categories.map((cat, ci) => [cat, ...o.series.map((s) => s.values[ci] ?? 0)]));
  };
  update(opts);
  return { update, destroy: () => el.remove() };
}

export interface BarDatum {
  key?: string;
  label: string;
  value: number | null;
  text?: string;
  tone?: string;
}

export interface BarsOpts {
  data: BarDatum[];
  height?: number;
  orientation: 'v' | 'h';
  valueLabels?: boolean;
  max?: number;
}

export function bars(host: HTMLElement, opts: BarsOpts): Chart<BarsOpts> {
  const vertical = opts.orientation === 'v';
  const el = h('div', { class: vertical ? 'fb-ap-cols' : 'fb-ap-hbars', role: 'img' });
  reserve(el, opts.height);
  const cols = vertical ? svg('svg', { viewBox: '0 0 100 40', preserveAspectRatio: 'none', class: 'fb-ap-cols-svg', 'aria-hidden': 'true' }) : null;
  if (cols) {
    for (const y of [10, 20, 30]) cols.appendChild(svg('line', { x1: 0, x2: 100, y1: y, y2: y, class: 'fb-ap-grid', 'vector-effect': 'non-scaling-stroke' }));
    el.appendChild(cols as unknown as HTMLElement);
  }
  host.appendChild(el);
  const update = (o: BarsOpts) => {
    const max = o.max ?? Math.max(1, ...o.data.map((i) => i.value ?? 0));
    if (cols) {
      const n = Math.max(1, o.data.length);
      const slot = 100 / n;
      const w = Math.max(0.6, slot * 0.66);
      const rects = Array.from(cols.querySelectorAll('rect'));
      for (let i = o.data.length; i < rects.length; i += 1) rects[i].remove();
      o.data.forEach((d, i) => {
        let rect = rects[i] as SVGElement | undefined;
        if (!rect) {
          rect = svg('rect', { class: 'fb-ap-col' });
          rect.appendChild(svg('title'));
          cols.appendChild(rect);
        }
        const hgt = d.value === null ? 0 : Math.max(d.value > 0 ? 1.2 : 0, (40 * d.value) / max);
        sattr(rect, 'x', (i * slot + (slot - w) / 2).toFixed(3));
        sattr(rect, 'width', w.toFixed(3));
        sattr(rect, 'y', (40 - hgt).toFixed(3));
        sattr(rect, 'height', hgt.toFixed(3));
        setAttr(rect, 'data-tone', d.tone ?? null);
        setText(rect.firstElementChild, `${d.label}: ${d.text ?? d.value ?? 'n/a'}`);
      });
    } else {
      keyed(el, o.data, {
        key: (d) => d.key ?? d.label,
        create: () => {
          const s = svg('svg', { viewBox: '0 0 100 10', preserveAspectRatio: 'none', class: 'fb-ap-hbar', 'aria-hidden': 'true' });
          s.appendChild(svg('rect', { x: 0, y: 0, width: 100, height: 10, class: 'fb-ap-track' }));
          s.appendChild(svg('rect', { x: 0, y: 0, width: 0, height: 10, class: 'fb-ap-hbar-fill' }));
          return h('div', { class: 'fb-ap-hrow' }, h('span', { class: 'fb-ap-hlabel' }), s as unknown as HTMLElement, h('span', { class: 'fb-ap-hval' }));
        },
        update: () => undefined,
      });
      o.data.forEach((d, i) => {
        const row = el.children[i] as HTMLElement;
        setText(row.firstElementChild, d.label);
        setText(row.lastElementChild, o.valueLabels === false ? '' : d.text ?? (d.value === null ? 'n/a' : String(d.value)));
        setAttr(row, 'data-tone', d.tone ?? null);
        setAttr(row, 'title', `${d.label}: ${d.text ?? d.value ?? 'n/a'}`);
        sattr(row.querySelector('.fb-ap-hbar-fill'), 'width', d.value === null ? 0 : ((100 * Math.max(0, d.value)) / max).toFixed(2));
      });
    }
    setAttr(el, 'aria-label', o.data.map((d) => `${d.label} ${d.text ?? d.value ?? 'n/a'}`).join(', '));
  };
  update(opts);
  return { update, destroy: () => el.remove() };
}

export interface SparkOpts {
  values: number[];
  height: number;
}

export function sparkArea(host: HTMLElement, opts: SparkOpts): Chart<SparkOpts> {
  const s = svg('svg', { viewBox: '0 0 100 30', preserveAspectRatio: 'none', class: 'fb-ap-spark', 'aria-hidden': 'true' });
  const area = svg('path', { class: 'fb-ap-spark-area' });
  const line = svg('path', { class: 'fb-ap-spark-line', 'vector-effect': 'non-scaling-stroke', fill: 'none' });
  s.appendChild(area);
  s.appendChild(line);
  const el = h('div', { class: 'fb-ap-spark-wrap' }, s as unknown as HTMLElement);
  reserve(el, opts.height);
  host.appendChild(el);
  const update = (o: SparkOpts) => {
    const n = o.values.length;
    if (n < 2) {
      sattr(line, 'd', 'M0 29 L100 29');
      sattr(area, 'd', 'M0 30 L0 29 L100 29 L100 30 Z');
      return;
    }
    const max = Math.max(1, ...o.values);
    const pts = o.values.map((v, i) => [(100 * i) / (n - 1), 29 - (26 * v) / max] as const);
    let d = `M0 ${pts[0][1].toFixed(2)}`;
    for (let i = 1; i < n; i += 1) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const mx = ((x0 + x1) / 2).toFixed(2);
      d += ` C${mx} ${y0.toFixed(2)} ${mx} ${y1.toFixed(2)} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
    }
    sattr(line, 'd', d);
    sattr(area, 'd', `${d} L100 30 L0 30 Z`);
  };
  update(opts);
  return { update, destroy: () => el.remove() };
}

export interface DivergingOpts {
  data: BarDatum[];
  height?: number;
}

export function diverging(host: HTMLElement, opts: DivergingOpts): Chart<DivergingOpts> {
  const el = h('div', { class: 'fb-ap-div', role: 'img' });
  reserve(el, opts.height);
  host.appendChild(el);
  const update = (o: DivergingOpts) => {
    const max = Math.max(10, ...o.data.map((i) => Math.abs(i.value ?? 0)));
    keyed(el, o.data, {
      key: (d) => d.key ?? d.label,
      create: () => {
        const s = svg('svg', { viewBox: '-100 0 200 10', preserveAspectRatio: 'none', class: 'fb-ap-div-bar', 'aria-hidden': 'true' });
        s.appendChild(svg('rect', { x: -100, y: 0, width: 200, height: 10, class: 'fb-ap-track' }));
        s.appendChild(svg('rect', { x: 0, y: 0, width: 0, height: 10, class: 'fb-ap-div-fill' }));
        s.appendChild(svg('line', { x1: 0, x2: 0, y1: -1, y2: 11, class: 'fb-ap-div-axis', 'vector-effect': 'non-scaling-stroke' }));
        return h('div', { class: 'fb-ap-drow' }, h('span', { class: 'fb-ap-hlabel' }), s as unknown as HTMLElement, h('span', { class: 'fb-ap-hval' }));
      },
      update: () => undefined,
    });
    o.data.forEach((d, i) => {
      const row = el.children[i] as HTMLElement;
      const v = d.value ?? 0;
      const w = (100 * Math.abs(v)) / max;
      const fill = row.querySelector('.fb-ap-div-fill');
      sattr(fill, 'x', (v < 0 ? -w : 0).toFixed(2));
      sattr(fill, 'width', w.toFixed(2));
      setAttr(row, 'data-sign', d.value === null ? 'none' : v > 0 ? 'up' : v < 0 ? 'down' : 'even');
      setText(row.firstElementChild, d.label);
      setText(row.lastElementChild, d.text ?? (d.value === null ? 'n/a' : `${v > 0 ? '+' : ''}${v.toFixed(1)}`));
      setAttr(row, 'title', `${d.label}: ${d.text ?? d.value ?? 'n/a'}`);
    });
    setAttr(el, 'aria-label', o.data.map((d) => `${d.label} ${d.text ?? d.value ?? 'n/a'}`).join(', '));
  };
  update(opts);
  return { update, destroy: () => el.remove() };
}

export interface LegendOpts {
  items: { key: string; label: string }[];
}

export function legend(host: HTMLElement, opts: LegendOpts): Chart<LegendOpts> {
  const el = h('ul', { class: 'fb-ap-legend' });
  host.appendChild(el);
  const update = (o: LegendOpts) => keyed(el, o.items, {
    key: (i) => i.key,
    create: (i) => h('li', { 'data-k': i.key }, h('i', { class: 'fb-ap-sw', 'aria-hidden': 'true' }), h('span', { text: i.label })),
  });
  update(opts);
  return { update, destroy: () => el.remove() };
}

export interface KpiOpts {
  label: string;
  value: number | string;
  caption: string;
  delta?: { value: number; suffix: string } | null;
  spark?: number[];
}

export function kpiCard(host: HTMLElement, opts: KpiOpts): Chart<KpiOpts> {
  const label = h('p', { class: 'fb-kpi-label' });
  const value = h('strong', { class: 'fb-kpi-value' });
  const caption = h('small', { class: 'fb-kpi-cap' });
  const delta = h('span', { class: 'fb-kpi-delta' });
  const el = h('div', { class: 'fb-kpi' }, label, delta, h('div', { class: 'fb-kpi-num' }, value, caption));
  host.appendChild(el);
  let sp: Chart<SparkOpts> | null = null;
  const update = (o: KpiOpts) => {
    setText(label, o.label);
    setText(value, typeof o.value === 'number' ? o.value.toLocaleString('en-US') : o.value);
    setText(caption, o.caption);
    const d = o.delta;
    setText(delta, d ? `${d.value > 0 ? '+' : ''}${d.value} ${d.suffix}` : '');
    setAttr(delta, 'data-sign', d ? (d.value > 0 ? 'up' : d.value < 0 ? 'down' : 'even') : null);
    setAttr(el, 'data-spark', o.spark ? '' : null);
    if (o.spark) {
      if (!sp) sp = sparkArea(el, { values: o.spark, height: 64 });
      else sp.update({ values: o.spark, height: 64 });
    }
  };
  update(opts);
  return { update, destroy: () => el.remove() };
}
