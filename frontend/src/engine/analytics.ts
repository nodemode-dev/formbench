import type { Analytics, AppStat, Flow, Grade, GradeCounts, RivalStat } from './analytics-types';
import { products } from './catalog';
import { cmd, EngineError, events } from './client';
import type { BoardItemDTO, ComparisonDTO, OverviewDTO, ParityCellDTO, ParityLaneScoreDTO, ParityRowDTO, ParityTallyDTO, ProductDTO } from './types';

const GRADES: Grade[] = ['full', 'partial', 'none', 'untested'];
const LEVEL: Record<Grade, number> = { untested: -1, none: 0, partial: 1, full: 2 };
const AGE_BUCKETS: [number, string][] = [[7, '0-7'], [30, '8-30'], [90, '31-90'], [365, '91-365']];
const TOP_PUBLISHERS = 30;
const OTHER = 'Other';
const PARALLEL = 4;
const TOTAL_KEYS = ['apps', 'comparisons', 'rows', 'cells', 'sources', 'gaps', 'probes', 'products', ...GRADES] as const;

const byVersion = new Map<string, Analytics>();
let pending: Promise<Analytics> | null = null;
let generation = 0;
let bound = false;

function forget(): void {
  generation++;
  byVersion.clear();
  pending = null;
}

function bind(): void {
  if (bound) return;
  bound = true;
  for (const type of ['release', 'row.updated', 'comparison', 'session']) events.on(type, forget);
}

export function forgetAnalytics(): void {
  forget();
}

export function loadAnalytics(): Promise<Analytics> {
  bind();
  const known = byVersion.values().next().value;
  if (known) return Promise.resolve(known);
  if (pending) return pending;
  const mine = generation;
  const p = cmd<Analytics>('analytics.get')
    .catch((err: unknown) => {
      if (err instanceof EngineError && (err.status === 404 || /unknown command/i.test(err.message))) return computeAnalytics();
      throw err;
    })
    .then((a) => {
      if (mine === generation) {
        byVersion.clear();
        byVersion.set(a.release.version, a);
      }
      return a;
    });
  pending = p;
  const clear = () => {
    if (pending === p) pending = null;
  };
  p.then(clear, clear);
  return p;
}

function tally(): GradeCounts {
  return { full: 0, partial: 0, none: 0, untested: 0 };
}

function gradeOf(cell: ParityCellDTO | { grade?: string } | undefined | null): Grade {
  const g = cell?.grade;
  return g === 'full' || g === 'partial' || g === 'none' ? g : 'untested';
}

function dayOf(value: unknown): string | null {
  const text = String(value ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) return null;
  return text;
}

function tallyOf(v: ParityTallyDTO | number | null | undefined): ParityTallyDTO | null {
  return v && typeof v === 'object' ? v : null;
}

function counted(r: ParityRowDTO): boolean {
  return (r.section || 'parity') === 'parity' && !r.retired_in && r.scored !== false;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return round1(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

function round1(v: number): number {
  return Number(v.toFixed(1));
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function bump<K>(map: Map<K, number>, key: K, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

function desc<K>(map: Map<K, number>): [K, number][] {
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function lineDays(map: Map<string, number>): { date: string; count: number }[] {
  return [...map.keys()].sort().map((date) => ({ date, count: map.get(date) ?? 0 }));
}

function laneKind(c: ComparisonDTO, lane: string): 'rival' | 'reference' | 'baseline' {
  if (c.baseline && lane === c.baseline) return 'baseline';
  if (c.rivals.includes(lane)) return 'rival';
  return 'reference';
}

function bestRival(c: ComparisonDTO, names: Map<string, string>): AppStat['best_rival'] {
  let best: AppStat['best_rival'] = null;
  if (!c.scores?.[c.product]?.rank) return null;
  for (const lane of c.rivals ?? []) {
    if (!c.scores?.[lane]?.rank) continue;
    const pct = tallyOf(c.scores?.[lane]?.parity)?.pct ?? null;
    if (pct !== null && (best === null || pct > (best.parity ?? -1))) best = { product: lane, name: names.get(lane) ?? c.lane_names?.[lane] ?? lane, parity: pct };
  }
  return best;
}

function appStat(c: ComparisonDTO, b: BoardItemDTO | undefined, record: ProductDTO | undefined, names: Map<string, string>): AppStat {
  const s: ParityLaneScoreDTO | undefined = c.scores?.[c.product];
  const parity = tallyOf(s?.parity);
  const beyond = s?.beyond;
  const tested = Object.values(c.tested ?? {}).map((t) => dayOf(t?.date)).filter((d): d is string => d !== null).sort();
  const grades = tally();
  for (const g of GRADES) grades[g] = parity?.[g] ?? 0;
  const checks = (c.rows ?? []).filter((r) => !r.retired_in && (r.section === 'beyond' || (r.section === 'parity' && r.scored !== false)));
  return {
    product: c.product, name: record?.name ?? b?.name ?? c.product, category: record?.family?.wave || b?.wave || OTHER, hue: record?.hue ?? '',
    status: String(c.status ?? ''), parity: parity?.pct ?? null, rank: s?.rank ?? null, lanes: (c.lanes ?? []).length, rows: (c.rows ?? []).length,
    reference: tallyOf(s?.reference)?.pct ?? null, beyond: typeof beyond === 'number' ? beyond : beyond?.rows ?? 0,
    grades, untested: parity?.untested ?? 0, sources: (c.sources ?? []).length,
    gaps: (c.rows ?? []).filter((r) => r.gap).length, probes: checks.filter((r) => r.probe).length,
    checks: checks.length, guided: checks.filter((r) => r.probe?.guide?.steps?.length).length,
    tested_oldest: tested[0] ?? null, best_rival: bestRival(c, names),
    of: s?.of ?? null, unranked: s?.unranked ?? null, read: parity?.pct_read ?? null, starred: parity?.starred ?? 0, stars: b?.stars,
    n: parity?.n, total: parity?.total, coverage: parity?.coverage ?? null, beyond_score: b?.beyond_score,
  };
}

function boardOrder(apps: AppStat[]): AppStat[] {
  return [...apps].sort((a, b) => Number(Boolean(a.unranked)) - Number(Boolean(b.unranked)) || (a.parity === null ? 1 : 0) - (b.parity === null ? 1 : 0) || (b.parity ?? 0) - (a.parity ?? 0) || cmp(a.name.toLowerCase(), b.name.toLowerCase()));
}

function ageBucket(read: string | null, released: string | null): string {
  if (!read || !released) return 'unknown';
  const days = Math.round((Date.parse(`${released}T00:00:00Z`) - Date.parse(`${read}T00:00:00Z`)) / 86400000);
  return AGE_BUCKETS.find(([limit]) => days <= limit)?.[1] ?? '366+';
}

async function testingFallback(): Promise<Analytics['testing']> {
  const zero: Analytics['testing'] = { sessions: 0, results: 0, by_outcome: [], by_app: [], per_day: [] };
  try {
    const list = await cmd<{ total?: number }>('sessions.list', { limit: 1 });
    return { ...zero, sessions: Number(list.total ?? 0) };
  } catch {
    return zero;
  }
}

async function inBatches<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker));
  return out;
}

async function computeAnalytics(): Promise<Analytics> {
  const [overview, records, testing] = await Promise.all([cmd<OverviewDTO>('overview.get'), products(), testingFallback()]);
  const comps = await inBatches(overview.board.map((b) => b.product), (product) => cmd<ComparisonDTO>('comparisons.get', { product }));
  const byId = new Map(records.map((p) => [p.id, p]));
  const names = new Map(records.map((p) => [p.id, p.name || p.id]));
  const board = new Map(overview.board.map((b) => [b.product, b]));
  const apps = boardOrder(comps.map((c) => appStat(c, board.get(c.product), byId.get(c.product), names)));
  const appBy = new Map(apps.map((a) => [a.product, a]));

  const totals: Analytics['totals'] = {
    apps: records.filter((p) => p.kind === 'form').length, comparisons: comps.length,
    rows: apps.reduce((n, a) => n + a.rows, 0), cells: comps.reduce((n, c) => n + c.rows.reduce((m, r) => m + Object.keys(r.grades ?? {}).length, 0), 0),
    sources: apps.reduce((n, a) => n + a.sources, 0), gaps: apps.reduce((n, a) => n + a.gaps, 0), probes: apps.reduce((n, a) => n + a.probes, 0),
    products: records.length, ...tally(),
  };
  for (const g of GRADES) totals[g] = apps.reduce((n, a) => n + a.grades[g], 0);
  const deltas: Analytics['deltas'] = {};
  for (const k of TOTAL_KEYS) deltas[k] = null;

  const groups = new Map<string, AppStat[]>();
  for (const a of apps) groups.set(a.category, [...(groups.get(a.category) ?? []), a]);
  const categories = [...groups.entries()].map(([category, members]) => {
    const grades = tally();
    for (const g of GRADES) grades[g] = members.reduce((n, a) => n + a.grades[g], 0);
    return { category, apps: members.length, median_parity: median(members.filter((a) => !a.unranked).map((a) => a.parity).filter((p): p is number => p !== null)), grades };
  }).sort((a, b) => b.apps - a.apps || cmp(a.category.toLowerCase(), b.category.toLowerCase()));

  const changes = new Map<string, { count: number; up: number; down: number }>();
  const read = new Map<string, number>();
  const tested = new Map<string, number>();
  const kinds = new Map<string, number>();
  const publishers = new Map<string, number>();
  const ages = new Map<string, number>();
  const links = new Map<string, number>();
  const released = dayOf(overview.release?.released);
  const rivalStats = new Map<string, RivalStat & { pcts: number[] }>();

  for (const c of [...comps].sort((a, b) => cmp(a.product, b.product))) {
    const app = appBy.get(c.product);
    if (!app) continue;
    for (const r of c.rows ?? []) {
      for (const h of r.history ?? []) {
        const when = dayOf(h.date);
        if (!when) continue;
        const d = changes.get(when) ?? { count: 0, up: 0, down: 0 };
        d.count++;
        const from = gradeOf({ grade: h.from }), to = gradeOf({ grade: h.to });
        if (LEVEL[from] !== LEVEL[to]) d[LEVEL[to] > LEVEL[from] ? 'up' : 'down']++;
        changes.set(when, d);
      }
      const grades = r.grades ?? {};
      if (!counted(r) || !(c.product in grades)) continue;
      const mine = `form:${gradeOf(grades[c.product])}`;
      bump(links, `${app.category}\u0000${mine}`);
      const rival = app.best_rival?.product;
      if (rival) bump(links, `${mine}\u0000rival:${gradeOf(grades[rival])}`);
    }
    for (const s of c.sources ?? []) {
      const when = dayOf(s.date_read);
      if (when) bump(read, when);
      bump(kinds, s.kind || 'unknown');
      bump(publishers, s.publisher || 'Unknown');
      bump(ages, ageBucket(when, released));
    }
    for (const t of Object.values(c.tested ?? {})) {
      const when = dayOf(t?.date);
      if (when) bump(tested, when);
    }
    for (const lane of c.lanes ?? []) {
      if (lane === c.product) continue;
      const record = byId.get(lane);
      let st = rivalStats.get(lane);
      if (!st) {
        st = { product: lane, name: record?.name ?? c.lane_names?.[lane] ?? lane, kind: String(record?.kind ?? ''), licence: String(record?.licence ?? ''),
          latest_version: String(record?.latest?.version ?? ''), appears_in: [], role_counts: { rival: 0, reference: 0, baseline: 0 }, avg_parity: null, grades: tally(), pcts: [] };
        rivalStats.set(lane, st);
      }
      if (!st.appears_in.includes(c.product)) st.appears_in.push(c.product);
      st.role_counts[laneKind(c, lane)]++;
      const parity = tallyOf(c.scores?.[lane]?.parity);
      if (parity?.pct !== null && parity?.pct !== undefined) st.pcts.push(parity.pct);
      for (const g of GRADES) st.grades[g] += parity?.[g] ?? 0;
    }
  }

  const topPublishers = desc(publishers);
  const byPublisher = topPublishers.slice(0, TOP_PUBLISHERS).map(([publisher, count]) => ({ publisher, count }));
  const rest = topPublishers.slice(TOP_PUBLISHERS).reduce((n, [, v]) => n + v, 0);
  if (rest) byPublisher.push({ publisher: OTHER, count: rest });
  const order = [...AGE_BUCKETS.map(([, label]) => label), '366+', 'unknown'];
  const flows: Flow[] = desc(links).map(([key, value]) => {
    const [from, to] = key.split('\u0000');
    return { from, to, value };
  }).sort((a, b) => b.value - a.value || cmp(a.from, b.from) || cmp(a.to, b.to));
  const rivals: RivalStat[] = [...rivalStats.values()].map(({ pcts, ...st }) => ({
    ...st, avg_parity: pcts.length ? round1(pcts.reduce((n, v) => n + v, 0) / pcts.length) : null,
  })).sort((a, b) => b.appears_in.length - a.appears_in.length || (a.avg_parity === null ? 1 : 0) - (b.avg_parity === null ? 1 : 0)
    || (b.avg_parity ?? 0) - (a.avg_parity ?? 0) || cmp(a.name.toLowerCase(), b.name.toLowerCase()));

  return {
    release: { version: overview.release?.version ?? '', released: overview.release?.released ?? '', methodology_version: overview.release?.methodology_version ?? '', previous: null },
    totals, deltas, apps, categories,
    series: {
      grade_changes: [...changes.keys()].sort().map((date) => ({ date, ...(changes.get(date) ?? { count: 0, up: 0, down: 0 }) })),
      sources_read: lineDays(read), lanes_tested: lineDays(tested),
    },
    sources: {
      by_kind: desc(kinds).map(([kind, count]) => ({ kind, count })), by_publisher: byPublisher,
      age_days: order.filter((b) => ages.get(b)).map((bucket) => ({ bucket, count: ages.get(bucket) ?? 0 })),
    },
    flows, rivals, testing,
  };
}
