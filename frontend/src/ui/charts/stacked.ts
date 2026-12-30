import {
  type BaseOpts,
  type Chart,
  CHAR_W,
  WIDEST,
  axes,
  barPath,
  catLabels,
  fillTable,
  fmt,
  fmtAxis,
  frame,
  interact,
  pool,
  rectPath,
  seriesColor,
  set,
  svg,
  ticks,
  valueGrid,
  yGutter,
} from './core';
import { headLegend } from './legend';

export interface StackSeries {
  key: string;
  label: string;
  values: number[];
  color?: string;
  hollow?: boolean;
}

export interface StackedOpts extends BaseOpts {
  categories: string[];
  series: StackSeries[];
  orientation?: 'v' | 'h';
  legend?: boolean;
}

export function stackedBars(host: HTMLElement, opts: StackedOpts): Chart<StackedOpts> {
  let o = opts;
  let left = 0;
  let top = 0;
  let band = 0;
  let n = 0;
  let ends: { x: number; y: number }[] = [];
  const f = frame(host, 'stacked', o.height, () => paint());
  const ax = axes(f.svg);
  let span = 0;
  const marks = svg('g', 'fb-chart-marks', f.svg);
  const horiz = () => o.orientation === 'h';

  function legendItems() {
    return o.legend === false ? null : o.series.map((s, i) => ({ key: s.key, label: s.label, color: seriesColor(s.key, i, s.color), hollow: s.hollow }));
  }

  function paint(): void {
    const cats = o.categories;
    const ser = o.series;
    const fm = o.format ?? fmt;
    const fa = o.format ?? fmtAxis;
    const w = f.w;
    const h = f.h;
    n = cats.length;
    const totals = cats.map((_, c) => ser.reduce((sum, s) => sum + Math.max(0, s.values[c] ?? 0), 0));
    const tv = ticks(Math.max(1, ...totals), horiz() ? 3 : 4);
    const max = tv[tv.length - 1] || 1;
    const groups = pool(marks, 'g', ser.length);
    ser.forEach((s, i) => {
      const color = seriesColor(s.key, i, s.color);
      if (groups[i].style.fill !== color) groups[i].style.fill = color;
      groups[i].style.stroke = s.hollow ? color : '';
      groups[i].classList.toggle('is-hollow', Boolean(s.hollow));
    });
    const gap = 2;
    ends = [];
    if (horiz()) {
      const gutter = Math.min(Math.ceil(cats.reduce((m, c) => Math.max(m, c.length), 0) * CHAR_W) + 12, Math.round(w * 0.34));
      left = gutter;
      top = 2;
      const right = w - 8;
      const bottom = h - 18;
      band = n ? (bottom - top) / n : 0;
      const thick = Math.max(1, Math.min(20, band * 0.62));
      const x = (v: number) => (v / max) * (right - left);
      valueGrid(ax, tv, (v) => left + x(v), top, bottom, true, bottom + 6, fa);
      const centres = cats.map((_, i) => top + band * i + band / 2);
      catLabels(ax.y, cats, centres, left - 8, band, true, gutter - 12);
      const acc = cats.map(() => 0);
      const lastIdx = cats.map((_, c) => ser.reduce((li, s, si) => ((s.values[c] ?? 0) > 0 ? si : li), -1));
      ser.forEach((s, si) => {
        const paths = pool(groups[si], 'path', n);
        cats.forEach((_, c) => {
          const v = Math.max(0, s.values[c] ?? 0);
          const x0 = left + x(acc[c]) + (acc[c] > 0 ? gap : 0);
          acc[c] += v;
          const x1 = left + x(acc[c]);
          const by = centres[c] - thick / 2;
          set(paths[c], 'd', v > 0 ? (si === lastIdx[c] ? barPath(x0, by, x1 - x0, thick, true) : rectPath(x0, by, x1 - x0, thick)) : '');
        });
      });
      cats.forEach((_, c) => ends.push({ x: left + x(acc[c]), y: centres[c] }));
      span = w;
    } else {
      left = yGutter(tv, fa);
      top = 6;
      const right = w - 4;
      const bottom = h - 18;
      band = n ? (right - left) / n : 0;
      const bgap = band >= 10 ? Math.max(2, band * 0.25, band - WIDEST) : band >= 3 ? 1 : 0;
      const bw = Math.max(0.5, band - bgap);
      const y = (v: number) => (v / max) * (bottom - top);
      valueGrid(ax, tv, (v) => bottom - y(v), left, right, false, left - 8, fa);
      const centres = cats.map((_, i) => left + band * i + band / 2);
      catLabels(ax.x, cats, centres, bottom + 6, band, false);
      const acc = cats.map(() => 0);
      const lastIdx = cats.map((_, c) => ser.reduce((li, s, si) => ((s.values[c] ?? 0) > 0 ? si : li), -1));
      ser.forEach((s, si) => {
        const paths = pool(groups[si], 'path', n);
        cats.forEach((_, c) => {
          const v = Math.max(0, s.values[c] ?? 0);
          const y0 = bottom - y(acc[c]) - (acc[c] > 0 ? gap : 0);
          acc[c] += v;
          const y1 = bottom - y(acc[c]);
          const bx = left + band * c + bgap / 2;
          set(paths[c], 'd', v > 0 && y0 - y1 > 0 ? (si === lastIdx[c] ? barPath(bx, y1, bw, y0 - y1) : rectPath(bx, y1, bw, y0 - y1)) : '');
        });
      });
      cats.forEach((_, c) => ends.push({ x: centres[c], y: bottom - y(acc[c]) }));
      span = bottom - top;
    }
    fillTable(f, ['Category', ...ser.map((s) => s.label), 'Total'], cats.map((c, ci) => [c, ...ser.map((s) => fm(s.values[ci] ?? 0)), fm(totals[ci])]));
    f.setLabel(o.label ?? `Stacked bars, ${n} categories by ${ser.map((s) => s.label).join(', ')}`);
    hover?.refresh();
  }

  const hover = interact(
    f,
    {
      count: () => n,
      at: (x, y) => {
        if (!n || !band) return -1;
        const i = Math.floor(horiz() ? (y - top) / band : (x - left) / band);
        return i >= 0 && i < n ? i : -1;
      },
      show: (i) => {
        if (horiz()) f.band.show(0, top + band * i, span, band);
        else f.band.show(left + band * i, top, band, span);
        const fm = o.format ?? fmt;
        const rows = o.series
          .map((s, si) => ({ color: seriesColor(s.key, si, s.color), label: s.label, value: fm(s.values[i] ?? 0), raw: s.values[i] ?? 0 }))
          .filter((r) => r.raw !== 0)
          .reverse();
        const total = o.series.reduce((sum, s) => sum + Math.max(0, s.values[i] ?? 0), 0);
        rows.push({ color: '', label: 'Total', value: fm(total), raw: total });
        const e = ends[i] ?? { x: 0, y: 0 };
        f.tip.show(e.x, horiz() ? e.y : Math.max(e.y, f.h * 0.3), o.categories[i], rows, f.w, f.h);
      },
      hide: () => undefined,
    },
    o.orientation === 'h',
  );
  headLegend(f.head, legendItems());
  f.start();

  return {
    update(next) {
      o = next;
      f.setHeight(o.height);
      hover.clear();
      headLegend(f.head, legendItems());
      paint();
    },
    destroy: () => f.destroy(),
  };
}
