import { setText } from '../dom';
import {
  type BaseOpts,
  type Chart,
  CHAR_W,
  axes,
  barPath,
  fillTable,
  fmt,
  fmtAxis,
  frame,
  indexMarks,
  interact,
  mark,
  pool,
  set,
  svg,
  ticks,
  valueGrid,
  yGutter,
} from './core';

export interface HistogramOpts extends BaseOpts {
  values: number[];
  bins: number;
  domain?: [number, number];
  color?: string;
  unit?: string;
  overflow?: boolean;
  threshold?: { value: number; label: string };
  valueLabels?: boolean;
}

interface Bin {
  lo: number;
  hi: number;
  count: number;
  over?: boolean;
}

export function binValues(values: number[], bins: number, domain?: [number, number], overflow = false): Bin[] {
  const finite = values.filter((v) => Number.isFinite(v));
  const k = Math.max(1, Math.round(bins));
  const lo = domain ? domain[0] : finite.length ? Math.min(...finite) : 0;
  let hi = domain ? domain[1] : finite.length ? Math.max(...finite) : 1;
  if (hi <= lo) hi = lo + 1;
  const width = (hi - lo) / k;
  const out: Bin[] = Array.from({ length: k }, (_, i) => ({ lo: lo + i * width, hi: lo + (i + 1) * width, count: 0 }));
  const extra: Bin = { lo: hi, hi: hi + width, count: 0, over: true };
  for (const v of finite) {
    if (overflow && v >= hi) extra.count += 1;
    else if (v >= lo && v <= hi) out[Math.min(k - 1, Math.floor((v - lo) / width))].count += 1;
  }
  if (overflow) out.push(extra);
  return out;
}

export function histogram(host: HTMLElement, opts: HistogramOpts): Chart<HistogramOpts> {
  let o = opts;
  let bins: Bin[] = [];
  let left = 0;
  let top = 0;
  let band = 0;
  let geo: { x: number; y: number; w: number }[] = [];
  const f = frame(host, 'histogram', o.height, () => paint());
  const ax = axes(f.svg);
  let span = 0;
  const g = svg('g', 'fb-chart-marks fb-chart-dim', f.svg);
  const vals = svg('g', 'fb-chart-values', f.svg);
  const rule = svg('g', 'fb-chart-rule', f.svg);
  const ruleLine = svg('line', '', rule);
  const ruleText = svg('text', '', rule);
  const edge = (v: number) => `${fmtAxis(Math.round(v * 10) / 10)}${o.unit ?? ''}`;
  const range = (b: Bin) => (b.over ? `${edge(b.lo)}+` : `${edge(b.lo)} to ${edge(b.hi)}`);
  const warm = (b: Bin) => o.threshold !== undefined && b.lo >= o.threshold.value;

  function paint(): void {
    bins = binValues(o.values, o.bins, o.domain, o.overflow);
    const fa = o.format ?? fmtAxis;
    const tv = ticks(Math.max(1, ...bins.map((b) => b.count)), 4);
    const max = tv[tv.length - 1] || 1;
    left = yGutter(tv, fa);
    top = o.valueLabels || o.threshold ? 18 : 6;
    const right = f.w - 6;
    const bottom = f.h - 18;
    band = bins.length ? (right - left) / bins.length : 0;
    const gap = band >= 6 ? 2 : band >= 3 ? 1 : 0;
    const y = (v: number) => bottom - (v / max) * (bottom - top);
    valueGrid(ax, tv, y, left, right, false, left - 8, fa);
    const color = o.color ?? 'var(--fb-chart-primary)';
    if (g.style.fill !== color) g.style.fill = color;
    const paths = pool(g, 'path', bins.length);
    indexMarks(paths);
    geo = [];
    bins.forEach((b, i) => {
      const yy = y(b.count);
      const bx = left + band * i + gap / 2;
      geo.push({ x: bx, y: yy, w: band - gap });
      set(paths[i], 'd', barPath(bx, yy, Math.max(0.5, band - gap), bottom - yy));
      const fill = warm(b) ? 'var(--fb-chart-warn)' : '';
      if (paths[i].style.fill !== fill) paths[i].style.fill = fill;
    });
    const fits = o.valueLabels && band >= bins.reduce((m, b) => Math.max(m, fmt(b.count).length), 1) * CHAR_W + 2;
    const counts = pool(vals, 'text', fits ? bins.length : 0, 'fb-chart-value');
    if (fits) {
      bins.forEach((b, i) => {
        const t = counts[i];
        set(t, 'x', geo[i].x + geo[i].w / 2);
        set(t, 'y', geo[i].y - 4);
        set(t, 'text-anchor', 'middle');
        setText(t, fmt(b.count));
      });
    }
    const last = bins[bins.length - 1];
    const edges = [bins[0]?.lo ?? 0, ...bins.map((b) => b.hi)];
    const name = (i: number) => (last?.over && i === edges.length - 2 ? `${edge(edges[i])}+` : edge(edges[i]));
    const widest = edges.reduce((m, _, i) => Math.max(m, name(i).length), 1) * CHAR_W + 10;
    const step = Math.max(1, Math.ceil(widest / Math.max(1, band)));
    const shown = edges.map((_, i) => i).filter((i) => (last?.over ? i < edges.length - 1 : true) && (i % step === 0 || (last?.over && i === edges.length - 2)));
    const texts = pool(ax.x, 'text', shown.length);
    shown.forEach((idx, k) => {
      const t = texts[k];
      const tail = last?.over && idx === edges.length - 2;
      set(t, 'x', left + band * idx + (tail ? band / 2 : 0));
      set(t, 'y', bottom + 6);
      set(t, 'text-anchor', idx === 0 ? 'start' : tail ? 'middle' : idx === edges.length - 1 ? 'end' : 'middle');
      set(t, 'dominant-baseline', 'hanging');
      setText(t, name(idx));
    });
    rule.style.display = o.threshold ? '' : 'none';
    if (o.threshold && bins.length) {
      const width = bins[0].hi - bins[0].lo || 1;
      const tx = Math.round(left + ((o.threshold.value - bins[0].lo) / width) * band) + 0.5;
      set(ruleLine, 'x1', tx);
      set(ruleLine, 'x2', tx);
      set(ruleLine, 'y1', 2);
      set(ruleLine, 'y2', bottom);
      set(ruleText, 'x', tx + 6);
      set(ruleText, 'y', 2);
      set(ruleText, 'dominant-baseline', 'hanging');
      setText(ruleText, o.threshold.label);
    }
    span = bottom - top;
    fillTable(f, ['Range', 'Count'], bins.map((b) => [range(b), fmt(b.count)]));
    f.setLabel(o.label ?? `Histogram of ${o.values.length} values in ${bins.length} bins`);
    hover?.refresh();
  }

  const hover = interact(f, {
    count: () => bins.length,
    at: (x) => {
      const i = Math.floor((x - left) / (band || 1));
      return i >= 0 && i < bins.length ? i : -1;
    },
    show: (i) => {
      const b = bins[i];
      const gm = geo[i];
      if (!b || !gm) return;
      f.band.show(left + band * i, top, band, span);
      mark(g, i);
      f.tip.show(gm.x + gm.w / 2, gm.y, range(b), [{ color: warm(b) ? 'var(--fb-chart-warn)' : o.color ?? 'var(--fb-chart-primary)', label: 'Count', value: fmt(b.count) }], f.w, f.h);
    },
    hide: () => mark(g, -1),
  });
  f.start();

  return {
    update(next) {
      o = next;
      f.setHeight(o.height);
      hover.clear();
      paint();
    },
    destroy: () => f.destroy(),
  };
}
