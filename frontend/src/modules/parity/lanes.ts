import type { BoardItemDTO, ComparisonDTO, ParityGrade, ParityRowDTO, ParitySection, ParityTallyDTO, PlaceDTO, StarCounts, Unranked, VersionStandingDTO } from '../../engine/types';
import type { AppStat } from '../../engine/analytics-types';
import type { DumbbellRow } from '../../ui/charts';
import { shortDate } from '../../ui/format';
import { isStarred, noStars, scoreWords, starred, unrankedWords } from './stars';
import { freshnessOf, freshText, GRADE_LABEL, gradeOf, laneName, laneRole, pctOf, pctText, type LaneRole } from './store';

export type Tally = Record<ParityGrade, number>;

export interface Mark {
  pct: number | null;
  read: number | null;
  n: number;
  total: number;
  starred: number;
  stars: StarCounts;
  tally: Tally;
  fit: boolean;
  rank: number | null;
  of: number | null;
  unranked: Unranked;
}

export interface Lane extends Mark {
  key: string;
  name: string;
  role: LaneRole;
  derived: boolean;
  beyond: Mark;
  reference: number | null;
  version: string;
  standing: VersionStandingDTO | null;
  days: number | null;
  stale: boolean;
}

export const BY_DEFINITION = 'by definition: the rows are its own features';
export const RANK_COVERAGE = 90;
const SUPPORT_OLD: Record<string, string> = { run: 'Run and read', independent: 'Two independent sources', single: 'One source' };
const SUPPORT_NEW: Record<string, string> = { run: 'Run and read', independent: 'Independent sources', maker: 'Website, manual and code', single: 'Fewer than three sources' };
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

export function supportLabel(support: string, counts: boolean): string {
  return (counts ? SUPPORT_NEW : SUPPORT_OLD)[support] ?? support;
}

export function countsSources(c: ComparisonDTO): boolean {
  return c.rows.some((r) => Object.values(r.grades).some((x) => x.source_count !== undefined));
}

export function starAt(c: ComparisonDTO, r: ParityRowDTO, lane: string): boolean {
  return lane !== derivedLane(c) && isStarred(r.grades[lane]);
}

export function gradeWord(c: ComparisonDTO, r: ParityRowDTO, lane: string): string {
  return starred(GRADE_LABEL[gradeAt(c, r, lane)], starAt(c, r, lane));
}

function inSection(r: ParityRowDTO, section: ParitySection): boolean {
  return r.section === section && !r.retired_in && (section === 'beyond' || r.scored);
}

function share(pts: number, n: number): number | null {
  if (!n) return null;
  const tenths = (pts / n) * 1000;
  const low = Math.floor(tenths);
  const tie = Math.abs(tenths - low - 0.5) < 1e-9;
  return (tie ? low + (low % 2) : Math.round(tenths)) / 10;
}

export function markOf(c: ComparisonDTO, rows: ParityRowDTO[], lane: string, section: ParitySection = 'parity'): Mark {
  const tally = zero();
  const stars = noStars();
  let total = 0;
  for (const r of rows) {
    if (!inSection(r, section)) continue;
    total += 1;
    const g = gradeAt(c, r, lane);
    tally[g] += 1;
    if (g !== 'untested' && starAt(c, r, lane)) stars[g] += 1;
  }
  const n = tally.full + tally.partial + tally.none;
  const read = tally.full + tally.partial / 2;
  const fit = n > 0 && (share(n, total) ?? 0) >= RANK_COVERAGE;
  return {
    pct: share(read - stars.full / 2 - stars.partial / 4, n), read: share(read, n), n, total, starred: stars.full + stars.partial + stars.none, stars, tally, fit,
    rank: null, of: null, unranked: fit ? null : total ? 'coverage' : 'no rows',
  };
}

function placed(m: Mark, p: PlaceDTO | undefined, standing: boolean): Mark {
  return standing ? { ...m, rank: p?.rank ?? null, of: p?.of ?? null, unranked: p?.rank ? null : m.unranked } : { ...m, unranked: null };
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
  const f = derived ? { days: null, stale: false } : freshnessOf(c, key);
  const standing = key === c.product || c.rivals.includes(key);
  const extra = s?.beyond && typeof s.beyond === 'object' ? s.beyond : undefined;
  return {
    ...placed(markOf(c, c.rows, key), s, standing),
    key,
    name: nameOf(c, key),
    role: derived ? 'baseline' : laneRole(c, key),
    derived,
    beyond: placed(markOf(c, c.rows, key, 'beyond'), extra, standing),
    reference: derived ? null : pctOf(s?.reference),
    version: versionOf(c, key, derived),
    standing: derived ? null : c.standing?.[key] ?? null,
    days: f.days,
    stale: f.stale,
  };
}

function orderBy(score: ParityTallyDTO | number | null | undefined): number {
  const thin = score && typeof score === 'object' && score.coverage !== undefined && (score.coverage ?? 0) < RANK_COVERAGE;
  return thin ? (score.coverage ?? 0) - 1000 : pctOf(score) ?? -1000;
}

export function byStanding(a: Mark, b: Mark): number {
  return Number(b.fit) - Number(a.fit) || (a.fit ? (b.pct ?? 0) - (a.pct ?? 0) : b.n - a.n);
}

export function laneKeys(c: ComparisonDTO): string[] {
  const base = c.baseline_lane?.product ?? '';
  const by = (keys: string[]) => keys.filter((k) => k !== c.product && k !== base && c.lanes.includes(k)).sort((a, b) => orderBy(c.scores[b]?.parity) - orderBy(c.scores[a]?.parity) || laneName(c, a).localeCompare(laneName(c, b)));
  const rivals = by(c.rivals);
  const rest = by(c.lanes.filter((l) => !c.rivals.includes(l)));
  return [c.product, ...(base ? [base] : []), ...rivals, ...rest];
}

export function lanesOf(c: ComparisonDTO): Lane[] {
  return laneKeys(c).map((k) => build(c, k));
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

type Summed = Pick<BoardItemDTO, 'grades' | 'stars' | 'parity' | 'read' | 'n'>;

export function shares(b: Summed): { full: number; part: number; more: number } {
  const g = b.grades ?? { full: 0, partial: 0, none: 0, untested: 0 };
  const s = b.stars ?? noStars();
  const n = g.full + g.partial + g.none || 1;
  const full = (100 * (g.full - s.full / 2)) / n;
  const part = (100 * (g.partial / 2 - s.partial / 4)) / n;
  return { full, part, more: Math.max(0, (100 * (g.full + g.partial / 2)) / n - full - part) };
}

export function coverWords(b: BoardItemDTO): string {
  const against = b.rivals_only || !b.baseline ? '' : ` of ${b.baseline.name}`;
  const stars = scoreWords(b);
  return [`${b.name} covers ${pctText(b.parity)}${against}: ${b.grades?.none ?? 0} missing, ${b.grades?.partial ?? 0} in part`, stars, unrankedWords(b),
    b.best_rival ? `Closest open rival: ${b.best_rival.name}, ${pctText(b.best_rival.parity)}` : ''].filter(Boolean).map((t) => `${t}.`).join(' ');
}

export function rankedFirst(a: { unranked?: Unranked }, b: { unranked?: Unranked }): number {
  return Number(Boolean(a.unranked)) - Number(Boolean(b.unranked));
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
    aLabel: x.unranked ? `${x.name}, not ranked` : x.name,
    bLabel: x.best_rival?.name ?? (x.unranked ? 'No rival is measured against it' : 'No open rival is ranked'),
    cLabel: by ? `${by.name}${by.derived ? ', by definition' : ', graded'}` : 'Open rivals only',
  };
}

export { pctText };
