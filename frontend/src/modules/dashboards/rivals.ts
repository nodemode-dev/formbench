import type { Analytics, GradeCounts, RivalStat } from '../../engine/analytics-types';
import { loadAnalytics } from '../../engine/analytics';
import type { ParityTallyDTO, ProductDTO } from '../../engine/types';
import { products } from '../../engine/catalog';
import { navigate, setQuery } from '../../app/router';
import { withBase } from '../../app/base';
import { h, keyed, setAttr, setText, show, toggle } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { appIcon } from '../../ui/appicon';
import { card, cardGrid, kpiCard, legendChips } from '../../ui/dashkit';
import { PAIR_LABEL, PAIR_NAMES, pairRow, shortVersion } from '../parity/lanes';
import { scoreWords, starNote, unrankedWords } from '../parity/stars';
import { loadComparisons, pctOf } from '../parity/store';
import { plural } from '../../ui/format';
import { bars, donut, dumbbell, seriesColor } from '../../ui/charts';

const series = (i: number) => seriesColor(undefined, i);
import { dashScaffold } from './tabs';
import './rivals.css';

const KINDS = ['form', 'commercial', 'freeware', 'freemium', 'open-source', 'source-available'] as const;
const KIND_LABEL: Record<string, string> = {
  form: 'Form',
  commercial: 'Commercial',
  freeware: 'Freeware',
  freemium: 'Freemium',
  'open-source': 'Open source',
  'source-available': 'Source available',
  unknown: 'Unknown',
};
const GRADES = ['full', 'partial', 'none', 'untested'] as const;
const TOP_N = 12;

function kindIndex(kind: string): number {
  const i = (KINDS as readonly string[]).indexOf(kind);
  return i < 0 ? 8 : i;
}

function kindColor(kind: string): string {
  return series(kindIndex(kind));
}

function kindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? kind;
}

function zero(): GradeCounts {
  return { full: 0, partial: 0, none: 0, untested: 0 };
}

function tally(v: ParityTallyDTO | number | null | undefined): ParityTallyDTO | null {
  return v && typeof v === 'object' ? v : null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function shortLicence(text: string): string {
  const t = text.trim();
  if (!t) return 'Not read';
  if (/^(LicenseRef-)?(proprietary|commercial|closed)/i.test(t)) return 'Proprietary';
  const first = t.split(/[\s;,:(]/)[0];
  return t.length <= 18 ? t : /\d|^(MIT|ISC|Unlicense)$/.test(first) ? first : 'Its own licence';
}

function pctLabel(n: number | null): string {
  return n === null ? 'n/a' : `${round1(n)}%`;
}

type SortKey = 'name' | 'kind' | 'licence' | 'version' | 'appears' | 'parity';

function gradeBar(g: GradeCounts): HTMLElement {
  const el = h('span', { class: 'rv-grades', role: 'img' });
  for (const k of GRADES) el.appendChild(h('i', { 'data-grade': k }));
  patchGradeBar(el, g);
  return el;
}

function patchGradeBar(el: HTMLElement, g: GradeCounts): void {
  const total = GRADES.reduce((a, k) => a + g[k], 0);
  const parts = Array.from(el.children) as HTMLElement[];
  GRADES.forEach((k, i) => {
    const w = total ? `${(g[k] / total) * 100}%` : '0%';
    if (parts[i].style.inlineSize !== w) parts[i].style.inlineSize = w;
  });
  setAttr(el, 'aria-label', total ? `${g.full} full, ${g.partial} partial, ${g.none} missing, ${g.untested} untested` : 'No graded rows');
  setAttr(el, 'title', total ? `Full ${g.full}  Partial ${g.partial}  Missing ${g.none}  Untested ${g.untested}` : 'No graded rows');
}

function kindChip(kind: string): HTMLElement {
  const chip = h('span', { class: 'rv-kind', 'data-kind': kind }, h('i', { class: 'rv-kind-dot' }), kindLabel(kind));
  chip.style.setProperty('--rv-kind', kindColor(kind));
  return chip;
}

function csv(rows: RivalStat[], appName: (id: string) => string): string {
  const q = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Product', 'Kind', 'Licence', 'Latest version', 'Appears in', 'Rival', 'Reference', 'Baseline', 'Average parity where ranked', 'Average parity with three sources for every grade', 'Comparisons without a rank', 'Grades with an asterisk', 'Full', 'Partial', 'Missing', 'Untested', 'Comparisons'];
  return [head.join(','), ...rows.map((r) => [r.name, kindLabel(r.kind), r.licence, r.latest_version, r.appears_in.length, r.role_counts.rival, r.role_counts.reference, r.role_counts.baseline, r.avg_parity, r.avg_read ?? null, r.thin ?? null, r.starred ?? null, r.grades.full, r.grades.partial, r.grades.none, r.grades.untested, r.appears_in.map(appName).join('; ')].map(q).join(','))].join('\n');
}

export function mount(root: HTMLElement): () => void {
  const cleanups: (() => void)[] = [];
  let data: Analytics | null = null;
  let catalogue: ProductDTO[] = [];
  let query = '';
  let kindFilter = 'all';
  let sortKey: SortKey = 'appears';
  let sortDir: 1 | -1 = -1;
  let selected: string | null = new URLSearchParams(location.search).get('rival');

  const appName = (id: string) => data?.apps.find((a) => a.product === id)?.name ?? catalogue.find((p) => p.id === id)?.name ?? id;

  let filterRow: HTMLElement;
  let searchInput: HTMLInputElement;
  const downloadCsv = () => {
    if (!data) return;
    const blob = new Blob([csv(visibleRows(), appName)], { type: 'text/csv' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `formbench-rivals-${data.release.version || 'release'}.csv`, 'data-native': '' });
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const { page } = dashScaffold(root, 'rivals', {
    title: 'Rivals',
    subtitle: 'Every product the Form apps are measured against: who they are, how often they appear, and how they score.',
    toolbar: {
      filter: () => {
        leaderboard.scrollIntoView({ block: 'start', behavior: 'smooth' });
        filterRow.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
      },
      search: {
        placeholder: 'Search rivals',
        onInput: (q) => {
          query = q.toLowerCase();
          if (searchInput.value.trim() !== q) searchInput.value = q;
          renderTable();
        },
      },
      more: [
        { label: 'Download the table as CSV', icon: 'dk-bars', onClick: downloadCsv },
        { label: 'Open the parity board', icon: 'board', onClick: () => navigate('/board') },
        { label: 'Compare apps side by side', icon: 'compare', onClick: () => navigate('/compare') },
      ],
      primary: {
        label: 'New',
        onClick: () => navigate('/reports/new'),
        menu: [
          { label: 'New report', icon: 'bug', onClick: () => navigate('/reports/new') },
          { label: 'New test session', icon: 'testing', onClick: () => navigate('/test') },
        ],
      },
    },
  });
  page.classList.add('rv-page');

  const kpiGrid = cardGrid(page, { columns: 6 });
  kpiGrid.classList.add('rv-kpis');
  const kpi = (label: string, caption: string) => kpiCard(kpiGrid, { label, value: '000', caption });
  const kBase = kpi('Used instead of', 'Products a Form app is used instead of');
  const kRivals = kpi('Open rivals', 'Graded beside a Form app');
  const kRefs = kpi('For reference', 'Graded, never ranked');
  const kProducts = kpi('Products', 'In the data, Form apps included');
  const kOpen = kpi('Open source', '\u00a0');
  const kVerified = kpi('Checked', '\u00a0');
  toggle(kpiGrid, 'rv-loading', true);

  const charts = cardGrid(page, { columns: 3 });
  const donutBody = card(charts, { title: 'Products by kind' });
  const donutLegend = h('div');
  const donutHost = h('div');
  donutBody.append(donutLegend, donutHost);
  legendChips(donutLegend, { items: KINDS.map((k) => ({ key: k, label: kindLabel(k), color: kindColor(k) })) });
  const kindDonut = donut(donutHost, { data: [], centreLabel: 'Products', centreValue: '\u00a0', height: 260, legend: false });

  const barsBody = card(charts, { title: 'Products graded beside more than one Form app', span: 2 });
  const barsHost = h('div');
  barsBody.appendChild(barsHost);
  let topIds: string[] = [];
  const topBars = bars(barsHost, { data: [], height: TOP_N * 26 + 18, orientation: 'h', valueLabels: true, onSelect: (i) => topIds[i] && openPeek(topIds[i]) });

  const dbGrid = cardGrid(page, { columns: 1 });
  const dbBody = card(dbGrid, { title: 'Where an open rival is ahead of the Form app, or closest behind it', subtitle: 'Parity in percent, the twenty apps where a rival does best against them. The product used until now is at 100% by definition: the rows are its own features. The overview has every app.' });
  const dbLegendHost = h('div');
  const dbHost = h('div');
  dbBody.append(dbLegendHost, dbHost);
  legendChips(dbLegendHost, { items: [{ key: 'dot', label: PAIR_NAMES.aName, color: series(0) }, { key: 'ring', label: PAIR_NAMES.bName, color: series(1) }, { key: 'target', label: PAIR_NAMES.cName, color: 'var(--ink)' }] });
  const DB_ROW = 24;
  const DB_N = 20;
  const dbChart = dumbbell(dbHost, { rows: [], height: DB_N * DB_ROW + 20, domain: [0, 100], legend: false, format: pctLabel, ...PAIR_NAMES, label: PAIR_LABEL });

  const lbGrid = cardGrid(page, { columns: 1 });
  const lbBody = card(lbGrid, { title: 'Every other product' });
  const leaderboard = lbBody.parentElement as HTMLElement;
  filterRow = h('div', { class: 'rv-seg', role: 'group', 'aria-label': 'Filter by kind' });
  searchInput = h('input', { class: 'rv-search-input', type: 'search', placeholder: 'Search rivals', 'aria-label': 'Search rivals' });
  const count = h('span', { class: 'rv-count num' });
  lbBody.appendChild(h('div', { class: 'rv-lb-tools' }, filterRow, h('div', { class: 'rv-lb-right' }, count, h('label', { class: 'rv-search' }, icon('search', 's'), searchInput))));
  searchInput.addEventListener('input', () => {
    query = searchInput.value.trim().toLowerCase();
    renderTable();
  });

  const columns: { key: SortKey | null; label: string; cls: string }[] = [
    { key: null, label: '#', cls: 'rv-c-rank' },
    { key: 'name', label: 'Name', cls: 'rv-c-name' },
    { key: 'kind', label: 'Kind', cls: 'rv-c-kind' },
    { key: 'licence', label: 'Licence', cls: 'rv-c-lic' },
    { key: 'version', label: 'Latest version', cls: 'rv-c-ver' },
    { key: 'appears', label: 'Role', cls: 'rv-c-app' },
    { key: 'parity', label: 'Average parity', cls: 'rv-c-par' },
    { key: null, label: 'Grades', cls: 'rv-c-grade' },
  ];
  const headRow = h('tr');
  for (const c of columns) {
    const th = h('th', { class: c.cls, scope: 'col' });
    if (c.key) {
      const key = c.key;
      const btn = h('button', { class: 'rv-sort', type: 'button' }, c.label, h('span', { class: 'rv-sort-ic' }, icon('sort', 's')));
      btn.addEventListener('click', () => {
        if (sortKey === key) sortDir = sortDir === 1 ? -1 : 1;
        else {
          sortKey = key;
          sortDir = key === 'appears' || key === 'parity' ? -1 : 1;
        }
        renderTable();
      });
      th.dataset.sort = key;
      th.appendChild(btn);
    } else th.textContent = c.label;
    headRow.appendChild(th);
  }
  const tbody = h('tbody');
  const empty = h('div', { class: 'rv-empty', hidden: true, text: 'No rivals match.' });
  const tableWrap = h('div', { class: 'rv-table-wrap' }, h('table', { class: 'rv-table' }, h('thead', null, headRow), tbody), empty);
  lbBody.append(tableWrap, starNote('An average is taken over the comparisons where at least 90 percent of the rows are graded. Grades with an asterisk, which have fewer than three separate sources, count half in it.'));

  const parityTip = (r: RivalStat): string => {
    const n = r.grades.full + r.grades.partial + r.grades.none;
    const bits = [scoreWords({ n, starred: r.starred, read: r.avg_read }), r.thin ? `Left out of the average: ${plural(r.thin, 'comparison')} where less than 90 percent of the rows are graded` : ''];
    return bits.filter(Boolean).map((t) => `${t}.`).join(' ');
  };

  const value = (r: RivalStat, k: SortKey): string | number => {
    switch (k) {
      case 'name': return r.name.toLowerCase();
      case 'kind': return kindIndex(r.kind);
      case 'licence': return r.licence.toLowerCase();
      case 'version': return r.latest_version;
      case 'appears': return r.appears_in.length;
      case 'parity': return r.avg_parity ?? -1;
    }
  };

  const visibleRows = (): RivalStat[] => {
    if (!data) return [];
    const rows = data.rivals.filter((r) => (kindFilter === 'all' || r.kind === kindFilter) && (!query || `${r.name} ${r.product} ${r.licence} ${kindLabel(r.kind)}`.toLowerCase().includes(query)));
    return rows.sort((a, b) => {
      const last = sortKey === 'parity' ? Number(a.avg_parity === null) - Number(b.avg_parity === null) : 0;
      if (last) return last;
      const va = value(a, sortKey);
      const vb = value(b, sortKey);
      const d = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true });
      return d !== 0 ? d * sortDir : a.name.localeCompare(b.name);
    });
  };

  const rowFor = (r: RivalStat): HTMLElement => {
    const tr = h('tr', { class: 'rv-row', tabindex: '0' },
      h('td', { class: 'rv-c-rank num' }),
      h('td', { class: 'rv-c-name' }, h('span', { class: 'rv-name' })),
      h('td', { class: 'rv-c-kind' }),
      h('td', { class: 'rv-c-lic' }, h('span', { class: 'rv-lic' })),
      h('td', { class: 'rv-c-ver mono' }),
      h('td', { class: 'rv-c-app' }, h('span', { class: 'rv-roles' })),
      h('td', { class: 'rv-c-par' }, h('span', { class: 'rv-par-n num' }), h('span', { class: 'rv-par-bar' }, h('i'))),
      h('td', { class: 'rv-c-grade' }, gradeBar(r.grades)));
    tr.addEventListener('click', () => openPeek(tr.dataset.key ?? ''));
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openPeek(tr.dataset.key ?? '');
      }
    });
    patchRow(tr, r, 0);
    return tr;
  };

  const patchRow = (tr: HTMLElement, r: RivalStat, i: number) => {
    const cells = tr.children as HTMLCollectionOf<HTMLElement>;
    setText(cells[0], i + 1);
    setText(cells[1].firstElementChild, r.name);
    if ((cells[2].firstElementChild as HTMLElement | null)?.dataset.kind !== r.kind) cells[2].replaceChildren(kindChip(r.kind));
    setText(cells[3].firstElementChild, shortLicence(r.licence));
    setAttr(cells[3].firstElementChild, 'title', r.licence || null);
    setText(cells[4], shortVersion(r.latest_version) || 'No number');
    setAttr(cells[4], 'title', r.latest_version || null);
    const { rival, reference, baseline } = r.role_counts;
    const times = (n: number) => (n > 1 ? ` in ${n}` : '');
    setText(cells[5].firstElementChild, [baseline ? `Used until now${times(baseline)}` : '', rival ? `Open rival${times(rival)}` : '', reference ? `Reference${times(reference)}` : ''].filter(Boolean).join(', '));
    const rule = Boolean(r.by_definition) && r.avg_parity === null;
    setText(cells[6].children[0], rule ? 'Full by definition' : r.avg_parity === null && r.thin ? 'Not ranked' : pctLabel(r.avg_parity));
    setAttr(cells[6], 'title', rule ? null : parityTip(r) || null);
    setAttr(cells[6], 'data-rule', rule || r.avg_parity === null ? '' : null);
    setAttr(cells[7], 'data-rule', rule ? '' : null);
    const bar = cells[6].children[1].firstElementChild as HTMLElement;
    const w = `${r.avg_parity ?? 0}%`;
    if (bar.style.inlineSize !== w) bar.style.inlineSize = w;
    patchGradeBar(cells[7].firstElementChild as HTMLElement, r.grades);
    toggle(tr, 'is-selected', tr.dataset.key === selected);
  };

  const renderTable = () => {
    const rows = visibleRows();
    keyed(tbody, rows, { key: (r) => r.product, create: rowFor, update: () => undefined });
    Array.from(tbody.children).forEach((tr, i) => patchRow(tr as HTMLElement, rows[i], i));
    for (const th of Array.from(headRow.children) as HTMLElement[]) {
      const k = th.dataset.sort;
      setAttr(th, 'aria-sort', k && k === sortKey ? (sortDir === 1 ? 'ascending' : 'descending') : k ? 'none' : null);
    }
    show(empty, data !== null && rows.length === 0);
    setText(count, data ? `${rows.length} of ${data.rivals.length}` : '');
  };

  const renderFilters = () => {
    const present = data ? KINDS.filter((k) => data!.rivals.some((r) => r.kind === k)) : [];
    const opts = [{ id: 'all', label: 'All', n: data?.rivals.length ?? 0 }, ...present.map((k) => ({ id: k as string, label: kindLabel(k), n: data!.rivals.filter((r) => r.kind === k).length }))];
    keyed(filterRow, opts, {
      key: (o) => o.id,
      create: (o) => {
        const b = h('button', { type: 'button', class: 'rv-seg-btn' }, o.id === 'all' ? null : h('i', { class: 'rv-kind-dot' }), h('span', { class: 'rv-seg-label' }), h('span', { class: 'rv-seg-n num' }));
        if (o.id !== 'all') b.style.setProperty('--rv-kind', kindColor(o.id));
        b.addEventListener('click', () => {
          kindFilter = o.id;
          renderFilters();
          renderTable();
        });
        return b;
      },
      update: () => undefined,
    });
    Array.from(filterRow.children).forEach((b, i) => {
      setText(b.querySelector('.rv-seg-label'), opts[i].label);
      setText(b.querySelector('.rv-seg-n'), opts[i].n);
      setAttr(b, 'aria-pressed', String(opts[i].id === kindFilter));
    });
  };

  const scrim = h('div', { class: 'rv-scrim', hidden: true });
  const peekTitle = h('h2', { class: 'rv-peek-title', id: 'rv-peek-title' });
  const peekMeta = h('div', { class: 'rv-peek-meta' });
  const peekStats = h('dl', { class: 'rv-peek-stats' });
  const peekList = h('ol', { class: 'rv-peek-list' });
  const closeBtn = h('button', { class: 'rv-icon-btn', type: 'button', 'aria-label': 'Close' }, icon('close', 's'));
  const peek = h('aside', { class: 'rv-peek', role: 'dialog', 'aria-labelledby': 'rv-peek-title', hidden: true },
    h('div', { class: 'rv-peek-head' }, h('span', { class: 'rv-peek-eyebrow', text: 'Rival' }), closeBtn),
    peekTitle, peekMeta, peekStats,
    h('h3', { class: 'rv-peek-sub', text: 'Comparisons it appears in' }), peekList);
  page.append(scrim, peek);
  let peekToken = 0;

  const closePeek = () => {
    if (peek.hidden) return;
    show(peek, false);
    show(scrim, false);
    const was = selected;
    selected = null;
    setQuery({ rival: null });
    renderTable();
    (tbody.querySelector<HTMLElement>(`tr[data-key="${CSS.escape(was ?? '')}"]`))?.focus({ preventScroll: true });
  };
  closeBtn.addEventListener('click', closePeek);
  scrim.addEventListener('click', closePeek);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !peek.hidden) closePeek();
  };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => document.removeEventListener('keydown', onKey));

  const stat = (label: string, val: string) => h('div', null, h('dt', { text: label }), h('dd', { class: 'num', text: val }));

  const openPeek = (id: string) => {
    const r = data?.rivals.find((x) => x.product === id);
    if (!r) return;
    selected = id;
    setQuery({ rival: id });
    renderTable();
    const p = catalogue.find((x) => x.id === id);
    setText(peekTitle, r.name);
    const meta: (HTMLElement | null)[] = [kindChip(r.kind), r.licence ? h('span', { class: 'rv-peek-lic', text: r.licence }) : null, p?.vendor ? h('span', { class: 'rv-peek-lic', text: p.vendor }) : null];
    if (p?.homepage) meta.push(h('a', { class: 'rv-peek-link', href: p.homepage, target: '_blank', rel: 'noopener noreferrer' }, icon('link', 's'), 'Homepage'));
    peekMeta.replaceChildren(...meta.filter((x): x is HTMLElement => x !== null));
    peekStats.replaceChildren(
      stat('Appears in', String(r.appears_in.length)),
      stat('Average parity', r.avg_parity === null && r.thin ? 'Not ranked' : `${pctLabel(r.avg_parity)}${r.starred && r.avg_read !== undefined ? `, ${pctLabel(r.avg_read)} if confirmed` : ''}`),
      stat('Latest version', r.latest_version || 'n/a'),
      stat('Verified', p?.verified ? 'Yes' : 'No'));
    const token = ++peekToken;
    const apps = [...r.appears_in].sort((a, b) => appName(a).localeCompare(appName(b)));
    const items = new Map(apps.map((app) => {
      const li = h('li', { class: 'rv-peek-item', 'data-app': app },
        h('a', { class: 'rv-peek-app', href: withBase(`/compare/${encodeURIComponent(app)}`) }, appIcon(app, appName(app), 18, { cls: 'rv-peek-ico' }), appName(app)),
        h('span', { class: 'rv-peek-role' }),
        h('span', { class: 'rv-peek-score num', text: '\u00a0' }),
        h('span', { class: 'rv-peek-bar' }, gradeBar(zero())),
        h('span', { class: 'rv-peek-note' }));
      toggle(li, 'rv-loading', true);
      return [app, li] as const;
    }));
    peekList.replaceChildren(...items.values());
    void loadComparisons(apps, (app, c) => {
      const li = items.get(app);
      if (token !== peekToken || !li) return;
      if (c) {
        const role = c.baseline === id ? 'baseline' : (c.references ?? []).includes(id) ? 'reference' : 'rival';
        const s = c.scores?.[id];
        const raw = role === 'reference' ? s?.reference ?? s?.parity : s?.parity;
        const pct = role === 'baseline' && !s ? null : pctOf(raw);
        const t = tally(raw);
        const form = pctOf(c.scores?.[c.product]?.parity);
        setText(li.children[1], role === 'reference' ? 'For reference' : role === 'baseline' ? 'Used instead of' : 'Open rival');
        (li.children[1] as HTMLElement).dataset.role = role;
        setText(li.children[2], pct === null ? (role === 'baseline' ? '100% by definition' : 'Not graded') : `${round1(pct)}%`);
        patchGradeBar(li.children[3].firstElementChild as HTMLElement, t ? { full: t.full, partial: t.partial, none: t.none, untested: t.untested } : zero());
        const tested = c.tested?.[id]?.version;
        const raced = Boolean(s?.rank && c.scores?.[c.product]?.rank);
        const gap = form !== null && pct !== null ? form - pct : 0;
        const thin = role === 'rival' && s && !s.rank ? unrankedWords({ unranked: s.unranked, n: t?.n, total: t?.total }) : '';
        const vs = role === 'baseline' ? 'The product this Form app replaces' : raced && form !== null ? `${appName(app)} ${round1(form)}%, ${Math.abs(gap) < 0.05 ? 'level' : `${gap > 0 ? 'ahead by' : 'behind by'} ${round1(Math.abs(gap))}`}` : thin;
        const stars = scoreWords({ n: t?.n, starred: t?.starred, read: t?.pct_read });
        setText(li.children[4], [vs, stars, tested ? `tested ${tested}` : ''].filter(Boolean).join('; '));
      } else setText(li.children[2], 'n/a');
      toggle(li, 'rv-loading', false);
    });
    show(scrim, true);
    show(peek, true);
    closeBtn.focus({ preventScroll: true });
  };

  const fill = (a: Analytics, list: ProductDTO[]) => {
    data = a;
    catalogue = list;
    const ids = (role: 'rival' | 'reference' | 'baseline') => a.rivals.filter((r) => r.role_counts[role] > 0).length;
    const outside = list.filter((p) => p.kind !== 'form');
    const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : 'n/a');
    kProducts.update({ value: list.length });
    kRivals.update({ value: ids('rival') });
    kRefs.update({ value: ids('reference') });
    kBase.update({ value: ids('baseline') });
    kOpen.update({ value: share(outside.filter((p) => p.kind === 'open-source').length, outside.length), caption: `${outside.filter((p) => p.kind === 'open-source').length} of ${outside.length} products by others` });
    kVerified.update({ value: share(list.filter((p) => p.verified).length, list.length), caption: `${list.filter((p) => p.verified).length} of ${list.length} records read against their source` });
    toggle(kpiGrid, 'rv-loading', false);

    const kinds = [...KINDS.map((k) => k as string), ...new Set(list.map((p) => p.kind).filter((k) => !(KINDS as readonly string[]).includes(k)))];
    const kindData = kinds.map((k) => ({ key: k, label: kindLabel(k), value: list.filter((p) => p.kind === k).length, color: kindColor(k) })).filter((x) => x.value > 0);
    kindDonut.update({ data: kindData, centreLabel: 'Products', centreValue: list.length.toLocaleString(), height: 260, legend: false });

    const top = a.rivals.filter((r) => r.appears_in.length > 1).sort((x, y) => y.appears_in.length - x.appears_in.length || (y.avg_parity ?? -1) - (x.avg_parity ?? -1) || x.name.localeCompare(y.name)).slice(0, TOP_N);
    topIds = top.map((r) => r.product);
    topBars.update({ data: top.map((r) => ({ label: r.name, value: r.appears_in.length })), height: TOP_N * 26 + 18, orientation: 'h', valueLabels: true, onSelect: (i) => topIds[i] && openPeek(topIds[i]) });

    const lead = (x: Analytics['apps'][number]) => (x.parity ?? 0) - (x.best_rival?.parity ?? 0);
    const rows = a.apps.filter((x) => x.best_rival).sort((x, y) => lead(x) - lead(y)).slice(0, DB_N);
    dbChart.update({ rows: rows.map(pairRow), height: DB_N * DB_ROW + 20, domain: [0, 100], legend: false, format: pctLabel, ...PAIR_NAMES, label: PAIR_LABEL });

    renderFilters();
    renderTable();
    if (selected) openPeek(selected);
  };

  renderFilters();
  renderTable();
  let alive = true;
  void Promise.all([loadAnalytics(), products()]).then(([a, list]) => {
    if (alive) fill(a, list);
  });

  return () => {
    alive = false;
    for (const fn of cleanups) fn();
    kindDonut.destroy();
    topBars.destroy();
    dbChart.destroy();
    page.remove();
  };
}
