import './dashboard.css';
import { registerView } from '../../app/registry';
import { setQuery } from '../../app/router';
import type { BoardItemDTO, OverviewDTO } from '../../engine/types';
import { delayedIndicator, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { num, plural } from '../../ui/format';
import { checkGroup, chip, dataTable, popover, searchField, setButtonCount, setChip, toolButton, viewTabs, type SortDir, type TableColumn } from '../../ui/table';
import { icon } from '../../ui/icons';
import { appIcon as formIcon, setAppIcon } from '../../ui/appicon';
import { noteRelease, releaseBadge } from './release';
import { bandLegend, bands, type BandItem } from '../../ui/charts/bands';
import { coverWords, currentLine, shortVersion } from './lanes';
import { aloneWords, placeText, scoreShort, scoreWords, starNote, unrankedWords, type Placed } from './stars';
import { freshText, loadOverview, onOverview, pctText, STATUS_LABEL } from './store';

type View = 'table' | 'category' | 'gallery';

const ROWS_KEY = 'formbench-board-rows';
const VIEWS: { id: View; label: string; icon: string }[] = [
  { id: 'table', label: 'Table', icon: 'list' },
  { id: 'category', label: 'By category', icon: 'overview' },
  { id: 'gallery', label: 'Gallery', icon: 'image' },
];
const STATUS_TONE: Record<string, string> = { reviewed: 'good', research: 'info', migrated: 'muted' };

const CHART_KEY = 'formbench-board-chart';
const CHART_LABEL = 'Every Form app by how much it covers of the product it is used instead of';

export function againstOf(b: BoardItemDTO): string {
  return b.rivals_only || !b.baseline ? 'Open rivals only' : b.baseline.name;
}

export function familyItems(items: BoardItemDTO[]): BandItem[] {
  return items.filter((b) => b.baseline && !b.rivals_only && b.parity !== null).map((b) => ({
    key: b.product,
    name: b.name,
    value: b.parity ?? 0,
    href: `/compare/${b.product}`,
    tone: b.rank === null || b.of === 1 ? 'alone' : b.rank > 1 ? 'trails' : 'first',
    aside: Boolean(b.unranked),
    tip: coverWords(b),
  }));
}

export function categoryOf(b: BoardItemDTO): string {
  return b.wave || 'Uncategorised';
}

export function categoryIndex(items: BoardItemDTO[]): Map<string, number> {
  const names = Array.from(new Set(items.map(categoryOf))).sort((a, b) => a.localeCompare(b));
  return new Map(names.map((n, i) => [n, Math.min(i + 1, 8)]));
}

export function appIcon(large = false, eager = false): HTMLElement {
  return formIcon('', '', large ? 40 : 24, { cls: 'fb-appicon', eager });
}

export function patchIcon(el: Element | null, b: { product: string; name: string }): void {
  setAppIcon(el, b.product, b.name);
}

export function parityBar(): HTMLElement {
  return h('span', { class: 'fb-pbar' }, h('span', { class: 'fb-pbar-num' }), h('span', { class: 'fb-pbar-track', 'aria-hidden': 'true' }, h('i', { class: 'fb-pbar-fill' }), h('i', { class: 'fb-pbar-more' })), h('small', { class: 'fb-pbar-sub' }));
}

export interface BarScore {
  pct: number | null;
  read?: number | null;
  sub?: string;
}

export function patchParityBar(el: Element | null, s: BarScore): void {
  if (!el) return;
  setText(el.querySelector('.fb-pbar-num'), pctText(s.pct));
  setText(el.querySelector('.fb-pbar-sub'), s.sub ?? '');
  const size = (part: string, n: number) => {
    const i = el.querySelector<HTMLElement>(part);
    const w = `${Math.max(0, Math.min(100, n)).toFixed(1)}%`;
    if (i && i.style.inlineSize !== w) i.style.inlineSize = w;
  };
  size('.fb-pbar-fill', s.pct ?? 0);
  size('.fb-pbar-more', Math.max(0, (s.read ?? s.pct ?? 0) - (s.pct ?? 0)));
}

function parityScore(b: BoardItemDTO): BarScore {
  return { pct: b.parity, read: b.read, sub: b.unranked === 'coverage' ? `${num(b.n)} of ${num(b.total)} rows graded` : scoreShort(b) };
}

function beyondText(b: BoardItemDTO): string {
  return b.beyond_score?.total ? pctText(b.beyond_score.pct) : 'No rows';
}

function beyondTip(b: BoardItemDTO): string {
  const s = b.beyond_score;
  if (!s?.total) return `No feature ${b.rivals_only || !b.baseline ? 'outside the shared list' : `that ${b.baseline.name} lacks`} is recorded for ${b.name} yet.`;
  return [`${b.name} has ${num(s.full)} in full and ${num(s.partial)} in part of ${plural(s.total, 'extra feature')}`, scoreWords({ ...s, read: s.pct_read }), unrankedWords(s) || aloneWords(s)].filter(Boolean).map((t) => `${t}.`).join(' ');
}

function freshLabel(b: BoardItemDTO): string {
  const d = b.freshness_days;
  return d === null ? 'No date' : d === 0 ? 'Today' : d === 1 ? '1 day' : `${d} days`;
}

function isFirst(p: Placed): boolean {
  return p.rank === 1 && (p.of ?? 0) > 1;
}

function sortValue(b: BoardItemDTO, key: string): number | string | null {
  switch (key) {
    case 'name': return b.name.toLowerCase();
    case 'baseline': return b.rivals_only ? '~' : (b.baseline?.name ?? '').toLowerCase();
    case 'parity': return b.unranked ? null : b.parity;
    case 'beyond': return b.beyond_score?.rank ? b.beyond_score.pct : null;
    case 'category': return categoryOf(b).toLowerCase();
    default: return null;
  }
}

function patchCard(card: HTMLElement, b: BoardItemDTO, cat: number): void {
  setAttr(card, 'data-cat', String(cat));
  patchIcon(card.querySelector('.fb-appicon'), b);
  const link = card.querySelector('.fb-appcell-name');
  setText(link, b.name);
  setAttr(link, 'href', `/compare/${b.product}`);
  setAttr(link, 'data-fb-prefetch', b.product);
  setText(card.querySelector('.fb-card-base'), b.rivals_only || !b.baseline ? 'Open rivals only' : `Instead of ${b.baseline.name}`);
  patchParityBar(card.querySelector('.fb-pbar'), parityScore(b));
  setAttr(card.querySelector('.fb-pbar'), 'title', coverWords(b));
  setText(card.querySelector('.fb-card-big'), pctText(b.parity));
  setChip(card.querySelector('.fb-c-rank'), b.rank ? `Rank ${placeText(b)}` : placeText(b), isFirst(b) ? 'gold' : 'muted');
  const extra = card.querySelector('.fb-c-beyond');
  setChip(extra, b.beyond_score?.total ? `Beyond ${beyondText(b)}` : 'No Beyond rows', 'muted');
  setAttr(extra, 'title', beyondTip(b));
  setChip(card.querySelector('.fb-c-status'), STATUS_LABEL[b.status] ?? b.status, STATUS_TONE[b.status] ?? 'muted');
  setChip(card.querySelector('.fb-c-cat'), categoryOf(b), 'hue');
  const fresh = card.querySelector('.fb-c-fresh');
  setChip(fresh, freshLabel(b), b.stale ? 'warn' : 'muted');
  setAttr(fresh, 'title', freshText(b.freshness_days, b.stale));
}

function kanbanCard(): HTMLElement {
  return h('article', { class: 'fb-kb-card' },
    h('div', { class: 'fb-appcell' }, appIcon(), h('a', { class: 'fb-appcell-name' })),
    parityBar(),
    h('div', { class: 'fb-card-chips' }, chip('', 'muted'), chip('', 'muted'), chip('', 'muted')));
}

function galleryCard(): HTMLElement {
  const c = h('article', { class: 'fb-gl-card' },
    h('div', { class: 'fb-gl-cover', 'aria-hidden': 'true' }, appIcon(true)),
    h('div', { class: 'fb-gl-body' },
      h('a', { class: 'fb-appcell-name' }),
      h('p', { class: 'fb-card-base' }),
      h('p', { class: 'fb-card-big' }),
      parityBar(),
      h('div', { class: 'fb-card-chips' }, chip(), chip(), chip(), chip(), chip())));
  const chips = c.querySelectorAll('.fb-card-chips .fb-chip');
  ['fb-c-rank', 'fb-c-beyond', 'fb-c-cat', 'fb-c-status', 'fb-c-fresh'].forEach((k, i) => chips[i].classList.add(k));
  return c;
}

function mountBoard(root: HTMLElement): { load: () => void } {
  let reserve = 47;
  try {
    reserve = Number(localStorage.getItem(ROWS_KEY)) || 47;
  } catch {
    reserve = 47;
  }
  const q = new URLSearchParams(location.search);
  let view: View = (VIEWS.some((v) => v.id === q.get('view')) ? q.get('view') : 'table') as View;
  let search = (q.get('q') ?? '').toLowerCase();
  const statuses = new Set<string>();
  const cats = new Set<string>();
  const flags = new Set<string>();
  let items: BoardItemDTO[] = [];
  let catIdx = new Map<string, number>();
  const catOf = (b: BoardItemDTO) => catIdx.get(categoryOf(b)) ?? 8;

  const columns: TableColumn<BoardItemDTO>[] = [
    { key: 'name', label: 'Form app', width: '11.5rem', rowHead: true, hideable: false, sort: (b) => sortValue(b, 'name'), first: 'asc',
      create: () => h('span', { class: 'fb-appcell' }, appIcon(), h('a', { class: 'fb-appcell-name' })),
      update: (td, b) => {
        patchIcon(td.querySelector('.fb-appicon'), b);
        const a = td.querySelector('a');
        setText(a, b.name);
        setAttr(a, 'href', `/compare/${b.product}`);
        setAttr(a, 'data-fb-prefetch', b.product);
      } },
    { key: 'baseline', label: 'Used instead of', sort: (b) => sortValue(b, 'baseline'), first: 'asc',
      create: () => h('span', { class: 'fb-bd-base' }),
      update: (td, b) => {
        const s = td.firstElementChild;
        setText(s, againstOf(b));
        setAttr(s, 'title', againstOf(b));
        setAttr(s, 'class', b.rivals_only || !b.baseline ? 'fb-bd-base fb-muted' : 'fb-bd-base');
      } },
    { key: 'parity', label: 'Parity against it', width: '11.75rem', sort: (b) => sortValue(b, 'parity'), first: 'desc', hideable: false,
      create: () => {
        const bar = parityBar();
        bar.querySelector('.fb-pbar-track')?.appendChild(h('i', { class: 'fb-pbar-tick' }));
        return bar;
      },
      update: (td, b) => {
        patchParityBar(td.firstElementChild, parityScore(b));
        const tick = td.querySelector<HTMLElement>('.fb-pbar-tick');
        const at = b.best_rival?.parity ?? null;
        show(tick, at !== null);
        if (tick && at !== null) tick.style.insetInlineStart = `${at}%`;
        setAttr(td, 'title', coverWords(b));
      } },
    { key: 'rank', label: 'Parity rank', width: '6.25rem', sort: (b) => b.rank, first: 'asc',
      create: () => h('span', { class: 'fb-bd-rank' }),
      update: (td, b) => {
        setText(td.firstElementChild, placeText(b));
        setAttr(td.firstElementChild, 'data-first', isFirst(b) ? '' : null);
        setAttr(td, 'title', unrankedWords(b) || (aloneWords(b) || 'Its place among the open rivals that are ranked'));
      } },
    { key: 'beyond', label: 'Beyond', width: '7rem', sort: (b) => sortValue(b, 'beyond'), first: 'desc',
      create: () => h('span', { class: 'fb-bd-beyond' }, h('span'), h('small')),
      update: (td, b) => {
        const s = b.beyond_score;
        const box = td.firstElementChild;
        setText(box?.firstElementChild, beyondText(b));
        setText(box?.lastElementChild, s?.total ? placeText(s) : '');
        setAttr(box, 'class', s?.total ? 'fb-bd-beyond' : 'fb-bd-beyond fb-muted');
        setAttr(td, 'title', beyondTip(b));
      } },
    { key: 'missing', label: 'Gaps', width: '10.5rem', sort: (b) => b.missing ?? null, first: 'desc',
      create: () => h('span'),
      update: (td, b) => {
        const g = b.grades;
        const bits = [g?.none ? `${num(g.none)} missing` : '', g?.partial ? `${num(g.partial)} in part` : ''].filter(Boolean);
        setText(td.firstElementChild, bits.join(', ') || 'None');
      } },
    { key: 'graded', label: 'Version graded', width: '10rem', sort: (b) => (b.graded?.behind ? 0 : b.graded?.behind === false ? 1 : 2), first: 'asc',
      create: () => h('span', { class: 'fb-bd-ver' }, h('span'), h('small')),
      update: (td, b) => {
        const at = shortVersion(b.graded?.graded ?? '') || b.graded?.graded || 'None';
        const now = shortVersion(b.graded?.current ?? '') || b.graded?.current || '';
        setText(td.querySelector('span span'), at);
        const note = td.querySelector('small');
        setText(note, b.graded?.behind ? `now ${now}` : b.graded?.behind === false ? 'newest known' : '');
        setAttr(note, 'data-warn', b.graded?.behind ? '' : null);
        setAttr(td, 'title', currentLine(b.name, b.graded).text);
      } },
    { key: 'rival', label: 'Closest open rival', width: '12rem', hidden: true, sort: (b) => b.best_rival?.parity ?? null, first: 'desc',
      create: () => h('span'), update: (td, b) => setText(td.firstElementChild, b.best_rival ? `${b.best_rival.name}, ${pctText(b.best_rival.parity)}` : 'None') },
    { key: 'reference', label: 'Reference', width: '6.5rem', hidden: true, numeric: true, sort: (b) => b.reference, first: 'desc',
      create: () => h('span'), update: (td, b) => setText(td.firstElementChild, b.reference === null ? '' : pctText(b.reference)) },
    { key: 'starred', label: 'With an asterisk', width: '7rem', numeric: true, hidden: true, sort: (b) => b.starred ?? null, first: 'desc',
      create: () => h('span'), update: (td, b) => setText(td.firstElementChild, `${num(b.starred ?? 0)} of ${num(b.n ?? 0)}`) },
    { key: 'untested', label: 'Untested', width: '6rem', numeric: true, hidden: true, sort: (b) => b.untested, first: 'desc',
      create: () => h('span'),
      update: (td, b) => {
        setText(td.firstElementChild, num(b.untested));
        setAttr(td.firstElementChild, 'class', b.untested > 0 ? 'fb-warn' : 'fb-muted');
      } },
    { key: 'freshness', label: 'Graded', width: '6.5rem', hidden: true, sort: (b) => b.freshness_days, first: 'asc',
      create: () => h('span'),
      update: (td, b) => {
        setText(td.firstElementChild, b.freshness_days === null ? 'No date' : b.freshness_days === 0 ? 'Today' : `${b.freshness_days === 1 ? '1 day' : `${b.freshness_days} days`} ago`);
        setAttr(td.firstElementChild, 'class', b.stale ? 'fb-warn' : 'fb-muted');
        setAttr(td, 'title', freshText(b.freshness_days, b.stale));
      } },
    { key: 'status', label: 'Status', width: '6.5rem', hidden: true, sort: (b) => b.status, first: 'asc',
      create: () => chip(), update: (td, b) => setChip(td.firstElementChild, STATUS_LABEL[b.status] ?? b.status, STATUS_TONE[b.status] ?? 'muted') },
    { key: 'category', label: 'Category', width: '10rem', hidden: true, sort: (b) => sortValue(b, 'category'), first: 'asc',
      create: () => chip(), update: (td, b) => setChip(td.firstElementChild, categoryOf(b), 'hue') },
  ];

  let sortKey = 'parity';
  let sortDir: SortDir = 'desc';
  const qs = q.get('sort');
  const qcol = columns.find((c) => c.key === qs);
  if (qcol) {
    sortKey = qcol.key;
    sortDir = q.get('dir') === 'asc' ? 'asc' : q.get('dir') === 'desc' ? 'desc' : qcol.first ?? 'asc';
  }

  const table = dataTable<BoardItemDTO>({
    id: 'board-3',
    label: 'Every Form app',
    columns,
    key: (b) => b.product,
    sortKey,
    sortDir,
    reserveRows: reserve,
    empty: 'No Form app matches the filter.',
    rowAttrs: (tr, b) => {
      setAttr(tr, 'data-cat', String(catOf(b)));
      setAttr(tr, 'data-product-row', b.product);
    },
    onSort: (key, dir) => {
      setQuery({ sort: key, dir });
      arrangeCards();
    },
  });

  const summary = h('span', { text: '\u00a0' });
  const head = h('header', { class: 'fb-dbhead' },
    h('h1', { class: 'fb-dbhead-title', text: 'Parity board' }),
    h('p', { class: 'fb-dbhead-lede', text: 'Two grades for every Form app, each with its own rank among the open rivals. Parity is how much it covers of the paid product. Beyond is how much it has of what that product lacks.' }),
    h('div', { class: 'fb-dbhead-meta' }, releaseBadge(), summary));

  const filterBtn = toolButton('filter', 'Filter');
  const filterBody = h('div', { class: 'fb-pop-stack' });
  const filterAnchor = popover(filterBtn, filterBody, 'Filter');
  const refilter = () => {
    setButtonCount(filterBtn, statuses.size + cats.size + flags.size);
    applyFilter();
  };
  const buildFilter = () => {
    const catNames = Array.from(catIdx.keys());
    const statusNames = Array.from(new Set(items.map((b) => b.status))).sort();
    const sig = `${catNames.join('|')}#${statusNames.join('|')}`;
    if (filterBody.dataset.sig === sig) return;
    filterBody.dataset.sig = sig;
    filterBody.replaceChildren(
      checkGroup('Status', statusNames.map((s) => ({ value: s, label: STATUS_LABEL[s] ?? s })), statuses, refilter),
      checkGroup('Category', catNames.map((c) => ({ value: c, label: c })), cats, refilter),
      checkGroup('Only', [{ value: 'old', label: 'Graded at an older version' }, { value: 'stale', label: 'Graded over 30 days ago' }, { value: 'untested', label: 'With untested rows' }, { value: 'lead', label: 'First among open rivals' }, { value: 'trail', label: 'Behind an open rival' }, { value: 'thin', label: 'Not ranked' }], flags, refilter));
  };
  const searchBox = searchField('Search', (s) => {
    search = s;
    setQuery({ q: s || null });
    applyFilter();
  }, search);

  const tabs = viewTabs(VIEWS, view, (id) => {
    view = id as View;
    setQuery({ view: view === 'table' ? null : view });
    showView();
  }, 'Board views');
  const toolbar = h('div', { class: 'fb-dbbar' }, tabs.el,
    h('div', { class: 'fb-tools' }, filterAnchor, table.sortMenu(), searchBox.el, table.columnPicker(),
      h('a', { class: 'fb-tb-btn fb-tb-primary', href: '/dashboard' }, icon('chart', 's'), h('span', { text: 'Dashboard' }))));

  const kanban = h('div', { class: 'fb-kb', hidden: true });
  const gallery = h('div', { class: 'fb-gl', hidden: true });
  const wait = h('div', { class: 'fb-wait', role: 'status', hidden: true }, h('span', { class: 'fb-wait-bar', 'aria-hidden': 'true' }), h('span', { text: 'Loading the board' }));
  const failed = h('p', { class: 'fb-fail', hidden: true, text: 'The board could not be loaded. It will try again when the engine answers.' });
  const stage = h('div', { class: 'fb-db-stage' }, table.el, kanban, gallery, wait, failed);
  const wide = matchMedia('(min-width: 1540px)').matches;
  let tall = wide ? 440 : 720;
  try {
    tall = Number(localStorage.getItem(`${CHART_KEY}-${wide ? 'wide' : innerWidth}`)) || tall;
  } catch {
    tall = wide ? 440 : 720;
  }
  const chartHost = h('div', { class: 'fb-bd-chart', style: `min-block-size: ${tall}px` });
  const chartNote = h('p', { class: 'fb-bd-note', text: '\u00a0' });
  const chart = bands(chartHost, { items: [], label: CHART_LABEL, unit: 'apps' });
  const family = h('section', { class: 'fb-bd-family', 'aria-labelledby': 'fb-bd-family' }, h('h2', { class: 'fb-bd-h', id: 'fb-bd-family', text: 'How much each app covers of the product it is used instead of' }), bandLegend(), chartHost, chartNote);
  root.appendChild(h('div', { class: 'page page-wide fb-db' }, head, family, h('section', { class: 'fb-db-section', 'aria-label': 'Every Form app' }, toolbar, stage, starNote('* How many of an app\'s grades have fewer than three separate sources. They count half until there are three; the second number is the score once they all have three.'))));

  const match = (b: BoardItemDTO) => {
    if (statuses.size && !statuses.has(b.status)) return false;
    if (cats.size && !cats.has(categoryOf(b))) return false;
    if (flags.has('stale') && !b.stale) return false;
    if (flags.has('old') && !b.graded?.behind) return false;
    if (flags.has('trail') && (b.rank === null || b.rank === 1)) return false;
    if (flags.has('untested') && b.untested === 0) return false;
    if (flags.has('lead') && !isFirst(b)) return false;
    if (flags.has('thin') && !b.unranked) return false;
    if (!search) return true;
    return `${b.name} ${b.product} ${b.baseline?.name ?? ''} ${categoryOf(b)} ${b.status}`.toLowerCase().includes(search);
  };

  function showView(): void {
    show(table.el, view === 'table');
    show(kanban, view === 'category');
    show(gallery, view === 'gallery');
  }

  function arrangeCards(): void {
    const order = table.ordered();
    const groups = Array.from(catIdx.keys()).map((name) => ({ name, items: order.filter((b) => categoryOf(b) === name) }));
    keyed(kanban, groups, {
      key: (g) => g.name,
      create: (g) => h('section', { class: 'fb-kb-col', 'data-cat': String(catIdx.get(g.name) ?? 8) },
        h('header', { class: 'fb-kb-head' }, h('span', { class: 'fb-chip', 'data-tone': 'hue' }, h('i', { class: 'fb-kb-dot', 'aria-hidden': 'true' }), g.name), h('span', { class: 'fb-kb-count' })),
        h('div', { class: 'fb-kb-list' })),
      update: (el, g) => setAttr(el, 'data-cat', String(catIdx.get(g.name) ?? 8)),
    });
    for (const col of Array.from(kanban.children) as HTMLElement[]) {
      const g = groups.find((x) => x.name === col.dataset.key);
      if (!g) continue;
      keyed(col.querySelector<HTMLElement>('.fb-kb-list')!, g.items, {
        key: (b) => b.product,
        create: (b) => {
          const c = kanbanCard();
          const chips = c.querySelectorAll('.fb-card-chips .fb-chip');
          chips[0].classList.add('fb-c-rank');
          chips[1].classList.add('fb-c-beyond');
          chips[2].classList.add('fb-c-status');
          patchCard(c, b, catOf(b));
          return c;
        },
        update: (el, b) => patchCard(el, b, catOf(b)),
      });
    }
    keyed(gallery, order, {
      key: (b) => b.product,
      create: (b) => {
        const c = galleryCard();
        patchCard(c, b, catOf(b));
        return c;
      },
      update: (el, b) => patchCard(el, b, catOf(b)),
    });
    applyCardFilter();
  }

  function applyCardFilter(): void {
    const byId = new Map(items.map((b) => [b.product, b]));
    for (const col of Array.from(kanban.children) as HTMLElement[]) {
      let n = 0;
      for (const card of Array.from(col.querySelectorAll<HTMLElement>('.fb-kb-card'))) {
        const b = byId.get(card.dataset.key ?? '');
        const on = Boolean(b && match(b));
        if (on) n += 1;
        show(card, on);
      }
      setText(col.querySelector('.fb-kb-count'), n);
    }
    for (const card of Array.from(gallery.children) as HTMLElement[]) {
      const b = byId.get(card.dataset.key ?? '');
      show(card, Boolean(b && match(b)));
    }
  }

  function applyFilter(): void {
    const on = Boolean(statuses.size || cats.size || flags.size || search);
    table.setFilter(on ? match : null);
    chart.update({ items: familyItems(items), label: CHART_LABEL, unit: 'apps', faded: on ? new Set(items.filter((b) => !match(b)).map((b) => b.product)) : undefined });
    applyCardFilter();
  }

  function apply(o: OverviewDTO): void {
    items = o.board;
    catIdx = categoryIndex(items);
    const old = items.filter((b) => b.graded?.behind).length;
    const rows = items.reduce((n, b) => n + b.rows, 0);
    const alone = items.filter((b) => b.rivals_only || !b.baseline).length;
    setText(summary, `${plural(items.length, 'Form app')}, ${plural(rows, 'row')}${old ? `, ${num(old)} graded at an older version than the one out now` : ''}`);
    setText(chartNote, `100% is the product itself, by definition: the rows are its own features.${alone ? ` ${num(alone)} more apps have no single product to replace and are only in the table.` : ''}`);
    buildFilter();
    table.setRows(items);
    arrangeCards();
    applyFilter();
    try {
      localStorage.setItem(ROWS_KEY, String(items.length));
      const got = (chartHost.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0;
      if (got) {
        localStorage.setItem(`${CHART_KEY}-${wide ? 'wide' : innerWidth}`, String(got));
        if (got >= tall) chartHost.style.minBlockSize = '';
      }
    } catch {
      return;
    }
  }

  showView();
  onOverview(apply);
  let first = true;
  return {
    load() {
      const done = first ? delayedIndicator(() => show(wait, true), () => show(wait, false)) : () => undefined;
      first = false;
      loadOverview()
        .then((o) => {
          show(failed, false);
          noteRelease(o.release);
          apply(o);
        })
        .catch(() => show(failed, items.length === 0))
        .finally(done);
    },
  };
}

export function registerBoard(): void {
  let board: { load: () => void } | null = null;
  registerView({
    id: 'board',
    path: '/board',
    nav: 'board',
    title: () => 'Parity board',
    mount: (root) => {
      board = mountBoard(root);
    },
    enter: () => board?.load(),
  });
}
