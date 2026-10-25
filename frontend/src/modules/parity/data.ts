import { cmd, EngineError, events, getJSON, publicConfig } from '../../engine/client';
import { keyed } from '../../ui/dom';
import type { ComparisonDTO, LaneDTO, OverviewDTO, ProductDTO, PublicConfig, RowDTO, ScoreDTO } from '../../engine/types';

export const POINTS: Record<string, number> = { full: 1, partial: 0.5, none: 0 };
export const GRADES = ['full', 'partial', 'none'] as const;
const BUILT_STATUS = new Set(['available', 'built', 'released', 'beta', 'stable']);

export function gradePoints(grade: string | null | undefined): number | null {
  return grade !== null && grade !== undefined && grade in POINTS ? POINTS[grade] : null;
}

export function debounce(fn: () => void, ms: number): () => void {
  let timer = 0;
  return () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(fn, ms);
  };
}

const absent = new Set<string>();

export async function optional<T>(id: string, params: Record<string, unknown> = {}): Promise<T | null> {
  if (absent.has(id)) return null;
  try {
    return await cmd<T>(id, params);
  } catch (err) {
    if (err instanceof EngineError && err.status === 404 && /^unknown command/i.test(err.message)) absent.add(id);
    return null;
  }
}

let overviewPromise: Promise<OverviewDTO> | null = null;
let overviewLast: OverviewDTO | null = null;

export function loadOverview(fresh = false): Promise<OverviewDTO> {
  if (fresh || !overviewPromise) {
    const p = cmd<OverviewDTO>('overview.get').then((o) => {
      if (overviewPromise === p) overviewLast = o;
      return o;
    });
    overviewPromise = p;
    p.catch(() => {
      if (overviewPromise === p) overviewPromise = null;
    });
  }
  return overviewPromise;
}

export function lastOverview(): OverviewDTO | null {
  return overviewLast;
}

const comparisonPromises = new Map<string, Promise<ComparisonDTO>>();
const comparisonLoaded = new Map<string, ComparisonDTO>();

export function loadComparison(id: string, fresh = false): Promise<ComparisonDTO> {
  const known = fresh ? undefined : comparisonPromises.get(id);
  if (known) return known;
  const p: Promise<ComparisonDTO> = cmd<ComparisonDTO>('comparisons.get', { product: id }).then((c) => {
    if (comparisonPromises.get(id) === p) comparisonLoaded.set(id, c);
    return c;
  });
  comparisonPromises.set(id, p);
  p.catch(() => {
    if (comparisonPromises.get(id) === p) comparisonPromises.delete(id);
  });
  return p;
}

export function cachedComparison(id: string): ComparisonDTO | undefined {
  return comparisonLoaded.get(id);
}

export function forgetComparison(id: string): void {
  comparisonPromises.delete(id);
  comparisonLoaded.delete(id);
}

export async function loadConfig(fresh = false): Promise<PublicConfig | null> {
  try {
    return fresh ? await getJSON<PublicConfig>('/api/config') : await publicConfig();
  } catch {
    return null;
  }
}

export function setting<T>(cfg: PublicConfig | null, key: string, fallback: T): T {
  const value = cfg?.settings?.[key];
  return value === undefined || value === null ? fallback : (value as T);
}

type OverviewListener = (o: OverviewDTO) => void;
type ComparisonListener = (product: string) => void;
type RowListener = (row: string, product: string) => void;
const overviewListeners = new Set<OverviewListener>();
const comparisonListeners = new Set<ComparisonListener>();
const rowListeners = new Set<RowListener>();

export function onOverview(fn: OverviewListener): () => void {
  overviewListeners.add(fn);
  return () => overviewListeners.delete(fn);
}

export function onComparisonChange(fn: ComparisonListener): () => void {
  comparisonListeners.add(fn);
  return () => comparisonListeners.delete(fn);
}

export function onRowChange(fn: RowListener): () => void {
  rowListeners.add(fn);
  return () => rowListeners.delete(fn);
}

const refreshOverview = debounce(() => {
  if (!overviewListeners.size) {
    overviewPromise = null;
    return;
  }
  loadOverview(true)
    .then((o) => overviewListeners.forEach((fn) => fn(o)))
    .catch(() => undefined);
}, 450);

export function overviewChanged(): void {
  refreshOverview();
}

events.on('comparison', (e) => {
  const product = String(e.product ?? '');
  if (product) {
    forgetComparison(product);
    comparisonListeners.forEach((fn) => fn(product));
  }
  refreshOverview();
});

events.on('product', () => refreshOverview());

events.on('row', (e) => {
  const product = String(e.product ?? '');
  const row = String(e.id ?? '');
  if (!product || !row) return;
  forgetComparison(product);
  rowListeners.forEach((fn) => fn(row, product));
});

export function isBuilt(p: ProductDTO): boolean {
  return p.has_comparison && p.official !== null;
}

export function pendingLabel(p: ProductDTO): string {
  if (p.group === 'tools' && !p.has_comparison) return 'Not compared for parity';
  return BUILT_STATUS.has((p.status || '').toLowerCase()) ? 'Built, comparison pending' : 'In development';
}

export function inProgress(p: ProductDTO): boolean {
  return !BUILT_STATUS.has((p.status || '').toLowerCase());
}

export function baselineOf(p: ProductDTO): string {
  return p.baseline || p.alt_of || '';
}

export function scorePct(s: ScoreDTO | null | undefined): number | null {
  if (!s || !s.n) return null;
  return typeof s.pct === 'number' ? s.pct : Math.round((100 * s.pts) / s.n);
}

export function rivalLeads(p: ProductDTO): boolean {
  return Boolean(p.official && p.best_rival && p.best_rival.pts > p.official.pts);
}

export function formLane(lanes: LaneDTO[]): LaneDTO | undefined {
  return lanes.find((l) => l.kind === 'form') ?? lanes[0];
}

const KIND_RANK: Record<LaneDTO['kind'], number> = { form: 0, own: 1, rival: 2, baseline: 3 };

export function orderLanes(c: ComparisonDTO): LaneDTO[] {
  const at = new Map(c.lanes.map((l, i) => [l.key, i]));
  return c.lanes.slice().sort((a, b) => {
    const ka = KIND_RANK[a.kind] ?? 2;
    const kb = KIND_RANK[b.kind] ?? 2;
    if (ka !== kb) return ka - kb;
    if (ka === 2) {
      const diff = (c.scores[b.key]?.pts ?? -1) - (c.scores[a.key]?.pts ?? -1);
      if (diff) return diff;
    }
    return (at.get(a.key) ?? 0) - (at.get(b.key) ?? 0);
  });
}

export function rivalKeys(lanes: LaneDTO[]): string[] {
  return lanes.filter((l) => l.kind === 'rival').map((l) => l.key);
}

export function strongestRival(c: ComparisonDTO): LaneDTO | null {
  let best: LaneDTO | null = null;
  for (const lane of c.lanes) {
    if (lane.kind !== 'rival') continue;
    const s = c.scores[lane.key];
    if (!s) continue;
    if (!best || s.pts > (c.scores[best.key]?.pts ?? -1)) best = lane;
  }
  return best;
}

export interface RowFlags {
  gap: boolean;
  lead: boolean;
  behind: boolean;
  beyond: boolean;
}

export function rowFlags(row: RowDTO, formKey: string, rivals: string[]): RowFlags {
  const mine = gradePoints(row.grades[formKey]?.grade);
  let best: number | null = null;
  for (const key of rivals) {
    const v = gradePoints(row.grades[key]?.grade);
    if (v !== null && (best === null || v > best)) best = v;
  }
  return {
    gap: mine !== null && mine < 1,
    lead: mine !== null && best !== null && mine > best,
    behind: mine !== null && best !== null && best > mine,
    beyond: Boolean(row.beyond),
  };
}

export function laneScoreFromRows(rows: RowDTO[], key: string): { pts: number; n: number; pct: number | null } {
  let total = 0;
  let n = 0;
  for (const row of rows) {
    if (!row.scored) continue;
    const v = gradePoints(row.grades[key]?.grade);
    if (v === null) continue;
    total += v;
    n += 1;
  }
  return { pts: total, n, pct: n ? Math.round((100 * total) / n) : null };
}

export function confidenceLabel(value: string): string {
  const v = (value || '').trim();
  if (!v) return '';
  if (v === 'two') return 'Two vendors document it';
  if (v === 'vendor') return "One vendor's own claim";
  if (v === 'single') return 'One independent source';
  return v.charAt(0).toUpperCase() + v.slice(1);
}

export function laneName(lanes: LaneDTO[], key: string): string {
  return lanes.find((l) => l.key === key)?.name ?? key.toUpperCase();
}

const LAST_KEY = 'formranker-last-compare';

export function rememberCompare(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    return;
  }
}

export function lastCompare(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

export function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function stageEl(): HTMLElement | null {
  return document.getElementById('fr-stage');
}

export function keyedFull<T>(container: HTMLElement, items: T[], opts: { key: (i: T) => string; create: (i: T) => HTMLElement; update: (el: HTMLElement, i: T) => void }): void {
  keyed(container, items, { key: opts.key, create: (i) => {
    const el = opts.create(i);
    opts.update(el, i);
    return el;
  }, update: opts.update });
}
