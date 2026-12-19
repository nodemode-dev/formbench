import './history.css';
import type { Analytics, DayCount, Grade } from '../../engine/analytics-types';
import type { ComparisonDTO, OverviewDTO } from '../../engine/types';
import { navigate, setQuery } from '../../app/router';
import { h, keyed, setAttr, setText, show, toggle } from '../../ui/dom';
import { bars, stackedBars, type Chart, type BarsOpts, type StackedOpts as StackOpts } from '../../ui/charts';
import { card, cardGrid, kpiCard, legendChips, section } from '../../ui/dashkit';
import { dashScaffold } from './tabs';
import { debounce, GRADE_LABEL, loadComparison, loadOverview, onComparison, onRelease } from '../parity/store';

type Gran = 'day' | 'week' | 'month';
type Span = 'all' | '90d' | '30d';
type Kind = 'up' | 'down' | 'new';

interface Change {
  key: string;
  date: string;
  product: string;
  app: string;
  row: string;
  feature: string;
  lane: string;
  laneName: string;
  from: Grade;
  to: Grade;
  kind: Kind;
  reason: string;
  proposal: string;
  hay: string;
}

interface Data {
  analytics: Analytics;
  changes: Change[];
}

const RANK: Record<Grade, number> = { untested: 0, none: 1, partial: 2, full: 3 };
const GRAN_LABEL: Record<Gran, string> = { day: 'Day', week: 'Week', month: 'Month' };
const GRAN_UNIT: Record<Gran, string> = { day: 'day', week: 'week', month: 'month' };
const SPAN_LABEL: Record<Span, string> = { all: 'All time', '90d': 'Past 90 days', '30d': 'Past 30 days' };
const SPANS: Span[] = ['all', '90d', '30d'];
const GRANS: Gran[] = ['day', 'week', 'month'];
const MAX_BUCKETS: Record<Gran, number> = { day: 120, week: 104, month: 240 };
const KIND_LABEL: Record<Kind | 'all', string> = { all: 'All changes', up: 'Upgrades', down: 'Downgrades', new: 'Newly graded' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PAGE = 50;

function gradeOf(v: unknown): Grade {
  return v === 'full' || v === 'partial' || v === 'none' ? v : 'untested';
}

function kindOf(from: Grade, to: Grade): Kind {
  if (from === 'untested' && to !== 'untested') return 'new';
  return RANK[to] > RANK[from] ? 'up' : 'down';
}

function day(s: string | null | undefined): string | null {
  const d = (s ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

function utc(d: string): number {
  return Date.parse(`${d}T00:00:00Z`);
}

function iso(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

function bucketOf(d: string, g: Gran): string {
  if (g === 'day') return d;
  if (g === 'month') return `${d.slice(0, 7)}-01`;
  const t = utc(d);
  const dow = (new Date(t).getUTCDay() + 6) % 7;
  return iso(t - dow * 86400000);
}

function bucketLabel(b: string, g: Gran): string {
  const m = MONTHS[Number(b.slice(5, 7)) - 1];
  if (g === 'month') return `${m} ${b.slice(0, 4)}`;
  const label = `${m} ${Number(b.slice(8, 10))}`;
  return g === 'week' ? `Wk ${label}` : label;
}

function bucketsBetween(start: string, end: string, g: Gran): string[] {
  const out: string[] = [];
  let t = utc(bucketOf(start, g));
  const last = utc(bucketOf(end, g));
  while (t <= last && out.length < 40000) {
    const b = iso(t);
    out.push(b);
    if (g === 'day') t += 86400000;
    else if (g === 'week') t += 7 * 86400000;
    else {
      const d = new Date(t);
      t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    }
  }
  return out;
}

function sumBy<T>(items: T[], dateOf: (t: T) => string, valueOf: (t: T) => number, buckets: string[], g: Gran, from: string): number[] {
  const index = new Map(buckets.map((b, i) => [b, i]));
  const out = buckets.map(() => 0);
  for (const it of items) {
    const d = dateOf(it);
    if (d < from) continue;
    const i = index.get(bucketOf(d, g));
    if (i !== undefined) out[i] += valueOf(it);
  }
  return out;
}

type Progress = (overview: OverviewDTO, comparisons: ComparisonDTO[], total: number) => void;

async function loadAll(fresh: boolean, progress?: Progress): Promise<{ overview: OverviewDTO; comparisons: ComparisonDTO[] }> {
  const overview = await loadOverview(fresh);
  const got: ComparisonDTO[] = [];
  const total = overview.board.length;
  await Promise.allSettled(overview.board.map((b) => loadComparison(b.product, fresh).then((c) => {
    got.push(c);
    progress?.(overview, got.slice(), total);
  })));
  return { overview, comparisons: got };
}

function changesOf(overview: OverviewDTO, comparisons: ComparisonDTO[]): Change[] {
  const names = new Map(overview.board.map((b) => [b.product, b.name]));
  const out: Change[] = [];
  for (const c of comparisons) {
    const app = names.get(c.product) ?? c.product;
    for (const r of c.rows) {
      r.history.forEach((e, i) => {
        const date = day(e.date);
        if (!date || !e.lane) return;
        const from = gradeOf(e.from);
        const to = gradeOf(e.to);
        if (from === to) return;
        const laneName = c.lane_names?.[e.lane] ?? e.lane;
        const reason = e.reason ?? '';
        const proposal = e.proposal ?? '';
        out.push({
          key: `${c.product}|${r.id}|${e.lane}|${date}|${i}`,
          date, product: c.product, app, row: r.id, feature: r.feature, lane: e.lane, laneName,
          from, to, kind: kindOf(from, to), reason, proposal,
          hay: `${app} ${c.product} ${r.id} ${r.feature} ${e.lane} ${laneName} ${reason} ${proposal}`.toLowerCase(),
        });
      });
    }
  }
  out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.app.localeCompare(b.app) || a.row.localeCompare(b.row, undefined, { numeric: true })));
  return out;
}

function sparse(map: Map<string, number>): DayCount[] {
  return [...map].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, count]) => ({ date, count }));
}

export async function demoAnalytics(fresh = false): Promise<Analytics> {
  const { overview, comparisons } = await loadAll(fresh);
  return analyticsFrom(overview, comparisons, changesOf(overview, comparisons));
}

function analyticsFrom(overview: OverviewDTO, comparisons: ComparisonDTO[], changes: Change[]): Analytics {
  const gc = new Map<string, { count: number; up: number; down: number }>();
  for (const c of changes) {
    const v = gc.get(c.date) ?? { count: 0, up: 0, down: 0 };
    v.count += 1;
    if (RANK[c.to] > RANK[c.from]) v.up += 1;
    else v.down += 1;
    gc.set(c.date, v);
  }
  const seen = new Set<string>();
  const sources = new Map<string, number>();
  const lanes = new Map<string, number>();
  const grades = { full: 0, partial: 0, none: 0, untested: 0 };
  let rows = 0;
  let cells = 0;
  for (const c of comparisons) {
    for (const s of c.sources) {
      const d = day(s.date_read);
      const k = s.url || `${c.product}:${s.id}`;
      if (!d || seen.has(k)) continue;
      seen.add(k);
      sources.set(d, (sources.get(d) ?? 0) + 1);
    }
    for (const t of Object.values(c.tested ?? {})) {
      const d = day(t?.date);
      if (d) lanes.set(d, (lanes.get(d) ?? 0) + 1);
    }
    rows += c.rows.length;
    for (const r of c.rows) for (const cell of Object.values(r.grades)) {
      cells += 1;
      grades[gradeOf(cell.grade)] += 1;
    }
  }
  const rel = overview.release;
  return {
    release: { version: rel.version, released: rel.released, methodology_version: rel.methodology_version, previous: null },
    totals: { apps: overview.board.length, comparisons: comparisons.length, rows, cells, sources: seen.size, gaps: 0, probes: 0, products: rel.counts.products, ...grades },
    deltas: {},
    apps: [],
    categories: [],
    series: {
      grade_changes: [...gc].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, v]) => ({ date, ...v })),
      sources_read: sparse(sources),
      lanes_tested: sparse(lanes),
    },
    sources: { by_kind: [], by_publisher: [], age_days: [] },
    flows: [],
    rivals: [],
    testing: { sessions: 0, results: 0, by_outcome: [], by_app: [], per_day: [] },
  };
}

function dataOf(overview: OverviewDTO, comparisons: ComparisonDTO[]): Data {
  const changes = changesOf(overview, comparisons);
  return { analytics: analyticsFrom(overview, comparisons, changes), changes };
}

async function loadData(fresh: boolean, partial: (make: () => Data, done: number, total: number) => void): Promise<Data> {
  const { overview, comparisons } = await loadAll(fresh, (o, cs, total) => partial(() => dataOf(o, cs), cs.length, total));
  return dataOf(overview, comparisons);
}

function readParam<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const v = new URLSearchParams(location.search).get(name);
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function segmented<T extends string>(label: string, values: readonly T[], names: Record<T, string>, current: T, onPick: (v: T) => void): { el: HTMLElement; set: (v: T) => void } {
  const buttons = values.map((v) => h('button', { type: 'button', role: 'tab', 'data-value': v, text: names[v] }));
  const el = h('div', { class: 'hist-views', role: 'tablist', 'aria-label': label }, buttons);
  const set = (v: T) => {
    buttons.forEach((b) => {
      const on = b.dataset.value === v;
      setAttr(b, 'aria-selected', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
  };
  el.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button[data-value]');
    if (!b) return;
    set(b.dataset.value as T);
    onPick(b.dataset.value as T);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = buttons.findIndex((b) => b.getAttribute('aria-selected') === 'true');
    const next = buttons[(i + (e.key === 'ArrowRight' ? 1 : buttons.length - 1)) % buttons.length];
    next.focus();
    next.click();
  });
  set(current);
  return { el, set };
}

function rowFor(c: Change): HTMLElement {
  const href = `/compare/${encodeURIComponent(c.product)}?row=${encodeURIComponent(c.row)}`;
  return h('tr', { class: 'hist-row', 'data-kind': c.kind },
    h('td', { class: 'hist-date' }, h('time', { datetime: c.date, text: `${bucketLabel(c.date, 'day')}, ${c.date.slice(0, 4)}` })),
    h('td', { class: 'hist-app', text: c.app }),
    h('td', { class: 'hist-feature' }, h('a', { href, class: 'hist-link' }, h('span', { class: 'hist-feat', text: c.feature }), h('span', { class: 'hist-id', text: c.row }))),
    h('td', { class: 'hist-lane', text: c.laneName }),
    h('td', { class: 'hist-grade' }, gradePill(c.from)),
    h('td', { class: 'hist-grade' }, h('span', { class: 'hist-arrow', 'aria-hidden': 'true', 'data-kind': c.kind, text: c.kind === 'down' ? '\u2193' : '\u2191' }), gradePill(c.to)),
    h('td', { class: 'hist-reason', title: c.reason, text: c.reason }),
    h('td', { class: 'hist-proposal', title: c.proposal, text: c.proposal }));
}

function gradePill(g: Grade): HTMLElement {
  return h('span', { class: 'pill', 'data-grade': g, text: GRADE_LABEL[g] });
}

export function mount(root: HTMLElement): () => void {
  let gran: Gran = readParam('view', GRANS, 'day');
  let span: Span = readParam('range', SPANS, 'all');
  let kind: Kind | 'all' = 'all';
  let app = '';
  let query = '';
  let limit = PAGE;
  let data: Data | null = null;
  let disposed = false;
  let filterTarget: HTMLElement | null = null;
  const onSearch = debounce(() => {
    limit = PAGE;
    paintTable();
  }, 120);

  const { page } = dashScaffold(root, 'history', {
    title: 'History',
    subtitle: 'Every grade change, source read and lane test in the parity release, by day, week or month.',
    toolbar: {
      filter: () => {
        filterTarget?.scrollIntoView({ block: 'center' });
        filterTarget?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
      },
      dateRange: {
        options: SPANS.map((id) => ({ id, label: SPAN_LABEL[id] })),
        value: span,
        onChange: (id) => {
          span = id as Span;
          setQuery({ range: span === 'all' ? null : span });
          limit = PAGE;
          paint();
        },
      },
      search: {
        placeholder: 'Search changes',
        onInput: (q) => {
          query = q.toLowerCase();
          onSearch();
        },
      },
      primary: {
        label: 'New',
        onClick: () => navigate('/test'),
        menu: [
          { label: 'New test session', icon: 'testing', onClick: () => navigate('/test') },
          { label: 'Compare apps', icon: 'rivals', onClick: () => navigate('/compare') },
          { label: 'New report', icon: 'bug', onClick: () => navigate('/reports/new') },
        ],
      },
    },
  });
  page.classList.add('hist');

  const activity = section(page, {
    title: 'Activity',
    tabs: GRANS.map((id) => ({ id, label: GRAN_LABEL[id], icon: 'calendar' })),
    active: gran,
    onTab: (id) => {
      gran = id as Gran;
      setQuery({ view: gran === 'day' ? null : gran });
      paint();
    },
  });
  const stamp = h('p', { class: 'hist-stamp', text: '\u00a0' });
  activity.appendChild(stamp);

  const kgrid = cardGrid(activity, { columns: 3 });
  const blank = { value: '\u00a0', caption: '\u00a0', delta: null, spark: [] as number[] };
  const kpis = {
    changes: kpiCard(kgrid, { label: 'Grade changes this release', ...blank }),
    up: kpiCard(kgrid, { label: 'Upgrades', ...blank }),
    down: kpiCard(kgrid, { label: 'Downgrades', ...blank }),
    fresh: kpiCard(kgrid, { label: 'Cells newly graded', ...blank }),
    sources: kpiCard(kgrid, { label: 'Sources read', ...blank }),
    lanes: kpiCard(kgrid, { label: 'Lanes tested', ...blank }),
  };

  const charts: Chart<unknown>[] = [];
  const grid = cardGrid(activity, { columns: 2 });
  const gcBody = card(grid, { title: 'Grade changes, up and down', span: 2 });
  const gcMeta = h('div', { class: 'hist-chart-meta' }, h('span', { class: 'hist-chart-note', text: '\u00a0' }));
  gcBody.appendChild(gcMeta);
  legendChips(gcMeta, { items: [{ key: 'up', label: 'Moved up', color: 'var(--fb-series-1, var(--accent))' }, { key: 'down', label: 'Moved down', color: 'var(--fb-series-2, var(--fault))' }] });
  const emptyStack: StackOpts = { categories: [], series: [{ key: 'up', label: 'Moved up', values: [] }, { key: 'down', label: 'Moved down', values: [] }], height: 260 };
  const gcHost = h('div', { class: 'hist-chart' });
  gcBody.appendChild(gcHost);
  const changesChart = stackedBars(gcHost, emptyStack);

  const srcBody = card(grid, { title: 'Sources read' });
  const srcNote = h('div', { class: 'hist-chart-note', text: '\u00a0' });
  const srcHost = h('div', { class: 'hist-chart' });
  srcBody.append(srcNote, srcHost);
  const emptyBars: BarsOpts = { data: [], height: 200, orientation: 'v' };
  const srcChart = bars(srcHost, emptyBars);

  const laneBody = card(grid, { title: 'Lanes tested' });
  const laneNote = h('div', { class: 'hist-chart-note', text: '\u00a0' });
  const laneHost = h('div', { class: 'hist-chart' });
  laneBody.append(laneNote, laneHost);
  const laneChart = bars(laneHost, emptyBars);

  const appBody = card(grid, { title: 'Grade changes by app, top 12', span: 2 });
  const appHost = h('div', { class: 'hist-chart' });
  appBody.appendChild(appHost);
  const appChart = bars(appHost, { data: [], height: 12 * 24, orientation: 'h', valueLabels: true });
  charts.push(changesChart as Chart<unknown>, srcChart as Chart<unknown>, laneChart as Chart<unknown>, appChart as Chart<unknown>);

  const tgrid = cardGrid(page, { columns: 1 });
  const tBody = card(tgrid, { title: 'Recent changes' });
  const kinds = segmented('Change kind', ['all', 'up', 'down', 'new'] as const, KIND_LABEL, kind, (v) => {
    kind = v;
    limit = PAGE;
    paintTable();
  });
  kinds.el.classList.add('hist-kinds');
  const appSel = h('select', { class: 'hist-select', 'aria-label': 'App' }, h('option', { value: '', text: 'All apps' }));
  const count = h('span', { class: 'hist-count', 'aria-live': 'polite', text: 'Loading changes' });
  tBody.appendChild(h('div', { class: 'hist-tools' }, kinds.el, appSel, count));
  filterTarget = kinds.el;
  const tbody = h('tbody', {});
  const table = h('table', { class: 'hist-table' },
    h('thead', {}, h('tr', {}, ['Date', 'App', 'Row', 'Lane', 'From', 'To', 'Reason', 'Proposal'].map((t) => h('th', { scope: 'col', text: t })))),
    tbody);
  const more = h('button', { type: 'button', class: 'btn hist-more', hidden: true, text: 'Show more' });
  tBody.append(h('div', { class: 'hist-scroll' }, table), more);

  appSel.addEventListener('change', () => {
    app = appSel.value;
    limit = PAGE;
    paintTable();
  });
  more.addEventListener('click', () => {
    limit += PAGE;
    paintTable();
  });

  function windowStart(end: string, all: string): string {
    if (span === 'all') return all;
    const s = iso(utc(end) - (parseInt(span, 10) - 1) * 86400000);
    return s > all ? s : all;
  }

  function bounds(d: Data): { start: string; end: string; buckets: string[]; clipped: boolean } {
    const s = d.analytics.series;
    const dates = [...s.grade_changes, ...s.sources_read, ...s.lanes_tested].map((x) => x.date).filter((x) => day(x));
    const rel = day(d.analytics.release.released);
    const first = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : rel ?? iso(Date.now());
    let end = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : first;
    if (rel && rel > end) end = rel;
    const start = windowStart(end, first);
    const all = bucketsBetween(start, end, gran);
    const cap = MAX_BUCKETS[gran];
    if (all.length <= cap) return { start, end, buckets: all, clipped: false };
    const buckets = all.slice(-cap);
    return { start: buckets[0], end, buckets, clipped: true };
  }

  function deltaOf(values: number[]): { value: number; suffix: string } | null {
    if (values.length < 2) return null;
    const cur = values[values.length - 1];
    const prev = values[values.length - 2];
    const unit = GRAN_UNIT[gran];
    if (prev > 0) return { value: Math.round(((cur - prev) / prev) * 100), suffix: `% vs the ${unit} before` };
    if (cur === 0) return null;
    return { value: cur, suffix: `vs the ${unit} before` };
  }

  function inSpan(d: Data): Change[] {
    const { start } = bounds(d);
    return d.changes.filter((c) => c.date >= start);
  }

  function paint(): void {
    if (!data) return;
    const d = data;
    const { start, end, buckets, clipped } = bounds(d);
    const years = gran !== 'month' && buckets.length > 0 && buckets[0].slice(0, 4) !== buckets[buckets.length - 1].slice(0, 4);
    const labels = buckets.map((b) => (years ? `${bucketLabel(b, gran)} ${b.slice(0, 4)}` : bucketLabel(b, gran)));
    const s = d.analytics.series;
    const total = sumBy(s.grade_changes, (x) => x.date, (x) => x.count, buckets, gran, start);
    const ups = sumBy(s.grade_changes, (x) => x.date, (x) => x.up, buckets, gran, start);
    const downs = sumBy(s.grade_changes, (x) => x.date, (x) => x.down, buckets, gran, start);
    const src = sumBy(s.sources_read, (x) => x.date, (x) => x.count, buckets, gran, start);
    const lanes = sumBy(s.lanes_tested, (x) => x.date, (x) => x.count, buckets, gran, start);
    const of = (k: Kind) => sumBy(d.changes.filter((c) => c.kind === k), (c) => c.date, () => 1, buckets, gran, start);
    const upg = of('up');
    const dng = of('down');
    const fresh = of('new');
    const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
    const unit = GRAN_UNIT[gran];
    const version = d.analytics.release.version;
    kpis.changes.update({ label: `Grade changes, release ${version}`, value: sum(total), caption: 'Sum of grade changes', delta: deltaOf(total), spark: total });
    kpis.up.update({ label: 'Upgrades', value: sum(upg), caption: 'Sum of graded cells moved up', delta: deltaOf(upg), spark: upg });
    kpis.down.update({ label: 'Downgrades', value: sum(dng), caption: 'Sum of cells moved down or ungraded', delta: deltaOf(dng), spark: dng });
    kpis.fresh.update({ label: 'Cells newly graded', value: sum(fresh), caption: 'Sum of untested cells given a grade', delta: deltaOf(fresh), spark: fresh });
    kpis.sources.update({ label: 'Sources read', value: sum(src), caption: 'Sum of sources by date read', delta: deltaOf(src), spark: src });
    kpis.lanes.update({ label: 'Lanes tested', value: sum(lanes), caption: 'Sum of lanes by test date', delta: deltaOf(lanes), spark: lanes });
    const range = `${bucketLabel(start, 'day')}, ${start.slice(0, 4)} to ${bucketLabel(end, 'day')}, ${end.slice(0, 4)}`;
    const shown = `${buckets.length} ${unit}${buckets.length === 1 ? '' : 's'}`;
    setText(stamp, clipped ? `${range} \u00b7 the last ${shown}; Month covers all time` : `${range} \u00b7 ${shown}`);
    setText(gcMeta.querySelector('.hist-chart-note'), `Per ${unit}`);
    setText(srcNote, `Per ${unit}, by the date each source was read`);
    setText(laneNote, `Per ${unit}, by the date each lane was last tested`);
    changesChart.update({ categories: labels, series: [{ key: 'up', label: 'Moved up', values: ups }, { key: 'down', label: 'Moved down', values: downs }], height: 260 });
    srcChart.update({ data: labels.map((label, i) => ({ label, value: src[i] })), height: 200, orientation: 'v' });
    laneChart.update({ data: labels.map((label, i) => ({ label, value: lanes[i] })), height: 200, orientation: 'v' });
    const perApp = new Map<string, number>();
    for (const c of inSpan(d)) perApp.set(c.app, (perApp.get(c.app) ?? 0) + 1);
    const top = [...perApp].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12);
    appChart.update({ data: top.map(([label, value]) => ({ label, value })), height: 12 * 24, orientation: 'h', valueLabels: true });
    paintTable();
  }

  function paintTable(): void {
    if (!data) return;
    const all = inSpan(data);
    const list = all.filter((c) => (kind === 'all' || c.kind === kind) && (!app || c.product === app) && (!query || c.hay.includes(query)));
    const shown = list.slice(0, limit);
    keyed(tbody, shown, { key: (c) => c.key, create: rowFor });
    const n = list.length;
    setText(count, n === all.length ? `${n.toLocaleString('en-US')} changes` : `${n.toLocaleString('en-US')} of ${all.length.toLocaleString('en-US')} changes`);
    show(more, n > shown.length);
    setText(more, `Show ${Math.min(PAGE, n - shown.length)} more of ${(n - shown.length).toLocaleString('en-US')}`);
    toggle(table, 'is-empty', n === 0);
  }

  function fillApps(d: Data): void {
    const apps = new Map<string, string>();
    for (const c of d.changes) apps.set(c.product, c.app);
    const items = [{ id: '', name: 'All apps' }, ...[...apps].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))];
    keyed(appSel, items, {
      key: (i) => i.id || '*',
      create: (i) => h('option', { value: i.id, text: i.name }),
    });
    appSel.value = apps.has(app) ? app : '';
    app = appSel.value;
  }

  let loading = false;
  function load(fresh: boolean): void {
    if (loading) return;
    loading = true;
    toggle(page, 'is-refreshing', true);
    let partial: { make: () => Data; done: number; total: number } | null = null;
    const flush = debounce(() => {
      if (disposed || !loading || !partial) return;
      data = partial.make();
      fillApps(data);
      paint();
      setText(count, `Reading ${partial.done} of ${partial.total} apps`);
    }, 300);
    loadData(fresh, (make, done, total) => {
      partial = { make, done, total };
      flush();
    })
      .then((d) => {
        if (disposed) return;
        loading = false;
        data = d;
        fillApps(d);
        paint();
      })
      .catch((err: unknown) => {
        if (!disposed) setText(count, `Could not load the history: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        loading = false;
        toggle(page, 'is-refreshing', false);
      });
  }

  const reload = debounce(() => load(true), 400);
  const offRelease = onRelease(() => reload());
  const offComparison = onComparison(() => reload());
  load(false);

  return () => {
    disposed = true;
    offRelease();
    offComparison();
    for (const c of charts) c.destroy();
    page.remove();
  };
}
