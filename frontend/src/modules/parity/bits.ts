import type { ComparisonDTO, ProductDTO, ScoreDTO } from '../../engine/types';
import { delayedIndicator, h, keyed, setAttr, setText, show, toggle } from '../../ui/dom';
import { num, plural, pts } from '../../ui/format';
import { icon } from '../../ui/icons';
import { baselineOf, inProgress, isBuilt, loadComparison, orderLanes, pendingLabel, rivalLeads, scorePct } from './data';

export function hue(el: HTMLElement, p: Pick<ProductDTO, 'id' | 'hue'>): HTMLElement {
  setAttr(el, 'data-product', p.id);
  const custom = p.hue && typeof CSS !== 'undefined' && CSS.supports('color', p.hue) ? p.hue : null;
  if (custom) {
    el.style.setProperty('--pv-hue-src', custom);
    setAttr(el, 'data-pv-hue', '');
  } else if (el.hasAttribute('data-pv-hue')) {
    el.style.removeProperty('--pv-hue-src');
    el.removeAttribute('data-pv-hue');
  }
  return el;
}

let tipEl: HTMLElement | null = null;
let tipHead: HTMLElement;
let tipValue: HTMLElement;
let tipBody: HTMLElement;

function tipNode(): HTMLElement {
  if (!tipEl) {
    tipHead = h('span', { class: 'pv-tip-head' });
    tipValue = h('strong', { class: 'pv-tip-value' });
    tipBody = h('span', { class: 'pv-tip-body' });
    tipEl = h('div', { class: 'pv-tip', role: 'tooltip', hidden: true }, h('span', { class: 'pv-tip-top' }, tipValue, tipHead), tipBody);
    (document.getElementById('fr-overlay-root') ?? document.body).appendChild(tipEl);
    document.getElementById('fr-stage')?.addEventListener('scroll', hideTip, { passive: true });
  }
  return tipEl;
}

export interface TipContent {
  head: string;
  value?: string;
  body: string;
}

export function showTip(c: TipContent, x: number, y: number): void {
  const el = tipNode();
  setText(tipHead, c.head);
  setText(tipValue, c.value ?? '');
  show(tipValue, Boolean(c.value));
  setText(tipBody, c.body);
  show(el, true);
  const w = el.offsetWidth;
  const ht = el.offsetHeight;
  const left = Math.max(8, Math.min(x + 14, window.innerWidth - w - 8));
  const top = y + 18 + ht > window.innerHeight - 8 ? Math.max(8, y - ht - 12) : y + 18;
  el.style.insetInlineStart = `${Math.round(left)}px`;
  el.style.insetBlockStart = `${Math.round(top)}px`;
}

export function hideTip(): void {
  if (tipEl) show(tipEl, false);
}

export function attachTip(el: HTMLElement, content: () => TipContent | null): void {
  el.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const c = content();
    if (c) showTip(c, e.clientX, e.clientY);
  });
  el.addEventListener('pointerleave', hideTip);
  el.addEventListener('focus', () => {
    const c = content();
    if (!c) return;
    const r = el.getBoundingClientRect();
    showTip(c, r.left + Math.min(r.width / 2, 240), r.bottom - 8);
  });
  el.addEventListener('blur', hideTip);
}

export interface Meter {
  el: HTMLElement;
  set: (s: Pick<ScoreDTO, 'full' | 'partial' | 'none'> | null) => void;
}

export function meter(extra = ''): Meter {
  const full = h('i', { class: 'm-full' });
  const part = h('i', { class: 'm-part' });
  const none = h('i', { class: 'm-none' });
  const el = h('div', { class: `meter pv-meter${extra ? ` ${extra}` : ''}`, role: 'img' }, full, part, none);
  const seg = (node: HTMLElement, count: number) => {
    show(node, count > 0);
    const next = `${count} 1 0%`;
    if (node.style.flex !== next) node.style.flex = next;
  };
  const set: Meter['set'] = (s) => {
    seg(full, s?.full ?? 0);
    seg(part, s?.partial ?? 0);
    seg(none, s?.none ?? 0);
    setAttr(el, 'aria-label', s ? `${s.full} full, ${s.partial} partial, ${s.none} none` : 'Not graded yet');
  };
  set(null);
  return { el, set };
}

export function countsText(s: ScoreDTO): string {
  return `${num(s.full)} full · ${num(s.partial)} partial · ${num(s.none)} none`;
}

export interface Track {
  el: HTMLElement;
  set: (p: ProductDTO) => void;
}

export function chartTrack(): Track {
  const full = h('i', { class: 'pv-fill-full' });
  const part = h('i', { class: 'pv-fill-part' });
  const fill = h('span', { class: 'pv-fill' }, full, part);
  const dia = h('span', { class: 'pv-dia', 'aria-hidden': 'true' });
  const phText = h('span', { class: 'pv-ph-text' });
  const phDot = h('i', { class: 'pv-dot', 'aria-hidden': 'true' });
  const ph = h('span', { class: 'pv-ph' }, phDot, phText);
  const el = h('span', { class: 'pv-track' }, fill, dia, ph);
  const set = (p: ProductDTO) => {
    const s = p.official;
    const built = isBuilt(p) && s !== null && s.n > 0;
    show(fill, built);
    show(ph, !built);
    toggle(el, 'pv-track-pending', !built);
    if (!built || !s) {
      show(dia, false);
      setText(phText, pendingLabel(p));
      show(phDot, inProgress(p));
      return;
    }
    const wf = (100 * s.full) / s.n;
    const wp = (50 * s.partial) / s.n;
    const width = `${Math.max(0, Math.min(100, wf + wp)).toFixed(3)}%`;
    if (fill.style.inlineSize !== width) fill.style.inlineSize = width;
    const ff = `${s.full} 1 0%`;
    const pf = `${s.partial * 0.5} 1 0%`;
    if (full.style.flex !== ff) full.style.flex = ff;
    if (part.style.flex !== pf) part.style.flex = pf;
    show(full, s.full > 0);
    show(part, s.partial > 0);
    toggle(fill, 'pv-fill-split', s.full > 0 && s.partial > 0);
    const rival = p.best_rival;
    show(dia, Boolean(rival && rival.n));
    if (rival && rival.n) {
      const left = `${Math.max(0, Math.min(100, (100 * rival.pts) / rival.n)).toFixed(3)}%`;
      if (dia.style.insetInlineStart !== left) dia.style.insetInlineStart = left;
    }
  };
  return { el, set };
}

interface LaneLine {
  el: HTMLElement;
  set: (v: { name: string; pct: number | null; me?: boolean; lead?: boolean } | null) => void;
}

function laneLine(): LaneLine {
  const name = h('span', { class: 'pv-ln-name' });
  const bar = h('i');
  const pctEl = h('span', { class: 'pv-ln-pct' });
  const el = h('span', { class: 'pv-ln' }, name, h('span', { class: 'pv-ln-bar' }, bar), pctEl);
  const set: LaneLine['set'] = (v) => {
    toggle(el, 'pv-ln-empty', !v);
    toggle(el, 'pv-ln-me', Boolean(v?.me));
    toggle(el, 'pv-ln-lead', Boolean(v?.lead));
    setText(name, v?.name ?? '');
    setText(pctEl, v && v.pct !== null ? `${v.pct}%` : '');
    const width = v && v.pct !== null ? `${Math.max(0, Math.min(100, v.pct))}%` : '0%';
    if (bar.style.inlineSize !== width) bar.style.inlineSize = width;
  };
  return { el, set };
}

export interface Tile {
  el: HTMLAnchorElement;
  id: string;
  update: (p: ProductDTO) => void;
  fill: (c: ComparisonDTO) => void;
  filled: boolean;
}

const tiles = new WeakMap<HTMLElement, Tile>();

export function tileOf(el: HTMLElement): Tile | undefined {
  return tiles.get(el);
}

export function makeTile(p: ProductDTO): Tile {
  const name = h('span', { class: 'pv-tile-name' });
  const sub = h('span', { class: 'pv-tile-sub' });
  const pctEl = h('span', { class: 'pv-tile-pct' });
  const ptsEl = h('span', { class: 'pv-tile-pts' });
  const m = meter();
  const counts = h('span', { class: 'pv-tile-counts' });
  const flagText = h('span');
  const flag = h('span', { class: 'pv-flag', hidden: true }, icon('alert', 's'), flagText);
  const slots = [laneLine(), laneLine(), laneLine(), laneLine(), laneLine()];
  const more = h('span', { class: 'pv-more' });
  const refs = h('span', { class: 'pv-refs' });
  const field = h('span', { class: 'pv-field' }, ...slots.map((s) => s.el), h('span', { class: 'pv-field-foot' }, refs, more));
  const el = h('a', { class: 'card card-hue pv-tile', href: `/compare/${p.id}`, 'data-pv-prefetch': p.id },
    h('span', { class: 'pv-tile-head' }, name, h('span', { class: 'pv-tile-open' }, 'Open', icon('arrow-right', 's'))),
    sub,
    h('span', { class: 'pv-tile-big' }, pctEl, ptsEl),
    m.el,
    counts,
    flag,
    field);
  let current = p;
  const tile: Tile = {
    el,
    id: p.id,
    filled: false,
    update(next) {
      current = next;
      hue(el, next);
      setText(name, next.name);
      setAttr(el, 'aria-label', `Open the ${next.name} comparison`);
      const s = next.official;
      const base = baselineOf(next);
      setText(sub, s ? `vs ${base} · ${plural(s.n, 'row')}` : `vs ${base}`);
      setText(pctEl, s ? `${scorePct(s)}%` : '');
      setText(ptsEl, s ? `${pts(s.pts)} / ${s.n}` : '');
      m.set(s);
      setText(counts, s ? countsText(s) : '');
      const leads = rivalLeads(next);
      show(flag, leads);
      setText(flagText, leads && next.best_rival ? `${next.best_rival.name} leads this comparison at ${next.best_rival.pct}%.` : '');
      if (!tile.filled) {
        slots[0].set(s ? { name: next.name, pct: scorePct(s), me: true } : null);
        slots[1].set(next.best_rival ? { name: next.best_rival.name, pct: next.best_rival.pct, lead: leads } : null);
      }
    },
    fill(c) {
      tile.filled = true;
      const form = c.lanes.find((l) => l.kind === 'form');
      const formPts = form ? c.scores[form.key]?.pts ?? 0 : current.official?.pts ?? 0;
      const lanes = orderLanes(c).filter((l) => l.kind !== 'baseline' && c.scores[l.key]);
      const firstRival = lanes.find((l) => l.kind === 'rival');
      const list = lanes.map((l) => ({
        name: l.kind === 'own' && !/own/i.test(l.name) ? `${current.name} own engine` : l.name,
        pct: scorePct(c.scores[l.key]),
        me: l.kind === 'form',
        lead: l === firstRival && (c.scores[l.key]?.pts ?? 0) > formPts,
      }));
      slots.forEach((slot, i) => slot.set(list[i] ?? null));
      const extra = list.length - slots.length;
      setText(more, extra > 0 ? `and ${extra} more in the comparison` : '');
      keyed(refs, c.refs ?? [], {
        key: (r) => r.ref,
        create: (r) => h('span', { class: 'pv-ref', text: `${r.ref} ${r.pct}%` }),
        update: (node, r) => setText(node, `${r.ref} ${r.pct}%`),
      });
    },
  };
  tiles.set(el, tile);
  tile.update(p);
  return tile;
}

export class TileFiller {
  private io: IntersectionObserver | null = null;
  private queue: Tile[] = [];
  private running = 0;
  private watched = new Map<Element, Tile>();

  watch(tile: Tile): void {
    if (this.watched.has(tile.el)) return;
    this.watched.set(tile.el, tile);
    if (!('IntersectionObserver' in window)) {
      this.enqueue(tile);
      return;
    }
    this.io ??= new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const t = this.watched.get(entry.target);
        this.io?.unobserve(entry.target);
        if (t) this.enqueue(t);
      }
    }, { rootMargin: '480px 0px' });
    this.io.observe(tile.el);
  }

  refresh(tile: Tile): void {
    this.watched.delete(tile.el);
    this.io?.unobserve(tile.el);
    this.watch(tile);
  }

  forget(el: Element): void {
    this.watched.delete(el);
    this.io?.unobserve(el);
  }

  private enqueue(tile: Tile): void {
    if (!this.queue.includes(tile)) this.queue.push(tile);
    this.pump();
  }

  private pump(): void {
    while (this.running < 3 && this.queue.length) {
      const tile = this.queue.shift() as Tile;
      this.running += 1;
      loadComparison(tile.id)
        .then((c) => tile.fill(c))
        .catch(() => undefined)
        .finally(() => {
          this.running -= 1;
          this.pump();
        });
    }
  }
}

export function pendingChip(p: ProductDTO): HTMLElement {
  const dot = h('i', { class: 'pv-dot', 'aria-hidden': 'true' });
  const label = h('span', { class: 'pv-pchip-name' });
  const small = h('small');
  const el = h('a', { class: 'pv-pchip', href: `/compare/${p.id}` }, dot, label, small);
  updatePendingChip(el, p);
  return el;
}

export function updatePendingChip(el: HTMLElement, p: ProductDTO): void {
  hue(el, p);
  const [dot, label, small] = Array.from(el.children) as HTMLElement[];
  show(dot, inProgress(p));
  setText(label, p.name);
  const base = baselineOf(p);
  setText(small, base ? `vs ${base}` : p.summary || pendingLabel(p));
  setAttr(el, 'aria-label', `${p.name}: ${pendingLabel(p).toLowerCase()}`);
}

export function revealGate(indicator: HTMLElement): (reveal: () => void) => void {
  let shown = false;
  let pendingReveal: (() => void) | null = null;
  let used = false;
  const done = delayedIndicator(
    () => {
      shown = true;
      show(indicator, true);
    },
    () => {
      show(indicator, false);
      pendingReveal?.();
      pendingReveal = null;
    },
  );
  return (reveal) => {
    if (used) {
      reveal();
      return;
    }
    used = true;
    if (shown) {
      pendingReveal = reveal;
      done();
    } else {
      done();
      reveal();
    }
  };
}

export function waitIndicator(text: string): HTMLElement {
  return h('div', { class: 'pv-wait', hidden: true, role: 'status' }, h('span', { class: 'pv-wait-bar', 'aria-hidden': 'true' }), h('span', { text }));
}

let prefetchBound = false;

export function bindPrefetch(): void {
  if (prefetchBound) return;
  prefetchBound = true;
  const intent = (e: Event) => {
    const el = (e.target as Element | null)?.closest?.('[data-pv-prefetch]') as HTMLElement | null;
    const id = el?.dataset.pvPrefetch;
    if (id) void loadComparison(id).catch(() => undefined);
  };
  for (const type of ['pointerover', 'focusin', 'touchstart']) document.addEventListener(type, intent, { passive: true });
}
