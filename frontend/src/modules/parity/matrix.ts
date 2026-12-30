import type { ComparisonDTO, ParityGrade, ParityRowDTO } from '../../engine/types';
import { h, keyed, setAttr, setText, show, toggle } from '../../ui/dom';
import { num } from '../../ui/format';
import { icon } from '../../ui/icons';
import { BY_DEFINITION, derivedLane, gradeAt, gradeWord, replacedName, shortVersion, starAt, supportLabel, type Lane } from './lanes';
import { pendingCell } from './maintain';
import { gradeChip, setGrade } from './peek';
import { scoreWords, sourcesWords, starWords, unrankedWords } from './stars';
import { GRADE_LABEL, keyedFull, pctText, rowCategory, SECTIONS } from './store';
import type { TesterMark } from './testers';

export interface MatrixSort {
  key: string;
  dir: 'asc' | 'desc';
}

export type MatrixGroup = '' | 'category' | 'grade';

const GRADE_GROUPS: { id: ParityGrade; name: string }[] = [
  { id: 'none', name: 'Missing' },
  { id: 'partial', name: 'Only in part' },
  { id: 'untested', name: 'Not graded yet' },
  { id: 'full', name: 'In full' },
];

export interface MatrixState {
  group: MatrixGroup;
  sort: MatrixSort;
  hit: (r: ParityRowDTO) => boolean;
  section: string;
}

export interface Matrix {
  el: HTMLElement;
  setData: (c: ComparisonDTO, lanes: Lane[], rows: ParityRowDTO[]) => void;
  apply: (s: MatrixState) => { shown: number; order: string[] };
  marks: (m: Map<string, TesterMark>) => void;
  rowEl: (id: string) => HTMLElement | undefined;
  mark: (id: string) => void;
}

const WORST: Record<ParityGrade, number> = { none: 0, partial: 1, untested: 2, full: 3 };

export function rowSorter(c: ComparisonDTO, sort: MatrixSort): (a: ParityRowDTO, b: ParityRowDTO) => number {
  const cat = new Map(c.categories.map((x, i) => [x.id, i]));
  const at = new Map(c.rows.map((x, i) => [x.id, i]));
  const base = (a: ParityRowDTO, b: ParityRowDTO) => (cat.get(a.category) ?? 999) - (cat.get(b.category) ?? 999) || (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0);
  const sign = sort.dir === 'asc' ? 1 : -1;
  if (sort.key === 'feature') return (a, b) => a.feature.localeCompare(b.feature) * sign;
  if (sort.key === 'category') return (a, b) => base(a, b) * sign;
  return (a, b) => (WORST[gradeAt(c, a, sort.key)] - WORST[gradeAt(c, b, sort.key)]) * sign || base(a, b);
}

interface Item {
  key: string;
  row?: ParityRowDTO;
  head?: { name: string; note: string; count: string; level: 'section' | 'category'; on: boolean };
}

export function createMatrix(opts: { onOpen: (id: string) => void; onSort: (key: string) => void; label: string; flat?: boolean }): Matrix {
  let c: ComparisonDTO | null = null;
  let lanes: Lane[] = [];
  let all: ParityRowDTO[] = [];
  let testers = new Map<string, TesterMark>();
  let active = '';
  const rowEls = new Map<string, HTMLElement>();
  const headEls = new Map<string, HTMLElement>();
  const firstBtn = h('button', { type: 'button', class: 'vm-sort' }, h('span', { text: 'Feature' }), h('i', { 'aria-hidden': 'true' }));
  firstBtn.addEventListener('click', () => opts.onSort('feature'));
  const headRow = h('tr', null);
  const first = h('th', { scope: 'col', class: 'vm-first', 'data-key': '' }, firstBtn);
  headRow.appendChild(first);
  const body = h('tbody');
  const table = h('table', { class: 'vm', 'aria-label': opts.label }, h('thead', null, headRow), body);
  const none = h('p', { class: 'vm-none', hidden: true, text: 'No feature matches. Clear the filter or the search to see every row.' });
  const el = h('div', { class: 'vm-wrap', tabindex: '-1' }, table);
  const root = h('div', { class: 'vm-root' }, el, none);
  const fit = () => {
    if (el.offsetWidth) toggle(el, 'is-fit', el.offsetWidth >= (parseFloat(getComputedStyle(table).minInlineSize) || 0));
  };
  new ResizeObserver(fit).observe(el);

  body.addEventListener('click', (e) => {
    const tr = (e.target as Element).closest<HTMLElement>('tr[data-row]');
    if (tr?.dataset.row) opts.onOpen(tr.dataset.row);
  });

  const paintHead = () => {
    root.style.setProperty('--vm-lanes', String(lanes.length));
    setAttr(root, 'data-many', lanes.length > 6 ? '' : null);
    keyedFull(headRow, [{ key: '' } as Lane, ...lanes], {
      key: (l) => l.key,
      create: (l) => {
        const btn = h('button', { type: 'button', class: 'vm-sort' }, h('span', { class: 'vm-lname' }), h('i', { 'aria-hidden': 'true' }));
        btn.addEventListener('click', () => opts.onSort(l.key));
        return h('th', { scope: 'col', class: 'vm-lane' }, btn, h('span', { class: 'vm-lpct' }), h('small', { class: 'vm-lrank', hidden: true }), h('small', { class: 'vm-lver' }));
      },
      update: (th, l) => {
        if (!l.key) return;
        setAttr(th, 'data-kind', l.role);
        setText(th.querySelector('.vm-lname'), l.name);
        setText(th.querySelector('.vm-lpct'), pctText(l.pct));
        const ver = th.querySelector('.vm-lver');
        const v = shortVersion(l.version);
        const now = shortVersion(l.standing?.current ?? '');
        const old = Boolean(l.standing?.behind && now);
        setText(ver, l.derived ? 'by definition' : old ? `${v}, now ${now}` : v);
        setAttr(ver, 'data-warn', old ? '' : null);
        const thin = l.derived ? '' : l.unranked === 'coverage' ? 'Not ranked' : '';
        const rank = th.querySelector<HTMLElement>('.vm-lrank');
        setText(rank, thin);
        show(rank, Boolean(thin));
        const says = [scoreWords(l), unrankedWords(l), old ? `Graded at ${v}, the current release is ${now}` : ''].filter(Boolean).map((t) => `${t}.`).join(' ');
        setAttr(th, 'title', l.derived ? `${l.name}: full on every parity row ${BY_DEFINITION}.` : says ? `${l.name}. ${says}` : null);
      },
    });
  };

  const makeRow = (r: ParityRowDTO): HTMLElement => h('tr', { 'data-row': r.id },
    h('th', { scope: 'row', class: 'vm-first', 'data-key': '' },
      h('span', { class: 'vm-cellhead' },
        h('button', { type: 'button', class: 'vm-open' }),
        h('span', { class: 'vm-cat' }))));

  const fillMark = (badge: HTMLElement | null, mark: TesterMark | undefined) => {
    show(badge, Boolean(mark));
    if (!mark) return;
    setAttr(badge, 'data-state', mark.verified ? 'verified' : 'pending');
    setAttr(badge, 'title', mark.text);
    setAttr(badge, 'aria-label', `Testers: ${mark.text}`);
  };

  const fillRow = (tr: HTMLElement, r: ParityRowDTO) => {
    if (!c) return;
    const cc = c;
    setText(tr.querySelector('.vm-open'), r.feature);
    const known = cc.categories.find((x) => x.id === r.category);
    const cat = r.section === 'parity' ? known?.short ?? rowCategory(cc, r) : '';
    setText(tr.querySelector('.vm-cat'), r.section === 'parity' && !r.scored ? `${cat}, not scored` : cat);
    setAttr(tr, 'data-active', r.id === active ? '' : null);
    const derived = derivedLane(cc);
    keyedFull(tr, [{ key: '' } as Lane, ...lanes], {
      key: (l) => l.key,
      create: (l) => h('td', null, gradeChip(), l.role === 'form' ? h('span', { class: 'vm-test', role: 'img', hidden: true }, icon('test', 's'), icon('verified', 's')) : null),
      update: (td, l) => {
        if (!l.key) return;
        if (l.role === 'form') fillMark(td.querySelector('.vm-test'), testers.get(r.id));
        const cell = r.grades[l.key];
        const own = l.key === derived;
        const draft = own ? undefined : pendingCell(cc.product, r.id, l.key);
        const g = gradeAt(cc, r, l.key);
        setAttr(td, 'data-kind', l.role);
        setAttr(td, 'data-derived', own ? '' : null);
        const star = !draft && starAt(cc, r, l.key);
        setGrade(td.firstElementChild, draft ? String(draft.to) : g, Boolean(draft), star);
        const counts = cell?.source_count !== undefined;
        const support = draft ? '' : star ? ` ${starWords(cell)}` : cell?.support && cell.support !== 'single' ? ` (${supportLabel(cell.support, counts)}${counts ? `, ${sourcesWords(cell)}` : ''})` : cell?.support && !counts ? ` (${supportLabel(cell.support, false)})` : '';
        setAttr(td, 'title', own ? `${l.name}: ${GRADE_LABEL[g]} ${BY_DEFINITION}.` : `${l.name}: ${gradeWord(cc, r, l.key)}. ${cell?.evidence ?? ''}${support}`);
      },
    });
  };

  const rowFor = (r: ParityRowDTO): HTMLElement => {
    let tr = rowEls.get(r.id);
    if (!tr) {
      tr = makeRow(r);
      rowEls.set(r.id, tr);
      fillRow(tr, r);
    }
    return tr;
  };

  const headFor = (key: string): HTMLElement => {
    let tr = headEls.get(key);
    if (!tr) {
      tr = h('tr', { class: 'vm-group' }, h('th', { scope: 'colgroup' }, h('span', { class: 'vm-ghead' }, h('b'), h('span', { class: 'vm-gcount' }), h('small'))));
      headEls.set(key, tr);
    }
    return tr;
  };

  return {
    el: root,
    setData(nc, nl, rows) {
      c = nc;
      lanes = nl;
      all = rows;
      paintHead();
      for (const r of rows) {
        const tr = rowEls.get(r.id);
        if (tr) fillRow(tr, r);
      }
    },
    marks(m) {
      testers = m;
      for (const r of all) {
        const tr = rowEls.get(r.id);
        if (tr) fillRow(tr, r);
      }
    },
    apply(s) {
      if (!c) return { shown: 0, order: [] };
      const cc = c;
      const sort = rowSorter(cc, s.sort);
      const items: Item[] = [];
      const order: string[] = [];
      let shown = 0;
      const on = new Map<string, boolean>();
      for (const sec of SECTIONS) {
        const list = all.filter((r) => r.section === sec.id).sort(sort);
        if (!list.length) continue;
        const hits = list.filter((r) => (!s.section || s.section === sec.id) && s.hit(r));
        for (const r of list) on.set(r.id, false);
        for (const r of hits) on.set(r.id, true);
        shown += hits.length;
        const old = replacedName(cc);
        const name = sec.id === 'parity' ? (cc.rivals_only || !old ? 'Shared features' : `Features of ${old}`) : sec.id === 'beyond' ? 'Beyond' : 'For reference';
        if (!opts.flat) items.push({ key: `s:${sec.id}`, head: { name, note: sec.lede, count: hits.length === list.length ? num(list.length) : `${num(hits.length)} of ${num(list.length)}`, level: 'section', on: hits.length > 0 } });
        const push = (r: ParityRowDTO) => {
          items.push({ key: `r:${r.id}`, row: r });
          if (on.get(r.id)) order.push(r.id);
        };
        if (!s.group) list.forEach(push);
        else {
          const known = new Set(cc.categories.map((x) => x.id));
          const byGrade = s.group === 'grade';
          const groups: { id: string; name: string }[] = byGrade ? GRADE_GROUPS : [...cc.categories, { id: '_', name: 'Other' }];
          for (const g of groups) {
            const mine = list.filter((r) => (byGrade ? gradeAt(cc, r, cc.product) === g.id : g.id === '_' ? !known.has(r.category) : r.category === g.id));
            if (!mine.length) continue;
            const seen = mine.filter((r) => on.get(r.id)).length;
            const out = sec.id === 'parity' ? mine.filter((r) => !r.scored).length : 0;
            items.push({ key: `c:${sec.id}:${g.id}`, head: { name: g.name, note: '', count: `${seen === mine.length ? num(mine.length) : `${num(seen)} of ${num(mine.length)}`}${out ? `, ${num(out)} not scored` : ''}`, level: 'category', on: seen > 0 } });
            mine.forEach(push);
          }
        }
      }
      keyed(body, items, { key: (i) => i.key, create: (i) => (i.row ? rowFor(i.row) : headFor(i.key)) });
      for (const i of items) {
        if (i.row) show(rowEls.get(i.row.id), Boolean(on.get(i.row.id)));
        else if (i.head) {
          const tr = headFor(i.key);
          setAttr(tr, 'data-level', i.head.level);
          setAttr(tr.firstElementChild, 'colspan', String(lanes.length + 1));
          setText(tr.querySelector('b'), i.head.name);
          setText(tr.querySelector('.vm-gcount'), i.head.count);
          setText(tr.querySelector('small'), i.head.note);
          show(tr, i.head.on);
        }
      }
      const arrow = (th: Element | null, key: string) => setAttr(th, 'aria-sort', s.sort.key === key ? (s.sort.dir === 'asc' ? 'ascending' : 'descending') : null);
      arrow(first, 'feature');
      for (const th of Array.from(headRow.children) as HTMLElement[]) if (th.dataset.key) arrow(th, th.dataset.key);
      setAttr(table, 'data-group', s.group || null);
      show(none, shown === 0);
      fit();
      return { shown, order };
    },
    rowEl: (id) => rowEls.get(id),
    mark(id) {
      if (active) setAttr(rowEls.get(active), 'data-active', null);
      active = id;
      if (id) setAttr(rowEls.get(id), 'data-active', '');
    },
  };
}
