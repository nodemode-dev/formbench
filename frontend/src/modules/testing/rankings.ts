import './rankings.css';
import { registerView } from '../../app/registry';
import { setQuery } from '../../app/router';
import { cmd } from '../../engine/client';
import type { BoardItemDTO, LeaderPersonDTO, LeaderRowDTO, RankingDTO } from '../../engine/types';
import { accountLink } from '../../ui/badges';
import { delayedIndicator, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { chip, dataTable, setChip, viewTabs, type TableColumn } from '../../ui/table';
import { againstOf, appIcon, parityBar, patchIcon, patchParityBar, type BarScore } from '../parity/board';
import { coverWords, shortVersion } from '../parity/lanes';
import { aloneWords, placeText, scoreShort, scoreWords, starNote, unrankedWords, type Placed } from '../parity/stars';
import { loadOverview, names } from '../parity/store';
import { appIcon as formIcon } from '../../ui/appicon';
import { fillMeter, needsDecimal, num, pct1, setStars, stars } from './shared';

type Sort = 'official' | 'beyond' | 'community' | 'satisfaction' | 'momentum' | 'bugs';

const SORTS: { value: Sort; label: string; note: string; icon: string }[] = [
  { value: 'official', label: 'Official parity', note: 'How much each app covers of the product it is used instead of. Every app is scored on its own product\'s features, so this is not one race. An app graded on less than 90 percent of the rows is not ranked and stands last.', icon: 'gauge' },
  { value: 'beyond', label: 'Beyond', note: 'How much each app has of the features the replaced product lacks and it or an open rival offers. A grade of its own, never added to parity.', icon: 'plus' },
  { value: 'community', label: 'What testers saw', note: 'Parity on the rows where testers saw the same on the current release, or a reviewer verified the outcome.', icon: 'test' },
  { value: 'satisfaction', label: 'Satisfaction', note: 'Star ratings from the community, weighted so a handful of votes cannot top the table.', icon: 'star' },
  { value: 'momentum', label: 'Momentum', note: 'Grades raised minus grades lowered in FormBench in the last 30 days.', icon: 'pulse' },
  { value: 'bugs', label: 'Open bugs', note: 'Most open bugs first.', icon: 'bug' },
];

const EMPTY: Record<Sort, { has: (r: RankingDTO) => boolean; text: string }> = {
  official: { has: (r) => r.rank !== null, text: 'No app is graded on 90 percent of its rows yet, so none is ranked. The ones nearest to it come first.' },
  beyond: { has: (r) => r.rank !== null, text: 'No app has a Beyond rank yet.' },
  community: { has: (r) => r.community.pct !== null, text: 'No two testers have seen the same on a row yet, so the apps are in order of official parity.' },
  satisfaction: { has: (r) => r.satisfaction.avg !== null, text: 'Nobody has rated an app yet, so the apps are in order of official parity.' },
  momentum: { has: (r) => r.momentum.improved + r.momentum.regressed > 0, text: 'No grade was changed here in the last 30 days, so the apps are in order of official parity.' },
  bugs: { has: (r) => r.bugs.open > 0, text: 'No open bug is reported, so the apps are in order of official parity.' },
};

interface Side {
  el: HTMLElement;
  list: HTMLElement;
}

function side(title: string, sub: string, ic: string): Side {
  const list = h('div', { class: 'rk-list' });
  const el = h('section', { class: 'rk-side', hidden: true },
    h('header', { class: 'ts-side-head' }, icon(ic), h('div', null, h('h2', { class: 'dk-card-title', text: title }), h('p', { class: 'dk-card-sub', text: sub }))), list);
  return { el, list };
}

const meters = new WeakMap<Element, { set: (...a: number[]) => void }>();

function gradeCell(): HTMLElement {
  const bar = parityBar();
  bar.appendChild(h('small', { class: 'rk-place' }));
  return bar;
}

function fillGrade(td: HTMLElement, s: BarScore, place: string, none?: string): void {
  const bar = td.firstElementChild;
  patchParityBar(bar, s);
  if (none) setText(bar?.querySelector('.fb-pbar-num'), none);
  setText(bar?.querySelector('.rk-place'), none ? '' : place);
}

registerView({
  id: 'rankings',
  path: '/rankings',
  nav: 'rankings',
  title: () => 'Rankings',
  mount(root) {
    const q = new URLSearchParams(location.search);
    let by: Sort = SORTS.some((s) => s.value === q.get('by')) ? (q.get('by') as Sort) : 'official';
    const cache = new Map<Sort, RankingDTO[]>();
    let seq = 0;
    let dec = { c: false };
    let board = new Map<string, BoardItemDTO>();

    const columns: TableColumn<RankingDTO>[] = [
      { key: 'rank', label: 'Rank', width: '3.75rem', hideable: false,
        create: () => h('span', { class: 'rk-rank ts-num' }),
        update: (td, r) => setText(td.firstElementChild, r.rank ?? '') },
      { key: 'app', label: 'Form app', width: '11.5rem', rowHead: true, hideable: false,
        create: () => h('span', { class: 'fb-appcell' }, appIcon(), h('a', { class: 'fb-appcell-name' })),
        update: (td, r) => {
          patchIcon(td.querySelector('.fb-appicon'), { product: r.product.id, name: r.product.name });
          const a = td.querySelector('a');
          setText(a, r.product.name);
          setAttr(a, 'href', `/compare/${r.product.id}`);
          setAttr(a, 'data-fb-prefetch', r.product.id);
        } },
      { key: 'baseline', label: 'Used instead of', create: () => h('span'),
        update: (td, r) => {
          const b = board.get(r.product.id);
          setText(td.firstElementChild, b ? againstOf(b) : '');
          setAttr(td.firstElementChild, 'class', b && !b.rivals_only ? null : 'fb-muted');
        } },
      { key: 'official', label: 'Official parity', width: '11.75rem', sort: () => null, first: 'desc',
        create: gradeCell,
        update: (td, r) => {
          const b = board.get(r.product.id);
          const s = r.official;
          const score = { n: s?.n, total: s?.total, starred: s?.starred, read: s?.pct_read };
          fillGrade(td, { pct: s?.pct ?? null, read: s?.pct_read, sub: b?.unranked === 'coverage' ? `${num(s?.n)} of ${num(s?.total)} rows graded` : scoreShort(score) }, b ? placeText(b) : '');
          setAttr(td, 'title', b ? coverWords(b) : null);
        } },
      { key: 'beyond', label: 'Beyond', width: '11.75rem', sort: () => null, first: 'desc',
        create: gradeCell,
        update: (td, r) => {
          const s = r.beyond;
          const score = { ...s, read: s?.pct_read };
          fillGrade(td, { pct: s?.pct ?? null, read: s?.pct_read, sub: scoreShort(score) }, s ? placeText(s) : '', s?.total ? undefined : 'No rows');
          setAttr(td, 'title', s?.total ? [scoreWords(score), unrankedWords(s)].filter(Boolean).map((t) => `${t}.`).join(' ') || null : 'No feature that the replaced product lacks is recorded yet');
        } },
      { key: 'met', label: 'Extra features', width: '12.5rem', create: () => h('span'),
        update: (td, r) => {
          const s = r.beyond;
          const bits = [s?.full ? `${num(s.full)} in full` : '', s?.partial ? `${num(s.partial)} in part` : ''].filter(Boolean);
          setText(td.firstElementChild, s?.total ? `${bits.join(', ') || 'None'} of ${num(s.total)}` : '');
        } },
      { key: 'gaps', label: 'Gaps', width: '10.5rem', create: () => h('span'),
        update: (td, r) => {
          const bits = [r.official?.none ? `${num(r.official.none)} missing` : '', r.official?.partial ? `${num(r.official.partial)} in part` : ''].filter(Boolean);
          setText(td.firstElementChild, bits.join(', ') || 'None');
        } },
      { key: 'rivals', label: 'Among rivals', width: '6.25rem', create: () => h('span', { class: 'fb-bd-rank' }),
        update: (td, r) => {
          const p: Placed | null | undefined = by === 'beyond' ? r.beyond : board.get(r.product.id);
          setText(td.firstElementChild, p ? placeText(p) : '');
          setAttr(td.firstElementChild, 'data-first', p?.rank === 1 && (p.of ?? 0) > 1 ? '' : null);
          setAttr(td, 'title', p ? unrankedWords(p) || aloneWords(p) || null : null);
        } },
      { key: 'version', label: 'Version graded', width: '10rem', create: () => h('span', { class: 'fb-bd-ver' }, h('span'), h('small')),
        update: (td, r) => {
          const b = board.get(r.product.id);
          setText(td.querySelector('span span'), shortVersion(b?.graded?.graded ?? '') || 'Unknown');
          const old = Boolean(b?.graded?.behind);
          setText(td.querySelector('small'), old ? `now ${shortVersion(b?.graded?.current ?? '')}` : b?.graded?.behind === false ? 'newest known' : '');
          setAttr(td.querySelector('small'), 'data-warn', old ? '' : null);
        } },
      { key: 'community', label: 'Testers', width: '13rem', sort: () => null, first: 'desc',
        create: () => {
          const m = fillMeter();
          const box = h('span', { class: 'rk-metric' }, h('strong', { class: 'rk-val ts-num' }), m.el, h('span', { class: 'rk-sub ts-num' }));
          meters.set(box, { set: (p: number) => m.set(p) });
          return box;
        },
        update: (td, r) => {
          const box = td.firstElementChild!;
          setText(box.querySelector('.rk-val'), pct1(r.community.pct, dec.c));
          meters.get(box)?.set(r.community.coverage_pct);
          setText(box.querySelector('.rk-sub'), `${Math.round(r.community.coverage_pct)}% of rows`);
        } },
      { key: 'satisfaction', label: 'Rating', width: '12rem', sort: () => null, first: 'desc',
        create: () => h('span', { class: 'rk-metric' }, stars(null), h('span', { class: 'rk-sub ts-num' })),
        update: (td, r) => {
          const box = td.firstElementChild!;
          setStars(box.querySelector('.ts-stars') as HTMLElement, r.satisfaction.avg);
          setText(box.querySelector('.rk-sub'), r.satisfaction.avg === null ? 'No ratings' : `${r.satisfaction.avg.toFixed(1)} from ${num(r.satisfaction.count)}`);
        } },
      { key: 'bugs', label: 'Open bugs', width: '7rem', numeric: true, sort: () => null, first: 'asc',
        create: () => chip(),
        update: (td, r) => setChip(td.firstElementChild, String(r.bugs.open), r.bugs.open ? 'warn' : 'muted') },
      { key: 'momentum', label: 'Momentum', width: '7rem', numeric: true, sort: () => null, first: 'desc',
        create: () => chip(),
        update: (td, r) => {
          const d = r.momentum.improved - r.momentum.regressed;
          setChip(td.firstElementChild, `${d > 0 ? '+' : ''}${d}`, d > 0 ? 'good' : d < 0 ? 'bad' : 'muted');
          setAttr(td.firstElementChild, 'title', `${r.momentum.improved} improved, ${r.momentum.regressed} regressed over ${r.momentum.days} days`);
        } },
    ];

    const note = h('p', { class: 'ts-sort-note', text: SORTS.find((s) => s.value === by)!.note });
    const choose = (v: Sort) => {
      by = v;
      tabs.set(v);
      setText(note, SORTS.find((s) => s.value === v)?.note ?? '');
      setQuery({ by: v === 'official' ? null : v });
      void show_();
    };
    const tabs = viewTabs(SORTS.map((s) => ({ id: s.value, label: s.label, icon: s.icon })), by, (id) => choose(id as Sort), 'Rank by');
    const table = dataTable<RankingDTO>({
      id: 'rankings',
      label: 'Rankings',
      columns,
      key: (r) => r.product.id,
      sortKey: by,
      sortDir: by === 'bugs' ? 'asc' : 'desc',
      external: true,
      reserveRows: 47,
      empty: 'No rankings yet.',
      onSort: (key) => choose(key as Sort),
      rowAttrs: (tr, r) => setAttr(tr, 'data-rank', r.rank === null ? null : String(r.rank)),
    });
    setAttr(table.table, 'data-hot', by);
    const wait = h('div', { class: 'fb-wait rk-wait', role: 'status', hidden: true }, h('span', { class: 'fb-wait-bar', 'aria-hidden': 'true' }), h('span', { text: 'Loading the rankings' }));
    const empty = h('p', { class: 'empty', hidden: true, text: 'No rankings yet. Once apps have comparisons they will line up here.' });

    const gaps = side('Most wanted', 'Missing features people say matter to them', 'flag');
    const broken = side('Broken for testers', 'Features testers saw fail', 'bug');
    const testers = side('Testers', 'By the results they recorded', 'test');
    const reporters = side('Reporters', 'By the bugs and ideas they reported', 'feedback');
    const sides = [gaps, broken, testers, reporters];
    const quiet = h('p', { class: 'ts-fair', hidden: true, text: 'Nobody has voted for a feature, tested an app or reported a bug here yet. The lists of what people want and what is broken start with the first one.' });

    root.appendChild(
      h(
        'div',
        { class: 'page page-wide fb-db ts-page rk-page' },
        h('header', { class: 'fb-dbhead' },
          h('h1', { class: 'fb-dbhead-title', text: 'Rankings' }),
          h('p', { class: 'fb-dbhead-lede', text: 'The Form apps in order: by official parity, by what they have beyond the product they replace, by what testers saw, by ratings, by recent changes or by open bugs.' })),
        h('section', { class: 'fb-db-section', 'aria-label': 'Ranking table' },
          h('div', { class: 'fb-dbbar' }, tabs.el, h('div', { class: 'fb-tools' },
            h('a', { class: 'fb-tb-btn', href: '/board' }, icon('list', 's'), h('span', { text: 'Board' })),
            h('a', { class: 'fb-tb-btn fb-tb-primary', href: '/dashboard' }, icon('chart', 's'), h('span', { text: 'Dashboard' })))),
          note,
          h('div', { class: 'fb-db-stage' }, table.el, wait),
          starNote('* How many of an app\'s grades have fewer than three separate sources. They count half until there are three; the second number is the score once they all have three.'),
          empty),
        h('p', { class: 'ts-fair', text: 'What testers saw sits beside the official grade and never changes it. The product an app is used instead of is not ranked: it has 100% by definition, because the rows are its own features.' }),
        h('div', { class: 'ts-sides rk-sides' }, sides.map((s) => s.el)),
        quiet,
      ),
    );

    const apply = (items: RankingDTO[]) => {
      show(empty, items.length === 0);
      dec = { c: needsDecimal(items.map((r) => r.community.pct)) };
      setAttr(table.table, 'data-hot', by);
      table.setSort(by, by === 'bugs' ? 'asc' : 'desc');
      table.setRows(items);
      const bare = items.length > 0 && !items.some(EMPTY[by].has);
      setText(note, bare ? EMPTY[by].text : SORTS.find((s) => s.value === by)?.note ?? '');
    };

    const show_ = async () => {
      const mine = ++seq;
      const have = cache.get(by);
      if (have) apply(have);
      const done = have ? () => undefined : delayedIndicator(() => show(wait, true), () => show(wait, false));
      try {
        const [out, over] = await Promise.all([cmd<{ by: Sort; items: RankingDTO[] }>('rankings.get', { by }), loadOverview().catch(() => null)]);
        if (over) board = new Map(over.board.map((b) => [b.product, b]));
        cache.set(out.by, out.items);
        if (mine === seq) apply(out.items);
      } catch {
        if (mine === seq && !have) apply([]);
      } finally {
        done();
      }
    };

    const fillRows = (box: Side, items: LeaderRowDTO[]) => {
      keyed(box.list, items, {
        key: (r) => r.row,
        create: (r) =>
          h(
            'a',
            { class: 'rk-lrow', href: `/compare/${r.product}?row=${encodeURIComponent(r.row)}` },
            formIcon(r.product, names.get(r.product) ?? r.product, 20),
            h('span', { class: 'rk-lmain' }, h('span', { class: 'rk-ltitle', text: r.feature }), h('span', { class: 'rk-lmeta', text: r.detail })),
            h('span', { class: 'fb-chip', 'data-tone': 'muted', text: String(Math.round(r.score)) }),
          ),
      });
      show(box.el, items.length > 0);
    };
    const fillPeople = (box: Side, items: LeaderPersonDTO[]) => {
      keyed(box.list, items, {
        key: (p) => p.account.handle,
        create: (p) => h('div', { class: 'rk-lrow' }, h('span', { class: 'rk-lmain' }, accountLink(p.account), h('span', { class: 'rk-lmeta', text: p.detail })), h('span', { class: 'fb-chip', 'data-tone': 'muted', text: num(Math.round(p.score)) })),
      });
      show(box.el, items.length > 0);
    };
    const side_ = async () => {
      const safe = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);
      const [g, b, t, r] = await Promise.all([
        safe(cmd<LeaderRowDTO[]>('leaderboards.rows', { kind: 'gaps', limit: 6 })),
        safe(cmd<LeaderRowDTO[]>('leaderboards.rows', { kind: 'broken', limit: 6 })),
        safe(cmd<LeaderPersonDTO[]>('leaderboards.people', { kind: 'testers' })),
        safe(cmd<LeaderPersonDTO[]>('leaderboards.people', { kind: 'reporters' })),
      ]);
      fillRows(gaps, g.filter((x) => x.score > 0));
      fillRows(broken, b.filter((x) => x.score > 0));
      fillPeople(testers, t.slice(0, 6));
      fillPeople(reporters, r.slice(0, 6));
      show(quiet, sides.every((s) => s.el.hidden));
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
