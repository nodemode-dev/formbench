import type { ComparisonDTO, ParityCellDTO, PlaceDTO, StarCounts } from '../../engine/types';
import { h } from '../../ui/dom';
import { num, plural } from '../../ui/format';

export const SOURCES_NEEDED = 3;
export const STAR_LINE = '* Fewer than three separate sources so far. The grade counts half until there are three.';

export interface Scored {
  n?: number;
  total?: number;
  starred?: number;
  read?: number | null;
}

export type Placed = PlaceDTO & Scored;

export function isStarred(cell: ParityCellDTO | undefined | null): boolean {
  return Boolean(cell?.starred) && cell?.grade !== 'untested';
}

export function anyStars(c: ComparisonDTO): boolean {
  return c.rows.some((r) => Object.values(r.grades).some(isStarred));
}

export function starred(word: string, on: boolean): string {
  return on ? `${word}*` : word;
}

export function starWords(cell: ParityCellDTO | undefined | null): string {
  if (!isStarred(cell)) return '';
  const n = cell?.source_count ?? 0;
  const found = n === 0 ? 'No source is given yet.' : n === 1 ? 'Only one source found so far.' : 'Only two sources found so far.';
  return `${found} It counts half until there are three.`;
}

export function sourcesWords(cell: ParityCellDTO | undefined | null): string {
  const n = cell?.source_count;
  return n === undefined || cell?.grade === 'untested' ? '' : plural(n, 'separate source');
}

export function scoreWords(s: Scored): string {
  if (!s.starred) return '';
  const all = s.starred === s.n;
  const who = all ? (s.n === 1 ? 'The one grade has' : `All ${num(s.n)} grades have`) : `${num(s.starred)} of ${num(s.n)} grades ${s.starred === 1 ? 'has' : 'have'}`;
  return `${who} an asterisk; ${readText(s.read)} if ${s.starred === 1 ? 'it is' : 'they are'} confirmed`;
}

export function scoreShort(s: Scored): string {
  return s.starred ? `${num(s.starred)}*, ${readText(s.read)} if confirmed` : '';
}

export function readText(v: number | null | undefined): string {
  return v === null || v === undefined ? 'n/a' : `${v.toFixed(1)}%`;
}

export function placeText(p: Placed): string {
  if (p.rank) return `${num(p.rank)} of ${num(p.of)}`;
  return p.unranked === 'coverage' ? 'Not ranked' : p.unranked === 'no rows' ? 'No rows' : '';
}

export function unrankedWords(p: Placed): string {
  if (p.unranked === 'coverage') return `Not ranked: graded on ${num(p.n ?? 0)} of ${num(p.total ?? 0)} rows`;
  return p.unranked === 'no rows' ? 'Not ranked: no such rows' : '';
}

export function aloneWords(p: Placed): string {
  return p.rank && p.of === 1 ? 'The only one ranked so far' : '';
}

export function starNote(text = STAR_LINE): HTMLElement {
  return h('p', { class: 'fb-starnote', text });
}

export function noStars(): StarCounts {
  return { full: 0, partial: 0, none: 0 };
}
