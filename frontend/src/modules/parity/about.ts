import { registerView } from '../../app/registry';
import { h } from '../../ui/dom';

const COPY: { title: string; body: string }[] = [
  { title: 'Where the data comes from', body: 'Every grade comes from a formai-parity release published at formai.tools/benchmarks. FormBench ships with one, keeps the newest it has downloaded, and Check for new looks for a newer one and verifies its checksum before loading it.' },
  { title: 'Sections', body: 'Parity rows are the baseline\'s own capabilities: the paid product the Form app is used instead of. Reference rows are what another paid product it replaces has and the baseline lacks. Beyond rows are what the Form app or a rival has that no paid product in the comparison offers. Rivals-only comparisons have no fair baseline, so their rows are the lane\'s common capabilities.' },
  { title: 'Grades and the score', body: 'Each lane is graded Full, Partial, None or Untested on every row, with its evidence and sources. Full counts 1, Partial one half, None 0, over scored parity rows; untested cells are left out and counted on their own. Reference lanes are shown and never counted.' },
  { title: 'Rank', body: 'The Form app and its three to five open rivals are ranked by parity score. A rank reads as a place among the counted lanes, for example 2 of 5.' },
  { title: 'Freshness', body: 'Every lane records the version and the date it was tested. A lane tested more than 30 days ago, or with no date, is stale and is marked so. When a Form app has a newer release than the one graded, the pages name both versions, and nothing new since then is counted.' },
  { title: 'Changing a grade', body: 'Grades change only through a proposal with evidence. The owner builds one in Maintain mode; FormBench writes it into the formai-parity checkout on its own branch, and it is reviewed and merged there.' },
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
