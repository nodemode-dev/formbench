import { render } from '../../app/registry';
import { cmd } from '../../engine/client';
import type { Observed, SessionDTO } from '../../engine/types';
import { gradePill, observedPill } from '../../ui/badges';
import { h, setText } from '../../ui/dom';
import { select, textArea } from '../../ui/fields';
import { toast } from '../../ui/overlay';
import { SCOPE_GRADES, SCOPE_WORD } from './scope';
import { impliedGrade } from './shared';

export interface Mismatch {
  row: string;
  feature: string;
  observed: Observed;
  official: string;
  starred?: boolean;
}

export function proposeRow(session: SessionDTO, m: Mismatch, note: string, doubt: string): HTMLElement {
  const implied = impliedGrade(m.observed);
  const start = implied && implied !== m.official ? implied : SCOPE_GRADES.find((g) => g !== m.official) ?? 'full';
  const grade = select(SCOPE_GRADES.filter((g) => g !== m.official).map((value) => ({ value, label: SCOPE_WORD[value] })), start);
  grade.setAttribute('aria-label', `The grade you propose for ${m.feature}`);
  const evidence = textArea({ rows: 2, placeholder: 'Evidence a maintainer can check', value: [note, doubt].map((t) => t.trim()).filter(Boolean).join('\n\n') });
  evidence.setAttribute('aria-label', `Evidence for ${m.feature}`);
  const propose = h('button', { class: 'btn btn-small', type: 'button', text: 'Propose this grade' });
  propose.addEventListener('click', async () => {
    if (!evidence.value.trim()) {
      toast('Add a line of evidence first.', 'fault');
      evidence.focus();
      return;
    }
    propose.disabled = true;
    try {
      await cmd('proposals.create', { row: m.row, grade: doubt ? grade.value : start, evidence: evidence.value.trim(), release: session.release });
      setText(propose, 'Proposed');
      grade.disabled = true;
      toast('Thanks, a maintainer will review your proposal.', 'ok');
    } catch (e) {
      propose.disabled = false;
      toast((e as Error).message, 'fault');
    }
  });
  return h('div', { class: 'ts-mism-row' },
    h('div', { class: 'ts-mism-head' }, h('strong', { text: m.feature }), h('span', { class: 'ts-mism-vs' }, 'Official ', gradePill(m.official, m.starred), ' You saw ', observedPill(m.observed))),
    evidence,
    h('div', { class: 'actions' }, doubt ? h('label', { class: 'ts-mism-grade' }, h('span', { text: 'It should be' }), grade) : null, propose,
      render('reportButton', { product: session.product, row: m.row, kind: 'bug', label: 'Report a bug' })));
}
