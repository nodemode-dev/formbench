import type { Analytics, Flow, Grade } from '../../engine/analytics-types';
import { loadAnalytics } from '../../engine/analytics';
import type { ComparisonDTO } from '../../engine/types';
import { setQuery } from '../../app/router';
import { h, keyed, setText } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { appIcon, setAppIcon } from '../../ui/appicon';
import { sankey, seriesColour, type SankeyChart } from '../../ui/charts/sankey';
import { card, cardGrid, kpiCard, section } from '../../ui/dashkit';
import { dashScaffold } from './tabs';
import { scoreWords, unrankedWords } from '../parity/stars';
import { GRADE_ORDER, gradeOf, laneName, loadComparison, pctOf, pctText } from '../parity/store';
import './flows.css';

const GRADE_WORD: Record<Grade, string> = { full: 'Full', partial: 'Partial', none: 'Missing', untested: 'Untested' };
const GRADE_TOKEN: Record<Grade, string> = {
  full: 'var(--fb-grade-full, var(--fb-full))',
  partial: 'var(--fb-grade-partial, var(--fb-part))',
  none: 'var(--fb-grade-none, var(--fb-none))',
  untested: 'var(--fb-grade-untested, var(--ink-faint))',
};
type Stage = 'category' | 'form' | 'rival';

function gradeNode(id: string): { stage: Stage; grade: Grade | null } {
  if (id.startsWith('form:')) return { stage: 'form', grade: id.slice(5) as Grade };
  if (id.startsWith('rival:')) return { stage: 'rival', grade: id.slice(6) as Grade };
  return { stage: 'category', grade: null };
}

function nodeLabel(id: string): string {
  const n = gradeNode(id);
  if (n.stage === 'form') return `Form app ${GRADE_WORD[n.grade as Grade]?.toLowerCase() ?? n.grade}`;
  if (n.stage === 'rival') return `Open rival ${GRADE_WORD[n.grade as Grade]?.toLowerCase() ?? n.grade}`;
  return id;
}

function nodeRank(id: string): number | null {
  const n = gradeNode(id);
  return n.grade ? GRADE_ORDER.indexOf(n.grade) : null;
}

function nodeColour(id: string, i: number): string {
  const n = gradeNode(id);
  return n.grade ? GRADE_TOKEN[n.grade] ?? GRADE_TOKEN.untested : seriesColour(i);
}

const STAGE_WORD: Record<Stage, string> = { category: 'Category', form: 'Form app\u2019s grade', rival: 'Closest open rival\u2019s grade' };

export function bestRival(c: ComparisonDTO): string | null {
  let best: string | null = null;
  let bp = -1;
  if (!c.scores?.[c.product]?.rank) return null;
  for (const r of c.rivals) {
    if (!c.lanes.includes(r) || !c.scores?.[r]?.rank) continue;
    const p = pctOf(c.scores?.[r]?.parity) ?? -1;
    if (best === null || p > bp) {
      best = r;
      bp = p;
    }
  }
  return best;
}

export function comparisonFlows(c: ComparisonDTO): Flow[] {
  if (!c.lanes.includes(c.product)) return [];
  const rival = bestRival(c);
  const catName = new Map(c.categories.map((x) => [x.id, x.name]));
  const map = new Map<string, Flow>();
  const add = (from: string, to: string) => {
    const k = `${from}\u0000${to}`;
    const f = map.get(k);
    if (f) f.value += 1;
    else map.set(k, { from, to, value: 1 });
  };
  for (const row of c.rows) {
    if (row.section !== 'parity' || row.retired_in || row.scored === false) continue;
    const g = gradeOf(row.grades[c.product]);
    add(catName.get(row.category) ?? row.category, `form:${g}`);
    if (rival) add(`form:${g}`, `rival:${gradeOf(row.grades[rival])}`);
  }
  return [...map.values()];
}

interface Column<T> {
  id: string;
  label: string;
  num?: boolean;
  value: (t: T) => string | number;
  show?: (t: T) => string;
}

interface SortTable<T> {
  el: HTMLElement;
  set(items: T[]): void;
}

function sortTable<T>(caption: string, cols: Column<T>[], key: (t: T) => string, initial: string): SortTable<T> {
  let items: T[] = [];
  let sortBy = initial;
  let dir: 1 | -1 = -1;
  const ths = cols.map((c) => {
    const btn = h('button', { type: 'button', class: 'fl-sort', onclick: () => {
      if (sortBy === c.id) dir = dir === 1 ? -1 : 1;
      else {
        sortBy = c.id;
        dir = c.num ? -1 : 1;
      }
      paint();
    } }, c.label, icon('sort', 's'));
    return h('th', { scope: 'col', class: c.num ? 'num' : null, 'data-col': c.id }, btn);
  });
  const tbody = h('tbody');
  const wrap = h('div', { class: 'fl-table-wrap' }, h('table', { class: 'table fl-table' }, h('caption', { class: 'sr-only', text: caption }), h('thead', null, h('tr', null, ths)), tbody));
  function paint(): void {
    const col = cols.find((c) => c.id === sortBy) ?? cols[0];
    const sorted = items.slice().sort((a, b) => {
      const va = col.value(a);
      const vb = col.value(b);
      const d = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
      return d * dir || key(a).localeCompare(key(b));
    });
    ths.forEach((th, i) => th.setAttribute('aria-sort', cols[i].id === sortBy ? (dir === 1 ? 'ascending' : 'descending') : 'none'));
    const fill = (tr: HTMLElement, item: T) => {
      Array.from(tr.children).forEach((td, i) => setText(td, cols[i].show ? cols[i].show!(item) : String(cols[i].value(item))));
    };
    keyed(tbody, sorted, {
      key,
      create: (item) => {
        const tr = h('tr', null, cols.map((c) => h('td', { class: c.num ? 'num' : null })));
        fill(tr, item);
        return tr;
      },
      update: fill,
    });
  }
  return {
    el: wrap,
    set(next) {
      items = next;
      paint();
    },
  };
}

interface NodeRow {
  id: string;
  stage: Stage;
  inV: number;
  outV: number;
}

function nodeRows(flows: Flow[]): NodeRow[] {
  const map = new Map<string, NodeRow>();
  const get = (id: string) => {
    let n = map.get(id);
    if (!n) {
      n = { id, stage: gradeNode(id).stage, inV: 0, outV: 0 };
      map.set(id, n);
    }
    return n;
  };
  for (const f of flows) {
    get(f.from).outV += f.value;
    get(f.to).inV += f.value;
  }
  return [...map.values()];
}

function summarise(flows: Flow[]): { rows: number; formFull: number; rivalFull: number; rivalRows: number; leads: number; trails: number } {
  let rows = 0;
  let formFull = 0;
  let rivalFull = 0;
  let rivalRows = 0;
  let leads = 0;
  let trails = 0;
  for (const f of flows) {
    const a = gradeNode(f.from);
    const b = gradeNode(f.to);
    if (a.stage === 'category') {
      rows += f.value;
      if (b.grade === 'full') formFull += f.value;
    } else if (a.stage === 'form' && b.stage === 'rival') {
      rivalRows += f.value;
      if (b.grade === 'full') rivalFull += f.value;
      const ra = GRADE_ORDER.indexOf(a.grade as Grade);
      const rb = GRADE_ORDER.indexOf(b.grade as Grade);
      if (a.grade !== 'untested' && b.grade !== 'untested') {
        if (ra < rb) leads += f.value;
        else if (ra > rb) trails += f.value;
      }
    }
  }
  return { rows, formFull, rivalFull, rivalRows, leads, trails };
}

function pct(n: number, d: number): string {
  return d ? `${((n / d) * 100).toFixed(1)}%` : 'n/a';
}

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

export function mount(root: HTMLElement): () => void {
  let alive = true;
  const big = window.matchMedia('(min-width: 760px)').matches;
  const height = big ? 600 : 440;

  const { page } = dashScaffold(root, 'flows', {
    title: 'Same features, two answers',
    subtitle: 'What becomes of the features a rival has and the Form app lacks, and the other way round.',
  });
  const kpis = cardGrid(page, { columns: 4 });
  const kRows = kpiCard(kpis, { label: 'Features compared', value: '\u00a0', caption: '\u00a0' });
  const kForm = kpiCard(kpis, { label: 'The Form app has in full', value: '\u00a0', caption: '\u00a0' });
  const kRival = kpiCard(kpis, { label: 'The closest open rival has in full', value: '\u00a0', caption: '\u00a0' });
  const kLead = kpiCard(kpis, { label: 'The Form app does better on', value: '\u00a0', caption: '\u00a0' });

  const viewIds = ['diagram', 'flows', 'nodes'] as const;
  type ViewId = (typeof viewIds)[number];
  let current: ViewId = 'diagram';
  const viewBtns = viewIds.map((id) => h('button', { type: 'button', role: 'tab', id: `fl-tab-${id}`, 'aria-controls': `fl-pane-${id}`, 'aria-selected': String(id === current), tabindex: id === current ? '0' : '-1', onclick: () => pick(id) }, id === 'diagram' ? 'Diagram' : id === 'flows' ? 'Flows' : 'Nodes'));
  const viewSeg = h('div', { class: 'fl-views', role: 'tablist', 'aria-label': 'View' }, viewBtns);
  viewSeg.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = viewIds.indexOf(current);
    const next = viewIds[(i + (e.key === 'ArrowRight' ? 1 : viewIds.length - 1)) % viewIds.length];
    pick(next);
    viewBtns[viewIds.indexOf(next)].focus();
  });
  const toolbar = h('div', { class: 'fl-tools' });
  const bar = h('div', { class: 'fl-bar' }, viewSeg, toolbar);
  const paneDiagram = h('div', { class: 'fl-pane', id: 'fl-pane-diagram', role: 'tabpanel', 'aria-labelledby': 'fl-tab-diagram' });
  const flowsTable = sortTable<Flow>('Every flow, from the kind of app to the Form app\u2019s grade and from there to the closest open rival\u2019s grade', [
    { id: 'from', label: 'From', value: (f) => nodeLabel(f.from) },
    { id: 'to', label: 'To', value: (f) => nodeLabel(f.to) },
    { id: 'value', label: 'Rows', num: true, value: (f) => f.value, show: (f) => fmt(f.value) },
    { id: 'share', label: 'Share of stage', num: true, value: (f) => f.value / (stageTotal.get(gradeNode(f.from).stage) || 1), show: (f) => pct(f.value, stageTotal.get(gradeNode(f.from).stage) ?? 0) },
  ], (f) => `${f.from}\u0000${f.to}`, 'value');
  const nodesTable = sortTable<NodeRow>('Every node with its rows in and out', [
    { id: 'node', label: 'Node', value: (n) => nodeLabel(n.id) },
    { id: 'stage', label: 'Stage', value: (n) => ['category', 'form', 'rival'].indexOf(n.stage), show: (n) => STAGE_WORD[n.stage] },
    { id: 'in', label: 'In', num: true, value: (n) => n.inV, show: (n) => (n.stage === 'category' ? '' : fmt(n.inV)) },
    { id: 'out', label: 'Out', num: true, value: (n) => n.outV, show: (n) => (n.stage === 'rival' ? '' : fmt(n.outV)) },
    { id: 'total', label: 'Total', num: true, value: (n) => Math.max(n.inV, n.outV), show: (n) => fmt(Math.max(n.inV, n.outV)) },
  ], (n) => n.id, 'total');
  const paneFlows = h('div', { class: 'fl-pane fl-pane-table', id: 'fl-pane-flows', role: 'tabpanel', 'aria-labelledby': 'fl-tab-flows', hidden: true, style: { blockSize: `${height + 30}px` } }, flowsTable.el);
  const paneNodes = h('div', { class: 'fl-pane fl-pane-table', id: 'fl-pane-nodes', role: 'tabpanel', 'aria-labelledby': 'fl-tab-nodes', hidden: true, style: { blockSize: `${height + 30}px` } }, nodesTable.el);
  const familyBody = card(cardGrid(page, { columns: 1 }), { title: 'Every feature: the kind of app, the Form app\u2019s grade, its closest open rival\u2019s grade', subtitle: 'A thicker ribbon is more features. The product each app is used instead of has them all, by definition: the rows are its own features. Grades with an asterisk are here as they were read; only the score counts them half.' });
  familyBody.classList.add('fl-body');
  familyBody.append(bar, paneDiagram, paneFlows, paneNodes);
  const stageTotal = new Map<Stage, number>();

  const appSelect = h('select', { class: 'input select fl-select', 'aria-label': 'Form app', disabled: true }, h('option', { value: '', text: 'Loading apps' }));
  const appNote = h('p', { class: 'fl-app-note', text: '\u00a0' });
  const appTools = h('div', { class: 'fl-tools' });
  const appIco = appIcon('', '', 24, { cls: 'fl-pick-ico' });
  const appBar = h('div', { class: 'fl-bar' }, h('label', { class: 'fl-pick' }, h('span', { class: 'fl-pick-label', text: 'App' }), appIco, appSelect), appTools);
  const appHost = h('div', { class: 'fl-pane' });
  const appSection = section(page, { title: 'One app at a time', subtitle: 'The same picture for one Form app, by the parts of the product it is used instead of.' });
  const appBody = card(cardGrid(appSection, { columns: 1 }), { title: 'App flows' });
  appBody.classList.add('fl-body');
  appBody.append(appBar, appNote, appHost);

  const common = { label: nodeLabel, colour: nodeColour, rank: nodeRank, unit: 'rows' };
  const chart: SankeyChart = sankey(paneDiagram, { ...common, flows: [], height, top: 50, toolbar, empty: 'Loading the release' });
  const appChart: SankeyChart = sankey(appHost, { ...common, flows: [], height: big ? 480 : 400, top: 0, toolbar: appTools, empty: 'Loading the app' });

  function pick(id: ViewId): void {
    current = id;
    viewBtns.forEach((b, i) => {
      b.setAttribute('aria-selected', String(viewIds[i] === id));
      b.tabIndex = viewIds[i] === id ? 0 : -1;
    });
    paneDiagram.hidden = id !== 'diagram';
    paneFlows.hidden = id !== 'flows';
    paneNodes.hidden = id !== 'nodes';
    chart.controls.hidden = id !== 'diagram';
  }

  let appToken = 0;
  function showApp(product: string, a: Analytics | null): void {
    const token = ++appToken;
    const info = a?.apps.find((x) => x.product === product);
    setAppIcon(appIco, product, info?.name ?? product);
    const used = info?.instead_of ? ` ${info.instead_of.name}, which it is used instead of, has ${pctText(info.instead_of.parity ?? null)}${info.instead_of.derived ? ' by definition' : ''}.` : '';
    const stars = info?.starred ? ` ${scoreWords(info)}.` : '';
    setText(appNote, info?.best_rival ? `${info.name} has ${pctText(info.parity)} and its closest open rival, ${info.best_rival.name}, ${pctText(info.best_rival.parity)}.${used}${stars}` : 'Loading');
    void loadComparison(product).then((c) => {
      if (!alive || token !== appToken) return;
      const flows = comparisonFlows(c);
      const r = bestRival(c);
      if (!info) setText(appNote, r ? `Its closest open rival is ${laneName(c, r)}.` : 'No open rival is ranked beside this app.');
      if (!r && info) setText(appNote, `${info.unranked ? `${unrankedWords(info)}, so nobody is measured against it` : 'No open rival is ranked beside this app'}. Only its own grades are shown.${stars}`);
      appChart.update({ flows, empty: c.lanes.includes(c.product) ? 'No parity rows on this comparison.' : 'This comparison grades rivals only.' });
    }, () => {
      if (alive && token === appToken) setText(appNote, 'This comparison could not be loaded.');
    });
  }

  void loadAnalytics().then((a) => {
    if (!alive) return;
    const flows = a.flows;
    for (const s of ['category', 'form', 'rival'] as Stage[]) stageTotal.set(s, 0);
    for (const f of flows) {
      const s = gradeNode(f.from).stage;
      stageTotal.set(s, (stageTotal.get(s) ?? 0) + f.value);
    }
    chart.update({ flows, empty: 'No parity rows in this release.' });
    flowsTable.set(flows);
    nodesTable.set(nodeRows(flows));
    const s = summarise(flows);
    kRows.update({ value: s.rows, caption: `Across ${fmt(a.totals.comparisons)} apps, each on its own list` });
    kForm.update({ value: pct(s.formFull, s.rows), caption: `${fmt(s.formFull)} of ${fmt(s.rows)} features` });
    kRival.update({ value: pct(s.rivalFull, s.rivalRows), caption: `${fmt(s.rivalFull)} of ${fmt(s.rivalRows)} features, one rival per app` });
    kLead.update({ value: s.leads, caption: `Its closest rival does better on ${fmt(s.trails)}` });

    const apps = a.apps.filter((x) => x.rows > 0);
    const wanted = new URLSearchParams(location.search).get('app');
    const first = apps.find((x) => x.product === wanted) ?? apps[0];
    appSelect.replaceChildren();
    keyed(appSelect, apps, {
      key: (x) => x.product,
      create: (x) => h('option', { value: x.product, text: x.name }),
    });
    appSelect.disabled = apps.length === 0;
    if (first) {
      appSelect.value = first.product;
      showApp(first.product, a);
    } else setText(appNote, 'No Form app comparisons in this release.');
    appSelect.onchange = () => {
      setQuery({ app: appSelect.value });
      showApp(appSelect.value, a);
    };
  }, () => {
    if (!alive) return;
    chart.update({ empty: 'The release could not be loaded.' });
    appChart.update({ empty: 'The release could not be loaded.' });
    setText(appNote, '\u00a0');
  });

  return () => {
    alive = false;
    chart.destroy();
    appChart.destroy();
    page.remove();
  };
}
