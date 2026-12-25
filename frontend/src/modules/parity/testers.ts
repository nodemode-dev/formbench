import { cmd, EngineError } from '../../engine/client';
import { shortDate } from '../../ui/format';
import { h, keyed, setAttr, setText, show } from '../../ui/dom';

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
  reviewer?: string | null;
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
  return s.reviewer && REVIEWERS.has(s.reviewer) ? `Verified by ${s.reviewer}` : 'Verified';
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

export function testerBlock(): { el: HTMLElement; set: (name: string, list: Submission[] | null) => void } {
  const list = h('ul', { class: 'tr-list' });
  const empty = h('p', { class: 'vs-quiet' });
  const el = h('section', { class: 'vs-block', hidden: true, 'aria-labelledby': 'tr-title' },
    h('h2', { class: 'vs-h', id: 'tr-title', text: 'Tester results' }),
    h('p', { class: 'vs-sub', text: 'What people saw when they ran the checks themselves. A result never changes a grade by itself.' }), list, empty);
  return {
    el,
    set(name, items) {
      show(el, items !== null);
      const all = items ?? [];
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
