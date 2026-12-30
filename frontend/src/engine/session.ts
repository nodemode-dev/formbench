import { cmd, events } from './client';
import type { Me, Role } from './types';

const RANK: Record<Role, number> = { banned: -1, visitor: 0, tester: 1, verified: 2, maintainer: 3, admin: 4 };
const WHO_KEY = 'formbench-who';

type Listener = (me: Me | null) => void;

let current: Me | null = null;
const listeners = new Set<Listener>();
let readyResolve: () => void = () => undefined;
export const ready: Promise<void> = new Promise((resolve) => {
  readyResolve = resolve;
});

function mirror(me: Me | null): void {
  const root = document.documentElement;
  if (me) {
    if (!root.hasAttribute('data-signed-in')) root.setAttribute('data-signed-in', '');
    if (root.getAttribute('data-role') !== me.role) root.setAttribute('data-role', me.role);
  } else {
    if (root.hasAttribute('data-signed-in')) root.removeAttribute('data-signed-in');
    if (root.getAttribute('data-role') !== 'visitor') root.setAttribute('data-role', 'visitor');
  }
  try {
    if (me) localStorage.setItem(WHO_KEY, `${me.handle}:${me.role}`);
    else localStorage.removeItem(WHO_KEY);
  } catch {
    return;
  }
}

export function me(): Me | null {
  return current;
}

export function setMe(next: Me | null): void {
  const changedIdentity = (current?.id ?? null) !== (next?.id ?? null);
  current = next;
  mirror(next);
  listeners.forEach((fn) => fn(next));
  if (changedIdentity) events.reconnect();
}

export function onMe(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function atLeast(role: Role): boolean {
  return RANK[current?.role ?? 'visitor'] >= RANK[role];
}

export function atLeastOrOwner(role: Role): boolean {
  return atLeast(role) || (current?.owner === true && current.role !== 'banned');
}

export function rankOf(role: Role): number {
  return RANK[role];
}

export function requireSignIn(reason = ''): boolean {
  if (current) return true;
  window.dispatchEvent(new CustomEvent('fb:auth-required', { detail: { command: '', message: reason } }));
  return false;
}

export async function load(): Promise<void> {
  try {
    const found = await cmd<Me | null>('account.me');
    current = found;
    mirror(found);
    listeners.forEach((fn) => fn(found));
  } catch {
    current = null;
  } finally {
    readyResolve();
  }
}

events.on('reputation', (e) => {
  if (!current) return;
  const reputation = Number(e.reputation);
  const role = String(e.role) as Role;
  if (current.reputation === reputation && current.role === role) return;
  setMe({ ...current, reputation, role });
});
