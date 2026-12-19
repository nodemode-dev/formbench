import './charts.css';

export interface Chart<O> {
  update(opts: O): void;
  destroy(): void;
}

const NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function fmt(n: number): string {
  if (Math.abs(n) >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(n * 10) / 10);
}

function niceMax(v: number): { max: number; step: number } {
  if (v <= 0) return { max: 4, step: 1 };
  const raw = v / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const s = step < 1 ? 1 : step;
  return { max: Math.ceil(v / s) * s, step: s };
}

function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0 || w <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

function rightRounded(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0 || w <= 0) return '';
  const rr = Math.min(r, h / 2, w);
  return `M${x},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h - rr}Q${x + w},${y + h} ${x + w - rr},${y + h}H${x}Z`;
}

interface Frame {
  wrap: HTMLDivElement;
  svg: SVGSVGElement;
  tip: HTMLDivElement;
  table: HTMLTableElement;
  width: () => number;
  destroy: () => void;
}

function frame(host: HTMLElement, height: number, onResize: () => void, cls: string): Frame {
  const wrap = document.createElement('div');
  wrap.className = `fbc ${cls}`;
  wrap.style.blockSize = `${height}px`;
  const svg = svgEl('svg', { class: 'fbc-svg', role: 'img' });
  svg.setAttribute('aria-hidden', 'true');
  const tip = document.createElement('div');
  tip.className = 'fbc-tip';
  tip.hidden = true;
  const table = document.createElement('table');
  table.className = 'fbc-sr';
  wrap.append(svg, tip, table);
  host.appendChild(wrap);
  let w = host.clientWidth || 600;
  let raf = 0;
  const ro = new ResizeObserver(() => {
    const next = wrap.clientWidth;
    if (next > 0 && Math.abs(next - w) > 0.5) {
      w = next;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(onResize);
    }
  });
  ro.observe(wrap);
  return {
    wrap, svg, tip, table,
    width: () => w,
    destroy: () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      wrap.remove();
    },
  };
}

function fillTable(table: HTMLTableElement, head: string[], rows: (string | number)[][]): void {
  table.replaceChildren();
  const thead = table.createTHead().insertRow();
  for (const h of head) {
    const th = document.createElement('th');
    th.textContent = h;
    thead.appendChild(th);
  }
  const body = table.createTBody();
  for (const r of rows) {
    const tr = body.insertRow();
    for (const c of r) tr.insertCell().textContent = String(c);
  }
}

function showTip(f: Frame, x: number, y: number, title: string, rows: { label: string; value: string; color?: string }[]): void {
  f.tip.replaceChildren();
  const t = document.createElement('div');
  t.className = 'fbc-tip-title';
  t.textContent = title;
  f.tip.appendChild(t);
  for (const r of rows) {
    const line = document.createElement('div');
    line.className = 'fbc-tip-row';
    const key = document.createElement('i');
    if (r.color) key.style.background = r.color;
    const v = document.createElement('b');
    v.textContent = r.value;
    const l = document.createElement('span');
    l.textContent = r.label;
    line.append(key, v, l);
    f.tip.appendChild(line);
  }
  f.tip.hidden = false;
  const w = f.width();
  const tw = f.tip.offsetWidth;
  const left = Math.max(0, Math.min(w - tw, x + 12 > w - tw ? x - tw - 12 : x + 12));
  f.tip.style.transform = `translate(${left}px, ${Math.max(0, y - 10)}px)`;
}

function seriesColor(i: number): string {
  return `var(--fb-series-${(i % 6) + 1}, var(--accent))`;
}

export interface SparkOpts { values: number[]; height: number }

export function sparkArea(host: HTMLElement, opts: SparkOpts): Chart<SparkOpts> {
  let o = opts;
  const f = frame(host, o.height, () => draw(), 'fbc-spark');
  const area = svgEl('path', { class: 'fbc-spark-area' });
  const line = svgEl('path', { class: 'fbc-spark-line' });
  f.svg.append(area, line);
  function draw(): void {
    const w = f.width();
    const h = o.height;
    f.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const v = o.values;
    if (!v.length) {
      line.setAttribute('d', '');
      area.setAttribute('d', '');
      return;
    }
    const max = Math.max(1, ...v);
    const step = v.length > 1 ? w / (v.length - 1) : w;
    const pts = v.map((n, i) => [v.length > 1 ? i * step : w / 2, h - 2 - (n / max) * (h - 6)]);
    if (pts.length === 1) pts.unshift([0, pts[0][1]]);
    let d = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i += 1) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const mx = (x0 + x1) / 2;
      d += `C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
    }
    line.setAttribute('d', d);
    area.setAttribute('d', `${d}L${pts[pts.length - 1][0]},${h}L${pts[0][0]},${h}Z`);
    fillTable(f.table, ['Point', 'Value'], v.map((n, i) => [i + 1, n]));
  }
  draw();
  return { update(next) { o = next; draw(); }, destroy: f.destroy };
}

export interface BarDatum { label: string; value: number }
export interface BarsOpts { data: BarDatum[]; height: number; orientation: 'v' | 'h'; valueLabels?: boolean }

export interface StackOpts { categories: string[]; series: { key: string; label: string; values: number[] }[]; height: number; orientation?: 'v' | 'h' }

export function stackedBars(host: HTMLElement, opts: StackOpts): Chart<StackOpts> {
  let o = opts;
  const f = frame(host, o.height, () => draw(), 'fbc-bars');
  const grid = svgEl('g', { class: 'fbc-grid' });
  const marks = svgEl('g', { class: 'fbc-marks' });
  const axis = svgEl('g', { class: 'fbc-axis' });
  f.svg.append(grid, marks, axis);
  let hot: SVGGElement | null = null;
  function draw(): void {
    const w = f.width();
    const h = o.height;
    f.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const n = o.categories.length;
    const totals = o.categories.map((_, i) => o.series.reduce((s, se) => s + (se.values[i] ?? 0), 0));
    const { max, step } = niceMax(Math.max(0, ...totals));
    const left = 36;
    const right = 8;
    const top = 8;
    const bottom = 22;
    const ph = h - top - bottom;
    const pw = Math.max(10, w - left - right);
    grid.replaceChildren();
    axis.replaceChildren();
    for (let v = 0; v <= max + 1e-9; v += step) {
      const y = top + ph - (v / max) * ph;
      grid.appendChild(svgEl('line', { x1: left, x2: w - right, y1: y, y2: y, class: v === 0 ? 'fbc-base' : '' }));
      const t = svgEl('text', { x: left - 8, y: y + 3.5, 'text-anchor': 'end' });
      t.textContent = fmt(v);
      axis.appendChild(t);
    }
    const slot = pw / Math.max(1, n);
    const gap = slot > 6 ? Math.min(Math.max(2, slot * 0.28), 14) : 1;
    const bw = Math.max(1, slot - gap);
    const longest = o.categories.reduce((m, c) => Math.max(m, c.length), 0);
    const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(pw / Math.max(64, longest * 6.5 + 16)))));
    for (let i = 0; i < n; i += every) {
      const t = svgEl('text', { x: left + i * slot + slot / 2, y: h - 6, 'text-anchor': 'middle' });
      t.textContent = o.categories[i];
      axis.appendChild(t);
    }
    marks.replaceChildren();
    for (let i = 0; i < n; i += 1) {
      const g = svgEl('g', { class: 'fbc-col', tabindex: totals[i] > 0 ? 0 : -1 });
      const x = left + i * slot + gap / 2;
      g.appendChild(svgEl('rect', { x: left + i * slot, y: top, width: slot, height: ph, class: 'fbc-hit' }));
      let acc = 0;
      const live = o.series.map((s, si) => ({ si, v: s.values[i] ?? 0 })).filter((s) => s.v > 0);
      live.forEach((s, k) => {
        const y0 = top + ph - ((acc + s.v) / max) * ph;
        const hh = (s.v / max) * ph;
        acc += s.v;
        const last = k === live.length - 1;
        const pad = k > 0 ? 2 : 0;
        const d = last ? topRounded(x, y0, bw, Math.max(0, hh - pad), 3) : `M${x},${y0}h${bw}v${Math.max(0, hh - pad)}h${-bw}Z`;
        if (d) g.appendChild(svgEl('path', { d, fill: seriesColor(s.si), class: 'fbc-seg' }));
      });
      const show = () => {
        if (hot && hot !== g) hot.classList.remove('is-hot');
        hot = g;
        g.classList.add('is-hot');
        const rows = o.series.map((s, si) => ({ label: s.label, value: (s.values[i] ?? 0).toLocaleString('en-US'), color: seriesColor(si) }));
        if (o.series.length > 1) rows.push({ label: 'Total', value: totals[i].toLocaleString('en-US'), color: '' });
        showTip(f, x + bw / 2, top + ph - (totals[i] / max) * ph, o.categories[i], rows);
      };
      const hide = () => {
        g.classList.remove('is-hot');
        f.tip.hidden = true;
      };
      g.addEventListener('pointerenter', show);
      g.addEventListener('pointerleave', hide);
      g.addEventListener('focus', show);
      g.addEventListener('blur', hide);
      marks.appendChild(g);
    }
    fillTable(f.table, ['', ...o.series.map((s) => s.label)], o.categories.map((c, i) => [c, ...o.series.map((s) => s.values[i] ?? 0)]));
  }
  draw();
  return { update(next) { o = next; draw(); }, destroy: f.destroy };
}

export function bars(host: HTMLElement, opts: BarsOpts): Chart<BarsOpts> {
  const toStack = (b: BarsOpts): StackOpts => ({ categories: b.data.map((d) => d.label), series: [{ key: 'value', label: 'Value', values: b.data.map((d) => d.value) }], height: b.height });
  if (opts.orientation === 'v') {
    const inner = stackedBars(host, toStack(opts));
    return { update(next) { inner.update(toStack(next)); }, destroy: inner.destroy };
  }
  let o = opts;
  const f = frame(host, o.height, () => draw(), 'fbc-hbars');
  const marks = svgEl('g', { class: 'fbc-marks' });
  f.svg.appendChild(marks);
  function draw(): void {
    const w = f.width();
    f.svg.setAttribute('viewBox', `0 0 ${w} ${o.height}`);
    marks.replaceChildren();
    const max = Math.max(1, ...o.data.map((d) => d.value));
    const rh = o.height / Math.max(1, o.data.length);
    const left = 110;
    o.data.forEach((d, i) => {
      const bw = ((w - left - 40) * d.value) / max;
      const t = svgEl('text', { x: left - 8, y: i * rh + rh / 2 + 4, 'text-anchor': 'end', class: 'fbc-label' });
      t.textContent = d.label;
      marks.append(t, svgEl('path', { d: rightRounded(left, i * rh + 2, bw, rh - 4, 3), fill: seriesColor(0) }));
      if (o.valueLabels) {
        const v = svgEl('text', { x: left + bw + 6, y: i * rh + rh / 2 + 4, class: 'fbc-label' });
        v.textContent = fmt(d.value);
        marks.appendChild(v);
      }
    });
    fillTable(f.table, ['Label', 'Value'], o.data.map((d) => [d.label, d.value]));
  }
  draw();
  return { update(next) { o = next; draw(); }, destroy: f.destroy };
}

export interface LegendOpts { items: { key: string; label: string }[] }

export function legend(host: HTMLElement, opts: LegendOpts): Chart<LegendOpts> {
  const ul = document.createElement('ul');
  ul.className = 'fbc-legend';
  host.appendChild(ul);
  function draw(o: LegendOpts): void {
    ul.replaceChildren();
    o.items.forEach((it, i) => {
      const li = document.createElement('li');
      const chip = document.createElement('i');
      chip.style.background = seriesColor(i);
      const label = document.createElement('span');
      label.textContent = it.label;
      li.append(chip, label);
      ul.appendChild(li);
    });
  }
  draw(opts);
  return { update: draw, destroy: () => ul.remove() };
}
