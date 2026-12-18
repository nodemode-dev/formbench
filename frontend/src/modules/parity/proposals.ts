import { contribute } from '../../app/registry';
import { cmd } from '../../engine/client';
import type { ProposalDTO } from '../../engine/types';
import { gradePill } from '../../ui/badges';
import { busy, h, setText, show } from '../../ui/dom';
import { relTime } from '../../ui/format';
import { toast } from '../../ui/overlay';
import { keyedFull, onRowChange } from './store';

export function registerProposals(): void {
  contribute('mod.panels', {
    id: 'grade-proposals',
    label: 'Grade proposals',
    order: 20,
    icon: 'agree',
    minRole: 'maintainer',
    render: () => {
      const list = h('div', { class: 'pv-dlist' });
      const empty = h('p', { class: 'empty', text: 'No open proposals.' });
      const root = h('div', { class: 'section reserve', style: '--reserve: 12rem' }, empty, list);
      const load = () => {
        void cmd<ProposalDTO[]>('proposals.list', { status: 'open', limit: 100 }).then((items) => {
          show(empty, items.length === 0);
          keyedFull(list, items, {
            key: (p) => String(p.id),
            create: (p) => {
              const text = h('span');
              const meta = h('span', { class: 'pv-dmeta' });
              const note = h('p', { class: 'pv-dmeta' });
              const mk = (label: string, decision: 'accept' | 'reject') => {
                const b = h('button', { class: 'btn btn-small', type: 'button', text: label });
                b.addEventListener('click', () => {
                  void busy(b, () => cmd('proposals.resolve', { proposal: p.id, decision })).then(() => {
                    toast(decision === 'accept' ? 'Proposal accepted' : 'Proposal rejected', 'ok');
                    load();
                  }).catch(() => toast('Could not resolve the proposal', 'fault'));
                });
                return b;
              };
              return h('div', { class: 'pv-prop' }, text, note, meta, h('div', { class: 'pv-prop-actions' }, gradePill(p.grade), mk('Accept', 'accept'), mk('Reject', 'reject')));
            },
            update: (el, p) => {
              const [text, note, meta] = Array.from(el.children) as HTMLElement[];
              setText(text, `${p.feature} (${p.product}, ${p.lane})`);
              setText(note, p.evidence);
              setText(meta, `${p.account.display_name || p.account.handle}, ${relTime(p.created_at)}`);
            },
          });
        }).catch(() => undefined);
      };
      load();
      onRowChange(() => load());
      return root;
    },
  });
}
