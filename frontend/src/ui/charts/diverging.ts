import { setText } from '../dom';
import {
  type BaseOpts,
  type Chart,
  CHAR_W,
  axes,
  barPath,
  catLabels,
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
  type TipRow,
  valueGrid,
} from './core';

export interface DivergingDatum {
  label: string;
  value: number | null;
  key?: string;
  text?: string;
  note?: string;
}

export interface DivergingOpts extends BaseOpts {
  data: DivergingDatum[];
  max?: number;
  valueLabels?: boolean;
  seriesLabel?: string;
}

function leftPath(x: number, y: number, w: number, h: number): string {
  if (w <= 0 || h <= 0) return '';
  const r = Math.min(4, h / 2, w);
  const f = (v: number) => Math.round(v * 100) / 100;
  return `M${f(x + w)},${f(y)}H${f(x + r)}Q${f(x)},${f(y)} ${f(x)},${f(y + r)}V${f(y + h - r)}Q${f(x)},${f(y + h)} ${f(x + r)},${f(y + h)}H${f(x + w)}Z`;
}

export function diverging(host: HTMLElement, opts: DivergingOpts): Chart<DivergingOpts> {
  let o = opts;
  let top = 0;
  let band = 0;
  let n = 0;
  let geo: { x: number; y: number; w: number; h: number; end: number }[] = [];
  const f = frame(host, 'diverging', o.height, () => paint());
  const ax = axes(f.svg);
  const zero = svg('line', 'fb-chart-zero', f.svg);
  const g = svg('g', 'fb-chart-marks', f.svg);
  const vals = svg('g', 'fb-chart-values', f.svg);
  const signed = (v: number) => (v > 0 ? `+${fmtAxis(v)}` : fmtAxis(v));
  const textOf = (d: DivergingDatum) => d.text ?? (d.value === null ? 'n/a' : `${d.value > 0 ? '+' : ''}${(o.format ?? fmt)(d.value)}`);
  const sign = (d: DivergingDatum) => (d.value === null || d.value === 0 ? 'even' : d.value > 0 ? 'up' : 'down');

  function paint(): void {
    const data = o.data;
    const w = f.w;
    const h = f.h;
    n = data.length;
    const most = Math.max(o.max ?? 0, ...data.map((d) => Math.abs(d.value ?? 0)), 1);
    const tv = ticks(most, 2);
    const reach = tv[tv.length - 1] || 1;
    const marks = [...tv.slice(1).map((v) => -v).reverse(), ...tv];
    const gutter = Math.min(Math.ceil(data.reduce((m, d) => Math.max(m, d.label.length), 0) * CHAR_W) + 12, Math.round(w * 0.34));
    const showVals = o.valueLabels !== false;
    const valRoom = showVals ? Math.ceil(data.reduce((m, d) => Math.max(m, textOf(d).length), 1) * CHAR_W) + 14 : 8;
    const left = gutter;
    const right = Math.max(left + 2, w - valRoom);
    top = 2;
    const bottom = h - 18;
    band = n ? (bottom - top) / n : 0;
    const thick = Math.max(1, Math.min(16, band * 0.6));
    const mid = (left + right) / 2;
    const x = (v: number) => mid + (v / reach) * ((right - left) / 2);
    valueGrid(ax, marks, x, top, bottom, true, bottom + 6, o.format ? (v) => (v > 0 ? `+${o.format!(v)}` : o.format!(v)) : signed);
    const centres = data.map((_, i) => top + band * i + band / 2);
    catLabels(ax.y, data.map((d) => d.label), centres, left - 8, band, true, gutter - 12);
    const zx = Math.round(mid) + 0.5;
    set(zero, 'x1', zx);
    set(zero, 'x2', zx);
    set(zero, 'y1', top);
    set(zero, 'y2', bottom);
    const paths = pool(g, 'path', n);
    indexMarks(paths);
    geo = [];
    data.forEach((d, i) => {
      const v = d.value ?? 0;
      const end = x(v);
      const by = centres[i] - thick / 2;
      const bx = Math.min(mid, end);
      const bw = Math.abs(end - mid);
      geo.push({ x: bx, y: by, w: bw, h: thick, end });
      set(paths[i], 'd', v >= 0 ? barPath(mid, by, bw, thick, true) : leftPath(bx, by, bw, thick));
      const fill = v < 0 ? 'var(--fb-chart-down)' : '';
      if (paths[i].style.fill !== fill) paths[i].style.fill = fill;
    });
    const texts = pool(vals, 'text', showVals ? n : 0, 'fb-chart-value');
    if (showVals) {
      data.forEach((d, i) => {
        const t = texts[i];
        set(t, 'x', right + 8);
        set(t, 'y', centres[i]);
        set(t, 'dominant-baseline', 'middle');
        set(t, 'data-sign', sign(d));
        setText(t, textOf(d));
      });
    }
    set(g, 'class', 'fb-chart-marks fb-chart-dim');
    if (g.style.fill !== 'var(--fb-chart-primary)') g.style.fill = 'var(--fb-chart-primary)';
    fillTable(f, ['Label', o.seriesLabel ?? 'Difference'], data.map((d) => [d.label, textOf(d)]));
    f.setLabel(o.label ?? `Diverging bar chart of ${n} items`);
    hover?.refresh();
  }

  const hover = interact(
    f,
    {
      count: () => n,
      at: (_x, y) => {
        if (!n || !band) return -1;
        const i = Math.floor((y - top) / band);
        return i >= 0 && i < n ? i : -1;
      },
      show: (i) => {
        const d = o.data[i];
        const gm = geo[i];
        if (!d || !gm) return;
        f.band.show(0, top + band * i, f.w, band);
        mark(g, i);
        const rows: TipRow[] = [{ color: (d.value ?? 0) < 0 ? 'var(--fb-chart-down)' : 'var(--fb-chart-primary)', label: o.seriesLabel ?? 'Difference', value: textOf(d) }];
        if (d.note) rows.push({ label: d.note, value: '' });
        f.tip.show(gm.end, gm.y + gm.h / 2, d.label, rows, f.w, f.h);
      },
      hide: () => mark(g, -1),
    },
    true,
  );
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
