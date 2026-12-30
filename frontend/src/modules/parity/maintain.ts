import { cmd } from '../../engine/client';
import { atLeast } from '../../engine/session';
import type { ComparisonDTO, ParityRowDTO, ProposalChangeDTO, ProposeResultDTO } from '../../engine/types';
import { busy, h, setAttr, setText, show } from '../../ui/dom';
import { field, select, textArea, textInput } from '../../ui/fields';
import { icon } from '../../ui/icons';
import { openDialog, toast } from '../../ui/overlay';
import { GRADE_LABEL, GRADE_ORDER, gradeOf, keyedFull, laneName } from './store';

const SOURCE_KINDS = ['vendor-docs', 'release-notes', 'source-code', 'readme', 'changelog', 'repository', 'official-site', 'review', 'press', 'listing', 'unknown'];
const drafts = new Map<string, ProposalChangeDTO[]>();
const listeners = new Set<(product: string) => void>();

export function canMaintain(): boolean {
  return atLeast('admin');
}

export function draftFor(product: string): ProposalChangeDTO[] {
  return drafts.get(product) ?? [];
}

function setDraft(product: string, list: ProposalChangeDTO[]): void {
  drafts.set(product, list);
  listeners.forEach((fn) => fn(product));
}

export function onDraft(fn: (product: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function changeKey(c: ProposalChangeDTO): string {
  if (c.op === 'source') return `source:${String((c.to as { id?: string })?.id ?? '')}`;
  return `${c.op}:${c.row ?? ''}:${c.lane ?? ''}`;
}

function putChange(product: string, change: ProposalChangeDTO): void {
  const key = changeKey(change);
  const list = draftFor(product).filter((c) => changeKey(c) !== key);
  list.push(change);
  setDraft(product, list);
}

export function pendingCell(product: string, row: string, lane: string): ProposalChangeDTO | undefined {
  return draftFor(product).find((c) => c.op === 'grade' && c.row === row && c.lane === lane);
}

function splitList(value: string): string[] {
  return value.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
}

function sourceList(c: ComparisonDTO, product: string): HTMLDataListElement {
  const id = `fb-src-${product}`;
  const known = new Set(c.sources.map((s) => s.id));
  for (const ch of draftFor(product)) if (ch.op === 'source') known.add(String((ch.to as { id?: string })?.id ?? ''));
  return h('datalist', { id }, ...Array.from(known).filter(Boolean).map((s) => h('option', { value: s })));
}

export function editCell(c: ComparisonDTO, row: ParityRowDTO, lane: string): void {
  const pending = pendingCell(c.product, row.id, lane);
  const cell = row.grades[lane];
  const grade = select(GRADE_ORDER.map((g) => ({ value: g, label: GRADE_LABEL[g] })), String(pending?.to ?? gradeOf(cell)));
  const evidence = textArea({ value: pending?.evidence ?? cell?.evidence ?? '', rows: 5, maxLength: 2000 });
  const list = sourceList(c, c.product);
  const sources = textInput({ value: (pending?.sources ?? cell?.sources ?? []).join(', ') });
  setAttr(sources, 'list', list.id);
  const body = h('div', { class: 'form' },
    h('p', { class: 'dialog-text', text: row.feature }),
    field('Grade', grade),
    field('Evidence', evidence, 'What was read or run, and where. One or two sentences.'),
    field('Sources', sources, 'Source ids from this comparison, separated by commas; at least one unless the grade is Untested. Add a new source from the proposal tray first.'),
    list);
  openDialog({
    title: `${laneName(c, lane)} · edit grade`,
    body,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Add to proposal',
        primary: true,
        onClick: () => {
          if (!evidence.value.trim()) {
            toast('A grade change needs its evidence.', 'fault');
            return true;
          }
          const ids = splitList(sources.value);
          if (grade.value !== 'untested' && ids.length === 0) {
            toast('A grade other than Untested needs at least one source.', 'fault');
            sources.focus();
            return true;
          }
          const known = new Set(Array.from(list.options, (o) => o.value));
          const unknown = ids.filter((id) => !known.has(id));
          if (unknown.length) {
            toast(`Not a source in this comparison: ${unknown.join(', ')}. Add it from the proposal tray first.`, 'fault');
            sources.focus();
            return true;
          }
          putChange(c.product, { op: 'grade', row: row.id, lane, to: grade.value, evidence: evidence.value.trim(), sources: ids });
          return false;
        },
      },
    ],
  });
}

export function editGap(c: ComparisonDTO, row: ParityRowDTO): void {
  const pending = draftFor(c.product).find((x) => x.op === 'gap' && x.row === row.id);
  const cur = (pending?.to as ParityRowDTO['gap']) ?? row.gap;
  const reason = textArea({ value: cur?.reason ?? '', rows: 3, maxLength: 1000 });
  const plan = textArea({ value: cur?.plan ?? '', rows: 2, maxLength: 1000 });
  const target = textInput({ value: cur?.target_version ?? '', placeholder: '0.52.0' });
  const tracking = textInput({ value: cur?.tracking ?? '', placeholder: 'Issue or pull request address' });
  openDialog({
    title: row.gap ? 'Edit the gap' : 'Add a gap',
    body: h('div', { class: 'form' }, h('p', { class: 'dialog-text', text: row.feature }), field('Reason', reason), field('Plan', plan), field('Target version', target), field('Tracking', tracking)),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Add to proposal',
        primary: true,
        onClick: () => {
          if (!reason.value.trim()) {
            toast('Say why the Form app falls short.', 'fault');
            return true;
          }
          putChange(c.product, { op: 'gap', row: row.id, to: { reason: reason.value.trim(), plan: plan.value.trim(), target_version: target.value.trim(), tracking: tracking.value.trim() } });
          return false;
        },
      },
    ],
  });
}

export function editProbe(c: ComparisonDTO, row: ParityRowDTO): void {
  const pending = draftFor(c.product).find((x) => x.op === 'probe' && x.row === row.id);
  const cur = (pending?.to as ParityRowDTO['probe']) ?? row.probe;
  const commands = textInput({ value: (cur?.commands ?? []).join(', '), placeholder: 'develop.exposure, export.run' });
  const targets = textInput({ value: (cur?.targets ?? []).join(', '), placeholder: 'develop.exposure' });
  const steps = textArea({ value: cur?.steps ?? '', rows: 3, maxLength: 1000 });
  const expect = textArea({ value: cur?.expect ?? '', rows: 2, maxLength: 1000 });
  openDialog({
    title: row.probe ? 'Edit the probe' : 'Add a probe',
    body: h('div', { class: 'form' }, h('p', { class: 'dialog-text', text: row.feature }),
      field('Engine commands', commands, 'Command ids, separated by commas.'),
      field('Window targets', targets, 'Control ids the test stage can highlight.'),
      field('Steps', steps), field('Expect', expect)),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Add to proposal',
        primary: true,
        onClick: () => {
          if (!steps.value.trim() || !expect.value.trim()) {
            toast('A probe needs its steps and what to expect.', 'fault');
            return true;
          }
          putChange(c.product, { op: 'probe', row: row.id, to: { ...(cur ?? {}), commands: splitList(commands.value), targets: splitList(targets.value), steps: steps.value.trim(), expect: expect.value.trim() } });
          return false;
        },
      },
    ],
  });
}

function addSource(product: string): void {
  const id = textInput({ placeholder: 'fl-manual', maxLength: 60 });
  const kind = select(SOURCE_KINDS.map((k) => ({ value: k, label: k })), 'vendor-docs');
  const publisher = textInput({ maxLength: 120 });
  const title = textInput({ maxLength: 200 });
  const url = textInput({ type: 'url', placeholder: 'https://' });
  const read = textInput({ type: 'date', value: new Date().toISOString().slice(0, 10) });
  openDialog({
    title: 'Add a source',
    body: h('div', { class: 'form' }, field('Id', id, 'Short, lower case, unique in this comparison.'), field('Kind', kind), field('Publisher', publisher), field('Title', title), field('Address', url), field('Read on', read)),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Add to proposal',
        primary: true,
        onClick: () => {
          if (!/^[a-z0-9][a-z0-9.-]*$/.test(id.value.trim()) || !publisher.value.trim() || !title.value.trim() || !/^https?:\/\//.test(url.value.trim())) {
            toast('A source needs an id, a publisher, a title and an address.', 'fault');
            return true;
          }
          putChange(product, { op: 'source', to: { id: id.value.trim(), kind: kind.value, publisher: publisher.value.trim(), title: title.value.trim(), url: url.value.trim(), date_read: read.value } });
          return false;
        },
      },
    ],
  });
}

function describe(c: ComparisonDTO | null, ch: ProposalChangeDTO): string {
  const feature = (id?: string) => c?.rows.find((r) => r.id === id)?.feature ?? id ?? '';
  switch (ch.op) {
    case 'grade': return `${c ? laneName(c, ch.lane ?? '') : ch.lane} to ${GRADE_LABEL[gradeOf({ grade: ch.to as never, evidence: '' })]} · ${feature(ch.row)}`;
    case 'gap': return `Gap · ${feature(ch.row)}`;
    case 'probe': return `Probe · ${feature(ch.row)}`;
    case 'source': return `Source ${String((ch.to as { id?: string })?.id ?? '')} · ${String((ch.to as { title?: string })?.title ?? '')}`;
    default: return ch.op;
  }
}

export interface Tray {
  el: HTMLElement;
  show: (c: ComparisonDTO | null, product: string) => void;
}

export function maintainTray(): Tray {
  let product = '';
  let comp: ComparisonDTO | null = null;
  const count = h('span', { class: 'fb-mt-count', text: 'No changes yet' });
  const list = h('ul', { class: 'fb-mt-list' });
  const summary = textArea({ rows: 2, maxLength: 500, placeholder: 'One sentence: what changed and why' });
  const send = h('button', { class: 'btn btn-primary btn-small', type: 'button', disabled: true }, icon('upload', 's'), h('span', { text: 'Send proposal' }));
  const srcBtn = h('button', { class: 'btn btn-small btn-ghost', type: 'button' }, icon('plus', 's'), h('span', { text: 'Add a source' }));
  const clear = h('button', { class: 'btn btn-small btn-ghost', type: 'button', disabled: true, text: 'Discard all' });
  const outPath = h('code', { class: 'fb-mt-code' });
  const outBranch = h('code', { class: 'fb-mt-code' });
  const outNext = h('code', { class: 'fb-mt-code fb-mt-next' });
  const copy = h('button', { class: 'btn btn-small', type: 'button' }, icon('file', 's'), h('span', { text: 'Copy command' }));
  const result = h('div', { class: 'fb-mt-result', hidden: true, role: 'status' },
    h('p', null, h('strong', { text: 'Written: ' }), outPath),
    h('p', null, h('strong', { text: 'Branch: ' }), outBranch),
    h('p', null, h('strong', { text: 'Next: ' }), outNext),
    h('div', { class: 'actions' }, copy));
  const el = h('section', { class: 'card fb-mt', 'aria-label': 'Proposal being built', hidden: true },
    h('div', { class: 'fb-mt-head' }, h('h2', { class: 'section-title', text: 'Proposal' }), count),
    list,
    field('Summary', summary),
    h('div', { class: 'actions' }, srcBtn, clear, send),
    result);

  const refresh = () => {
    const items = draftFor(product);
    setText(count, items.length ? `${items.length} ${items.length === 1 ? 'change' : 'changes'}` : 'No changes yet. Open a row and use Edit, Gap or Probe.');
    send.disabled = items.length === 0;
    clear.disabled = items.length === 0;
    keyedFull(list, items, {
      key: changeKey,
      create: (ch) => {
        const rm = h('button', { class: 'icon-btn fb-mt-rm', type: 'button', 'aria-label': 'Remove this change' }, icon('close', 's'));
        rm.addEventListener('click', () => setDraft(product, draftFor(product).filter((x) => changeKey(x) !== changeKey(ch))));
        return h('li', { class: 'fb-mt-item' }, h('span', { class: 'fb-mt-op' }), h('span', { class: 'fb-mt-text' }), rm);
      },
      update: (li, ch) => {
        setText(li.querySelector('.fb-mt-op'), ch.op);
        setText(li.querySelector('.fb-mt-text'), describe(comp, ch));
      },
    });
  };
  onDraft((p) => {
    if (p === product) refresh();
  });
  srcBtn.addEventListener('click', () => addSource(product));
  clear.addEventListener('click', () => setDraft(product, []));
  copy.addEventListener('click', () => {
    void navigator.clipboard?.writeText(outNext.textContent ?? '').then(() => toast('Command copied', 'ok'), () => toast('Copy it from the box', 'info'));
  });
  send.addEventListener('click', () => {
    const changes = draftFor(product);
    if (!summary.value.trim()) {
      toast('Write a one-sentence summary first.', 'fault');
      summary.focus();
      return;
    }
    const target = product;
    void busy(send, () => cmd<ProposeResultDTO>('parity.propose', { comparison: target, summary: summary.value.trim(), changes }))
      .then((r) => {
        setText(outPath, r.path);
        setText(outBranch, r.branch);
        setText(outNext, r.next);
        show(result, true);
        summary.value = '';
        setDraft(target, []);
        toast('Proposal written', 'ok');
      })
      .catch((err: Error) => toast(err.message || 'The proposal could not be written', 'fault'));
  });
  return {
    el,
    show(c, p) {
      if (p !== product) show(result, false);
      product = p;
      comp = c;
      refresh();
    },
  };
}
