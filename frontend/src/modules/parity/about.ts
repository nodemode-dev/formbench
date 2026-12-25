import { registerView } from '../../app/registry';
import { h } from '../../ui/dom';

const COPY: { title: string; body: string }[] = [
  { title: 'Where the data comes from', body: 'Every grade comes from a formai-parity release published at formai.tools/benchmarks. FormBench ships with one, keeps the newest it has downloaded, and Check for new looks for a newer one and verifies its checksum before loading it.' },
  { title: 'Everyone is graded against the product they replace', body: 'A Form app and its open rivals are graded on the same rows, and the rows come from the paid product they are used instead of. Parity rows are what that product can do. Reference rows are what another paid product here can do and it cannot; they are shown and never counted. Beyond rows are what no paid product here can do and the Form app or a rival can. A few comparisons have no replaced product yet, so their rows are the features open apps of that kind share.' },
  { title: 'Two grades, never added together', body: 'Parity says how much an app covers of the replaced product. Beyond says how much it has of the features that product lacks. Each has its own share and its own rank, side by side. The replaced product is the measure: it is not ranked, and where it was not graded itself it has 100% of parity by definition.' },
  { title: 'What a grade is worth', body: 'Full counts 1, Partial one half, None 0. The points of the graded rows, divided by the number of graded rows, make the share. A row nobody could grade is Untested. It is left out and counted on its own.' },
  { title: 'Three sources, and the asterisk', body: 'A grade counts in full when it rests on three separate sources or more. With one or two it has an asterisk and counts half until there are three: Full* is one half, Partial* is one quarter, None* is 0. This is the same for the Form apps and their rivals. Beside a score the pages say how many of its grades have an asterisk, and what the score would be with three sources for each.' },
  { title: 'What counts as one source', body: 'Everything the maker writes counts as one, however many pages it is: the manual, the site, the release notes, a store page. The maker\'s source code at the graded version is one. A test of our own, where the released package was run and looked at, is one. Every other publisher who looked for themselves is one each: trade press, a book, a library guide, a standards body. So three sources always include one that is not the maker\'s. Wikis, forums, social media, answers written by an AI, paid pieces and pages that repeat the maker\'s list never count.' },
  { title: 'Rank', body: 'An app is ranked when at least 90 percent of the rows are graded for it. Below that it stands after the ranked ones as Not ranked, with the number of rows it was graded on, and nobody is measured against it. A rank reads as a place among the ranked open apps, for example 2 of 5, and equal shares have the same place. Beyond is ranked by the same rule on its own rows.' },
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
