import { cmd, EngineError } from '../../engine/client';
import type { ComparisonDTO, ParityGrade, ParityRowDTO } from '../../engine/types';
import { shortDate } from '../../ui/format';
import { h, keyed, setAttr, setText, show } from '../../ui/dom';
import { gradeAt, starAt } from './lanes';
import { starNote, starred } from './stars';
import { GRADE_LABEL, keyedFull } from './store';

export interface SubmissionResult {
  row: string;
  observed: string;
  note?: string;
}

export interface Submission {
  id: string;
  status: string;
  product: string;
  version: string;
  system?: { os?: string; os_version?: string; arch?: string };
  finished_at?: string;
  received_at?: string;
  mode?: string;
  tester?: { name?: string; github?: string | null };
  review?: { by?: string; at?: string } | null;
  counts?: Record<string, number>;
  results?: SubmissionResult[];
  url?: string;
}

export interface TesterMark {
  verified: boolean;
  text: string;
  results: { sub: Submission; result: SubmissionResult }[];
}

const OUTCOME: Record<string, string> = { works: 'Works', partial: 'Partial', broken: 'Broken', missing: 'Missing', skip: 'Skipped' };
const REVIEWERS = new Set(['nodemode-ai', 'gbarnai']);
let gone = false;

export function statusWords(s: Submission): string {
  if (s.status !== 'verified') return 'Awaiting review';
  const by = s.review?.by ?? '';
  return REVIEWERS.has(by) ? `Verified by ${by}` : 'Verified';
}

export async function submissionsOf(product: string): Promise<Submission[] | null> {
  if (gone) return null;
  try {
    const out = await cmd<{ items?: Submission[] }>('submissions.list', { product });
    return (out.items ?? []).filter((s) => s.product === product && (s.status === 'verified' || s.status === 'pending'));
  } catch (err) {
    if (err instanceof EngineError && (err.status === 404 || err.status === 400) && /command/i.test(err.message)) gone = true;
    return null;
  }
}

export function marksOf(list: Submission[]): Map<string, TesterMark> {
  const out = new Map<string, TesterMark>();
  for (const sub of list) {
    for (const result of sub.results ?? []) {
      if (result.observed === 'skip') continue;
      const m = out.get(result.row) ?? { verified: false, text: '', results: [] };
      m.results.push({ sub, result });
      m.verified = m.verified || sub.status === 'verified';
      out.set(result.row, m);
    }
  }
  for (const m of out.values()) m.text = m.results.map(({ sub, result }) => `${OUTCOME[result.observed] ?? result.observed} at ${sub.version}. ${statusWords(sub)}`).join('; ');
  return out;
}

function systemText(s: Submission): string {
  return [s.system?.os, s.system?.os_version].filter(Boolean).join(' ');
}

function line(): HTMLElement {
  return h('li', { class: 'tr-line' }, h('b', { class: 'tr-outcome' }), h('span', { class: 'tr-who' }), h('span', { class: 'tr-status' }), h('p', { class: 'tr-note', hidden: true }));
}

export function rowTesters(): { el: HTMLElement; set: (m: TesterMark | undefined) => void } {
  const list = h('ul', { class: 'tr-list' });
  const el = h('div', { class: 'tr-row', hidden: true }, list);
  return {
    el,
    set(m) {
      show(el, Boolean(m));
      keyed(list, m?.results ?? [], {
        key: (x) => x.sub.id,
        create: line,
      });
      Array.from(list.children).forEach((li, i) => {
        const x = m?.results[i];
        if (!x) return;
        setText(li.querySelector('.tr-outcome'), OUTCOME[x.result.observed] ?? x.result.observed);
        setText(li.querySelector('.tr-who'), [x.sub.version, x.sub.tester?.name, systemText(x.sub)].filter(Boolean).join(', '));
        const st = li.querySelector('.tr-status');
        setText(st, statusWords(x.sub));
        setAttr(st, 'data-state', x.sub.status);
        const note = li.querySelector<HTMLElement>('.tr-note');
        const text = x.sub.status === 'verified' ? x.result.note ?? '' : '';
        setText(note, text);
        show(note, Boolean(text));
      });
    },
  };
}

interface SeenRow {
  key: string;
  row: ParityRowDTO;
  grade: ParityGrade;
  star: boolean;
  sub: Submission;
  observed: string;
}

const MEANS: Record<string, ParityGrade> = { works: 'full', partial: 'partial', broken: 'none', missing: 'none' };
const FEW = 12;

function seenTable(open: (id: string) => void): { el: HTMLElement; set: (c: ComparisonDTO | null, list: Submission[]) => void } {
  let all: SeenRow[] = [];
  let every = false;
  const body = h('tbody');
  const more = h('button', { type: 'button', class: 'vd-more', hidden: true });
  const wrap = h('div', { class: 'vs-scroll' }, h('table', { class: 'vs-plain tr-table' },
    h('thead', null, h('tr', null, ['Feature', 'A tester saw', 'Graded', 'Tested on', 'Status'].map((t) => h('th', { scope: 'col', text: t })))), body));
  const el = h('div', { class: 'tr-seen', hidden: true }, wrap, starNote(), more);
  const paint = () => {
    keyedFull(body, every ? all : all.slice(0, FEW), {
      key: (x) => x.key,
      create: (x) => {
        const b = h('button', { type: 'button', class: 'vm-open' });
        b.addEventListener('click', () => open(x.row.id));
        return h('tr', null, h('th', { scope: 'row' }, b), h('td', null, h('i', { class: 'fb-gm', 'aria-hidden': 'true' }), h('span')), h('td', null, h('i', { class: 'fb-gm', 'aria-hidden': 'true' }), h('span')), h('td'), h('td', null, h('span', { class: 'tr-status' })));
      },
      update: (tr, x) => {
        const [name, saw, graded, on, status] = Array.from(tr.children);
        const means = MEANS[x.observed] ?? 'untested';
        setText(name.firstElementChild, x.row.feature);
        setAttr(saw.firstElementChild, 'data-grade', means);
        setText(saw.lastElementChild, OUTCOME[x.observed] ?? x.observed);
        setAttr(graded.firstElementChild, 'data-grade', x.grade);
        const word = starred(GRADE_LABEL[x.grade], x.star);
        setText(graded.lastElementChild, means !== x.grade && x.grade !== 'untested' ? `${word}, not the same` : word);
        setAttr(graded, 'data-warn', means !== x.grade && x.grade !== 'untested' ? '' : null);
        setText(on, [x.sub.version, systemText(x.sub)].filter(Boolean).join(', '));
        setText(status.firstElementChild, statusWords(x.sub));
        setAttr(status.firstElementChild, 'data-state', x.sub.status);
      },
    });
    show(el, all.length > 0);
    show(more, all.length > FEW);
    setText(more, every ? 'Show fewer' : `Show all ${all.length}`);
  };
  more.addEventListener('click', () => {
    every = !every;
    paint();
  });
  return {
    el,
    set(c, list) {
      const at = new Map((c?.rows ?? []).map((r, i) => [r.id, { r, i }]));
      all = list.flatMap((sub) => (sub.results ?? []).filter((x) => x.observed !== 'skip' && at.has(x.row)).map((x) => {
        const { r } = at.get(x.row)!;
        return { key: `${sub.id}:${x.row}`, row: r, grade: gradeAt(c!, r, c!.product), star: starAt(c!, r, c!.product), sub, observed: x.observed };
      })).sort((a, b) => at.get(a.row.id)!.i - at.get(b.row.id)!.i);
      paint();
    },
  };
}

export function testerBlock(open: (id: string) => void): { el: HTMLElement; set: (name: string, c: ComparisonDTO, list: Submission[] | null) => void } {
  const list = h('ul', { class: 'tr-list' });
  const empty = h('p', { class: 'vs-quiet' });
  const seen = seenTable(open);
  const el = h('section', { class: 'vs-block', hidden: true, 'aria-labelledby': 'tr-title' },
    h('header', { class: 'vs-head' }, h('h2', { class: 'vs-h', id: 'tr-title', text: 'What testers saw' }),
      h('p', { class: 'vs-sub', text: 'People ran the checks themselves and sent what they saw to formai.tools. A result never changes a grade by itself, and it is Verified only once nodemode-ai or gbarnai has reviewed it.' })), list, seen.el, empty);
  return {
    el,
    set(name, c, items) {
      show(el, items !== null);
      const all = items ?? [];
      seen.set(c, all);
      setText(empty, `Nobody has submitted a test of ${name} yet.`);
      show(empty, items !== null && !all.length);
      keyed(list, all, {
        key: (s) => s.id,
        create: () => h('li', { class: 'tr-sub' }, h('b'), h('span', { class: 'tr-counts' }), h('span', { class: 'tr-status' })),
      });
      Array.from(list.children).forEach((li, i) => {
        const s = all[i];
        if (!s) return;
        setText(li.firstElementChild, `${s.tester?.name ?? 'A tester'}, ${name} ${s.version}`);
        const parts = Object.keys(OUTCOME).filter((k) => s.counts?.[k]).map((k) => `${s.counts?.[k]} ${OUTCOME[k].toLowerCase()}`);
        setText(li.querySelector('.tr-counts'), [parts.join(', '), systemText(s), s.finished_at ? shortDate(s.finished_at) : '', s.mode === 'agent' ? 'by an agent' : ''].filter(Boolean).join(' \u00b7 '));
        const st = li.querySelector('.tr-status');
        setText(st, statusWords(s));
        setAttr(st, 'data-state', s.status);
      });
    },
  };
}
