import type { ComparisonDTO, ParityGrade, ParityRowDTO, VersionStandingDTO } from '../../engine/types';
import type { AppStat } from '../../engine/analytics-types';
import type { DumbbellRow } from '../../ui/charts';
import { shortDate } from '../../ui/format';
import { beyondOf, freshnessOf, freshText, gradeOf, laneName, laneRole, pctOf, pctText, type LaneRole } from './store';

export type Tally = Record<ParityGrade, number>;

export interface Lane {
  key: string;
  name: string;
  role: LaneRole;
  derived: boolean;
  pct: number | null;
  tally: Tally;
  beyond: number;
  reference: number | null;
  rank: number | null;
  of: number | null;
  version: string;
  standing: VersionStandingDTO | null;
  days: number | null;
  stale: boolean;
}

export const BY_DEFINITION = 'by definition: the rows are its own features';
export const SUPPORT_LABEL: Record<string, string> = { run: 'Run and read', independent: 'Two independent sources', single: 'One source' };
export const ROLE_WORD: Record<LaneRole, string> = { form: 'Form app', baseline: 'Used instead of', rival: 'Open rival', reference: 'Reference', other: 'Graded' };

const zero = (): Tally => ({ full: 0, partial: 0, none: 0, untested: 0 });

export function derivedLane(c: ComparisonDTO): string {
  return c.baseline_lane?.derived ? c.baseline_lane.product : '';
}

export function gradeAt(c: ComparisonDTO, r: ParityRowDTO, lane: string): ParityGrade {
  if (lane === derivedLane(c)) return r.section === 'parity' ? 'full' : 'none';
  return gradeOf(r.grades[lane]);
}

export function counted(r: ParityRowDTO): boolean {
  return r.section === 'parity' && r.scored && !r.retired_in;
}

export function inForce(c: ComparisonDTO): ParityRowDTO[] {
  return c.rows.filter((r) => !r.retired_in);
}

export function tallyAt(c: ComparisonDTO, rows: ParityRowDTO[], lane: string): Tally {
  const t = zero();
  for (const r of rows) if (counted(r)) t[gradeAt(c, r, lane)] += 1;
  return t;
}

export function pctFrom(t: Tally): number | null {
  const n = t.full + t.partial + t.none;
  if (!n) return null;
  const tenths = ((t.full + t.partial / 2) / n) * 1000;
  const low = Math.floor(tenths);
  const tie = Math.abs(tenths - low - 0.5) < 1e-9;
  return (tie ? low + (low % 2) : Math.round(tenths)) / 10;
}

export function replacedName(c: ComparisonDTO): string {
  if (c.rivals_only) return '';
  return c.baseline_lane?.label || c.baseline_label || (c.baseline ? laneName(c, c.baseline) : '');
}

export function nameOf(c: ComparisonDTO, lane: string): string {
  return c.baseline_lane && lane === c.baseline_lane.product ? c.baseline_lane.label : laneName(c, lane);
}

function versionOf(c: ComparisonDTO, lane: string, derived: boolean): string {
  const v = derived ? c.current?.[lane]?.version : c.tested?.[lane]?.version;
  return v ?? '';
}

export function shortVersion(v: string): string {
  const text = v.trim();
  const m = /^v?(\d+(?:\.\d+)+(?:v\d+|[- ](?:alpha|beta|rc)[\w.]*(?: \d\w*)?)?)/i.exec(text);
  if (m) return m[1];
  return text.length <= 24 && /\d/.test(text) ? / v(\d+(?:\.\d+)+)$/i.exec(text)?.[1] ?? text : '';
}

function build(c: ComparisonDTO, key: string): Lane {
  const derived = key === derivedLane(c);
  const s = derived ? undefined : c.scores[key];
  const tally = tallyAt(c, c.rows, key);
  const f = derived ? { days: null, stale: false } : freshnessOf(c, key);
  return {
    key,
    name: nameOf(c, key),
    role: derived ? 'baseline' : laneRole(c, key),
    derived,
    pct: derived ? pctOf(c.baseline_lane?.parity) : pctOf(s?.parity),
    tally,
    beyond: derived ? 0 : beyondOf(s) ?? 0,
    reference: derived ? null : pctOf(s?.reference),
    rank: s?.rank ?? null,
    of: s?.of ?? null,
    version: versionOf(c, key, derived),
    standing: derived ? null : c.standing?.[key] ?? null,
    days: f.days,
    stale: f.stale,
  };
}

export function laneKeys(c: ComparisonDTO): string[] {
  const base = c.baseline_lane?.product ?? '';
  const by = (keys: string[]) => keys.filter((k) => k !== c.product && k !== base && c.lanes.includes(k)).sort((a, b) => (pctOf(c.scores[b]?.parity) ?? -1) - (pctOf(c.scores[a]?.parity) ?? -1) || laneName(c, a).localeCompare(laneName(c, b)));
  const rivals = by(c.rivals);
  const rest = by(c.lanes.filter((l) => !c.rivals.includes(l)));
  return [c.product, ...(base ? [base] : []), ...rivals, ...rest];
}

export function lanesOf(c: ComparisonDTO): Lane[] {
  return laneKeys(c).map((k) => build(c, k));
}

export function categoryPct(c: ComparisonDTO, rows: ParityRowDTO[], lane: string, category: string): { pct: number | null; tally: Tally } {
  const tally = tallyAt(c, rows.filter((r) => r.category === category), lane);
  return { pct: pctFrom(tally), tally };
}

export function versionLine(l: Lane): { text: string; warn: boolean } {
  const v = shortVersion(l.version);
  if (l.derived) return { text: v ? `Version ${v}` : 'No version number', warn: false };
  const now = shortVersion(l.standing?.current ?? '');
  if (l.standing?.behind && now) return { text: `Graded at ${v}, now ${now}`, warn: true };
  if (l.stale) return { text: `Graded at ${v || 'no version'}. ${freshText(l.days, true)}`, warn: true };
  return { text: v ? `Graded at ${v}` : 'Graded, no version number', warn: false };
}

export function currentLine(name: string, s: VersionStandingDTO | null | undefined): { text: string; state: 'behind' | 'current' | 'unknown' } {
  const graded = shortVersion(s?.graded ?? '') || s?.graded || '';
  const now = shortVersion(s?.current ?? '') || s?.current || '';
  if (!graded) return { text: `No graded version is recorded for ${name}.`, state: 'unknown' };
  if (s?.behind) return { text: `Graded at ${name} ${graded}. The current release is ${now}, so anything new since ${graded} is not counted here.`, state: 'behind' };
  if (s?.behind === false) return { text: `Graded at ${name} ${graded}, the newest release known${s.read ? ` on ${shortDate(s.read)}` : ''}.`, state: 'current' };
  return { text: `Graded at ${name} ${graded}. The current release is not known.`, state: 'unknown' };
}

export function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens > 10 && tens < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${end}`;
}

export function pointsText(d: number): string {
  const v = Math.abs(d).toFixed(1);
  return d === 0 || v === '0.0' ? 'level' : `${v} points ${d > 0 ? 'ahead' : 'behind'}`;
}

export const PAIR_NAMES = { aName: 'Form app', bName: 'Closest open rival', cName: 'Used instead of' };

export const PAIR_LABEL = 'Parity of each Form app, its closest open rival and the product it is used instead of';

export function pairRow(x: AppStat): DumbbellRow {
  const by = x.instead_of;
  return {
    label: by ? `${x.name}, ${by.name}` : x.name,
    short: x.name,
    a: x.parity,
    b: x.best_rival?.parity ?? null,
    c: by?.parity ?? null,
    aLabel: x.name,
    bLabel: x.best_rival?.name ?? 'No open rival',
    cLabel: by ? `${by.name}${by.derived ? ', by definition' : ', graded'}` : 'Open rivals only',
  };
}

export { pctText };
