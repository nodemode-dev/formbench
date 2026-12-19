import { h } from '../../ui/dom';
import './rivals-charts.css';

const NS = 'http://www.w3.org/2000/svg';

export interface Chart<O> {
  update(opts: O): void;
  destroy(): void;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

function fmt(v: number): string {
  return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function frame<O extends { height: number }>(host: HTMLElement, opts: O, draw: (s: SVGSVGElement, w: number, o: O, tip: (html: string | null, x?: number, y?: number) => void) => void, table: (o: O) => string[][]): Chart<O> {
  let current = opts;
  host.classList.add('ch-host');
  host.style.blockSize = `${opts.height}px`;
  const s = svg('svg', { class: 'ch-svg', role: 'img' });
  const tipEl = h('div', { class: 'ch-tip', hidden: true });
  const hidden = h('table', { class: 'sr-only' });
  host.append(s, tipEl, hidden);
  const tip = (html: string | null, x = 0, y = 0) => {
    if (html === null) {
      tipEl.hidden = true;
      return;
    }
    tipEl.innerHTML = html;
    tipEl.hidden = false;
    const w = host.clientWidth;
    const left = Math.min(Math.max(x + 12, 0), Math.max(0, w - tipEl.offsetWidth - 4));
    tipEl.style.transform = `translate(${left}px, ${Math.max(0, y - tipEl.offsetHeight - 8)}px)`;
  };
  let lastW = -1;
  const render = (force: boolean) => {
    const w = Math.floor(host.clientWidth);
    if (!force && w === lastW) return;
    lastW = w;
    if (w <= 0) return;
    s.setAttribute('viewBox', `0 0 ${w} ${current.height}`);
    s.setAttribute('width', String(w));
    s.setAttribute('height', String(current.height));
    s.replaceChildren();
    draw(s, w, current, tip);
  };
  const fillTable = () => {
    const rows = table(current);
    hidden.replaceChildren(...rows.map((r, i) => h('tr', null, r.map((c) => h(i === 0 ? 'th' : 'td', { text: c })))));
  };
  const ro = new ResizeObserver(() => render(false));
  ro.observe(host);
  render(true);
  fillTable();
  return {
    update(next) {
      current = next;
      host.style.blockSize = `${next.height}px`;
      render(true);
      fillTable();
    },
    destroy() {
      ro.disconnect();
      s.remove();
      tipEl.remove();
      hidden.remove();
    },
  };
}

function hover(el: SVGElement, tip: (html: string | null, x?: number, y?: number) => void, html: string): void {
  el.setAttribute('tabindex', '0');
  const at = (e: MouseEvent | FocusEvent) => {
    const host = (el.ownerSVGElement ?? (el as SVGSVGElement)).getBoundingClientRect();
    if (e instanceof MouseEvent) tip(html, e.clientX - host.left, e.clientY - host.top);
    else {
      const r = el.getBoundingClientRect();
      tip(html, r.left - host.left + r.width / 2, r.top - host.top);
    }
  };
  el.addEventListener('mousemove', at);
  el.addEventListener('focus', at);
  el.addEventListener('mouseleave', () => tip(null));
  el.addEventListener('blur', () => tip(null));
}

const FALLBACK = ['var(--accent)', '#6f9be0', '#6fd29b', '#e7b553', '#f08ab8', '#5fd3d0', '#c4a47c', '#a3a3b3', '#9b87f5', '#f08a7c'];

export function series(i: number): string {
  const n = i % 10;
  return `var(--fb-series-${n + 1}, ${FALLBACK[n]})`;
}

export interface DonutOpts {
  data: { key: string; label: string; value: number; color?: string }[];
  centreLabel: string;
  centreValue: string;
  height: number;
}

export function donut(host: HTMLElement, opts: DonutOpts): Chart<DonutOpts> {
  return frame(host, opts, (s, w, o, tip) => {
    const total = o.data.reduce((a, d) => a + d.value, 0);
    const r = Math.max(10, Math.min(w, o.height) / 2 - 30);
    const inner = r * 0.64;
    const cx = w / 2;
    const cy = o.height / 2;
    let a0 = -Math.PI / 2;
    o.data.forEach((d, i) => {
      if (!total || d.value <= 0) return;
      const sweep = (d.value / total) * Math.PI * 2;
      const a1 = a0 + sweep;
      const large = sweep > Math.PI ? 1 : 0;
      const p = (rad: number, a: number) => `${cx + rad * Math.cos(a)} ${cy + rad * Math.sin(a)}`;
      const full = sweep >= Math.PI * 2 - 1e-6;
      const dpath = full
        ? `M ${p(r, a0)} A ${r} ${r} 0 1 1 ${p(r, a0 + Math.PI)} A ${r} ${r} 0 1 1 ${p(r, a0)} M ${p(inner, a0)} A ${inner} ${inner} 0 1 0 ${p(inner, a0 + Math.PI)} A ${inner} ${inner} 0 1 0 ${p(inner, a0)} Z`
        : `M ${p(r, a0)} A ${r} ${r} 0 ${large} 1 ${p(r, a1)} L ${p(inner, a1)} A ${inner} ${inner} 0 ${large} 0 ${p(inner, a0)} Z`;
      const arc = svg('path', { d: dpath, class: 'ch-arc', 'fill-rule': 'evenodd' });
      arc.style.fill = d.color ?? series(i);
      hover(arc, tip, `<b>${d.label}</b><span>${fmt(d.value)} (${Math.round((d.value / total) * 100)}%)</span>`);
      s.appendChild(arc);
      const share = d.value / total;
      if (share >= 0.04) {
        const mid = a0 + sweep / 2;
        const lr = r + 16;
        s.appendChild(svg('text', { x: cx + lr * Math.cos(mid), y: cy + lr * Math.sin(mid), class: 'ch-label', 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, `${Math.round(share * 100)}%`));
      }
      a0 = a1;
    });
    s.appendChild(svg('text', { x: cx, y: cy - 4, class: 'ch-centre-value', 'text-anchor': 'middle' }, o.centreValue));
    s.appendChild(svg('text', { x: cx, y: cy + 16, class: 'ch-centre-label', 'text-anchor': 'middle' }, o.centreLabel));
  }, (o) => [['Label', 'Value'], ...o.data.map((d) => [d.label, fmt(d.value)])]);
}

export interface BarsOpts {
  data: { label: string; value: number; key?: string }[];
  height: number;
  orientation: 'v' | 'h';
  valueLabels?: boolean;
  onSelect?: (index: number) => void;
}

function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(v);
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

export function bars(host: HTMLElement, opts: BarsOpts): Chart<BarsOpts> {
  return frame(host, opts, (s, w, o, tip) => {
    const n = Math.max(1, o.data.length);
    const max = Math.max(1, ...o.data.map((d) => d.value));
    const t = ticks(max);
    const top = t[t.length - 1];
    const labelW = Math.min(170, Math.max(90, w * 0.3));
    const left = labelW + 8;
    const right = o.valueLabels ? 36 : 8;
    const axisH = 18;
    const plotW = Math.max(10, w - left - right);
    const rowH = (o.height - axisH) / n;
    for (const v of t) {
      const x = left + (v / top) * plotW;
      s.appendChild(svg('line', { x1: x, x2: x, y1: 0, y2: o.height - axisH, class: 'ch-grid' }));
      s.appendChild(svg('text', { x, y: o.height - 4, class: 'ch-axis', 'text-anchor': 'middle' }, fmt(v)));
    }
    o.data.forEach((d, i) => {
      const y = i * rowH;
      const bh = Math.max(4, Math.min(18, rowH * 0.62));
      const by = y + (rowH - bh) / 2;
      const name = svg('text', { x: labelW, y: y + rowH / 2, class: 'ch-cat', 'text-anchor': 'end', 'dominant-baseline': 'middle' }, d.label.length > 24 ? `${d.label.slice(0, 23)}...` : d.label);
      s.appendChild(name);
      const bw = (d.value / top) * plotW;
      const bar = svg('rect', { x: left, y: by, width: Math.max(1, bw), height: bh, rx: 3, class: 'ch-bar' });
      bar.style.fill = series(0);
      hover(bar, tip, `<b>${d.label}</b><span>${fmt(d.value)}</span>`);
      if (o.onSelect) {
        bar.classList.add('ch-click');
        bar.addEventListener('click', () => o.onSelect?.(i));
        bar.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            o.onSelect?.(i);
          }
        });
      }
      s.appendChild(bar);
      if (o.valueLabels) s.appendChild(svg('text', { x: left + bw + 6, y: y + rowH / 2, class: 'ch-value', 'dominant-baseline': 'middle' }, fmt(d.value)));
    });
  }, (o) => [['Label', 'Value'], ...o.data.map((d) => [d.label, fmt(d.value)])]);
}

export interface DumbbellOpts {
  rows: { label: string; a: number | null; b: number | null; aLabel: string; bLabel: string }[];
  height: number;
}

export function dumbbell(host: HTMLElement, opts: DumbbellOpts): Chart<DumbbellOpts> {
  return frame(host, opts, (s, w, o, tip) => {
    const n = Math.max(1, o.rows.length);
    const labelW = Math.min(170, Math.max(90, w * 0.26));
    const left = labelW + 12;
    const right = 16;
    const axisH = 20;
    const plotW = Math.max(10, w - left - right);
    const rowH = (o.height - axisH) / n;
    const xOf = (v: number) => left + (Math.max(0, Math.min(100, v)) / 100) * plotW;
    for (const v of [0, 25, 50, 75, 100]) {
      const x = xOf(v);
      s.appendChild(svg('line', { x1: x, x2: x, y1: axisH, y2: o.height, class: 'ch-grid' }));
      s.appendChild(svg('text', { x, y: 12, class: 'ch-axis', 'text-anchor': 'middle' }, `${v}%`));
    }
    o.rows.forEach((r, i) => {
      const cy = axisH + i * rowH + rowH / 2;
      s.appendChild(svg('text', { x: labelW, y: cy, class: 'ch-cat', 'text-anchor': 'end', 'dominant-baseline': 'middle' }, r.label));
      const g = svg('g', { class: 'ch-db' });
      if (r.a !== null && r.b !== null) {
        const link = svg('line', { x1: xOf(r.a), x2: xOf(r.b), y1: cy, y2: cy, class: 'ch-db-link' });
        g.appendChild(link);
      }
      const rad = Math.max(3, Math.min(6, rowH * 0.28));
      if (r.b !== null) {
        const b = svg('circle', { cx: xOf(r.b), cy, r: rad, class: 'ch-db-b' });
        b.style.fill = series(1);
        g.appendChild(b);
      }
      if (r.a !== null) {
        const a = svg('circle', { cx: xOf(r.a), cy, r: rad, class: 'ch-db-a' });
        a.style.fill = series(0);
        g.appendChild(a);
      }
      const gap = r.a !== null && r.b !== null ? r.a - r.b : null;
      hover(g, tip, `<b>${r.label}</b><span>${r.aLabel}: ${r.a === null ? 'n/a' : `${fmt(r.a)}%`}</span><span>${r.bLabel}: ${r.b === null ? 'n/a' : `${fmt(r.b)}%`}</span>${gap === null ? '' : `<span>${gap >= 0 ? '+' : ''}${fmt(gap)} points</span>`}`);
      s.appendChild(g);
    });
  }, (o) => [['Row', 'A', 'A value', 'B', 'B value'], ...o.rows.map((r) => [r.label, r.aLabel, r.a === null ? '' : fmt(r.a), r.bLabel, r.b === null ? '' : fmt(r.b)])]);
}

