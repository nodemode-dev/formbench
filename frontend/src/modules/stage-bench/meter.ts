import { h, setAttr, setText } from '../../ui/dom';

export type Tally = Record<'works' | 'partial' | 'broken' | 'missing' | 'skip', number>;

const PARTS: { key: keyof Tally; label: string }[] = [
  { key: 'works', label: 'Works' },
  { key: 'partial', label: 'Partial' },
  { key: 'broken', label: 'Broken' },
  { key: 'missing', label: 'Missing' },
  { key: 'skip', label: 'Skip' },
];

export interface Meter {
  el: HTMLElement;
  set(tally: Tally, total: number, seen: number): void;
}

export function makeMeter(): Meter {
  const bar = h('div', { class: 'fb-meter-bar', role: 'img' });
  const fills = PARTS.map((p) => {
    const seg = h('i', { class: 'fb-meter-seg', 'data-observed': p.key });
    bar.appendChild(seg);
    return seg;
  });
  const legend = h('ul', { class: 'fb-meter-legend' });
  const counts = PARTS.map((p) => {
    const n = h('b', { text: '0' });
    const item = h('li', { 'data-observed': p.key }, h('i', { 'aria-hidden': 'true' }), h('span', { text: p.label }), n);
    legend.appendChild(item);
    return { item, n };
  });
  const head = h('span', { class: 'fb-meter-head', text: '' });
  const pct = h('span', { class: 'fb-meter-pct', text: '' });
  const el = h('div', { class: 'fb-meter' }, h('div', { class: 'fb-meter-line' }, head, pct), bar, legend);

  return {
    el,
    set(tally, total, seen) {
      const done = PARTS.reduce((sum, p) => sum + tally[p.key], 0);
      PARTS.forEach((p, i) => {
        const share = total ? (tally[p.key] / total) * 100 : 0;
        const basis = `${share.toFixed(3)}%`;
        if (fills[i].style.flexBasis !== basis) fills[i].style.flexBasis = basis;
        setText(counts[i].n, tally[p.key]);
        setAttr(counts[i].item, 'data-zero', tally[p.key] ? null : '');
      });
      setText(head, total ? `${done} of ${total} recorded${seen ? ` · ${seen} seen in the app` : ''}` : 'No checks yet');
      setText(pct, total ? `${Math.round((done / total) * 100)}%` : '');
      setAttr(bar, 'aria-label', total ? `${done} of ${total} checks recorded` : 'No checks yet');
    },
  };
}
