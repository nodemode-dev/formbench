import { registerView } from '../../app/registry';
import { withBase } from '../../app/base';
import type { BoardItemDTO, ComparisonDTO, OverviewDTO } from '../../engine/types';
import { h, keyed, setAttr, setText, show, toggle } from '../../ui/dom';
import { appIcon as formIcon, setAppIcon } from '../../ui/appicon';
import { plural } from '../../ui/format';
import { cmd } from '../../engine/client';
import { ALL, GRADE_LABEL, loadOverview, onComparison, onOverview, pctText } from '../parity/store';
import { coverWords, shortVersion } from '../parity/lanes';
import { placeText, starNote, starred } from '../parity/stars';
import { createIntro } from './intro';
import { merge, mostUntested, summarize, type Gap, type Probe, type Summary } from './data';
import { forgetAnalytics, loadAnalytics } from '../../engine/analytics';
import type { Analytics } from '../../engine/analytics-types';
type Overview = OverviewDTO & {
  behind?: { product: string; rival: string }[];
  lowest?: { product: string; pct: number | null; baseline: string } | null;
};

const RECENT = 10;
const NEED = 4;
const GAPS = 8;
const FAMILY = 47;
const PARALLEL = 2;
const PARTIAL_MS = 1500;
const CACHE_KEY = 'formbench-home-3';

interface Snapshot {
  version: string;
  read: number;
  of: number;
  probes: Probe[];
  gaps: Gap[];
  gapCount: number;
}

function cachedSnapshot(): Snapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const s = raw ? (JSON.parse(raw) as Snapshot) : null;
    return s && typeof s.version === 'string' && Array.isArray(s.gaps) && Array.isArray(s.probes) ? s : null;
  } catch {
    return null;
  }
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

function appIcon(id: string, size: number, name = '', eager = false): HTMLElement {
  return formIcon(id, name, size, { cls: 'hm-ic', eager });
}

function setIcon(tile: HTMLElement | null, id: string, name = ''): void {
  setAppIcon(tile, id, name);
}

function changedMost(board: BoardItemDTO[], limit: number): BoardItemDTO[] {
  const parts = (v: string | null | undefined) => shortVersion(v ?? '').split('.').map((n) => parseInt(n, 10));
  const far = (b: BoardItemDTO): number => {
    const from = parts(b.graded?.graded);
    const to = parts(b.graded?.current);
    return ((to[0] ?? 0) - (from[0] ?? 0)) * 1e6 + (to[0] === from[0] ? ((to[1] ?? 0) - (from[1] ?? 0)) * 1e3 : 0) + (to[0] === from[0] && to[1] === from[1] ? (to[2] ?? 0) - (from[2] ?? 0) : 0);
  };
  return board.filter((b) => b.graded?.behind).sort((a, b) => far(b) - far(a) || a.name.localeCompare(b.name)).slice(0, limit);
}

function row(href: string, id: string, prefetch: boolean): HTMLElement {
  return h('a', { class: 'hm-row', href, 'data-fb-prefetch': prefetch ? id : null },
    appIcon(id, 28),
    h('span', { class: 'hm-row-main' }, appName(''), h('small', { class: 'hm-row-meta' })),
    h('span', { class: 'hm-row-end' }));
}

function fillRow(el: HTMLElement, id: string, name: string, meta: string, end: string, warn = false): void {
  setAttr(el, 'data-app', id);
  setIcon(el.querySelector<HTMLElement>('.hm-ic'), id, name);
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

const BAR_NOTE = 'The bar is how much of it the app covers.';
const STAR_NOTE = ' Its dotted part would be added with three sources for every grade.';

function mountHome(root: HTMLElement): { enter: () => void } {
  const intro = createIntro();
  const strip = h('div', { class: 'hm-strip hm-pairs' });
  const stripNote = h('small', { class: 'hm-section-note', text: BAR_NOTE + STAR_NOTE });
  const family = h('section', { class: 'hm-section', 'aria-labelledby': 'hm-family-title' },
    h('div', { class: 'section-head' },
      h('h2', { class: 'section-title', id: 'hm-family-title' }, 'Every app and what it is used instead of', stripNote)),
    strip);

  const recent = h('div', { class: 'hm-list', style: `--hm-rows: ${RECENT}` });
  const recentEmpty = h('p', { class: 'hm-empty', hidden: true, text: 'No app is graded yet.' });
  const recentTitle = h('h2', { class: 'hm-card-title', id: 'hm-recent-title', text: '\u00a0' });
  const recentMore = h('a', { class: 'hm-more', href: '/board', text: 'All on the board' });
  const untested = h('div', { class: 'hm-list', style: `--hm-rows: ${NEED}` });
  const untestedEmpty = h('p', { class: 'hm-empty', hidden: true, text: 'Every feature of every Form app is graded.' });
  const probe = h('div', { class: 'hm-list', style: `--hm-rows: ${NEED}` });
  const probeEmpty = h('p', { class: 'hm-empty', hidden: true, text: 'No row carries a probe yet.' });
  const group = (title: string, body: HTMLElement, empty: HTMLElement) => h('div', { class: 'hm-group' }, h('h3', { class: 'hm-group-title', text: title }), h('div', { class: 'hm-list-wrap' }, body, empty));
  const tests = h('div', { class: 'hm-pair' },
    h('section', { class: 'hm-card', 'aria-labelledby': 'hm-recent-title' },
      h('div', { class: 'hm-card-head' }, recentTitle, recentMore),
      h('div', { class: 'hm-list-wrap' }, recent, recentEmpty)),
    h('section', { class: 'hm-card', 'aria-labelledby': 'hm-need-title' },
      h('div', { class: 'hm-card-head' }, h('h2', { class: 'hm-card-title', id: 'hm-need-title', text: 'Needs a test' }), h('a', { class: 'hm-more', href: '/stage', text: 'Open the stage' })),
      group('Rows nobody could grade', untested, untestedEmpty),
      group('Most checks ready to run', probe, probeEmpty)));

  const gapBody = h('div', { class: 'hm-gaps', style: `--hm-rows: ${GAPS}` });
  const gapEmpty = h('p', { class: 'hm-empty', hidden: true, text: 'No Form app trails a ranked rival on any parity row.' });
  const gapNote = h('small', { class: 'hm-section-note', text: '\u00a0' });
  const gapSection = h('section', { class: 'hm-card hm-gap-card', 'aria-labelledby': 'hm-gap-title' },
    h('div', { class: 'hm-card-head' },
      h('h2', { class: 'hm-card-title', id: 'hm-gap-title' }, 'Where open rivals are ahead ', gapNote),
      h('a', { class: 'hm-more', href: '/board?sort=rank&dir=desc', text: 'Ranks on the board' })),
    h('div', { class: 'hm-gap-cols', 'aria-hidden': 'true' }, h('span', { text: 'Feature' }), h('span', { text: 'Form app' }), h('span', { class: 'hm-gap-usedcell', text: 'Used instead of' }), h('span', { text: 'Open rival' })),
    h('div', { class: 'hm-list-wrap' }, gapBody, gapEmpty), starNote());

  const failed = h('p', { class: 'fb-fail', hidden: true, text: 'The overview could not be loaded. It will try again when the engine answers.' });
  root.appendChild(h('div', { class: 'page page-wide hm' }, intro.el, failed, family, gapSection, tests, intro.facts));

  let overview: Overview | null = null;
  const names = new Map<string, string>();
  const loaded = new Map<string, Summary>();
  let pending = new Set<string>();
  let finished = false;
  let snap: Snapshot | null = null;

  function paintStrip(board: BoardItemDTO[] | null): void {
    const items = board ?? Array.from({ length: FAMILY }, (_, i) => ({ product: `skel-${i}` }) as BoardItemDTO);
    keyed<BoardItemDTO>(strip, items, {
      key: (b) => b.product,
      create: (b) => {
        if (!board) return h('span', { class: 'hm-tile is-skel', 'aria-hidden': 'true' }, h('span', { class: 'hm-ic hm-skel' }), h('i', { class: 'hm-skel hm-skel-line' }), h('i', { class: 'hm-skel hm-skel-line is-short' }));
        const el = h('a', { class: 'hm-tile', href: `/compare/${b.product}`, 'data-fb-prefetch': b.product, 'data-app': b.product },
          appIcon(b.product, 40, b.name, true),
          appName(b.name),
          h('span', { class: 'hm-tile-score' }),
          h('small', { class: 'hm-tile-ver' }),
          h('span', { class: 'hm-tile-bar', 'aria-hidden': 'true' }, h('i'), h('i')));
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
    const alone = b.rivals_only || !b.baseline;
    setText(el.querySelector('.hm-tile-ver'), alone ? 'Open rivals only' : b.baseline!.name);
    const extra = b.beyond_score;
    setAttr(el, 'title', `${coverWords(b)}${b.rank ? ` Parity rank ${placeText(b)}.` : ''}${extra?.total ? ` Beyond ${pctText(extra.pct)}${extra.rank ? `, rank ${placeText(extra)}` : ''}.` : ''}`);
    const parts = el.querySelectorAll<HTMLElement>('.hm-tile-bar i');
    [b.parity ?? 0, Math.max(0, (b.read ?? b.parity ?? 0) - (b.parity ?? 0))].forEach((n, i) => {
      const w = `${Math.max(0, Math.min(100, n)).toFixed(1)}%`;
      if (parts[i] && parts[i].style.inlineSize !== w) parts[i].style.inlineSize = w;
    });
  }

  function paintOverview(o: Overview): void {
    overview = o;
    for (const b of o.board) names.set(b.product, b.name);
    intro.overview(o);
    setText(stripNote, BAR_NOTE + (o.board.some((b) => b.starred) ? STAR_NOTE : ''));
    paintStrip(o.board);
    const changed = changedMost(o.board, RECENT);
    const far = o.board.filter((b) => b.parity !== null && !b.unranked && b.baseline && !b.rivals_only).sort((a, b) => (a.parity ?? 0) - (b.parity ?? 0)).slice(0, RECENT);
    setText(recentTitle, changed.length ? 'Changed most since they were graded' : 'Furthest from what they are used instead of');
    setAttr(recentMore, 'href', withBase(changed.length ? '/board?sort=graded&dir=asc' : '/board?sort=parity&dir=asc'));
    list<BoardItemDTO>(recent, recentEmpty, changed.length ? changed : far, RECENT, {
      key: (b) => b.product,
      href: (b) => `/compare/${b.product}`,
      id: (b) => b.product,
      prefetch: true,
      fill: (el, b) => (changed.length
        ? fillRow(el, b.product, b.name, `Graded at ${shortVersion(b.graded?.graded ?? '')}`, `now ${shortVersion(b.graded?.current ?? '')}`, true)
        : fillRow(el, b.product, b.name, b.baseline?.name ?? '', `${b.grades?.none ?? 0} missing`)),
    });
    list<BoardItemDTO>(untested, untestedEmpty, mostUntested(o.board, NEED), NEED, {
      key: (b) => b.product,
      href: (b) => `/compare/${b.product}`,
      id: (b) => b.product,
      prefetch: true,
      fill: (el, b) => fillRow(el, b.product, b.name, b.rivals_only ? 'Open rivals only' : b.baseline?.name ?? 'Open rivals only', plural(b.untested, 'row'), true),
    });
  }

  function derive(): Snapshot {
    return { version: overview?.release.version ?? '', read: loaded.size, of: overview?.board.length ?? FAMILY, ...merge(Array.from(loaded.values()), { need: NEED, gaps: GAPS }) };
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
    intro.figures(a);
  }

  function paintSnapshot(s: Snapshot): void {
    const partial = s.read < s.of ? `Read ${s.read} of ${s.of} comparisons` : '';
    list<Probe>(probe, probeEmpty, s.probes, NEED, {
      key: (p) => p.product,
      href: (p) => `/stage?app=${encodeURIComponent(p.product)}`,
      id: (p) => p.product,
      prefetch: false,
      fill: (el, p) => fillRow(el, p.product, p.app, 'Open it on the stage', plural(p.rows, 'check')),
    });
    setText(gapNote, `${plural(s.gapCount, 'feature')} in all, the widest gaps first${partial ? `, ${partial.toLowerCase()}` : ''}`);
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
          h('span', { class: 'hm-gap-cell hm-gap-usedcell' }, h('span', { class: 'pill hm-gap-used' }), h('span', { class: 'hm-gap-usedtext' }, h('small', { class: 'hm-gap-rival-name' }), h('small', { class: 'hm-gap-rule', text: 'by definition' }))),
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
    setIcon(el.querySelector<HTMLElement>('.hm-ic'), g.product, g.app);
    setText(el.querySelector('.hm-gap-feature'), g.feature);
    setText(el.querySelector('.hm-row-meta'), `${g.app} \u00b7 ${g.category}${g.ahead > 1 ? ` \u00b7 ${g.ahead} rivals ahead` : ''}`);
    const mine = el.querySelector('.hm-gap-mine');
    setText(mine, starred(GRADE_LABEL[g.mine], g.stars[0]));
    setAttr(mine, 'data-grade', g.mine);
    const used = el.querySelector<HTMLElement>('.hm-gap-used');
    show(used, Boolean(g.used));
    setText(used, GRADE_LABEL[g.usedGrade]);
    setAttr(used, 'data-grade', g.usedGrade);
    const usedText = el.querySelector('.hm-gap-usedtext');
    setText(usedText?.firstElementChild, g.used || 'Open rivals only');
    show(usedText?.lastElementChild as HTMLElement | null, g.byRule);
    const rival = el.querySelector('.hm-gap-rival');
    setText(rival, starred(GRADE_LABEL[g.rivalGrade], g.stars[1]));
    setAttr(rival, 'data-grade', g.rivalGrade);
    setText(el.lastElementChild?.lastElementChild, g.rival);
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
  list<BoardItemDTO>(untested, untestedEmpty, null, NEED, { key: (b) => b.product, href: () => '/', id: () => '', prefetch: false, fill: () => undefined });
  list<Probe>(probe, probeEmpty, null, NEED, { key: (p) => p.product, href: () => '/', id: () => '', prefetch: false, fill: () => undefined });
  list<BoardItemDTO>(recent, recentEmpty, null, RECENT, { key: (a) => a.product, href: () => '/', id: () => '', prefetch: false, fill: () => undefined });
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
    loadOverview()
      .then((o) => {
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
