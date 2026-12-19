import './dashboard.css';
import { registerView } from '../../app/registry';
import { navigate, setQuery } from '../../app/router';
import type { Analytics, AppStat, DayCount, Grade, GradeCounts } from '../../engine/analytics-types';
import type { ComparisonDTO, OverviewDTO } from '../../engine/types';
import { h, setAttr, setText, show } from '../../ui/dom';
import { card, cardGrid, kpiCard, type KpiOpts } from '../../ui/dashkit';
import { openPopover } from '../../ui/overlay';
import { checkGroup } from '../../ui/table';
import { dashScaffold } from '../dashboards/tabs';
import { categoryOf } from './board';
import { noteRelease } from './release';
import { daysSince, gradeOf, loadComparison, loadOverview, onOverview } from './store';
import { bars, compact, donut, dumbbell, GRADE_COLOURS, histogram, stackedBars } from './viz/charts';

const ROWS_KEY = 'formbench-board-rows';
const ROW_H = 20;
const POOL = 6;
const GRADES: Grade[] = ['full', 'partial', 'none', 'untested'];
const GRADE_NAME: Record<Grade, string> = { full: 'Full', partial: 'Partial', none: 'None', untested: 'Untested' };
const RANK: Record<string, number> = { none: 0, untested: 0, partial: 1, full: 2 };

interface OverviewProduct {
  id: string;
  official: { full: number; partial: number; none: number; untested: number; pct: number | null } | null;
  best_rival: { name: string; pct: number } | null;
}
type OverviewFull = OverviewDTO & { products?: OverviewProduct[] };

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

function pctOfScore(v: unknown): number | null {
  if (typeof v === 'number') return v;
  const p = (v as { pct?: unknown } | null)?.pct;
  return typeof p === 'number' ? p : null;
}

export function buildAnalytics(o: OverviewFull, comps: (ComparisonDTO | null)[]): Analytics {
  const products = new Map((o.products ?? []).map((p) => [p.id, p]));
  const total = zero();
  const changes = new Map<string, { count: number; up: number; down: number }>();
  const read = new Map<string, number>();
  const tested = new Map<string, number>();
  const kinds = new Map<string, number>();
  const publishers = new Map<string, number>();
  const ages = new Map<string, number>([['0-7 d', 0], ['8-30 d', 0], ['31-90 d', 0], ['91-180 d', 0], ['181 d+', 0]]);
  const flows = new Map<string, number>();
  const lanes = new Set<string>();
  let cells = 0;
  let sources = 0;
  let gaps = 0;
  let probes = 0;
  const apps: AppStat[] = o.board.map((b, i) => {
    const c = comps[i];
    const p = products.get(b.product);
    const grades = zero();
    if (p?.official) for (const g of GRADES) grades[g] = p.official[g] ?? 0;
    let best: AppStat['best_rival'] = p?.best_rival ? { product: p.best_rival.name, name: p.best_rival.name, parity: p.best_rival.pct } : null;
    let appSources = 0;
    let appGaps = 0;
    let appProbes = 0;
    let oldest: string | null = null;
    if (c) {
      for (const lane of c.lanes) lanes.add(lane);
      let bestLane: string | null = null;
      for (const lane of c.rivals) {
        const v = pctOfScore(c.scores[lane]?.parity);
        if (v !== null && (bestLane === null || (best?.parity ?? -1) < v)) {
          bestLane = lane;
          best = { product: lane, name: c.lane_names?.[lane] ?? lane, parity: v };
        }
      }
      const cat = categoryOf(b);
      const fromCells = zero();
      for (const r of c.rows) {
        if (r.gap) appGaps += 1;
        if (r.probe) appProbes += 1;
        for (const lane of c.lanes) {
          total[gradeOf(r.grades[lane])] += 1;
          cells += 1;
        }
        if (r.section === 'parity' && r.scored && !r.retired_in) {
          const g = gradeOf(r.grades[c.product]);
          fromCells[g] += 1;
          tally(flows, `${cat}\u0000form:${g}`);
          if (bestLane) tally(flows, `form:${g}\u0000rival:${gradeOf(r.grades[bestLane])}`);
        }
        for (const ev of r.history ?? []) {
          if (!ev.date) continue;
          const d = ev.date.slice(0, 10);
          const cur = changes.get(d) ?? { count: 0, up: 0, down: 0 };
          cur.count += 1;
          const from = RANK[ev.from ?? 'untested'] ?? 0;
          const to = RANK[ev.to ?? 'untested'] ?? 0;
          if (to > from) cur.up += 1;
          else if (to < from) cur.down += 1;
          changes.set(d, cur);
        }
      }
      if (!p?.official) Object.assign(grades, fromCells);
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
  const rel = o.release as unknown as { version: string; released?: string; methodology_version?: string };
  return {
    release: { version: rel.version, released: rel.released ?? '', methodology_version: rel.methodology_version ?? '', previous: null },
    totals: { apps: apps.length, comparisons: comps.filter(Boolean).length, rows: apps.reduce((n, a) => n + a.rows, 0), cells, sources, gaps, probes, products: lanes.size, ...total },
    deltas: {},
    apps,
    categories: Array.from(cats.entries()).map(([category, list]) => ({
      category,
      apps: list.length,
      median_parity: median(list.map((a) => a.parity).filter((v): v is number => v !== null)),
      grades: list.reduce((g, a) => ({ full: g.full + a.grades.full, partial: g.partial + a.grades.partial, none: g.none + a.grades.none, untested: g.untested + a.grades.untested }), zero()),
    })),
    series: {
      grade_changes: Array.from(changes.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([date, v]) => ({ date, ...v })),
      sources_read: days(read),
      lanes_tested: days(tested),
    },
    sources: {
      by_kind: Array.from(kinds.entries()).sort((a, b) => b[1] - a[1]).map(([kind, count]) => ({ kind, count })),
      by_publisher: Array.from(publishers.entries()).sort((a, b) => b[1] - a[1]).map(([publisher, count]) => ({ publisher, count })),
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

export async function demoAnalytics(onProgress?: (a: Analytics, done: number, total: number) => void): Promise<Analytics> {
  const o = (await loadOverview()) as OverviewFull;
  const comps: (ComparisonDTO | null)[] = o.board.map(() => null);
  let done = 0;
  let timer = 0;
  const tick = () => {
    if (!onProgress || timer) return;
    timer = window.setTimeout(() => {
      timer = 0;
      onProgress(buildAnalytics(o, comps), done, comps.length);
    }, 700);
  };
  onProgress?.(buildAnalytics(o, comps), 0, comps.length);
  let next = 0;
  const worker = async () => {
    while (next < o.board.length) {
      const i = next++;
      comps[i] = await loadComparison(o.board[i].product).catch(() => null);
      done += 1;
      tick();
    }
  };
  await Promise.all(Array.from({ length: Math.min(POOL, o.board.length) }, worker));
  window.clearTimeout(timer);
  return buildAnalytics(o, comps);
}

const dayFmt = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function dayLabel(iso: string): string {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) ? iso : dayFmt.format(t);
}

function windowed<T extends DayCount>(series: T[], span: number | null, fill: (date: string) => T): T[] {
  if (!series.length) return [];
  const byDate = new Map(series.map((d) => [d.date, d]));
  const end = Date.parse(`${series[series.length - 1].date}T00:00:00Z`);
  const first = Date.parse(`${series[0].date}T00:00:00Z`);
  const start = span === null ? first : end - (span - 1) * 86400000;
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
  if (prev > 0) return { value: ((last - prev) / prev) * 100, suffix: '% vs the day before' };
  return { value: last - prev, suffix: 'vs the day before' };
}

const RANGE_DAYS: Record<string, number | null> = { '7d': 7, '30d': 30, '90d': 90, release: null, all: null };
const RANGE_LABEL: Record<string, string> = { '7d': 'past 7 days', '30d': 'past 30 days', '90d': 'past 90 days', release: 'since the last release', all: 'all time' };

function mountDashboard(root: HTMLElement): { load: () => void } {
  let reserve = 47;
  try {
    reserve = Number(localStorage.getItem(ROWS_KEY)) || 47;
  } catch {
    reserve = 47;
  }
  const q = new URLSearchParams(location.search);
  let range = q.get('range') && q.get('range')! in RANGE_DAYS ? q.get('range')! : '90d';
  let search = (q.get('q') ?? '').toLowerCase();
  const cats = new Set<string>();
  let data: Analytics | null = null;
  let progress = '';
  let filterAnchor: HTMLElement | null = null;

  const filterBody = h('div', { class: 'fb-pop-stack fb-dash-filter' });
  const refilter = () => {
    setAttr(filterAnchor, 'data-active', cats.size ? '' : null);
    render();
  };
  const { page, header } = dashScaffold(root, 'overview', {
    title: 'Benchmark overview',
    subtitle: 'Every Form app in the release, graded against the paid product it replaces and the open rivals in its lane.',
    toolbar: {
      filter: (anchor) => {
        filterAnchor = anchor;
        openPopover(anchor, filterBody, { align: 'end', width: '17rem' });
      },
      dateRange: {
        value: range,
        onChange: (id) => {
          range = id;
          setQuery({ range: range === '90d' ? null : range });
          render();
        },
      },
      search: {
        placeholder: 'Search Form apps',
        onInput: (s) => {
          search = s.toLowerCase();
          setQuery({ q: s || null });
          render();
        },
      },
      more: [
        { label: 'Open the parity board', icon: 'board', onClick: () => navigate('/board') },
        { label: 'Open the rankings', icon: 'rivals', onClick: () => navigate('/rankings') },
        { label: 'Compare apps side by side', icon: 'flows', onClick: () => navigate('/compare') },
      ],
      primary: {
        label: 'New',
        onClick: () => navigate('/test'),
        menu: [
          { label: 'New test session', icon: 'testing', onClick: () => navigate('/test') },
          { label: 'New report', icon: 'bug', onClick: () => navigate('/reports/new') },
          { label: 'New poll', icon: 'polls', onClick: () => navigate('/polls/new') },
        ],
      },
    },
  });
  header.setDateRange(range);
  if (search && header.search) header.search.value = search;
  page.classList.add('fb-dash');
  const meta = h('p', { class: 'fb-dash-meta', text: '\u00a0' });
  const failed = h('p', { class: 'fb-dash-fail', hidden: true, text: 'The dashboard could not be loaded. It will try again when the engine answers.' });
  page.append(meta, failed);

  const kpis = cardGrid(page, { columns: 4 });
  const blank = (label: string, caption: string, spark = false): KpiOpts => ({ label, value: '\u00a0', caption, spark: spark ? [0, 0] : undefined });
  const k = {
    apps: kpiCard(kpis, blank('Form apps in the release', 'Count of Form apps')),
    cells: kpiCard(kpis, blank('Cells graded, every lane', 'Sum of graded cells')),
    sources: kpiCard(kpis, blank('Sources read', 'Sum of sources read', true)),
    median: kpiCard(kpis, blank('Median parity', 'Median of Form app parity')),
    untested: kpiCard(kpis, blank('Untested cells', 'Sum of untested Form app cells')),
    changes: kpiCard(kpis, blank('Grade changes', 'Sum of grade changes', true)),
    lanes: kpiCard(kpis, blank('Lanes tested', 'Sum of lane test dates', true)),
    gaps: kpiCard(kpis, blank('Gaps with a plan', 'Sum of gaps')),
    probes: kpiCard(kpis, blank('Rows with a probe', 'Sum of probes')),
    rows: kpiCard(kpis, blank('Rows', 'Sum of rows')),
    products: kpiCard(kpis, blank('Products compared', 'Count of lanes')),
  };
  setAttr(k.sources.el, 'data-span', '2');

  const grid = cardGrid(page, { columns: 4 });
  const tall = reserve * ROW_H;
  const pctFmt = (v: number) => `${v.toFixed(1)}%`;
  const c = {
    donut: donut(card(grid, { title: 'Form app cells by grade', span: 2 }), { data: [], centreLabel: 'Sum of cells', centreValue: '\u00a0', height: 260, label: 'Grade' }),
    hist: histogram(card(grid, { title: 'Parity distribution', subtitle: 'Form apps per 10 points', span: 2 }), { values: [], bins: 10, height: 260, min: 0, max: 100, label: 'Parity range', unit: 'apps' }),
    stacked: stackedBars(card(grid, { title: 'Grades per Form app, its own lane', span: 4 }), { categories: [], series: [], height: tall, orientation: 'h', label: 'Form app' }),
    parity: bars(card(grid, { title: 'Parity by Form app', span: 2 }), { data: [], height: tall, orientation: 'h', valueLabels: true, max: 100, format: pctFmt, label: 'Form app' }),
    rival: dumbbell(card(grid, { title: 'Form app against its best rival', span: 2 }), { rows: [], height: tall, aName: 'Form app', bName: 'Best rival', label: 'Form app' }),
    read: bars(card(grid, { title: 'Sources read per day', span: 2 }), { data: [], height: 240, orientation: 'v', label: 'Day', unit: 'sources' }),
    changes: stackedBars(card(grid, { title: 'Grade changes per day', span: 2 }), { categories: [], series: [], height: 240, orientation: 'v', label: 'Day' }),
    category: bars(card(grid, { title: 'Median parity by category', span: 2 }), { data: [], height: 240, orientation: 'h', valueLabels: true, max: 100, format: pctFmt, label: 'Category' }),
    age: bars(card(grid, { title: 'Lanes by days since tested', span: 2 }), { data: [], height: 240, orientation: 'v', valueLabels: true, label: 'Age', unit: 'lanes', format: (v) => String(Math.round(v)) }),
    perComp: bars(card(grid, { title: 'Sources per comparison', span: 2 }), { data: [], height: tall, orientation: 'h', valueLabels: true, label: 'Form app', unit: 'sources' }),
    kinds: donut(card(grid, { title: 'Sources by kind', span: 2 }), { data: [], centreLabel: 'Sum of sources', centreValue: '\u00a0', height: 260, label: 'Kind' }),
  };
  page.appendChild(h('div', { class: 'fb-dash-ghosts' },
    h('button', { type: 'button', class: 'fb-tb-btn', disabled: true, title: 'Not available yet' }, h('span', { text: '+ Add a chart' })),
    h('button', { type: 'button', class: 'fb-tb-btn', disabled: true, title: 'Not available yet' }, h('span', { text: '# Add a KPI' }))));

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
    const span = RANGE_DAYS[range] ?? null;
    const read = windowed(a.series.sources_read, span, (date) => ({ date, count: 0 }));
    const changes = windowed(a.series.grade_changes, span, (date) => ({ date, count: 0, up: 0, down: 0 }));
    const lanes = windowed(a.series.lanes_tested, span, (date) => ({ date, count: 0 }));
    const sum = (s: DayCount[]) => s.reduce((n, d) => n + d.count, 0);
    const when = RANGE_LABEL[range] ?? '';
    setText(meta, `Release ${a.release.version} · ${a.apps.length} Form apps · showing ${apps.length}${progress ? ` · ${progress}` : ''}`);

    const parities = apps.map((x) => x.parity).filter((v): v is number => v !== null);
    const med = median(parities);
    const appGrades = apps.reduce((g, x) => ({ full: g.full + x.grades.full, partial: g.partial + x.grades.partial, none: g.none + x.grades.none, untested: g.untested + x.grades.untested }), zero());
    const read_ = a.totals.comparisons > 0;
    const wait = (n: number) => (read_ ? n : '\u00a0');
    k.apps.update({ value: apps.length });
    k.cells.update({ value: wait(a.totals.cells - a.totals.untested) });
    k.sources.update({ label: `Sources read, ${when}`, value: wait(sum(read)), delta: read_ ? dayDelta(read) : null, spark: read.length > 1 ? read.map((d) => d.count) : [0, 0] });
    k.median.update({ value: med === null ? 'n/a' : `${med.toFixed(1)}%` });
    k.untested.update({ value: apps.reduce((n, x) => n + x.untested, 0) });
    k.changes.update({ label: `Grade changes, ${when}`, value: wait(sum(changes)), delta: read_ ? dayDelta(changes) : null, spark: changes.length > 1 ? changes.map((d) => d.count) : [0, 0] });
    k.lanes.update({ label: `Lanes tested, ${when}`, value: wait(sum(lanes)), delta: read_ ? dayDelta(lanes) : null, spark: lanes.length > 1 ? lanes.map((d) => d.count) : [0, 0] });
    k.gaps.update({ value: wait(apps.reduce((n, x) => n + x.gaps, 0)) });
    k.probes.update({ value: wait(apps.reduce((n, x) => n + x.probes, 0)) });
    k.rows.update({ value: apps.reduce((n, x) => n + x.rows, 0) });
    k.products.update({ value: wait(a.totals.products) });

    const appCells = GRADES.reduce((n, g) => n + appGrades[g], 0);
    c.donut.update({ data: GRADES.map((g) => ({ key: g, label: GRADE_NAME[g], value: appGrades[g], colour: GRADE_COLOURS[g] })), centreLabel: 'Sum of cells', centreValue: appCells.toLocaleString('en-US'), height: 260, label: 'Grade' });
    c.hist.update({ values: parities, bins: 10, height: 260, min: 0, max: 100, label: 'Parity range', unit: 'apps' });
    const byParity = apps.slice().sort((x, y) => (y.parity ?? -1) - (x.parity ?? -1) || x.name.localeCompare(y.name));
    const tallH = Math.max(1, byParity.length) * ROW_H;
    c.stacked.update({ categories: byParity.map((x) => x.name), keys: byParity.map((x) => x.product), series: GRADES.map((g) => ({ key: g, label: GRADE_NAME[g], values: byParity.map((x) => x.grades[g]), colour: GRADE_COLOURS[g] })), height: tallH, orientation: 'h', label: 'Form app' });
    c.parity.update({ data: byParity.map((x) => ({ key: x.product, label: x.name, value: x.parity ?? 0, note: x.category })), height: tallH, orientation: 'h', valueLabels: true, max: 100, format: pctFmt, label: 'Form app' });
    const gap = (x: AppStat) => (x.parity ?? 0) - (x.best_rival?.parity ?? 0);
    const byGap = apps.slice().sort((x, y) => gap(y) - gap(x) || x.name.localeCompare(y.name));
    c.rival.update({ rows: byGap.map((x) => ({ key: x.product, label: x.name, a: x.parity, b: x.best_rival?.parity ?? null, aLabel: x.parity === null ? 'n/a' : pctFmt(x.parity), bLabel: x.best_rival ? `${x.best_rival.name}, ${x.best_rival.parity === null ? 'n/a' : pctFmt(x.best_rival.parity)}` : 'No rival' })), height: tallH, aName: 'Form app', bName: 'Best rival', label: 'Form app' });
    c.read.update({ data: read.map((d) => ({ key: d.date, label: dayLabel(d.date), value: d.count })), height: 240, orientation: 'v', label: 'Day', unit: 'sources' });
    c.changes.update({ categories: changes.map((d) => dayLabel(d.date)), keys: changes.map((d) => d.date), series: [
      { key: 'up', label: 'Raised', values: changes.map((d) => d.up), colour: GRADE_COLOURS.full },
      { key: 'down', label: 'Lowered', values: changes.map((d) => d.down), colour: GRADE_COLOURS.none },
      { key: 'other', label: 'Other', values: changes.map((d) => d.count - d.up - d.down), colour: GRADE_COLOURS.untested },
    ], height: 240, orientation: 'v', label: 'Day' });
    const shownCats = a.categories.filter((x) => !cats.size || cats.has(x.category)).sort((x, y) => (y.median_parity ?? 0) - (x.median_parity ?? 0));
    c.category.update({ data: shownCats.map((x) => ({ key: x.category, label: x.category, value: x.median_parity ?? 0, note: `${x.apps} Form apps` })), height: 240, orientation: 'h', valueLabels: true, max: 100, format: pctFmt, label: 'Category' });
    const ages = new Map<string, number>([['Today', 0], ['1-7 d', 0], ['8-30 d', 0], ['31-90 d', 0], ['91 d+', 0]]);
    for (const d of a.series.lanes_tested) {
      const age = daysSince(d.date) ?? 0;
      tally(ages, age === 0 ? 'Today' : age <= 7 ? '1-7 d' : age <= 30 ? '8-30 d' : age <= 90 ? '31-90 d' : '91 d+', d.count);
    }
    const stale = (b: string) => b === '31-90 d' || b === '91 d+';
    c.age.update({ data: Array.from(ages.entries()).map(([bucket, n]) => ({ key: bucket, label: bucket, value: n, colour: stale(bucket) ? GRADE_COLOURS.partial : undefined, note: stale(bucket) ? 'Stale: older than 30 days' : undefined })), height: 240, orientation: 'v', valueLabels: true, label: 'Age', unit: 'lanes', format: (v) => String(Math.round(v)) });
    const bySources = apps.slice().sort((x, y) => y.sources - x.sources || x.name.localeCompare(y.name));
    c.perComp.update({ data: bySources.map((x) => ({ key: x.product, label: x.name, value: x.sources })), height: Math.max(1, bySources.length) * ROW_H, orientation: 'h', valueLabels: true, label: 'Form app', unit: 'sources' });
    const kinds = a.sources.by_kind.slice(0, 7);
    const rest = a.sources.by_kind.slice(7).reduce((n, x) => n + x.count, 0);
    c.kinds.update({ data: [...kinds.map((x) => ({ key: x.kind, label: x.kind, value: x.count })), ...(rest ? [{ key: 'other-kinds', label: 'Other', value: rest }] : [])], centreLabel: 'Sum of sources', centreValue: compact(a.totals.sources), height: 260, label: 'Kind' });
  }

  let pending: Promise<void> | null = null;
  const fetchAll = () => {
    if (pending) return pending;
    pending = demoAnalytics((a, done, total) => {
      data = a;
      progress = done < total ? `reading comparisons, ${done} of ${total}` : '';
      render();
    })
      .then((a) => {
        data = a;
        progress = '';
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
    void fetchAll();
  });
  return {
    load() {
      if (!data) void fetchAll();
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
