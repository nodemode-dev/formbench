import './dashboard.css';
import { registerView } from '../../app/registry';
import { navigate, setQuery } from '../../app/router';
import type { Analytics, AppStat, DayCount, Grade, GradeCounts } from '../../engine/analytics-types';
import { loadAnalytics } from '../../engine/analytics';
import type { OverviewDTO } from '../../engine/types';
import { h, setAttr, setText, show } from '../../ui/dom';
import { card, cardGrid, kpiCard, type KpiOpts } from '../../ui/dashkit';
import { openPopover } from '../../ui/overlay';
import { checkGroup } from '../../ui/table';
import { dashScaffold } from '../dashboards/tabs';
import { PAIR_LABEL, PAIR_NAMES, pairRow } from './lanes';
import { noteRelease } from './release';
import { daysSince, onOverview } from './store';
import { bars, donut, dumbbell, formatCompact, histogram, stackedBars } from '../../ui/charts';

const ROWS_KEY = 'formbench-board-rows';
const ROW_H = 20;
const LEGEND = 32;
const AXIS = 18;
const GRADES: Grade[] = ['full', 'partial', 'none', 'untested'];
const GRADE_NAME: Record<Grade, string> = { full: 'Full', partial: 'Partial', none: 'None', untested: 'Untested' };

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
  const from = span === null ? first : Math.max(first, end - (span - 1) * 86400000);
  const start = Math.min(from, end - 6 * 86400000);
  const out: T[] = [];
  for (let t = start; t <= end; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    out.push(byDate.get(d) ?? fill(d));
  }
  return out;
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
  let filterAnchor: HTMLElement | null = null;

  const filterBody = h('div', { class: 'fb-pop-stack fb-dash-filter' });
  const refilter = () => {
    setAttr(filterAnchor, 'data-active', cats.size ? '' : null);
    render();
  };
  const { page, header } = dashScaffold(root, 'overview', {
    title: 'Benchmark overview',
    subtitle: 'How the Form apps do against the products they are used instead of and against the open rivals.',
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
  const blank = (label: string): KpiOpts => ({ label, value: '\u00a0', caption: '\u00a0' });
  const k = {
    median: kpiCard(kpis, blank('Median parity')),
    first: kpiCard(kpis, blank('First among open rivals')),
    missing: kpiCard(kpis, blank('Features still missing')),
    old: kpiCard(kpis, blank('Graded at an older version')),
    changes: kpiCard(kpis, blank('Grades changed')),
    fresh: kpiCard(kpis, blank('First grades')),
    sources: kpiCard(kpis, blank('Sources read')),
    lanes: kpiCard(kpis, blank('Product versions graded')),
  };

  const grid = cardGrid(page, { columns: 4 });
  const tall = reserve * ROW_H;
  const pctFmt = (v: number) => `${v.toFixed(1)}%`;
  const c = {
    donut: donut(card(grid, { title: 'Every feature by the Form app\'s grade', span: 2 }), { data: [], centreLabel: 'features', centreValue: '\u00a0', height: 260 + LEGEND, label: 'Grade' }),
    hist: histogram(card(grid, { title: 'Parity distribution', subtitle: 'Form apps per 10 points', span: 2 }), { values: [], bins: 10, height: 260, domain: [0, 100], valueLabels: true, label: 'Parity range' }),
    rival: dumbbell(card(grid, { title: 'Each Form app, its closest open rival and the product it is used instead of', subtitle: 'Parity in percent, the widest lead over an open rival on top. The product used until now is at 100% by definition: the rows are its own features.', span: 4 }), { rows: [], height: tall + LEGEND + AXIS, domain: [0, 100], format: pctFmt, ...PAIR_NAMES, label: PAIR_LABEL }),
    stacked: stackedBars(card(grid, { title: 'How many features each app has in full, in part and missing', subtitle: 'The whole bar is the product it is used instead of, which has every feature by definition. Bars differ in length because each product has its own list.', span: 4 }), { categories: [], series: [], height: tall + LEGEND + AXIS, orientation: 'h', label: 'Form app' }),
    read: bars(card(grid, { title: 'Sources read per day', span: 2 }), { data: [], height: 240, orientation: 'v', label: 'Day', unit: 'sources' }),
    changes: stackedBars(card(grid, { title: 'Grades changed per day, first grades left out', span: 2 }), { categories: [], series: [], height: 240 + LEGEND, orientation: 'v', label: 'Day' }),
    category: bars(card(grid, { title: 'Median parity by category', span: 2 }), { data: [], height: 240, orientation: 'h', valueLabels: true, max: 100, format: pctFmt, label: 'Category' }),
    age: bars(card(grid, { title: 'Products by days since they were graded', span: 2 }), { data: [], height: 240, orientation: 'v', valueLabels: true, label: 'Age', unit: 'products', format: (v) => String(Math.round(v)) }),
    perComp: bars(card(grid, { title: 'The twelve apps with the fewest sources', span: 2 }), { data: [], height: 260 + LEGEND,orientation: 'h', valueLabels: true, label: 'Form app', unit: 'sources' }),
    kinds: donut(card(grid, { title: 'Sources by kind', span: 2 }), { data: [], centreLabel: 'Sum of sources', centreValue: '\u00a0', height: 260 + LEGEND, label: 'Kind' }),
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
    const span = RANGE_DAYS[range] ?? null;
    const read = windowed(a.series.sources_read, span, (date) => ({ date, count: 0 }));
    const changes = windowed(a.series.grade_changes, span, (date) => ({ date, count: 0, up: 0, down: 0 }));
    const lanes = windowed(a.series.lanes_tested, span, (date) => ({ date, count: 0 }));
    const sum = (s: DayCount[]) => s.reduce((n, d) => n + d.count, 0);
    const when = RANGE_LABEL[range] ?? '';
    const fresh = windowed(a.series.first_grades ?? [], span, (date) => ({ date, count: 0 }));
    const all = (n: number) => n.toLocaleString('en-US');
    setText(meta, `Data ${a.release.version}: ${apps.length === a.apps.length ? a.apps.length : `${apps.length} of ${a.apps.length}`} Form apps, ${a.rivals.length} other products, ${all(apps.reduce((n, x) => n + x.rows, 0))} features compared, ${all(apps.reduce((n, x) => n + x.probes, 0))} of them with a check to run.`);

    const parities = apps.map((x) => x.parity).filter((v): v is number => v !== null);
    const med = median(parities);
    const appGrades = apps.reduce((g, x) => ({ full: g.full + x.grades.full, partial: g.partial + x.grades.partial, none: g.none + x.grades.none, untested: g.untested + x.grades.untested }), zero());
    const ranked = apps.filter((x) => x.rank !== null);
    const old = apps.filter((x) => x.graded?.behind).length;
    k.median.update({ value: med === null ? 'n/a' : `${med.toFixed(1)}%`, caption: 'Half of these apps cover more, half cover less' });
    k.first.update({ value: ranked.filter((x) => x.rank === 1).length, caption: `Of ${ranked.length} apps ranked with their open rivals` });
    k.missing.update({ value: appGrades.none, caption: `Another ${all(appGrades.partial)} are there only in part` });
    k.old.update({ value: old, caption: `Of ${apps.length} apps, a newer release is out` });
    k.changes.update({ label: `Grades changed, ${when}`, value: sum(changes), caption: `${all(changes.reduce((n, d) => n + d.up, 0))} raised, ${all(changes.reduce((n, d) => n + d.down, 0))} lowered, all apps and rivals` });
    k.fresh.update({ label: `First grades, ${when}`, value: sum(fresh), caption: 'Given where there was no grade before' });
    k.sources.update({ label: `Sources read, ${when}`, value: sum(read), caption: 'By the day each was read' });
    k.lanes.update({ label: `Versions graded, ${when}`, value: sum(lanes), caption: 'Form apps and rivals, by the day of the grade' });

    const appCells = GRADES.reduce((n, g) => n + appGrades[g], 0);
    c.donut.update({ data: GRADES.map((g) => ({ key: g, label: GRADE_NAME[g], value: appGrades[g] })), centreLabel: 'features', centreValue: appCells.toLocaleString('en-US'), height: 260 + LEGEND, label: 'Grade' });
    c.hist.update({ values: parities, bins: 10, height: 260, domain: [0, 100], valueLabels: true, label: 'Parity range' });
    const byParity = apps.slice().sort((x, y) => (y.parity ?? -1) - (x.parity ?? -1) || x.name.localeCompare(y.name));
    const tallH = Math.max(1, byParity.length) * ROW_H + LEGEND + AXIS;
    c.stacked.update({ categories: byParity.map((x) => x.name), series: GRADES.map((g) => ({ key: g, label: GRADE_NAME[g], values: byParity.map((x) => x.grades[g]) })), height: tallH, orientation: 'h', label: 'Form app' });
    const gap = (x: AppStat) => (x.parity ?? 0) - (x.best_rival?.parity ?? 0);
    const byGap = apps.slice().sort((x, y) => gap(y) - gap(x) || x.name.localeCompare(y.name));
    c.rival.update({ rows: byGap.map(pairRow), height: tallH, domain: [0, 100], format: pctFmt, ...PAIR_NAMES, label: PAIR_LABEL });
    c.read.update({ data: read.map((d) => ({ key: d.date, label: dayLabel(d.date), value: d.count })), height: 240, orientation: 'v', label: 'Day', unit: 'sources' });
    c.changes.update({ categories: changes.map((d) => dayLabel(d.date)), series: [
      { key: 'up', label: 'Raised', values: changes.map((d) => d.up), color: 'var(--fb-grade-full)' },
      { key: 'down', label: 'Lowered', values: changes.map((d) => d.down), color: 'var(--fb-grade-none)' },
    ], height: 240 + LEGEND, orientation: 'v', label: 'Day' });
    const shownCats = a.categories.filter((x) => !cats.size || cats.has(x.category)).sort((x, y) => (y.median_parity ?? 0) - (x.median_parity ?? 0));
    c.category.update({ data: shownCats.map((x) => ({ key: x.category, label: x.category, value: x.median_parity ?? 0, note: `${x.apps} Form apps` })), height: 240, orientation: 'h', valueLabels: true, max: 100, format: pctFmt, label: 'Category' });
    const ages = new Map<string, number>([['Today', 0], ['1-7 d', 0], ['8-30 d', 0], ['31-90 d', 0], ['91 d+', 0]]);
    for (const d of a.series.lanes_tested) {
      const age = daysSince(d.date) ?? 0;
      tally(ages, age === 0 ? 'Today' : age <= 7 ? '1-7 d' : age <= 30 ? '8-30 d' : age <= 90 ? '31-90 d' : '91 d+', d.count);
    }
    const stale = (b: string) => b === '31-90 d' || b === '91 d+';
    c.age.update({ data: Array.from(ages.entries()).map(([bucket, n]) => ({ key: bucket, label: bucket, value: n, color: stale(bucket) ? 'var(--fb-grade-partial)' : undefined, note: stale(bucket) ? 'Stale: older than 30 days' : undefined })), height: 240, orientation: 'v', valueLabels: true, label: 'Age', unit: 'products', format: (v) => String(Math.round(v)) });
    const bySources = apps.slice().sort((x, y) => x.sources - y.sources || x.name.localeCompare(y.name)).slice(0, 12);
    c.perComp.update({ data: bySources.map((x) => ({ key: x.product, label: x.name, value: x.sources })), height: 260 + LEGEND,orientation: 'h', valueLabels: true, label: 'Form app', unit: 'sources' });
    const kinds = a.sources.by_kind.slice(0, 7);
    const rest = a.sources.by_kind.slice(7).reduce((n, x) => n + x.count, 0);
    c.kinds.update({ data: [...kinds.map((x) => ({ key: x.kind, label: x.kind === 'unknown' ? 'Kind not recorded' : x.kind.charAt(0).toUpperCase() + x.kind.slice(1).replace(/-/g, ' '), value: x.count })), ...(rest ? [{ key: 'other-kinds', label: 'Other', value: rest }] : [])], centreLabel: 'Sum of sources', centreValue: formatCompact(a.totals.sources), height: 260 + LEGEND, label: 'Kind' });
  }

  let pending: Promise<void> | null = null;
  const fetchAll = () => {
    if (pending) return pending;
    pending = loadAnalytics()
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
    nav: 'dashboard',
    title: () => 'Benchmark overview',
    mount: (root) => {
      dash = mountDashboard(root);
    },
    enter: () => dash?.load(),
  });
}
