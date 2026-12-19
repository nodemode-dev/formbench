import { cmd, events } from '../../engine/client';
import { keyed } from '../../ui/dom';
import type { ComparisonDTO, OverviewDTO, ParityCellDTO, ParityGrade, ParityLaneScoreDTO, ParityRowDTO, ParityTallyDTO, ReleaseStatusDTO } from '../../engine/types';

export const STALE_DAYS = 30;
export const GRADE_ORDER: ParityGrade[] = ['full', 'partial', 'none', 'untested'];
export const GRADE_LABEL: Record<ParityGrade, string> = { full: 'Full', partial: 'Partial', none: 'None', untested: 'Untested' };
export const STATUS_LABEL: Record<string, string> = { migrated: 'Migrated', research: 'Research', reviewed: 'Reviewed' };
export const SECTIONS = [
  { id: 'parity', title: 'Parity', lede: 'Capabilities of the baseline, graded for every lane. These rows make the parity score.' },
  { id: 'reference', title: 'Reference', lede: 'Capabilities another paid product it replaces has and the baseline lacks. Shown, never counted against rivals.' },
  { id: 'beyond', title: 'Beyond', lede: 'What the Form app or a rival has that no paid product in the comparison offers.' },
] as const;

export function debounce(fn: () => void, ms: number): () => void {
  let timer = 0;
  return () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(fn, ms);
  };
}

export function pctOf(v: ParityTallyDTO | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  return typeof v.pct === 'number' ? v.pct : null;
}

export function beyondOf(s: ParityLaneScoreDTO | undefined): number | null {
  const b = s?.beyond;
  if (b === null || b === undefined) return null;
  return typeof b === 'number' ? b : b.rows;
}

export function pctText(v: number | null | undefined): string {
  return v === null || v === undefined ? 'n/a' : `${v.toFixed(1)}%`;
}

export function gradeOf(cell: ParityCellDTO | undefined): ParityGrade {
  const g = cell?.grade;
  return g === 'full' || g === 'partial' || g === 'none' ? g : 'untested';
}

export function daysSince(date: string | null | undefined): number | null {
  if (!date) return null;
  const t = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today - t) / 86400000));
}

export function freshnessOf(c: ComparisonDTO, lane: string): { days: number | null; stale: boolean } {
  const known = c.freshness?.[lane];
  if (known) return known;
  const days = daysSince(c.tested?.[lane]?.date ?? null);
  return { days, stale: days === null || days > STALE_DAYS };
}

export function freshText(days: number | null, stale: boolean): string {
  if (days === null) return 'No test date';
  const span = days === 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`;
  return stale ? `Stale, ${span}` : span;
}

export function laneName(c: ComparisonDTO, lane: string): string {
  return c.lane_names?.[lane] ?? lane;
}

export type LaneRole = 'form' | 'rival' | 'reference' | 'baseline' | 'other';

export function laneRole(c: ComparisonDTO, lane: string): LaneRole {
  if (lane === c.product) return 'form';
  if (c.baseline && lane === c.baseline) return 'baseline';
  if (c.rivals.includes(lane)) return 'rival';
  if (c.references.includes(lane)) return 'reference';
  return 'other';
}

export const ROLE_LABEL: Record<LaneRole, string> = { form: 'Form app', rival: 'Rival', reference: 'Reference', baseline: 'Baseline', other: 'Graded' };

export const names = new Map<string, string>();

let overviewPromise: Promise<OverviewDTO> | null = null;

export function loadOverview(fresh = false): Promise<OverviewDTO> {
  if (fresh || !overviewPromise) {
    const p = cmd<OverviewDTO>('overview.get').then((o) => {
      for (const b of o.board) names.set(b.product, b.name);
      return o;
    });
    overviewPromise = p;
    p.catch(() => {
      if (overviewPromise === p) overviewPromise = null;
    });
  }
  return overviewPromise;
}

const comparisons = new Map<string, Promise<ComparisonDTO>>();

export function loadComparison(product: string, fresh = false): Promise<ComparisonDTO> {
  const known = fresh ? undefined : comparisons.get(product);
  if (known) return known;
  const p = cmd<ComparisonDTO>('comparisons.get', { product }).then((c) => {
    for (const [id, name] of Object.entries(c.lane_names ?? {})) names.set(id, name);
    return c;
  });
  comparisons.set(product, p);
  p.catch(() => {
    if (comparisons.get(product) === p) comparisons.delete(product);
  });
  return p;
}

export const BULK_PARALLEL = 4;
let bulkRunning = 0;
const bulkQueue: (() => void)[] = [];

function bulkSlot(): Promise<() => void> {
  const release = () => {
    bulkRunning -= 1;
    bulkQueue.shift()?.();
  };
  if (bulkRunning < BULK_PARALLEL) {
    bulkRunning += 1;
    return Promise.resolve(release);
  }
  return new Promise((resolve) => bulkQueue.push(() => {
    bulkRunning += 1;
    resolve(release);
  }));
}

export function loadComparisons(products: string[], each?: (product: string, c: ComparisonDTO | null) => void): Promise<(ComparisonDTO | null)[]> {
  return Promise.all(products.map(async (product) => {
    const known = comparisons.get(product);
    let c: ComparisonDTO | null;
    if (known) c = await known.catch(() => null);
    else {
      const release = await bulkSlot();
      try {
        c = await loadComparison(product).catch(() => null);
      } finally {
        release();
      }
    }
    each?.(product, c);
    return c;
  }));
}

export function releaseStatus(): Promise<ReleaseStatusDTO> {
  return cmd<ReleaseStatusDTO>('parity.release.status');
}

type Listener<T> = (v: T) => void;
const releaseListeners = new Set<Listener<ReleaseStatusDTO>>();
const comparisonListeners = new Set<Listener<string>>();
const overviewListeners = new Set<Listener<OverviewDTO>>();
const rowListeners = new Set<(row: string, product: string) => void>();

export function onRelease(fn: Listener<ReleaseStatusDTO>): () => void {
  releaseListeners.add(fn);
  return () => releaseListeners.delete(fn);
}

export function onComparison(fn: Listener<string>): () => void {
  comparisonListeners.add(fn);
  return () => comparisonListeners.delete(fn);
}

export function onOverview(fn: Listener<OverviewDTO>): () => void {
  overviewListeners.add(fn);
  return () => overviewListeners.delete(fn);
}

export function onRowChange(fn: (row: string, product: string) => void): () => void {
  rowListeners.add(fn);
  return () => rowListeners.delete(fn);
}

export const ALL = '*';

let releaseVersion = '';

function applyRelease(status: ReleaseStatusDTO, refetchOverview: boolean): void {
  const changed = Boolean(releaseVersion) && status.version !== releaseVersion;
  releaseVersion = status.version;
  releaseListeners.forEach((fn) => fn(status));
  if (changed) dropAll(refetchOverview);
}

const refreshOverview = debounce(() => {
  loadOverview(true)
    .then((o) => {
      overviewListeners.forEach((fn) => fn(o));
      if (o.release) applyRelease(o.release, false);
    })
    .catch(() => undefined);
}, 400);

const notifyAll = debounce(() => comparisonListeners.forEach((fn) => fn(ALL)), 120);

function dropAll(refetchOverview: boolean): void {
  comparisons.clear();
  notifyAll();
  if (refetchOverview) refreshOverview();
}

export function comparisonChanged(product: string): void {
  if (product === ALL) {
    dropAll(true);
    return;
  }
  comparisons.delete(product);
  comparisonListeners.forEach((fn) => fn(product));
  refreshOverview();
}

export function releaseLoaded(status: ReleaseStatusDTO): void {
  applyRelease(status, true);
}

events.on('release', (e) => {
  const version = String(e.version ?? '');
  if (version && version === releaseVersion) return;
  if (version) releaseVersion = version;
  dropAll(true);
});

events.on('comparison', (e) => {
  const product = String(e.product ?? '');
  if (product) comparisonChanged(product);
  else refreshOverview();
});

function rowChanged(row: string, product: string): void {
  if (!product) return;
  rowListeners.forEach((fn) => fn(row, product));
  comparisonChanged(product);
}

events.on('row', (e) => rowChanged(String(e.id ?? ''), String(e.product ?? '')));

events.on('row.updated', (e) => {
  const raw = e.row as unknown;
  const row = typeof raw === 'string' ? raw : String((raw as { id?: unknown } | null)?.id ?? '');
  const dot = row.indexOf('.');
  rowChanged(row, String(e.product ?? '') || (dot > 0 ? row.slice(0, dot) : ''));
});

events.on('product', () => refreshOverview());

export function keyedFull<T>(container: HTMLElement, items: T[], opts: { key: (i: T) => string; create: (i: T) => HTMLElement; update: (el: HTMLElement, i: T) => void }): void {
  keyed(container, items, {
    key: opts.key,
    create: (i) => {
      const el = opts.create(i);
      opts.update(el, i);
      return el;
    },
    update: opts.update,
  });
}

export const GRADE_POINTS: Record<ParityGrade, number> = { full: 1, partial: 0.5, none: 0, untested: 0 };

export interface CategoryScore {
  id: string;
  name: string;
  short: string;
  pct: number | null;
  graded: number;
  rows: number;
}

export function categoryScores(c: ComparisonDTO, lane: string, rows?: ParityRowDTO[]): CategoryScore[] {
  const list = (rows ?? c.rows).filter((r) => r.section === 'parity' && r.scored && !r.retired_in);
  return c.categories
    .map((cat) => {
      const mine = list.filter((r) => r.category === cat.id);
      let pts = 0;
      let graded = 0;
      for (const r of mine) {
        const g = gradeOf(r.grades[lane]);
        if (g === 'untested') continue;
        graded += 1;
        pts += GRADE_POINTS[g];
      }
      return { id: cat.id, name: cat.name, short: cat.short ?? cat.name, pct: graded ? (100 * pts) / graded : null, graded, rows: mine.length };
    })
    .filter((s) => s.rows > 0);
}

export function tallyOf(c: ComparisonDTO, lane: string, rows?: ParityRowDTO[]): Record<ParityGrade, number> {
  const t: Record<ParityGrade, number> = { full: 0, partial: 0, none: 0, untested: 0 };
  for (const r of rows ?? c.rows) {
    if (r.section !== 'parity' || !r.scored || r.retired_in) continue;
    t[gradeOf(r.grades[lane])] += 1;
  }
  return t;
}

export function changesByDay(c: ComparisonDTO, days: number, lane?: string): number[] {
  const out = new Array<number>(days).fill(0);
  for (const r of c.rows) {
    for (const x of r.history) {
      if (lane && x.lane !== lane) continue;
      const d = daysSince(x.date);
      if (d === null || d >= days) continue;
      out[days - 1 - d] += 1;
    }
  }
  return out;
}

export function rowCategory(c: ComparisonDTO, row: ParityRowDTO): string {
  return c.categories.find((x) => x.id === row.category)?.name ?? row.category;
}

let prefetchBound = false;

export function bindPrefetch(): void {
  if (prefetchBound) return;
  prefetchBound = true;
  const intent = (e: Event) => {
    const el = (e.target as Element | null)?.closest?.('[data-fb-prefetch]') as HTMLElement | null;
    const id = el?.dataset.fbPrefetch;
    if (id) void loadComparison(id).catch(() => undefined);
  };
  for (const type of ['pointerover', 'focusin']) document.addEventListener(type, intent, { passive: true });
}
