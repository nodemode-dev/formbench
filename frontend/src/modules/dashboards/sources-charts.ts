import { h, setText } from '../../ui/dom';

export interface ChartHandle<O> { update(opts: O): void; destroy(): void }

const NS = 'http://www.w3.org/2000/svg';

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

export function series(i: number): string {
  return `var(--fb-src-s${(i % 10) + 1})`;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

export function compact(n: number): string {
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(Math.abs(n) >= 10000 ? 0 : 1).replace(/\.0$/, '')}K`;
  return String(Math.round(n * 10) / 10);
}

const fmt = (n: number): string => n.toLocaleString('en-US');

function frame<O extends { height: number }>(host: HTMLElement, opts: O, draw: (svg: SVGSVGElement, w: number, o: O) => void,
  table: (o: O) => { head: string[]; rows: (string | number)[][] }, caption: string): ChartHandle<O> {
  host.classList.add('src-chart');
  host.style.blockSize = `${opts.height}px`;
  const svg = s('svg', { class: 'src-chart-svg', height: opts.height, role: 'img', 'aria-label': caption });
  const tip = h('div', { class: 'src-tip', role: 'status', hidden: true });
  const sr = h('table', { class: 'src-sr' });
  host.append(svg, tip, sr);
  let current = opts;
  let width = 0;
  const paint = (): void => {
    width = host.clientWidth;
    if (width <= 0) return;
    svg.setAttribute('width', String(width));
    svg.setAttribute('viewBox', `0 0 ${width} ${current.height}`);
    svg.replaceChildren();
    draw(svg, width, current);
  };
  const fillTable = (): void => {
    const t = table(current);
    sr.replaceChildren(h('caption', { text: caption }), h('thead', null, h('tr', null, t.head.map((c) => h('th', { scope: 'col', text: c })))),
      h('tbody', null, t.rows.map((r) => h('tr', null, r.map((c) => h('td', { text: typeof c === 'number' ? fmt(c) : c }))))));
  };
  const place = (x: number, y: number, text: string): void => {
    setText(tip, text);
    tip.hidden = false;
    const tw = tip.offsetWidth;
    const left = Math.max(0, Math.min(host.clientWidth - tw, x - tw / 2));
    tip.style.transform = `translate(${left}px, ${Math.max(0, y - tip.offsetHeight - 10)}px)`;
  };
  svg.addEventListener('pointermove', (e) => {
    const mark = (e.target as Element).closest('[data-tip]');
    if (!mark) { tip.hidden = true; return; }
    const r = host.getBoundingClientRect();
    place(e.clientX - r.left, e.clientY - r.top, mark.getAttribute('data-tip') ?? '');
  });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  svg.addEventListener('focusin', (e) => {
    const mark = (e.target as Element).closest('[data-tip]');
    if (!mark) return;
    const r = host.getBoundingClientRect();
    const b = mark.getBoundingClientRect();
    place(b.left + b.width / 2 - r.left, b.top - r.top, mark.getAttribute('data-tip') ?? '');
  });
  svg.addEventListener('focusout', () => { tip.hidden = true; });
  const ro = new ResizeObserver(() => { if (host.clientWidth !== width) paint(); });
  ro.observe(host);
  paint();
  fillTable();
  return {
    update(next) {
      current = next;
      host.style.blockSize = `${next.height}px`;
      svg.setAttribute('height', String(next.height));
      paint();
      fillTable();
    },
    destroy() {
      ro.disconnect();
      host.replaceChildren();
    },
  };
}

function yAxis(svg: SVGSVGElement, left: number, right: number, top: number, bottom: number, max: number): (v: number) => number {
  const y = (v: number): number => bottom - (v / max) * (bottom - top);
  for (let i = 0; i <= 4; i += 1) {
    const v = (max / 4) * i;
    svg.append(s('line', { class: 'src-gridline', x1: left, x2: right, y1: y(v), y2: y(v) }), s('text', { class: 'src-axis', x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, compact(v)));
  }
  return y;
}

export interface SparkOpts { values: number[]; height: number }
export function sparkArea(host: HTMLElement, opts: SparkOpts): ChartHandle<SparkOpts> {
  return frame(host, opts, (svg, w, o) => {
    const n = o.values.length;
    if (n < 2) return;
    const max = Math.max(1, ...o.values);
    const pts = o.values.map((v, i) => [(i / (n - 1)) * w, o.height - 2 - (v / max) * (o.height - 6)]);
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
    svg.append(s('path', { class: 'src-spark-area', d: `${line}L${w} ${o.height}L0 ${o.height}Z` }), s('path', { class: 'src-spark-line', d: line }));
  }, (o) => ({ head: ['Point', 'Value'], rows: o.values.map((v, i) => [String(i + 1), v]) }), 'Trend');
}

export interface BarsOpts { data: { label: string; value: number }[]; height: number; orientation: 'v' | 'h'; valueLabels?: boolean }
export function bars(host: HTMLElement, opts: BarsOpts): ChartHandle<BarsOpts> {
  return frame(host, opts, (svg, w, o) => {
    const n = o.data.length;
    if (!n) return;
    const max = niceMax(Math.max(...o.data.map((d) => d.value)));
    if (o.orientation === 'h') {
      const labelW = Math.min(220, Math.round(w * 0.38));
      const valueW = o.valueLabels ? 52 : 8;
      const rowH = o.height / n;
      const barH = Math.max(6, Math.min(22, rowH * 0.62));
      const span = w - labelW - valueW;
      o.data.forEach((d, i) => {
        const cy = rowH * i + rowH / 2;
        const bw = Math.max(2, (d.value / max) * span);
        const g = s('g', { 'data-tip': `${d.label}: ${fmt(d.value)}`, tabindex: 0, class: 'src-mark' });
        const label = s('text', { class: 'src-label', x: labelW - 10, y: cy + 4, 'text-anchor': 'end' }, d.label.length > 30 ? `${d.label.slice(0, 29)}...` : d.label);
        const bar = s('rect', { x: labelW, y: cy - barH / 2, width: bw, height: barH, rx: 3 });
        bar.style.fill = series(0);
        g.append(label, bar);
        if (o.valueLabels) g.append(s('text', { class: 'src-value', x: labelW + bw + 6, y: cy + 4 }, fmt(d.value)));
        svg.append(g);
      });
      return;
    }
    const left = 40;
    const bottom = o.height - 22;
    const y = yAxis(svg, left, w, 8, bottom, max);
    const slot = (w - left) / n;
    o.data.forEach((d, i) => {
      const bar = s('rect', { x: left + slot * i + slot * 0.15, y: y(d.value), width: slot * 0.7, height: bottom - y(d.value), rx: 2, tabindex: 0, class: 'src-mark', 'data-tip': `${d.label}: ${fmt(d.value)}` });
      bar.style.fill = series(0);
      svg.append(bar);
    });
  }, (o) => ({ head: ['Label', 'Value'], rows: o.data.map((d) => [d.label, d.value]) }), 'Bar chart');
}

export interface StackedOpts { categories: string[]; series: { key: string; label: string; values: number[] }[]; height: number; orientation?: 'v' | 'h' }
export function stackedBars(host: HTMLElement, opts: StackedOpts): ChartHandle<StackedOpts> {
  return frame(host, opts, (svg, w, o) => {
    const n = o.categories.length;
    if (!n) return;
    const totals = o.categories.map((_, i) => o.series.reduce((t, sr) => t + (sr.values[i] ?? 0), 0));
    const max = niceMax(Math.max(...totals));
    const left = 44;
    const bottom = o.height - 78;
    const y = yAxis(svg, left, w, 8, bottom, max);
    const slot = (w - left) / n;
    const bw = Math.max(3, Math.min(28, slot * 0.68));
    o.categories.forEach((cat, i) => {
      const parts = o.series.map((sr) => `${sr.label} ${fmt(sr.values[i] ?? 0)}`).join(', ');
      const g = s('g', { class: 'src-mark', tabindex: 0, 'data-tip': `${cat}: ${parts}` });
      const x = left + slot * i + (slot - bw) / 2;
      let acc = 0;
      o.series.forEach((sr, k) => {
        const v = sr.values[i] ?? 0;
        if (v <= 0) return;
        const rect = s('rect', { x, y: y(acc + v), width: bw, height: Math.max(1, y(acc) - y(acc + v)) });
        rect.style.fill = series(k);
        g.append(rect);
        acc += v;
      });
      g.append(s('rect', { class: 'src-hit', x: left + slot * i, y: 8, width: slot, height: bottom - 8 }));
      svg.append(g);
      const lx = x + bw / 2;
      svg.append(s('text', { class: 'src-axis', x: lx, y: bottom + 12, 'text-anchor': 'end', transform: `rotate(-50 ${lx} ${bottom + 12})` }, cat));
    });
  }, (o) => ({ head: ['Category', ...o.series.map((sr) => sr.label)], rows: o.categories.map((c, i) => [c, ...o.series.map((sr) => sr.values[i] ?? 0)]) }), 'Stacked bar chart');
}

export interface DonutOpts { data: { key: string; label: string; value: number }[]; centreLabel: string; centreValue: string; height: number }
export function donut(host: HTMLElement, opts: DonutOpts): ChartHandle<DonutOpts> {
  return frame(host, opts, (svg, w, o) => {
    const total = o.data.reduce((t, d) => t + d.value, 0);
    if (!total) return;
    const cx = w / 2;
    const cy = o.height / 2;
    const r = Math.min(w, o.height) / 2 - 6;
    const r0 = r * 0.62;
    let a = -Math.PI / 2;
    const pt = (rad: number, ang: number): string => `${(cx + rad * Math.cos(ang)).toFixed(2)} ${(cy + rad * Math.sin(ang)).toFixed(2)}`;
    o.data.forEach((d, i) => {
      if (d.value <= 0) return;
      const sweep = (d.value / total) * Math.PI * 2;
      const b = a + Math.min(sweep, Math.PI * 2 - 0.0001);
      const large = sweep > Math.PI ? 1 : 0;
      const share = d.value / total;
      const path = s('path', { class: 'src-mark src-arc', tabindex: 0, 'data-tip': `${d.label}: ${fmt(d.value)} (${(share * 100).toFixed(1)}%)`,
        d: `M${pt(r, a)}A${r} ${r} 0 ${large} 1 ${pt(r, b)}L${pt(r0, b)}A${r0} ${r0} 0 ${large} 0 ${pt(r0, a)}Z` });
      path.style.fill = series(i);
      svg.append(path);
      if (share >= 0.05) {
        const mid = a + sweep / 2;
        const [lx, ly] = pt((r + r0) / 2, mid).split(' ');
        svg.append(s('text', { class: 'src-arc-label', x: lx, y: Number(ly) + 4, 'text-anchor': 'middle' }, `${Math.round(share * 100)}%`));
      }
      a += sweep;
    });
    svg.append(s('text', { class: 'src-centre-value', x: cx, y: cy + 2, 'text-anchor': 'middle' }, o.centreValue),
      s('text', { class: 'src-centre-label', x: cx, y: cy + 22, 'text-anchor': 'middle' }, o.centreLabel));
  }, (o) => ({ head: ['Part', 'Value'], rows: o.data.map((d) => [d.label, d.value]) }), 'Donut chart');
}

export interface HistogramOpts { values: number[]; bins: number; height: number; max?: number; threshold?: { value: number; label: string }; unit?: string }
export function histogram(host: HTMLElement, opts: HistogramOpts): ChartHandle<HistogramOpts> {
  const binsOf = (o: HistogramOpts): { from: number; to: number; count: number; over: boolean }[] => {
    const top = o.max ?? Math.max(1, ...o.values);
    const step = top / o.bins;
    const out = Array.from({ length: o.bins }, (_, i) => ({ from: step * i, to: step * (i + 1), count: 0, over: false }));
    if (o.max !== undefined) out.push({ from: top, to: top + step, count: 0, over: true });
    for (const v of o.values) {
      const i = v >= top ? (o.max !== undefined ? o.bins : o.bins - 1) : Math.floor(v / step);
      out[Math.max(0, i)].count += 1;
    }
    return out;
  };
  const unit = (o: HistogramOpts): string => (o.unit ? ` ${o.unit}` : '');
  return frame(host, opts, (svg, w, o) => {
    const bins = binsOf(o);
    const max = niceMax(Math.max(...bins.map((b) => b.count)));
    const left = 44;
    const bottom = o.height - 24;
    const y = yAxis(svg, left, w, 22, bottom, max);
    const slot = (w - left) / bins.length;
    const xOf = (v: number): number => left + (v / (bins[0].to - bins[0].from)) * slot;
    bins.forEach((b, i) => {
      const label = b.over ? `${compact(b.from)}+${unit(o)}` : `${compact(b.from)} to ${compact(b.to)}${unit(o)}`;
      const stale = o.threshold !== undefined && b.from >= o.threshold.value;
      const bar = s('rect', { class: `src-mark${stale ? ' is-over' : ''}`, tabindex: 0, x: left + slot * i + 1, y: y(b.count), width: Math.max(1, slot - 2), height: bottom - y(b.count), rx: 2, 'data-tip': `${label}: ${fmt(b.count)}` });
      bar.style.fill = stale ? 'var(--fb-src-warn, var(--fb-none))' : series(0);
      svg.append(bar);
      const every = Math.ceil(bins.length / Math.max(2, Math.floor((w - left) / 56)));
      if (i % every === 0 || b.over) svg.append(s('text', { class: 'src-axis', x: left + slot * i + (b.over ? slot / 2 : 0), y: bottom + 16, 'text-anchor': b.over ? 'middle' : 'start' }, b.over ? `${compact(b.from)}+` : compact(b.from)));
    });
    if (o.threshold) {
      const tx = xOf(o.threshold.value);
      svg.append(s('line', { class: 'src-threshold', x1: tx, x2: tx, y1: 14, y2: bottom }), s('text', { class: 'src-threshold-label', x: tx + 6, y: 14 }, o.threshold.label));
    }
  }, (o) => ({ head: ['Range', 'Count'], rows: binsOf(o).map((b) => [b.over ? `${compact(b.from)}+${unit(o)}` : `${compact(b.from)} to ${compact(b.to)}${unit(o)}`, b.count]) }), 'Histogram');
}

