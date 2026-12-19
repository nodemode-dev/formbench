import './testing.css';
import { cmd, events } from '../../engine/client';
import type { Analytics } from '../../engine/analytics-types';
import type { ComparisonDTO, Observed, Page, ResultDTO, SessionDTO, SessionDetailDTO } from '../../engine/types';
import { h, setAttr, setText, show } from '../../ui/dom';
import { openPopover, type PopoverHandle } from '../../ui/overlay';
import { card, cardGrid, emptyState, glyph, kpiCard, legendChips, skeleton, type KpiCard, type MenuItem } from '../../ui/dashkit';
import { navigate } from '../../app/router';
import { dashScaffold } from './tabs';
import { bars, donut, lines, stackedBars, type Chart } from './testing.charts';

type Via = 'stage' | 'test' | 'agent';
interface Rec { result: ResultDTO; feature: string; via: Via; day: string }
interface Loaded { analytics: Analytics; sessions: SessionDTO[]; recs: Rec[]; probes: Map<string, { listed: Set<string>; name: string }> }
interface OverviewLite {
  release: { version: string; released: string; methodology_version: string };
  products: { id: string; name: string; hue: string | null; status: string; has_comparison: boolean }[];
}

const OUTCOMES: { key: Observed; label: string; color: string }[] = [
  { key: 'works', label: 'Works', color: 'var(--fb-testing-works)' },
  { key: 'partial', label: 'Partial', color: 'var(--fb-testing-partial)' },
  { key: 'broken', label: 'Broken', color: 'var(--fb-testing-broken)' },
  { key: 'missing', label: 'Missing', color: 'var(--fb-testing-missing)' },
  { key: 'skip', label: 'Skipped', color: 'var(--fb-testing-skip)' },
];
const VIA_LABEL: Record<Via, string> = { stage: 'Stage', test: '/test', agent: 'Agent' };
const RANGES = [{ id: '7d', label: 'Past 7 days' }, { id: '14d', label: 'Past 14 days' }, { id: '30d', label: 'Past 30 days' }, { id: '90d', label: 'Past 90 days' }];
const STAGE_NOTE = 'FormBench test stage';
const TABLE_ROWS = 12;
const APPS_SHOWN = 12;
const SPARK_DAYS = 14;
const MAX_SESSION_PAGES = 20;

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function lastDays(n: number): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) out.push(dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)));
  return out;
}

function dayLabel(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function viaOf(s: SessionDTO): Via {
  if (s.mode === 'agent') return 'agent';
  return s.environment?.notes === STAGE_NOTE ? 'stage' : 'test';
}

function change(now: number, before: number): { value: number; suffix: string } | null {
  if (!before) return null;
  return { value: Math.round(((now - before) / before) * 100), suffix: '% vs the week before' };
}

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

export async function demoAnalytics(): Promise<Analytics> {
  const [ov, page] = await Promise.all([
    cmd<OverviewLite>('overview.get'),
    cmd<Page<SessionDTO>>('sessions.list', { limit: 1 }).catch(() => ({ items: [], next: null, total: 0 }) as Page<SessionDTO>),
  ]);
  const zero = { full: 0, partial: 0, none: 0, untested: 0 };
  return {
    release: { version: ov.release.version, released: ov.release.released, methodology_version: ov.release.methodology_version, previous: null },
    totals: { apps: ov.products.filter((p) => p.has_comparison).length, comparisons: 0, rows: 0, cells: 0, sources: 0, gaps: 0, probes: 0, products: ov.products.length, ...zero },
    deltas: {},
    apps: ov.products.map((p) => ({
      product: p.id, name: p.name, category: '', hue: p.hue ?? '', status: p.status, parity: null, rank: null, lanes: 0, rows: 0,
      reference: null, beyond: 0, grades: { ...zero }, untested: 0, sources: 0, gaps: 0, probes: 0, tested_oldest: null, best_rival: null,
    })),
    categories: [],
    series: { grade_changes: [], sources_read: [], lanes_tested: [] },
    sources: { by_kind: [], by_publisher: [], age_days: [] },
    flows: [],
    rivals: [],
    testing: { sessions: page.total ?? 0, results: 0, by_outcome: [], by_app: [], per_day: [] },
  };
}

async function loadSessions(): Promise<SessionDTO[]> {
  const all: SessionDTO[] = [];
  let cursor: number | null = null;
  for (let i = 0; i < MAX_SESSION_PAGES; i++) {
    const page: Page<SessionDTO> = await cmd<Page<SessionDTO>>('sessions.list', cursor ? { limit: 100, cursor } : { limit: 100 });
    all.push(...page.items);
    if (!page.next) break;
    cursor = page.next;
  }
  return all;
}

async function load(probeCache: Map<string, Set<string>>): Promise<Loaded> {
  const [analytics, sessions] = await Promise.all([demoAnalytics(), loadSessions()]);
  const details = await pool(sessions, 6, (s) => cmd<SessionDetailDTO>('sessions.get', { session: s.id }).catch(() => null));
  const recs: Rec[] = [];
  details.forEach((d, i) => {
    if (!d) return;
    const via = viaOf(sessions[i]);
    for (const row of d.rows) {
      if (row.result) recs.push({ result: row.result, feature: row.feature, via, day: dayKey(new Date(row.result.updated_at)) });
    }
  });
  recs.sort((a, b) => b.result.updated_at.localeCompare(a.result.updated_at) || b.result.id - a.result.id);
  const tested = [...new Set(recs.map((r) => r.result.product))];
  await pool(tested.filter((p) => !probeCache.has(p)), 4, async (p) => {
    const comp = await cmd<ComparisonDTO>('comparisons.get', { product: p }).catch(() => null);
    probeCache.set(p, new Set((comp?.rows ?? []).filter((r) => r.probe && !r.retired_in).map((r) => r.id)));
  });
  const names = new Map(analytics.apps.map((a) => [a.product, a.name]));
  const probes = new Map(tested.map((p) => [p, { listed: probeCache.get(p) ?? new Set<string>(), name: names.get(p) ?? p }]));
  analytics.testing.results = recs.length;
  return { analytics, sessions, recs, probes };
}

function overlayEmpty(host: HTMLElement, title: string, body: string): HTMLElement {
  const wrap = h('div', { class: 'fb-tt-empty' });
  const box = emptyState(wrap, { title, body, icon: 'testing' });
  box.appendChild(h('a', { class: 'fb-tt-empty-act', href: '/test', onclick: (e: MouseEvent) => { e.preventDefault(); navigate('/test'); } }, glyph('dk-plus'), h('span', { text: 'Start a test' })));
  wrap.hidden = true;
  host.appendChild(wrap);
  return wrap;
}

function overlaySkeleton(host: HTMLElement): HTMLElement {
  const wrap = h('div', { class: 'fb-tt-sk' });
  skeleton(wrap, 0).style.blockSize = '100%';
  host.appendChild(wrap);
  return wrap;
}

interface Panel { body: HTMLElement; host: HTMLElement; sk: HTMLElement; empty: HTMLElement }

function panel(grid: HTMLElement, title: string, subtitle: string, span: number, height: number, empty: [string, string], cls = ''): Panel {
  const body = card(grid, { title, subtitle, span });
  body.classList.add('fb-tt-panel');
  if (cls) body.classList.add(cls);
  const host = h('div', { class: 'fb-tt-chart', style: `block-size:${height}px` });
  body.appendChild(host);
  return { body, host, sk: overlaySkeleton(body), empty: overlayEmpty(body, empty[0], empty[1]) };
}

function popMenu(anchor: HTMLElement, items: MenuItem[]): void {
  let handle: PopoverHandle | null = null;
  const list = h('div', { class: 'menu', role: 'menu' }, items.map((item) =>
    h('button', { type: 'button', class: 'menu-item', role: 'menuitem', onclick: () => { handle?.close(); item.onClick(); } },
      item.icon ? glyph(item.icon) : h('span'), h('span', { text: item.label }), h('span'))));
  handle = openPopover(anchor, list, { align: 'end', width: '14rem' });
}

export function mount(root: HTMLElement): () => void {
  let days = 30;
  let outcome = 'all';
  let query = '';
  let data: Loaded | null = null;
  let seq = 0;
  let timer = 0;
  const probeCache = new Map<string, Set<string>>();

  const { page } = dashScaffold(root, 'testing', {
    title: 'Testing',
    subtitle: 'Guided tests and community results recorded in FormBench, from the stage, /test and agents.',
    toolbar: {
      filter: (anchor) => popMenu(anchor, [{ id: 'all', label: 'All outcomes' }, ...OUTCOMES.map((o) => ({ id: o.key, label: o.label }))].map((o) => ({
        label: o.label,
        icon: o.id === outcome ? 'check' : undefined,
        onClick: () => {
          outcome = o.id;
          setText(anchor.querySelector('.dk-tool-label'), o.id === 'all' ? 'Filter' : o.label);
          setAttr(anchor, 'aria-pressed', o.id === 'all' ? null : 'true');
          paint();
        },
      }))),
      dateRange: { options: RANGES, value: '30d', onChange: (id) => { days = parseInt(id, 10) || 30; paint(); } },
      search: { placeholder: 'Search results', onInput: (q) => { query = q.toLowerCase(); paintTable(); } },
      more: [
        { label: 'Rankings', icon: 'board', onClick: () => navigate('/rankings') },
        { label: 'Open the test stage', icon: 'testing', onClick: () => navigate('/stage') },
      ],
      primary: {
        label: 'New',
        onClick: () => navigate('/test'),
        menu: [
          { label: 'New test session', icon: 'testing', onClick: () => navigate('/test') },
          { label: 'Test on the stage', icon: 'dashboard', onClick: () => navigate('/stage') },
        ],
      },
    },
  });
  page.classList.add('fb-tt');

  const kpiGrid = cardGrid(page, { columns: 3 });
  const kpi = (label: string, caption: string): KpiCard => kpiCard(kpiGrid, { label, value: '0', caption, delta: null, spark: [] });
  const kpis = {
    sessions: kpi('Test sessions', 'Sum of test sessions'),
    results: kpi('Results recorded', 'Sum of results recorded'),
    apps: kpi('Apps tested', 'Apps with a recorded result'),
    probes: kpi('Probes covered', 'Sum of probes with a result'),
    week: kpi('Results this week', 'Sum of results in the last 7 days'),
    testers: kpi('Testers', 'People and agents with a result'),
  };

  const grid = cardGrid(page, { columns: 3 });
  const pApps = panel(grid, 'Outcomes by app', 'Results per app, split by what the tester saw', 2, 300,
    ['No results yet', 'Outcomes per app appear here once someone records a result on the stage or in /test.'], 'fb-tt-outcomes');
  const pDonut = panel(grid, 'Outcomes', 'Share of every recorded result', 1, 300,
    ['No outcomes yet', 'The share of works, partial, broken, missing and skipped results shows here.'], 'fb-tt-outcomes');
  const pDays = panel(grid, 'Results per day', 'Results recorded and sessions started', 2, 260,
    ['Nothing recorded in this range', 'Daily results and sessions show here; widen the date range or start a test.']);
  const pCover = panel(grid, 'Probe coverage by app', 'Probes with a result over probes listed', 1, 260,
    ['No probes covered yet', 'Each app lists probes for its capabilities; this shows how many have a recorded result.']);
  const coverNote = h('p', { class: 'fb-tt-note' });
  pCover.body.appendChild(coverNote);

  const legApps = h('div', { class: 'fb-tt-legend' });
  pApps.body.prepend(legApps);
  legendChips(legApps, { items: OUTCOMES.map((o) => ({ key: o.key, label: o.label, color: o.color })) });
  const legDays = h('div', { class: 'fb-tt-legend' });
  pDays.body.prepend(legDays);
  legendChips(legDays, { items: [{ key: 'results', label: 'Results' }, { key: 'sessions', label: 'Sessions started' }] });

  const cApps = stackedBars(pApps.host, { categories: [], series: [], height: 300 });
  const cDonut = donut(pDonut.host, { data: [], centreLabel: 'results', centreValue: '0', height: 300 });
  const cDays = lines(pDays.host, { x: [], series: [], height: 260 });
  const pctLabel = (v: number): string => `${Math.round(v)}%`;
  const cCover = bars(pCover.host, { data: [], height: 260, orientation: 'h', valueLabels: true, max: 100, format: pctLabel });

  const tBody = card(grid, { title: 'Recent results', subtitle: 'Newest first; each links to its capability', span: 3 });
  tBody.classList.add('fb-tt-panel');
  const tbody = h('tbody');
  const trs = Array.from({ length: TABLE_ROWS }, () => {
    const date = h('td', { class: 'fb-tt-date' });
    const app = h('td');
    const link = h('a', { class: 'fb-tt-row', onclick: (e: MouseEvent) => {
      const href = link.getAttribute('href');
      if (!href || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      navigate(href);
    } });
    const rowId = h('span', { class: 'fb-tt-rowid' });
    const chip = h('span', { class: 'fb-tt-outcome' });
    const tester = h('td');
    const via = h('span', { class: 'fb-tt-via' });
    const tr = h('tr', null, date, app, h('td', null, link, rowId), h('td', null, chip), tester, h('td', null, via));
    tr.hidden = true;
    tbody.appendChild(tr);
    return { tr, date, app, link, rowId, chip, tester, via };
  });
  const table = h('table', { class: 'fb-tt-table' },
    h('thead', null, h('tr', null, ['Date', 'App', 'Capability', 'Outcome', 'Tester', 'Via'].map((t) => h('th', { scope: 'col', text: t })))), tbody);
  const tWrap = h('div', { class: 'fb-tt-tablewrap' }, table);
  tBody.appendChild(tWrap);
  const tSk = overlaySkeleton(tWrap);
  const tEmpty = overlayEmpty(tWrap, 'No results to show', 'Results recorded on the stage, in /test or by an agent are listed here, newest first.');
  const tFoot = h('p', { class: 'fb-tt-note' });
  tBody.appendChild(tFoot);

  const loaded = (on: boolean): void => {
    for (const p of [pApps, pDonut, pDays, pCover]) show(p.sk, !on);
    show(tSk, !on);
    setAttr(page, 'aria-busy', on ? null : 'true');
  };
  loaded(false);

  const nameOf = (pid: string): string => data?.probes.get(pid)?.name ?? data?.analytics.apps.find((a) => a.product === pid)?.name ?? pid;
  const kept = (r: Rec): boolean => outcome === 'all' || r.result.observed === outcome;
  const who = (r: Rec): string => r.result.account?.handle ?? String(r.result.account?.id ?? '');

  function coverage(d: Loaded): { product: string; name: string; listed: number; covered: number }[] {
    const seen = new Map<string, Set<string>>();
    for (const r of d.recs) {
      if (r.result.observed === 'skip' || !d.probes.get(r.result.product)?.listed.has(r.result.row)) continue;
      const set = seen.get(r.result.product) ?? new Set<string>();
      set.add(r.result.row);
      seen.set(r.result.product, set);
    }
    return [...d.probes.entries()].filter(([, p]) => p.listed.size)
      .map(([product, p]) => ({ product, name: p.name, listed: p.listed.size, covered: seen.get(product)?.size ?? 0 }))
      .sort((a, b) => b.covered / b.listed - a.covered / a.listed || b.covered - a.covered);
  }

  function paintKpis(d: Loaded): void {
    const spark = lastDays(SPARK_DAYS);
    const week = new Set(lastDays(7));
    const prev = new Set(lastDays(14).slice(0, 7));
    const sDay = (s: SessionDTO): string => dayKey(new Date(s.started_at));
    const perDay = <T,>(items: T[], key: (t: T) => string): number[] => spark.map((k) => items.filter((t) => key(t) === k).length);
    const count = <T,>(items: T[], key: (t: T) => string, set: Set<string>): T[] => items.filter((t) => set.has(key(t)));
    const resWeek = count(d.recs, (r) => r.day, week);
    const resPrev = count(d.recs, (r) => r.day, prev);
    const cov = coverage(d);
    const listed = cov.reduce((a, c) => a + c.listed, 0);
    const firstHit = new Map<string, string>();
    for (const r of d.recs) {
      if (r.result.observed === 'skip' || !d.probes.get(r.result.product)?.listed.has(r.result.row)) continue;
      const was = firstHit.get(r.result.row);
      if (!was || r.day < was) firstHit.set(r.result.row, r.day);
    }
    const hits = [...firstHit.values()];
    kpis.sessions.update({ value: d.sessions.length, delta: change(count(d.sessions, sDay, week).length, count(d.sessions, sDay, prev).length), spark: perDay(d.sessions, sDay) });
    kpis.results.update({ value: d.recs.length, delta: change(resWeek.length, resPrev.length), spark: perDay(d.recs, (r) => r.day) });
    kpis.apps.update({ value: new Set(d.recs.map((r) => r.result.product)).size, caption: `Apps with a result, of ${d.analytics.totals.apps} with a comparison`,
      spark: spark.map((k) => new Set(d.recs.filter((r) => r.day === k).map((r) => r.result.product)).size) });
    kpis.probes.update({ value: hits.length, caption: listed ? `Sum of probes with a result, of ${listed.toLocaleString('en-US')} in tested apps` : 'Sum of probes with a result',
      spark: spark.map((k) => hits.filter((x) => x <= k).length) });
    kpis.week.update({ value: resWeek.length, delta: change(resWeek.length, resPrev.length), spark: perDay(d.recs, (r) => r.day).slice(-7) });
    kpis.testers.update({ value: new Set(d.recs.map(who)).size, delta: change(new Set(resWeek.map(who)).size, new Set(resPrev.map(who)).size),
      spark: spark.map((k) => new Set(d.recs.filter((r) => r.day === k).map(who)).size) });
  }

  function paintCharts(d: Loaded): void {
    const recs = d.recs.filter(kept);
    const byApp = new Map<string, Map<string, number>>();
    for (const r of recs) {
      const m = byApp.get(r.result.product) ?? new Map<string, number>();
      m.set(r.result.observed, (m.get(r.result.observed) ?? 0) + 1);
      byApp.set(r.result.product, m);
    }
    const total = (m: Map<string, number>): number => [...m.values()].reduce((a, b) => a + b, 0);
    const apps = [...byApp.entries()].sort((a, b) => total(b[1]) - total(a[1])).slice(0, APPS_SHOWN);
    cApps.update({ categories: apps.map(([p]) => nameOf(p)), series: OUTCOMES.map((o) => ({ key: o.key, label: o.label, values: apps.map(([, m]) => m.get(o.key) ?? 0) })), height: 300 });
    show(pApps.empty, !apps.length);

    const counts = OUTCOMES.map((o) => ({ key: o.key, label: o.label, value: recs.filter((r) => r.result.observed === o.key).length }));
    cDonut.update({ data: counts, centreLabel: recs.length === 1 ? 'result' : 'results', centreValue: recs.length.toLocaleString('en-US'), height: 300 });
    show(pDonut.empty, !recs.length);

    const range = lastDays(days);
    const resPer = range.map((k) => recs.filter((r) => r.day === k).length);
    const sesPer = range.map((k) => d.sessions.filter((s) => dayKey(new Date(s.started_at)) === k).length);
    cDays.update({ x: range.map(dayLabel), series: [{ key: 'results', label: 'Results', values: resPer, area: true }, { key: 'sessions', label: 'Sessions started', values: sesPer }], height: 260 });
    show(pDays.empty, !resPer.some(Boolean) && !sesPer.some(Boolean));

    const cov = coverage(d);
    const shown = cov.slice(0, 8);
    cCover.update({ data: shown.map((c) => ({ label: c.name, value: (c.covered / c.listed) * 100 })), height: 260, orientation: 'h', valueLabels: true, max: 100, format: pctLabel });
    show(pCover.empty, !cov.some((c) => c.covered));
    const hit = cov.reduce((a, c) => a + c.covered, 0);
    const listed = cov.reduce((a, c) => a + c.listed, 0);
    setText(coverNote, cov.length ? `${hit.toLocaleString('en-US')} of ${listed.toLocaleString('en-US')} probes have a result across ${cov.length} tested ${cov.length === 1 ? 'app' : 'apps'}${cov.length > shown.length ? `; the ${shown.length} best covered are shown` : ''}.` : '');
  }

  function paintTable(): void {
    if (!data) return;
    const range = new Set(lastDays(days));
    const rows = data.recs.filter((r) => kept(r) && range.has(r.day)).filter((r) => {
      if (!query) return true;
      const acc = r.result.account;
      return [nameOf(r.result.product), r.result.product, r.feature, r.result.row, acc?.handle ?? '', acc?.display_name ?? '', VIA_LABEL[r.via]].some((t) => t.toLowerCase().includes(query));
    });
    trs.forEach((t, i) => {
      const r = rows[i];
      show(t.tr, !!r);
      if (!r) return;
      const res = r.result;
      const when = new Date(res.updated_at);
      setText(t.date, when.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
      setAttr(t.date, 'title', when.toLocaleString());
      setText(t.app, nameOf(res.product));
      setText(t.link, r.feature || res.row);
      setAttr(t.link, 'href', `/compare/${encodeURIComponent(res.product)}?row=${encodeURIComponent(res.row)}`);
      setText(t.rowId, res.row);
      setText(t.chip, OUTCOMES.find((o) => o.key === res.observed)?.label ?? res.observed);
      setAttr(t.chip, 'data-outcome', res.observed);
      setText(t.tester, res.account?.display_name || res.account?.handle || 'Unknown');
      setText(t.via, VIA_LABEL[r.via]);
      setAttr(t.via, 'data-via', r.via);
    });
    show(tEmpty, !rows.length);
    setText(tFoot, rows.length > TABLE_ROWS ? `Showing the newest ${TABLE_ROWS} of ${rows.length.toLocaleString('en-US')} results in this range.`
      : rows.length ? `${rows.length.toLocaleString('en-US')} ${rows.length === 1 ? 'result' : 'results'} in this range.` : '');
  }

  function paint(): void {
    if (!data) return;
    paintKpis(data);
    paintCharts(data);
    paintTable();
  }

  const refresh = (): void => {
    const mine = ++seq;
    void load(probeCache).then((d) => {
      if (mine !== seq) return;
      data = d;
      paint();
      loaded(true);
    }).catch(() => {
      if (mine !== seq) return;
      loaded(true);
      for (const p of [pApps, pDonut, pDays, pCover]) show(p.empty, true);
      show(tEmpty, true);
    });
  };
  refresh();

  const off = events.on('session', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(refresh, 800);
  });

  const charts = [cApps, cDonut, cDays, cCover] as Chart<never>[];
  return () => {
    off();
    window.clearTimeout(timer);
    seq++;
    for (const c of charts) c.destroy();
    page.remove();
  };
}
