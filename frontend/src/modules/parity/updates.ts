import { contribute } from '../../app/registry';
import { cmd } from '../../engine/client';
import type { UpdateQuestionDTO } from '../../engine/types';
import { gradeLabel } from '../../ui/badges';
import { busy, h, setText, show } from '../../ui/dom';
import { toast } from '../../ui/overlay';
import { keyedFull, onRowChange } from './store';

const FIELD_LABEL: Record<string, string> = {
  feature: 'Feature',
  baseline_note: 'Baseline note',
  sources: 'Sources',
  confidence: 'Confidence',
  scored: 'Counted in the score',
  row: 'The shipped data no longer has this row',
};

function fieldLabel(field: string): string {
  if (field.startsWith('grades.')) return `Grade in lane ${field.slice('grades.'.length)}`;
  return FIELD_LABEL[field] ?? field;
}

function valueText(field: string, value: unknown, side: 'mine' | 'shipped'): string {
  if (field === 'row') return side === 'mine' ? 'Keep the row with your edits' : 'Remove the row';
  if (value === null || value === undefined) return 'None';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length ? value.map(String).join(', ') : 'None';
  if (typeof value === 'object') {
    const cell = value as { grade?: string; evidence?: string };
    const grade = gradeLabel(String(cell.grade ?? ''));
    return cell.evidence ? `${grade}: ${cell.evidence}` : grade;
  }
  const text = String(value);
  return text || 'Empty';
}

function question(q: UpdateQuestionDTO, done: () => void): HTMLElement {
  const title = h('span');
  const mine = h('p', { class: 'pv-dmeta' });
  const shipped = h('p', { class: 'pv-dmeta' });
  const meta = h('span', { class: 'pv-dmeta' });
  const mk = (label: string, choice: 'mine' | 'shipped') => {
    const b = h('button', { class: 'btn btn-small', type: 'button', text: label });
    b.addEventListener('click', () => {
      void busy(b, () => cmd('updates.resolve', { conflict: q.id, choice })).then(() => {
        toast(choice === 'mine' ? 'Kept your value' : 'Took the shipped value', 'ok');
        done();
      }).catch(() => toast('Could not save the decision', 'fault'));
    });
    return b;
  };
  return h('div', { class: 'pv-prop', 'data-field': q.field }, title, mine, shipped, meta,
    h('div', { class: 'pv-prop-actions' }, mk('Keep mine', 'mine'), mk('Take shipped', 'shipped')));
}

function fill(el: HTMLElement, q: UpdateQuestionDTO): void {
  const [title, mine, shipped, meta] = Array.from(el.children) as HTMLElement[];
  setText(title, `${q.feature} (${q.product}): ${fieldLabel(q.field)}`);
  setText(mine, `Yours: ${valueText(q.field, q.mine, 'mine')}`);
  setText(shipped, `Shipped: ${valueText(q.field, q.shipped, 'shipped')}`);
  setText(meta, q.revision ? `Parity data ${q.revision}, row ${q.row}` : `Row ${q.row}`);
}

export function registerUpdates(): void {
  contribute('mod.panels', {
    id: 'data-updates',
    label: 'Data updates',
    order: 25,
    icon: 'refresh',
    minRole: 'maintainer',
    render: () => {
      const list = h('div', { class: 'pv-dlist' });
      const lede = h('p', { class: 'pv-dmeta', text: 'New parity data and your own edits changed the same field. Until you choose, the row keeps your value.' });
      const empty = h('p', { class: 'empty', hidden: true, text: 'Nothing to decide.' });
      const root = h('div', { class: 'section reserve', style: '--reserve: 12rem' }, lede, empty, list);
      const load = () => {
        void cmd<UpdateQuestionDTO[]>('updates.list', {}).then((items) => {
          show(empty, items.length === 0);
          keyedFull(list, items, { key: (q) => String(q.id), create: (q) => question(q, load), update: fill });
        }).catch(() => undefined);
      };
      load();
      onRowChange(() => load());
      return root;
    },
  });
}
