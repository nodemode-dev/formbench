import { registerView } from '../../app/registry';
import { h } from '../../ui/dom';

const COPY: { title: string; body: string }[] = [
  { title: 'Rows and grades', body: 'Each comparison lists the capabilities of the software a Form app replaces. Every row is graded Full, Partial or None for the Form app and for each rival that was measured alongside it.' },
  { title: 'The official score', body: 'Full counts 1, Partial counts one half, None counts 0, taken over scored rows. The percentage is points divided by scored rows. Rows marked as beyond the baseline are shown but not scored.' },
  { title: 'Strongest rival', body: 'On the overview a diamond marks the best score any rival reached in the same comparison, so a bar that stops short of its diamond means a rival leads.' },
  { title: 'Community verification', body: 'Testers record what they observe on the current release. Verified results are shown beside the official grades and never change them.' },
  { title: 'Changing a grade', body: 'Testers propose a grade with evidence. A maintainer accepts or rejects the proposal, and every change keeps its reason in the row history.' },
];

export function registerAbout(): void {
  registerView({
    id: 'about',
    path: '/about',
    title: () => 'How scoring works',
    mount: (root) => {
      root.appendChild(h('div', { class: 'page pv-about' },
        h('p', { class: 'eyebrow', text: 'Method' }),
        h('h1', { class: 'page-title', text: 'How scoring works' }),
        ...COPY.map((c) => h('section', null, h('h2', { class: 'section-title', text: c.title }), h('p', { text: c.body })))));
    },
  });
}
