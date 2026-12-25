import { withBase } from '../../app/base';
import { appIcon } from '../appicon';
import { h, keyed, setAttr, setText, show } from '../dom';
import type { Chart } from './core';
import './vs.css';

export interface BandItem {
  key: string;
  name: string;
  value: number;
  href: string;
  tip: string;
  trails: boolean;
}

export interface BandsOpts {
  items: BandItem[];
  label: string;
  unit: string;
  faded?: Set<string>;
}

interface Band {
  key: string;
  low: number;
  items: BandItem[];
}

function split(items: BandItem[]): Band[] {
  if (!items.length) return [];
  const bandOf = (v: number) => Math.min(9, Math.floor(v / 10));
  const first = Math.min(...items.map((i) => bandOf(i.value)));
  const out: Band[] = [];
  for (let b = first; b < 10; b += 1) {
    out.push({ key: String(b), low: b * 10, items: items.filter((i) => bandOf(i.value) === b).sort((x, y) => y.value - x.value || x.name.localeCompare(y.name)) });
  }
  return out;
}

export function bands(host: HTMLElement, opts: BandsOpts): Chart<BandsOpts> {
  const root = h('div', { class: 'bn', role: 'group' });
  host.appendChild(root);
  const paint = (el: HTMLElement, b: Band, o: BandsOpts) => {
    const list = el.querySelector<HTMLElement>('.bn-list');
    if (!list) return;
    const shown = b.items.filter((i) => !o.faded?.has(i.key)).length;
    setText(el.querySelector('.bn-n'), shown === b.items.length ? `${shown} ${shown === 1 ? 'app' : 'apps'}` : `${shown} of ${b.items.length}`);
    setText(el.querySelector('.bn-range'), `${b.low} to ${b.low + 10 - (b.low === 90 ? 0 : 1)}%`);
    keyed(list, b.items, {
      key: (i) => i.key,
      create: (i) => h('a', { class: 'bn-item', role: 'listitem', href: withBase(i.href), 'data-fb-prefetch': i.key }, appIcon(i.key, i.name, 16, { eager: true }), h('span', { text: i.name }), h('b')),
    });
    Array.from(list.children).forEach((a, n) => {
      const i = b.items[n];
      setAttr(a, 'title', i.tip);
      setAttr(a, 'data-trails', i.trails ? '' : null);
      setAttr(a, 'data-faded', o.faded?.has(i.key) ? '' : null);
      const near = Math.round(i.value);
      setText(a.lastElementChild, near >= b.low + 10 && i.value < 100 ? i.value.toFixed(1) : String(near));
    });
  };
  const update = (o: BandsOpts) => {
    const list = split(o.items);
    setAttr(root, 'aria-label', o.label);
    root.style.setProperty('--bn-n', String(list.length || 1));
    keyed(root, list, {
      key: (b) => b.key,
      create: () => h('section', { class: 'bn-band' }, h('div', { class: 'bn-list', role: 'list' }), h('p', { class: 'bn-foot' }, h('span', { class: 'bn-range' }), h('span', { class: 'bn-n' }))),
    });
    Array.from(root.children).forEach((el, i) => paint(el as HTMLElement, list[i], o));
    show(root, list.length > 0);
  };
  update(opts);
  return { update, destroy: () => root.remove() };
}

export function bandLegend(): HTMLElement {
  return h('ul', { class: 'vs-legend', 'aria-label': 'Colours' },
    h('li', null, h('i', { class: 'bn-key', 'aria-hidden': 'true' }), 'First among its open rivals'),
    h('li', null, h('i', { class: 'bn-key', 'data-trails': '', 'aria-hidden': 'true' }), 'An open rival is ahead of it'));
}
