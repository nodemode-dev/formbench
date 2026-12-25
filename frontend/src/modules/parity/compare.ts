import './page.css';
import './versus.css';
import './compare.css';
import { registerView, type RouteContext } from '../../app/registry';
import { setQuery } from '../../app/router';
import type { BoardItemDTO, ComparisonDTO } from '../../engine/types';
import { barGrid, type BarGridOpts } from '../../ui/charts/bargrid';
import type { Chart } from '../../ui/charts/core';
import { gradeLegend, laneBars, type LaneBarsOpts } from '../../ui/charts/lanebars';
import { pairBars, pairLegend, type PairBar } from '../../ui/charts/pairbars';
import { delayedIndicator, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { checkbox, select } from '../../ui/fields';
import { joinAnd, num } from '../../ui/format';
import { icon } from '../../ui/icons';
import { BY_DEFINITION, gradeAt, inForce, laneKeys, lanesOf, nameOf, pctFrom, replacedName, tallyAt, type Lane } from './lanes';
import { createMatrix, type Matrix, type MatrixSort } from './matrix';
import { ALL, keyedFull, laneRole, loadComparison, loadOverview, onComparison, onOverview, pctText } from './store';
import { categoryGrid, laneBarOpts } from './verdict';

export function pairOf(b: BoardItemDTO): PairBar {
  const g = b.grades ?? { full: 0, partial: 0, none: 0, untested: 0 };
  const n = g.full + g.partial + g.none || 1;
  const against = b.rivals_only ? 'Open rivals only' : b.baseline?.name ?? 'Open rivals only';
  return {
    key: b.product,
    name: b.name,
    against,
    href: `/compare/${b.product}`,
    full: (100 * g.full) / n,
    part: (50 * g.partial) / n,
    value: pctText(b.parity),
    tick: b.best_rival?.parity ?? null,
    tip: `${b.name}: ${pctText(b.parity)}${b.rivals_only ? '' : ` of ${against}`}. ${g.none} missing, ${g.partial} in part.${b.best_rival ? ` Closest open rival: ${b.best_rival.name}, ${pctText(b.best_rival.parity)}.` : ''}`,
  };
}

function finder(): { el: HTMLElement; set: (items: BoardItemDTO[]) => void } {
  let items: BoardItemDTO[] = [];
  const input = h('input', { class: 'cx-find', type: 'search', placeholder: 'Photoshop, Notion, FormCut', 'aria-label': 'Find the product you use now, or a Form app' }) as HTMLInputElement;
  const host = h('div', { class: 'cx-pairs' });
  const soloHost = h('div', { class: 'cx-pairs cx-solo' });
  const none = h('p', { class: 'vs-quiet', hidden: true });
  const solo = h('section', { class: 'vs-block', hidden: true, 'aria-labelledby': 'cx-solo' }, h('header', { class: 'vs-head' }, h('h2', { class: 'vs-h', id: 'cx-solo', text: 'No single product to replace' }), h('p', { class: 'vs-sub', text: 'No paid product is a fair match for these, so they are measured against open apps of the same kind.' })), soloHost);
  const chart = pairBars(host, { rows: [], label: 'Every paid product with the Form app used instead of it' });
  const soloChart = pairBars(soloHost, { rows: [], label: 'Form apps measured against open rivals only' });
  const el = h('div', { class: 'cx-index' }, h('label', { class: 'cx-findbox' }, icon('search'), input), pairLegend(), host, none, solo);
  const paint = () => {
    const q = input.value.trim().toLowerCase();
    const hidden = new Set(items.filter((b) => q && !`${b.name} ${b.product} ${b.baseline?.name ?? ''} ${b.best_rival?.name ?? ''} ${b.wave ?? ''}`.toLowerCase().includes(q)).map((b) => b.product));
    const paired = items.filter((b) => !b.rivals_only && b.baseline);
    const alone = items.filter((b) => b.rivals_only || !b.baseline);
    chart.update({ rows: paired.map(pairOf).sort((a, b) => a.against.localeCompare(b.against)), label: 'Every paid product with the Form app used instead of it', hidden });
    soloChart.update({ rows: alone.map(pairOf).sort((a, b) => a.name.localeCompare(b.name)), label: 'Form apps measured against open rivals only', hidden });
    show(solo, alone.some((b) => !hidden.has(b.product)));
    const empty = items.length > 0 && hidden.size === items.length;
    show(none, empty);
    if (empty) setText(none, `Nothing here is called "${input.value.trim()}". Try the product's name or a Form app's name.`);
  };
  input.addEventListener('input', paint);
  return {
    el,
    set(next) {
      items = next;
      paint();
    },
  };
}

interface Tool {
  el: HTMLElement;
  update: (c: ComparisonDTO) => void;
  apply: (keys: string[], differ: boolean) => void;
}

function buildTool(c0: ComparisonDTO, onOpen: (id: string) => void): Tool {
  let c = c0;
  const say = h('p', { class: 'vs-quiet' });
  const barsHost = h('div', { class: 'vd-chart' });
  const catsHost = h('div');
  const rowsTitle = h('p', { class: 'vs-sub' });
  const rowsHost = h('div', { class: 'vs-host' });
  const none = h('p', { class: 'vs-quiet', hidden: true, text: 'These apps share no graded feature. Pick others.' });
  const main = h('div', { class: 'cx-main' },
    h('section', { class: 'vs-block' }, gradeLegend(), barsHost, say),
    h('section', { class: 'vs-block' }, h('h2', { class: 'vs-h', text: 'By category' }), catsHost),
    h('section', { class: 'vs-block' }, h('header', { class: 'vs-head' }, h('h2', { class: 'vs-h', text: 'Row by row' }), rowsTitle), rowsHost));
  const el = h('div', { class: 'cx-tool' }, none, main);
  let bars: Chart<LaneBarsOpts> | null = null;
  let cats: Chart<BarGridOpts> | null = null;
  let matrix: Matrix | null = null;
  let keys: string[] = [];
  let differ = false;
  let sort: MatrixSort = { key: 'category', dir: 'asc' };

  const paint = () => {
    const shared = inForce(c).filter((r) => keys.every((k) => gradeAt(c, r, k) !== 'untested'));
    const on = shared.length > 0 && keys.length > 0;
    show(none, !on);
    show(main, on);
    if (!on) return;
    const cc: ComparisonDTO = { ...c, rows: shared };
    const lanes: Lane[] = lanesOf(c).filter((l) => keys.includes(l.key)).map((l) => {
      const tally = tallyAt(cc, shared, l.key);
      return { ...l, tally, pct: pctFrom(tally), beyond: shared.filter((r) => r.section === 'beyond' && ['full', 'partial'].includes(gradeAt(c, r, l.key))).length };
    });
    const label = `${joinAnd(lanes.map((l) => l.name))} on the same rows`;
    if (bars) bars.update(laneBarOpts(cc, lanes, label));
    else bars = laneBars(barsHost, laneBarOpts(cc, lanes, label));
    if (cats) cats.update(categoryGrid(cc, shared, lanes));
    else cats = barGrid(catsHost, categoryGrid(cc, shared, lanes));
    matrix ??= createMatrix({ label: 'Shared features, one column per app', onOpen, onSort: (key) => {
      sort = sort.key !== key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : { key: 'category', dir: 'asc' };
      paint();
    } });
    if (!matrix.el.isConnected) rowsHost.appendChild(matrix.el);
    matrix.setData(cc, lanes, shared);
    const got = matrix.apply({ group: sort.key === 'category' ? 'category' : '', sort, section: '', hit: (r) => !differ || new Set(keys.map((k) => gradeAt(c, r, k))).size > 1 });
    const all = inForce(c).length;
    const derived = lanes.some((l) => l.derived);
    setText(say, `Counted over the ${num(shared.length)} rows all of them have a grade for${shared.length === all ? '' : `, out of ${num(all)}`}, so a number here can differ from the app's page.${derived ? ` ${replacedName(c)} is full ${BY_DEFINITION}.` : ''}`);
    setText(rowsTitle, differ ? `${num(got.shown)} rows where the grades differ.` : `${num(got.shown)} rows. Press a feature to open it with its evidence.`);
  };
  return {
    el,
    update(nc) {
      c = nc;
      paint();
    },
    apply(k, d) {
      keys = k;
      differ = d;
      paint();
    },
  };
}

function defaultLanes(c: ComparisonDTO): string[] {
  const all = laneKeys(c);
  const rival = all.find((k) => laneRole(c, k) === 'rival');
  return [c.product, ...(c.baseline_lane ? [c.baseline_lane.product] : []), ...(rival ? [rival] : [])];
}

function mountCompare(root: HTMLElement): { enter: (ctx: RouteContext) => void } {
  const title = h('h1', { class: 'page-title', text: 'What do you use now?' });
  const lede = h('p', { class: 'lede', text: 'Find the product you have. See the Form app people use instead of it, and how close it comes.' });
  const appSel = select([], '');
  appSel.setAttribute('aria-label', 'Form app');
  const chips = h('div', { class: 'cx-chips', role: 'group', 'aria-label': 'Apps to compare' });
  const differ = checkbox('Only rows where the grades differ', false);
  const back = h('a', { class: 'fb-ap-crumbs', href: '/compare' }, icon('arrow-left', 's'), h('span', { text: 'Every product' }));
  const full = h('a', { class: 'btn btn-small', href: '/board' }, h('span', { text: 'Open the full page' }));
  const controls = h('div', { class: 'cx-controls' }, appSel, chips, differ.el, full);
  const index = finder();
  const host = h('div', { class: 'vs-host' });
  const wait = h('div', { class: 'fb-wait', role: 'status', hidden: true }, h('span', { class: 'fb-wait-bar', 'aria-hidden': 'true' }), h('span', { text: 'Loading' }));
  const failed = h('p', { class: 'fb-fail', hidden: true, text: 'This could not be loaded. It will try again when the engine answers.' });
  const stage = h('div', { class: 'fb-app-stage cx-stage' }, index.el, host, wait, failed);
  root.appendChild(h('div', { class: 'page page-wide fb-compare fb-app cx' },
    h('header', { class: 'vs-top' }, back, title, lede, controls), stage));

  const tools = new Map<string, Tool>();
  const data = new Map<string, ComparisonDTO>();
  let product = '';
  let lanes: string[] = [];

  const setMode = () => {
    const on = Boolean(product);
    show(index.el, !on);
    show(controls, on);
    show(back, on);
    show(host, on);
    const c = data.get(product);
    setText(title, !on ? 'What do you use now?' : c ? `${nameOf(c, c.product)}, side by side` : 'Side by side');
    setText(lede, on ? 'Pick any of the apps graded together. The numbers are counted again over the rows they share.' : 'Find the product you have. See the Form app people use instead of it, and how close it comes.');
    for (const [id, t] of tools) show(t.el, id === product);
    setAttr(stage, 'data-wait', on && !c ? '' : null);
    setAttr(controls, 'data-wait', on && !c ? '' : null);
  };

  const fillBoard = (items: BoardItemDTO[]) => {
    index.set(items);
    keyed(appSel, items.slice().sort((a, b) => a.name.localeCompare(b.name)), {
      key: (b) => b.product,
      create: (b) => h('option', { value: b.product, text: b.name }),
    });
    if (product) appSel.value = product;
  };
  onOverview((o) => fillBoard(o.board));

  const apply = () => {
    const c = data.get(product);
    if (!c) return;
    keyedFull(chips, laneKeys(c), {
      key: (l) => l,
      create: (l) => {
        const b = h('button', { class: 'cx-chip', type: 'button', 'aria-pressed': 'false' }, h('i', { 'aria-hidden': 'true' }), h('span'));
        b.addEventListener('click', () => {
          const cur = data.get(product);
          if (!cur) return;
          const next = lanes.includes(l) ? lanes.filter((x) => x !== l) : [...lanes, l];
          if (!next.length) return;
          lanes = laneKeys(cur).filter((x) => next.includes(x));
          setQuery({ lanes: lanes.join(',') });
          apply();
        });
        return b;
      },
      update: (b, l) => {
        setText(b.lastElementChild, nameOf(c, l));
        setAttr(b, 'data-role', laneRole(c, l));
        setAttr(b, 'aria-pressed', String(lanes.includes(l)));
      },
    });
    setAttr(full, 'href', `/compare/${encodeURIComponent(product)}`);
    tools.get(product)?.apply(lanes, differ.input.checked);
  };

  const showData = (c: ComparisonDTO) => {
    data.set(c.product, c);
    let t = tools.get(c.product);
    if (!t) {
      t = buildTool(c, (id) => {
        const a = h('a', { href: `/compare/${encodeURIComponent(c.product)}?row=${encodeURIComponent(id)}` });
        root.appendChild(a);
        a.click();
        a.remove();
      });
      tools.set(c.product, t);
      host.appendChild(t.el);
    } else t.update(c);
    setMode();
    if (c.product !== product) return;
    lanes = lanes.filter((l) => laneKeys(c).includes(l));
    if (!lanes.length) lanes = defaultLanes(c);
    apply();
  };

  const load = (id: string, fresh = false) => {
    if (!id) return;
    const done = data.has(id) ? () => undefined : delayedIndicator(() => show(wait, true), () => show(wait, false));
    show(failed, false);
    loadComparison(id, fresh).then(showData).catch(() => show(failed, !data.has(id))).finally(done);
  };

  const open = (id: string, wanted: string[]) => {
    product = id;
    lanes = wanted;
    if (id) appSel.value = id;
    setMode();
    const known = data.get(id);
    if (known) showData(known);
    else load(id);
  };

  appSel.addEventListener('change', () => {
    setQuery({ app: appSel.value || null, lanes: null });
    open(appSel.value, []);
  });
  differ.input.addEventListener('change', apply);
  onComparison((id) => {
    if (id === ALL) {
      if (product && data.has(product)) load(product, true);
    } else if (data.has(id)) load(id, true);
  });

  return {
    enter(ctx) {
      void loadOverview().then((o) => fillBoard(o.board)).catch(() => show(failed, !product));
      open(ctx.query.get('app') ?? '', (ctx.query.get('lanes') ?? '').split(',').filter(Boolean));
    },
  };
}

export function registerCompare(): void {
  let view: { enter: (ctx: RouteContext) => void } | null = null;
  registerView({
    id: 'compare-index',
    path: '/compare',
    nav: 'compare',
    title: () => 'Compare',
    mount: (root) => {
      view = mountCompare(root);
    },
    enter: (ctx) => view?.enter(ctx),
  });
}
