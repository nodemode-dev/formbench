import { contributed, registerView, type RouteContext } from '../../app/registry';
import { navigate, setQuery } from '../../app/router';
import { cmd } from '../../engine/client';
import type { ComparisonDTO, LaneDTO, ProductDTO, RowDetailDTO } from '../../engine/types';
import { gradePill } from '../../ui/badges';
import { h, onEsc, setAttr, setText, show, toggle } from '../../ui/dom';
import { segmented } from '../../ui/fields';
import { num, plural, pts, relTime } from '../../ui/format';
import { icon } from '../../ui/icons';
import { hue, meter, waitIndicator } from './bits';
import {
  keyedFull, baselineOf, cachedComparison, confidenceLabel, formLane, isBuilt, lastCompare, loadComparison, loadOverview, onComparisonChange,
  onOverview, onRowChange, orderLanes, rememberCompare, rivalKeys, rowFlags, scorePct, type RowFlags,
} from './data';

type Filter = 'all' | 'gaps' | 'leads' | 'behind';
const FILTERS: Filter[] = ['all', 'gaps', 'leads', 'behind'];

interface Built {
  el: HTMLElement;
  rows: { el: HTMLElement; id: string; flags: RowFlags; cat: HTMLElement }[];
  cats: { el: HTMLElement; rows: HTMLElement[] }[];
  data: ComparisonDTO;
}

function buildMatrix(c: ComparisonDTO): Built {
  const lanes = orderLanes(c);
  const form = formLane(lanes);
  const rivals = rivalKeys(lanes);
  const formKey = form?.key ?? '';
  const el = h('div', { class: 'pv-matrix', role: 'table', 'aria-label': `${c.product.name} capabilities` });
  el.style.setProperty('--pv-cols', `var(--matrix-feature-w) repeat(${lanes.length}, var(--matrix-lane-w))`);
  el.appendChild(h('div', { class: 'pv-mhead', role: 'row' }, h('span', { text: 'Capability' }), ...lanes.map((l) => h('span', { text: l.short || l.name, title: l.name }))));
  const built: Built = { el, rows: [], cats: [], data: c };
  let catIdx = -1;
  let current: { el: HTMLElement; rows: HTMLElement[] } | null = null;
  const sorted = c.rows.slice().sort((a, b) => a.cat - b.cat || a.position - b.position);
  for (const row of sorted) {
    if (row.cat !== catIdx || !current) {
      catIdx = row.cat;
      const head = h('h3', { class: 'pv-mcat', text: c.categories[row.cat]?.name ?? 'Other' });
      el.appendChild(head);
      current = { el: head, rows: [] };
      built.cats.push(current);
    }
    const cells = lanes.map((l) => {
      const g = row.grades[l.key];
      const cell = h('span', { class: `pv-mcell${l.key === formKey ? ' pv-mcell-form' : ''}`, role: 'cell' });
      cell.appendChild(g && g.grade ? gradePill(g.grade) : h('span', { class: 'pv-na', text: 'n/a' }));
      if (g?.evidence) cell.title = g.evidence;
      return cell;
    });
    const r = h('div', { class: 'pv-mrow', role: 'row', tabindex: '0', 'data-row': row.id, 'aria-label': `${row.feature}, open details` }, h('span', { class: 'pv-mfeat', role: 'rowheader', text: row.feature }), ...cells);
    el.appendChild(r);
    current.rows.push(r);
    built.rows.push({ el: r, id: row.id, flags: rowFlags(row, formKey, rivals), cat: current.el });
  }
  return built;
}

function matches(f: RowFlags, filter: Filter): boolean {
  if (filter === 'gaps') return f.gap;
  if (filter === 'leads') return f.lead;
  if (filter === 'behind') return f.behind;
  return true;
}

function mountCompare(root: HTMLElement): (ctx: RouteContext) => void {
  let product = '';
  let filter: Filter = 'all';
  let products: ProductDTO[] = [];
  let openRow = '';
  let token = 0;
  const cache = new Map<string, Built>();
  let shown: Built | null = null;

  const rail = h('nav', { class: 'pv-rail', 'aria-label': 'Products' });
  const title = h('h1', { class: 'page-title', text: 'Comparison' });
  const eyebrow = h('p', { class: 'eyebrow pv-eyebrow', text: 'Comparison' });
  const scorePctEl = h('span', { class: 'pv-score-pct' });
  const scoreSub = h('span', { class: 'pv-score-sub' });
  const m = meter();
  const lanesEl = h('div', { class: 'pv-lanes', 'aria-label': 'Columns' });
  const note = h('p', { class: 'pv-card-sub' });
  const head = h('header', { class: 'pv-chead' }, eyebrow, h('div', { class: 'pv-chead-top' }, title, h('div', { class: 'pv-score' }, scorePctEl, scoreSub)), m.el, lanesEl, note);
  const count = h('span', { class: 'pv-count', role: 'status' });
  const seg = segmented<Filter>(FILTERS.map((f) => ({ value: f, label: f === 'all' ? 'All' : f === 'gaps' ? 'Gaps' : f === 'leads' ? 'Leads' : 'Behind' })), 'all', (v) => {
    filter = v;
    setQuery({ filter: v === 'all' ? null : v });
    applyFilter();
  }, 'Filter rows');
  const toolbar = h('div', { class: 'pv-toolbar' }, seg.el, count);
  const wait = waitIndicator('Loading the comparison');
  const nomatch = h('p', { class: 'pv-nomatch', hidden: true, text: 'No rows match this filter.' });
  const failed = h('div', { class: 'empty', hidden: true, text: 'This comparison could not be loaded.' });
  const host = h('div', { class: 'pv-matrix-host' }, wait, failed);

  // drawer, built once
  const dTitle = h('h2', { class: 'pv-dtitle' });
  const dCat = h('p', { class: 'pv-dmeta' });
  const closeBtn = h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': 'Close details' }, icon('close', 's'));
  const dLanes = h('div', { class: 'pv-dblock' });
  const dNote = h('div', { class: 'pv-dblock' }, h('h3', { text: 'Baseline' }), h('p', { class: 'pv-dnote' }));
  const dSources = h('ul', { class: 'pv-dlist' });
  const dHist = h('ul', { class: 'pv-dlist' });
  const dPanels = h('div', { class: 'pv-dblock' });
  const dErr = h('p', { class: 'pv-nomatch', hidden: true, text: 'Details could not be loaded.' });
  const dBody = h('div', { class: 'pv-dbody' }, dErr, dLanes, dNote,
    h('div', { class: 'pv-dblock' }, h('h3', { text: 'Sources' }), dSources),
    h('div', { class: 'pv-dblock' }, h('h3', { text: 'Recent changes' }), dHist), dPanels);
  const scrim = h('div', { class: 'pv-scrim', hidden: true });
  const drawer = h('aside', { class: 'pv-drawer', hidden: true, 'aria-label': 'Row details' }, h('div', { class: 'pv-dhead' }, h('div', null, dTitle, dCat), closeBtn), dBody);

  root.appendChild(h('div', { class: 'page page-wide pv-cmp' }, rail, head, toolbar, host, scrim, drawer));

  const fillDrawer = (d: RowDetailDTO) => {
    show(dErr, false);
    setText(dTitle, d.row.feature);
    setText(dCat, `${d.category.name} · ${confidenceLabel(d.row.confidence) || 'Confidence not stated'}${d.row.scored ? '' : ' · Not scored'}`);
    keyedFull(dLanes, d.lanes, {
      key: (l) => l.key,
      create: () => h('div', { class: 'pv-dlane' }, h('strong'), h('span'), h('p')),
      update: (el, l) => {
        const g = d.row.grades[l.key];
        const [name, pill, ev] = Array.from(el.children) as HTMLElement[];
        setText(name, l.name);
        pill.replaceChildren(g?.grade ? gradePill(g.grade) : h('span', { class: 'pv-na', text: 'n/a' }));
        setText(ev, g?.evidence ?? '');
        show(ev, Boolean(g?.evidence));
      },
    });
    setText(dNote.lastElementChild, d.row.baseline_note || 'No note.');
    keyedFull(dSources, d.sources, {
      key: (s) => s.tag,
      create: () => h('li', null, h('a', { target: '_blank', rel: 'noopener noreferrer' }), h('span', { class: 'pv-dmeta' })),
      update: (el, s) => {
        const a = el.firstElementChild as HTMLAnchorElement;
        setText(a, s.title || s.tag);
        setAttr(a, 'href', /^https?:/i.test(s.url) ? s.url : null);
        setText(el.lastElementChild, ` ${s.publisher}`);
      },
    });
    keyedFull(dHist, d.history.slice(0, 8), {
      key: (r) => String(r.id),
      create: () => h('li', null, h('span'), h('span', { class: 'pv-dmeta' })),
      update: (el, r) => {
        setText(el.firstElementChild, r.reason || 'Updated');
        setText(el.lastElementChild, ` ${relTime(r.at)}${r.account ? ` by ${r.account.display_name || r.account.handle}` : ''}`);
      },
    });
    const p = contributed('row.panels').map((panel) => panel.render(d.row, d.product));
    dPanels.replaceChildren(...p);
  };

  const closeDrawer = () => {
    if (!openRow) return;
    openRow = '';
    show(drawer, false);
    show(scrim, false);
    for (const b of cache.values()) for (const r of b.rows) setAttr(r.el, 'aria-current', null);
    setQuery({ row: null });
  };
  const openDrawer = (id: string) => {
    openRow = id;
    show(drawer, true);
    show(scrim, true);
    setText(dTitle, 'Loading');
    for (const r of shown?.rows ?? []) setAttr(r.el, 'aria-current', r.id === id ? 'true' : null);
    setQuery({ row: id });
    void cmd<RowDetailDTO>('rows.get', { row: id }).then((d) => {
      if (openRow === id) fillDrawer(d);
    }).catch(() => {
      if (openRow === id) show(dErr, true);
    });
  };
  closeBtn.addEventListener('click', closeDrawer);
  scrim.addEventListener('click', closeDrawer);
  onEsc(closeDrawer);
  host.addEventListener('click', (e) => {
    const r = (e.target as Element).closest<HTMLElement>('.pv-mrow');
    if (r?.dataset.row) openDrawer(r.dataset.row);
  });
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const r = (e.target as Element).closest<HTMLElement>('.pv-mrow');
    if (r?.dataset.row) {
      e.preventDefault();
      openDrawer(r.dataset.row);
    }
  });

  function applyFilter(): void {
    seg.set(filter);
    if (!shown) return;
    let visible = 0;
    for (const r of shown.rows) {
      const on = matches(r.flags, filter);
      show(r.el, on);
      if (on) visible += 1;
    }
    for (const c of shown.cats) show(c.el, c.rows.some((r) => !r.hidden));
    setText(count, `${plural(visible, 'row')} of ${num(shown.rows.length)}`);
    show(nomatch, visible === 0);
  }

  function header(c: ComparisonDTO): void {
    hue(head, c.product);
    const lanes = orderLanes(c);
    const form = formLane(lanes);
    const s = form ? c.scores[form.key] ?? c.product.official : c.product.official;
    const against = c.baseline.name || baselineOf(c.product);
    setText(title, c.product.name);
    setText(document.getElementById('fr-title'), c.product.name);
    document.title = `${c.product.name} · FormRanker`;
    setText(eyebrow, against ? `Comparison · vs ${against}` : 'Comparison');
    setText(scorePctEl, s ? `${scorePct(s)}%` : '');
    setText(scoreSub, s ? `official, ${pts(s.pts)} of ${s.n} rows` : '');
    m.set(s ?? null);
    keyedFull(lanesEl, lanes, {
      key: (l: LaneDTO) => l.key,
      create: () => h('span', { class: 'pv-lane-key' }, h('i', { 'aria-hidden': 'true' }), h('span')),
      update: (el, l) => {
        setAttr(el, 'data-kind', l.kind);
        const sc = c.scores[l.key];
        setText(el.lastElementChild, `${l.name}${sc ? ` ${scorePct(sc)}%` : ''}`);
      },
    });
    setText(note, c.h1 || c.baseline.note || '');
    show(note, Boolean(c.h1 || c.baseline.note));
  }

  function showProduct(c: ComparisonDTO): void {
    let b = cache.get(c.product.id);
    if (!b || b.data !== c) {
      const fresh = buildMatrix(c);
      if (b) b.el.replaceWith(fresh.el);
      b = fresh;
      cache.set(c.product.id, b);
    }
    if (shown && shown !== b) show(shown.el, false);
    if (!b.el.isConnected) {
      host.insertBefore(b.el, nomatch.parentElement ? nomatch : null);
    }
    show(b.el, true);
    shown = b;
    header(c);
    applyFilter();
    if (openRow) openDrawer(openRow);
  }
  host.appendChild(nomatch);

  const load = (id: string) => {
    const mine = ++token;
    show(failed, false);
    const hit = cachedComparison(id);
    if (!hit) show(wait, true);
    void loadComparison(id).then((c) => {
      if (mine !== token) return;
      show(wait, false);
      showProduct(c);
    }).catch(() => {
      if (mine !== token) return;
      show(wait, false);
      show(failed, true);
    });
  };

  const paintRail = () => {
    keyedFull(rail, products.filter(isBuilt), {
      key: (p) => p.id,
      create: (p) => h('a', { href: `/compare/${p.id}`, 'data-pv-prefetch': p.id }, h('i', { class: 'chip-dot', 'aria-hidden': 'true' }), h('span')),
      update: (el, p) => {
        hue(el, p);
        setText(el.lastElementChild, p.name);
        setAttr(el, 'aria-current', p.id === product ? 'page' : null);
      },
    });
  };

  onOverview((o) => {
    products = o.products;
    paintRail();
  });
  onComparisonChange((id) => {
    const old = cache.get(id);
    if (old) {
      cache.delete(id);
      if (id !== product) old.el.remove();
    }
    if (id === product) load(id);
  });
  onRowChange((_row, id) => {
    if (id === product) load(id);
  });

  toggle(root, 'pv-root', true);
  return (ctx) => {
    void loadOverview().then((o) => {
      products = o.products;
      const id = ctx.params.product || lastCompare() || o.products.find(isBuilt)?.id || '';
      if (!ctx.params.product) {
        if (id) navigate(`/compare/${id}`, true);
        return;
      }
      const f = ctx.query.get('filter');
      filter = FILTERS.includes(f as Filter) ? (f as Filter) : 'all';
      const row = ctx.query.get('row') ?? '';
      if (id !== product) {
        product = id;
        rememberCompare(id);
        if (shown) show(shown.el, false);
        shown = null;
        setText(count, '');
        openRow = row;
        paintRail();
        load(id);
      } else {
        paintRail();
        applyFilter();
        if (row && row !== openRow) openDrawer(row);
        else if (!row && openRow) closeDrawer();
      }
      if (row && id === product && !shown) openRow = row;
    }).catch(() => show(failed, true));
  };
}

export function registerCompare(): void {
  let enter: ((ctx: RouteContext) => void) | null = null;
  registerView({
    id: 'compare',
    path: '/compare/:product',
    nav: 'compare',
    title: () => 'Comparison',
    mount: (root) => {
      enter = mountCompare(root);
    },
    enter: (ctx) => enter?.(ctx),
  });
  registerView({
    id: 'compare-index',
    path: '/compare',
    nav: 'compare',
    title: () => 'Compare',
    mount: (root) => {
      root.appendChild(h('div', { class: 'page pv-cmp' }, waitIndicator('Opening the comparison')));
    },
    enter: () => {
      void loadOverview().then((o) => {
        const id = lastCompare() || o.products.find(isBuilt)?.id;
        navigate(id ? `/compare/${id}` : '/', true);
      }).catch(() => navigate('/', true));
    },
  });
}
