import type { BeyondBriefDTO, StarCounts, Unranked } from './types';

export type Grade = 'full' | 'partial' | 'none' | 'untested';
export type GradeCounts = { full: number; partial: number; none: number; untested: number };
export type DayCount = { date: string; count: number };
export interface AppStat {
  product: string; name: string; category: string; hue: string; status: string;
  parity: number | null; rank: number | null; lanes: number; rows: number;
  reference: number | null; beyond: number; grades: GradeCounts; untested: number;
  sources: number; gaps: number; probes: number; checks: number; guided: number; tested_oldest: string | null;
  best_rival: { product: string; name: string; parity: number | null; read?: number | null } | null;
  of?: number | null; unranked?: Unranked; read?: number | null; starred?: number; stars?: StarCounts;
  n?: number; total?: number; coverage?: number | null; beyond_score?: BeyondBriefDTO;
  missing?: number;
  instead_of?: { product: string; name: string; derived?: boolean; parity?: number | null } | null;
  graded?: { graded: string | null; current: string | null; read: string | null; behind: boolean | null };
}
export interface RivalStat {
  product: string; name: string; kind: string; licence: string; latest_version: string;
  appears_in: string[]; role_counts: { rival: number; reference: number; baseline: number };
  avg_parity: number | null; grades: GradeCounts;
  by_definition?: number; avg_read?: number | null; thin?: number; starred?: number;
}
export interface Flow { from: string; to: string; value: number }
export interface Analytics {
  release: { version: string; released: string; methodology_version: string; previous: string | null };
  totals: { apps: number; comparisons: number; rows: number; cells: number; sources: number; gaps: number; probes: number; products: number } & GradeCounts;
  deltas: { [k: string]: number | null };
  apps: AppStat[];
  categories: { category: string; apps: number; ranked?: number; median_parity: number | null; grades: GradeCounts }[];
  series: { first_grades?: DayCount[]; grade_changes: (DayCount & { up: number; down: number })[]; sources_read: DayCount[]; lanes_tested: DayCount[] };
  sources: { by_kind: { kind: string; count: number }[]; by_publisher: { publisher: string; count: number }[]; age_days: { bucket: string; count: number }[] };
  flows: Flow[];
  rivals: RivalStat[];
  testing: { sessions: number; results: number; by_outcome: { outcome: string; count: number }[]; by_app: { product: string; results: number }[]; per_day: DayCount[] };
}
