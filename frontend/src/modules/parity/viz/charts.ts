import './viz.css';
import { h, keyed, setAttr, setText, show } from '../../../ui/dom';

const NS = 'http://www.w3.org/2000/svg';
const SERIES = (i: number) => `var(--fb-vz-s${(i % 8) + 1})`;

export const GRADE_COLOURS: Record<string, string> = {
  full: 'var(--fb-vz-full)',
  partial: 'var(--fb-vz-partial)',
  none: 'var(--fb-vz-none)',
  untested: 'var(--fb-vz-untested)',
};

export interface Chart<O> {
  update: (opts: O) => void;
  destroy: () => void;
}

type Tip = string[];

const compactFmt = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const fullFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export function compact(n: number): string {
  return Math.abs(n) >= 1000 ? compactFmt.format(n) : fullFmt.format(n);
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function sa(node: Element, attrs: Record<string, string | number | null>): void {
  for (const [k, v] of Object.entries(attrs)) setAttr(node, k, v === null ? null : String(v));
}

function sk<T>(parent: SVGElement, items: T[], key: (d: T, i: number) => string, tag: keyof SVGElementTagNameMap, patch: (node: SVGElement, d: T, i: number) => void, init?: (node: SVGElement) => void): void {
  const old = new Map<string, SVGElement>();
  for (const c of Array.from(parent.children) as SVGElement[]) old.set(c.getAttribute('data-k') ?? '', c);
  let cursor: Element | null = parent.firstElementChild;
  const keep = new Set<string>();
  items.forEach((d, i) => {
    const k = key(d, i);
    keep.add(k);
    let node = old.get(k);
    if (!node) {
      node = el(tag);
      node.setAttribute('data-k', k);
      init?.(node);
    }
    patch(node, d, i);
    if (node !== cursor) parent.insertBefore(node, cursor);
    else cursor = cursor.nextElementSibling;
  });
  for (const [k, node] of old) if (!keep.has(k)) node.remove();
}

function niceStep(max: number, count: number): number {
  if (max <= 0) return 1;
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const r = raw / mag;
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
}

function ticks(max: number, count = 4): number[] {
  const step = niceStep(max, count);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const out: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

function roundedBar(x: number, y: number, w: number, hgt: number, dir: 'up' | 'right', r = 4): string {
  if (w <= 0 || hgt <= 0) return '';
  if (dir === 'up') {
    const rr = Math.min(r, w / 2, hgt);
    return `M${x},${y + hgt}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + hgt}Z`;
  }
  const rr = Math.min(r, hgt / 2, w);
  return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + hgt - rr}Q${x + w},${y + hgt} ${x + w - rr},${y + hgt}H${x}Z`;
}

function clip(text: string, px: number, charPx = 6.6): string {
  const max = Math.max(3, Math.floor(px / charPx));
  return text.length > max ? `${text.slice(0, max - 1)}\u2026` : text;
}

interface Frame {
  size: (height: number) => void;
  root: HTMLElement;
  svg: SVGSVGElement;
  layer: (name: string) => SVGGElement;
  legend: HTMLElement;
  table: HTMLTableSectionElement;
  head: HTMLTableRowElement;
  width: () => number;
  tip: (node: Element, lines: Tip) => void;
  setTable: (cols: string[], rows: (string | number)[][]) => void;
  destroy: () => void;
}

function frame(host: HTMLElement, height: number, label: string, legend: boolean, draw: () => void): Frame {
  host.classList.add('fb-vz');
  host.style.setProperty('--fb-vz-h', `${height}px`);
  const legendEl = h('div', { class: 'fb-vz-legend', hidden: !legend });
  if (legend) host.classList.add('fb-vz-has-legend');
  const svg = el('svg', { class: 'fb-vz-svg', height, role: 'img', 'aria-label': label });
  const tipEl = h('div', { class: 'fb-vz-tip', role: 'tooltip', hidden: true });
  const thead = h('tr');
  const tbody = h('tbody');
  const table = h('table', { class: 'sr-only' }, h('caption', { text: label }), h('thead', null, thead), tbody);
  const plot = h('div', { class: 'fb-vz-plot' }, svg, tipEl);
  host.append(legendEl, plot, table);
  const layers = new Map<string, SVGGElement>();
  const tips = new WeakMap<Element, Tip>();
  let w = 0;

  const place = (x: number, y: number, lines: Tip) => {
    tipEl.replaceChildren(...lines.map((l, i) => h(i === 0 ? 'strong' : 'span', { text: l })));
    show(tipEl, true);
    const pw = plot.clientWidth;
    const tw = tipEl.offsetWidth;
    const th = tipEl.offsetHeight;
    const left = Math.min(Math.max(0, x + 12), Math.max(0, pw - tw));
    const top = y - th - 10 < 0 ? y + 14 : y - th - 10;
    tipEl.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };
  const hit = (t: EventTarget | null) => (t as Element | null)?.closest?.('[data-tip]') ?? null;
  svg.addEventListener('pointermove', (e) => {
    const node = hit(e.target);
    const lines = node ? tips.get(node) : undefined;
    if (!lines) {
      show(tipEl, false);
      return;
    }
    const r = plot.getBoundingClientRect();
    place(e.clientX - r.left, e.clientY - r.top, lines);
  });
  svg.addEventListener('pointerleave', () => show(tipEl, false));
  svg.addEventListener('focusin', (e) => {
    const node = hit(e.target);
    const lines = node ? tips.get(node) : undefined;
    if (!node || !lines) return;
    const r = plot.getBoundingClientRect();
    const b = node.getBoundingClientRect();
    place(b.left - r.left + b.width / 2, b.top - r.top, lines);
  });
  svg.addEventListener('focusout', () => show(tipEl, false));

  const ro = new ResizeObserver(() => {
    const next = Math.round(plot.clientWidth);
    if (next && next !== w) {
      w = next;
      draw();
    }
  });
  ro.observe(plot);

  return {
    size(next) {
      if (svg.getAttribute('height') === String(next)) return;
      host.style.setProperty('--fb-vz-h', `${next}px`);
      svg.setAttribute('height', String(next));
    },
    root: host,
    svg,
    legend: legendEl,
    table: tbody,
    head: thead,
    layer(name) {
      let g = layers.get(name);
      if (!g) {
        g = el('g', { class: `fb-vz-${name}` });
        layers.set(name, g);
        svg.appendChild(g);
      }
      return g;
    },
    width: () => w || Math.round(plot.clientWidth),
    tip(node, lines) {
      tips.set(node, lines);
      sa(node, { 'data-tip': '', tabindex: '0', 'aria-label': lines.join(', ') });
    },
    setTable(cols, rows) {
      keyed(thead, cols, { key: (c) => c, create: (c) => h('th', { scope: 'col', text: c }) });
      keyed(tbody, rows.map((r, i) => ({ r, i })), {
        key: (x) => `${x.i}:${x.r[0]}`,
        create: () => h('tr'),
        update: () => undefined,
      });
      Array.from(tbody.children).forEach((tr, i) => {
        keyed(tr as HTMLElement, rows[i].map((v, j) => ({ v, j })), { key: (x) => String(x.j), create: () => h('td') });
        Array.from(tr.children).forEach((td, j) => setText(td, rows[i][j]));
      });
    },
    destroy() {
      ro.disconnect();
      host.replaceChildren();
      host.classList.remove('fb-vz', 'fb-vz-has-legend');
    },
  };
}

function fillLegend(f: Frame, items: { key: string; label: string; colour: string }[]): void {
  keyed(f.legend, items, {
    key: (i) => i.key,
    create: (i) => h('span', { class: 'fb-vz-chip' }, h('i', { 'aria-hidden': 'true' }), h('span', { text: i.label })),
    update: (node, i) => {
      setText(node.lastElementChild, i.label);
      (node.firstElementChild as HTMLElement).style.background = i.colour;
    },
  });
  Array.from(f.legend.children).forEach((n, idx) => ((n.firstElementChild as HTMLElement).style.background = items[idx].colour));
}

function yAxis(f: Frame, max: number, left: number, top: number, plotH: number, right: number, fmt = compact): number {
  const tk = ticks(max);
  const top_ = tk[tk.length - 1];
  const w = f.width();
  sk(f.layer('grid'), tk, (v) => String(v), 'line', (n, v) => sa(n, { x1: left, x2: w - right, y1: top + plotH - (v / top_) * plotH, y2: top + plotH - (v / top_) * plotH, 'data-zero': v === 0 ? '' : null }));
  sk(f.layer('ylab'), tk, (v) => String(v), 'text', (n, v) => {
    sa(n, { x: left - 6, y: top + plotH - (v / top_) * plotH + 4, 'text-anchor': 'end' });
    setText(n, fmt(v));
  });
  return top_;
}

function xAxis(f: Frame, labels: string[], centres: number[], y: number): void {
  const minGap = 64;
  let last = -Infinity;
  const shown = labels.map((l, i) => {
    if (centres[i] - last < minGap) return null;
    last = centres[i];
    return { l, x: centres[i], i };
  }).filter((x): x is { l: string; x: number; i: number } => x !== null);
  sk(f.layer('xlab'), shown, (s) => `${s.i}`, 'text', (n, s) => {
    sa(n, { x: s.x, y, 'text-anchor': 'middle' });
    setText(n, clip(s.l, minGap));
  });
}

export interface SparkOpts { values: number[]; height: number; labels?: string[]; format?: (v: number) => string }

export function sparkArea(host: HTMLElement, opts: SparkOpts): Chart<SparkOpts> {
  let o = opts;
  const draw = () => {
    const w = f.width();
    const hgt = o.height;
    const vals = o.values.length ? o.values : [0, 0];
    const max = Math.max(1, ...vals);
    const step = vals.length > 1 ? w / (vals.length - 1) : w;
    const pts = vals.map((v, i) => [i * step, 4 + (hgt - 6) * (1 - v / max)] as const);
    const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
    sk(f.layer('area'), [0], () => 'a', 'path', (n) => sa(n, { d: `${line}L${w},${hgt}L0,${hgt}Z` }));
    sk(f.layer('line'), [0], () => 'l', 'path', (n) => sa(n, { d: line }));
    const end = pts[pts.length - 1];
    sk(f.layer('dot'), [0], () => 'd', 'circle', (n) => sa(n, { cx: end[0] - 2, cy: end[1], r: 3 }));
    const fmt = o.format ?? compact;
    sk(f.layer('hit'), vals, (_, i) => String(i), 'rect', (n, v, i) => {
      sa(n, { x: Math.max(0, i * step - step / 2), y: 0, width: step, height: hgt });
      f.tip(n, [o.labels?.[i] ?? `Point ${i + 1}`, fmt(v)]);
    });
    f.setTable(['Point', 'Value'], vals.map((v, i) => [o.labels?.[i] ?? String(i + 1), fmt(v)]));
  };
  const f = frame(host, opts.height, 'Trend', false, draw);
  host.classList.add('fb-vz-spark');
  return { update: (n) => { o = n; f.size(n.height); draw(); }, destroy: () => f.destroy() };
}

export interface BarDatum { label: string; value: number; key?: string; colour?: string; note?: string }
export interface BarsOpts { data: BarDatum[]; height: number; orientation: 'v' | 'h'; valueLabels?: boolean; format?: (v: number) => string; label?: string; max?: number; unit?: string }

export function bars(host: HTMLElement, opts: BarsOpts): Chart<BarsOpts> {
  let o = opts;
  const draw = () => {
    const w = f.width();
    if (!w) return;
    const fmt = o.format ?? compact;
    const data = o.data;
    const max = Math.max(o.max ?? 0, ...data.map((d) => d.value), 1);
    const key = (d: BarDatum, i: number) => d.key ?? `${i}:${d.label}`;
    if (o.orientation === 'v') {
      const left = 40;
      const top = 10;
      const bottom = 22;
      const plotH = o.height - top - bottom;
      const top_ = yAxis(f, max, left, top, plotH, 4, fmt);
      const band = (w - left - 4) / Math.max(1, data.length);
      const bw = Math.max(2, Math.min(band * 0.62, 48));
      const centres = data.map((_, i) => left + band * i + band / 2);
      sk(f.layer('bars'), data, key, 'path', (n, d, i) => {
        const bh = (d.value / top_) * plotH;
        sa(n, { d: roundedBar(centres[i] - bw / 2, top + plotH - bh, bw, bh, 'up', Math.min(4, bw / 2)) });
        (n as SVGElement).style.fill = d.colour ?? SERIES(0);
      });
      sk(f.layer('hit'), data, key, 'rect', (n, d, i) => {
        sa(n, { x: centres[i] - band / 2, y: top, width: band, height: plotH });
        f.tip(n, [d.label, `${fmt(d.value)}${o.unit ? ` ${o.unit}` : ''}`, ...(d.note ? [d.note] : [])]);
      });
      sk(f.layer('vals'), o.valueLabels ? data : [], key, 'text', (n, d, i) => {
        sa(n, { x: centres[i], y: top + plotH - (d.value / top_) * plotH - 5, 'text-anchor': 'middle' });
        setText(n, fmt(d.value));
      });
      xAxis(f, data.map((d) => d.label), centres, o.height - 6);
    } else {
      const labelW = Math.min(150, Math.max(70, w * 0.26));
      const right = o.valueLabels ? 44 : 8;
      const plotW = w - labelW - right;
      const band = o.height / Math.max(1, data.length);
      const bh = Math.max(3, Math.min(band * 0.62, 22));
      const scale = plotW / max;
      sk(f.layer('grid'), ticks(max).filter((v) => v <= max), (v) => String(v), 'line', (n, v) => sa(n, { x1: labelW + v * scale, x2: labelW + v * scale, y1: 0, y2: o.height }));
      sk(f.layer('ylab'), data, key, 'text', (n, d, i) => {
        sa(n, { x: labelW - 8, y: band * i + band / 2 + 4, 'text-anchor': 'end' });
        setText(n, clip(d.label, labelW - 10));
      });
      sk(f.layer('bars'), data, key, 'path', (n, d, i) => {
        sa(n, { d: roundedBar(labelW, band * i + (band - bh) / 2, Math.max(0, d.value * scale), bh, 'right', Math.min(4, bh / 2)) });
        (n as SVGElement).style.fill = d.colour ?? SERIES(0);
      });
      sk(f.layer('vals'), o.valueLabels ? data : [], key, 'text', (n, d, i) => {
        sa(n, { x: labelW + d.value * scale + 6, y: band * i + band / 2 + 4 });
        setText(n, fmt(d.value));
      });
      sk(f.layer('hit'), data, key, 'rect', (n, d, i) => {
        sa(n, { x: 0, y: band * i, width: w, height: band });
        f.tip(n, [d.label, `${fmt(d.value)}${o.unit ? ` ${o.unit}` : ''}`, ...(d.note ? [d.note] : [])]);
      });
      f.layer('xlab');
    }
    f.setTable([o.label ?? 'Item', 'Value'], data.map((d) => [d.label, fmt(d.value)]));
  };
  const f = frame(host, opts.height, opts.label ?? 'Bar chart', false, draw);
  return { update: (n) => { o = n; f.size(n.height); draw(); }, destroy: () => f.destroy() };
}

export interface StackSeries { key: string; label: string; values: number[]; colour?: string }
export interface StackedOpts { categories: string[]; series: StackSeries[]; height: number; orientation?: 'v' | 'h'; label?: string; keys?: string[] }

export function stackedBars(host: HTMLElement, opts: StackedOpts): Chart<StackedOpts> {
  let o = opts;
  const colour = (s: StackSeries, i: number) => s.colour ?? SERIES(i);
  const draw = () => {
    fillLegend(f, o.series.map((s, i) => ({ key: s.key, label: s.label, colour: colour(s, i) })));
    const w = f.width();
    if (!w) return;
    const cats = o.categories;
    const totals = cats.map((_, ci) => o.series.reduce((n, s) => n + (s.values[ci] ?? 0), 0));
    const max = Math.max(1, ...totals);
    const segs: { k: string; ci: number; si: number; a: number; b: number }[] = [];
    cats.forEach((_, ci) => {
      let acc = 0;
      o.series.forEach((s, si) => {
        const v = s.values[ci] ?? 0;
        if (v > 0) segs.push({ k: `${o.keys?.[ci] ?? cats[ci]}|${s.key}`, ci, si, a: acc, b: acc + v });
        acc += v;
      });
    });
    const lastSeg = new Map<number, number>();
    for (const s of segs) lastSeg.set(s.ci, s.si);
    const tipLines = (ci: number) => [cats[ci], ...o.series.map((s) => `${s.label}: ${compact(s.values[ci] ?? 0)}`), `Total: ${compact(totals[ci])}`];
    if ((o.orientation ?? 'v') === 'h') {
      const labelW = Math.min(150, Math.max(70, w * 0.26));
      const plotW = w - labelW - 8;
      const band = o.height / Math.max(1, cats.length);
      const bh = Math.max(3, Math.min(band * 0.64, 22));
      const scale = plotW / max;
      sk(f.layer('grid'), ticks(max).filter((v) => v <= max), (v) => String(v), 'line', (n, v) => sa(n, { x1: labelW + v * scale, x2: labelW + v * scale, y1: 0, y2: o.height }));
      sk(f.layer('ylab'), cats, (c, i) => o.keys?.[i] ?? c, 'text', (n, c, i) => {
        sa(n, { x: labelW - 8, y: band * i + band / 2 + 4, 'text-anchor': 'end' });
        setText(n, clip(c, labelW - 10));
      });
      sk(f.layer('bars'), segs, (s) => s.k, 'path', (n, s) => {
        const x = labelW + s.a * scale + (s.a > 0 ? 1 : 0);
        const wd = (s.b - s.a) * scale - (s.a > 0 ? 1 : 0) - 1;
        sa(n, { d: lastSeg.get(s.ci) === s.si ? roundedBar(x, band * s.ci + (band - bh) / 2, wd, bh, 'right', Math.min(4, bh / 2)) : `M${x},${band * s.ci + (band - bh) / 2}h${Math.max(0, wd)}v${bh}h${-Math.max(0, wd)}Z` });
        (n as SVGElement).style.fill = colour(o.series[s.si], s.si);
      });
      sk(f.layer('hit'), cats, (c, i) => o.keys?.[i] ?? c, 'rect', (n, _c, i) => {
        sa(n, { x: 0, y: band * i, width: w, height: band });
        f.tip(n, tipLines(i));
      });
    } else {
      const left = 40;
      const top = 10;
      const bottom = 22;
      const plotH = o.height - top - bottom;
      const top_ = yAxis(f, max, left, top, plotH, 4);
      const band = (w - left - 4) / Math.max(1, cats.length);
      const bw = Math.max(2, Math.min(band * 0.62, 48));
      const centres = cats.map((_, i) => left + band * i + band / 2);
      sk(f.layer('bars'), segs, (s) => s.k, 'path', (n, s) => {
        const y0 = top + plotH - (s.b / top_) * plotH;
        const hh = ((s.b - s.a) / top_) * plotH - (s.a > 0 ? 1 : 0);
        sa(n, { d: lastSeg.get(s.ci) === s.si ? roundedBar(centres[s.ci] - bw / 2, y0, bw, hh, 'up', Math.min(4, bw / 2)) : `M${centres[s.ci] - bw / 2},${y0}h${bw}v${Math.max(0, hh)}h${-bw}Z` });
        (n as SVGElement).style.fill = colour(o.series[s.si], s.si);
      });
      sk(f.layer('hit'), cats, (c, i) => o.keys?.[i] ?? c, 'rect', (n, _c, i) => {
        sa(n, { x: centres[i] - band / 2, y: top, width: band, height: plotH });
        f.tip(n, tipLines(i));
      });
      xAxis(f, cats, centres, o.height - 6);
    }
    f.setTable([o.label ?? 'Item', ...o.series.map((s) => s.label), 'Total'], cats.map((c, ci) => [c, ...o.series.map((s) => compact(s.values[ci] ?? 0)), compact(totals[ci])]));
  };
  const f = frame(host, opts.height, opts.label ?? 'Stacked bars', true, draw);
  return { update: (n) => { o = n; f.size(n.height); draw(); }, destroy: () => f.destroy() };
}

export interface DonutDatum { key: string; label: string; value: number; colour?: string }
export interface DonutOpts { data: DonutDatum[]; centreLabel: string; centreValue: string; height: number; label?: string }

export function donut(host: HTMLElement, opts: DonutOpts): Chart<DonutOpts> {
  let o = opts;
  const draw = () => {
    const colour = (d: DonutDatum, i: number) => d.colour ?? SERIES(i);
    fillLegend(f, o.data.map((d, i) => ({ key: d.key, label: d.label, colour: colour(d, i) })));
    const w = f.width();
    if (!w) return;
    const total = o.data.reduce((n, d) => n + d.value, 0);
    const cx = w / 2;
    const cy = o.height / 2;
    const R = Math.max(30, Math.min(o.height / 2 - 6, w / 2 - 6));
    const r = R * 0.62;
    let a = -Math.PI / 2;
    const arcs = o.data.map((d, i) => {
      const span = total ? (d.value / total) * Math.PI * 2 : 0;
      const out = { d, i, a0: a, a1: a + span };
      a += span;
      return out;
    }).filter((x) => x.d.value > 0);
    const pt = (rad: number, ang: number) => `${(cx + rad * Math.cos(ang)).toFixed(2)},${(cy + rad * Math.sin(ang)).toFixed(2)}`;
    sk(f.layer('bars'), arcs, (x) => x.d.key, 'path', (n, x) => {
      const gap = arcs.length > 1 ? 0.012 : 0;
      const a0 = x.a0 + gap;
      const a1 = Math.max(a0 + 0.001, x.a1 - gap);
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const full = x.a1 - x.a0 >= Math.PI * 2 - 0.0001;
      sa(n, { d: full
        ? `M${pt(R, -Math.PI / 2)}A${R},${R} 0 1 1 ${pt(R, Math.PI * 1.5 - 0.0001)}Z M${pt(r, -Math.PI / 2)}A${r},${r} 0 1 0 ${pt(r, Math.PI * 1.5 - 0.0001)}Z`
        : `M${pt(R, a0)}A${R},${R} 0 ${large} 1 ${pt(R, a1)}L${pt(r, a1)}A${r},${r} 0 ${large} 0 ${pt(r, a0)}Z`, 'fill-rule': 'evenodd' });
      (n as SVGElement).style.fill = colour(x.d, x.i);
      f.tip(n, [x.d.label, `${compact(x.d.value)} (${total ? ((x.d.value / total) * 100).toFixed(1) : 0}%)`]);
    });
    sk(f.layer('vals'), arcs.filter((x) => total && x.d.value / total >= 0.05), (x) => x.d.key, 'text', (n, x) => {
      const mid = (x.a0 + x.a1) / 2;
      const rr = (R + r) / 2;
      sa(n, { x: cx + rr * Math.cos(mid), y: cy + rr * Math.sin(mid) + 4, 'text-anchor': 'middle', class: 'fb-vz-onbar' });
      setText(n, `${Math.round((x.d.value / total) * 100)}%`);
    });
    sk(f.layer('centre'), [0, 1], (i) => String(i), 'text', (n, i) => {
      sa(n, { x: cx, y: i === 0 ? cy + 2 : cy + 20, 'text-anchor': 'middle', class: i === 0 ? 'fb-vz-big' : 'fb-vz-cap' });
      setText(n, i === 0 ? o.centreValue : clip(o.centreLabel, r * 1.6, 6.2));
    });
    f.setTable([o.label ?? 'Slice', 'Value', 'Share'], o.data.map((d) => [d.label, compact(d.value), total ? `${((d.value / total) * 100).toFixed(1)}%` : '0%']));
  };
  const f = frame(host, opts.height, opts.label ?? 'Donut', true, draw);
  return { update: (n) => { o = n; f.size(n.height); draw(); }, destroy: () => f.destroy() };
}

export interface HistOpts { values: number[]; bins: number; height: number; min?: number; max?: number; label?: string; unit?: string }

export function histogram(host: HTMLElement, opts: HistOpts): Chart<HistOpts> {
  const toBars = (o: HistOpts): BarsOpts => {
    const lo = o.min ?? Math.min(0, ...o.values);
    const hi = o.max ?? Math.max(1, ...o.values);
    const span = (hi - lo) / o.bins;
    const counts = new Array<number>(o.bins).fill(0);
    for (const v of o.values) counts[Math.min(o.bins - 1, Math.max(0, Math.floor((v - lo) / span)))] += 1;
    return {
      height: o.height,
      orientation: 'v',
      label: o.label ?? 'Range',
      unit: o.unit,
      valueLabels: true,
      format: (v) => String(Math.round(v)),
      data: counts.map((c, i) => ({ key: String(i), label: `${compact(lo + span * i)}-${compact(lo + span * (i + 1))}`, value: c })),
    };
  };
  const inner = bars(host, toBars(opts));
  return { update: (n) => inner.update(toBars(n)), destroy: () => inner.destroy() };
}

export interface DumbbellRow { label: string; a: number | null; b: number | null; aLabel: string; bLabel: string; key?: string }
export interface DumbbellOpts { rows: DumbbellRow[]; height: number; aName?: string; bName?: string; max?: number; label?: string }

export function dumbbell(host: HTMLElement, opts: DumbbellOpts): Chart<DumbbellOpts> {
  let o = opts;
  const draw = () => {
    fillLegend(f, [{ key: 'a', label: o.aName ?? 'Form app', colour: SERIES(0) }, { key: 'b', label: o.bName ?? 'Best rival', colour: SERIES(1) }]);
    const w = f.width();
    if (!w) return;
    const max = o.max ?? 100;
    const labelW = Math.min(150, Math.max(70, w * 0.26));
    const plotW = w - labelW - 12;
    const band = o.height / Math.max(1, o.rows.length);
    const x = (v: number) => labelW + (v / max) * plotW;
    const key = (r: DumbbellRow, i: number) => r.key ?? `${i}:${r.label}`;
    sk(f.layer('grid'), ticks(max).filter((v) => v <= max), (v) => String(v), 'line', (n, v) => sa(n, { x1: x(v), x2: x(v), y1: 0, y2: o.height }));
    sk(f.layer('ylab'), o.rows, key, 'text', (n, r, i) => {
      sa(n, { x: labelW - 8, y: band * i + band / 2 + 4, 'text-anchor': 'end' });
      setText(n, clip(r.label, labelW - 10));
    });
    sk(f.layer('stem'), o.rows.filter((r) => r.a !== null && r.b !== null), (r) => r.key ?? r.label, 'line', (n, r) => {
      const i = o.rows.indexOf(r);
      sa(n, { x1: x(r.a!), x2: x(r.b!), y1: band * i + band / 2, y2: band * i + band / 2 });
    });
    const dots: { k: string; v: number; i: number; s: number }[] = [];
    o.rows.forEach((r, i) => {
      if (r.b !== null) dots.push({ k: `${key(r, i)}|b`, v: r.b, i, s: 1 });
      if (r.a !== null) dots.push({ k: `${key(r, i)}|a`, v: r.a, i, s: 0 });
    });
    sk(f.layer('dots'), dots, (d) => d.k, 'circle', (n, d) => {
      sa(n, { cx: x(d.v), cy: band * d.i + band / 2, r: Math.max(3, Math.min(5, band / 3)) });
      (n as SVGElement).style.fill = SERIES(d.s);
    });
    sk(f.layer('hit'), o.rows, key, 'rect', (n, r, i) => {
      sa(n, { x: 0, y: band * i, width: w, height: band });
      const gap = r.a !== null && r.b !== null ? r.a - r.b : null;
      f.tip(n, [r.label, `${o.aName ?? 'Form app'}: ${r.aLabel}`, `${o.bName ?? 'Best rival'}: ${r.bLabel}`, ...(gap !== null ? [`Gap: ${gap >= 0 ? '+' : ''}${gap.toFixed(1)}`] : [])]);
    });
    f.setTable(['Item', o.aName ?? 'Form app', o.bName ?? 'Best rival'], o.rows.map((r) => [r.label, r.aLabel, r.bLabel]));
  };
  const f = frame(host, opts.height, opts.label ?? 'Dumbbell', true, draw);
  return { update: (n) => { o = n; f.size(n.height); draw(); }, destroy: () => f.destroy() };
}

export interface LegendOpts { items: { key: string; label: string; colour?: string }[] }

export function legend(host: HTMLElement, opts: LegendOpts): Chart<LegendOpts> {
  host.classList.add('fb-vz-legend');
  const draw = (o: LegendOpts) => {
    keyed(host, o.items, {
      key: (i) => i.key,
      create: (i) => h('span', { class: 'fb-vz-chip' }, h('i', { 'aria-hidden': 'true' }), h('span', { text: i.label })),
      update: (node, i) => setText(node.lastElementChild, i.label),
    });
    Array.from(host.children).forEach((n, idx) => ((n.firstElementChild as HTMLElement).style.background = o.items[idx].colour ?? SERIES(idx)));
  };
  draw(opts);
  return { update: draw, destroy: () => host.replaceChildren() };
}
