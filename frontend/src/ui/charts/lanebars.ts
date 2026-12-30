import { h, keyed, setAttr, setText, show } from '../dom';
import type { Chart } from './core';
import './vs.css';

export type BarGrade = 'full' | 'partial' | 'none' | 'untested';
export const BAR_GRADES: BarGrade[] = ['full', 'partial', 'none', 'untested'];
export const BAR_GRADE_WORD: Record<BarGrade, string> = { full: 'Full', partial: 'Partial', none: 'Missing', untested: 'Untested' };

export interface LaneBar {
  key: string;
  name: string;
  tag: string;
  note: string;
  warn?: boolean;
  kind: 'form' | 'base' | 'other';
  derived?: boolean;
  counts: Record<BarGrade, number>;
  stars: { full: number; partial: number; none: number };
  value: string;
  score: string;
  place: string;
  placeNote?: string;
  thin?: boolean;
  diff: string;
}

interface Seg {
  grade: BarGrade;
  star: boolean;
}

const SEGS: Seg[] = [
  { grade: 'full', star: false }, { grade: 'full', star: true }, { grade: 'partial', star: false }, { grade: 'partial', star: true },
  { grade: 'none', star: false }, { grade: 'untested', star: false },
];

function sizeOf(r: LaneBar, s: Seg): number {
  if (s.grade !== 'full' && s.grade !== 'partial') return r.counts[s.grade];
  return s.star ? r.stars[s.grade] : r.counts[s.grade] - r.stars[s.grade];
}

function segWord(s: Seg): string {
  return `${BAR_GRADE_WORD[s.grade].toLowerCase()}${s.star ? '*' : ''}`;
}

export interface LaneBarsOpts {
  rows: LaneBar[];
  label: string;
  heads: [string, string, string, string];
  onPick?: (key: string) => void;
}

export function gradeLegend(): HTMLElement {
  return h('ul', { class: 'vs-legend', 'aria-label': 'Grades' },
    BAR_GRADES.map((g) => h('li', null, h('i', { class: 'fb-gm', 'data-grade': g, 'aria-hidden': 'true' }), BAR_GRADE_WORD[g])),
    h('li', { class: 'vs-starline' }, h('span', { class: 'vs-starkey', 'aria-hidden': 'true' }, h('i', { class: 'vs-seg', 'data-grade': 'full', 'data-star': '' }), h('i', { class: 'vs-seg', 'data-grade': 'partial', 'data-star': '' })), '* Fewer than three sources, counts half'));
}

function makeRow(): HTMLElement {
  return h('div', { class: 'vs-lane', role: 'row' },
    h('div', { class: 'vs-who', role: 'rowheader' }, h('span', { class: 'vs-name' }), h('span', { class: 'vs-tag' }), h('small', { class: 'vs-note' })),
    h('div', { class: 'vs-barcell', role: 'cell' }, h('div', { class: 'vs-bar', role: 'img' }, SEGS.map((s) => h('span', { class: 'vs-seg', 'data-grade': s.grade, 'data-star': s.star ? '' : null }, h('b')))), h('small', { class: 'vs-score' })),
    h('div', { class: 'vs-val', role: 'cell' }),
    h('div', { class: 'vs-place', role: 'cell' }),
    h('div', { class: 'vs-diff', role: 'cell' }));
}

function fillRow(el: HTMLElement, r: LaneBar): void {
  setAttr(el, 'data-kind', r.kind);
  setAttr(el, 'data-derived', r.derived ? '' : null);
  setAttr(el, 'data-thin', r.thin ? '' : null);
  setText(el.querySelector('.vs-name'), r.name);
  setText(el.querySelector('.vs-tag'), r.tag);
  const note = el.querySelector('.vs-note');
  setText(note, r.note);
  setAttr(note, 'data-warn', r.warn ? '' : null);
  const total = BAR_GRADES.reduce((n, g) => n + r.counts[g], 0) || 1;
  const bar = el.querySelector<HTMLElement>('.vs-bar');
  setAttr(bar, 'aria-label', SEGS.filter((s) => sizeOf(r, s)).map((s) => `${sizeOf(r, s)} ${segWord(s)}`).join(', ') || 'No rows');
  bar?.querySelectorAll<HTMLElement>('.vs-seg').forEach((seg, i) => {
    const s = SEGS[i];
    const n = sizeOf(r, s);
    show(seg, n > 0);
    const grow = String(n);
    if (seg.style.flexGrow !== grow) seg.style.flexGrow = grow;
    setText(seg.firstElementChild, n / total >= (s.star ? 0.09 : 0.07) ? `${n}${s.star ? '*' : ''}` : '');
    setAttr(seg, 'title', `${r.name}: ${n} ${segWord(s)} of ${total}`);
  });
  const score = el.querySelector<HTMLElement>('.vs-score');
  setText(score, r.score);
  show(score, Boolean(r.score));
  setText(el.querySelector('.vs-val'), r.value);
  const place = el.querySelector('.vs-place');
  setText(place, r.place);
  setAttr(place, 'title', r.placeNote || null);
  const diff = el.querySelector('.vs-diff');
  setText(diff, r.diff);
  setAttr(diff, 'data-level', r.diff === 'level' ? '' : null);
}

export function laneBars(host: HTMLElement, opts: LaneBarsOpts): Chart<LaneBarsOpts> {
  const heads = h('div', { class: 'vs-lane vs-lanehead', role: 'row' },
    ['vs-who', 'vs-barhead', 'vs-val', 'vs-place', 'vs-diff'].map((c) => h('div', { class: c, role: 'columnheader' })));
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
