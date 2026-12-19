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
  valueGrid,
  yGutter,
} from './core';

const DIM_MAX = 60;

export interface BarDatum {
  label: string;
  value: number;
  color?: string;
}

export interface BarsOpts extends BaseOpts {
  data: BarDatum[];
  orientation: 'v' | 'h';
  valueLabels?: boolean;
  color?: string;
  max?: number;
  seriesLabel?: string;
}

export function bars(host: HTMLElement, opts: BarsOpts): Chart<BarsOpts> {
  let o = opts;
  let left = 0;
  let top = 0;
  let band = 0;
  let n = 0;
  let geo: { x: number; y: number; w: number; h: number }[] = [];
  const f = frame(host, 'bars', o.height, () => paint());
  const ax = axes(f.svg);
  let span = 0;
  const g = svg('g', 'fb-chart-marks', f.svg);
  const vals = svg('g', 'fb-chart-values', f.svg);

  function paint(): void {
    const data = o.data;
    const fm = o.format ?? fmt;
    const fa = o.format ?? fmtAxis;
    const w = f.w;
    const h = f.h;
    n = data.length;
    const maxV = Math.max(o.max ?? 0, ...data.map((d) => d.value), 0);
    const tv = ticks(maxV || 1, o.orientation === 'h' ? 3 : 4);
    const top0 = tv[tv.length - 1] || 1;
    const color = o.color ?? 'var(--fb-chart-primary)';
    if (g.style.fill !== color) g.style.fill = color;
    const paths = pool(g, 'path', n);
    indexMarks(paths);
    geo = [];
    const showVals = !!o.valueLabels;
    if (o.orientation === 'h') {
      const gutter = Math.min(Math.ceil(data.reduce((m, d) => Math.max(m, d.label.length), 0) * CHAR_W) + 12, Math.round(w * 0.34));
      const valRoom = showVals ? Math.ceil(data.reduce((m, d) => Math.max(m, fm(d.value).length), 1) * CHAR_W) + 10 : 8;
      left = gutter;
      top = 2;
      const right = Math.max(left + 1, w - valRoom);
      const bottom = h - 18;
      band = n ? (bottom - top) / n : 0;
      const thick = Math.max(1, Math.min(18, band * 0.62));
      const x = (v: number) => left + (v / top0) * (right - left);
      valueGrid(ax, tv, x, top, bottom, true, bottom + 6, fa);
      const centres = data.map((_, i) => top + band * i + band / 2);
      catLabels(ax.y, data.map((d) => d.label), centres, left - 8, band, true, gutter - 12);
      data.forEach((d, i) => {
        const bw = Math.max(0, x(Math.max(0, d.value)) - left);
        const by = centres[i] - thick / 2;
        geo.push({ x: left, y: by, w: bw, h: thick });
        set(paths[i], 'd', barPath(left, by, bw, thick, true));
        paths[i].style.fill = d.color ?? '';
      });
      const texts = pool(vals, 'text', showVals ? n : 0, 'fb-chart-value');
      if (showVals) {
        data.forEach((d, i) => {
          const t = texts[i];
          set(t, 'x', left + geo[i].w + 6);
          set(t, 'y', centres[i]);
          set(t, 'dominant-baseline', 'middle');
          setText(t, fm(d.value));
        });
      }
      span = w;
    } else {
      const gutter = yGutter(tv, fa);
      left = gutter;
      top = showVals ? 16 : 6;
      const right = w - 4;
      const bottom = h - 18;
      band = n ? (right - left) / n : 0;
      const gap = band >= 10 ? Math.max(2, band * 0.22) : band >= 3 ? 1 : 0;
      const bw = Math.max(0.5, band - gap);
      const y = (v: number) => bottom - (v / top0) * (bottom - top);
      valueGrid(ax, tv, y, left, right, false, left - 8, fa);
      const centres = data.map((_, i) => left + band * i + band / 2);
      catLabels(ax.x, data.map((d) => d.label), centres, bottom + 6, band, false);
      data.forEach((d, i) => {
        const yy = y(Math.max(0, d.value));
        const bx = left + band * i + gap / 2;
        geo.push({ x: bx, y: yy, w: bw, h: bottom - yy });
        set(paths[i], 'd', barPath(bx, yy, bw, bottom - yy));
        paths[i].style.fill = d.color ?? '';
      });
      const fits = band >= data.reduce((m, d) => Math.max(m, fm(d.value).length), 1) * CHAR_W + 2;
      const texts = pool(vals, 'text', showVals && fits ? n : 0, 'fb-chart-value');
      if (showVals && fits) {
        data.forEach((d, i) => {
          const t = texts[i];
          set(t, 'x', centres[i]);
          set(t, 'y', geo[i].y - 4);
          set(t, 'text-anchor', 'middle');
          setText(t, fm(d.value));
        });
      }
      span = bottom - top;
    }
    set(g, 'class', n <= DIM_MAX ? 'fb-chart-marks fb-chart-dim' : 'fb-chart-marks');
    fillTable(f, ['Label', o.seriesLabel ?? 'Value'], data.map((d) => [d.label, fm(d.value)]));
    f.setLabel(o.label ?? `Bar chart of ${n} items`);
    hover?.refresh();
  }

  const hover = interact(
    f,
    {
      count: () => n,
      at: (x, y) => {
        if (!n || !band) return -1;
        if (o.orientation === 'h') {
          const i = Math.floor((y - top) / band);
          return i >= 0 && i < n ? i : -1;
        }
        const i = Math.floor((x - left) / band);
        return i >= 0 && i < n ? i : -1;
      },
      show: (i) => {
        const d = o.data[i];
        const gm = geo[i];
        if (!d || !gm) return;
        if (o.orientation === 'h') f.band.show(0, top + band * i, span, band);
        else f.band.show(left + band * i, top, band, span);
        if (n <= DIM_MAX) mark(g, i);
        const fm = o.format ?? fmt;
        const ax2 = o.orientation === 'h' ? gm.x + gm.w : gm.x + gm.w / 2;
        const ay = o.orientation === 'h' ? gm.y + gm.h / 2 : gm.y;
        f.tip.show(ax2, ay, d.label, [{ color: d.color ?? o.color ?? 'var(--fb-chart-primary)', label: o.seriesLabel ?? 'Value', value: fm(d.value) }], f.w, f.h);
      },
      hide: () => {
        mark(g, -1);
      },
    },
    o.orientation === 'h',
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
