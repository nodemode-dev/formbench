import type { CategoryDTO, ScopeGrade, SessionScopeDTO } from '../../engine/types';
import { joinAnd, num } from '../../ui/format';

export const SCOPE_GRADES: ScopeGrade[] = ['full', 'partial', 'none'];
export const SCOPE_WORD: Record<ScopeGrade, string> = { full: 'Full', partial: 'Partial', none: 'Missing' };

export interface CheckRow {
  section?: string;
  scored?: boolean;
  retired_in?: string | null;
  probe?: { commands?: string[]; targets?: string[]; steps?: string; guide?: { steps?: unknown[] } | null } | null;
}

export function inForce(r: CheckRow): boolean {
  const section = r.section || 'parity';
  return !r.retired_in && (section === 'beyond' || (section === 'parity' && r.scored !== false));
}

export function guided(r: CheckRow): boolean {
  return Boolean(r.probe?.guide?.steps?.length);
}

export function checkable(r: CheckRow): boolean {
  return guided(r) || Boolean(r.probe && (r.probe.steps || r.probe.commands?.length || r.probe.targets?.length));
}

export function asksOnly(grade: string, r: CheckRow): boolean {
  return grade === 'none' && !checkable(r);
}

export function stillMissing(app: string, version: string): string {
  return `The official grade says ${[app, version].filter(Boolean).join(' ')} does not have this. Is it still missing in this version?`;
}

export function gradesText(grades: ScopeGrade[]): string {
  return joinAnd(SCOPE_GRADES.filter((g) => grades.includes(g)).map((g) => SCOPE_WORD[g]));
}

export function scopeText(scope: SessionScopeDTO | null | undefined, categories: CategoryDTO[] = []): string {
  if (!scope) return '';
  if (scope.kind === 'all') return 'Everything';
  if (scope.kind === 'grades') return `Only ${gradesText(scope.grades ?? [])}`;
  if (scope.kind === 'chosen') return `${num(scope.rows)} chosen ${scope.rows === 1 ? 'check' : 'checks'}`;
  const ids = scope.categories ?? [];
  const names = ids.map((id) => categories.find((c) => c.id === id)?.name ?? '').filter(Boolean);
  return names.length === ids.length && names.length <= 3 ? `Only ${joinAnd(names)}` : `${num(ids.length)} ${ids.length === 1 ? 'category' : 'categories'}`;
}

export function sameGrades(scope: SessionScopeDTO | null | undefined, grades: ScopeGrade[]): boolean {
  if (!scope) return false;
  return scope.kind === 'all' ? !grades.length : scope.kind === 'grades' && grades.length === scope.grades?.length && grades.every((g) => scope.grades?.includes(g));
}
