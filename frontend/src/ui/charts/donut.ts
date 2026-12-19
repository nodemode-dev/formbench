import { setText } from '../dom';
import { type BaseOpts, type Chart, fillTable, fmt, frame, indexMarks, interact, mark, pool, seriesColor, set, svg } from './core';
import { headLegend } from './legend';

export interface DonutDatum {
  key: string;
  label: string;
  value: number;
  color?: string;
}

export interface DonutOpts extends BaseOpts {
  data: DonutDatum[];
  centreLabel: string;
  centreValue?: string | number;
  legend?: boolean;
}

const TAU = Math.PI * 2;

function arc(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  const end = Math.min(a1, a0 + TAU - 1e-4);
  const large = end - a0 > Math.PI ? 1 : 0;
  const p = (r: number, a: number) => `${Math.round((cx + r * Math.sin(a)) * 100) / 100},${Math.round((cy - r * Math.cos(a)) * 100) / 100}`;
  return `M${p(r1, a0)}A${r1},${r1} 0 ${large} 1 ${p(r1, end)}L${p(r0, end)}A${r0},${r0} 0 ${large} 0 ${p(r0, a0)}Z`;
}

export function donut(host: HTMLElement, opts: DonutOpts): Chart<DonutOpts> {
  let o = opts;
  let cx = 0;
  let cy = 0;
  let r0 = 0;
  let r1 = 0;
  let angles: [number, number][] = [];
  const f = frame(host, 'donut', o.height, () => paint());
  const g = svg('g', 'fb-chart-marks fb-chart-dim', f.svg);
  const labels = svg('g', '', f.svg);
  const centre = document.createElement('div');
  centre.className = 'fb-chart-centre';
  centre.setAttribute('aria-hidden', 'true');
  const cv = document.createElement('b');
  const cl = document.createElement('span');
  centre.append(cv, cl);
  f.plot.insertBefore(centre, f.tip.el);

  function legendItems() {
    return o.legend === false ? null : o.data.map((d, i) => ({ key: d.key, label: d.label, color: seriesColor(d.key, i, d.color) }));
  }

  function paint(): void {
    const data = o.data;
    const fm = o.format ?? fmt;
    const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
    cx = f.w / 2;
    cy = f.h / 2;
    r1 = Math.max(10, Math.min(f.w, f.h) / 2 - 4);
    r0 = r1 * 0.64;
    set(f.root, 'data-size', r1 < 56 ? 's' : 'm');
    const paths = pool(g, 'path', data.length, 'fb-chart-donut-slice');
    indexMarks(paths);
    const texts = pool(labels, 'text', data.length, 'fb-chart-pct');
    angles = [];
    let a = 0;
    data.forEach((d, i) => {
      const frac = total > 0 ? Math.max(0, d.value) / total : 0;
      const a1 = a + frac * TAU;
      angles.push([a, a1]);
      const color = seriesColor(d.key, i, d.color);
      if (paths[i].style.fill !== color) paths[i].style.fill = color;
      set(paths[i], 'd', frac > 0 ? arc(cx, cy, r0, r1, a, a1) : '');
      const t = texts[i];
      const mid = (a + a1) / 2;
      const rm = (r0 + r1) / 2;
      const show = frac >= 0.06 && r1 - r0 >= 18;
      set(t, 'x', cx + rm * Math.sin(mid));
      set(t, 'y', cy - rm * Math.cos(mid));
      set(t, 'text-anchor', 'middle');
      set(t, 'dominant-baseline', 'central');
      t.style.visibility = show ? '' : 'hidden';
      setText(t, `${Math.round(frac * 100)}%`);
      a = a1;
    });
    setText(cv, o.centreValue ?? fm(total));
    setText(cl, o.centreLabel);
    const pct = (v: number) => (total > 0 ? `${Math.round((Math.max(0, v) / total) * 1000) / 10}%` : '0%');
    fillTable(f, ['Part', 'Value', 'Share'], data.map((d) => [d.label, fm(d.value), pct(d.value)]));
    f.setLabel(o.label ?? `Donut chart, ${o.centreLabel} ${o.centreValue ?? fm(total)}`);
    hover?.refresh();
  }

  const hover = interact(f, {
    count: () => o.data.length,
    at: (x, y) => {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      if (r < r0 - 4 || r > r1 + 8) return -1;
      let ang = Math.atan2(dx, -dy);
      if (ang < 0) ang += TAU;
      return angles.findIndex(([s, e]) => e > s && ang >= s && ang < e);
    },
    show: (i) => {
      const d = o.data[i];
      const span = angles[i];
      if (!d || !span) return;
      mark(g, i);
      const mid = (span[0] + span[1]) / 2;
      const total = o.data.reduce((s, v) => s + Math.max(0, v.value), 0);
      const fm = o.format ?? fmt;
      const share = total > 0 ? `${Math.round((Math.max(0, d.value) / total) * 1000) / 10}%` : '0%';
      f.tip.show(cx + r1 * Math.sin(mid), cy - r1 * Math.cos(mid), d.label, [{ color: seriesColor(d.key, i, d.color), label: fm(d.value), value: share }], f.w, f.h);
    },
    hide: () => mark(g, -1),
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
