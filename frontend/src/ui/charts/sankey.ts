import type { Flow } from '../../engine/analytics-types';
import { icon } from '../icons';
import './sankey.css';

export interface SankeyOptions {
  flows: Flow[];
  height: number;
  top?: number;
  label?: (id: string) => string;
  colour?: (id: string, index: number) => string;
  rank?: (id: string) => number | null;
  unit?: string;
  empty?: string;
  toolbar?: HTMLElement | null;
  onTop?: (top: number) => void;
}

export interface SankeyChart {
  update(opts: Partial<SankeyOptions>): void;
  destroy(): void;
  controls: HTMLElement;
}

interface Node {
  id: string;
  label: string;
  colour: string;
  inV: number;
  outV: number;
  value: number;
  col: number;
  x: number;
  y: number;
  h: number;
  ins: Link[];
  outs: Link[];
}

interface Link {
  key: string;
  src: Node;
  tgt: Node;
  value: number;
  w: number;
  sy: number;
  ty: number;
}

const SVG = 'http://www.w3.org/2000/svg';
const TOPS = [25, 50, 100, 0];
const NODE_W = 10;
const PAD = 10;
const SLOT = 18;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 4;
const SERIES_FALLBACK = ['var(--accent)', 'var(--fb-rival)', 'var(--fb-full)', 'var(--fb-part)', 'var(--fb-none)', 'var(--fb-bar)', 'var(--ink-soft)', 'var(--fb-rival)', 'var(--fb-full)', 'var(--fb-part)'];
let uid = 0;

export function seriesColour(i: number): string {
  const n = i % 10;
  return `var(--fb-series-${n + 1}, ${SERIES_FALLBACK[n]})`;
}

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function put(el: Element, name: string, value: string | number): void {
  const v = String(value);
  if (el.getAttribute(name) !== v) el.setAttribute(name, v);
}

function text(el: Element, value: string): void {
  if (el.textContent !== value) el.textContent = value;
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function sync<T>(parent: Element, items: T[], key: (t: T) => string, create: (t: T) => Element, update: (el: Element, t: T) => void): void {
  const have = new Map<string, Element>();
  for (const child of Array.from(parent.children)) {
    const k = child.getAttribute('data-key');
    if (k !== null) have.set(k, child);
  }
  const keep = new Set<string>();
  let cursor: Element | null = parent.firstElementChild;
  for (const item of items) {
    const k = key(item);
    keep.add(k);
    let el = have.get(k);
    if (!el) {
      el = create(item);
      el.setAttribute('data-key', k);
    }
    update(el, item);
    if (el !== cursor) parent.insertBefore(el, cursor);
    else cursor = cursor.nextElementSibling;
  }
  for (const [k, el] of have) if (!keep.has(k)) el.remove();
}

function merge(flows: Flow[]): Flow[] {
  const map = new Map<string, Flow>();
  for (const f of flows) {
    if (!(f.value > 0) || f.from === f.to) continue;
    const k = `${f.from}\u0000${f.to}`;
    const known = map.get(k);
    if (known) known.value += f.value;
    else map.set(k, { from: f.from, to: f.to, value: f.value });
  }
  return [...map.values()].sort((a, b) => b.value - a.value || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

export function sankey(host: HTMLElement, initial: SankeyOptions): SankeyChart {
  let opts: SankeyOptions = { top: 50, unit: 'rows', ...initial };
  const id = `sk${++uid}`;

  const root = document.createElement('div');
  root.className = 'sk';
  const caption = document.createElement('p');
  caption.className = 'sk-caption';
  const view = document.createElement('div');
  view.className = 'sk-view';
  view.tabIndex = 0;
  view.setAttribute('role', 'img');
  const surface = svg('svg', { class: 'sk-svg', width: '100%', height: '100%' });
  const defs = svg('defs');
  const world = svg('g', { class: 'sk-world' });
  const gLinks = svg('g', { class: 'sk-links' });
  const gNodes = svg('g', { class: 'sk-nodes' });
  world.append(gLinks, gNodes);
  surface.append(defs, world);
  const empty = document.createElement('p');
  empty.className = 'sk-empty';
  empty.hidden = true;
  const tip = document.createElement('div');
  tip.className = 'sk-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  const head = document.createElement('strong');
  const body = document.createElement('span');
  tip.append(head, body);
  view.append(surface, empty, tip);
  const table = document.createElement('table');
  table.className = 'sr-only';
  const tcap = document.createElement('caption');
  const thead = document.createElement('thead');
  thead.innerHTML = '<tr><th scope="col">From</th><th scope="col">To</th><th scope="col">Value</th></tr>';
  const tbody = document.createElement('tbody');
  table.append(tcap, thead, tbody);
  root.append(caption, view, table);

  const controls = document.createElement('div');
  controls.className = 'sk-controls';
  const topSeg = document.createElement('div');
  topSeg.className = 'seg sk-top';
  topSeg.setAttribute('role', 'group');
  topSeg.setAttribute('aria-label', 'Flows shown');
  const showLabel = document.createElement('span');
  showLabel.className = 'sk-show';
  showLabel.textContent = 'Show';
  topSeg.append(showLabel);
  const topButtons = TOPS.map((n) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.top = String(n);
    b.textContent = n === 0 ? 'All' : `Top ${n}`;
    b.addEventListener('click', () => {
      apply({ top: n });
      opts.onTop?.(n);
    });
    topSeg.append(b);
    return b;
  });
  const zoomGroup = document.createElement('div');
  zoomGroup.className = 'seg sk-zoom';
  zoomGroup.setAttribute('role', 'group');
  zoomGroup.setAttribute('aria-label', 'Zoom');
  const zBtn = (label: string, child: Element | string, fn: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.append(child);
    b.addEventListener('click', fn);
    return b;
  };
  const pct = document.createElement('output');
  pct.className = 'sk-pct';
  pct.textContent = '100%';
  zoomGroup.append(
    zBtn('Zoom out', icon('minus', 's'), () => zoomAt(1 / 1.25)),
    pct,
    zBtn('Zoom in', icon('plus', 's'), () => zoomAt(1.25)),
    zBtn('Actual size', '1:1', () => setView(1, 0, 0, true)),
    zBtn('Fit to view', icon('target', 's'), () => fit()),
  );
  controls.append(topSeg, zoomGroup);

  if (opts.toolbar) opts.toolbar.append(controls);
  else {
    const bar = document.createElement('div');
    bar.className = 'sk-bar';
    bar.append(controls);
    root.prepend(bar);
  }
  host.append(root);

  let nodes: Node[] = [];
  let links: Link[] = [];
  let contentW = 0;
  let contentH = 0;
  let k = 1;
  let tx = 0;
  let ty = 0;
  let userView = false;
  let width = 0;
  let focus: { kind: 'node' | 'link'; key: string } | null = null;

  function setView(nk: number, ntx: number, nty: number, user: boolean): void {
    k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nk));
    tx = ntx;
    ty = nty;
    userView = user;
    put(world, 'transform', `translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${k.toFixed(4)})`);
    text(pct, `${Math.round(k * 100)}%`);
  }

  function fit(): void {
    const vw = view.clientWidth || width;
    const vh = opts.height;
    if (!contentW || !contentH || !vw) return setView(1, 0, 0, false);
    const nk = Math.min(1, vw / contentW, vh / contentH);
    setView(nk, (vw - contentW * nk) / 2, Math.max(0, (vh - contentH * nk) / 2), false);
  }

  function zoomAt(f: number, cx = (view.clientWidth || width) / 2, cy = opts.height / 2): void {
    const nk = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k * f));
    const r = nk / k;
    setView(nk, cx - (cx - tx) * r, cy - (cy - ty) * r, true);
  }

  function build(): void {
    const all = merge(opts.flows);
    const top = opts.top ?? 50;
    const shown = top > 0 ? all.slice(0, top) : all;
    const total = all.reduce((s, f) => s + f.value, 0);
    const shownTotal = shown.reduce((s, f) => s + f.value, 0);
    const share = total ? ((shownTotal / total) * 100).toFixed(1) : '0.0';
    text(
      caption,
      all.length === 0
        ? opts.empty ?? 'No flows to show yet.'
        : shown.length === all.length
          ? `Showing all ${fmt(all.length)} flows.`
          : `Showing the ${fmt(shown.length)} largest of ${fmt(all.length)} flows, ${share}% of the total. All flows are in the Flows and Nodes tabs.`,
    );
    for (const b of topButtons) b.setAttribute('aria-pressed', String(Number(b.dataset.top) === top));

    const map = new Map<string, Node>();
    const order: string[] = [];
    const nodeOf = (nid: string): Node => {
      let n = map.get(nid);
      if (!n) {
        n = { id: nid, label: opts.label ? opts.label(nid) : nid, colour: '', inV: 0, outV: 0, value: 0, col: 0, x: 0, y: 0, h: 0, ins: [], outs: [] };
        map.set(nid, n);
        order.push(nid);
      }
      return n;
    };
    links = shown.map((f) => {
      const src = nodeOf(f.from);
      const tgt = nodeOf(f.to);
      const l: Link = { key: `${f.from}\u0000${f.to}`, src, tgt, value: f.value, w: 0, sy: 0, ty: 0 };
      src.outs.push(l);
      tgt.ins.push(l);
      src.outV += f.value;
      tgt.inV += f.value;
      return l;
    });
    nodes = order.map((nid) => map.get(nid) as Node);
    for (const n of nodes) n.value = Math.max(n.inV, n.outV);
    const depth = new Map<string, number>();
    const limit = new Set(all.flatMap((f) => [f.from, f.to])).size;
    for (let pass = 0; pass < limit; pass++) {
      let moved = false;
      for (const f of all) {
        const want = (depth.get(f.from) ?? 0) + 1;
        if ((depth.get(f.to) ?? 0) < want) {
          depth.set(f.to, want);
          moved = true;
        }
      }
      if (!moved) break;
    }
    for (const n of nodes) n.col = depth.get(n.id) ?? 0;
    const used = [...new Set(nodes.map((n) => n.col))].sort((a, b) => a - b);
    for (const n of nodes) n.col = used.indexOf(n.col);
    const maxCol = nodes.reduce((m, n) => Math.max(m, n.col), 0);
    const gid = new Map<Link, string>(links.map((l, i) => [l, `${id}-${i}`]));
    nodes.forEach((n, i) => {
      n.colour = opts.colour ? opts.colour(n.id, i) : seriesColour(i);
    });
    const cols: Node[][] = Array.from({ length: maxCol + 1 }, () => []);
    for (const n of nodes) cols[n.col].push(n);
    for (const c of cols) {
      c.sort((a, b) => {
        const ra = opts.rank?.(a.id) ?? null;
        const rb = opts.rank?.(b.id) ?? null;
        if (ra !== null && rb !== null && ra !== rb) return ra - rb;
        if (ra !== null && rb === null) return -1;
        if (rb !== null && ra === null) return 1;
        return b.value - a.value || a.label.localeCompare(b.label);
      });
    }

    width = Math.max(320, view.clientWidth || host.clientWidth || 640);
    contentW = width;
    const base = Math.max(opts.height - PAD * 2, cols.reduce((m, c) => Math.max(m, c.length * SLOT), 0));
    let ky = Infinity;
    for (const c of cols) {
      const sum = c.reduce((s, n) => s + n.value, 0);
      if (sum > 0) ky = Math.min(ky, (base - (c.length - 1) * PAD) / sum);
    }
    if (!Number.isFinite(ky) || ky <= 0) ky = 1;
    let tallest = 0;
    const heights = cols.map((c) => {
      const hgt = c.reduce((s, n) => s + Math.max(n.value * ky, 2, SLOT - PAD) + PAD, 0) - PAD;
      tallest = Math.max(tallest, hgt);
      return hgt;
    });
    contentH = Math.max(opts.height, tallest + PAD * 2);
    const step = maxCol > 0 ? (contentW - NODE_W) / maxCol : 0;
    cols.forEach((c, ci) => {
      let y = (contentH - heights[ci]) / 2;
      for (const n of c) {
        n.x = maxCol > 0 ? ci * step : (contentW - NODE_W) / 2;
        n.h = Math.max(n.value * ky, 2);
        n.y = y;
        y += Math.max(n.h, SLOT - PAD) + PAD;
      }
    });
    for (const n of nodes) {
      n.outs.sort((a, b) => a.tgt.y - b.tgt.y);
      n.ins.sort((a, b) => a.src.y - b.src.y);
      let so = n.y;
      for (const l of n.outs) {
        l.w = Math.max(l.value * ky, 1);
        l.sy = so;
        so += l.value * ky;
      }
      let ti = n.y;
      for (const l of n.ins) {
        l.ty = ti;
        ti += l.value * ky;
      }
    }

    sync(
      defs,
      links,
      (l) => l.key,
      () => {
        const g = svg('linearGradient', { gradientUnits: 'userSpaceOnUse' });
        g.append(svg('stop', { offset: '0' }), svg('stop', { offset: '1' }));
        return g;
      },
      (el, l) => {
        put(el, 'id', gid.get(l) ?? id);
        put(el, 'x1', (l.src.x + NODE_W).toFixed(1));
        put(el, 'x2', l.tgt.x.toFixed(1));
        put(el, 'y1', '0');
        put(el, 'y2', '0');
        const [a, b] = Array.from(el.children);
        put(a, 'style', `stop-color: ${l.src.colour}`);
        put(b, 'style', `stop-color: ${l.tgt.colour}`);
      },
    );
    sync(
      gLinks,
      links,
      (l) => l.key,
      () => svg('path', { class: 'sk-link' }),
      (el, l) => {
        const x0 = l.src.x + NODE_W;
        const x1 = l.tgt.x;
        const xm = (x0 + x1) / 2;
        const s0 = l.sy;
        const s1 = l.sy + l.w;
        const t0 = l.ty;
        const t1 = l.ty + l.w;
        put(el, 'd', `M${x0.toFixed(1)} ${s0.toFixed(1)}C${xm.toFixed(1)} ${s0.toFixed(1)} ${xm.toFixed(1)} ${t0.toFixed(1)} ${x1.toFixed(1)} ${t0.toFixed(1)}L${x1.toFixed(1)} ${t1.toFixed(1)}C${xm.toFixed(1)} ${t1.toFixed(1)} ${xm.toFixed(1)} ${s1.toFixed(1)} ${x0.toFixed(1)} ${s1.toFixed(1)}Z`);
        put(el, 'fill', `url(#${gid.get(l) ?? id})`);
        put(el, 'data-from', l.src.id);
        put(el, 'data-to', l.tgt.id);
      },
    );
    sync(
      gNodes,
      nodes,
      (n) => n.id,
      () => {
        const g = svg('g', { class: 'sk-node', tabindex: '0', role: 'listitem' });
        const t = svg('text', { class: 'sk-label', dy: '0.35em' });
        t.append(svg('tspan', { class: 'sk-name' }), svg('tspan', { class: 'sk-value', dx: '0.4em' }));
        g.append(svg('rect', { class: 'sk-rect', rx: '1.5' }), t);
        return g;
      },
      (el, n) => {
        const [rect, label] = Array.from(el.children);
        put(rect, 'x', n.x.toFixed(1));
        put(rect, 'y', n.y.toFixed(1));
        put(rect, 'width', NODE_W);
        put(rect, 'height', n.h.toFixed(1));
        put(rect, 'style', `fill: ${n.colour}`);
        const last = n.col === maxCol && maxCol > 0;
        put(label, 'x', (last ? n.x - 6 : n.x + NODE_W + 6).toFixed(1));
        put(label, 'y', (n.y + n.h / 2).toFixed(1));
        put(label, 'text-anchor', last ? 'end' : 'start');
        const [name, val] = Array.from(label.children);
        text(name, n.label);
        text(val, fmt(n.value));
        put(el, 'aria-label', `${n.label}: in ${fmt(n.inV)}, out ${fmt(n.outV)}`);
      },
    );
    gNodes.setAttribute('role', 'list');
    view.setAttribute('aria-label', `Sankey diagram, ${caption.textContent}`);
    empty.hidden = links.length > 0;
    text(empty, opts.empty ?? 'No flows to show yet.');

    text(tcap, caption.textContent ?? '');
    const label = (nid: string) => (opts.label ? opts.label(nid) : nid);
    sync(
      tbody,
      all,
      (f) => `${f.from}\u0000${f.to}`,
      () => {
        const tr = document.createElement('tr');
        tr.append(document.createElement('td'), document.createElement('td'), document.createElement('td'));
        return tr;
      },
      (el, f) => {
        const [a, b, c] = Array.from(el.children);
        text(a, label(f.from));
        text(b, label(f.to));
        text(c, fmt(f.value));
      },
    );
    paintFocus();
    if (!userView) fit();
  }

  function paintFocus(): void {
    const on = new Set<string>();
    const lit = new Set<string>();
    if (focus?.kind === 'node') {
      lit.add(focus.key);
      for (const l of links) {
        if (l.src.id === focus.key || l.tgt.id === focus.key) {
          on.add(l.key);
          lit.add(l.src.id);
          lit.add(l.tgt.id);
        }
      }
    } else if (focus?.kind === 'link') {
      const l = links.find((x) => x.key === focus?.key);
      if (l) {
        on.add(l.key);
        lit.add(l.src.id);
        lit.add(l.tgt.id);
      }
    }
    root.classList.toggle('is-focus', focus !== null);
    for (const el of Array.from(gLinks.children)) el.classList.toggle('is-on', on.has(el.getAttribute('data-key') ?? ''));
    for (const el of Array.from(gNodes.children)) el.classList.toggle('is-on', lit.has(el.getAttribute('data-key') ?? ''));
  }

  function showTip(lines: [string, string], cx: number, cy: number): void {
    text(head, lines[0]);
    text(body, lines[1]);
    tip.hidden = false;
    const vw = view.clientWidth;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    const x = Math.min(Math.max(8, cx + 14), vw - tw - 8);
    const y = cy + 14 + th > opts.height ? cy - th - 10 : cy + 14;
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  function hideTip(): void {
    tip.hidden = true;
  }

  function describe(kind: 'node' | 'link', key: string): [string, string] | null {
    const unit = opts.unit ?? 'rows';
    const total = links.reduce((s, l) => s + l.value, 0) || 1;
    if (kind === 'node') {
      const n = nodes.find((x) => x.id === key);
      if (!n) return null;
      const parts = [n.inV ? `In ${fmt(n.inV)}` : '', n.outV ? `Out ${fmt(n.outV)}` : ''].filter(Boolean).join(', ');
      return [n.label, `${parts} ${unit}`];
    }
    const l = links.find((x) => x.key === key);
    if (!l) return null;
    return [`${l.src.label} to ${l.tgt.label}`, `${fmt(l.value)} ${unit}, ${((l.value / total) * 100).toFixed(1)}% of shown`];
  }

  function targetOf(e: Event): { kind: 'node' | 'link'; key: string } | null {
    const el = (e.target as Element | null)?.closest?.('[data-key]');
    if (!el || !world.contains(el)) return null;
    const key = el.getAttribute('data-key') ?? '';
    return { kind: el.classList.contains('sk-node') ? 'node' : 'link', key };
  }

  let drag: { x: number; y: number; tx: number; ty: number; moved: boolean; pid: number } | null = null;

  const onMove = (e: PointerEvent) => {
    const r = view.getBoundingClientRect();
    if (drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 3) {
        drag.moved = true;
        root.classList.add('is-panning');
        hideTip();
      }
      if (drag.moved) setView(k, drag.tx + dx, drag.ty + dy, true);
      return;
    }
    const t = targetOf(e);
    if (!t) {
      if (focus) {
        focus = null;
        paintFocus();
      }
      hideTip();
      return;
    }
    if (focus?.key !== t.key || focus.kind !== t.kind) {
      focus = t;
      paintFocus();
    }
    const d = describe(t.kind, t.key);
    if (d) showTip(d, e.clientX - r.left, e.clientY - r.top);
  };
  const onLeave = () => {
    if (drag) return;
    focus = null;
    paintFocus();
    hideTip();
  };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, tx, ty, moved: false, pid: e.pointerId };
    view.setPointerCapture(e.pointerId);
  };
  const onUp = () => {
    if (!drag) return;
    if (view.hasPointerCapture(drag.pid)) view.releasePointerCapture(drag.pid);
    drag = null;
    root.classList.remove('is-panning');
  };
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const r = view.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') zoomAt(1.25);
    else if (e.key === '-' || e.key === '_') zoomAt(1 / 1.25);
    else if (e.key === '0') fit();
    else if (e.key.startsWith('Arrow') && e.target === view) {
      const s = 40;
      const dx = e.key === 'ArrowLeft' ? s : e.key === 'ArrowRight' ? -s : 0;
      const dy = e.key === 'ArrowUp' ? s : e.key === 'ArrowDown' ? -s : 0;
      setView(k, tx + dx, ty + dy, true);
    } else return;
    e.preventDefault();
  };
  const onFocusIn = (e: FocusEvent) => {
    const t = targetOf(e);
    if (!t) return;
    focus = t;
    paintFocus();
    const el = e.target as SVGGElement;
    const vr = view.getBoundingClientRect();
    const br = el.getBoundingClientRect();
    const d = describe(t.kind, t.key);
    if (d) showTip(d, br.right - vr.left, br.top - vr.top);
  };
  const onFocusOut = () => {
    focus = null;
    paintFocus();
    hideTip();
  };
  view.addEventListener('pointermove', onMove);
  view.addEventListener('pointerleave', onLeave);
  view.addEventListener('pointerdown', onDown);
  view.addEventListener('pointerup', onUp);
  view.addEventListener('pointercancel', onUp);
  view.addEventListener('wheel', onWheel, { passive: false });
  view.addEventListener('keydown', onKey);
  view.addEventListener('focusin', onFocusIn);
  view.addEventListener('focusout', onFocusOut);

  view.style.blockSize = `${opts.height}px`;
  let raf = 0;
  const ro = new ResizeObserver(() => {
    const w = view.clientWidth;
    if (!w || Math.abs(w - width) < 1) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(build);
  });
  ro.observe(view);

  function apply(next: Partial<SankeyOptions>): void {
    const flowsChanged = next.flows !== undefined && next.flows !== opts.flows;
    opts = { ...opts, ...next };
    view.style.blockSize = `${opts.height}px`;
    if (flowsChanged) userView = false;
    build();
  }

  build();

  return {
    controls,
    update: apply,
    destroy() {
      ro.disconnect();
      cancelAnimationFrame(raf);
      controls.remove();
      root.remove();
    },
  };
}
