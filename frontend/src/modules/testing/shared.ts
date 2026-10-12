import { h, setText } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { accountLink, productChip } from '../../ui/badges';
import { num, pct, plural, relTime } from '../../ui/format';
import { productSync } from '../../engine/catalog';
import type { Observed, ProductDTO, ScoreDTO, SessionDTO } from '../../engine/types';

export const OUTCOMES: { value: Observed; label: string; key: string }[] = [
  { value: 'works', label: 'Works', key: '1' },
  { value: 'partial', label: 'Partial', key: '2' },
  { value: 'broken', label: 'Broken', key: '3' },
  { value: 'missing', label: 'Missing', key: '4' },
  { value: 'skip', label: 'Skip', key: '5' },
];

/** The official grade an observed outcome would imply, or null when it implies none. */
export function impliedGrade(observed: Observed): 'full' | 'partial' | 'none' | null {
  if (observed === 'works') return 'full';
  if (observed === 'partial') return 'partial';
  if (observed === 'broken' || observed === 'missing') return 'none';
  return null;
}

export interface Meter {
  el: HTMLElement;
  set: (full: number, part: number, none: number) => void;
}

/** A three part parity meter; each segment is sized by flex weight so it can be patched in place. */
export function meter(label = ''): Meter {
  const f = h('i', { class: 'm-full' });
  const p = h('i', { class: 'm-part' });
  const n = h('i', { class: 'm-none' });
  const el = h('div', { class: 'meter ts-meter', role: 'img', 'aria-label': label }, f, p, n);
  const apply = (node: HTMLElement, v: number) => {
    const s = String(Math.max(0, v));
    if (node.style.flexGrow !== s) {
      node.style.flexGrow = s;
      node.style.flexBasis = '0';
    }
  };
  return {
    el,
    set(full, part, none) {
      apply(f, full);
      apply(p, part);
      apply(n, none);
      const total = full + part + none;
      el.setAttribute('aria-label', total ? `${Math.round((full / total) * 100)}% full, ${Math.round((part / total) * 100)}% partial` : 'No data');
    },
  };
}

/** A single fill meter (progress, coverage). */
export function fillMeter(): { el: HTMLElement; set: (percent: number) => void } {
  const m = meter();
  m.el.classList.add('ts-fill');
  return {
    el: m.el,
    set(percent) {
      const v = Math.max(0, Math.min(100, percent));
      m.set(v, 0, 100 - v);
    },
  };
}

export function scoreMeterValues(score: ScoreDTO | null): [number, number, number] {
  if (!score || !score.n) return [0, 0, 1];
  return [score.full, score.partial, score.none];
}

export function mark(product: Pick<ProductDTO, 'id' | 'name'>, link = true): HTMLElement {
  const chip = productChip(product, link);
  chip.appendChild(h('span', { class: 'ts-ast', 'aria-hidden': 'true', text: '*' }));
  return chip;
}

export function stars(avg: number | null): HTMLElement {
  const wrap = h('span', { class: 'ts-stars', role: 'img', 'aria-label': avg === null ? 'No ratings yet' : `${avg.toFixed(1)} of 5 stars` });
  for (let i = 1; i <= 5; i += 1) {
    const s = icon('star', 's', 'ts-star');
    s.dataset.on = avg !== null && avg >= i - 0.25 ? 'true' : 'false';
    wrap.appendChild(s);
  }
  return wrap;
}

export function setStars(el: HTMLElement, avg: number | null): void {
  Array.from(el.querySelectorAll<SVGElement>('.ts-star')).forEach((s, i) => {
    const on = avg !== null && avg >= i + 1 - 0.25 ? 'true' : 'false';
    if (s.dataset.on !== on) s.dataset.on = on;
  });
  el.setAttribute('aria-label', avg === null ? 'No ratings yet' : `${avg.toFixed(1)} of 5 stars`);
}

export function sessionRow(s: SessionDTO, withWho: boolean): HTMLElement {
  const status = s.status === 'open' ? 'In progress' : s.status === 'finished' ? 'Finished' : 'Abandoned';
  const when = h('span', { class: 'ts-when', text: relTime(s.finished_at ?? s.started_at) });
  return h(
    'a',
    { class: 'list-row ts-srow', href: `/test/${s.id}`, 'data-status': s.status },
    icon(s.status === 'open' ? 'clock' : 'verified'),
    h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: `${productSync(s.product)?.name ?? s.product} ${s.release}` }), h('span', { class: 'list-meta' }, withWho ? s.account.display_name || s.account.handle : status, ' ', when, s.mode === 'agent' ? ' (agent)' : '')),
    h('span', { class: 'ts-count', text: `${num(s.rows_done)} / ${num(s.rows_total)}` }),
  );
}

export { accountLink, num, pct, plural, relTime, setText };

export function pct1(n: number | null | undefined, decimals: boolean): string {
  return n === null || n === undefined ? 'n/a' : decimals ? `${n.toFixed(1)}%` : `${Math.round(n)}%`;
}

/** True when two values would read the same as whole numbers. */
export function needsDecimal(values: (number | null | undefined)[]): boolean {
  const seen = new Set<number>();
  for (const v of values) {
    if (v === null || v === undefined) continue;
    const r = Math.round(v);
    if (seen.has(r)) return true;
    seen.add(r);
  }
  return false;
}
