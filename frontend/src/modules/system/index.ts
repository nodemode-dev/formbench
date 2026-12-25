import { contribute } from '../../app/registry';
import { cmd } from '../../engine/client';
import { h } from '../../ui/dom';
import { field, textInput, checkbox } from '../../ui/fields';
import { toast } from '../../ui/overlay';
import './about';

const LABELS: Record<string, { label: string; hint: string }> = {
  'verify.min_independent': { label: 'Different accounts that must agree', hint: 'A bug counts as verified when this many accounts reproduce it, or a maintainer confirms it. For test results it only decides when FormBench says that testers saw the same: a result is Verified only by a review on formai.tools.' },
  'verify.agent_counts': { label: 'Agent runs by verified testers count as a different account', hint: 'The run must attach its transcript.' },
  review_login: { label: 'Who reviews benchmarks on this computer', hint: 'nodemode-ai or gbarnai; empty for nobody. Moderation, Benchmarks sets it with the key.' },
  review_key: { label: 'SSH key file that signs reviews', hint: 'Only its path is kept. FormBench never reads or copies the key.' },
  parity_checkout: { label: 'Folder of your formai-parity checkout', hint: 'Proposals are written there. Leave empty for none.' },
  'roles.verified_threshold': { label: 'Reputation that promotes a tester to verified tester', hint: '' },
  'tickets.auto_open': { label: 'Open a GitHub issue automatically when a bug is verified', hint: '' },
  'tickets.labels': { label: 'Labels added to every issue FormBench opens', hint: 'Comma separated.' },
  'polls.min_role': { label: 'Lowest role that can start a poll', hint: 'tester, verified, maintainer or admin.' },
  'reports.edit_window_minutes': { label: 'Minutes an author can edit their report', hint: '' },
  'site.announcement': { label: 'Announcement shown on the overview', hint: 'Leave empty for none.' },
};

function siteRules(): HTMLElement {
  const form = h('div', { class: 'form' });
  const wrap = h('div', { class: 'section reserve', style: '--reserve: 24rem' }, form);
  void cmd<Record<string, unknown>>('settings.get').then((values) => {
    for (const [key, value] of Object.entries(values)) {
      const meta = LABELS[key] ?? { label: key, hint: '' };
      const save = async (next: unknown) => {
        try {
          await cmd('settings.set', { key, value: next });
          toast('Saved', 'ok');
        } catch (err) {
          toast((err as Error).message, 'fault');
        }
      };
      if (typeof value === 'boolean') {
        const box = checkbox(meta.label, value);
        box.input.addEventListener('change', () => void save(box.input.checked));
        form.appendChild(h('div', { class: 'field' }, box.el, meta.hint ? h('p', { class: 'field-hint', text: meta.hint }) : null));
      } else {
        const input = textInput({ value: Array.isArray(value) ? value.join(', ') : String(value ?? '') });
        input.addEventListener('change', () => {
          const raw = input.value.trim();
          const next = Array.isArray(value) ? raw.split(',').map((s) => s.trim()).filter(Boolean) : typeof value === 'number' ? Number(raw) : raw;
          void save(next);
        });
        form.appendChild(field(meta.label, input, meta.hint));
      }
    }
  });
  return wrap;
}

contribute('admin.panels', { id: 'rules', label: 'Site rules', order: 90, icon: 'settings', render: siteRules });
