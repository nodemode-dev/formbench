import {
  type BaseOpts,
  type Chart,
  CHAR_W,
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
  svg,
  ticks,
  valueGrid,
} from './core';
import { headLegend } from './legend';

export interface DumbbellRow {
  label: string;
  short?: string;
  a: number | null;
  b: number | null;
  aLabel: string;
  bLabel: string;
  c?: number | null;
  cLabel?: string;
}

export interface DumbbellOpts extends BaseOpts {
  rows: DumbbellRow[];
  domain?: [number, number];
  aName?: string;
  bName?: string;
  cName?: string;
  aColor?: string;
  bColor?: string;
  legend?: boolean;
}

export function dumbbell(host: HTMLElement, opts: DumbbellOpts): Chart<DumbbellOpts> {
  let o = opts;
  let top = 0;
  let band = 0;
  let pos: { a: number | null; b: number | null; c: number | null; y: number }[] = [];
  const f = frame(host, 'dumbbell', o.height, () => paint());
  const ax = axes(f.svg);
  const links = svg('g', 'fb-chart-marks', f.svg);
  const cTicks = svg('g', 'fb-chart-marks', f.svg);
  const bDots = svg('g', 'fb-chart-marks', f.svg);
  const aDots = svg('g', 'fb-chart-marks', f.svg);
  const ca = () => o.aColor ?? seriesColor(undefined, 0);
  const cb = () => o.bColor ?? seriesColor(undefined, 1);

  function legendItems() {
    return o.legend === false ? null : [
      { key: 'dot', label: o.aName ?? 'A', color: ca() },
      { key: 'ring', label: o.bName ?? 'B', color: cb() },
      ...(o.cName ? [{ key: 'target', label: o.cName, color: 'var(--ink)' }] : []),
    ];
  }

  function paint(): void {
    const rows = o.rows;
    const fm = o.format ?? fmt;
    const fa = o.format ?? fmtAxis;
    const vals = rows.flatMap((r) => [r.a, r.b]).filter((v): v is number => v !== null && Number.isFinite(v));
    const dmax = o.domain ? o.domain[1] : Math.max(1, ...vals) <= 100 ? 100 : Math.max(...vals);
    const dmin = o.domain ? o.domain[0] : Math.min(0, ...vals);
    const tv = ticks(dmax, 4, dmin);
    const lo = o.domain ? dmin : tv[0];
    const hi = o.domain ? dmax : tv[tv.length - 1];
    const wide = Math.ceil(rows.reduce((m, r) => Math.max(m, r.label.length), 0) * CHAR_W) + 12;
    const room = Math.round(f.w * 0.34);
    const labels = rows.map((r) => (wide > room ? r.short ?? r.label : r.label));
    const gutter = Math.min(Math.ceil(labels.reduce((m, l) => Math.max(m, l.length), 0) * CHAR_W) + 12, room);
    const left = gutter;
    const right = f.w - 10;
    top = 2;
    const bottom = f.h - 18;
    band = rows.length ? (bottom - top) / rows.length : 0;
    const x = (v: number) => left + ((v - lo) / (hi - lo || 1)) * (right - left);
    valueGrid(ax, tv.filter((t) => t >= lo && t <= hi), x, top, bottom, true, bottom + 6, fa);
    const centres = rows.map((_, i) => top + band * i + band / 2);
    catLabels(ax.y, labels, centres, left - 8, band, true, gutter - 12);
    const ls = pool(links, 'line', rows.length, 'fb-chart-link');
    const as = pool(aDots, 'circle', rows.length, 'fb-chart-dot');
    const bs = pool(bDots, 'circle', rows.length, 'fb-chart-ring');
    const cs = pool(cTicks, 'line', rows.length, 'fb-chart-target');
    if (aDots.style.fill !== ca()) aDots.style.fill = ca();
    if (bDots.style.stroke !== cb()) bDots.style.stroke = cb();
    const r = Math.max(2.5, Math.min(6, band * 0.3));
    pos = [];
    rows.forEach((row, i) => {
      const y = centres[i];
      const xa = row.a === null ? null : x(row.a);
      const xb = row.b === null ? null : x(row.b);
      const xc = row.c === null || row.c === undefined ? null : x(row.c);
      pos.push({ a: xa, b: xb, c: xc, y });
      set(cs[i], 'x1', xc ?? left);
      set(cs[i], 'x2', xc ?? left);
      set(cs[i], 'y1', y - band * 0.36);
      set(cs[i], 'y2', y + band * 0.36);
      cs[i].style.visibility = xc === null ? 'hidden' : '';
      set(ls[i], 'y1', y);
      set(ls[i], 'y2', y);
      set(ls[i], 'x1', xa ?? xb ?? left);
      set(ls[i], 'x2', xb ?? xa ?? left);
      for (const [el, cx] of [[as[i], xa], [bs[i], xb]] as const) {
        set(el, 'cx', cx ?? left);
        set(el, 'cy', y);
        set(el, 'r', r);
        el.style.visibility = cx === null ? 'hidden' : '';
      }
    });
    const show = (v: number | null) => (v === null ? 'untested' : fm(v));
    fillTable(f, ['Row', o.aName ?? 'A', o.bName ?? 'B', ...(o.cName ? [o.cName] : [])], rows.map((row) => [row.label, `${row.aLabel} ${show(row.a)}`, `${row.bLabel} ${show(row.b)}`, ...(o.cName ? [row.cLabel ?? 'None'] : [])]));
    f.setLabel(o.label ?? `Dumbbell chart comparing ${o.aName ?? 'A'} and ${o.bName ?? 'B'} across ${rows.length} rows`);
    hover?.refresh();
  }

  const hover = interact(
    f,
    {
      count: () => o.rows.length,
      at: (_x, y) => {
        const i = Math.floor((y - top) / (band || 1));
        return i >= 0 && i < o.rows.length ? i : -1;
      },
      show: (i) => {
        const row = o.rows[i];
        const p = pos[i];
        if (!row || !p) return;
        f.band.show(0, top + band * i, f.w, band);
        const fm = o.format ?? fmt;
        const show = (v: number | null) => (v === null ? 'untested' : fm(v));
        const tipRows = [
          { color: ca(), label: row.aLabel, value: show(row.a) },
          { color: cb(), label: row.bLabel, value: show(row.b) },
        ];
        if (row.c !== null && row.c !== undefined) tipRows.push({ color: 'var(--ink)', label: row.cLabel ?? o.cName ?? '', value: show(row.c) });
        if (row.a !== null && row.b !== null) {
          const diff = row.a - row.b;
          tipRows.push({ color: '', label: 'Difference', value: `${diff > 0 ? '+' : ''}${fm(diff)}` });
        }
        f.tip.show(Math.max(p.a ?? 0, p.b ?? 0), p.y, row.label, tipRows, f.w, f.h);
      },
      hide: () => undefined,
    },
    true,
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
