import { h } from './dom';
import { icon } from './icons';
import type { AccountRef, Observed, ProductDTO, ReportStatus, Role } from '../engine/types';

const GRADE_LABEL: Record<string, string> = { full: 'Full', partial: 'Partial', none: 'Missing' };
const OBSERVED_LABEL: Record<Observed, string> = { works: 'Works', partial: 'Partial', broken: 'Broken', missing: 'Missing', skip: 'Skipped' };
export const STATUS_LABEL: Record<ReportStatus, string> = {
  open: 'Open',
  triaged: 'Triaged',
  verified: 'Verified',
  in_progress: 'In progress',
  fixed: 'Fixed, awaiting verification',
  verified_fixed: 'Verified fixed',
  roadmap: 'On the roadmap',
  wont_fix: "Won't fix",
  duplicate: 'Duplicate',
  closed: 'Closed',
};
const ROLE_LABEL: Record<Role, string> = { banned: 'Suspended', visitor: 'Visitor', tester: 'Tester', verified: 'Verified tester', maintainer: 'Maintainer', admin: 'Admin' };

export function gradeLabel(grade: string): string {
  return GRADE_LABEL[grade] ?? grade;
}

export function gradePill(grade: string, star = false): HTMLElement {
  const known = grade in GRADE_LABEL ? grade : 'other';
  return h('span', { class: 'pill', 'data-grade': known, title: star ? 'Fewer than three separate sources so far. It counts half until there are three.' : null, text: `${gradeLabel(grade)}${star ? '*' : ''}` });
}

export function observedLabel(observed: Observed): string {
  return OBSERVED_LABEL[observed] ?? observed;
}

export function observedPill(observed: Observed): HTMLElement {
  return h('span', { class: 'pill', 'data-observed': observed, text: observedLabel(observed) });
}

export function statusPill(status: ReportStatus): HTMLElement {
  return h('span', { class: 'pill', 'data-status': status, text: STATUS_LABEL[status] ?? status });
}

export function roleLabel(role: Role): string {
  return ROLE_LABEL[role] ?? role;
}

export function roleBadge(role: Role): HTMLElement | null {
  if (role === 'tester' || role === 'visitor') return null;
  return h('span', { class: 'role-badge', 'data-role': role }, role === 'verified' || role === 'maintainer' || role === 'admin' ? icon('verified', 's') : null, roleLabel(role));
}

export function productChip(product: Pick<ProductDTO, 'id' | 'name'> | null | undefined, link = true): HTMLElement {
  if (!product) return h('span', { class: 'chip', text: 'Site' });
  const inner = [h('i', { class: 'chip-dot', 'aria-hidden': 'true' }), product.name];
  return link
    ? h('a', { class: 'chip', 'data-product': product.id, href: `/compare/${product.id}` }, ...inner)
    : h('span', { class: 'chip', 'data-product': product.id }, ...inner);
}

export function avatar(account: Pick<AccountRef, 'handle' | 'avatar_url' | 'display_name'> | null, size: 's' | 'm' | 'l' = 'm'): HTMLElement {
  const label = account ? account.display_name || account.handle : 'Someone';
  const box = h('span', { class: `avatar avatar-${size}`, 'aria-hidden': 'true', title: label });
  if (account?.avatar_url) {
    const img = h('img', { src: account.avatar_url, alt: '', loading: 'lazy', decoding: 'async', width: '40', height: '40' });
    box.appendChild(img);
  } else {
    box.textContent = (account?.handle ?? '?').slice(0, 1).toUpperCase();
  }
  return box;
}

export function accountLink(account: AccountRef | null): HTMLElement {
  if (!account) return h('span', { class: 'who', text: 'Someone' });
  return h('a', { class: 'who', href: `/u/${account.handle}` }, avatar(account, 's'), h('span', { class: 'who-name', text: account.display_name || account.handle }), roleBadge(account.role));
}
