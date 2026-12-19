import {
  type BaseOpts,
  type Chart,
  axes,
  catLabels,
  fillTable,
  fmt,
  fmtAxis,
  frame,
  interact,
  pool,
  seriesColor,
  set,
  smooth,
  svg,
  ticks,
  valueGrid,
  yGutter,
} from './core';
import { headLegend } from './legend';

export interface LineSeries {
  key: string;
  label: string;
  values: number[];
  area?: boolean;
  color?: string;
}

export interface LinesOpts extends BaseOpts {
  x: string[];
  series: LineSeries[];
  legend?: boolean;
  curve?: 'smooth' | 'linear';
}

function linear(pts: [number, number][]): string {
  return pts.map((p, i) => `${i ? 'L' : 'M'}${Math.round(p[0] * 100) / 100},${Math.round(p[1] * 100) / 100}`).join('');
}

export function lines(host: HTMLElement, opts: LinesOpts): Chart<LinesOpts> {
  let o = opts;
  let xs: number[] = [];
  let yOf: (v: number) => number = () => 0;
  const f = frame(host, 'lines', o.height, () => paint());
  const ax = axes(f.svg);
  const areas = svg('g', 'fb-chart-marks', f.svg);
  const strokes = svg('g', 'fb-chart-marks', f.svg);
  const cross = svg('line', 'fb-chart-cross', f.svg);
  const dots = svg('g', '', f.svg);
  cross.style.visibility = 'hidden';
  dots.style.visibility = 'hidden';

  function legendItems() {
    return o.legend === false ? null : o.series.map((s, i) => ({ key: s.key, label: s.label, color: seriesColor(s.key, i, s.color) }));
  }

  function paint(): void {
    const ser = o.series;
    const n = o.x.length;
    const fa = o.format ?? fmtAxis;
    const fm = o.format ?? fmt;
    const all = ser.flatMap((s) => s.values.filter((v) => Number.isFinite(v)));
    const lo = Math.min(0, ...all);
    const hi = Math.max(1, ...all);
    const tv = ticks(hi, 4, lo);
    const min = tv[0];
    const max = tv[tv.length - 1];
    const left = yGutter(tv, fa);
    const right = f.w - 6;
    const top = 6;
    const bottom = f.h - 18;
    yOf = (v: number) => bottom - ((v - min) / (max - min || 1)) * (bottom - top);
    valueGrid(ax, tv, yOf, left, right, false, left - 8, fa);
    xs = o.x.map((_, i) => (n > 1 ? left + (i * (right - left)) / (n - 1) : (left + right) / 2));
    catLabels(ax.x, o.x, xs, bottom + 6, n > 1 ? (right - left) / (n - 1) : right - left, false);
    const areaEls = pool(areas, 'path', ser.length, 'fb-chart-area');
    const lineEls = pool(strokes, 'path', ser.length, 'fb-chart-line');
    const path = o.curve === 'linear' ? linear : smooth;
    const base = yOf(Math.max(min, 0));
    ser.forEach((s, i) => {
      const color = seriesColor(s.key, i, s.color);
      const pts = xs.map((x, k) => [x, yOf(s.values[k] ?? 0)] as [number, number]);
      const d = path(pts);
      set(lineEls[i], 'd', d);
      if (lineEls[i].style.stroke !== color) lineEls[i].style.stroke = color;
      set(areaEls[i], 'd', s.area && pts.length ? `${d}L${xs[xs.length - 1]},${base}L${xs[0]},${base}Z` : '');
      const fill = `color-mix(in oklab, ${color} 16%, transparent)`;
      if (areaEls[i].style.fill !== fill) areaEls[i].style.fill = fill;
    });
    const dotEls = pool(dots, 'circle', ser.length, 'fb-chart-dot');
    dotEls.forEach((c, i) => {
      set(c, 'r', 4);
      const color = seriesColor(ser[i].key, i, ser[i].color);
      if (c.style.fill !== color) c.style.fill = color;
    });
    set(cross, 'y1', top);
    set(cross, 'y2', bottom);
    fillTable(f, [' ', ...ser.map((s) => s.label)], o.x.map((x, k) => [x, ...ser.map((s) => fm(s.values[k] ?? 0))]));
    f.setLabel(o.label ?? `Line chart of ${ser.map((s) => s.label).join(', ')} over ${n} points`);
    hover?.refresh();
  }

  const hover = interact(f, {
    count: () => xs.length,
    at: (x) => {
      if (!xs.length) return -1;
      if (xs.length === 1) return 0;
      const step = xs[1] - xs[0];
      const i = Math.round((x - xs[0]) / step);
      return i < -0.5 || x < xs[0] - step / 2 || x > xs[xs.length - 1] + step / 2 ? -1 : Math.max(0, Math.min(xs.length - 1, i));
    },
    show: (i) => {
      const x = xs[i];
      set(cross, 'x1', x);
      set(cross, 'x2', x);
      cross.style.visibility = '';
      dots.style.visibility = '';
      const fm = o.format ?? fmt;
      let ty = f.h;
      Array.from(dots.children).forEach((c, si) => {
        const y = yOf(o.series[si]?.values[i] ?? 0);
        ty = Math.min(ty, y);
        set(c, 'cx', x);
        set(c, 'cy', y);
      });
      const rows = o.series.map((s, si) => ({ color: seriesColor(s.key, si, s.color), label: s.label, value: fm(s.values[i] ?? 0) }));
      f.tip.show(x, Math.max(ty, f.h * 0.3), o.x[i], rows, f.w, f.h);
    },
    hide: () => {
      cross.style.visibility = 'hidden';
      dots.style.visibility = 'hidden';
    },
  });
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
