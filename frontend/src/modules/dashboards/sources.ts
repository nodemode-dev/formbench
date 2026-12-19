import { cmd } from '../../engine/client';
import type { Analytics, AppStat, DayCount } from '../../engine/analytics-types';
import type { ComparisonDTO, OverviewDTO } from '../../engine/types';
import { h, keyed, setAttr, setText, show } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { card, cardGrid, kpiCard, legendChips, type KpiCard } from '../../ui/dashkit';
import { bars, donut, histogram, series, stackedBars } from './sources-charts';
import { dashScaffold } from './tabs';
import './sources.css';

const DAY = 86_400_000;
const FRESH_DAYS = 30;
const PAGE = 50;

interface SourceRec {
  key: string; id: string; title: string; publisher: string; kind: string; url: string;
  date: string | null; age: number | null; product: string; productName: string;
}

interface CellTally { product: string; name: string; own: number; row: number; none: number }

interface Loaded {
  analytics: Analytics;
  records: SourceRec[];
  cells: CellTally[];
  released: string;
}

const kindLabel = (k: string): string => (k === 'unknown' ? 'Unknown kind' : k.charAt(0).toUpperCase() + k.slice(1).replace(/-/g, ' '));
const fmt = (n: number): string => n.toLocaleString('en-US');

function dayDiff(from: string, to: string): number | null {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.max(0, Math.round((b - a) / DAY));
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : Math.round((v[m - 1] + v[m]) / 2);
}

function lastDays(released: string, n: number, counts: Map<string, number>): DayCount[] {
  const end = Date.parse(`${released}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => {
    const date = new Date(end - (n - 1 - i) * DAY).toISOString().slice(0, 10);
    return { date, count: counts.get(date) ?? 0 };
  });
}

function demoAnalytics(overview: OverviewDTO, comps: ComparisonDTO[]): Analytics {
  const rel = overview.release;
  const released = rel.released;
  const grades = { full: 0, partial: 0, none: 0, untested: 0 };
  const byKind = new Map<string, number>();
  const byPub = new Map<string, number>();
  const byDay = new Map<string, number>();
  const ages = { '0 to 30': 0, '31 to 90': 0, '91 to 365': 0, '366+': 0, undated: 0 };
  let rows = 0; let cells = 0; let sources = 0; let gaps = 0; let probes = 0;
  const lanes = new Set<string>();
  const apps: AppStat[] = [];
  const board = new Map(overview.board.map((b) => [b.product, b]));
  for (const c of comps) {
    const app = { full: 0, partial: 0, none: 0, untested: 0 };
    c.lanes.forEach((l) => lanes.add(l));
    for (const r of c.rows) {
      if (r.retired_in) continue;
      rows += 1;
      if (r.gap) gaps += 1;
      if (r.probe) probes += 1;
      for (const [lane, g] of Object.entries(r.grades)) {
        cells += 1;
        grades[g.grade] += 1;
        if (lane === c.product) app[g.grade] += 1;
      }
    }
    for (const src of c.sources) {
      sources += 1;
      byKind.set(src.kind, (byKind.get(src.kind) ?? 0) + 1);
      byPub.set(src.publisher, (byPub.get(src.publisher) ?? 0) + 1);
      if (src.date_read) byDay.set(src.date_read, (byDay.get(src.date_read) ?? 0) + 1);
      const age = src.date_read ? dayDiff(src.date_read, released) : null;
      if (age === null) ages.undated += 1;
      else if (age <= 30) ages['0 to 30'] += 1;
      else if (age <= 90) ages['31 to 90'] += 1;
      else if (age <= 365) ages['91 to 365'] += 1;
      else ages['366+'] += 1;
    }
    const b = board.get(c.product);
    apps.push({
      product: c.product, name: c.lane_names[c.product] ?? b?.name ?? c.product, category: '', hue: '', status: c.status,
      parity: b?.parity ?? null, rank: b?.rank ?? null, lanes: c.lanes.length, rows: c.rows.length, reference: b?.reference ?? null,
      beyond: b?.beyond ?? 0, grades: app, untested: app.untested, sources: c.sources.length, gaps: c.rows.filter((r) => r.gap).length,
      probes: c.rows.filter((r) => r.probe).length, tested_oldest: null, best_rival: null,
    });
  }
  const sorted = (m: Map<string, number>): [string, number][] => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return {
    release: { version: rel.version, released, methodology_version: rel.methodology_version, previous: null },
    totals: { apps: comps.length, comparisons: comps.length, rows, cells, sources, gaps, probes, products: lanes.size, ...grades },
    deltas: { apps: null, comparisons: null, rows: null, cells: null, sources: null, gaps: null, probes: null, products: null },
    apps,
    categories: [],
    series: { grade_changes: [], sources_read: lastDays(released, 30, byDay), lanes_tested: [] },
    sources: {
      by_kind: sorted(byKind).map(([kind, count]) => ({ kind, count })),
      by_publisher: sorted(byPub).map(([publisher, count]) => ({ publisher, count })),
      age_days: Object.entries(ages).map(([bucket, count]) => ({ bucket, count })),
    },
    flows: [],
    rivals: [],
    testing: { sessions: 0, results: 0, by_outcome: [], by_app: [], per_day: [] },
  };
}

async function load(): Promise<Loaded> {
  const overview = await cmd<OverviewDTO>('overview.get');
  const settled = await Promise.allSettled(overview.board.map((b) => cmd<ComparisonDTO>('comparisons.get', { product: b.product })));
  const comps = settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const released = overview.release.released;
  const records: SourceRec[] = [];
  const cells: CellTally[] = [];
  for (const c of comps) {
    const name = c.lane_names[c.product] ?? c.product;
    for (const src of c.sources) {
      records.push({
        key: `${c.product}/${src.id}`, id: src.id, title: src.title || src.id, publisher: src.publisher || 'Unknown publisher', kind: src.kind || 'unknown',
        url: src.url || '', date: src.date_read || null, age: src.date_read ? dayDiff(src.date_read, released) : null, product: c.product, productName: name,
      });
    }
    const t: CellTally = { product: c.product, name, own: 0, row: 0, none: 0 };
    for (const r of c.rows) {
      if (r.retired_in) continue;
      for (const g of Object.values(r.grades)) {
        if (g.grade === 'untested') continue;
        if (g.sources && g.sources.length) t.own += 1;
        else if (r.sources && r.sources.length) t.row += 1;
        else t.none += 1;
      }
    }
    cells.push(t);
  }
  return { analytics: demoAnalytics(overview, comps), records, cells, released };
}

type SortKey = 'title' | 'publisher' | 'kind' | 'date' | 'product';

const AGE_FILTERS: { id: string; label: string; test: (a: number | null) => boolean }[] = [
  { id: 'any', label: 'Any age', test: () => true },
  { id: 'fresh', label: `Read in the last ${FRESH_DAYS} days`, test: (a) => a !== null && a <= FRESH_DAYS },
  { id: 'aging', label: `${FRESH_DAYS + 1} to 90 days old`, test: (a) => a !== null && a > FRESH_DAYS && a <= 90 },
  { id: 'old', label: 'Older than 90 days', test: (a) => a !== null && a > 90 },
  { id: 'undated', label: 'No date read', test: (a) => a === null },
];

const COLUMNS: { key: SortKey | null; label: string; icon: string; cls: string }[] = [
  { key: 'title', label: 'Title', icon: 'file', cls: 'c-title' },
  { key: 'publisher', label: 'Publisher', icon: 'user', cls: 'c-pub' },
  { key: 'kind', label: 'Kind', icon: 'dot', cls: 'c-kind' },
  { key: 'date', label: 'Date read', icon: 'clock', cls: 'c-date' },
  { key: 'product', label: 'Comparison', icon: 'compare', cls: 'c-comp' },
  { key: null, label: 'Link', icon: 'link', cls: 'c-link' },
];

export function mount(root: HTMLElement): () => void {
  root.classList.add('src-root', 'is-loading');
  const state = { kind: '', product: '', age: 'any', q: '', sort: 'date' as SortKey, dir: -1, page: 0 };
  let data: Loaded | null = null;
  const kindIndex = new Map<string, number>();

  const kindSel = h('select', { class: 'src-select', 'aria-label': 'Filter by kind' }, h('option', { value: '', text: 'All kinds' }));
  const compSel = h('select', { class: 'src-select', 'aria-label': 'Filter by comparison' }, h('option', { value: '', text: 'All comparisons' }));
  const ageSel = h('select', { class: 'src-select', 'aria-label': 'Filter by age' }, AGE_FILTERS.map((f) => h('option', { value: f.id, text: f.label })));
  const count = h('span', { class: 'src-count', role: 'status' });
  let tableCard: HTMLElement | null = null;

  const csv = (): void => {
    if (!data) return;
    const q = (v: string): string => `"${v.replace(/"/g, '""')}"`;
    const lines = [['comparison', 'id', 'title', 'publisher', 'kind', 'date_read', 'age_days', 'url'].join(',')]
      .concat(filtered().map((r) => [r.product, r.id, r.title, r.publisher, r.kind, r.date ?? '', r.age ?? '', r.url].map((v) => q(String(v))).join(',')));
    const a = h('a', { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })), download: `formbench-sources-${data.analytics.release.version}.csv` });
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const clear = (): void => {
    kindSel.value = '';
    compSel.value = '';
    ageSel.value = 'any';
    header.setDateRange('any');
    if (header.search) header.search.value = '';
    onFilter();
  };

  const { page, header } = dashScaffold(root, 'sources', {
    title: 'Sources',
    subtitle: 'Every source behind a grade in the formai-parity release: what kind it is, who published it, how old it is and which cells rest on it.',
    toolbar: {
      filter: () => {
        tableCard?.scrollIntoView({ block: 'start' });
        kindSel.focus();
      },
      dateRange: { options: AGE_FILTERS.map((f) => ({ id: f.id, label: f.label })), value: 'any', onChange: (id) => { ageSel.value = id; onFilter(); } },
      search: { placeholder: 'Search sources', onInput: (q) => { state.q = q.toLowerCase(); state.page = 0; renderTable(); } },
      more: [
        { label: 'Export the filtered sources as CSV', icon: 'upload', onClick: csv },
        { label: 'Clear every filter', icon: 'close', onClick: clear },
      ],
      primary: { label: 'Export CSV', onClick: csv },
    },
  });
  header.setDateRange('any');

  const status = h('p', { class: 'src-status', role: 'status' });
  page.append(status);

  const kpiGrid = cardGrid(page, { columns: 3 });
  const kpi: Record<string, KpiCard> = {
    sources: kpiCard(kpiGrid, { label: 'Sources', value: '0', caption: 'Sum of sources', spark: [] }),
    publishers: kpiCard(kpiGrid, { label: 'Publishers', value: '0', caption: 'Count of distinct publishers' }),
    fresh: kpiCard(kpiGrid, { label: `Read in the last ${FRESH_DAYS} days`, value: '0', caption: 'Sum of fresh sources', spark: [] }),
    median: kpiCard(kpiGrid, { label: 'Median age', value: '0', caption: 'Days since read, at release' }),
    own: kpiCard(kpiGrid, { label: 'Cells with their own source', value: '0', caption: 'Sum of cited cells' }),
    row: kpiCard(kpiGrid, { label: 'Cells resting only on row sources', value: '0', caption: 'Sum of row-sourced cells' }),
  };

  const grid = cardGrid(page, { columns: 2 });
  const kindBody = card(grid, { title: 'Sources by kind', height: 380 });
  const kindLegend = h('div', { class: 'src-legend-host src-legend-kinds' });
  const kindChart = h('div');
  kindBody.append(kindLegend, kindChart);
  const pubBody = card(grid, { title: 'Top publishers', subtitle: 'Sum of sources, the twelve largest', height: 380 });
  const pubChart = h('div');
  pubBody.append(pubChart);
  const ageBody = card(grid, { title: 'Source age in days, at release', span: 2 });
  const ageNote = h('p', { class: 'src-note' });
  const ageChart = h('div');
  ageBody.append(ageNote, ageChart);
  const appBody = card(grid, { title: 'Sourced and unsourced cells per app', subtitle: 'Graded cells only; untested cells need no source', span: 2 });
  const appLegend = h('div', { class: 'src-legend-host' });
  legendChips(appLegend, { items: [
    { key: 'own', label: 'Cell has its own source', color: series(0) },
    { key: 'row', label: 'Rests only on row sources', color: series(1) },
    { key: 'none', label: 'No source', color: series(2) },
  ] });
  const appChart = h('div');
  appBody.append(appLegend, appChart);

  const charts = {
    kind: donut(kindChart, { data: [], centreLabel: 'Sum of sources', centreValue: '', height: 280 }),
    pub: bars(pubChart, { data: [], height: 300, orientation: 'h', valueLabels: true }),
    age: histogram(ageChart, { values: [], bins: 12, max: 120, height: 260, unit: 'days', threshold: { value: FRESH_DAYS, label: `${FRESH_DAYS}-day freshness rule` } }),
    app: stackedBars(appChart, { categories: [], series: [], height: 340 }),
  };

  const tableGrid = cardGrid(page, { columns: 1 });
  const tableBody = card(tableGrid, { title: 'All sources', subtitle: 'One row per source in each comparison' });
  tableCard = tableBody.parentElement;
  const filters = h('div', { class: 'src-db-tools' }, h('span', { class: 'src-db-label' }, icon('filter', 's'), 'Filter'), kindSel, compSel, ageSel);
  const head = h('tr', null, COLUMNS.map((c) => {
    const inner: (Node | string)[] = [icon(c.icon, 's'), c.label];
    if (!c.key) return h('th', { scope: 'col', class: c.cls }, ...inner);
    const key = c.key;
    const btn = h('button', { type: 'button', class: 'src-sort', 'data-sort': key, onclick: () => {
      state.dir = state.sort === key ? -state.dir : key === 'date' ? -1 : 1;
      state.sort = key;
      state.page = 0;
      renderTable();
    } }, ...inner);
    return h('th', { scope: 'col', class: c.cls, 'aria-sort': 'none' }, btn);
  }));
  const body = h('tbody');
  const empty = h('p', { class: 'src-empty', hidden: true, text: 'No source matches these filters.' });
  const prev = h('button', { type: 'button', class: 'src-page-btn', 'aria-label': 'Previous page', onclick: () => { state.page -= 1; renderTable(); } }, icon('chevron-left', 's'));
  const next = h('button', { type: 'button', class: 'src-page-btn', 'aria-label': 'Next page', onclick: () => { state.page += 1; renderTable(); } }, icon('chevron-right', 's'));
  const pageText = h('span', { class: 'src-count' });
  tableBody.append(h('div', { class: 'src-db-bar' }, h('span', { class: 'src-db-view' }, icon('list', 's'), 'Table'), filters),
    h('div', { class: 'src-db-scroll' }, h('table', { class: 'src-table' }, h('thead', null, head), body)), empty,
    h('div', { class: 'src-db-foot' }, count, h('span', { class: 'src-pager' }, prev, pageText, next)));

  function onFilter(): void {
    state.kind = kindSel.value;
    state.product = compSel.value;
    state.age = ageSel.value;
    state.q = (header.search?.value ?? '').trim().toLowerCase();
    state.page = 0;
    renderTable();
  }
  kindSel.addEventListener('change', onFilter);
  compSel.addEventListener('change', onFilter);
  ageSel.addEventListener('change', () => {
    header.setDateRange(ageSel.value);
    onFilter();
  });

  function filtered(): SourceRec[] {
    if (!data) return [];
    const ageTest = AGE_FILTERS.find((f) => f.id === state.age)?.test ?? (() => true);
    const q = state.q;
    const out = data.records.filter((r) => (!state.kind || r.kind === state.kind) && (!state.product || r.product === state.product) && ageTest(r.age)
      && (!q || r.title.toLowerCase().includes(q) || r.publisher.toLowerCase().includes(q) || r.url.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)));
    const val = (r: SourceRec): string => (state.sort === 'date' ? r.date ?? '' : state.sort === 'product' ? r.productName : state.sort === 'kind' ? r.kind : state.sort === 'publisher' ? r.publisher : r.title).toLowerCase();
    return out.sort((a, b) => val(a).localeCompare(val(b)) * state.dir || a.key.localeCompare(b.key));
  }

  function patchRow(tr: HTMLElement, r: SourceRec): void {
    const [title, pub, kind, date, comp, link] = Array.from(tr.children) as HTMLElement[];
    setText(title, r.title);
    setAttr(title, 'title', r.title);
    setText(pub, r.publisher);
    const chip = kind.firstElementChild as HTMLElement;
    setText(chip, kindLabel(r.kind));
    setAttr(chip, 'data-c', String(kindIndex.get(r.kind) ?? 9));
    const dateText = date.firstElementChild as HTMLElement;
    const ageText = date.lastElementChild as HTMLElement;
    setText(dateText, r.date ?? 'Not recorded');
    setText(ageText, r.age === null ? '' : `${fmt(r.age)}d`);
    setAttr(ageText, 'data-stale', r.age === null || r.age > FRESH_DAYS ? 'yes' : 'no');
    const a = comp.firstElementChild as HTMLElement;
    setText(a, r.productName);
    setAttr(a, 'href', `/compare/${encodeURIComponent(r.product)}`);
    const out = link.firstElementChild as HTMLElement;
    setAttr(out, 'href', r.url || null);
    setAttr(out, 'aria-label', `Open ${r.title}`);
    show(out, Boolean(r.url));
  }

  function makeRow(r: SourceRec): HTMLElement {
    const tr = h('tr', null,
      h('td', { class: 'c-title' }),
      h('td', { class: 'c-pub' }),
      h('td', { class: 'c-kind' }, h('span', { class: 'src-chip' })),
      h('td', { class: 'c-date' }, h('span'), h('span', { class: 'src-age' })),
      h('td', { class: 'c-comp' }, h('a', { class: 'src-comp' })),
      h('td', { class: 'c-link' }, h('a', { class: 'src-link', target: '_blank', rel: 'noopener noreferrer' }, icon('link', 's'))));
    patchRow(tr, r);
    return tr;
  }

  function renderTable(): void {
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / PAGE));
    state.page = Math.max(0, Math.min(state.page, pages - 1));
    const slice = list.slice(state.page * PAGE, state.page * PAGE + PAGE);
    keyed(body, slice, { key: (r) => r.key, create: makeRow, update: patchRow });
    show(empty, data !== null && list.length === 0);
    setText(count, data ? `${fmt(list.length)} of ${fmt(data.records.length)} sources` : '');
    setText(pageText, `Page ${state.page + 1} of ${pages}`);
    prev.disabled = state.page === 0;
    next.disabled = state.page >= pages - 1;
    for (const th of Array.from(head.children) as HTMLElement[]) {
      const btn = th.querySelector<HTMLElement>('[data-sort]');
      if (!btn) continue;
      setAttr(th, 'aria-sort', btn.dataset.sort === state.sort ? (state.dir > 0 ? 'ascending' : 'descending') : 'none');
    }
  }

  function fill(d: Loaded): void {
    data = d;
    const a = d.analytics;
    a.sources.by_kind.forEach((k, i) => kindIndex.set(k.kind, Math.min(i, 9)));
    const ages = d.records.flatMap((r) => (r.age === null ? [] : [r.age]));
    const fresh = ages.filter((x) => x <= FRESH_DAYS).length;
    const med = median(ages);
    const undated = d.records.length - ages.length;
    const own = d.cells.reduce((t, c) => t + c.own, 0);
    const row = d.cells.reduce((t, c) => t + c.row, 0);
    const none = d.cells.reduce((t, c) => t + c.none, 0);
    const graded = own + row + none;
    const pubs = new Set(d.records.map((r) => r.publisher)).size;
    const spark = a.series.sources_read.map((p) => p.count);
    const delta = (k: string): { value: number; suffix: string } | null => {
      const v = a.deltas[k];
      return typeof v === 'number' ? { value: v, suffix: `vs ${a.release.previous ?? 'the last release'}` } : null;
    };
    const pct = (n: number, of: number): string => (of ? `${((n / of) * 100).toFixed(1)}%` : '0%');
    kpi.sources.update({ value: a.totals.sources, caption: `Sum of sources across ${fmt(a.totals.comparisons)} comparisons`, delta: delta('sources'), spark });
    kpi.publishers.update({ value: pubs, caption: 'Count of distinct publishers' });
    kpi.fresh.update({ value: fresh, caption: `${pct(fresh, d.records.length)} of sources, read by ${d.released}`, spark });
    kpi.median.update({ value: med === null ? 'None' : `${fmt(med)} ${med === 1 ? 'day' : 'days'}`, caption: undated ? `Since read, at release; ${fmt(undated)} undated` : 'Since read, at release' });
    kpi.own.update({ value: own, caption: `${pct(own, graded)} of ${fmt(graded)} graded cells` });
    kpi.row.update({ value: row, caption: none ? `${pct(row, graded)} of graded cells; ${fmt(none)} with no source` : `${pct(row, graded)} of graded cells` });

    const topKinds = a.sources.by_kind.slice(0, 9);
    const rest = a.sources.by_kind.slice(9).reduce((t, k) => t + k.count, 0);
    const kindData = topKinds.map((k) => ({ key: k.kind, label: kindLabel(k.kind), value: k.count }));
    if (rest) kindData.push({ key: 'other', label: 'Other kinds', value: rest });
    legendChips(kindLegend, { items: kindData.map((k, i) => ({ key: k.key, label: k.label, color: series(i) })) });
    charts.kind.update({ data: kindData, centreLabel: 'Sum of sources', centreValue: fmt(a.totals.sources), height: 280 });
    charts.pub.update({ data: a.sources.by_publisher.slice(0, 12).map((p) => ({ label: p.publisher, value: p.count })), height: 300, orientation: 'h', valueLabels: true });
    charts.age.update({ values: ages, bins: 12, max: 120, height: 260, unit: 'days', threshold: { value: FRESH_DAYS, label: `${FRESH_DAYS}-day freshness rule` } });
    setText(ageNote, `Methodology ${a.release.methodology_version}, section 5: a lane more than ${FRESH_DAYS} days old at release is stale. Bars past the line are drawn in the warning colour; the last bar holds everything older than 120 days.`);
    const apps = [...d.cells].sort((x, y) => (y.own + y.row + y.none) - (x.own + x.row + x.none));
    charts.app.update({ categories: apps.map((c) => c.name), series: [
      { key: 'own', label: 'Own source', values: apps.map((c) => c.own) },
      { key: 'row', label: 'Row sources only', values: apps.map((c) => c.row) },
      { key: 'none', label: 'No source', values: apps.map((c) => c.none) },
    ], height: 340 });

    for (const k of a.sources.by_kind) kindSel.append(h('option', { value: k.kind, text: `${kindLabel(k.kind)} (${fmt(k.count)})` }));
    for (const c of [...d.cells].sort((x, y) => x.name.localeCompare(y.name))) compSel.append(h('option', { value: c.product, text: c.name }));
    setText(status, `Release ${a.release.version}, released ${d.released}. Ages count from the release date.`);
    root.classList.remove('is-loading');
    renderTable();
  }

  let alive = true;
  setText(status, 'Reading every comparison in the release.');
  load().then((d) => { if (alive) fill(d); }).catch((err: Error) => {
    if (!alive) return;
    root.classList.remove('is-loading');
    setText(status, `The sources could not be read: ${err.message}`);
    status.dataset.tone = 'fault';
  });
  renderTable();

  return () => {
    alive = false;
    Object.values(charts).forEach((c) => c.destroy());
    page.remove();
  };
}
