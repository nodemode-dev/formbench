import './apppage.css';
import { contributed, registerView, type RouteContext } from '../../app/registry';
import { setQuery } from '../../app/router';
import { onMe } from '../../engine/session';
import type { ComparisonDTO, ParityGrade, ParityRowDTO, ProductDTO } from '../../engine/types';
import { delayedIndicator, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { checkbox, select } from '../../ui/fields';
import { num } from '../../ui/format';
import { icon } from '../../ui/icons';
import { appIcon, setAppIcon } from '../../ui/appicon';
import { openPopover, type PopoverHandle } from '../../ui/overlay';
import { card, cardGrid, kpiCard } from '../../ui/dashkit';
import { bars, donut, legend, stackedBars, type Chart, type BarsOpts, type DonutOpts, type StackedOpts as StackOpts } from '../../ui/charts';
import { canMaintain, maintainTray, onDraft, pendingCell, type Tray } from './maintain';
import { createPeek, gradeChip, setGrade } from './peek';
import { releaseBadge } from './release';
import { ALL, beyondOf, categoryScores, changesByDay, daysSince, freshnessOf, freshText, GRADE_LABEL, GRADE_ORDER, gradeOf, keyedFull, laneName, laneRole, loadComparison, loadOverview, names, onComparison, pctOf, pctText, ROLE_LABEL, rowCategory, SECTIONS, STATUS_LABEL, tallyOf } from './store';

const GRADE_KEYS = GRADE_ORDER;
const LANE_ROW = 30;
const VS_ROW = 16;
const CAT_ROW = 26;
const AXIS = 18;

type ViewId = 'table' | 'category' | 'grade' | 'dashboard';
type SortKey = 'default' | 'feature' | 'best' | 'worst' | 'spread';

const VIEWS: { id: ViewId; label: string; icon: string }[] = [
  { id: 'table', label: 'Table', icon: 'list' },
  { id: 'category', label: 'By category', icon: 'fold' },
  { id: 'grade', label: 'By grade', icon: 'overview' },
  { id: 'dashboard', label: 'Dashboard', icon: 'chart' },
];

const SORTS: { id: SortKey; label: string }[] = [
  { id: 'default', label: 'Category order' },
  { id: 'feature', label: 'Capability, A to Z' },
  { id: 'best', label: 'Form app grade, best first' },
  { id: 'worst', label: 'Form app grade, worst first' },
  { id: 'spread', label: 'Lanes disagree most' },
];

interface Filters {
  section: string;
  category: string;
  grade: string;
  differ: boolean;
  probes: boolean;
  gaps: boolean;
  q: string;
}

interface State {
  view: ViewId;
  sort: SortKey;
  f: Filters;
}

const GRADE_RANK: Record<ParityGrade, number> = { full: 0, partial: 1, none: 2, untested: 3 };

function laneDiffers(c: ComparisonDTO, r: ParityRowDTO): boolean {
  const graded = c.lanes.map((l) => gradeOf(r.grades[l])).filter((g) => g !== 'untested');
  return new Set(graded).size > 1;
}

function spreadOf(c: ComparisonDTO, r: ParityRowDTO): number {
  return new Set(c.lanes.map((l) => gradeOf(r.grades[l]))).size;
}

function filterCount(f: Filters): number {
  return [f.section, f.category, f.grade].filter(Boolean).length + [f.differ, f.probes, f.gaps].filter(Boolean).length;
}

function matches(c: ComparisonDTO, r: ParityRowDTO, f: Filters): boolean {
  if (f.section && r.section !== f.section) return false;
  if (f.category && r.category !== f.category) return false;
  if (f.grade && gradeOf(r.grades[c.product]) !== f.grade) return false;
  if (f.differ && !laneDiffers(c, r)) return false;
  if (f.probes && !r.probe) return false;
  if (f.gaps && !r.gap) return false;
  if (f.q) {
    const hay = `${r.feature} ${r.baseline_note ?? ''} ${rowCategory(c, r)} ${r.id}`.toLowerCase();
    if (!f.q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

function sorter(c: ComparisonDTO, key: SortKey): (a: ParityRowDTO, b: ParityRowDTO) => number {
  const catIdx = new Map(c.categories.map((x, i) => [x.id, i]));
  const rowIdx = new Map(c.rows.map((x, i) => [x.id, i]));
  const base = (a: ParityRowDTO, b: ParityRowDTO) => (catIdx.get(a.category) ?? 999) - (catIdx.get(b.category) ?? 999) || (rowIdx.get(a.id) ?? 0) - (rowIdx.get(b.id) ?? 0);
  const g = (r: ParityRowDTO) => GRADE_RANK[gradeOf(r.grades[c.product])];
  switch (key) {
    case 'feature': return (a, b) => a.feature.localeCompare(b.feature);
    case 'best': return (a, b) => g(a) - g(b) || base(a, b);
    case 'worst': return (a, b) => g(b) - g(a) || base(a, b);
    case 'spread': return (a, b) => spreadOf(c, b) - spreadOf(c, a) || base(a, b);
    default: return base;
  }
}

function rowFlags(r: ParityRowDTO): string[] {
  const fl: string[] = [];
  if (r.gap) fl.push('Gap');
  if (!r.scored) fl.push('Not scored');
  if (r.probe) fl.push('Probe');
  return fl;
}

function setFlags(host: Element | null, r: ParityRowDTO): void {
  if (!host) return;
  keyed(host as HTMLElement, rowFlags(r), { key: (x) => x, create: (x) => h('span', { class: 'fb-flag', 'data-flag': x.toLowerCase().replace(/\s+/g, '-'), text: x }) });
}

interface RowItem {
  el: HTMLElement;
  update: (c: ComparisonDTO, r: ParityRowDTO) => void;
}

function rowItem(onOpen: (id: string) => void): RowItem {
  const feature = h('span', { class: 'fb-row-feature' });
  const note = h('small', { class: 'fb-row-note' });
  const flags = h('span', { class: 'fb-row-flags' });
  const cat = h('span', { class: 'fb-tr-cat' }, h('span', { class: 'fb-tag', 'data-tone': 'category' }));
  const cells = h('span', { class: 'fb-row-cells' });
  const el = h('button', { class: 'fb-tr', type: 'button' }, h('span', { class: 'fb-row-head' }, feature, flags, note), cat, cells);
  let id = '';
  el.addEventListener('click', () => onOpen(id));
  return {
    el,
    update(c, r) {
      id = r.id;
      setAttr(el, 'data-row', r.id);
      setText(feature, r.feature);
      setText(note, r.baseline_note ?? '');
      show(note, Boolean(r.baseline_note));
      setFlags(flags, r);
      setText(cat.firstElementChild, c.categories.find((x) => x.id === r.category)?.short ?? rowCategory(c, r));
      setAttr(cat.firstElementChild, 'title', rowCategory(c, r));
      keyedFull(cells, c.lanes, {
        key: (l) => l,
        create: () => h('span', { class: 'fb-cell' }, gradeChip()),
        update: (node, lane) => {
          const draft = pendingCell(c.product, r.id, lane);
          setGrade(node.firstElementChild, draft ? String(draft.to) : gradeOf(r.grades[lane]), Boolean(draft));
          setAttr(node, 'title', `${laneName(c, lane)}: ${r.grades[lane]?.evidence ?? 'not graded'}`);
        },
      });
    },
  };
}

function cardItem(onOpen: (id: string) => void): RowItem {
  const feature = h('strong', { class: 'fb-bc-title' });
  const cat = h('span', { class: 'fb-tag', 'data-tone': 'category' });
  const flags = h('span', { class: 'fb-row-flags' });
  const dots = h('span', { class: 'fb-bc-dots' });
  const el = h('button', { class: 'fb-bc', type: 'button' }, h('span', { class: 'fb-bc-top' }, icon('file', 's'), feature), h('span', { class: 'fb-bc-meta' }, cat, flags), dots);
  let id = '';
  el.addEventListener('click', () => onOpen(id));
  return {
    el,
    update(c, r) {
      id = r.id;
      setAttr(el, 'data-row', r.id);
      setText(feature, r.feature);
      setText(cat, c.categories.find((x) => x.id === r.category)?.short ?? rowCategory(c, r));
      setFlags(flags, r);
      keyedFull(dots, c.lanes.filter((l) => l !== c.product), {
        key: (l) => l,
        create: () => h('span', { class: 'fb-bc-dot' }, h('i', { 'aria-hidden': 'true' }), h('small')),
        update: (node, lane) => {
          const g = gradeOf(r.grades[lane]);
          setAttr(node, 'data-grade', g);
          setText(node.lastElementChild, laneName(c, lane));
          setAttr(node, 'title', `${laneName(c, lane)}: ${GRADE_LABEL[g]}`);
        },
      });
    },
  };
}

interface Section {
  id: string;
  el: HTMLElement;
  count: HTMLElement;
  head: HTMLElement;
  list: HTMLElement;
  table: HTMLElement;
  empty: HTMLElement;
  nomatch: HTMLElement;
  board: HTMLElement | null;
  cols: Map<string, { el: HTMLElement; list: HTMLElement; count: HTMLElement }>;
}


interface Dash {
  el: HTMLElement;
  update: (c: ComparisonDTO) => void;
}

function dateLabel(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86400000);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function buildDash(c0: ComparisonDTO): Dash {
  const wrap = h('div', { class: 'fb-dash' });
  const grid = cardGrid(wrap, { columns: 4 });
  const blank = { label: '\u00a0', value: '\u00a0', caption: '\u00a0' };
  const kp = [2, 2, 1, 1, 1, 1].map((span, i) => {
    const k = kpiCard(grid, i < 2 ? { ...blank, spark: [] } : blank);
    if (span > 1) k.el.dataset.span = String(span);
    return k;
  });
  const stackBody = card(grid, { title: 'Grades per lane, parity rows', span: 2 });
  const donutBody = card(grid, { title: 'Form app grades', span: 2 });
  const catBody = card(grid, { title: 'Parity by category', span: 4 });
  const dayBody = card(grid, { title: 'Grade changes per day, last 30 days', span: 4 });
  const legendHost = h('div', { class: 'fb-dcard-legend' });
  stackBody.appendChild(legendHost);
  legend(legendHost, { items: GRADE_KEYS.map((g) => ({ key: g, label: GRADE_LABEL[g] })) });
  const scored0 = c0.lanes.filter((l) => laneRole(c0, l) !== 'reference').length;
  const stack: Chart<StackOpts> = stackedBars(stackBody, { categories: [], series: [], orientation: 'h', height: Math.max(1, scored0) * LANE_ROW + AXIS, legend: false, label: 'Grades per lane' });
  const donutWrap = h('div', { class: 'fb-dcard-donut' });
  donutBody.appendChild(donutWrap);
  const ring: Chart<DonutOpts> = donut(donutWrap, { data: [], centreLabel: '', centreValue: '', height: 200, legend: false });
  const dlegend = h('div', { class: 'fb-dcard-legend' });
  donutWrap.appendChild(dlegend);
  const dl = legend(dlegend, { items: [] });
  const cats0 = categoryScores(c0, c0.product).length;
  const cats: Chart<BarsOpts> = bars(catBody, { data: [], orientation: 'h', valueLabels: true, max: 100, height: Math.max(1, cats0) * CAT_ROW + AXIS, label: 'Parity by category' });
  const perDay: Chart<BarsOpts> = bars(dayBody, { data: [], orientation: 'v', height: 180, label: 'Grade changes per day', unit: 'changes' });

  const update = (c: ComparisonDTO) => {
    const name = laneName(c, c.product);
    const s = c.scores[c.product];
    const tally = tallyOf(c, c.product);
    const n = GRADE_KEYS.reduce((a, g) => a + tally[g], 0);
    const mine30 = changesByDay(c, 30, c.product);
    const all30 = changesByDay(c, 30);
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const mine7 = sum(mine30.slice(-7));
    const all7 = sum(all30.slice(-7));
    const prev7 = sum(all30.slice(-14, -7));
    kp[0].update({ label: `Parity score, ${name}`, value: pctText(pctOf(s?.parity)), caption: `Points over ${num(n)} parity rows`, delta: { value: mine7, suffix: mine7 === 1 ? 'grade change in 7 days' : 'grade changes in 7 days' }, spark: mine30 });
    kp[1].update({ label: 'Grade changes, every lane', value: sum(all30), caption: 'Changes in the last 30 days', delta: { value: all7 - prev7, suffix: 'vs the week before' }, spark: all30 });
    const live = c.rows.filter((r) => !r.retired_in);
    kp[2].update({ label: 'Rows', value: live.length, caption: `${num(live.filter((r) => r.scored).length)} scored` });
    kp[3].update({ label: 'Open gaps', value: live.filter((r) => r.gap).length, caption: 'Rows with a gap' });
    kp[4].update({ label: 'Probes', value: live.filter((r) => r.probe).length, caption: 'Rows the Stage can test' });
    const ranked = c.lanes.filter((l) => laneRole(c, l) !== 'reference' && l !== c.product).map((l) => ({ l, p: pctOf(c.scores[l]?.parity) })).filter((x) => x.p !== null).sort((a, b) => (b.p ?? 0) - (a.p ?? 0));
    const mineP = pctOf(s?.parity);
    const lead = ranked[0] && mineP !== null ? mineP - (ranked[0].p ?? 0) : null;
    kp[5].update({ label: 'Rank', value: s?.rank && s.of ? `${s.rank} of ${s.of}` : 'n/a', caption: lead === null ? 'No rival scored' : `${lead >= 0 ? 'Ahead of' : 'Behind'} ${laneName(c, ranked[0].l)} by ${Math.abs(lead).toFixed(1)} pts` });
    const scoredLanes = c.lanes.filter((l) => laneRole(c, l) !== 'reference');
    stack.update({ categories: scoredLanes.map((l) => laneName(c, l)), series: GRADE_KEYS.map((g) => ({ key: g, label: GRADE_LABEL[g], values: scoredLanes.map((l) => tallyOf(c, l)[g]) })), orientation: 'h', height: Math.max(1, scoredLanes.length) * LANE_ROW + AXIS, legend: false, label: 'Grades per lane' });
    ring.update({ data: GRADE_KEYS.map((g) => ({ key: g, label: GRADE_LABEL[g], value: tally[g] })), centreLabel: 'Parity rows', centreValue: num(n), height: 200, legend: false });
    dl.update({ items: GRADE_KEYS.map((g) => ({ key: g, label: `${GRADE_LABEL[g]} ${tally[g]}${n ? ` (${Math.round((100 * tally[g]) / n)}%)` : ''}` })) });
    const scores = categoryScores(c, c.product);
    cats.update({ data: scores.map((x) => ({ key: x.id, label: x.name, value: x.pct === null ? null : Number(x.pct.toFixed(1)), text: x.pct === null ? 'untested' : `${x.pct.toFixed(1)}%` })), orientation: 'h', valueLabels: true, max: 100, height: Math.max(1, scores.length) * CAT_ROW + AXIS, label: 'Parity by category' });
    perDay.update({ data: all30.map((v, i) => ({ label: i === 29 ? 'Today' : dateLabel(29 - i), value: v })), orientation: 'v', height: 180, label: 'Grade changes per day', unit: 'changes' });
  };
  update(c0);
  return { el: wrap, update };
}

interface Body {
  el: HTMLElement;
  update: (c: ComparisonDTO) => void;
  apply: (s: State) => number;
  order: () => string[];
  rowEl: (id: string) => HTMLElement | undefined;
  mark: (id: string) => void;
}

function buildBody(c0: ComparisonDTO, onOpen: (id: string) => void): Body {
  let c = c0;
  let state: State | null = null;
  let visible: string[] = [];
  let dash: Dash | null = null;
  const rows = new Map<string, RowItem>();
  const cards = new Map<string, RowItem>();
  const catHeads = new Map<string, HTMLElement>();
  const parts: Section[] = SECTIONS.map((s) => {
    const count = h('span', { class: 'fb-sec-count' });
    const head = h('div', { class: 'fb-thead', 'aria-hidden': 'true' }, h('span', { class: 'fb-th', text: 'Capability' }), h('span', { class: 'fb-th fb-th-cat', text: 'Category' }), h('span', { class: 'fb-row-cells' }));
    const list = h('div', { class: 'fb-tbody' });
    const table = h('div', { class: 'fb-tbl' }, head, list);
    const empty = h('p', { class: 'fb-muted fb-sec-empty', hidden: true, text: s.id === 'reference' ? 'No reference rows: no other paid product in this comparison has a capability the baseline lacks.' : 'No rows in this section yet.' });
    const nomatch = h('p', { class: 'fb-muted fb-sec-empty', hidden: true, text: 'No rows in this section match the filter.' });
    const el = h('section', { class: 'fb-sec', 'data-section': s.id, 'aria-labelledby': `fb-sec-${s.id}` },
      h('div', { class: 'fb-sec-head' }, h('h2', { class: 'section-title', id: `fb-sec-${s.id}`, text: s.title }), count),
      h('p', { class: 'fb-sec-lede', text: s.lede }),
      table, empty, nomatch);
    return { id: s.id, el, count, head, list, table, empty, nomatch, board: null, cols: new Map() };
  });
  const dashHost = h('div', { class: 'fb-dash-host', hidden: true });
  const productPanels = h('div', { class: 'fb-product-panels' });
  const el = h('div', { class: 'fb-app-body', 'data-view': 'table' }, dashHost, ...parts.map((p) => p.el), productPanels);
  let panelsBuilt = false;

  const rowFor = (r: ParityRowDTO) => {
    let item = rows.get(r.id);
    if (!item) {
      item = rowItem(onOpen);
      rows.set(r.id, item);
    }
    item.update(c, r);
    return item.el;
  };
  const cardFor = (r: ParityRowDTO) => {
    let item = cards.get(r.id);
    if (!item) {
      item = cardItem(onOpen);
      cards.set(r.id, item);
    }
    item.update(c, r);
    return item.el;
  };

  const ensureBoard = (p: Section) => {
    if (p.board) return;
    const board = h('div', { class: 'fb-board4' });
    for (const g of GRADE_ORDER) {
      const count = h('span', { class: 'fb-bcol-count' });
      const list = h('div', { class: 'fb-bcol-list' });
      const col = h('div', { class: 'fb-bcol', 'data-grade': g }, h('div', { class: 'fb-bcol-head' }, gradeChip(g), count), list);
      board.appendChild(col);
      p.cols.set(g, { el: col, list, count });
    }
    p.board = board;
    p.table.after(board);
  };

  const apply = (s: State): number => {
    state = s;
    el.dataset.view = s.view;
    show(dashHost, s.view === 'dashboard');
    if (s.view === 'dashboard') {
      if (!dash) {
        dash = buildDash(c);
        dashHost.appendChild(dash.el);
      }
    }
    const sort = sorter(c, s.sort);
    const order: string[] = [];
    let total = 0;
    for (const p of parts) {
      const list = c.rows.filter((r) => r.section === p.id && !r.retired_in).sort(sort);
      const hit = new Set(list.filter((r) => matches(c, r, s.f)).map((r) => r.id));
      total += hit.size;
      const sectionOff = Boolean(s.f.section) && s.f.section !== p.id;
      show(p.el, !sectionOff && s.view !== 'dashboard');
      show(p.empty, list.length === 0);
      show(p.nomatch, list.length > 0 && hit.size === 0);
      const graded = list.filter((r) => r.scored).length;
      setText(p.count, list.length ? `${hit.size === list.length ? num(list.length) : `${num(hit.size)} of ${num(list.length)}`} rows${p.id === 'parity' ? `, ${num(graded)} scored` : ''}` : '');
      const grid = s.view === 'table' || s.view === 'category';
      show(p.table, grid && hit.size > 0);
      if (p.board) show(p.board, s.view === 'grade' && hit.size > 0);
      if (grid) {
        type Item = { key: string; row?: ParityRowDTO; cat?: { id: string; name: string; hit: number; all: number } };
        const items: Item[] = [];
        if (s.view === 'table') {
          for (const r of list) items.push({ key: `r:${r.id}`, row: r });
        } else {
          const known = new Set(c.categories.map((x) => x.id));
          const groups = [...c.categories.map((x) => ({ id: x.id, name: x.name })), { id: '_', name: 'Other' }];
          for (const g of groups) {
            const mine = list.filter((r) => (g.id === '_' ? !known.has(r.category) : r.category === g.id));
            if (!mine.length) continue;
            items.push({ key: `c:${p.id}:${g.id}`, cat: { id: g.id, name: g.name, hit: mine.filter((r) => hit.has(r.id)).length, all: mine.length } });
            for (const r of mine) items.push({ key: `r:${r.id}`, row: r });
          }
        }
        keyed(p.list, items, {
          key: (i) => i.key,
          create: (i) => {
            if (i.row) return rowFor(i.row);
            let head = catHeads.get(i.key);
            if (!head) {
              head = h('div', { class: 'fb-tcat' }, h('span', { class: 'fb-tcat-name' }), h('span', { class: 'fb-tcat-count' }));
              catHeads.set(i.key, head);
            }
            return head;
          },
        });
        for (const i of items) {
          if (i.row) {
            const node = rows.get(i.row.id)?.el;
            show(node, hit.has(i.row.id));
            if (hit.has(i.row.id)) order.push(i.row.id);
          } else if (i.cat) {
            const head = catHeads.get(i.key);
            setText(head?.firstElementChild, i.cat.name);
            setText(head?.lastElementChild, i.cat.hit === i.cat.all ? String(i.cat.all) : `${i.cat.hit} of ${i.cat.all}`);
            show(head, i.cat.hit > 0);
          }
        }
      } else if (s.view === 'grade' && !sectionOff) {
        ensureBoard(p);
        for (const g of GRADE_ORDER) {
          const col = p.cols.get(g);
          if (!col) continue;
          const mine = list.filter((r) => gradeOf(r.grades[c.product]) === g);
          keyed(col.list, mine, { key: (r) => r.id, create: (r) => cardFor(r) });
          let shown = 0;
          for (const r of mine) {
            const on = hit.has(r.id);
            show(cards.get(r.id)?.el, on);
            if (on) {
              shown += 1;
              order.push(r.id);
            }
          }
          setText(col.count, String(shown));
          setAttr(col.el, 'data-empty', shown ? null : '');
        }
      } else if (s.view === 'dashboard') {
        for (const r of list) if (hit.has(r.id)) order.push(r.id);
      }
    }
    visible = order;
    return total;
  };

  const update = (nc: ComparisonDTO) => {
    c = nc;
    el.style.setProperty('--fb-lanes', String(c.lanes.length));
    if (!panelsBuilt) {
      panelsBuilt = true;
      const prodRef = { id: c.product, name: laneName(c, c.product) } as unknown as ProductDTO;
      for (const p of contributed('product.panels')) productPanels.appendChild(h('section', { class: 'card fb-pp' }, h('h3', { class: 'section-title', text: p.label }), p.render(prodRef)));
    }
    for (const p of parts) {
      keyedFull(p.head.querySelector('.fb-row-cells') as HTMLElement, c.lanes, {
        key: (l) => l,
        create: () => h('span', { class: 'fb-th fb-lh' }),
        update: (node, lane) => {
          setText(node, laneName(c, lane));
          setAttr(node, 'data-role', laneRole(c, lane));
        },
      });
    }
    for (const r of c.rows) {
      rows.get(r.id)?.update(c, r);
      cards.get(r.id)?.update(c, r);
    }
    dash?.update(c);
    if (state) apply(state);
  };
  update(c0);
  return {
    el,
    update,
    apply,
    order: () => visible,
    rowEl: (id) => (el.dataset.view === 'grade' ? cards.get(id)?.el : rows.get(id)?.el),
    mark(id) {
      for (const m of [rows, cards]) for (const [rid, item] of m) setAttr(item.el, 'data-active', rid === id ? '' : null);
    },
  };
}

interface LaneCharts {
  ring: Chart<DonutOpts>;
  cats: Chart<BarsOpts>;
  vs: Chart<BarsOpts>;
}

const laneCharts = new WeakMap<HTMLElement, LaneCharts>();

function laneCard(): HTMLElement {
  const ringHost = h('div', { class: 'fb-lc-ring' });
  const catsHost = h('div', { class: 'fb-lc-catbars' });
  const vsHost = h('div', { class: 'fb-lc-vsbars' });
  const node = h('div', { class: 'fb-lc' },
    h('div', { class: 'fb-lc-top' }, h('span', { class: 'fb-lc-who' }, appIcon('', '', 20, { cls: 'fb-lc-ico' }), h('strong', { class: 'fb-lc-name' })), h('span', { class: 'fb-lc-role' })),
    h('div', { class: 'fb-lc-main' }, ringHost,
      h('div', { class: 'fb-lc-nums' },
        h('div', { class: 'fb-lc-score' }, h('span', { class: 'fb-lc-pct' }), h('span', { class: 'fb-lc-rank' })),
        h('small', { class: 'fb-lc-tally' }),
        h('small', { class: 'fb-lc-tested' }))),
    h('div', { class: 'fb-lc-chart' }, h('span', { class: 'fb-lc-k', text: 'By category' }), catsHost),
    h('div', { class: 'fb-lc-chart' }, h('span', { class: 'fb-lc-k fb-lc-vsk', text: 'Against' }), vsHost));
  laneCharts.set(node, {
    ring: donut(ringHost, { data: [], centreLabel: '', centreValue: '', height: 76, legend: false }),
    cats: bars(catsHost, { data: [], orientation: 'v', height: 40, max: 100, axis: false, labels: false, label: 'Parity by category' }),
    vs: bars(vsHost, { data: [], orientation: 'h', valueLabels: true, max: 100, axis: false, height: VS_ROW, label: 'Parity against the other lanes' }),
  });
  return node;
}

function updateLaneCard(node: HTMLElement, c: ComparisonDTO, lane: string): void {
  const role = laneRole(c, lane);
  const s = c.scores[lane];
  setAttr(node, 'data-role', role);
  setText(node.querySelector('.fb-lc-name'), laneName(c, lane));
  const ico = node.querySelector<HTMLElement>('.fb-lc-ico');
  show(ico, role === 'form');
  if (role === 'form') setAppIcon(ico, lane, laneName(c, lane));
  setText(node.querySelector('.fb-lc-role'), ROLE_LABEL[role]);
  const tally = s && typeof s.parity === 'object' && s.parity ? s.parity : null;
  const counts = tally ? { full: tally.full, partial: tally.partial, none: tally.none, untested: tally.untested ?? 0 } : tallyOf(c, lane);
  const ref = pctOf(s?.reference);
  const pct = pctOf(s?.parity);
  setText(node.querySelector('.fb-lc-pct'), pctText(pct));
  setText(node.querySelector('.fb-lc-rank'), s?.rank && s.of && role !== 'reference' ? `rank ${s.rank} of ${s.of}` : role === 'reference' ? 'not counted' : '');
  const beyond = beyondOf(s);
  const bits = [`${counts.full} full`, `${counts.partial} partial`, `${counts.none} none`];
  if (counts.untested) bits.push(`${counts.untested} untested`);
  if (ref !== null) bits.push(`reference ${pctText(ref)}`);
  if (beyond) bits.push(`${beyond} beyond`);
  setText(node.querySelector('.fb-lc-tally'), bits.join(' · '));
  const t = c.tested?.[lane];
  const f = freshnessOf(c, lane);
  const tested = node.querySelector('.fb-lc-tested');
  setText(tested, `Tested ${t?.version ? `v${t.version}` : 'version unknown'} · ${freshText(f.days, f.stale)}`);
  setAttr(tested, 'data-stale', f.stale ? '' : null);
  const ch = laneCharts.get(node);
  if (!ch) return;
  const total = GRADE_KEYS.reduce((a, g) => a + counts[g], 0);
  ch.ring.update({ data: GRADE_KEYS.map((g) => ({ key: g, label: GRADE_LABEL[g], value: counts[g] })), centreLabel: 'rows', centreValue: total, height: 76, legend: false });
  ch.cats.update({ data: categoryScores(c, lane).map((x) => ({ label: x.name, value: x.pct === null ? null : Number(x.pct.toFixed(1)), text: x.pct === null ? 'untested' : `${x.pct.toFixed(1)}%` })), orientation: 'v', height: 40, max: 100, axis: false, labels: false, label: 'Parity by category' });
  const others = c.lanes.filter((l) => l !== lane && laneRole(c, l) !== 'reference');
  const vs = [lane, ...others];
  ch.vs.update({ data: vs.map((l) => ({ key: l, label: laneName(c, l), value: pctOf(c.scores[l]?.parity), text: pctText(pctOf(c.scores[l]?.parity)), color: l === lane ? undefined : laneRole(c, l) === 'form' ? 'var(--accent)' : 'var(--fb-chart-muted)' })), orientation: 'h', valueLabels: true, max: 100, axis: false, height: vs.length * VS_ROW, label: 'Parity against the other lanes' });
}

function mountApp(root: HTMLElement): { enter: (ctx: RouteContext) => void } {
  const crumbApp = h('span', { class: 'fb-ap-crumb-here', text: '\u00a0' });
  const crumbs = h('nav', { class: 'fb-ap-crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '/board', text: 'Parity board' }), h('span', { class: 'fb-ap-crumb-sep', 'aria-hidden': 'true', text: '/' }), crumbApp);
  const title = h('h1', { class: 'page-title fb-app-title', text: '\u00a0' });
  const titleIcon = appIcon('', '', 40, { cls: 'fb-app-titleicon', eager: true });
  const titleRow = h('div', { class: 'fb-app-titlerow' }, titleIcon, title);
  const tagStatus = h('span', { class: 'fb-tag', 'data-tone': 'status' });
  const tagMethod = h('span', { class: 'fb-tag', 'data-tone': 'method' });
  const tagData = h('span', { class: 'fb-tag', 'data-tone': 'data' });
  const tagCat = h('span', { class: 'fb-tag', 'data-tone': 'category', hidden: true });
  const edited = h('span', { class: 'fb-ap-edited' });
  const tags = h('div', { class: 'fb-ap-tags' }, icon('bookmark', 's', 'fb-ap-tagicon'), tagStatus, tagMethod, tagData, tagCat, edited);
  const headline = h('p', { class: 'lede fb-app-headline', text: '\u00a0' });
  const rivalsOnly = h('p', { class: 'fb-notice', hidden: true, role: 'note' }, icon('info', 's'), h('span'));
  const baseLabel = h('strong', { class: 'fb-base-label' });
  const baseNote = h('span', { class: 'fb-base-note' });
  const also = h('small', { class: 'fb-base-also' });
  const baseline = h('div', { class: 'fb-base' }, h('span', { class: 'fb-base-k', text: 'Baseline' }), baseLabel, baseNote, also);
  const compareLink = h('a', { class: 'btn btn-small btn-ghost', href: '/compare' }, icon('compare', 's'), h('span', { text: 'Compare lanes' }));
  const maintainBtn = h('button', { class: 'btn btn-small', type: 'button', 'data-min-role': 'admin', 'aria-pressed': 'false' }, icon('edit', 's'), h('span', { text: 'Maintain' }));
  const tools = h('div', { class: 'fb-app-tools' }, releaseBadge(), compareLink, maintainBtn);
  const lanes = h('div', { class: 'fb-lcs', 'aria-label': 'Lanes' });
  const tray: Tray = maintainTray();

  const state: State = { view: 'table', sort: 'default', f: { section: '', category: '', grade: '', differ: false, probes: false, gaps: false, q: '' } };
  const tabBtns = new Map<ViewId, HTMLButtonElement>();
  const tabs = h('div', { class: 'fb-db-tabs', role: 'tablist', 'aria-label': 'Views' });
  for (const v of VIEWS) {
    const b = h('button', { class: 'fb-db-tab', type: 'button', role: 'tab', 'aria-selected': 'false', 'data-view-id': v.id }, icon(v.icon, 's'), h('span', { text: v.label }));
    b.addEventListener('click', () => setView(v.id));
    tabBtns.set(v.id, b);
    tabs.appendChild(b);
  }
  const count = h('span', { class: 'fb-db-count', text: '\u00a0' });
  const filterBadge = h('span', { class: 'fb-db-badge', hidden: true });
  const filterBtn = h('button', { class: 'fb-db-tool', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon('filter', 's'), h('span', { text: 'Filter' }), filterBadge);
  const search = h('input', { class: 'fb-db-search', type: 'search', placeholder: 'Search', 'aria-label': 'Search the rows' }) as HTMLInputElement;
  const searchBox = h('label', { class: 'fb-db-tool fb-db-searchbox' }, icon('search', 's'), search);
  const moreBtn = h('button', { class: 'fb-db-tool', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon('more', 's'), h('span', { text: 'More' }));
  const toolbar = h('div', { class: 'fb-db-bar' }, tabs, h('div', { class: 'fb-db-tools' }, count, filterBtn, searchBox, moreBtn));

  const fSection = select([{ value: '', label: 'Every section' }, ...SECTIONS.map((s) => ({ value: s.id, label: s.title }))], '');
  const fCategory = select([{ value: '', label: 'Every category' }], '');
  const fGrade = select([{ value: '', label: 'Any grade' }, ...GRADE_ORDER.map((g) => ({ value: g, label: GRADE_LABEL[g] }))], '');
  const fDiffer = checkbox('Lanes that differ', false);
  const fProbes = checkbox('Probes only', false);
  const fGaps = checkbox('Gaps only', false);
  const fGradeLabel = h('span', { class: 'fb-db-flabel', text: 'Form app grade' });
  const fClear = h('button', { class: 'btn btn-small btn-ghost', type: 'button', text: 'Clear filters' });
  const filterPanel = h('div', { class: 'fb-db-pop' },
    h('p', { class: 'fb-db-pophead', text: 'Filter rows' }),
    h('label', { class: 'fb-db-field' }, h('span', { class: 'fb-db-flabel', text: 'Section' }), fSection),
    h('label', { class: 'fb-db-field' }, h('span', { class: 'fb-db-flabel', text: 'Category' }), fCategory),
    h('label', { class: 'fb-db-field' }, fGradeLabel, fGrade),
    fDiffer.el, fProbes.el, fGaps.el,
    h('div', { class: 'actions' }, fClear));
  const sortItems = new Map<SortKey, HTMLButtonElement>();
  const sortList = h('div', { class: 'fb-db-menu', role: 'menu' });
  for (const s of SORTS) {
    const b = h('button', { class: 'fb-db-mi', type: 'button', role: 'menuitemradio', 'aria-checked': 'false' }, icon('sort', 's'), h('span', { text: s.label }));
    b.addEventListener('click', () => {
      state.sort = s.id;
      refresh();
    });
    sortItems.set(s.id, b);
    sortList.appendChild(b);
  }
  const resetBtn = h('button', { class: 'fb-db-mi', type: 'button', role: 'menuitem' }, icon('refresh', 's'), h('span', { text: 'Reset the view' }));
  const copyBtn = h('button', { class: 'fb-db-mi', type: 'button', role: 'menuitem' }, icon('link', 's'), h('span', { text: 'Copy a link to this view' }));
  const morePanel = h('div', { class: 'fb-db-pop' }, h('p', { class: 'fb-db-pophead', text: 'Sort' }), sortList, h('hr', { class: 'fb-db-sep' }), resetBtn, copyBtn);

  const host = h('div', { class: 'fb-app-host' });
  const wait = h('div', { class: 'fb-wait', role: 'status', hidden: true }, h('span', { class: 'fb-wait-bar', 'aria-hidden': 'true' }), h('span', { text: 'Loading the comparison' }));
  const failed = h('p', { class: 'fb-fail', hidden: true });
  const peek = createPeek({ onClose: () => closePeek(), onStep: (d) => step(d) });
  const page = h('div', { class: 'page page-wide fb-app', 'data-fb-await': '' }, wait, failed,
    h('header', { class: 'page-head fb-app-head' }, crumbs, titleRow, tags, headline, rivalsOnly, baseline, tools),
    lanes, tray.el, h('div', { class: 'fb-db' }, toolbar, h('div', { class: 'fb-app-stage' }, host)), peek.el);
  root.appendChild(page);

  const bodies = new Map<string, Body>();
  const data = new Map<string, ComparisonDTO>();
  const waves = new Map<string, string>();
  let current = '';
  let seq = 0;
  let maintaining = false;
  let wantRow = '';
  let pop: PopoverHandle | null = null;

  const refresh = () => {
    for (const [id, b] of tabBtns) {
      setAttr(b, 'aria-selected', String(id === state.view));
      b.tabIndex = id === state.view ? 0 : -1;
    }
    for (const [id, b] of sortItems) setAttr(b, 'aria-checked', String(id === state.sort));
    const n = filterCount(state.f);
    show(filterBadge, n > 0);
    setText(filterBadge, String(n));
    setAttr(filterBtn, 'data-active', n ? '' : null);
    const b = bodies.get(current);
    const c = data.get(current);
    if (b && c) {
      const hits = b.apply(state);
      const all = c.rows.filter((r) => !r.retired_in).length;
      setText(count, hits === all ? `${num(all)} rows` : `${num(hits)} of ${num(all)} rows`);
    }
  };

  const setView = (v: ViewId) => {
    state.view = v;
    setQuery({ view: v === 'table' ? null : v });
    refresh();
  };

  tabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = VIEWS.findIndex((v) => v.id === state.view);
    const next = VIEWS[(i + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1)) % VIEWS.length];
    setView(next.id);
    tabBtns.get(next.id)?.focus();
  });

  const readFilters = () => {
    state.f.section = fSection.value;
    state.f.category = fCategory.value;
    state.f.grade = fGrade.value;
    state.f.differ = fDiffer.input.checked;
    state.f.probes = fProbes.input.checked;
    state.f.gaps = fGaps.input.checked;
    refresh();
  };
  for (const ctl of [fSection, fCategory, fGrade, fDiffer.input, fProbes.input, fGaps.input]) ctl.addEventListener('change', readFilters);
  const clearFilters = () => {
    fSection.value = '';
    fCategory.value = '';
    fGrade.value = '';
    fDiffer.input.checked = false;
    fProbes.input.checked = false;
    fGaps.input.checked = false;
    readFilters();
  };
  fClear.addEventListener('click', clearFilters);
  let searchTimer = 0;
  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.f.q = search.value.trim().toLowerCase();
      refresh();
    }, 120);
  });
  const togglePop = (anchor: HTMLElement, panel: HTMLElement) => {
    const same = pop && anchor.getAttribute('aria-expanded') === 'true';
    pop?.close();
    pop = null;
    if (same) return;
    pop = openPopover(anchor, panel, { align: 'end', width: '17rem', onClose: () => { pop = null; } });
  };
  filterBtn.addEventListener('click', () => togglePop(filterBtn, filterPanel));
  moreBtn.addEventListener('click', () => togglePop(moreBtn, morePanel));
  resetBtn.addEventListener('click', () => {
    state.sort = 'default';
    search.value = '';
    state.f.q = '';
    pop?.close();
    clearFilters();
    setView('table');
  });
  copyBtn.addEventListener('click', () => {
    pop?.close();
    void navigator.clipboard?.writeText(location.href).catch(() => undefined);
  });

  const fillCategories = (c: ComparisonDTO) => {
    keyed(fCategory, [{ id: '', name: 'Every category' }, ...c.categories], {
      key: (x) => x.id || '_',
      create: (x) => h('option', { value: x.id, text: x.name }),
      update: (o, x) => setText(o, x.name),
    });
    if (state.f.category && !c.categories.some((x) => x.id === state.f.category)) {
      fCategory.value = '';
      state.f.category = '';
    } else fCategory.value = state.f.category;
    setText(fGradeLabel, `${laneName(c, c.product)} grade`);
  };

  const openRow = (id: string, scroll = false) => {
    const c = data.get(current);
    const r = c?.rows.find((x) => x.id === id);
    if (!c || !r) return;
    peek.open(c, r);
    bodies.get(current)?.mark(id);
    setQuery({ row: id });
    if (scroll) bodies.get(current)?.rowEl(id)?.scrollIntoView({ block: 'center' });
  };

  const closePeek = () => {
    const was = peek.rowId();
    peek.close();
    bodies.get(current)?.mark('');
    setQuery({ row: null });
    if (was) bodies.get(current)?.rowEl(was)?.focus({ preventScroll: true });
  };

  const step = (d: 1 | -1) => {
    const order = bodies.get(current)?.order() ?? [];
    if (!order.length) return;
    const i = order.indexOf(peek.rowId());
    const next = order[(i + d + order.length) % order.length];
    openRow(next);
    bodies.get(current)?.rowEl(next)?.scrollIntoView({ block: 'nearest' });
  };

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !peek.rowId() || page.closest('[hidden]') || pop || document.querySelector('[aria-modal="true"]')) return;
    closePeek();
  });

  const reveal = () => {
    const b = bodies.get(current);
    if (!b) return;
    if (!wantRow) return;
    const id = wantRow;
    wantRow = '';
    if (data.get(current)?.rows.some((r) => r.id === id)) openRow(id, true);
    else closePeek();
  };

  const setMaintain = (on: boolean) => {
    maintaining = on && canMaintain();
    setAttr(page, 'data-fb-maintain', maintaining ? '' : null);
    setAttr(maintainBtn, 'aria-pressed', String(maintaining));
    show(tray.el, maintaining);
    setQuery({ maintain: maintaining ? '1' : null });
  };
  maintainBtn.addEventListener('click', () => setMaintain(!maintaining));
  onMe(() => {
    if (maintaining && !canMaintain()) setMaintain(false);
  });

  const header = (c: ComparisonDTO) => {
    const name = laneName(c, c.product);
    setText(crumbApp, name);
    setAppIcon(titleIcon, c.product, name);
    setText(title, c.rivals_only ? `${name} among its rivals` : `${name} vs ${c.baseline_label || laneName(c, c.baseline ?? '')}`);
    setText(document.getElementById('fb-title'), name);
    document.title = `${name} · FormBench`;
    setText(tagStatus, STATUS_LABEL[c.status] ?? c.status);
    setAttr(tagStatus, 'data-status', c.status);
    setText(tagMethod, c.rivals_only ? 'Rivals only' : 'Against a baseline');
    setText(tagData, `Data v${c.release?.version ?? ''}`);
    const wave = waves.get(c.product) ?? '';
    setText(tagCat, wave);
    show(tagCat, Boolean(wave));
    const days = Object.values(c.tested ?? {}).map((t) => daysSince(t?.date ?? null)).filter((d): d is number => d !== null);
    const newest = days.length ? Math.min(...days) : null;
    setText(edited, newest === null ? 'Not tested yet' : newest === 0 ? 'Edited today' : `Edited ${newest === 1 ? '1 day' : `${newest} days`} ago`);
    setText(headline, c.headline || '\u00a0');
    show(rivalsOnly, c.rivals_only);
    setText(rivalsOnly.lastElementChild, c.rivals_only ? `Rivals only. No paid product is a fair baseline for ${name}, so its rows are the lane's common capabilities and the score ranks ${name} among its open rivals, not against a product it replaces.` : '');
    setText(baseLabel, c.rivals_only ? 'None' : c.baseline_label);
    setText(baseNote, c.baseline_note);
    const alsoNames = (c.also_replaces ?? []).map((id) => laneName(c, id));
    setText(also, alsoNames.length ? `Also replaces ${alsoNames.join(', ')}` : '');
    show(also, alsoNames.length > 0);
    keyedFull(lanes, c.lanes, { key: (l) => l, create: laneCard, update: (n, l) => updateLaneCard(n, c, l) });
    fillCategories(c);
  };

  let wavesAsked = false;
  const askWaves = () => {
    if (wavesAsked) return;
    wavesAsked = true;
    window.setTimeout(() => {
      void loadOverview().then((o) => {
        for (const b of o.board) waves.set(b.product, b.wave);
        const c = data.get(current);
        if (c) {
          setText(tagCat, waves.get(c.product) ?? '');
          show(tagCat, Boolean(waves.get(c.product)));
        }
      }).catch(() => { wavesAsked = false; });
    }, 0);
  };

  const showData = (c: ComparisonDTO) => {
    askWaves();
    data.set(c.product, c);
    let b = bodies.get(c.product);
    if (!b) {
      b = buildBody(c, (id) => openRow(id));
      b.el.hidden = c.product !== current;
      bodies.set(c.product, b);
      host.appendChild(b.el);
    } else {
      b.update(c);
    }
    if (c.product !== current) return;
    for (const [id, other] of bodies) show(other.el, id === current);
    header(c);
    tray.show(c, c.product);
    refresh();
    if (peek.rowId()) {
      if (c.rows.some((r) => r.id === peek.rowId())) peek.update(c);
      else closePeek();
    }
    setAttr(page, 'data-fb-await', null);
    reveal();
  };

  const load = (product: string, fresh = false) => {
    const mine = ++seq;
    const known = data.get(product);
    const done = known ? () => undefined : delayedIndicator(() => show(wait, true), () => show(wait, false));
    show(failed, false);
    loadComparison(product, fresh)
      .then((c) => {
        if (mine === seq || c.product !== current) showData(c);
      })
      .catch((err: Error) => {
        if (mine !== seq) return;
        setText(failed, err.message || 'This comparison could not be loaded.');
        show(failed, !known);
      })
      .finally(done);
  };

  onComparison((product) => {
    if (product === ALL) {
      if (current && data.has(current)) load(current, true);
    } else if (data.has(product)) load(product, true);
  });
  onDraft((product) => {
    const c = data.get(product);
    if (!c) return;
    bodies.get(product)?.update(c);
    if (product === current && peek.rowId()) peek.update(c);
  });

  return {
    enter(ctx) {
      const product = ctx.params.product;
      if (product !== current) {
        current = product;
        setAppIcon(titleIcon, product, names.get(product) ?? product);
        if (peek.rowId()) {
          peek.close();
        }
        for (const [id, other] of bodies) show(other.el, id === current);
        const known = data.get(product);
        if (known) {
          header(known);
          tray.show(known, product);
        } else {
          tray.show(null, product);
        }
        setAttr(page, 'data-fb-await', known ? null : '');
        setAttr(compareLink, 'href', `/compare?app=${encodeURIComponent(product)}`);
      }
      const v = ctx.query.get('view') as ViewId | null;
      state.view = v && VIEWS.some((x) => x.id === v) ? v : 'table';
      setMaintain(ctx.query.get('maintain') === '1');
      wantRow = ctx.query.get('row') ?? '';
      if (!wantRow && peek.rowId()) {
        peek.close();
        bodies.get(current)?.mark('');
      }
      if (data.has(product)) {
        refresh();
        queueMicrotask(reveal);
      }
      load(product);
    },
  };
}

export function registerAppPage(): void {
  let app: { enter: (ctx: RouteContext) => void } | null = null;
  registerView({
    id: 'compare',
    path: '/compare/:product',
    nav: 'compare',
    title: (ctx) => names.get(ctx.params.product) ?? 'Comparison',
    mount: (root) => {
      app = mountApp(root);
    },
    enter: (ctx) => app?.enter(ctx),
  });
}
