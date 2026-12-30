import './intro.css';
import type { Analytics } from '../../engine/analytics-types';
import type { OverviewDTO } from '../../engine/types';
import { h, setText, toggle } from '../../ui/dom';
import { num, plural, shortDate } from '../../ui/format';
import { icon } from '../../ui/icons';
import { pctText } from '../parity/store';
import { median } from './data';

export interface Intro {
  el: HTMLElement;
  facts: HTMLElement;
  overview: (o: OverviewDTO) => void;
  figures: (a: Analytics) => void;
}

function big(): { el: HTMLElement; value: HTMLElement; text: HTMLElement } {
  const value = h('strong', { class: 'in-value', text: '\u00a0' });
  const text = h('span', { class: 'in-text', text: '\u00a0' });
  return { el: h('div', { class: 'in-fig' }, value, text), value, text };
}

function fact(label: string): { el: HTMLElement; value: HTMLElement; note: HTMLElement } {
  const value = h('dd', { class: 'in-fact-n', text: '\u00a0' });
  const note = h('dd', { class: 'in-fact-note', text: '\u00a0' });
  return { el: h('div', { class: 'in-fact' }, h('dt', { text: label }), value, note), value, note };
}

const last = (days: { date: string }[]): string => (days.length ? shortDate(days[days.length - 1].date) : '');

export function createIntro(): Intro {
  const cover = big();
  const lead = big();
  const beyond = big();
  const old = big();
  const el = h('header', { class: 'in' },
    h('h1', { class: 'page-title in-title', text: 'How close are the Form apps to what people use now?' }),
    h('div', { class: 'in-figs' }, cover.el, lead.el, beyond.el, old.el),
    h('div', { class: 'in-acts' },
      h('a', { class: 'btn btn-primary', href: '/compare' }, icon('search', 's'), h('span', { text: 'Find what you use' })),
      h('a', { class: 'btn', href: '/test' }, icon('test', 's'), h('span', { text: 'Test an app' })),
      h('a', { class: 'btn', href: '/board' }, icon('chart', 's'), h('span', { text: 'See the board' })),
      h('a', { class: 'in-link', href: '/about', text: 'How scoring works' })));
  const rows = fact('Features compared');
  const sources = fact('Sources read');
  const first = fact('First grades');
  const changes = fact('Grades changed since');
  const facts = h('dl', { class: 'in-facts', 'aria-label': 'What the numbers rest on' }, rows.el, sources.el, first.el, changes.el);
  const count = (xs: { count: number }[] | undefined) => (xs ?? []).reduce((n, x) => n + x.count, 0);
  return {
    el,
    facts,
    overview(o) {
      const paired = o.board.filter((b) => b.baseline && !b.rivals_only && b.parity !== null && !b.unranked);
      const mid = median(paired.map((b) => b.parity as number));
      const read3 = median(paired.map((b) => b.read ?? (b.parity as number)));
      const starred = paired.some((b) => b.starred);
      setText(cover.value, paired.length ? pctText(mid) : 'None yet');
      setText(cover.text, paired.length
        ? `parity: the share of the replaced product's features an app covers, the median of ${plural(paired.length, 'app')}.${starred && pctText(read3) !== pctText(mid) ? ` It would be ${pctText(read3)} with three sources for every grade.` : ''}`
        : 'No app is graded on 90 percent of its rows yet, which a rank needs.');
      const raced = o.board.filter((b) => b.rank !== null && (b.of ?? 0) > 1);
      setText(lead.value, raced.length ? `${num(raced.filter((b) => b.rank === 1).length)} of ${num(raced.length)}` : 'None yet');
      setText(lead.text, raced.length ? 'cover at least as much as every open rival that is ranked, on the same features' : 'No app is ranked beside an open rival yet.');
      const extras = o.board.filter((b) => b.beyond_score?.rank && b.beyond_score.pct !== null);
      const extraFirst = extras.filter((b) => b.beyond_score?.rank === 1 && (b.beyond_score.of ?? 0) > 1).length;
      setText(beyond.value, extras.length ? pctText(median(extras.map((b) => b.beyond_score?.pct ?? 0))) : 'None yet');
      setText(beyond.text, extras.length ? `Beyond: the share of the features the replaced product lacks, the median of ${plural(extras.length, 'app')}. ${num(extraFirst)} of them have at least as much as every ranked rival.` : 'No app has a Beyond grade yet.');
      const behind = o.board.filter((b) => b.graded?.behind).length;
      setText(old.value, `${num(behind)} of ${num(o.board.length)}`);
      const read = o.board.map((b) => b.graded?.read ?? '').filter(Boolean).sort()[0];
      setText(old.text, behind ? 'have a newer release than the one that was graded, so what is new there is not counted' : `have a newer release than the graded one${read ? `, by the releases known on ${shortDate(read)}` : ''}`);
      toggle(old.el, 'is-warn', behind > 0);
      setText(rows.value, num(o.board.reduce((n, b) => n + b.rows, 0)));
      setText(rows.note, `${plural(o.board.length, 'app')}, data ${o.release?.version ?? ''}`);
    },
    figures(a) {
      setText(sources.value, num(a.totals.sources));
      setText(sources.note, last(a.series.sources_read) ? `The last on ${last(a.series.sources_read)}` : 'No dates');
      setText(first.value, num(count(a.series.first_grades)));
      setText(first.note, 'Cells that had no grade before');
      const up = a.series.grade_changes.reduce((n, d) => n + d.up, 0);
      const down = a.series.grade_changes.reduce((n, d) => n + d.down, 0);
      setText(changes.value, num(count(a.series.grade_changes)));
      setText(changes.note, `${num(up)} raised, ${num(down)} lowered`);
    },
  };
}
