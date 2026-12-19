import { registerView, type RouteContext } from '../../app/registry';
import { setQuery } from '../../app/router';
import type { BoardItemDTO, ComparisonDTO, ParityRowDTO } from '../../engine/types';
import { delayedIndicator, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { checkbox, select } from '../../ui/fields';
import { num } from '../../ui/format';
import './apppage.css';
import { diverging } from '../../ui/charts';
import { appIcon, setAppIcon } from '../../ui/appicon';
import { ALL, categoryScores, gradeOf, GRADE_LABEL, keyedFull, laneName, laneRole, loadComparison, loadOverview, onComparison, ROLE_LABEL, SECTIONS } from './store';

const DIV_ROW = 26;
const DIV_AXIS = 18;

const POINTS: Record<string, number> = { full: 1, partial: 0.5, none: 0 };

interface CmpBody {
  el: HTMLElement;
  update: (c: ComparisonDTO) => void;
  apply: (lanes: string[], differ: boolean) => void;
}

function sharedOn(row: ParityRowDTO, lanes: string[]): boolean {
  return lanes.every((l) => gradeOf(row.grades[l]) !== 'untested');
}

function differs(row: ParityRowDTO, lanes: string[]): boolean {
  return new Set(lanes.map((l) => gradeOf(row.grades[l]))).size > 1;
}

function buildCmp(c0: ComparisonDTO): CmpBody {
  let c = c0;
  let chosen: string[] = [];
  let onlyDiffer = false;
  const sumBody = h('div', { class: 'fb-cmp-sum' });
  const count = h('p', { class: 'fb-cmp-count', text: '\u00a0' });
  const list = h('div', { class: 'fb-cmp-rows' });
  const none = h('p', { class: 'fb-muted', hidden: true, text: 'These lanes share no graded rows. Pick other lanes.' });
  const divTitle = h('h3', { class: 'fb-dcard-title', text: '\u00a0' });
  const divLeft = h('span');
  const divRight = h('span');
  const divHost = h('div', { class: 'fb-cmp-div' });
  const divNote = h('small', { class: 'fb-muted', hidden: true, text: 'With more than two lanes chosen, the chart compares the first two.' });
  const divCard = h('section', { class: 'fb-dcard fb-cmp-divcard' }, divTitle, h('div', { class: 'fb-cmp-div-legend' }, divLeft, divRight), divHost, divNote);
  const divChart = diverging(divHost, { data: [], height: Math.max(1, c.categories.length) * DIV_ROW + DIV_AXIS, max: 10, format: (v) => v.toFixed(1), label: 'Score difference per category' });
  const el = h('div', { class: 'fb-cmp-body' }, sumBody, divCard, count, h('div', { class: 'fb-matrix fb-cmp-matrix' }, list), none);

  const renderDiv = (shared: ParityRowDTO[]) => {
    const [a, b] = chosen;
    show(divCard, Boolean(a && b));
    if (!a || !b) return;
    show(divNote, chosen.length > 2);
    setText(divTitle, `Score difference per category, ${laneName(c, a)} minus ${laneName(c, b)}`);
    setText(divLeft, `${laneName(c, b)} ahead`);
    setText(divRight, `${laneName(c, a)} ahead`);
    const sa = new Map(categoryScores(c, a, shared).map((x) => [x.id, x]));
    const sb = new Map(categoryScores(c, b, shared).map((x) => [x.id, x]));
    const data = Array.from(sa.values()).map((x) => {
      const pa = x.pct;
      const pb = sb.get(x.id)?.pct ?? null;
      const v = pa === null || pb === null ? null : pa - pb;
      return { key: x.id, label: x.name, value: v, text: v === null ? 'n/a' : `${v > 0 ? '+' : ''}${v.toFixed(1)} pts` };
    });
    divChart.update({ data, height: Math.max(1, data.length) * DIV_ROW + DIV_AXIS, max: 10, format: (v) => v.toFixed(1), label: 'Score difference per category' });
  };

  const render = () => {
    const shared = c.rows.filter((r) => !r.retired_in && sharedOn(r, chosen));
    renderDiv(shared);
    const visible = shared.filter((r) => !onlyDiffer || differs(r, chosen));
    const ids = new Set(visible.map((r) => r.id));
    for (const node of Array.from(list.children) as HTMLElement[]) {
      show(node, ids.has(node.dataset.key ?? ''));
      for (const cell of Array.from(node.querySelectorAll<HTMLElement>('.fb-cell'))) show(cell, chosen.includes(cell.dataset.key ?? ''));
    }
    el.style.setProperty('--fb-lanes', String(chosen.length));
    setText(count, `${num(shared.length)} shared rows${onlyDiffer ? `, ${num(visible.length)} where the grades differ` : ''} of ${num(c.rows.length)}`);
    show(none, shared.length === 0 && chosen.length > 1);
    const scored = shared.filter((r) => r.scored && r.section === 'parity');
    keyedFull(sumBody, chosen, {
      key: (l) => l,
      create: () => h('div', { class: 'fb-lc' }, h('div', { class: 'fb-lc-top' }, h('span', { class: 'fb-lc-who' }, appIcon('', '', 20, { cls: 'fb-lc-ico' }), h('strong', { class: 'fb-lc-name' })), h('span', { class: 'fb-lc-role' })), h('div', { class: 'fb-lc-score' }, h('span', { class: 'fb-lc-pct' })), h('small', { class: 'fb-lc-tally' })),
      update: (node, lane) => {
        const role = laneRole(c, lane);
        setAttr(node, 'data-role', role);
        setText(node.querySelector('.fb-lc-name'), laneName(c, lane));
        const ico = node.querySelector<HTMLElement>('.fb-lc-ico');
        show(ico, role === 'form');
        if (role === 'form') setAppIcon(ico, lane, laneName(c, lane));
        setText(node.querySelector('.fb-lc-role'), ROLE_LABEL[role]);
        let pts = 0;
        let full = 0;
        let partial = 0;
        for (const r of scored) {
          const g = gradeOf(r.grades[lane]);
          pts += POINTS[g] ?? 0;
          if (g === 'full') full += 1;
          if (g === 'partial') partial += 1;
        }
        setText(node.querySelector('.fb-lc-pct'), scored.length ? `${((100 * pts) / scored.length).toFixed(1)}%` : 'n/a');
        setText(node.querySelector('.fb-lc-tally'), `${full} full · ${partial} partial · ${scored.length - full - partial} none, over ${scored.length} shared scored parity rows`);
      },
    });
  };

  const update = (nc: ComparisonDTO) => {
    c = nc;
    const order = new Map(SECTIONS.map((s, i) => [s.id, i]));
    const rows = c.rows.filter((r) => !r.retired_in).slice().sort((a, b) => (order.get(a.section) ?? 0) - (order.get(b.section) ?? 0));
    keyedFull(list, rows, {
      key: (r) => r.id,
      create: () => h('div', { class: 'fb-row-sum fb-cmp-row' }, h('span', { class: 'fb-row-head' }, h('span', { class: 'fb-row-feature' }, h('a')), h('small', { class: 'fb-row-note' })), h('span', { class: 'fb-row-cells' })),
      update: (node, r) => {
        const link = node.querySelector('.fb-row-feature a');
        setText(link, r.feature);
        setAttr(link, 'href', `/compare/${encodeURIComponent(c.product)}?row=${encodeURIComponent(r.id)}`);
        setText(node.querySelector('.fb-row-note'), SECTIONS.find((s) => s.id === r.section)?.title ?? r.section);
        keyedFull(node.querySelector('.fb-row-cells') as HTMLElement, c.lanes, {
          key: (l) => l,
          create: () => h('span', { class: 'fb-cell' }, h('span', { class: 'fb-grade' })),
          update: (cell, lane) => {
            const g = gradeOf(r.grades[lane]);
            const chip = cell.firstElementChild;
            setAttr(chip, 'data-grade', g);
            setText(chip, GRADE_LABEL[g]);
            setAttr(cell, 'title', `${laneName(c, lane)}: ${r.grades[lane]?.evidence ?? 'not graded'}`);
          },
        });
      },
    });
    render();
  };
  update(c0);
  return {
    el,
    update,
    apply(lanes, differ) {
      chosen = lanes.filter((l) => c.lanes.includes(l));
      onlyDiffer = differ;
      render();
    },
  };
}

function defaultLanes(c: ComparisonDTO): string[] {
  const rivals = c.rivals.filter((l) => c.lanes.includes(l)).sort((a, b) => (c.scores[a]?.rank ?? 99) - (c.scores[b]?.rank ?? 99));
  return [c.product, rivals[0] ?? c.lanes.find((l) => l !== c.product) ?? ''].filter(Boolean);
}

function mountCompare(root: HTMLElement): { enter: (ctx: RouteContext) => void } {
  const appSel = select([], '');
  appSel.setAttribute('aria-label', 'Form app');
  const chips = h('div', { class: 'fb-cmp-chips', role: 'group', 'aria-label': 'Lanes to compare' });
  const differ = checkbox('Only rows where the grades differ', false);
  const hint = h('p', { class: 'fb-muted fb-cmp-hint', text: 'Pick two or more lanes. Only rows every chosen lane has a grade for are compared, and the scores are recounted over those rows.' });
  const host = h('div', { class: 'fb-app-host' });
  const wait = h('div', { class: 'fb-wait', role: 'status', hidden: true }, h('span', { class: 'fb-wait-bar', 'aria-hidden': 'true' }), h('span', { text: 'Loading the comparison' }));
  const failed = h('p', { class: 'fb-fail', hidden: true, text: 'This comparison could not be loaded.' });
  root.appendChild(h('div', { class: 'page page-wide fb-compare' },
    h('header', { class: 'page-head' },
      h('p', { class: 'eyebrow', text: 'Compare' }),
      h('h1', { class: 'page-title', text: 'Lanes side by side' }),
      h('p', { class: 'lede', text: 'Two or more products from one comparison, on the rows they share.' })),
    h('div', { class: 'fb-cmp-controls' }, appSel, differ.el, chips),
    hint,
    h('div', { class: 'fb-app-stage' }, host, wait, failed)));

  const bodies = new Map<string, CmpBody>();
  const data = new Map<string, ComparisonDTO>();
  let product = '';
  let lanes: string[] = [];

  void loadOverview().then((o) => {
    const opts = o.board.slice().sort((a: BoardItemDTO, b: BoardItemDTO) => a.name.localeCompare(b.name));
    keyed(appSel, [{ product: '', name: 'Choose a Form app' }, ...opts], {
      key: (b) => b.product || '_',
      create: (b) => h('option', { value: b.product, text: b.name }),
    });
    appSel.value = product;
  }).catch(() => undefined);

  const apply = () => {
    const c = data.get(product);
    if (!c) return;
    keyedFull(chips, c.lanes, {
      key: (l) => l,
      create: (l) => {
        const b = h('button', { class: 'btn btn-small fb-cmp-chip', type: 'button', 'aria-pressed': 'false' }, appIcon('', '', 16, { cls: 'fb-cmp-chip-ico', eager: true }), h('span', { class: 'fb-cmp-chip-name' }));
        b.addEventListener('click', () => {
          const cur = data.get(product);
          if (!cur) return;
          const on = lanes.includes(l);
          lanes = on ? lanes.filter((x) => x !== l) : [...lanes, l];
          lanes = cur.lanes.filter((x) => lanes.includes(x));
          setQuery({ lanes: lanes.join(',') });
          apply();
        });
        return b;
      },
      update: (b, l) => {
        const role = laneRole(c, l);
        setText(b.querySelector('.fb-cmp-chip-name'), laneName(c, l));
        const ico = b.querySelector<HTMLElement>('.fb-cmp-chip-ico');
        show(ico, role === 'form');
        if (role === 'form') setAppIcon(ico, l, laneName(c, l));
        setAttr(b, 'data-role', role);
        setAttr(b, 'aria-pressed', String(lanes.includes(l)));
      },
    });
    bodies.get(product)?.apply(lanes, differ.input.checked);
  };

  const showData = (c: ComparisonDTO) => {
    data.set(c.product, c);
    let b = bodies.get(c.product);
    if (!b) {
      b = buildCmp(c);
      bodies.set(c.product, b);
      host.appendChild(b.el);
    } else b.update(c);
    for (const [id, other] of bodies) show(other.el, id === product);
    if (c.product !== product) return;
    if (!lanes.length) lanes = defaultLanes(c);
    apply();
  };

  const load = (id: string, fresh = false) => {
    if (!id) return;
    const done = data.has(id) ? () => undefined : delayedIndicator(() => show(wait, true), () => show(wait, false));
    show(failed, false);
    loadComparison(id, fresh).then(showData).catch(() => show(failed, !data.has(id))).finally(done);
  };

  appSel.addEventListener('change', () => {
    product = appSel.value;
    lanes = [];
    setQuery({ app: product || null, lanes: null });
    for (const [id, other] of bodies) show(other.el, id === product);
    if (data.has(product)) showData(data.get(product) as ComparisonDTO);
    load(product);
  });
  differ.input.addEventListener('change', apply);
  onComparison((id) => {
    if (id === ALL) {
      if (product && data.has(product)) load(product, true);
    } else if (data.has(id)) load(id, true);
  });

  return {
    enter(ctx) {
      const next = ctx.query.get('app') ?? '';
      const wanted = (ctx.query.get('lanes') ?? '').split(',').filter(Boolean);
      if (next !== product) {
        product = next;
        lanes = wanted;
        appSel.value = product;
        for (const [id, other] of bodies) show(other.el, id === product);
      } else if (wanted.length) lanes = wanted;
      if (data.has(product)) showData(data.get(product) as ComparisonDTO);
      load(product);
    },
  };
}

export function registerCompareMode(): void {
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
