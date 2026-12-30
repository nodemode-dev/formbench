import './page.css';
import './versus.css';
import { contributed, registerView, type RouteContext } from '../../app/registry';
import { setQuery } from '../../app/router';
import { onMe } from '../../engine/session';
import type { ComparisonDTO, ParityRowDTO, ProductDTO } from '../../engine/types';
import { delayedIndicator, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { checkbox, select } from '../../ui/fields';
import { joinAnd, num, shortDate } from '../../ui/format';
import { icon } from '../../ui/icons';
import { appIcon, setAppIcon } from '../../ui/appicon';
import { openPopover, type PopoverHandle } from '../../ui/overlay';
import { gradeLegend } from '../../ui/charts/lanebars';
import { createBeyond, type Beyond } from './beyond';
import { columnsOf, columnSwitch } from './columns';
import { countsSources, currentLine, gradeAt, inForce, lanesOf, replacedName, ROLE_WORD, shortVersion, starAt, supportLabel, type Lane } from './lanes';
import { canMaintain, maintainTray, onDraft, type Tray } from './maintain';
import { createMatrix, type Matrix, type MatrixGroup, type MatrixSort } from './matrix';
import { createPeek } from './peek';
import { releaseBadge } from './release';
import { anyStars, starNote } from './stars';
import { ALL, GRADE_LABEL, GRADE_ORDER, keyedFull, laneName, loadComparison, loadOverview, names, onComparison, rowCategory, SECTIONS, STATUS_LABEL } from './store';
import { marksOf, submissionsOf, testerBlock, type Submission, type TesterMark } from './testers';
import { createVerdict, type Verdict } from './verdict';

type ViewId = 'grade' | 'category' | 'table';

const VIEWS: { id: ViewId; label: string; icon: string; group: MatrixGroup }[] = [
  { id: 'grade', label: 'Missing first', icon: 'sort', group: 'grade' },
  { id: 'category', label: 'By category', icon: 'fold', group: 'category' },
  { id: 'table', label: 'One list', icon: 'list', group: '' },
];
const DEFAULT_SORT: MatrixSort = { key: 'category', dir: 'asc' };

interface Filters {
  section: string;
  category: string;
  grade: string;
  differ: boolean;
  behind: boolean;
  tested: boolean;
  probes: boolean;
  star: boolean;
  q: string;
}

interface State {
  view: ViewId;
  sort: MatrixSort;
  f: Filters;
}

function matches(c: ComparisonDTO, r: ParityRowDTO, f: Filters, marks: Map<string, TesterMark>): boolean {
  if (f.category && r.category !== f.category) return false;
  if (f.grade && gradeAt(c, r, c.product) !== f.grade) return false;
  if (f.probes && !r.probe) return false;
  if (f.star && !starAt(c, r, c.product)) return false;
  if (f.tested && !marks.has(r.id)) return false;
  if (f.differ && new Set(c.lanes.map((l) => gradeAt(c, r, l)).filter((g) => g !== 'untested')).size < 2) return false;
  if (f.behind) {
    const rank = { none: 0, partial: 1, full: 2, untested: -1 };
    const mine = rank[gradeAt(c, r, c.product)];
    if (mine < 0 || !c.rivals.some((l) => rank[gradeAt(c, r, l)] > mine)) return false;
  }
  if (f.q) {
    const hay = `${r.feature} ${r.baseline_note ?? ''} ${rowCategory(c, r)} ${r.id}`.toLowerCase();
    if (!f.q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

function mainRows(c: ComparisonDTO): ParityRowDTO[] {
  return inForce(c).filter((r) => r.section !== 'beyond');
}

interface Method {
  el: HTMLElement;
  update: (c: ComparisonDTO, lanes: Lane[]) => void;
}

function methodBlock(c0: ComparisonDTO): Method {
  const note = h('p', { class: 'vs-prose' });
  const support = h('p', { class: 'vs-prose', hidden: true });
  const body = h('tbody');
  const table = h('div', { class: 'vs-scroll' }, h('table', { class: 'vs-plain' },
    h('thead', null, h('tr', null, ['Product', 'Part in this comparison', 'Version graded', 'Newest release known', 'Read on'].map((t) => h('th', { scope: 'col', text: t })))), body));
  const panels = h('div', { class: 'fb-product-panels' });
  const prodRef = { id: c0.product, name: laneName(c0, c0.product) } as unknown as ProductDTO;
  for (const p of contributed('product.panels')) panels.appendChild(h('section', { class: 'vs-panel' }, h('h3', { class: 'vs-h3', text: p.label }), p.render(prodRef)));
  const el = h('section', { class: 'vs-block', 'aria-labelledby': 'vs-method' },
    h('header', { class: 'vs-head' }, h('h2', { class: 'vs-h', id: 'vs-method', text: 'What was read, and when' }), note, support), table, panels);
  return {
    el,
    update(c, lanes) {
      setText(note, c.baseline_note);
      show(note, Boolean(c.baseline_note));
      const n = { run: 0, independent: 0, maker: 0, single: 0 } as Record<string, number>;
      let all = 0;
      for (const r of inForce(c)) for (const l of c.lanes) {
        const s = r.grades[l]?.support;
        if (s && s in n) {
          n[s] += 1;
          all += 1;
        }
      }
      show(support, all > 0);
      const counts = countsSources(c);
      setText(support, counts
        ? `Of ${num(all)} grades, ${num(n.run + n.independent + n.maker)} rest on three separate sources or more${n.run ? `, ${num(n.run)} of them with a run of our own` : ''}. The other ${num(n.single)} have fewer. The maker's website counts as one source, its manual as one, its source code as one, a run of our own as one, and each other publisher as one.`
        : `How well the grades are supported: ${Object.keys(n).filter((k) => n[k]).map((k) => `${supportLabel(k, false).toLowerCase()} for ${num(n[k])}`).join(', ')}.`);
      keyedFull(body, lanes, {
        key: (l) => l.key,
        create: () => h('tr', null, h('th', { scope: 'row' }), h('td'), h('td'), h('td'), h('td')),
        update: (tr, l) => {
          const cells = tr.children;
          setText(cells[0], l.name);
          setText(cells[1], ROLE_WORD[l.role]);
          const graded = c.tested?.[l.key]?.version ?? '';
          setText(cells[2], l.derived ? 'Not graded: full by definition' : shortVersion(graded) || graded || 'No version number');
          const now = l.standing?.current ?? c.current?.[l.key]?.version ?? '';
          setText(cells[3], l.standing?.behind ? `${shortVersion(now) || now}, newer than the grade` : shortVersion(now) || now || 'Not known');
          setAttr(cells[3], 'data-warn', l.standing?.behind ? '' : null);
          const date = c.tested?.[l.key]?.date;
          setText(cells[4], l.derived ? 'With its rows' : date ? shortDate(date) : 'No date');
        },
      });
    },
  };
}

interface Body {
  el: HTMLElement;
  matrix: Matrix;
  verdict: Verdict;
  beyond: Beyond;
  method: Method;
  testers: ReturnType<typeof testerBlock>;
  marks: Map<string, TesterMark>;
  subs: Submission[] | null;
  asked: boolean;
}

function mountApp(root: HTMLElement): { enter: (ctx: RouteContext) => void } {
  const crumbApp = h('span', { class: 'fb-ap-crumb-here', text: '\u00a0' });
  const crumbs = h('nav', { class: 'fb-ap-crumbs', 'aria-label': 'Breadcrumb' }, h('a', { href: '/board', text: 'Parity board' }), h('span', { class: 'fb-ap-crumb-sep', 'aria-hidden': 'true', text: '/' }), crumbApp);
  const title = h('h1', { class: 'page-title fb-app-title', text: '\u00a0' });
  const titleIcon = appIcon('', '', 40, { cls: 'fb-app-titleicon', eager: true });
  const verText = h('span');
  const verLine = h('p', { class: 'vs-version' }, icon('clock', 's'), verText);
  const also = h('p', { class: 'vs-quiet', hidden: true });
  const tagStatus = h('span', { class: 'fb-tag', 'data-tone': 'status' });
  const tagCat = h('span', { class: 'fb-tag', 'data-tone': 'category', hidden: true });
  const compareLink = h('a', { class: 'btn btn-small', href: '/compare' }, icon('compare', 's'), h('span', { text: 'Pick who to compare' }));
  const stageLink = h('a', { class: 'btn btn-small', href: '/test' }, icon('test', 's'), h('span', { text: 'Test it' }));
  const maintainBtn = h('button', { class: 'btn btn-small', type: 'button', 'data-min-role': 'admin', 'aria-pressed': 'false' }, icon('edit', 's'), h('span', { text: 'Maintain' }));
  const tools = h('div', { class: 'vs-tools' }, stageLink, compareLink, maintainBtn, releaseBadge(), h('span', { class: 'vs-tags' }, tagCat, tagStatus));
  const tray: Tray = maintainTray();

  const state: State = { view: 'grade', sort: { ...DEFAULT_SORT }, f: { section: '', category: '', grade: '', differ: false, behind: false, tested: false, probes: false, star: false, q: '' } };
  const tabBtns = new Map<ViewId, HTMLButtonElement>();
  const tabs = h('div', { class: 'fb-db-tabs', role: 'tablist', 'aria-label': 'Order of the features' });
  for (const v of VIEWS) {
    const b = h('button', { class: 'fb-db-tab', type: 'button', role: 'tab', 'aria-selected': 'false', 'data-view-id': v.id }, icon(v.icon, 's'), h('span', { text: v.label }));
    b.addEventListener('click', () => setView(v.id));
    tabBtns.set(v.id, b);
    tabs.appendChild(b);
  }
  const count = h('span', { class: 'fb-db-count', 'aria-live': 'polite', text: '\u00a0' });
  const filterBadge = h('span', { class: 'fb-db-badge', hidden: true });
  const filterBtn = h('button', { class: 'fb-db-tool', type: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon('filter', 's'), h('span', { text: 'Filter' }), filterBadge);
  const search = h('input', { class: 'fb-db-search', type: 'search', placeholder: 'Find a feature', 'aria-label': 'Find a feature' }) as HTMLInputElement;
  const searchBox = h('label', { class: 'fb-db-tool fb-db-searchbox' }, icon('search', 's'), search);
  const linkBtn = h('button', { class: 'fb-db-tool', type: 'button', 'aria-label': 'Copy a link to this view', title: 'Copy a link to this view' }, icon('link', 's'));
  const toolbar = h('div', { class: 'fb-db-bar' }, tabs, h('div', { class: 'fb-db-tools' }, count, filterBtn, searchBox, linkBtn));

  const fSection = select([{ value: '', label: 'Every section' }, ...SECTIONS.filter((s) => s.id !== 'beyond').map((s) => ({ value: s.id, label: s.title }))], '');
  const fCategory = select([{ value: '', label: 'Every category' }], '');
  const fGrade = select([{ value: '', label: 'Any grade' }, ...GRADE_ORDER.map((g) => ({ value: g, label: GRADE_LABEL[g] }))], '');
  const fDiffer = checkbox('The apps differ', false);
  const fBehind = checkbox('An open rival does better', false);
  const fTested = checkbox('People have tested it', false);
  const fProbes = checkbox('Can be tested here', false);
  const fStar = checkbox('Its grade has an asterisk', false);
  const fGradeLabel = h('span', { class: 'fb-db-flabel', text: 'Form app grade' });
  const fClear = h('button', { class: 'btn btn-small btn-ghost', type: 'button', text: 'Clear filters' });
  const filterPanel = h('div', { class: 'fb-db-pop' },
    h('p', { class: 'fb-db-pophead', text: 'Show only' }),
    h('label', { class: 'fb-db-field' }, h('span', { class: 'fb-db-flabel', text: 'Section' }), fSection),
    h('label', { class: 'fb-db-field' }, h('span', { class: 'fb-db-flabel', text: 'Category' }), fCategory),
    h('label', { class: 'fb-db-field' }, fGradeLabel, fGrade),
    fStar.el, fBehind.el, fDiffer.el, fTested.el, fProbes.el,
    h('div', { class: 'actions' }, fClear));
  show(fTested.el, false);

  const verdictHost = h('div', { class: 'vs-host' });
  const matrixHost = h('div', { class: 'vs-host' });
  const tailHost = h('div', { class: 'vs-host' });
  const tableTitle = h('h2', { class: 'vs-h', id: 'vs-rows', text: 'Every feature' });
  const tableSub = h('p', { class: 'vs-sub', text: 'Press a feature for the evidence and sources behind each grade. Press a name at the top to sort by it.' });
  const columns = columnSwitch(() => flipColumns());
  const tableBlock = h('section', { class: 'vs-block', 'aria-labelledby': 'vs-rows' }, h('header', { class: 'vs-head' }, tableTitle, tableSub), toolbar, gradeLegend(), columns.el, matrixHost, starNote());
  const beyondHost = h('div', { class: 'vs-host' });
  const wait = h('div', { class: 'fb-wait', role: 'status', hidden: true }, h('span', { class: 'fb-wait-bar', 'aria-hidden': 'true' }), h('span', { text: 'Loading the comparison' }));
  const failed = h('p', { class: 'fb-fail', hidden: true });
  const peek = createPeek({ onClose: () => closePeek(), onStep: (d) => step(d) });
  const page = h('div', { class: 'page page-wide fb-app vs-page', 'data-fb-await': '' }, wait, failed,
    h('header', { class: 'vs-top' }, crumbs, h('div', { class: 'fb-app-titlerow' }, titleIcon, title), verLine, also, tools),
    tray.el, verdictHost, tableBlock, beyondHost, tailHost, peek.el);
  root.appendChild(page);

  const bodies = new Map<string, Body>();
  const data = new Map<string, ComparisonDTO>();
  const waves = new Map<string, string>();
  let order: string[] = [];
  let current = '';
  let seq = 0;
  let maintaining = false;
  let everyColumn = false;
  let wantRow = '';
  let pop: PopoverHandle | null = null;

  const refresh = () => {
    for (const [id, b] of tabBtns) {
      setAttr(b, 'aria-selected', String(id === state.view));
      b.tabIndex = id === state.view ? 0 : -1;
    }
    const f = state.f;
    const n = [f.section, f.category, f.grade].filter(Boolean).length + [f.differ, f.behind, f.tested, f.probes, f.star].filter(Boolean).length;
    show(filterBadge, n > 0);
    setText(filterBadge, String(n));
    setAttr(filterBtn, 'data-active', n ? '' : null);
    const b = bodies.get(current);
    const c = data.get(current);
    if (!b || !c) return;
    const got = b.matrix.apply({ group: VIEWS.find((v) => v.id === state.view)?.group ?? '', sort: state.sort, section: f.section, hit: (r) => matches(c, r, f, b.marks) });
    order = got.order;
    const all = mainRows(c).length;
    setText(count, got.shown === all ? `${num(all)} rows` : `${num(got.shown)} of ${num(all)} rows`);
  };

  const setView = (v: ViewId) => {
    state.view = v;
    state.sort = { ...DEFAULT_SORT };
    setQuery({ view: v === 'grade' ? null : v });
    refresh();
  };

  const sortBy = (key: string) => {
    const same = state.sort.key === key;
    if (same && state.sort.dir === 'desc') state.sort = { ...DEFAULT_SORT };
    else state.sort = { key, dir: same ? 'desc' : 'asc' };
    state.view = 'table';
    setQuery({ view: 'table' });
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
    state.f = { ...state.f, section: fSection.value, category: fCategory.value, grade: fGrade.value, differ: fDiffer.input.checked, behind: fBehind.input.checked, tested: fTested.input.checked, probes: fProbes.input.checked, star: fStar.input.checked };
    refresh();
  };
  const boxes = [fDiffer, fBehind, fTested, fProbes, fStar];
  for (const ctl of [fSection, fCategory, fGrade, ...boxes.map((b) => b.input)]) ctl.addEventListener('change', readFilters);
  const setFilters = (to: { section?: string; category?: string; grade?: string }) => {
    fSection.value = to.section ?? '';
    fCategory.value = to.category ?? '';
    fGrade.value = to.grade ?? '';
    for (const b of boxes) b.input.checked = false;
    readFilters();
  };
  fClear.addEventListener('click', () => setFilters({}));
  const scrollTo = (el: HTMLElement | undefined) => el?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const showRows = () => scrollTo(tableBlock);
  const matrixWith = (id: string): Matrix | undefined => {
    const b = bodies.get(current);
    return b?.beyond.matrix.rowEl(id) ? b.beyond.matrix : b?.matrix;
  };
  const markRow = (id: string) => {
    const b = bodies.get(current);
    b?.matrix.mark(id);
    b?.beyond.matrix.mark(id);
  };

  let searchTimer = 0;
  search.addEventListener('input', () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      state.f.q = search.value.trim().toLowerCase();
      refresh();
    }, 120);
  });
  filterBtn.addEventListener('click', () => {
    const same = pop && filterBtn.getAttribute('aria-expanded') === 'true';
    pop?.close();
    pop = null;
    if (!same) pop = openPopover(filterBtn, filterPanel, { align: 'end', width: '17rem', onClose: () => { pop = null; } });
  });
  linkBtn.addEventListener('click', () => void navigator.clipboard?.writeText(location.href).catch(() => undefined));

  const fillCategories = (c: ComparisonDTO) => {
    keyed(fCategory, [{ id: '', name: 'Every category' }, ...c.categories], {
      key: (x) => x.id || '_',
      create: (x) => h('option', { value: x.id, text: x.name }),
      update: (o, x) => setText(o, x.name),
    });
    if (!c.categories.some((x) => x.id === state.f.category)) state.f.category = '';
    fCategory.value = state.f.category;
    setText(fGradeLabel, `${laneName(c, c.product)} grade`);
  };

  const openRow = (id: string, scroll = false) => {
    const c = data.get(current);
    const r = c?.rows.find((x) => x.id === id);
    const b = bodies.get(current);
    if (!c || !r || !b) return;
    peek.open(c, r, b.marks.get(id));
    markRow(id);
    setQuery({ row: id });
    if (scroll) matrixWith(id)?.rowEl(id)?.scrollIntoView({ block: 'center' });
  };

  const closePeek = () => {
    const was = peek.rowId();
    peek.close();
    markRow('');
    setQuery({ row: null });
    if (was) matrixWith(was)?.rowEl(was)?.querySelector<HTMLElement>('.vm-open')?.focus({ preventScroll: true });
  };

  const step = (d: 1 | -1) => {
    const extra = bodies.get(current)?.beyond.order() ?? [];
    const list = extra.includes(peek.rowId()) ? extra : order;
    if (!list.length) return;
    const i = list.indexOf(peek.rowId());
    const next = list[(i + d + list.length) % list.length];
    openRow(next);
    matrixWith(next)?.rowEl(next)?.scrollIntoView({ block: 'nearest' });
  };

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !peek.rowId() || page.closest('[hidden]') || pop || document.querySelector('[aria-modal="true"]')) return;
    closePeek();
  });

  const reveal = () => {
    if (!wantRow || !bodies.has(current)) return;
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
    setText(title, c.rivals_only ? `${name} among its open rivals` : `${name} against ${replacedName(c)}`);
    setText(document.getElementById('fb-title'), name);
    document.title = `${name} · FormBench`;
    setText(tagStatus, STATUS_LABEL[c.status] ?? c.status);
    setAttr(tagStatus, 'data-status', c.status);
    const wave = waves.get(c.product) ?? '';
    setText(tagCat, wave);
    show(tagCat, Boolean(wave));
    const v = currentLine(name, c.standing?.[c.product]);
    setText(verText, v.text);
    setAttr(verLine, 'data-state', v.state);
    const more = (c.also_replaces ?? []).map((id) => laneName(c, id));
    setText(also, more.length ? `Also used instead of ${joinAnd(more)}.` : '');
    show(also, more.length > 0);
    setAttr(stageLink, 'href', `/test?product=${encodeURIComponent(c.product)}`);
    setText(tableSub, `${c.rivals_only ? '' : `Every row is a feature of ${replacedName(c)}${mainRows(c).some((r) => r.section === 'reference') ? ', until the ones for reference at the end' : ''}. `}Press a feature for the evidence behind each grade, or a name at the top to sort by it.`);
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

  const askTesters = (c: ComparisonDTO, b: Body) => {
    if (b.asked) return;
    b.asked = true;
    void submissionsOf(c.product).then((list) => {
      b.subs = list;
      b.marks = marksOf(list ?? []);
      b.testers.set(laneName(c, c.product), data.get(c.product) ?? c, list);
      b.matrix.marks(b.marks);
      b.beyond.matrix.marks(b.marks);
      if (c.product !== current) return;
      show(fTested.el, b.marks.size > 0);
      const id = peek.rowId();
      const now = data.get(current);
      if (id && now) peek.update(now, b.marks.get(id));
    });
  };

  const build = (c: ComparisonDTO, lanes: Lane[]): Body => {
    const matrix = createMatrix({ label: `Every feature of ${laneName(c, c.product)}, one column per app`, onOpen: (id) => openRow(id), onSort: sortBy });
    const verdict = createVerdict(c, lanes, {
      open: (id) => openRow(id),
      category: (id) => {
        setFilters({ category: id });
        showRows();
      },
      beyond: () => scrollTo(bodies.get(current)?.beyond.el),
      grade: () => {
        setView('grade');
        setFilters({ section: 'parity' });
        showRows();
      },
      columns: () => flipColumns(),
    });
    const beyond = createBeyond(c, lanes, (id) => openRow(id), () => flipColumns());
    beyondHost.appendChild(beyond.el);
    const method = methodBlock(c);
    const testers = testerBlock((id) => openRow(id));
    const tail = h('div', { class: 'vs-tail' }, method.el, testers.el);
    verdictHost.appendChild(verdict.el);
    matrixHost.appendChild(matrix.el);
    tailHost.appendChild(tail);
    return { el: tail, matrix, verdict, beyond, method, testers, marks: new Map(), subs: null, asked: false };
  };

  const fillBody = (c: ComparisonDTO) => {
    const lanes = lanesOf(c);
    setAttr(page, 'data-nostars', anyStars(c) ? null : '');
    let b = bodies.get(c.product);
    if (!b) {
      b = build(c, lanes);
      bodies.set(c.product, b);
    }
    b.verdict.update(c, lanes, everyColumn);
    b.beyond.update(c, lanes, everyColumn);
    b.matrix.setData(c, columnsOf(lanes, everyColumn), mainRows(c));
    b.method.update(c, lanes);
    if (c.product === current) columns.set(lanes, everyColumn);
    return b;
  };

  const flipColumns = () => {
    everyColumn = !everyColumn;
    if (!everyColumn && data.get(current)?.references.includes(state.sort.key)) state.sort = { ...DEFAULT_SORT };
    for (const c of data.values()) fillBody(c);
    refresh();
  };

  const showBodies = () => {
    for (const [id, b] of bodies) for (const el of [b.el, b.verdict.el, b.matrix.el, b.beyond.el]) show(el, id === current);
  };

  const showData = (c: ComparisonDTO) => {
    askWaves();
    data.set(c.product, c);
    const b = fillBody(c);
    showBodies();
    if (c.product !== current) return;
    header(c);
    show(fTested.el, b.marks.size > 0);
    tray.show(c, c.product);
    refresh();
    const id = peek.rowId();
    if (id) {
      if (c.rows.some((r) => r.id === id)) peek.update(c, b.marks.get(id));
      else closePeek();
    }
    setAttr(page, 'data-fb-await', null);
    reveal();
    askTesters(c, b);
  };

  const load = (product: string, fresh = false) => {
    const mine = ++seq;
    const known = data.get(product);
    const done = known ? () => undefined : delayedIndicator(() => show(wait, true), () => show(wait, false));
    show(failed, false);
    loadComparison(product, fresh)
      .then((c) => {
        if ((mine === seq || c.product !== current) && data.get(product) !== c) showData(c);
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
    const b = fillBody(c);
    if (product !== current) return;
    refresh();
    const id = peek.rowId();
    if (id) peek.update(c, b.marks.get(id));
  });

  return {
    enter(ctx) {
      const product = ctx.params.product;
      const switched = product !== current;
      if (switched) {
        current = product;
        setAppIcon(titleIcon, product, names.get(product) ?? product);
        if (peek.rowId()) peek.close();
        const known = data.get(product);
        showBodies();
        if (known) {
          header(known);
          columns.set(lanesOf(known), everyColumn);
          tray.show(known, product);
          show(fTested.el, (bodies.get(product)?.marks.size ?? 0) > 0);
        } else {
          tray.show(null, product);
        }
        setAttr(page, 'data-fb-await', known ? null : '');
        setAttr(compareLink, 'href', `/compare?app=${encodeURIComponent(product)}`);
        fSection.value = '';
        fCategory.value = '';
        fGrade.value = '';
        for (const b of boxes) b.input.checked = false;
        search.value = '';
        state.f = { section: '', category: '', grade: '', differ: false, behind: false, tested: false, probes: false, star: false, q: '' };
      }
      const v = ctx.query.get('view') as ViewId | null;
      const next = v && VIEWS.some((x) => x.id === v) ? v : 'grade';
      if (switched || next !== state.view) state.sort = { ...DEFAULT_SORT };
      state.view = next;
      setMaintain(ctx.query.get('maintain') === '1');
      wantRow = ctx.query.get('row') ?? '';
      if (!wantRow && peek.rowId()) {
        peek.close();
        markRow('');
      }
      if (data.has(product)) {
        refresh();
        queueMicrotask(reveal);
      }
      load(product);
    },
  };
}

export function registerProductPage(): void {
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
