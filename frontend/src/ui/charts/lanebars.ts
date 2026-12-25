import { h, keyed, setAttr, setText, show } from '../dom';
import type { Chart } from './core';
import './vs.css';

export type BarGrade = 'full' | 'partial' | 'none' | 'untested';
export const BAR_GRADES: BarGrade[] = ['full', 'partial', 'none', 'untested'];
export const BAR_GRADE_WORD: Record<BarGrade, string> = { full: 'Full', partial: 'Partial', none: 'None', untested: 'Untested' };

export interface LaneBar {
  key: string;
  name: string;
  tag: string;
  note: string;
  warn?: boolean;
  kind: 'form' | 'base' | 'other';
  derived?: boolean;
  counts: Record<BarGrade, number>;
  value: string;
  diff: string;
  beyond: string;
}

export interface LaneBarsOpts {
  rows: LaneBar[];
  label: string;
  heads: [string, string, string, string];
  onPick?: (key: string) => void;
}

export function gradeLegend(): HTMLElement {
  return h('ul', { class: 'vs-legend', 'aria-label': 'Grades' }, BAR_GRADES.map((g) => h('li', null, h('i', { class: 'fb-gm', 'data-grade': g, 'aria-hidden': 'true' }), BAR_GRADE_WORD[g])));
}

function makeRow(): HTMLElement {
  return h('div', { class: 'vs-lane', role: 'row' },
    h('div', { class: 'vs-who', role: 'rowheader' }, h('span', { class: 'vs-name' }), h('span', { class: 'vs-tag' }), h('small', { class: 'vs-note' })),
    h('div', { class: 'vs-bar', role: 'cell' }, BAR_GRADES.map((g) => h('span', { class: 'vs-seg', 'data-grade': g }, h('b')))),
    h('div', { class: 'vs-val', role: 'cell' }),
    h('div', { class: 'vs-diff', role: 'cell' }),
    h('div', { class: 'vs-beyond', role: 'cell' }));
}

function fillRow(el: HTMLElement, r: LaneBar): void {
  setAttr(el, 'data-kind', r.kind);
  setAttr(el, 'data-derived', r.derived ? '' : null);
  setText(el.querySelector('.vs-name'), r.name);
  setText(el.querySelector('.vs-tag'), r.tag);
  const note = el.querySelector('.vs-note');
  setText(note, r.note);
  setAttr(note, 'data-warn', r.warn ? '' : null);
  const total = BAR_GRADES.reduce((n, g) => n + r.counts[g], 0) || 1;
  const bar = el.querySelector<HTMLElement>('.vs-bar');
  setAttr(bar, 'aria-label', BAR_GRADES.filter((g) => r.counts[g]).map((g) => `${r.counts[g]} ${BAR_GRADE_WORD[g].toLowerCase()}`).join(', '));
  bar?.querySelectorAll<HTMLElement>('.vs-seg').forEach((seg, i) => {
    const g = BAR_GRADES[i];
    const n = r.counts[g];
    show(seg, n > 0);
    const grow = String(n);
    if (seg.style.flexGrow !== grow) seg.style.flexGrow = grow;
    setText(seg.firstElementChild, n / total >= 0.07 ? String(n) : '');
    setAttr(seg, 'title', `${r.name}: ${n} ${BAR_GRADE_WORD[g].toLowerCase()} of ${total}`);
  });
  setText(el.querySelector('.vs-val'), r.value);
  const diff = el.querySelector('.vs-diff');
  setText(diff, r.diff);
  setAttr(diff, 'data-level', r.diff === 'level' ? '' : null);
  setText(el.querySelector('.vs-beyond'), r.beyond);
}

export function laneBars(host: HTMLElement, opts: LaneBarsOpts): Chart<LaneBarsOpts> {
  const heads = h('div', { class: 'vs-lane vs-lanehead', role: 'row' },
    ['vs-who', 'vs-barhead', 'vs-val', 'vs-diff', 'vs-beyond'].map((c) => h('div', { class: c, role: 'columnheader' })));
  const body = h('div', { class: 'vs-lanebody', role: 'rowgroup' });
  const root = h('div', { class: 'vs-lanes', role: 'table' }, h('div', { role: 'rowgroup' }, heads), body);
  host.appendChild(root);
  const update = (o: LaneBarsOpts) => {
    setAttr(root, 'aria-label', o.label);
    const cells = heads.children;
    setText(cells[0], 'App');
    o.heads.forEach((t, i) => setText(cells[i + 1], t));
    keyed(body, o.rows, {
      key: (r) => r.key,
      create: (r) => {
        const el = makeRow();
        fillRow(el, r);
        return el;
      },
      update: fillRow,
    });
  };
  update(opts);
  return { update, destroy: () => root.remove() };
}
