import { registerView } from '../../app/registry';
import { cmd } from '../../engine/client';
import type { LeaderPersonDTO, LeaderRowDTO, RankingDTO } from '../../engine/types';
import { accountLink } from '../../ui/badges';
import { h, keyed, setText, show, toggle } from '../../ui/dom';
import { segmented } from '../../ui/fields';
import { icon } from '../../ui/icons';
import { fillMeter, mark, meter, needsDecimal, num, pct1, scoreMeterValues, setStars, stars } from './shared';

type Sort = 'official' | 'community' | 'satisfaction' | 'momentum' | 'bugs';

const SORTS: { value: Sort; label: string; note: string }[] = [
  { value: 'official', label: 'Official parity', note: 'How much of the baseline each app matches, per the published comparison.' },
  { value: 'community', label: 'Community-verified', note: 'Parity on rows that two independent testers confirmed for the current release.' },
  { value: 'satisfaction', label: 'Satisfaction', note: 'Star ratings from the community, weighted so a handful of votes cannot top the table.' },
  { value: 'momentum', label: 'Momentum', note: 'Rows that improved minus rows that regressed in the recent window.' },
  { value: 'bugs', label: 'Open bugs', note: 'Fewest open bugs first.' },
];

function headline(r: RankingDTO, by: Sort, dec: { o: boolean; c: boolean }): string {
  switch (by) {
    case 'community':
      return pct1(r.community.pct, dec.c);
    case 'satisfaction':
      return r.satisfaction.avg === null ? 'n/a' : r.satisfaction.avg.toFixed(1);
    case 'momentum': {
      const d = r.momentum.improved - r.momentum.regressed;
      return `${d > 0 ? '+' : ''}${d}`;
    }
    case 'bugs':
      return String(r.bugs.open);
    default:
      return pct1(r.official?.pct, dec.o);
  }
}

interface RowParts {
  rank: HTMLElement;
  official: HTMLElement;
  parity: ReturnType<typeof meter>;
  community: HTMLElement;
  coverage: ReturnType<typeof fillMeter>;
  coverageText: HTMLElement;
  stars: HTMLElement;
  rating: HTMLElement;
  bugs: HTMLElement;
  momentum: HTMLElement;
  cols: Record<Sort, HTMLElement>;
}

const parts = new WeakMap<HTMLElement, RowParts>();

function buildRow(r: RankingDTO): HTMLElement {
  const rank = h('span', { class: 'ts-rank ts-num' });
  const official = h('strong', { class: 'ts-val ts-num' });
  const parity = meter();
  const community = h('strong', { class: 'ts-val ts-num' });
  const coverage = fillMeter();
  const coverageText = h('span', { class: 'ts-sub ts-num' });
  const st = stars(null);
  const rating = h('span', { class: 'ts-sub ts-num' });
  const bugs = h('strong', { class: 'ts-val ts-num' });
  const momentum = h('strong', { class: 'ts-val ts-num' });
  const cols: Record<Sort, HTMLElement> = {
    official: h('div', { class: 'ts-col' }, h('span', { class: 'ts-col-label', text: 'Official' }), official, parity.el),
    community: h('div', { class: 'ts-col' }, h('span', { class: 'ts-col-label', text: 'Community' }), community, coverage.el, coverageText),
    satisfaction: h('div', { class: 'ts-col' }, h('span', { class: 'ts-col-label', text: 'Rating' }), st, rating),
    bugs: h('div', { class: 'ts-col' }, h('span', { class: 'ts-col-label', text: 'Open bugs' }), bugs),
    momentum: h('div', { class: 'ts-col' }, h('span', { class: 'ts-col-label', text: 'Momentum' }), momentum),
  };
  const el = h(
    'article',
    { class: 'ts-row-rank', 'data-product': r.product.id },
    rank,
    h('div', { class: 'ts-app' }, mark(r.product)),
    cols.official,
    cols.community,
    cols.satisfaction,
    cols.bugs,
    cols.momentum,
  );
  parts.set(el, { rank, official, parity, community, coverage, coverageText, stars: st, rating, bugs, momentum, cols });
  return el;
}

function patchRow(el: HTMLElement, r: RankingDTO, by: Sort, dec: { o: boolean; c: boolean }): void {
  const p = parts.get(el);
  if (!p) return;
  setText(p.rank, r.rank);
  el.dataset.rank = String(r.rank);
  setText(p.official, pct1(r.official?.pct, dec.o));
  p.parity.set(...scoreMeterValues(r.official));
  setText(p.community, pct1(r.community.pct, dec.c));
  p.coverage.set(r.community.coverage_pct);
  setText(p.coverageText, `${Math.round(r.community.coverage_pct)}% verified`);
  setStars(p.stars, r.satisfaction.avg);
  setText(p.rating, r.satisfaction.avg === null ? 'No ratings' : `${r.satisfaction.avg.toFixed(1)} from ${num(r.satisfaction.count)}`);
  setText(p.bugs, `${r.bugs.open}`);
  const d = r.momentum.improved - r.momentum.regressed;
  setText(p.momentum, `${d > 0 ? '+' : ''}${d}`);
  p.momentum.title = `${r.momentum.improved} improved, ${r.momentum.regressed} regressed over ${r.momentum.days} days`;
  for (const k of Object.keys(p.cols) as Sort[]) toggle(p.cols[k], 'ts-hot', k === by);
}

interface Podium {
  el: HTMLElement;
  rank: HTMLElement;
  value: HTMLElement;
  label: HTMLElement;
}
const pods = new WeakMap<HTMLElement, Podium>();

function buildPod(r: RankingDTO): HTMLElement {
  const rank = h('span', { class: 'ts-pod-rank ts-num' });
  const value = h('span', { class: 'ts-pod-value ts-num' });
  const label = h('span', { class: 'ts-pod-label' });
  const el = h('article', { class: 'ts-pod card card-hue', 'data-product': r.product.id }, rank, mark(r.product), value, label);
  pods.set(el, { el, rank, value, label });
  return el;
}

function leaderList(): { el: HTMLElement; list: HTMLElement; empty: HTMLElement } {
  const list = h('div', { class: 'list' });
  const empty = h('p', { class: 'empty', text: 'Nothing here yet.' });
  return { el: h('div', { class: 'ts-side-body' }, list, empty), list, empty };
}

registerView({
  id: 'rankings',
  path: '/rankings',
  nav: 'rankings',
  title: () => 'Rankings',
  mount(root) {
    let by: Sort = 'official';
    const cache = new Map<Sort, RankingDTO[]>();
    let seq = 0;

    const note = h('p', { class: 'ts-sort-note', text: SORTS[0].note });
    const podium = h('div', { class: 'ts-podium reserve', style: `--reserve: ${'15rem'}` });
    const board = h('div', { class: 'ts-board reserve', style: `--reserve: ${'calc(19 * 7.6rem)'}` });
    const empty = h('p', { class: 'empty', hidden: true, text: 'No rankings yet. Once apps have comparisons they will line up here.' });
    const seg = segmented<Sort>(SORTS.map((s) => ({ value: s.value, label: s.label })), by, (v) => {
      by = v;
      setText(note, SORTS.find((s) => s.value === v)?.note ?? '');
      void show_();
    }, 'Rank by');

    const gaps = leaderList();
    const broken = leaderList();
    const testers = leaderList();
    const reporters = leaderList();
    const side = (title: string, sub: string, ic: string, body: HTMLElement) =>
      h('section', { class: 'ts-side card' }, h('header', { class: 'ts-side-head' }, icon(ic), h('div', null, h('h2', { class: 'section-title', text: title }), h('p', { class: 'fig-note', text: sub }))), body);

    root.appendChild(
      h(
        'div',
        { class: 'page ts-page' },
        h(
          'header',
          { class: 'page-head' },
          h('span', { class: 'eyebrow', text: 'Leaderboard' }),
          h('h1', { class: 'page-title', text: 'Rankings' }),
          h('p', { class: 'lede', text: 'Which Form app leads the pack? Switch the board to see it through parity, community checks, ratings, momentum or bugs.' }),
        ),
        h('div', { class: 'ts-controls' }, seg.el, note),
        podium,
        board,
        empty,
        h('p', { class: 'ts-fair', text: 'Community numbers sit beside the official ones and never change an official grade.' }),
        h(
          'div',
          { class: 'ts-sides' },
          side('Most wanted gaps', 'Capabilities people want most that apps still lack', 'flag', gaps.el),
          side('Most broken right now', 'Where testers keep seeing failures', 'bug', broken.el),
          side('Top testers', 'Reputation and verified results', 'trophy', testers.el),
          side('Top reporters', 'Verified reports', 'bug', reporters.el),
        ),
      ),
    );

    const apply = (items: RankingDTO[]) => {
      show(empty, items.length === 0);
      board.classList.remove('reserve');
      keyed(board, items, { key: (r) => r.product.id, create: buildRow, update: (el) => el });
      const byId = new Map(items.map((r) => [r.product.id, r]));
      const dec = { o: needsDecimal(items.map((r) => r.official?.pct)), c: needsDecimal(items.map((r) => r.community.pct)) };
      for (const el of Array.from(board.children) as HTMLElement[]) {
        const r = byId.get(el.dataset.key ?? '');
        if (r) patchRow(el, r, by, dec);
      }
      const top = items.slice(0, 3);
      keyed(podium, top, { key: (r) => r.product.id, create: buildPod });
      (Array.from(podium.children) as HTMLElement[]).forEach((el, i) => {
        const r = byId.get(el.dataset.key ?? '');
        const pd = pods.get(el);
        if (!r || !pd) return;
        el.dataset.place = String(i + 1);
        setText(pd.rank, i + 1);
        setText(pd.value, headline(r, by, dec));
        setText(pd.label, SORTS.find((s) => s.value === by)?.label ?? '');
      });
      podium.classList.remove('reserve');
      show(podium, top.length > 0);
    };

    const show_ = async () => {
      const mine = ++seq;
      const have = cache.get(by);
      if (have) apply(have);
      try {
        const out = await cmd<{ by: Sort; items: RankingDTO[] }>('rankings.get', { by });
        cache.set(by, out.items);
        if (mine === seq) apply(out.items);
      } catch {
        if (mine === seq && !have) apply([]);
      }
    };

    const fillRows = (box: { list: HTMLElement; empty: HTMLElement }, items: LeaderRowDTO[]) => {
      keyed(box.list, items, {
        key: (r) => r.row,
        create: (r) =>
          h(
            'a',
            { class: 'list-row ts-lrow', href: `/compare/${r.product}?row=${encodeURIComponent(r.row)}` },
            icon('list'),
            h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: r.feature }), h('span', { class: 'list-meta', text: r.detail })),
            h('span', { class: 'ts-count', text: String(Math.round(r.score)) }),
          ),
      });
      show(box.empty, items.length === 0);
    };
    const fillPeople = (box: { list: HTMLElement; empty: HTMLElement }, items: LeaderPersonDTO[]) => {
      keyed(box.list, items, {
        key: (p) => p.account.handle,
        create: (p) => h('div', { class: 'list-row ts-lrow' }, icon('user'), h('span', { class: 'list-main' }, accountLink(p.account), h('span', { class: 'list-meta', text: p.detail })), h('span', { class: 'ts-count', text: num(Math.round(p.score)) })),
      });
      show(box.empty, items.length === 0);
    };
    const side_ = async () => {
      const safe = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);
      const [g, b, t, r] = await Promise.all([
        safe(cmd<LeaderRowDTO[]>('leaderboards.rows', { kind: 'gaps', limit: 6 })),
        safe(cmd<LeaderRowDTO[]>('leaderboards.rows', { kind: 'broken', limit: 6 })),
        safe(cmd<LeaderPersonDTO[]>('leaderboards.people', { kind: 'testers' })),
        safe(cmd<LeaderPersonDTO[]>('leaderboards.people', { kind: 'reporters' })),
      ]);
      fillRows(gaps, g);
      fillRows(broken, b);
      fillPeople(testers, t.slice(0, 6));
      fillPeople(reporters, r.slice(0, 6));
    };
    load = () => {
      cache.clear();
      void show_();
      void side_();
    };
  },
  enter() {
    load?.();
  },
});

let load: (() => void) | null = null;
