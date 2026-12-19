import { registerView } from '../../app/registry';
import { withBase } from '../../app/base';
import { products } from '../../engine/catalog';
import type { BoardItemDTO, ComparisonDTO, OverviewDTO, ProductDTO } from '../../engine/types';
import { h, keyed, setAttr, setText, show, toggle } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { num, plural } from '../../ui/format';
import { cmd } from '../../engine/client';
import { ALL, GRADE_LABEL, loadOverview, onComparison, onOverview, pctText } from '../parity/store';
import { cumulativeDays, median, merge, mostUntested, summarize, versionOf, type AppTested, type Gap, type LaneFresh, type Probe, type Series, type Summary } from './data';
import { forgetAnalytics, loadAnalytics } from '../../engine/analytics';
import type { Analytics } from '../../engine/analytics-types';
import { kpiCard, type KpiCard, type KpiDelta } from '../../ui/dashkit';

type Overview = OverviewDTO & {
  behind?: { product: string; rival: string }[];
  lowest?: { product: string; pct: number | null; baseline: string } | null;
};

const RECENT = 10;
const NEED = 3;
const GAPS = 8;
const FAMILY = 47;
const BINS = 10;
const PARALLEL = 2;
const PARTIAL_MS = 1500;
const CACHE_KEY = 'formbench-home-snapshot';

interface Snapshot {
  version: string;
  read: number;
  of: number;
  src: Series;
  changes: Series;
  lanes: Series;
  recent: AppTested[];
  stale: LaneFresh[];
  probes: Probe[];
  gaps: Gap[];
  gapCount: number;
  sourceCount?: number;
}

function cachedSnapshot(): Snapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const s = raw ? (JSON.parse(raw) as Snapshot) : null;
    return s && typeof s.version === 'string' && Array.isArray(s.gaps) && Array.isArray(s.recent) && s.src?.points ? s : null;
  } catch {
    return null;
  }
}

const day = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const full = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

function dayText(date: string | null, long = false): string {
  if (!date) return '';
  const t = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(t) ? '' : (long ? full : day).format(t);
}

function greeting(): string {
  const hr = new Date().getHours();
  return hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
}

function ageText(days: number | null): string {
  if (days === null) return 'No test date';
  return days === 0 ? 'Today' : days === 1 ? '1 day' : `${num(days)} days`;
}

function appName(name: string): HTMLElement {
  const el = h('b', { class: 'hm-name' });
  paintName(el, name);
  return el;
}

function paintName(el: HTMLElement, name: string): void {
  if (el.dataset.name === name) return;
  el.dataset.name = name;
  const cut = /^form/i.test(name) && name.length > 4 ? 4 : 0;
  el.replaceChildren(name.slice(0, cut), h('span', { class: 'hm-name-tail', text: name.slice(cut) }));
}

function appIcon(id: string, size: number): HTMLElement {
  const img = h('img', { src: withBase(`/app-icons/${id}.png`), width: size, height: size, alt: '', decoding: 'async', loading: 'lazy', draggable: 'false' });
  const tile = h('span', { class: 'hm-ic', 'data-app': id, 'aria-hidden': 'true' }, img);
  img.addEventListener('error', () => tile.classList.add('is-bare'), { once: true });
  return tile;
}

function setIcon(tile: HTMLElement | null, id: string): void {
  if (!tile || tile.dataset.app === id) return;
  tile.dataset.app = id;
  tile.classList.remove('is-bare');
  const img = tile.querySelector('img');
  if (img) img.src = withBase(`/app-icons/${id}.png`);
}

function kpi(host: HTMLElement, label: string, caption: string, describe: string): KpiCard {
  const card = kpiCard(host, { label, value: '\u00a0', caption, delta: null, spark: [] });
  setAttr(card.el, 'data-state', 'loading');
  setAttr(card.spark, 'role', 'img');
  setAttr(card.spark, 'aria-label', describe);
  return card;
}

function paintKpi(k: KpiCard, value: string, caption: string, delta: KpiDelta | null, series: number[]): void {
  setAttr(k.el, 'data-state', 'ready');
  k.update({ value, caption, delta, spark: series.length === 1 ? [0, series[0]] : series });
}

function seriesDelta(s: Series): KpiDelta | null {
  if (!s.last) return null;
  if (s.delta === null) return { value: s.added, suffix: `on ${dayText(s.last)}` };
  return { value: s.delta >= 10 ? Math.round(s.delta) : s.delta, suffix: `% vs ${dayText(s.prev)}` };
}

function row(href: string, id: string, prefetch: boolean): HTMLElement {
  return h('a', { class: 'hm-row', href, 'data-fb-prefetch': prefetch ? id : null },
    appIcon(id, 28),
    h('span', { class: 'hm-row-main' }, appName(''), h('small', { class: 'hm-row-meta' })),
    h('span', { class: 'hm-row-end' }));
}

function fillRow(el: HTMLElement, id: string, name: string, meta: string, end: string, warn = false): void {
  setAttr(el, 'data-app', id);
  setIcon(el.querySelector<HTMLElement>('.hm-ic'), id);
  paintName(el.querySelector<HTMLElement>('.hm-name')!, name);
  setText(el.querySelector('.hm-row-meta'), meta);
  const e = el.querySelector('.hm-row-end');
  setText(e, end);
  toggle(e, 'is-warn', warn);
}

function skeletonRow(): HTMLElement {
  return h('div', { class: 'hm-row is-skel', 'aria-hidden': 'true' },
    h('span', { class: 'hm-ic hm-skel' }),
    h('span', { class: 'hm-row-main' }, h('i', { class: 'hm-skel hm-skel-line' }), h('i', { class: 'hm-skel hm-skel-line is-short' })),
    h('span', { class: 'hm-row-end' }));
}

type Slot<T> = { skel: true; key: string } | { skel: false; key: string; item: T };

function slots<T>(items: T[] | null, count: number, key: (i: T) => string): Slot<T>[] {
  if (items === null) return Array.from({ length: count }, (_, i) => ({ skel: true as const, key: `skel-${i}` }));
  return items.map((item) => ({ skel: false as const, key: key(item), item }));
}

function list<T>(container: HTMLElement, empty: HTMLElement, items: T[] | null, count: number, opt: { key: (i: T) => string; href: (i: T) => string; id: (i: T) => string; prefetch: boolean; fill: (el: HTMLElement, i: T) => void }): void {
  keyed<Slot<T>>(container, slots(items, count, opt.key), {
    key: (s) => s.key,
    create: (s) => {
      if (s.skel) return skeletonRow();
      const el = row(opt.href(s.item), opt.id(s.item), opt.prefetch);
      opt.fill(el, s.item);
      return el;
    },
    update: (el, s) => {
      if (s.skel) return;
      setAttr(el, 'href', withBase(opt.href(s.item)));
      opt.fill(el, s.item);
    },
  });
  show(empty, items !== null && items.length === 0);
}

function mountHome(root: HTMLElement): { enter: () => void } {
  const greet = h('h1', { class: 'page-title hm-greet', text: greeting() });
  const head = h('header', { class: 'page-head hm-head' },
    greet,
    h('p', { class: 'lede', text: 'Every Form app, graded row by row against the paid product it replaces and the open rivals in its lane.' }));

  const meta = h('span', { class: 'hm-hero-meta', text: '\u00a0' });
  const method = h('span', { class: 'hm-chip', text: 'Methodology' });
  const released = h('span', { class: 'hm-chip hm-chip-quiet', text: '\u00a0' });
  const medianValue = h('b', { class: 'hm-hero-big hm-skel', text: '\u00a0' });
  const medianNote = h('small', { class: 'hm-hero-note', text: 'Median parity across the family' });
  const bars = Array.from({ length: BINS }, () => h('i', { class: 'hm-bin' }));
  const hist = h('div', { class: 'hm-hist', role: 'img', 'aria-label': 'How the Form apps spread across parity, in tens of percent' }, ...bars);
  const histAxis = h('div', { class: 'hm-hist-axis', 'aria-hidden': 'true' }, h('span', { text: '0%' }), h('span', { text: '50%' }), h('span', { text: '100%' }));
  const hero = h('section', { class: 'hm-hero', 'aria-label': 'The Form family measured' },
    h('div', { class: 'hm-hero-main' },
      h('div', { class: 'hm-hero-top' }, h('h2', { class: 'hm-hero-title', text: 'The Form family measured' }), meta),
      h('p', { class: 'hm-hero-lede', text: 'Each comparison grades the Form app, the product it replaces and its open rivals on the same rows, with the evidence and the sources for every cell.' }),
      h('div', { class: 'hm-hero-figs' },
        h('div', { class: 'hm-hero-fig' }, medianValue, medianNote),
        h('div', { class: 'hm-hero-fig hm-hero-spread' }, hist, histAxis)),
      h('div', { class: 'hm-chips' }, method, released)),
    h('div', { class: 'hm-hero-acts' },
      h('a', { class: 'hm-act hm-act-primary', href: '/board' }, icon('chart', 's'), h('span', { text: 'Open the board' })),
      h('a', { class: 'hm-act', href: '/test' }, icon('test', 's'), h('span', { text: 'Start a guided test' })),
      h('a', { class: 'hm-act-link', href: '/about' }, h('span', { text: 'Read how scoring works' }), icon('link', 's'))));

  const kpis = h('section', { class: 'hm-kpis', 'aria-label': 'Key figures' });
  const kSources = kpi(kpis, 'Sources read', 'Sum of sources', 'Sources read over time, cumulative by the date each was read');
  const kChanges = kpi(kpis, 'Grade changes', 'Sum of row history', 'Grade changes over time, cumulative by row history date');
  const kLanes = kpi(kpis, 'Lanes tested', 'Sum of tested lanes', 'Lanes tested over time, cumulative by test date');
  const kParity = kpi(kpis, 'Median parity', 'Every app, highest to lowest', 'Parity of every Form app, highest to lowest');

  const strip = h('div', { class: 'hm-strip' });
  const stripNote = h('small', { class: 'hm-section-note', text: '\u00a0' });
  const family = h('section', { class: 'hm-section', 'aria-labelledby': 'hm-family-title' },
    h('div', { class: 'section-head' },
      h('h2', { class: 'section-title', id: 'hm-family-title' }, 'The family ', stripNote),
      h('a', { class: 'btn btn-small', href: '/board', text: 'Open the board' })),
    strip);

  const recent = h('div', { class: 'hm-list', style: `--hm-rows: ${RECENT}` });
  const recentEmpty = h('p', { class: 'hm-empty', hidden: true, text: 'No lane has a test date yet.' });
  const stale = h('div', { class: 'hm-list', style: `--hm-rows: ${NEED}` });
  const staleEmpty = h('p', { class: 'hm-empty', hidden: true, text: 'Every lane has a test date.' });
  const untested = h('div', { class: 'hm-list', style: `--hm-rows: ${NEED}` });
  const untestedEmpty = h('p', { class: 'hm-empty', hidden: true, text: 'Every cell is graded.' });
  const probe = h('div', { class: 'hm-list', style: `--hm-rows: ${NEED}` });
  const probeEmpty = h('p', { class: 'hm-empty', hidden: true, text: 'No row carries a probe yet.' });
  const group = (title: string, body: HTMLElement, empty: HTMLElement) => h('div', { class: 'hm-group' }, h('h3', { class: 'hm-group-title', text: title }), h('div', { class: 'hm-list-wrap' }, body, empty));
  const tests = h('div', { class: 'hm-pair' },
    h('section', { class: 'hm-card', 'aria-labelledby': 'hm-recent-title' },
      h('div', { class: 'hm-card-head' }, h('h2', { class: 'hm-card-title', id: 'hm-recent-title', text: 'Recently tested' }), h('a', { class: 'hm-more', href: '/board?sort=freshness&dir=asc', text: 'By date' })),
      h('div', { class: 'hm-list-wrap' }, recent, recentEmpty)),
    h('section', { class: 'hm-card', 'aria-labelledby': 'hm-need-title' },
      h('div', { class: 'hm-card-head' }, h('h2', { class: 'hm-card-title', id: 'hm-need-title', text: 'Needs a test' }), h('a', { class: 'hm-more', href: '/stage', text: 'Open the stage' })),
      group('Stalest lanes', stale, staleEmpty),
      group('Most untested cells', untested, untestedEmpty),
      group('Ready to probe on the stage', probe, probeEmpty)));

  const gapBody = h('div', { class: 'hm-gaps', style: `--hm-rows: ${GAPS}` });
  const gapEmpty = h('p', { class: 'hm-empty', hidden: true, text: 'No Form app trails a rival on any parity row.' });
  const gapNote = h('small', { class: 'hm-section-note', text: '\u00a0' });
  const gapSection = h('section', { class: 'hm-card hm-gap-card', 'aria-labelledby': 'hm-gap-title' },
    h('div', { class: 'hm-card-head' },
      h('h2', { class: 'hm-card-title', id: 'hm-gap-title' }, 'Biggest gaps ', gapNote),
      h('a', { class: 'hm-more', href: '/board?sort=rank&dir=desc', text: 'Ranks on the board' })),
    h('div', { class: 'hm-gap-cols', 'aria-hidden': 'true' }, h('span', { text: 'Form app and row' }), h('span', { text: 'Form app' }), h('span', { text: 'Best rival' })),
    h('div', { class: 'hm-list-wrap' }, gapBody, gapEmpty));

  const failed = h('p', { class: 'fb-fail', hidden: true, text: 'The overview could not be loaded. It will try again when the engine answers.' });
  root.appendChild(h('div', { class: 'page page-wide hm' }, head, hero, failed, kpis, family, tests, gapSection));

  let overview: Overview | null = null;
  let catalog = new Map<string, ProductDTO>();
  const names = new Map<string, string>();
  const loaded = new Map<string, Summary>();
  let pending = new Set<string>();
  let finished = false;
  let snap: Snapshot | null = null;
  let figures: Analytics | null = null;

  function paintStrip(board: BoardItemDTO[] | null): void {
    const items = board ?? Array.from({ length: FAMILY }, (_, i) => ({ product: `skel-${i}` }) as BoardItemDTO);
    keyed<BoardItemDTO>(strip, items, {
      key: (b) => b.product,
      create: (b) => {
        if (!board) return h('span', { class: 'hm-tile is-skel', 'aria-hidden': 'true' }, h('span', { class: 'hm-ic hm-skel' }), h('i', { class: 'hm-skel hm-skel-line' }), h('i', { class: 'hm-skel hm-skel-line is-short' }));
        const el = h('a', { class: 'hm-tile', href: `/compare/${b.product}`, 'data-fb-prefetch': b.product, 'data-app': b.product },
          appIcon(b.product, 40),
          appName(b.name),
          h('span', { class: 'hm-tile-foot' }, h('span', { class: 'hm-tile-score' }), h('small', { class: 'hm-tile-ver' })),
          h('span', { class: 'hm-tile-bar', 'aria-hidden': 'true' }, h('i')));
        fillTile(el, b);
        return el;
      },
      update: (el, b) => {
        if (board) fillTile(el, b);
      },
    });
  }

  function fillTile(el: HTMLElement, b: BoardItemDTO): void {
    paintName(el.querySelector<HTMLElement>('.hm-name')!, b.name);
    setText(el.querySelector('.hm-tile-score'), pctText(b.parity));
    setText(el.querySelector('.hm-tile-ver'), versionOf(catalog.get(b.product)));
    const against = b.rivals_only ? 'its rivals' : b.baseline?.name ?? 'its rivals';
    setAttr(el, 'title', `${b.name}: ${pctText(b.parity)} parity against ${against}${b.rank !== null && b.of !== null ? `, rank ${b.rank} of ${b.of}` : ''}`);
    const bar = el.querySelector<HTMLElement>('.hm-tile-bar i');
    const w = `${Math.max(0, Math.min(100, b.parity ?? 0)).toFixed(1)}%`;
    if (bar && bar.style.inlineSize !== w) bar.style.inlineSize = w;
  }

  function paintOverview(o: Overview): void {
    overview = o;
    for (const b of o.board) names.set(b.product, b.name);
    const r = o.release;
    const parities = o.board.map((b) => b.parity).filter((p): p is number => p !== null);
    const med = median(parities);
    const sourceCount = figures ? figures.totals.sources : snap && snap.read >= snap.of ? snap.sourceCount ?? snap.src.total : null;
    setText(meta, [`Release ${r.version}`, plural(o.board.length, 'app'), plural(r.counts.rows, 'row'), sourceCount === null ? 'Counting sources' : plural(sourceCount, 'source')].join(' \u00b7 '));
    setText(method, `Methodology ${r.methodology_version}`);
    setText(released, `Released ${dayText(r.released, true)}`);
    toggle(medianValue, 'hm-skel', false);
    setText(medianValue, pctText(med));
    setText(medianNote, `Median parity across ${plural(parities.length, 'app')}`);
    const counts = new Array<number>(BINS).fill(0);
    for (const p of parities) counts[Math.min(BINS - 1, Math.floor(p / (100 / BINS)))] += 1;
    const top = Math.max(1, ...counts);
    bars.forEach((bar, i) => {
      const scale = `scaleY(${Math.max(0.04, counts[i] / top).toFixed(3)})`;
      if (bar.style.transform !== scale) bar.style.transform = scale;
      setAttr(bar, 'title', `${i * 10}% to ${i === BINS - 1 ? 100 : i * 10 + 9.9}%: ${plural(counts[i], 'app')}`);
    });
    setText(stripNote, `${plural(o.board.length, 'app')}, each with its parity`);
    paintStrip(o.board);
    const sortedDesc = parities.slice().sort((a, b) => b - a);
    const behind = o.behind?.length ?? 0;
    const lowest = o.lowest ? `lowest ${names.get(o.lowest.product) ?? o.lowest.product} ${pctText(o.lowest.pct)}` : '';
    paintKpi(kParity, pctText(med), [behind ? `${behind} trail a rival` : 'Ahead of every rival', lowest].filter(Boolean).join(', '), null, sortedDesc);
    list<BoardItemDTO>(untested, untestedEmpty, mostUntested(o.board, NEED), NEED, {
      key: (b) => b.product,
      href: (b) => `/compare/${b.product}`,
      id: (b) => b.product,
      prefetch: true,
      fill: (el, b) => fillRow(el, b.product, b.name, b.rivals_only ? 'Against its rivals' : `Against ${b.baseline?.name ?? 'its rivals'}`, plural(b.untested, 'cell'), true),
    });
  }

  function derive(): Snapshot {
    const m = merge(Array.from(loaded.values()), { recent: RECENT, need: NEED, gaps: GAPS });
    return {
      version: overview?.release.version ?? '',
      read: loaded.size,
      of: overview?.board.length ?? FAMILY,
      src: m.sources,
      changes: m.history,
      lanes: m.tested,
      recent: m.recent,
      stale: m.stale,
      probes: m.probes,
      gaps: m.gaps,
      gapCount: m.gapCount,
      sourceCount: m.sourceCount,
    };
  }

  let paintedAt = 0;
  let partialTimer = 0;

  function paintComparisons(): void {
    if (!finished) {
      if (snap && snap.read >= snap.of && snap.version === overview?.release.version) return;
      const wait = PARTIAL_MS - (Date.now() - paintedAt);
      if (wait > 0) {
        window.clearTimeout(partialTimer);
        partialTimer = window.setTimeout(paintComparisons, wait);
        return;
      }
    }
    window.clearTimeout(partialTimer);
    paintedAt = Date.now();
    snap = derive();
    paintSnapshot(snap);
    if (finished) {
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(snap));
      } catch {
        return;
      }
    }
  }

  function paintFigures(a: Analytics): void {
    figures = a;
    const src = cumulativeDays(a.series.sources_read);
    const changes = cumulativeDays(a.series.grade_changes);
    const lanes = cumulativeDays(a.series.lanes_tested);
    paintKpi(kSources, num(src.total), `Sum of sources, last read ${dayText(src.last) || 'never'}`, seriesDelta(src), src.points.map((p) => p.value));
    paintKpi(kChanges, num(changes.total), `Sum of grade changes, last on ${dayText(changes.last) || 'no date'}`, seriesDelta(changes), changes.points.map((p) => p.value));
    paintKpi(kLanes, num(lanes.total), `Sum of tested lanes in ${plural(a.totals.comparisons, 'comparison')}`, seriesDelta(lanes), lanes.points.map((p) => p.value));
    if (overview) paintOverview(overview);
  }

  function paintSnapshot(s: Snapshot): void {
    const partial = s.read < s.of ? `Read ${s.read} of ${s.of} comparisons` : '';
    if (!figures) {
      paintKpi(kSources, num(s.src.total), partial || `Sum of sources, last read ${dayText(s.src.last) || 'never'}`, seriesDelta(s.src), s.src.points.map((p) => p.value));
      paintKpi(kChanges, num(s.changes.total), partial || `Sum of row history, last on ${dayText(s.changes.last) || 'no date'}`, seriesDelta(s.changes), s.changes.points.map((p) => p.value));
      paintKpi(kLanes, num(s.lanes.total), partial || `Sum of tested lanes in ${plural(s.read, 'comparison')}`, seriesDelta(s.lanes), s.lanes.points.map((p) => p.value));
    }
    if (overview) paintOverview(overview);

    list<AppTested>(recent, recentEmpty, s.recent, RECENT, {
      key: (a) => a.product,
      href: (a) => `/compare/${a.product}`,
      id: (a) => a.product,
      prefetch: true,
      fill: (el, a) => fillRow(el, a.product, a.app, `${plural(a.lanes, 'lane')} tested${a.version ? `, Form app ${a.version}` : ''}`, dayText(a.date)),
    });
    list<LaneFresh>(stale, staleEmpty, s.stale, NEED, {
      key: (l) => l.key,
      href: (l) => `/compare/${l.product}`,
      id: (l) => l.product,
      prefetch: true,
      fill: (el, l) => fillRow(el, l.product, l.app, l.lane, ageText(l.days), l.days === null || l.days > 30),
    });
    list<Probe>(probe, probeEmpty, s.probes, NEED, {
      key: (p) => p.product,
      href: (p) => `/stage?app=${encodeURIComponent(p.product)}`,
      id: (p) => p.product,
      prefetch: false,
      fill: (el, p) => fillRow(el, p.product, p.app, 'Open it on the stage', plural(p.rows, 'probe')),
    });
    setText(gapNote, `${plural(s.gapCount, 'row')} where a rival is ahead${partial ? `, ${partial.toLowerCase()}` : ''}`);
    paintGaps(s.gaps);
  }

  function paintGaps(items: Gap[] | null): void {
    keyed<Slot<Gap>>(gapBody, slots(items, GAPS, (g) => g.key), {
      key: (s) => s.key,
      create: (s) => {
        if (s.skel) return h('div', { class: 'hm-gap is-skel', 'aria-hidden': 'true' }, h('span', { class: 'hm-ic hm-skel' }), h('span', { class: 'hm-row-main' }, h('i', { class: 'hm-skel hm-skel-line' }), h('i', { class: 'hm-skel hm-skel-line is-short' })));
        const g = s.item;
        const el = h('a', { class: 'hm-gap', href: `/compare/${g.product}?row=${encodeURIComponent(g.row)}`, 'data-fb-prefetch': g.product },
          appIcon(g.product, 28),
          h('span', { class: 'hm-row-main' }, h('b', { class: 'hm-gap-feature' }), h('small', { class: 'hm-row-meta' })),
          h('span', { class: 'hm-gap-cell' }, h('span', { class: 'pill hm-gap-mine' })),
          h('span', { class: 'hm-gap-cell' }, h('span', { class: 'pill hm-gap-rival' }), h('small', { class: 'hm-gap-rival-name' })));
        fillGap(el, g);
        return el;
      },
      update: (el, s) => {
        if (!s.skel) fillGap(el, s.item);
      },
    });
    show(gapEmpty, items !== null && items.length === 0);
  }

  function fillGap(el: HTMLElement, g: Gap): void {
    setAttr(el, 'data-app', g.product);
    setIcon(el.querySelector<HTMLElement>('.hm-ic'), g.product);
    setText(el.querySelector('.hm-gap-feature'), g.feature);
    setText(el.querySelector('.hm-row-meta'), `${g.app} \u00b7 ${g.category}${g.ahead > 1 ? ` \u00b7 ${g.ahead} rivals ahead` : ''}`);
    const mine = el.querySelector('.hm-gap-mine');
    setText(mine, GRADE_LABEL[g.mine]);
    setAttr(mine, 'data-grade', g.mine);
    const rival = el.querySelector('.hm-gap-rival');
    setText(rival, GRADE_LABEL[g.rivalGrade]);
    setAttr(rival, 'data-grade', g.rivalGrade);
    setText(el.querySelector('.hm-gap-rival-name'), g.rival);
  }

  let timer = 0;
  const repaint = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(paintComparisons, 200);
  };

  function fetchAll(ids: string[]): void {
    const queue = ids.filter((id) => !pending.has(id));
    for (const id of queue) pending.add(id);
    let running = 0;
    const next = (): void => {
      while (running < PARALLEL && queue.length) {
        const id = queue.shift()!;
        running += 1;
        cmd<ComparisonDTO>('comparisons.get', { product: id })
          .then((c) => loaded.set(id, summarize(c, names)))
          .catch(() => loaded.delete(id))
          .finally(() => {
            running -= 1;
            pending.delete(id);
            if (!pending.size) finished = true;
            if (finished) repaint();
            else paintComparisons();
            next();
          });
      }
    };
    next();
  }

  function start(o: Overview): void {
    const behind = new Set((o.behind ?? []).map((b) => b.product));
    const ids = o.board.map((b) => b.product).sort((a, b) => Number(behind.has(b)) - Number(behind.has(a)));
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(() => fetchAll(ids), { timeout: 600 });
    else window.setTimeout(() => fetchAll(ids), 60);
  }

  paintStrip(null);
  list<LaneFresh>(stale, staleEmpty, null, NEED, { key: (l) => l.key, href: () => '/', id: () => '', prefetch: false, fill: () => undefined });
  list<BoardItemDTO>(untested, untestedEmpty, null, NEED, { key: (b) => b.product, href: () => '/', id: () => '', prefetch: false, fill: () => undefined });
  list<Probe>(probe, probeEmpty, null, NEED, { key: (p) => p.product, href: () => '/', id: () => '', prefetch: false, fill: () => undefined });
  list<AppTested>(recent, recentEmpty, null, RECENT, { key: (a) => a.product, href: () => '/', id: () => '', prefetch: false, fill: () => undefined });
  paintGaps(null);
  const cached = cachedSnapshot();
  if (cached) {
    snap = cached;
    paintSnapshot(cached);
  }

  let figuresTimer = 0;
  const refreshFigures = (fresh: boolean): void => {
    window.clearTimeout(figuresTimer);
    figuresTimer = window.setTimeout(() => {
      if (fresh) forgetAnalytics();
      loadAnalytics().then(paintFigures, () => undefined);
    }, fresh ? 400 : 0);
  };

  onOverview((o) => paintOverview(o));
  onComparison((product) => {
    refreshFigures(true);
    if (!overview) return;
    if (product === ALL) {
      loaded.clear();
      finished = false;
      pending = new Set();
      start(overview);
      return;
    }
    if (!loaded.has(product)) return;
    finished = false;
    fetchAll([product]);
  });

  let begun = false;
  const load = (): void => {
    refreshFigures(false);
    Promise.all([loadOverview(), products().catch(() => [] as ProductDTO[])])
      .then(([o, list]) => {
        catalog = new Map(list.map((p) => [p.id, p]));
        show(failed, false);
        paintOverview(o);
        if (!begun) {
          begun = true;
          start(o);
        }
      })
      .catch(() => show(failed, overview === null));
  };

  return {
    enter() {
      setText(greet, greeting());
      if (!begun) load();
    },
  };
}

export function registerHome(): void {
  let home: { enter: () => void } | null = null;
  registerView({
    id: 'home',
    path: '/',
    nav: 'home',
    title: () => 'Home',
    mount(root) {
      home = mountHome(root);
    },
    enter() {
      home?.enter();
    },
  });
}
