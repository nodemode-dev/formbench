import type { BoardItemDTO, ComparisonDTO, ParityGrade, ProductDTO } from '../../engine/types';
import { freshnessOf, gradeOf, laneName } from '../parity/store';

export interface Point {
  date: string;
  value: number;
}

export interface Series {
  total: number;
  points: Point[];
  last: string | null;
  prev: string | null;
  delta: number | null;
  added: number;
}

export interface LaneFresh {
  key: string;
  product: string;
  app: string;
  lane: string;
  days: number | null;
  date: string | null;
}

export interface AppTested {
  product: string;
  app: string;
  date: string;
  lanes: number;
  version: string;
}

export interface Probe {
  product: string;
  app: string;
  rows: number;
}

export interface Gap {
  key: string;
  product: string;
  app: string;
  row: string;
  feature: string;
  category: string;
  mine: ParityGrade;
  rival: string;
  rivalGrade: ParityGrade;
  ahead: number;
  size: number;
}

const POINTS: Record<ParityGrade, number> = { full: 2, partial: 1, none: 0, untested: -1 };

export function median(values: number[]): number | null {
  const v = values.slice().sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function cumulative(dates: string[]): Series {
  return cumulativeDays(dates.map((date) => ({ date, count: 1 })));
}

export function cumulativeDays(counts: { date: string; count: number }[]): Series {
  const perDay = new Map<string, number>();
  for (const { date: raw, count } of counts) {
    const d = raw ? raw.slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    perDay.set(d, (perDay.get(d) ?? 0) + count);
  }
  const days = Array.from(perDay.keys()).sort();
  const points: Point[] = [];
  let run = 0;
  for (const d of days) {
    run += perDay.get(d) ?? 0;
    points.push({ date: d, value: run });
  }
  const last = days.at(-1) ?? null;
  const prev = days.length > 1 ? days[days.length - 2] : null;
  const before = points.length > 1 ? points[points.length - 2].value : 0;
  const added = last ? perDay.get(last) ?? 0 : 0;
  if (points.length === 1) points.unshift({ date: '', value: 0 });
  return { total: run, points, last, prev, delta: before > 0 ? ((run - before) / before) * 100 : null, added };
}

export function sourceDates(list: ComparisonDTO[]): string[] {
  const out: string[] = [];
  for (const c of list) for (const s of c.sources ?? []) out.push(s.date_read ?? '');
  return out;
}

export function historyDates(list: ComparisonDTO[]): string[] {
  const out: string[] = [];
  for (const c of list) for (const r of c.rows) for (const e of r.history ?? []) out.push(e.date ?? '');
  return out;
}

export function testedDates(list: ComparisonDTO[]): string[] {
  const out: string[] = [];
  for (const c of list) for (const lane of c.lanes) out.push(c.tested?.[lane]?.date ?? '');
  return out;
}

export function stalestLanes(list: ComparisonDTO[], names: Map<string, string>, limit: number): LaneFresh[] {
  const all: LaneFresh[] = [];
  for (const c of list) {
    for (const lane of c.lanes) {
      const f = freshnessOf(c, lane);
      all.push({ key: `${c.product}:${lane}`, product: c.product, app: names.get(c.product) ?? c.product, lane: laneName(c, lane), days: f.days, date: c.tested?.[lane]?.date ?? null });
    }
  }
  return all.sort(byStale).slice(0, limit);
}

export function recentlyTested(list: ComparisonDTO[], names: Map<string, string>, limit: number): AppTested[] {
  const out: AppTested[] = [];
  for (const c of list) {
    let newest = '';
    for (const lane of c.lanes) {
      const d = c.tested?.[lane]?.date ?? '';
      if (d > newest) newest = d;
    }
    if (!newest) continue;
    const lanes = c.lanes.filter((l) => c.tested?.[l]?.date === newest).length;
    out.push({ product: c.product, app: names.get(c.product) ?? c.product, date: newest, lanes, version: c.tested?.[c.product]?.version ?? '' });
  }
  return out.sort(byRecent).slice(0, limit);
}

export function mostUntested(board: BoardItemDTO[], limit: number): BoardItemDTO[] {
  return board.filter((b) => b.untested > 0).sort((a, b) => b.untested - a.untested || a.name.localeCompare(b.name)).slice(0, limit);
}

export function probes(list: ComparisonDTO[], names: Map<string, string>, limit: number): Probe[] {
  const out: Probe[] = [];
  for (const c of list) {
    const rows = c.rows.filter((r) => r.probe && (r.probe.steps || r.probe.commands?.length || r.probe.targets?.length)).length;
    if (rows) out.push({ product: c.product, app: names.get(c.product) ?? c.product, rows });
  }
  return out.sort(byProbes).slice(0, limit);
}

export function gaps(list: ComparisonDTO[], names: Map<string, string>): Gap[] {
  const out: Gap[] = [];
  for (const c of list) {
    if (c.rivals_only && !c.rivals.length) continue;
    for (const r of c.rows) {
      if (r.section !== 'parity' || r.scored === false) continue;
      const mine = gradeOf(r.grades[c.product]);
      if (mine === 'untested') continue;
      let best = '';
      let bestGrade: ParityGrade = 'untested';
      let ahead = 0;
      for (const lane of c.rivals) {
        const g = gradeOf(r.grades[lane]);
        if (POINTS[g] > POINTS[mine]) {
          ahead += 1;
          if (POINTS[g] > POINTS[bestGrade]) {
            best = lane;
            bestGrade = g;
          }
        }
      }
      if (!ahead) continue;
      out.push({
        key: r.id,
        product: c.product,
        app: names.get(c.product) ?? c.product,
        row: r.id,
        feature: r.feature,
        category: c.categories.find((x) => x.id === r.category)?.name ?? r.category,
        mine,
        rival: laneName(c, best),
        rivalGrade: bestGrade,
        ahead,
        size: POINTS[bestGrade] - POINTS[mine],
      });
    }
  }
  return out.sort(byGap);
}

const staleRank = (l: LaneFresh) => (l.days === null ? Number.MAX_SAFE_INTEGER : l.days);
const byStale = (a: LaneFresh, b: LaneFresh) => staleRank(b) - staleRank(a) || a.app.localeCompare(b.app) || a.lane.localeCompare(b.lane);
const byRecent = (a: AppTested, b: AppTested) => b.date.localeCompare(a.date) || b.lanes - a.lanes || a.app.localeCompare(b.app);
const byProbes = (a: Probe, b: Probe) => b.rows - a.rows || a.app.localeCompare(b.app);
const byGap = (a: Gap, b: Gap) => b.size - a.size || b.ahead - a.ahead || a.app.localeCompare(b.app) || a.feature.localeCompare(b.feature);

export interface Summary {
  product: string;
  sourceCount: number;
  sources: string[];
  history: string[];
  tested: string[];
  recent: AppTested | null;
  lanes: LaneFresh[];
  probe: Probe | null;
  gaps: Gap[];
}

export function summarize(c: ComparisonDTO, names: Map<string, string>): Summary {
  const one = [c];
  return {
    product: c.product,
    sourceCount: c.sources?.length ?? 0,
    sources: sourceDates(one),
    history: historyDates(one),
    tested: testedDates(one),
    recent: recentlyTested(one, names, 1)[0] ?? null,
    lanes: stalestLanes(one, names, Number.MAX_SAFE_INTEGER),
    probe: probes(one, names, 1)[0] ?? null,
    gaps: gaps(one, names),
  };
}

export interface Merged {
  sourceCount: number;
  sources: Series;
  history: Series;
  tested: Series;
  recent: AppTested[];
  stale: LaneFresh[];
  probes: Probe[];
  gaps: Gap[];
  gapCount: number;
}

export function merge(list: Summary[], limits: { recent: number; need: number; gaps: number }): Merged {
  const all = <T>(pick: (s: Summary) => T[]): T[] => list.flatMap(pick);
  const found = all((s) => s.gaps).sort(byGap);
  return {
    sourceCount: list.reduce((n, s) => n + s.sourceCount, 0),
    sources: cumulative(all((s) => s.sources)),
    history: cumulative(all((s) => s.history)),
    tested: cumulative(all((s) => s.tested)),
    recent: all((s) => (s.recent ? [s.recent] : [])).sort(byRecent).slice(0, limits.recent),
    stale: all((s) => s.lanes).sort(byStale).slice(0, limits.need),
    probes: all((s) => (s.probe ? [s.probe] : [])).sort(byProbes).slice(0, limits.need),
    gaps: found.slice(0, limits.gaps),
    gapCount: found.length,
  };
}

export function versionOf(p: ProductDTO | undefined): string {
  if (!p) return '';
  return p.family?.released || p.release?.version || p.tested?.version || '';
}
