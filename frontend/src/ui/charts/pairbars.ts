import { withBase } from '../../app/base';
import { appIcon, setAppIcon } from '../appicon';
import { h, keyed, setAttr, setText, show } from '../dom';
import type { Chart } from './core';
import './vs.css';

export interface PairBar {
  key: string;
  name: string;
  against: string;
  href: string;
  full: number;
  part: number;
  more: number;
  value: string;
  sub: string;
  tick: number | null;
  tip: string;
}

export interface PairBarsOpts {
  rows: PairBar[];
  label: string;
  hidden?: Set<string>;
}

export function pairLegend(): HTMLElement {
  return h('ul', { class: 'vs-legend', 'aria-label': 'How to read the bars' },
    h('li', null, h('i', { class: 'pb-key', 'data-k': 'full', 'aria-hidden': 'true' }), 'Met in full'),
    h('li', null, h('i', { class: 'pb-key', 'data-k': 'part', 'aria-hidden': 'true' }), 'Met in part, counted half'),
    h('li', null, h('i', { class: 'pb-key', 'data-k': 'more', 'aria-hidden': 'true' }), 'Would be added once every grade has three sources'),
    h('li', null, h('i', { class: 'pb-key', 'data-k': 'tick', 'aria-hidden': 'true' }), 'Closest open rival'),
    h('li', null, h('i', { class: 'pb-key', 'data-k': 'end', 'aria-hidden': 'true' }), 'The product it is used instead of'));
}

function fill(a: HTMLElement, r: PairBar): void {
  setAttr(a, 'href', withBase(r.href));
  setAttr(a, 'data-fb-prefetch', r.key);
  setAttr(a, 'title', r.tip);
  setText(a.querySelector('.pb-old'), r.against);
  setAppIcon(a.querySelector('.pb-ico'), r.key, r.name);
  setText(a.querySelector('.pb-name'), r.name);
  const val = a.querySelector('.pb-val');
  setText(val?.firstElementChild, r.value);
  setText(val?.lastElementChild, r.sub);
  const parts = a.querySelectorAll<HTMLElement>('.pb-bar i');
  parts[0].style.inlineSize = `${r.full}%`;
  parts[1].style.inlineSize = `${r.part}%`;
  parts[2].style.inlineSize = `${r.more}%`;
  show(parts[3], r.tick !== null);
  if (r.tick !== null) parts[3].style.insetInlineStart = `${r.tick}%`;
}

export function pairBars(host: HTMLElement, opts: PairBarsOpts): Chart<PairBarsOpts> {
  const root = h('div', { class: 'pb', role: 'list' });
  host.appendChild(root);
  const update = (o: PairBarsOpts) => {
    setAttr(root, 'aria-label', o.label);
    keyed(root, o.rows, {
      key: (r) => r.key,
      create: (r) => {
        const a = h('a', { class: 'pb-row', role: 'listitem' },
          h('span', { class: 'pb-old' }),
          h('span', { class: 'pb-new' }, appIcon('', '', 20, { cls: 'pb-ico' }), h('span', { class: 'pb-name' })),
          h('span', { class: 'pb-bar', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')),
          h('span', { class: 'pb-val' }, h('b'), h('small')));
        fill(a, r);
        return a;
      },
      update: fill,
    });
    for (const el of Array.from(root.children) as HTMLElement[]) show(el, !o.hidden?.has(el.dataset.key ?? ''));
  };
  update(opts);
  return { update, destroy: () => root.remove() };
}
