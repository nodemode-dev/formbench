import { withBase } from '../../app/base';
import { appIcon } from '../appicon';
import { h, keyed, setAttr, setText, show } from '../dom';
import { type Chart, Tip } from './core';
import './vs.css';

export interface SwarmDot {
  key: string;
  name: string;
  value: number;
  href: string;
  rows: { label: string; value: string }[];
}

export interface SwarmOpts {
  dots: SwarmDot[];
  label: string;
  endLabel: string;
  height: number;
  faded?: Set<string>;
}

const SIZES = [30, 26, 22, 18, 15];
const PAD = 20;
const AXIS = 26;

function pack(xs: number[], size: number, room: number): number[] | null {
  const step = size + 3;
  const placed: { x: number; y: number }[] = [];
  const out: number[] = [];
  for (const x of xs) {
    const near = placed.filter((p) => Math.abs(p.x - x) < step);
    let y = 0;
    for (let k = 0; ; k += 1) {
      y = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (step / 2);
      if (Math.abs(y) + size / 2 > room / 2) return null;
      const at = y;
      if (near.every((p) => Math.abs(p.y - at) >= step || Math.abs(p.x - x) >= step)) break;
    }
    placed.push({ x, y });
    out.push(y);
  }
  return out;
}

export function swarm(host: HTMLElement, opts: SwarmOpts): Chart<SwarmOpts> {
  let o = opts;
  let w = 0;
  let current = -1;
  const lines = h('div', { class: 'sw-lines', 'aria-hidden': 'true' });
  const end = h('span', { class: 'sw-end' });
  const dots = h('div', { class: 'sw-dots', role: 'list' });
  const root = h('div', { class: 'sw', role: 'group' }, lines, end, dots);
  const tip = new Tip(root);
  host.appendChild(root);
  const nodes = () => Array.from(dots.children) as HTMLElement[];

  const point = (i: number) => {
    const el = nodes()[i];
    const d = o.dots.find((x) => x.key === el?.dataset.key);
    if (!el || !d) return;
    tip.show(Number(el.dataset.x), Number(el.dataset.y), d.name, d.rows, w, o.height);
  };

  const place = () => {
    if (!w) return;
    const sorted = o.dots.slice().sort((a, b) => a.value - b.value || a.name.localeCompare(b.name));
    const low = Math.max(0, Math.floor(Math.min(90, ...sorted.map((d) => d.value)) / 10) * 10 - (w > 600 ? 5 : 0));
    const left = PAD;
    const right = w - PAD;
    const x = (v: number) => left + ((v - low) / (100 - low)) * (right - left);
    const room = o.height - AXIS - 22;
    const xs = sorted.map((d) => x(d.value));
    let size = SIZES[SIZES.length - 1];
    let ys = xs.map(() => 0);
    for (const s of SIZES) {
      const got = pack(xs, s, room);
      size = s;
      if (got) {
        ys = got;
        break;
      }
    }
    const mid = 22 + room / 2;
    root.style.setProperty('--sw-dot', `${size}px`);
    const ticks: number[] = [];
    for (let t = Math.ceil(low / 10) * 10; t <= 100; t += w < 480 ? 20 : 10) ticks.push(t);
    if (ticks[ticks.length - 1] !== 100) ticks.push(100);
    keyed(lines, ticks, {
      key: (t) => String(t),
      create: () => h('i', null, h('span')),
    });
    Array.from(lines.children).forEach((el, i) => {
      const t = ticks[i];
      (el as HTMLElement).style.transform = `translateX(${Math.round(x(t))}px)`;
      setAttr(el, 'data-end', t === 100 ? '' : null);
      setText(el.firstElementChild, `${t}%`);
    });
    const at = new Map(sorted.map((d, i) => [d.key, [xs[i], mid + ys[i]] as const]));
    for (const el of nodes()) {
      const p = at.get(el.dataset.key ?? '');
      if (!p) continue;
      el.dataset.x = String(p[0]);
      el.dataset.y = String(p[1]);
      el.style.transform = `translate(${Math.round(p[0] - size / 2)}px, ${Math.round(p[1] - size / 2)}px)`;
    }
  };

  const update = (next: SwarmOpts) => {
    o = next;
    root.style.blockSize = `${o.height}px`;
    setAttr(root, 'aria-label', o.label);
    setText(end, o.endLabel);
    const sorted = o.dots.slice().sort((a, b) => a.value - b.value || a.name.localeCompare(b.name));
    keyed(dots, sorted, {
      key: (d) => d.key,
      create: (d) => h('a', { class: 'sw-dot', role: 'listitem', href: withBase(d.href), tabindex: '-1', 'aria-label': `${d.name}, ${d.rows.map((r) => `${r.label} ${r.value}`).join(', ')}` }, appIcon(d.key, d.name, 30, { eager: true })),
      update: (el, d) => {
        setAttr(el, 'href', withBase(d.href));
        setAttr(el, 'aria-label', `${d.name}, ${d.rows.map((r) => `${r.label} ${r.value}`).join(', ')}`);
      },
    });
    nodes().forEach((el, i) => {
      setAttr(el, 'data-faded', o.faded?.has(el.dataset.key ?? '') ? '' : null);
      setAttr(el, 'tabindex', i === Math.max(0, current) ? '0' : '-1');
    });
    show(end, o.dots.length > 0);
    place();
  };

  const over = (e: Event) => {
    const el = (e.target as Element).closest<HTMLElement>('.sw-dot');
    if (el) point(nodes().indexOf(el));
  };
  dots.addEventListener('pointerover', over);
  dots.addEventListener('focusin', over);
  dots.addEventListener('pointerleave', () => tip.hide());
  dots.addEventListener('focusout', () => tip.hide());
  dots.addEventListener('keydown', (e) => {
    const all = nodes();
    const i = all.indexOf(document.activeElement as HTMLElement);
    const go = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
    if (i < 0 || go < 0 || go >= all.length) return;
    e.preventDefault();
    setAttr(all[i], 'tabindex', '-1');
    setAttr(all[go], 'tabindex', '0');
    current = go;
    all[go].focus({ preventScroll: true });
  });
  const ro = new ResizeObserver((entries) => {
    const nw = Math.round(entries[entries.length - 1].contentRect.width);
    if (nw === w) return;
    w = nw;
    place();
  });
  update(opts);
  ro.observe(root);
  return {
    update,
    destroy() {
      ro.disconnect();
      root.remove();
    },
  };
}
