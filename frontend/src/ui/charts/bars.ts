import { setText } from '../dom';
import {
  type BaseOpts,
  type Chart,
  CHAR_W,
  WIDEST,
  axes,
  barPath,
  catLabels,
  clearAxes,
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
  yGutter,
} from './core';

const DIM_MAX = 60;

export interface BarDatum {
  label: string;
  value: number | null;
  color?: string;
  key?: string;
  note?: string;
  text?: string;
}

export interface BarsOpts extends BaseOpts {
  data: BarDatum[];
  orientation: 'v' | 'h';
  valueLabels?: boolean;
  color?: string;
  max?: number;
  seriesLabel?: string;
  unit?: string;
  axis?: boolean;
  labels?: boolean;
  onSelect?: (index: number) => void;
}

const num = (d: BarDatum) => Math.max(0, d.value ?? 0);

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

  const textOf = (d: BarDatum) => d.text ?? (d.value === null ? 'n/a' : (o.format ?? fmt)(d.value));

  function paint(): void {
    const data = o.data;
    const fa = o.format ?? fmtAxis;
    const w = f.w;
    const h = f.h;
    const noAxis = o.axis === false;
    const noCats = o.labels === false;
    n = data.length;
    const maxV = Math.max(o.max ?? 0, ...data.map(num), 0);
    const tv = ticks(maxV || 1, o.orientation === 'h' ? 3 : 4);
    const top0 = noAxis ? maxV || 1 : tv[tv.length - 1] || 1;
    const color = o.color ?? 'var(--fb-chart-primary)';
    if (g.style.fill !== color) g.style.fill = color;
    const paths = pool(g, 'path', n);
    indexMarks(paths);
    geo = [];
    const showVals = !!o.valueLabels;
    clearAxes(ax, noAxis, noCats, o.orientation === 'h');
    if (o.orientation === 'h') {
      const gutter = noCats ? 0 : Math.min(Math.ceil(data.reduce((m, d) => Math.max(m, d.label.length), 0) * CHAR_W) + 12, Math.round(Math.max(w * 0.34, Math.min(160, w * 0.5))));
      const valRoom = showVals ? Math.ceil(data.reduce((m, d) => Math.max(m, textOf(d).length), 1) * CHAR_W) + 10 : noAxis ? 0 : 8;
      left = gutter;
      top = noAxis ? 0 : 2;
      const right = Math.max(left + 1, w - valRoom);
      const bottom = noAxis ? h : h - 18;
      band = n ? (bottom - top) / n : 0;
      const thick = Math.max(1, Math.min(18, band * 0.62));
      const x = (v: number) => left + (v / top0) * (right - left);
      const centres = data.map((_, i) => top + band * i + band / 2);
      if (!noAxis) valueGrid(ax, tv, x, top, bottom, true, bottom + 6, fa);
      if (!noCats) catLabels(ax.y, data.map((d) => d.label), centres, left - 8, band, true, gutter - 12);
      data.forEach((d, i) => {
        const bw = Math.max(0, x(num(d)) - left);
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
          setText(t, textOf(d));
        });
      }
      span = w;
    } else {
      const gutter = noAxis ? 0 : yGutter(tv, fa);
      left = gutter;
      top = showVals ? 16 : noAxis ? 0 : 6;
      const right = noAxis ? w : w - 4;
      const bottom = noCats ? h : h - 18;
      band = n ? (right - left) / n : 0;
      const gap = band >= 10 ? Math.max(2, band * 0.22, band - WIDEST) : band >= 3 ? 1 : 0;
      const bw = Math.max(0.5, band - gap);
      const y = (v: number) => bottom - (v / top0) * (bottom - top);
      const centres = data.map((_, i) => left + band * i + band / 2);
      if (!noAxis) valueGrid(ax, tv, y, left, right, false, left - 8, fa);
      if (!noCats) catLabels(ax.x, data.map((d) => d.label), centres, bottom + 6, band, false);
      data.forEach((d, i) => {
        const yy = y(num(d));
        const bx = left + band * i + gap / 2;
        geo.push({ x: bx, y: yy, w: bw, h: bottom - yy });
        set(paths[i], 'd', barPath(bx, yy, bw, bottom - yy));
        paths[i].style.fill = d.color ?? '';
      });
      const fits = band >= data.reduce((m, d) => Math.max(m, textOf(d).length), 1) * CHAR_W + 2;
      const texts = pool(vals, 'text', showVals && fits ? n : 0, 'fb-chart-value');
      if (showVals && fits) {
        data.forEach((d, i) => {
          const t = texts[i];
          set(t, 'x', centres[i]);
          set(t, 'y', geo[i].y - 4);
          set(t, 'text-anchor', 'middle');
          setText(t, textOf(d));
        });
      }
      span = bottom - top;
    }
    set(g, 'class', n <= DIM_MAX ? 'fb-chart-marks fb-chart-dim' : 'fb-chart-marks');
    if (o.onSelect) f.root.setAttribute('data-select', '');
    else f.root.removeAttribute('data-select');
    fillTable(f, ['Label', o.seriesLabel ?? 'Value'], data.map((d) => [d.label, textOf(d) + (o.unit && d.value !== null ? ` ${o.unit}` : '')]));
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
        const ax2 = o.orientation === 'h' ? gm.x + gm.w : gm.x + gm.w / 2;
        const ay = o.orientation === 'h' ? gm.y + gm.h / 2 : gm.y;
        const value = textOf(d) + (o.unit && d.value !== null ? ` ${o.unit}` : '');
        const rows: TipRow[] = [{ color: d.color ?? o.color ?? 'var(--fb-chart-primary)', label: o.seriesLabel ?? 'Value', value }];
        if (d.note) rows.push({ label: d.note, value: '' });
        f.tip.show(ax2, ay, d.label, rows, f.w, f.h);
      },
      hide: () => {
        mark(g, -1);
      },
    },
    o.orientation === 'h',
  );
  const pick = () => {
    const i = hover.active();
    if (i >= 0 && o.onSelect) o.onSelect(i);
  };
  f.svg.addEventListener('click', pick);
  f.svg.addEventListener('keydown', (e) => {
    if (!o.onSelect || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    pick();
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
