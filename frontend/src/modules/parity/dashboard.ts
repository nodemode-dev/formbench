import './dashboard.css';
import { registerView } from '../../app/registry';
import { navigate, setQuery } from '../../app/router';
import type { Analytics, AppStat, DayCount, Grade, GradeCounts } from '../../engine/analytics-types';
import { loadAnalytics } from '../../engine/analytics';
import type { OverviewDTO } from '../../engine/types';
import { h, setAttr, setText, show } from '../../ui/dom';
import { card, cardGrid, kpiCard, section, type KpiOpts } from '../../ui/dashkit';
import { openPopover } from '../../ui/overlay';
import { checkGroup } from '../../ui/table';
import { dashScaffold } from '../dashboards/tabs';
import { num, plural } from '../../ui/format';
import { PAIR_LABEL, PAIR_NAMES, pairRow, rankedFirst } from './lanes';
import { noteRelease } from './release';
import { readText } from './stars';
import { daysSince, onOverview } from './store';
import { bars, dumbbell, stackedBars } from '../../ui/charts';

const ROWS_KEY = 'formbench-board-rows';
const ROW_H = 20;
const LEGEND = 32;
const AXIS = 18;
const GRADES: Grade[] = ['full', 'partial', 'none', 'untested'];
const GRADE_NAME: Record<Grade, string> = { full: 'Full', partial: 'Partial', none: 'Missing', untested: 'Untested' };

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

  const kpis = cardGrid(page, { columns: 6 });
  kpis.classList.add('fb-dash-kpis');
  const blank = (label: string): KpiOpts => ({ label, value: '\u00a0', caption: '\u00a0' });
  const k = {
    median: kpiCard(kpis, blank('Median parity')),
    first: kpiCard(kpis, blank('First on parity')),
    beyond: kpiCard(kpis, blank('Median Beyond')),
    beyondFirst: kpiCard(kpis, blank('First on Beyond')),
    missing: kpiCard(kpis, blank('Features still missing')),
    old: kpiCard(kpis, blank('Graded at an older version')),
  };

  const grid = cardGrid(page, { columns: 4 });
  const work = section(page, { title: 'What the grades rest on', subtitle: 'The days on which sources were read and grades were given or changed. The date range above applies here only.' });
  const workKpis = cardGrid(work, { columns: 4 });
  const w = {
    changes: kpiCard(workKpis, blank('Grades changed')),
    fresh: kpiCard(workKpis, blank('First grades')),
    sources: kpiCard(workKpis, blank('Sources read')),
    lanes: kpiCard(workKpis, blank('Versions graded')),
  };
  const workGrid = cardGrid(work, { columns: 4 });
  const tall = reserve * ROW_H;
  const pctFmt = (v: number) => `${Number(v.toFixed(1))}%`;
  const c = {
    rival: dumbbell(card(grid, { title: 'Each Form app, its closest open rival and the product it is used instead of', subtitle: 'Parity in percent, the widest lead over an open rival on top. The product used until now is at 100% by definition, because the rows are its own features, or at its own grade. An app with open rivals only has no mark for it, and an app or a rival graded on less than 90 percent of the rows is not measured against anyone.', span: 4 }), { rows: [], height: tall + LEGEND + AXIS, domain: [0, 100], format: pctFmt, ...PAIR_NAMES, label: PAIR_LABEL }),
    stacked: stackedBars(card(grid, { title: 'How many features each app has in full, in part and missing', subtitle: 'The whole bar is the product it is used instead of, which has every feature by definition. Bars differ in length because each product has its own list. Full* and Partial* are grades with fewer than three separate sources: they count half until there are three.', span: 4 }), { categories: [], series: [], height: tall + LEGEND + AXIS, orientation: 'h', label: 'Form app' }),
    category: bars(card(grid, { title: 'The middle app of each kind', subtitle: 'Median parity of the Form apps in that kind', span: 2 }), { data: [], height: 220, orientation: 'h', valueLabels: true, max: 100, format: pctFmt, label: 'Kind of app' }),
    age: bars(card(grid, { title: 'How many days ago the products were graded', subtitle: 'Form apps and rivals. A grade is stale after 30 days.', span: 2 }), { data: [], height: 220, orientation: 'v', valueLabels: true, label: 'Age', unit: 'products', format: (v) => String(Math.round(v)) }),
    changes: stackedBars(card(workGrid, { title: 'Grades changed per day', subtitle: 'First grades are left out', span: 2 }), { categories: [], series: [], height: 220 + LEGEND, orientation: 'v', label: 'Day' }),
    read: bars(card(workGrid, { title: 'Sources read per day', subtitle: 'By the day each was read', span: 2 }), { data: [], height: 220 + LEGEND, orientation: 'v', label: 'Day', unit: 'sources' }),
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

    const covering = apps.filter((x) => x.instead_of && x.parity !== null && !x.unranked);
    const med = median(covering.map((x) => x.parity as number));
    const medRead = median(covering.map((x) => x.read ?? (x.parity as number)));
    const starred = apps.reduce((n, x) => n + (x.starred ?? 0), 0);
    const appGrades = apps.reduce((g, x) => ({ full: g.full + x.grades.full, partial: g.partial + x.grades.partial, none: g.none + x.grades.none, untested: g.untested + x.grades.untested }), zero());
    const raced = (p: { rank?: number | null; of?: number | null } | undefined) => Boolean(p?.rank) && (p?.of ?? 0) > 1;
    const ranked = apps.filter(raced);
    const extras = apps.filter((x) => x.beyond_score?.rank && x.beyond_score.pct !== null);
    const extraRaced = extras.filter((x) => raced(x.beyond_score));
    const extraMed = median(extras.map((x) => x.beyond_score?.pct ?? 0));
    const old = apps.filter((x) => x.graded?.behind).length;
    k.median.update({ value: med === null ? 'n/a' : `${med.toFixed(1)}%`, caption: covering.length ? `The middle of ${plural(covering.length, 'app')}${starred ? `; ${readText(medRead)} with three sources for every grade` : ''}` : 'No app is ranked yet' });
    k.first.update({ value: ranked.filter((x) => x.rank === 1).length, caption: `Of ${plural(ranked.length, 'app')} ranked beside an open rival` });
    k.beyond.update({ value: extraMed === null ? 'n/a' : `${extraMed.toFixed(1)}%`, caption: extras.length ? `Of what the replaced product lacks, the middle of ${plural(extras.length, 'app')}` : 'No app has a Beyond grade yet' });
    k.beyondFirst.update({ value: extraRaced.filter((x) => x.beyond_score?.rank === 1).length, caption: `Of ${plural(extraRaced.length, 'app')} ranked beside an open rival` });
    k.missing.update({ value: appGrades.none, caption: `Another ${all(appGrades.partial)} are there only in part` });
    k.old.update({ value: old, caption: old ? `Of ${apps.length} apps, a newer release is out` : `No newer release is known for any of ${apps.length} apps` });
    w.changes.update({ label: `Grades changed, ${when}`, value: sum(changes), caption: `${all(changes.reduce((n, d) => n + d.up, 0))} raised, ${all(changes.reduce((n, d) => n + d.down, 0))} lowered, all apps and rivals` });
    w.fresh.update({ label: `First grades, ${when}`, value: sum(fresh), caption: 'Given where there was no grade before' });
    w.sources.update({ label: `Sources read, ${when}`, value: sum(read), caption: 'By the day each was read' });
    w.lanes.update({ label: `Versions graded, ${when}`, value: sum(lanes), caption: 'Form apps and rivals, by the day of the grade' });

    const byParity = apps.slice().sort((x, y) => rankedFirst(x, y) || (y.parity ?? -1) - (x.parity ?? -1) || x.name.localeCompare(y.name));
    const named = (x: AppStat) => (x.unranked ? `${x.name}, not ranked` : x.name);
    const tallH = Math.max(1, byParity.length) * ROW_H + LEGEND + AXIS;
    c.stacked.update({ categories: byParity.map(named), series: GRADES.flatMap((g) => {
      const star = (x: AppStat) => (g === 'full' || g === 'partial' ? x.stars?.[g] ?? 0 : 0);
      const solid = { key: g, label: GRADE_NAME[g], values: byParity.map((x) => x.grades[g] - star(x)) };
      return starred && (g === 'full' || g === 'partial') ? [solid, { key: `star:${g}`, label: `${GRADE_NAME[g]}*`, values: byParity.map(star), hollow: true }] : [solid];
    }), height: tallH, orientation: 'h', label: 'Form app' });
    const gap = (x: AppStat) => (x.parity ?? 0) - (x.best_rival?.parity ?? 0);
    const byGap = apps.slice().sort((x, y) => rankedFirst(x, y) || Number(!x.best_rival) - Number(!y.best_rival) || gap(y) - gap(x) || x.name.localeCompare(y.name));
    c.rival.update({ rows: byGap.map(pairRow), height: tallH, domain: [0, 100], format: pctFmt, ...PAIR_NAMES, label: PAIR_LABEL });
    c.read.update({ data: read.map((d) => ({ key: d.date, label: dayLabel(d.date), value: d.count })), height: 220 + LEGEND, orientation: 'v', label: 'Day', unit: 'sources' });
    c.changes.update({ categories: changes.map((d) => dayLabel(d.date)), series: [
      { key: 'up', label: 'Raised', values: changes.map((d) => d.up), color: 'var(--fb-grade-full)' },
      { key: 'down', label: 'Lowered', values: changes.map((d) => d.down), color: 'var(--fb-grade-none)' },
    ], height: 220 + LEGEND, orientation: 'v', label: 'Day' });
    const shownCats = a.categories.filter((x) => !cats.size || cats.has(x.category)).sort((x, y) => (y.median_parity ?? 0) - (x.median_parity ?? 0));
    c.category.update({ data: shownCats.map((x) => ({ key: x.category, label: x.category, value: x.median_parity ?? 0, note: x.ranked === undefined || x.ranked === x.apps ? plural(x.apps, 'Form app') : `${num(x.ranked)} of ${plural(x.apps, 'Form app')} ranked` })), height: 220, orientation: 'h', valueLabels: true, max: 100, format: pctFmt, label: 'Kind of app' });
    const ages = new Map<string, number>([['Today', 0], ['1 to 7', 0], ['8 to 30', 0], ['31 to 90', 0], ['Longer', 0]]);
    for (const d of a.series.lanes_tested) {
      const age = daysSince(d.date) ?? 0;
      tally(ages, age === 0 ? 'Today' : age <= 7 ? '1 to 7' : age <= 30 ? '8 to 30' : age <= 90 ? '31 to 90' : 'Longer', d.count);
    }
    const stale = (b: string) => b === '31 to 90' || b === 'Longer';
    c.age.update({ data: Array.from(ages.entries()).map(([bucket, n]) => ({ key: bucket, label: bucket, value: n, color: stale(bucket) ? 'var(--fb-grade-partial)' : undefined, note: stale(bucket) ? 'Stale: older than 30 days' : undefined })), height: 220, orientation: 'v', valueLabels: true, label: 'Age', unit: 'products', format: (v) => String(Math.round(v)) });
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
