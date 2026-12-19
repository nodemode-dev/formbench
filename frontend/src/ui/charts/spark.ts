import { type BaseOpts, type Chart, fillTable, fmt, frame, interact, set, smooth, svg } from './core';

export interface SparkOpts extends BaseOpts {
  values: number[];
  labels?: string[];
  color?: string;
}

export function sparkArea(host: HTMLElement, opts: SparkOpts): Chart<SparkOpts> {
  let o = opts;
  let xs: number[] = [];
  let ys: number[] = [];
  const draw = () => paint();
  const f = frame(host, 'spark', o.height, draw);
  const g = svg('g', 'fb-chart-marks', f.svg);
  const area = svg('path', 'fb-chart-area', g);
  const line = svg('path', 'fb-chart-line', g);
  const end = svg('circle', 'fb-chart-dot', g);
  const cross = svg('line', 'fb-chart-cross', f.svg);
  const dot = svg('circle', 'fb-chart-dot', f.svg);
  cross.style.visibility = 'hidden';
  dot.style.visibility = 'hidden';
  end.setAttribute('r', '3');
  dot.setAttribute('r', '4');

  function paint(): void {
    const v = o.values;
    const w = f.w;
    const h = f.h;
    const color = o.color ?? '';
    line.style.stroke = color;
    end.style.fill = color || 'var(--fb-chart-primary)';
    dot.style.fill = color || 'var(--fb-chart-primary)';
    area.style.fill = color ? `color-mix(in oklab, ${color} 34%, transparent)` : '';
    if (!v.length || !w || !h) {
      set(area, 'd', '');
      set(line, 'd', '');
      end.style.visibility = 'hidden';
      xs = [];
      ys = [];
      return;
    }
    const lo = Math.min(0, ...v);
    const hi = Math.max(...v);
    const span = hi - lo || 1;
    const padX = 4;
    const top = 4;
    const bottom = h;
    const step = v.length > 1 ? (w - padX * 2) / (v.length - 1) : 0;
    xs = v.map((_, i) => (v.length > 1 ? padX + i * step : w / 2));
    ys = v.map((n) => top + (1 - (n - lo) / span) * (bottom - top - 2));
    const pts = xs.map((x, i) => [x, ys[i]] as [number, number]);
    const d = smooth(pts);
    set(line, 'd', d);
    set(area, 'd', `${d}L${xs[xs.length - 1]},${bottom}L${xs[0]},${bottom}Z`);
    set(end, 'cx', xs[xs.length - 1]);
    set(end, 'cy', ys[ys.length - 1]);
    end.style.visibility = '';
    set(cross, 'y1', 0);
    set(cross, 'y2', h);
    const fm = o.format ?? fmt;
    fillTable(f, ['Point', 'Value'], v.map((n, i) => [o.labels?.[i] ?? String(i + 1), fm(n)]));
    f.setLabel(o.label ?? `Trend of ${v.length} points, latest ${fm(v[v.length - 1])}`);
    hover?.refresh();
  }

  const hover = interact(f, {
    count: () => xs.length,
    at: (x) => {
      if (!xs.length) return -1;
      const step = xs.length > 1 ? xs[1] - xs[0] : 1;
      return Math.max(0, Math.min(xs.length - 1, Math.round((x - xs[0]) / step)));
    },
    show: (i) => {
      set(cross, 'x1', xs[i]);
      set(cross, 'x2', xs[i]);
      set(dot, 'cx', xs[i]);
      set(dot, 'cy', ys[i]);
      cross.style.visibility = '';
      dot.style.visibility = '';
      const fm = o.format ?? fmt;
      f.tip.show(xs[i], ys[i], o.labels?.[i] ?? '', [{ label: o.label ?? 'Value', value: fm(o.values[i]) }], f.w, f.h);
    },
    hide: () => {
      cross.style.visibility = 'hidden';
      dot.style.visibility = 'hidden';
    },
  });
  f.start();

  return {
    update(next) {
      o = next;
      f.setHeight(o.height);
      paint();
    },
    destroy: () => f.destroy(),
  };
}
