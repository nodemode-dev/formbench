import type { BoardItemDTO, ComparisonDTO, ParityGrade } from '../../engine/types';
import { gradeAt, starAt } from '../parity/lanes';
import { gradeOf, laneName } from '../parity/store';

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
  used: string;
  usedGrade: ParityGrade;
  byRule: boolean;
  rival: string;
  rivalGrade: ParityGrade;
  stars: [boolean, boolean];
  ahead: number;
  size: number;
}

const POINTS: Record<ParityGrade, number> = { full: 2, partial: 1, none: 0, untested: -1 };

const worth = (g: ParityGrade, star: boolean): number => POINTS[g] * (star ? 0.5 : 1);

export function median(values: number[]): number | null {
  const v = values.slice().sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = v.length >> 1;
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function mostUntested(board: BoardItemDTO[], limit: number): BoardItemDTO[] {
  return board.filter((b) => b.untested > 0).sort((a, b) => b.untested - a.untested || a.name.localeCompare(b.name)).slice(0, limit);
}

export function probes(list: ComparisonDTO[], names: Map<string, string>, limit: number): Probe[] {
  const out: Probe[] = [];
  for (const c of list) {
    const rows = c.rows.filter((r) => !r.retired_in && r.probe &&(r.probe.steps || r.probe.commands?.length || r.probe.targets?.length)).length;
    if (rows) out.push({ product: c.product, app: names.get(c.product) ?? c.product, rows });
  }
  return out.sort(byProbes).slice(0, limit);
}

export function gaps(list: ComparisonDTO[], names: Map<string, string>): Gap[] {
  const out: Gap[] = [];
  for (const c of list) {
    const rivals = c.scores[c.product]?.rank ? c.rivals.filter((l) => c.scores[l]?.rank) : [];
    if (!rivals.length) continue;
    for (const r of c.rows) {
      if (r.section !== 'parity' || r.scored === false || r.retired_in) continue;
      const mine = gradeOf(r.grades[c.product]);
      if (mine === 'untested') continue;
      let best = '';
      let bestGrade: ParityGrade = 'untested';
      let ahead = 0;
      for (const lane of rivals) {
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
        used: c.baseline_lane?.label ?? '',
        usedGrade: c.baseline_lane ? gradeAt(c, r, c.baseline_lane.product) : 'untested',
        byRule: c.baseline_lane?.derived ?? false,
        rival: laneName(c, best),
        rivalGrade: bestGrade,
        stars: [starAt(c, r, c.product), starAt(c, r, best)],
        ahead,
        size: worth(bestGrade, starAt(c, r, best)) - worth(mine, starAt(c, r, c.product)),
      });
    }
  }
  return out.sort(byGap);
}

const byProbes = (a: Probe, b: Probe) => b.rows - a.rows || a.app.localeCompare(b.app);
const byGap = (a: Gap, b: Gap) => b.size - a.size || b.ahead - a.ahead || a.app.localeCompare(b.app) || a.feature.localeCompare(b.feature);

export interface Summary {
  product: string;
  probe: Probe | null;
  gaps: Gap[];
}

export function summarize(c: ComparisonDTO, names: Map<string, string>): Summary {
  const one = [c];
  return { product: c.product, probe: probes(one, names, 1)[0] ?? null, gaps: gaps(one, names) };
}

export interface Merged {
  probes: Probe[];
  gaps: Gap[];
  gapCount: number;
}

export function merge(list: Summary[], limits: { need: number; gaps: number }): Merged {
  const found = list.flatMap((s) => s.gaps).sort(byGap);
  const checks = list.flatMap((s) => (s.probe ? [s.probe] : [])).sort(byProbes);
  return { probes: checks.slice(0, limits.need), gaps: found.slice(0, limits.gaps), gapCount: found.length };
}
