import { registerView } from '../../app/registry';
import { setQuery } from '../../app/router';
import type { Analytics, AppStat, DayCount, Grade, GradeCounts } from '../../engine/analytics-types';
import type { ComparisonDTO, OverviewDTO } from '../../engine/types';
import { h, setText, show } from '../../ui/dom';
import { checkGroup, popover, searchField, setButtonCount, toolButton } from '../../ui/table';
import { noteRelease } from './release';
import { categoryOf } from './board';
import { daysSince, gradeOf, loadComparison, loadOverview, onOverview } from './store';
import { bars, donut, dumbbell, GRADE_COLOURS, histogram, stackedBars, compact } from './viz/charts';
import { card, cardGrid, kpiCard, pageHeader, type KpiOpts } from './viz/kit';

const ROWS_KEY = 'formbench-board-rows';
const ROW_H = 20;
const GRADES: Grade[] = ['full', 'partial', 'none', 'untested'];
const GRADE_NAME: Record<Grade, string> = { full: 'Full', partial: 'Partial', none: 'None', untested: 'Untested' };
const RANK: Record<Grade, number> = { none: 0, untested: 0, partial: 1, full: 2 };

export const DASH_TABS = [
  { id: 'overview', label: 'Overview', icon: 'overview', href: '/dashboard' },
  { id: 'flows', label: 'Flows', icon: 'branch', href: '/dashboard/flows' },
  { id: 'history', label: 'History', icon: 'history', href: '/dashboard/history' },
  { id: 'rivals', label: 'Rivals', icon: 'compare', href: '/dashboard/rivals' },
  { id: 'sources', label: 'Sources', icon: 'bookmark', href: '/dashboard/sources' },
  { id: 'testing', label: 'Testing', icon: 'test', href: '/dashboard/testing' },
  { id: 'board', label: 'Board', icon: 'list', href: '/board' },
];

const zero = (): GradeCounts => ({ full: 0, partial: 0, none: 0, untested: 0 });

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function tally(map: Map<string, number>, key: string, n = 1): void {
  map.set(key, (map.get(key) ?? 0) + n);
}

function days(map: Map<string, number>): DayCount[] {
  return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([date, count]) => ({ date, count }));
}

function scoredRows(c: ComparisonDTO) {
  return c.rows.filter((r) => r.section === 'parity' && r.scored && !r.retired_in);
}

function pctOfScore(v: unknown): number | null {
  if (typeof v === 'number') return v;
  const p = (v as { pct?: unknown } | null)?.pct;
  return typeof p === 'number' ? p : null;
}

export async function demoAnalytics(): Promise<Analytics> {
  const o = await loadOverview();
  const comps = await Promise.all(o.board.map((b) => loadComparison(b.product).catch(() => null)));
  const total = { ...zero() };
  const changes = new Map<string, { count: number; up: number; down: number }>();
  const read = new Map<string, number>();
  const tested = new Map<string, number>();
  const kinds = new Map<string, number>();
  const publishers = new Map<string, number>();
  const ages = new Map<string, number>([['0-7 d', 0], ['8-30 d', 0], ['31-90 d', 0], ['91-180 d', 0], ['181 d+', 0]]);
  const flows = new Map<string, number>();
  const lanes = new Set<string>();
  let rows = 0;
  let cells = 0;
  let sources = 0;
  let gaps = 0;
  let probes = 0;
  const apps: AppStat[] = o.board.map((b, i) => {
    const c = comps[i];
    const grades = zero();
    let best: AppStat['best_rival'] = null;
    let appSources = 0;
    let appGaps = 0;
    let appProbes = 0;
    let oldest: string | null = null;
    if (c) {
      for (const lane of c.lanes) lanes.add(lane);
      for (const lane of c.rivals) {
        const p = pctOfScore(c.scores[lane]?.parity);
        if (p !== null && (!best || (best.parity ?? -1) < p)) best = { product: lane, name: c.lane_names?.[lane] ?? lane, parity: p };
      }
      const cat = categoryOf(b);
      for (const r of scoredRows(c)) {
        const g = gradeOf(r.grades[c.product]);
        grades[g] += 1;
        tally(flows, `${cat}\u0000form:${g}`);
        if (best) tally(flows, `form:${g}\u0000rival:${gradeOf(r.grades[best.product])}`);
      }
      for (const r of c.rows) {
        rows += 1;
        if (r.gap) appGaps += 1;
        if (r.probe) appProbes += 1;
        for (const lane of c.lanes) {
          const g = gradeOf(r.grades[lane]);
          total[g] += 1;
          cells += 1;
        }
        for (const ev of r.history ?? []) {
          if (!ev.date) continue;
          const d = ev.date.slice(0, 10);
          const cur = changes.get(d) ?? { count: 0, up: 0, down: 0 };
          cur.count += 1;
          const from = RANK[(ev.from as Grade) ?? 'untested'] ?? 0;
          const to = RANK[(ev.to as Grade) ?? 'untested'] ?? 0;
          if (to > from) cur.up += 1;
          else if (to < from) cur.down += 1;
          changes.set(d, cur);
        }
      }
      for (const s of c.sources) {
        appSources += 1;
        tally(kinds, s.kind || 'other');
        tally(publishers, s.publisher || 'Unknown');
        if (s.date_read) {
          tally(read, s.date_read.slice(0, 10));
          const age = daysSince(s.date_read) ?? 0;
          tally(ages, age <= 7 ? '0-7 d' : age <= 30 ? '8-30 d' : age <= 90 ? '31-90 d' : age <= 180 ? '91-180 d' : '181 d+');
        }
      }
      for (const t of Object.values(c.tested ?? {})) {
        if (!t?.date) continue;
        tally(tested, t.date.slice(0, 10));
        if (!oldest || t.date < oldest) oldest = t.date;
      }
    }
    sources += appSources;
    gaps += appGaps;
    probes += appProbes;
    return {
      product: b.product, name: b.name, category: categoryOf(b), hue: '', status: b.status,
      parity: b.parity, rank: b.rank, lanes: c?.lanes.length ?? 0, rows: b.rows,
      reference: b.reference, beyond: b.beyond, grades, untested: b.untested,
      sources: appSources, gaps: appGaps, probes: appProbes, tested_oldest: oldest, best_rival: best,
    };
  });
  const cats = new Map<string, AppStat[]>();
  for (const a of apps) cats.set(a.category, [...(cats.get(a.category) ?? []), a]);
  const sortCount = (m: Map<string, number>, key: string) => Array.from(m.entries()).sort((a, b) => b[1] - a[1]).map(([k, count]) => ({ [key]: k, count }));
  return {
    release: { version: o.release.version, released: (o.release as { released?: string }).released ?? '', methodology_version: (o.release as { methodology_version?: string }).methodology_version ?? '', previous: null },
    totals: { apps: apps.length, comparisons: comps.filter(Boolean).length, rows, cells, sources, gaps, probes, products: lanes.size, ...total },
    deltas: {},
    apps,
    categories: Array.from(cats.entries()).map(([category, list]) => ({
      category,
      apps: list.length,
      median_parity: median(list.map((a) => a.parity).filter((p): p is number => p !== null)),
      grades: list.reduce((g, a) => ({ full: g.full + a.grades.full, partial: g.partial + a.grades.partial, none: g.none + a.grades.none, untested: g.untested + a.grades.untested }), zero()),
    })),
    series: {
      grade_changes: Array.from(changes.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([date, v]) => ({ date, ...v })),
      sources_read: days(read),
      lanes_tested: days(tested),
    },
    sources: {
      by_kind: sortCount(kinds, 'kind') as { kind: string; count: number }[],
      by_publisher: sortCount(publishers, 'publisher') as { publisher: string; count: number }[],
      age_days: Array.from(ages.entries()).map(([bucket, count]) => ({ bucket, count })),
    },
    flows: Array.from(flows.entries()).map(([k, value]) => {
      const [from, to] = k.split('\u0000');
      return { from, to, value };
    }),
    rivals: [],
    testing: { sessions: 0, results: 0, by_outcome: [], by_app: [], per_day: [] },
  };
}

const dayFmt = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function dayLabel(iso: string): string {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) ? iso : dayFmt.format(t);
}

function window_<T extends DayCount>(series: T[], span: number | null, fill: (date: string) => T): T[] {
  if (!series.length) return [];
  const byDate = new Map(series.map((d) => [d.date, d]));
  const end = Date.parse(`${series[series.length - 1].date}T00:00:00Z`);
  const first = Date.parse(`${series[0].date}T00:00:00Z`);
  const start = span === null ? first : Math.min(end, end - (span - 1) * 86400000);
  const out: T[] = [];
  for (let t = start; t <= end; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    out.push(byDate.get(d) ?? fill(d));
  }
  return out;
}

function dayDelta(series: DayCount[]): KpiOpts['delta'] {
  if (series.length < 2) return null;
  const last = series[series.length - 1].count;
  const prev = series[series.length - 2].count;
  if (prev > 0) return { value: Math.round(((last - prev) / prev) * 1000) / 10, suffix: '% vs the day before' };
  return { value: last - prev, suffix: ' vs the day before' };
}

const RANGES = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
];

function mountDashboard(root: HTMLElement): { load: () => void } {
  let reserve = 47;
  try {
    reserve = Number(localStorage.getItem(ROWS_KEY)) || 47;
  } catch {
    reserve = 47;
  }
  const q = new URLSearchParams(location.search);
  let range = RANGES.some((r) => r.value === q.get('range')) ? q.get('range')! : '90';
  let search = (q.get('q') ?? '').toLowerCase();
  const cats = new Set<string>();
  let data: Analytics | null = null;

  const page = h('div', { class: 'page page-wide fb-db fb-dash' });
  root.appendChild(page);

  const filterBtn = toolButton('filter', 'Filter');
  const filterBody = h('div', { class: 'fb-pop-stack' });
  const rangeBtn = toolButton('clock', 'Date range');
  const rangeBody = h('fieldset', { class: 'fb-pop-group' }, h('legend', { class: 'fb-pop-title', text: 'Days shown' }),
    ...RANGES.map((r) => {
      const input = h('input', { type: 'radio', class: 'check', name: 'fb-dash-range', value: r.value, checked: r.value === range });
      input.addEventListener('change', () => {
        if (!input.checked) return;
        range = r.value;
        setQuery({ range: range === '90' ? null : range });
        setText(rangeBtn.querySelector('.fb-tb-label'), r.label);
        render();
      });
      return h('label', { class: 'fb-pop-row' }, input, h('span', { text: r.label }));
    }));
  setText(rangeBtn.querySelector('.fb-tb-label'), RANGES.find((r) => r.value === range)!.label);
  const searchBox = searchField('Search', (s) => {
    search = s;
    setQuery({ q: s || null });
    render();
  }, search);
  const moreBody = h('div', { class: 'fb-pop-group' },
    h('a', { class: 'fb-pop-row fb-pop-link', href: '/board' }, h('span', { text: 'Open the parity board' })),
    h('a', { class: 'fb-pop-row fb-pop-link', href: '/rankings' }, h('span', { text: 'Open the rankings' })),
    h('a', { class: 'fb-pop-row fb-pop-link', href: '/compare' }, h('span', { text: 'Compare apps side by side' })));
  const newMenu = h('div', { class: 'fb-pop-group' },
    h('a', { class: 'fb-pop-row fb-pop-link', href: '/test' }, h('span', { text: 'Start a test session' })),
    h('a', { class: 'fb-pop-row fb-pop-link', href: '/reports/new' }, h('span', { text: 'Report a problem' })),
    h('a', { class: 'fb-pop-row fb-pop-link', href: '/compare' }, h('span', { text: 'Propose a grade' })));
  const meta = h('p', { class: 'fb-dbhead-meta', text: '\u00a0' });
  pageHeader(page, {
    eyebrow: 'Dashboards',
    title: 'Benchmark overview',
    subtitle: 'Every Form app in the release, graded against the paid product it replaces and the open rivals in its lane.',
    meta,
    tabs: DASH_TABS,
    active: 'overview',
    toolbar: {
      filter: popover(filterBtn, filterBody, 'Filter'),
      dateRange: popover(rangeBtn, rangeBody, 'Date range'),
      search: searchBox.el,
      more: popover(toolButton('more', 'More'), moreBody, 'More'),
      primary: { label: 'New', href: '/test', menu: newMenu },
    },
  });

  const failed = h('p', { class: 'fb-dash-fail', hidden: true, text: 'The dashboard could not be loaded. It will try again when the engine answers.' });
  page.appendChild(failed);
  const kpis = cardGrid(page, { columns: 4 });
  const blank = (label: string, caption: string, spark = false): KpiOpts => ({ label, value: '\u00a0', caption, spark: spark ? [] : undefined });
  const k = {
    apps: kpiCard(kpis, blank('Form apps in the release', 'Count of Form apps')),
    cells: kpiCard(kpis, blank('Cells graded, every lane', 'Sum of cells')),
    sources: kpiCard(kpis, blank('Sources read', 'Sum of sources', true)),
    median: kpiCard(kpis, blank('Median parity', 'Median of Form app parity')),
    untested: kpiCard(kpis, blank('Untested cells', 'Sum of untested cells')),
    changes: kpiCard(kpis, blank('Grade changes', 'Sum of grade changes', true)),
    lanes: kpiCard(kpis, blank('Lanes tested', 'Sum of lane test dates', true)),
    gaps: kpiCard(kpis, blank('Gaps with a plan', 'Sum of gaps')),
    probes: kpiCard(kpis, blank('Rows with a probe', 'Sum of probes')),
    rows: kpiCard(kpis, blank('Rows', 'Sum of rows')),
    products: kpiCard(kpis, blank('Products compared', 'Count of lanes')),
  };
  const kids = Array.from(kpis.children) as HTMLElement[];
  kids[2].style.gridColumn = 'span 2';

  const grid = cardGrid(page, { columns: 4 });
  const tall = reserve * ROW_H;
  const c = {
    donut: donut(card(grid, { title: 'Cells by grade, every lane', span: 2 }), { data: [], centreLabel: 'Sum of cells', centreValue: '\u00a0', height: 260, label: 'Grade' }),
    hist: histogram(card(grid, { title: 'Parity distribution, Form apps', span: 2, note: 'apps per 10 points' }), { values: [], bins: 10, height: 260, min: 0, max: 100, label: 'Parity range', unit: 'apps' }),
    stacked: stackedBars(card(grid, { title: 'Grades per Form app, its own lane', span: 4 }), { categories: [], series: [], height: tall, orientation: 'h', label: 'Form app' }),
    parity: bars(card(grid, { title: 'Parity by Form app', span: 2 }), { data: [], height: tall, orientation: 'h', valueLabels: true, max: 100, format: (v) => `${v.toFixed(1)}%`, label: 'Form app' }),
    rival: dumbbell(card(grid, { title: 'Form app against its best rival', span: 2 }), { rows: [], height: tall, aName: 'Form app', bName: 'Best rival', label: 'Form app' }),
    read: bars(card(grid, { title: 'Sources read per day', span: 2 }), { data: [], height: 240, orientation: 'v', label: 'Day', unit: 'sources' }),
    changes: stackedBars(card(grid, { title: 'Grade changes per day', span: 2 }), { categories: [], series: [], height: 240, orientation: 'v', label: 'Day' }),
    category: bars(card(grid, { title: 'Median parity by category', span: 2 }), { data: [], height: 240, orientation: 'h', valueLabels: true, max: 100, format: (v) => `${v.toFixed(1)}%`, label: 'Category' }),
    age: bars(card(grid, { title: 'Lanes by days since tested', span: 2 }), { data: [], height: 240, orientation: 'v', valueLabels: true, label: 'Age', unit: 'lanes', format: (v) => String(Math.round(v)) }),
    perComp: bars(card(grid, { title: 'Sources per comparison', span: 2 }), { data: [], height: tall, orientation: 'h', valueLabels: true, label: 'Form app', unit: 'sources' }),
    kinds: donut(card(grid, { title: 'Sources by kind', span: 2 }), { data: [], centreLabel: 'Sum of sources', centreValue: '\u00a0', height: 260, label: 'Kind' }),
  };
  page.appendChild(h('div', { class: 'fb-kit-ghosts' },
    h('button', { type: 'button', class: 'fb-tb-btn', disabled: true, title: 'Coming later' }, h('span', { text: '+ Add a chart' })),
    h('button', { type: 'button', class: 'fb-tb-btn', disabled: true, title: 'Coming later' }, h('span', { text: '# Add a KPI' }))));

  const refilter = () => {
    setButtonCount(filterBtn, cats.size);
    render();
  };

  function render(): void {
    const a = data;
    if (!a) return;
    const catNames = a.categories.map((x) => x.category).sort();
    const sig = catNames.join('|');
    if (filterBody.dataset.sig !== sig) {
      filterBody.dataset.sig = sig;
      filterBody.replaceChildren(checkGroup('Category', catNames.map((n) => ({ value: n, label: n })), cats, refilter));
    }
    const apps = a.apps.filter((x) => (!cats.size || cats.has(x.category)) && (!search || `${x.name} ${x.product} ${x.category}`.toLowerCase().includes(search)));
    const span = range === 'all' ? null : Number(range);
    const read = window_(a.series.sources_read, span, (date) => ({ date, count: 0 }));
    const changes = window_(a.series.grade_changes, span, (date) => ({ date, count: 0, up: 0, down: 0 }));
    const lanes = window_(a.series.lanes_tested, span, (date) => ({ date, count: 0 }));
    const sum = (s: DayCount[]) => s.reduce((n, d) => n + d.count, 0);
    const label = RANGES.find((r) => r.value === range)!.label.toLowerCase();
    setText(meta, `Release ${a.release.version} · ${compact(a.totals.comparisons)} comparisons · ${compact(a.totals.rows)} rows · showing ${apps.length} of ${a.apps.length} Form apps`);

    const parities = apps.map((x) => x.parity).filter((p): p is number => p !== null);
    const med = median(parities);
    k.apps.update({ label: 'Form apps in the release', value: apps.length, caption: 'Count of Form apps' });
    k.cells.update({ label: 'Cells graded, every lane', value: a.totals.cells - a.totals.untested, caption: 'Sum of graded cells' });
    k.sources.update({ label: `Sources read, ${label}`, value: sum(read), caption: 'Sum of sources read', delta: dayDelta(read), spark: read.map((d) => d.count), sparkLabels: read.map((d) => dayLabel(d.date)) });
    k.median.update({ label: 'Median parity', value: med === null ? 'n/a' : `${med.toFixed(1)}%`, caption: 'Median of Form app parity' });
    k.untested.update({ label: 'Untested cells', value: apps.reduce((n, x) => n + x.untested, 0), caption: 'Sum of untested Form app cells' });
    k.changes.update({ label: `Grade changes, ${label}`, value: sum(changes), caption: 'Sum of grade changes', delta: dayDelta(changes), spark: changes.map((d) => d.count), sparkLabels: changes.map((d) => dayLabel(d.date)) });
    k.lanes.update({ label: `Lanes tested, ${label}`, value: sum(lanes), caption: 'Sum of lane test dates', delta: dayDelta(lanes), spark: lanes.map((d) => d.count), sparkLabels: lanes.map((d) => dayLabel(d.date)) });
    k.gaps.update({ label: 'Gaps with a plan', value: apps.reduce((n, x) => n + x.gaps, 0), caption: 'Sum of gaps' });
    k.probes.update({ label: 'Rows with a probe', value: apps.reduce((n, x) => n + x.probes, 0), caption: 'Sum of probes' });
    k.rows.update({ label: 'Rows', value: apps.reduce((n, x) => n + x.rows, 0), caption: 'Sum of rows' });
    k.products.update({ label: 'Products compared', value: a.totals.products, caption: 'Count of lanes' });

    c.donut.update({ data: GRADES.map((g) => ({ key: g, label: GRADE_NAME[g], value: a.totals[g], colour: GRADE_COLOURS[g] })), centreLabel: 'Sum of cells', centreValue: compact(a.totals.cells), height: 260, label: 'Grade' });
    c.hist.update({ values: parities, bins: 10, height: 260, min: 0, max: 100, label: 'Parity range', unit: 'apps' });
    const byParity = apps.slice().sort((x, y) => (y.parity ?? -1) - (x.parity ?? -1) || x.name.localeCompare(y.name));
    const tallH = Math.max(1, byParity.length) * ROW_H;
    c.stacked.update({ categories: byParity.map((x) => x.name), keys: byParity.map((x) => x.product), series: GRADES.map((g) => ({ key: g, label: GRADE_NAME[g], values: byParity.map((x) => x.grades[g]), colour: GRADE_COLOURS[g] })), height: tallH, orientation: 'h', label: 'Form app' });
    c.parity.update({ data: byParity.map((x) => ({ key: x.product, label: x.name, value: x.parity ?? 0, note: x.category })), height: tallH, orientation: 'h', valueLabels: true, max: 100, format: (v) => `${v.toFixed(1)}%`, label: 'Form app' });
    const byGap = apps.slice().sort((x, y) => ((y.parity ?? 0) - (y.best_rival?.parity ?? 0)) - ((x.parity ?? 0) - (x.best_rival?.parity ?? 0)) || x.name.localeCompare(y.name));
    c.rival.update({ rows: byGap.map((x) => ({ key: x.product, label: x.name, a: x.parity, b: x.best_rival?.parity ?? null, aLabel: x.parity === null ? 'n/a' : `${x.parity.toFixed(1)}%`, bLabel: x.best_rival ? `${x.best_rival.name}, ${x.best_rival.parity === null ? 'n/a' : `${x.best_rival.parity.toFixed(1)}%`}` : 'No rival' })), height: tallH, aName: 'Form app', bName: 'Best rival', label: 'Form app' });
    c.read.update({ data: read.map((d) => ({ key: d.date, label: dayLabel(d.date), value: d.count })), height: 240, orientation: 'v', label: 'Day', unit: 'sources' });
    c.changes.update({ categories: changes.map((d) => dayLabel(d.date)), keys: changes.map((d) => d.date), series: [
      { key: 'up', label: 'Raised', values: changes.map((d) => d.up), colour: GRADE_COLOURS.full },
      { key: 'down', label: 'Lowered', values: changes.map((d) => d.down), colour: GRADE_COLOURS.none },
      { key: 'other', label: 'Other', values: changes.map((d) => d.count - d.up - d.down), colour: GRADE_COLOURS.untested },
    ], height: 240, orientation: 'v', label: 'Day' });
    const shownCats = a.categories.filter((x) => !cats.size || cats.has(x.category)).sort((x, y) => (y.median_parity ?? 0) - (x.median_parity ?? 0));
    c.category.update({ data: shownCats.map((x) => ({ key: x.category, label: x.category, value: x.median_parity ?? 0, note: `${x.apps} Form apps` })), height: 240, orientation: 'h', valueLabels: true, max: 100, format: (v) => `${v.toFixed(1)}%`, label: 'Category' });
    const ages = new Map<string, number>([['Today', 0], ['1-7 d', 0], ['8-30 d', 0], ['31-90 d', 0], ['91 d+', 0]]);
    for (const d of a.series.lanes_tested) {
      const age = daysSince(d.date) ?? 0;
      tally(ages, age === 0 ? 'Today' : age <= 7 ? '1-7 d' : age <= 30 ? '8-30 d' : age <= 90 ? '31-90 d' : '91 d+', d.count);
    }
    c.age.update({ data: Array.from(ages.entries()).map(([bucket, n]) => ({ key: bucket, label: bucket, value: n, colour: bucket === '31-90 d' || bucket === '91 d+' ? GRADE_COLOURS.partial : undefined, note: bucket === '31-90 d' || bucket === '91 d+' ? 'Stale: older than 30 days' : undefined })), height: 240, orientation: 'v', valueLabels: true, label: 'Age', unit: 'lanes', format: (v) => String(Math.round(v)) });
    const bySources = apps.slice().sort((x, y) => y.sources - x.sources || x.name.localeCompare(y.name));
    c.perComp.update({ data: bySources.map((x) => ({ key: x.product, label: x.name, value: x.sources })), height: Math.max(1, bySources.length) * ROW_H, orientation: 'h', valueLabels: true, label: 'Form app', unit: 'sources' });
    const kinds = a.sources.by_kind.slice(0, 7);
    const rest = a.sources.by_kind.slice(7).reduce((n, x) => n + x.count, 0);
    c.kinds.update({ data: [...kinds.map((x) => ({ key: x.kind, label: x.kind, value: x.count })), ...(rest ? [{ key: 'other-kinds', label: 'Other', value: rest }] : [])], centreLabel: 'Sum of sources', centreValue: compact(a.totals.sources), height: 260, label: 'Kind' });
  }

  let pending: Promise<void> | null = null;
  const fetch = () => {
    if (pending) return pending;
    pending = demoAnalytics()
      .then((a) => {
        data = a;
        show(failed, false);
        render();
      })
      .catch(() => show(failed, data === null))
      .finally(() => {
        pending = null;
      });
    return pending;
  };
  onOverview((ov: OverviewDTO) => {
    noteRelease(ov.release);
    void fetch();
  });
  let first = true;
  return {
    load() {
      if (first || !data) void fetch();
      first = false;
    },
  };
}

export function registerDashboard(): void {
  let dash: { load: () => void } | null = null;
  registerView({
    id: 'dashboard',
    path: '/dashboard',
    nav: 'board',
    title: () => 'Benchmark overview',
    mount: (root) => {
      dash = mountDashboard(root);
    },
    enter: () => dash?.load(),
  });
}
