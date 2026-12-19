import './testing.charts.css';
import { h, setAttr } from '../../ui/dom';

const SVG = 'http://www.w3.org/2000/svg';

export interface Chart<O> {
  update(opts: O): void;
  destroy(): void;
}

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if ((k === 'fill' || k === 'stroke') && String(v).startsWith('var(')) el.style.setProperty(k, String(v));
    else el.setAttribute(k, String(v));
  }
  return el;
}

const FALLBACK = ['var(--accent)', 'var(--fb-rival)', 'var(--fb-part)', 'var(--fb-none)', 'var(--fb-full)', 'var(--ink-faint)'];

function colour(i: number): string {
  return `var(--fb-series-${(i % 10) + 1}, ${FALLBACK[i % FALLBACK.length]})`;
}

function niceMax(v: number): number {
  if (v <= 0) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return Math.max(4, m * p);
  return v;
}

function fmt(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

type TipLine = [string | null, string, string | null];

interface Frame {
  host: HTMLElement;
  svg: SVGSVGElement;
  tip: HTMLElement;
  table: HTMLTableElement;
  width(): number;
  tipAt(x: number, y: number, lines: TipLine[]): void;
  tipOff(): void;
  setTable(head: string[], rows: (string | number)[][]): void;
  destroy(): void;
}

function frame(host: HTMLElement, height: number, kind: string, onResize: () => void): Frame {
  host.classList.add('fbc', `fbc-${kind}`);
  host.style.setProperty('--fbc-h', `${height}px`);
  const svg = s('svg', { class: 'fbc-svg', role: 'img', 'aria-hidden': 'true' });
  const tip = h('div', { class: 'fbc-tip', role: 'status' });
  tip.hidden = true;
  const table = h('table', { class: 'fbc-sr' });
  host.append(svg, tip, table);
  let last = 0;
  const ro = new ResizeObserver(() => {
    const w = Math.round(host.clientWidth);
    if (w && w !== last) {
      last = w;
      onResize();
    }
  });
  ro.observe(host);
  return {
    host, svg, tip, table,
    width: () => Math.max(120, Math.round(host.clientWidth) || 600),
    tipAt(x, y, lines) {
      const rows = lines.map(([sw, label, value]) =>
        h('div', { class: 'fbc-tip-row' }, sw ? h('i', { class: 'fbc-chip', style: `background:${sw}` }) : null, h('span', { text: label }), value !== null ? h('b', { text: value }) : null));
      tip.replaceChildren(...rows);
      tip.hidden = false;
      const w = host.clientWidth;
      const tw = tip.offsetWidth;
      tip.style.transform = `translate(${Math.round(Math.min(Math.max(0, x + 12), Math.max(0, w - tw)))}px, ${Math.round(Math.max(0, y - 12))}px)`;
    },
    tipOff() {
      tip.hidden = true;
    },
    setTable(head, rows) {
      table.replaceChildren(h('thead', null, h('tr', null, head.map((t) => h('th', { text: t })))), h('tbody', null, rows.map((r) => h('tr', null, r.map((c) => h('td', { text: String(c) }))))));
    },
    destroy() {
      ro.disconnect();
      svg.remove();
      tip.remove();
      table.remove();
    },
  };
}

function grid(g: SVGGElement, x0: number, x1: number, y: (v: number) => number, max: number, ticks = 4): void {
  for (let i = 0; i <= ticks; i++) {
    const v = (max / ticks) * i;
    const yy = Math.round(y(v)) + 0.5;
    g.append(s('line', { class: i === 0 ? 'fbc-base' : 'fbc-grid', x1: x0, x2: x1, y1: yy, y2: yy }));
    const t = s('text', { class: 'fbc-axis', x: x0 - 6, y: yy + 4, 'text-anchor': 'end' });
    t.textContent = fmt(v);
    g.append(t);
  }
}

function topRound(x: number, y: number, w: number, hgt: number, r: number): string {
  const rr = Math.min(r, w / 2, hgt);
  return `M${x},${y + hgt}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + hgt}Z`;
}

function rightRound(x: number, y: number, w: number, hgt: number, r: number): string {
  const rr = Math.min(r, hgt / 2, w);
  return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + hgt - rr}Q${x + w},${y + hgt} ${x + w - rr},${y + hgt}H${x}Z`;
}

export interface BarsOpts { data: { label: string; value: number }[]; height: number; orientation: 'v' | 'h'; valueLabels?: boolean; format?: (v: number) => string; max?: number }
export function bars(host: HTMLElement, opts: BarsOpts): Chart<BarsOpts> {
  let o = opts;
  const f = frame(host, o.height, 'bars', () => draw());
  const draw = (): void => {
    const w = f.width();
    const hh = o.height;
    const show = o.format ?? fmt;
    f.svg.setAttribute('viewBox', `0 0 ${w} ${hh}`);
    f.svg.replaceChildren();
    const g = s('g');
    f.svg.append(g);
    const max = o.max ?? niceMax(Math.max(0, ...o.data.map((d) => d.value)));
    if (o.orientation === 'h') {
      const labelW = Math.min(140, Math.round(w * 0.34));
      const valW = o.valueLabels ? 64 : 8;
      const row = o.data.length ? Math.min(30, hh / o.data.length) : 30;
      const barH = Math.max(6, Math.min(14, row - 12));
      const span = Math.max(10, w - labelW - valW);
      o.data.forEach((d, i) => {
        const y = i * row + (row - barH) / 2;
        const bw = Math.max(d.value > 0 ? 3 : 0, (d.value / max) * span);
        const lab = s('text', { class: 'fbc-label', x: labelW - 10, y: y + barH / 2 + 4, 'text-anchor': 'end' });
        lab.textContent = d.label;
        g.append(s('rect', { class: 'fbc-track', x: labelW, y, width: span, height: barH, rx: 3 }), lab);
        const bar = s('path', { class: 'fbc-mark', d: rightRound(labelW, y, bw, barH, 4), fill: colour(0), tabindex: 0 });
        g.append(bar);
        if (o.valueLabels) {
          const t = s('text', { class: 'fbc-value', x: w - 4, y: y + barH / 2 + 4, 'text-anchor': 'end' });
          t.textContent = show(d.value);
          g.append(t);
        }
        const hit = s('rect', { class: 'fbc-hit', x: 0, y: i * row, width: w, height: row });
        const on = (): void => f.tipAt(labelW + bw, y, [[colour(0), d.label, show(d.value)]]);
        hit.addEventListener('pointerenter', on);
        hit.addEventListener('pointerleave', () => f.tipOff());
        bar.addEventListener('focus', on);
        bar.addEventListener('blur', () => f.tipOff());
        g.append(hit);
      });
    } else {
      const left = 36;
      const bottom = 22;
      const y = (v: number): number => 6 + (hh - bottom - 6) * (1 - v / max);
      grid(g, left, w, y, max);
      const slot = (w - left) / Math.max(1, o.data.length);
      const bw = Math.max(2, Math.min(28, slot - 4));
      o.data.forEach((d, i) => {
        const x = left + i * slot + (slot - bw) / 2;
        g.append(s('path', { class: 'fbc-mark', d: topRound(x, y(d.value), bw, y(0) - y(d.value), 4), fill: colour(0) }));
        const hit = s('rect', { class: 'fbc-hit', x: left + i * slot, y: 0, width: slot, height: hh });
        hit.addEventListener('pointerenter', () => f.tipAt(x, y(d.value), [[colour(0), d.label, show(d.value)]]));
        hit.addEventListener('pointerleave', () => f.tipOff());
        g.append(hit);
      });
    }
    f.setTable(['Label', 'Value'], o.data.map((d) => [d.label, show(d.value)]));
  };
  draw();
  return { update(n) { o = n; draw(); }, destroy: () => f.destroy() };
}

export interface Series { key: string; label: string; values: number[]; area?: boolean }
export interface StackedOpts { categories: string[]; series: Series[]; height: number; orientation?: 'v' | 'h' }
export function stackedBars(host: HTMLElement, opts: StackedOpts): Chart<StackedOpts> {
  let o = opts;
  const f = frame(host, o.height, 'stacked', () => draw());
  const draw = (): void => {
    const w = f.width();
    const hh = o.height;
    f.svg.setAttribute('viewBox', `0 0 ${w} ${hh}`);
    f.svg.replaceChildren();
    const g = s('g');
    f.svg.append(g);
    const totals = o.categories.map((_, i) => o.series.reduce((a, se) => a + (se.values[i] ?? 0), 0));
    const max = niceMax(Math.max(0, ...totals));
    const left = 36;
    const bottom = 34;
    const y = (v: number): number => 6 + (hh - bottom - 6) * (1 - v / max);
    grid(g, left, w, y, max);
    const slot = (w - left) / Math.max(1, o.categories.length);
    const bw = Math.max(4, Math.min(36, slot * 0.56));
    let prefix = 0;
    const first = o.categories[0] ?? '';
    while (o.categories.length > 1 && prefix < first.length && o.categories.every((c) => c.length > prefix + 2 && c[prefix] === first[prefix])) prefix++;
    o.categories.forEach((cat, i) => {
      const x = left + i * slot + (slot - bw) / 2;
      let acc = 0;
      const live = o.series.map((se, k) => ({ se, k, v: se.values[i] ?? 0 })).filter((p) => p.v > 0);
      live.forEach((p, n) => {
        const y0 = y(acc);
        const y1 = y(acc + p.v);
        acc += p.v;
        const gap = n < live.length - 1 ? 2 : 0;
        const top = n === live.length - 1;
        const hgt = Math.max(1, y0 - y1 - gap);
        g.append(top ? s('path', { class: 'fbc-mark', d: topRound(x, y1, bw, hgt, 4), fill: colour(p.k) })
          : s('rect', { class: 'fbc-mark', x, y: y1 + gap, width: bw, height: hgt, fill: colour(p.k) }));
      });
      const lab = s('text', { class: 'fbc-axis', x: x + bw / 2, y: hh - bottom + 16, 'text-anchor': 'middle' });
      const maxChars = Math.max(3, Math.floor(slot / 7));
      const short = o.categories.some((c) => c.length > maxChars) ? cat.slice(prefix) : cat;
      lab.textContent = short.length > maxChars ? `${short.slice(0, maxChars - 1)}.` : short;
      g.append(lab);
      const hit = s('rect', { class: 'fbc-hit', x: left + i * slot, y: 0, width: slot, height: hh });
      hit.addEventListener('pointerenter', () => f.tipAt(x + bw, y(totals[i]), [[null, cat, fmt(totals[i])] as TipLine,
        ...o.series.map((se, k) => [colour(k), se.label, fmt(se.values[i] ?? 0)] as TipLine)]));
      hit.addEventListener('pointerleave', () => f.tipOff());
      g.append(hit);
    });
    f.setTable(['Category', ...o.series.map((se) => se.label), 'Total'], o.categories.map((c, i) => [c, ...o.series.map((se) => se.values[i] ?? 0), totals[i]]));
  };
  draw();
  return { update(n) { o = n; draw(); }, destroy: () => f.destroy() };
}

export interface DonutOpts { data: { key: string; label: string; value: number }[]; centreLabel: string; centreValue: string; height: number }
export function donut(host: HTMLElement, opts: DonutOpts): Chart<DonutOpts> {
  let o = opts;
  const f = frame(host, o.height, 'donut', () => draw());
  const draw = (): void => {
    const w = f.width();
    const hh = o.height;
    f.svg.setAttribute('viewBox', `0 0 ${w} ${hh}`);
    f.svg.replaceChildren();
    const cx = w / 2;
    const cy = hh / 2;
    const r = Math.min(w, hh) / 2 - 26;
    const rin = r * 0.66;
    const total = o.data.reduce((a, d) => a + d.value, 0);
    const g = s('g');
    f.svg.append(g);
    g.append(s('circle', { class: 'fbc-track-ring', cx, cy, r: (r + rin) / 2, 'stroke-width': r - rin }));
    let a0 = -Math.PI / 2;
    o.data.forEach((d, i) => {
      if (!total || d.value <= 0) return;
      const sweep = (d.value / total) * Math.PI * 2;
      const pad = o.data.filter((x) => x.value > 0).length > 1 ? 0.012 : 0;
      const a1 = a0 + sweep;
      const s0 = a0 + pad;
      const s1 = Math.max(s0 + 0.001, a1 - pad);
      const large = s1 - s0 > Math.PI ? 1 : 0;
      const p = (rad: number, a: number): string => `${(cx + rad * Math.cos(a)).toFixed(2)},${(cy + rad * Math.sin(a)).toFixed(2)}`;
      const d0 = sweep >= Math.PI * 2 - 0.001
        ? `M${p(r, 0)}A${r},${r} 0 1 1 ${p(r, Math.PI)}A${r},${r} 0 1 1 ${p(r, 0)}M${p(rin, 0)}A${rin},${rin} 0 1 0 ${p(rin, Math.PI)}A${rin},${rin} 0 1 0 ${p(rin, 0)}Z`
        : `M${p(r, s0)}A${r},${r} 0 ${large} 1 ${p(r, s1)}L${p(rin, s1)}A${rin},${rin} 0 ${large} 0 ${p(rin, s0)}Z`;
      const seg = s('path', { class: 'fbc-mark', d: d0, fill: colour(i), 'fill-rule': 'evenodd', tabindex: 0 });
      const mid = (a0 + a1) / 2;
      const share = Math.round((d.value / total) * 100);
      const on = (): void => f.tipAt(cx + r * Math.cos(mid), cy + r * Math.sin(mid), [[colour(i), d.label, `${fmt(d.value)} (${share}%)`]]);
      seg.addEventListener('pointerenter', on);
      seg.addEventListener('pointerleave', () => f.tipOff());
      seg.addEventListener('focus', on);
      seg.addEventListener('blur', () => f.tipOff());
      g.append(seg);
      if (share >= 5) {
        const t = s('text', { class: 'fbc-value', x: cx + (r + 14) * Math.cos(mid), y: cy + (r + 14) * Math.sin(mid) + 4, 'text-anchor': Math.cos(mid) > 0.2 ? 'start' : Math.cos(mid) < -0.2 ? 'end' : 'middle' });
        t.textContent = `${share}%`;
        g.append(t);
      }
      a0 = a1;
    });
    const v = s('text', { class: 'fbc-centre-value', x: cx, y: cy + 4, 'text-anchor': 'middle' });
    v.textContent = o.centreValue;
    const l = s('text', { class: 'fbc-centre-label', x: cx, y: cy + 22, 'text-anchor': 'middle' });
    l.textContent = o.centreLabel;
    g.append(v, l);
    f.setTable(['Part', 'Value', 'Share'], o.data.map((d) => [d.label, d.value, total ? `${Math.round((d.value / total) * 100)}%` : '0%']));
  };
  draw();
  return { update(n) { o = n; draw(); }, destroy: () => f.destroy() };
}

export interface LinesOpts { x: string[]; series: Series[]; height: number }
export function lines(host: HTMLElement, opts: LinesOpts): Chart<LinesOpts> {
  let o = opts;
  const f = frame(host, o.height, 'lines', () => draw());
  const draw = (): void => {
    const w = f.width();
    const hh = o.height;
    f.svg.setAttribute('viewBox', `0 0 ${w} ${hh}`);
    f.svg.replaceChildren();
    const g = s('g');
    f.svg.append(g);
    const max = niceMax(Math.max(0, ...o.series.flatMap((se) => se.values)));
    const left = 36;
    const right = 8;
    const bottom = 24;
    const y = (v: number): number => 8 + (hh - bottom - 8) * (1 - v / max);
    grid(g, left, w - right, y, max);
    const n = Math.max(1, o.x.length - 1);
    const x = (i: number): number => left + ((w - left - right) * i) / n;
    const every = Math.max(1, Math.ceil(o.x.length / Math.max(2, Math.floor((w - left) / 64))));
    o.x.forEach((lab, i) => {
      if (i % every && i !== o.x.length - 1) return;
      if (i !== o.x.length - 1 && o.x.length - 1 - i < every) return;
      const t = s('text', { class: 'fbc-axis', x: x(i), y: hh - 6, 'text-anchor': i === 0 ? 'start' : i === o.x.length - 1 ? 'end' : 'middle' });
      t.textContent = lab;
      g.append(t);
    });
    o.series.forEach((se, k) => {
      const d = se.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
      if (se.area) g.append(s('path', { class: 'fbc-area', d: `${d}L${x(se.values.length - 1)},${y(0)}L${x(0)},${y(0)}Z`, fill: colour(k) }));
      g.append(s('path', { class: 'fbc-line', d, stroke: colour(k) }));
    });
    const cross = s('line', { class: 'fbc-cross', x1: 0, x2: 0, y1: 8, y2: y(0), visibility: 'hidden' });
    const dots = o.series.map((_, k) => s('circle', { class: 'fbc-dot', r: 4, fill: colour(k), visibility: 'hidden' }));
    g.append(cross, ...dots);
    const hit = s('rect', { class: 'fbc-hit', x: left, y: 0, width: Math.max(1, w - left - right), height: hh });
    hit.addEventListener('pointermove', (e) => {
      const box = f.svg.getBoundingClientRect();
      const px = ((e.clientX - box.left) / box.width) * w;
      const i = Math.max(0, Math.min(o.x.length - 1, Math.round(((px - left) / (w - left - right)) * n)));
      setAttr(cross, 'x1', String(x(i)));
      setAttr(cross, 'x2', String(x(i)));
      setAttr(cross, 'visibility', 'visible');
      dots.forEach((dot, k) => {
        dot.setAttribute('cx', String(x(i)));
        dot.setAttribute('cy', String(y(o.series[k].values[i] ?? 0)));
        dot.setAttribute('visibility', 'visible');
      });
      f.tipAt(x(i), y(Math.max(...o.series.map((se) => se.values[i] ?? 0))), [[null, o.x[i] ?? '', null] as TipLine,
        ...o.series.map((se, k) => [colour(k), se.label, fmt(se.values[i] ?? 0)] as TipLine)]);
    });
    hit.addEventListener('pointerleave', () => {
      cross.setAttribute('visibility', 'hidden');
      dots.forEach((dot) => dot.setAttribute('visibility', 'hidden'));
      f.tipOff();
    });
    g.append(hit);
    f.setTable(['Date', ...o.series.map((se) => se.label)], o.x.map((d, i) => [d, ...o.series.map((se) => se.values[i] ?? 0)]));
  };
  draw();
  return { update(n) { o = n; draw(); }, destroy: () => f.destroy() };
}
