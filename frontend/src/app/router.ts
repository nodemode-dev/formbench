import { allViews, type RouteContext, type View } from './registry';
import { h, setAttr, setText } from '../ui/dom';
import { stripBase, withBase } from './base';

interface Compiled {
  view: View;
  regex: RegExp;
  keys: string[];
  weight: number;
}

let compiled: Compiled[] = [];
const roots = new Map<string, HTMLElement>();
const mounted = new Set<string>();
const scrolls = new Map<string, number>();
let active: View | null = null;
let stage: HTMLElement;
let notFound: HTMLElement | null = null;
type RouteListener = (ctx: RouteContext, view: View | null) => void;
const listeners = new Set<RouteListener>();

function compile(view: View): Compiled {
  const keys: string[] = [];
  const parts = view.path.split('/').filter(Boolean);
  let statics = 0;
  const pattern = parts
    .map((part) => {
      if (part.startsWith(':')) {
        keys.push(part.slice(1));
        return '/([^/]+)';
      }
      statics += 1;
      return `/${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`;
    })
    .join('');
  return { view, regex: new RegExp(`^${pattern || '/'}/?$`), keys, weight: statics * 10 - keys.length };
}

function match(path: string): { view: View; params: Record<string, string> } | null {
  for (const c of compiled) {
    const m = c.regex.exec(path);
    if (!m) continue;
    const params: Record<string, string> = {};
    c.keys.forEach((k, i) => {
      params[k] = decodeURIComponent(m[i + 1]);
    });
    return { view: c.view, params };
  }
  return null;
}

function rootFor(view: View): HTMLElement {
  let root = roots.get(view.id);
  if (!root) {
    root = h('section', { class: 'view', 'data-view': view.id, hidden: true });
    stage.appendChild(root);
    roots.set(view.id, root);
  }
  return root;
}

function setTitle(text: string): void {
  setText(document.getElementById('fb-title'), text);
  const full = text ? `${text} · FormBench` : 'FormBench';
  if (document.title !== full) document.title = full;
}

function markNav(navId: string | undefined): void {
  document.querySelectorAll<HTMLElement>('[data-nav]').forEach((el) => {
    setAttr(el, 'aria-current', el.dataset.nav === navId ? 'page' : null);
  });
}

function showNotFound(path: string): void {
  if (!notFound) {
    notFound = h('section', { class: 'view', 'data-view': 'not-found' },
      h('div', { class: 'page' }, h('h2', { class: 'page-title', text: 'Nothing lives here' }),
        h('p', { class: 'lede', text: 'That address does not match a page in FormBench.' }),
        h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/', text: 'Go to Home' }))));
    stage.appendChild(notFound);
  }
  notFound.hidden = false;
  setTitle('Not found');
  markNav(undefined);
  listeners.forEach((fn) => fn({ path, params: {}, query: new URLSearchParams(location.search) }, null));
}

function activate(restoreScroll: boolean): void {
  const path = stripBase(location.pathname);
  const found = match(path);
  if (active) {
    scrolls.set(active.id + '|' + (history.state?.key ?? ''), stage.scrollTop);
  }
  if (notFound) notFound.hidden = true;
  if (!found) {
    if (active) {
      active.leave?.();
      const prev = roots.get(active.id);
      if (prev) prev.hidden = true;
      active = null;
    }
    showNotFound(path);
    return;
  }
  const ctx: RouteContext = { path, params: found.params, query: new URLSearchParams(location.search) };
  if (active && active !== found.view) {
    active.leave?.();
    const prev = roots.get(active.id);
    if (prev) prev.hidden = true;
  }
  const root = rootFor(found.view);
  if (!mounted.has(found.view.id)) {
    found.view.mount(root, ctx);
    mounted.add(found.view.id);
  }
  root.hidden = false;
  active = found.view;
  found.view.enter?.(ctx);
  setTitle(found.view.title(ctx));
  markNav(found.view.nav ?? found.view.id);
  const key = found.view.id + '|' + (history.state?.key ?? '');
  stage.scrollTop = restoreScroll ? scrolls.get(key) ?? 0 : 0;
  listeners.forEach((fn) => fn(ctx, found.view));
}

export function navigate(url: string, replace = false): void {
  const target = new URL(url, location.href);
  if (target.origin !== location.origin) {
    location.href = target.href;
    return;
  }
  const state = { key: Math.random().toString(36).slice(2) };
  const full = withBase(stripBase(target.pathname)) + target.search + target.hash;
  if (replace) history.replaceState(state, '', full);
  else history.pushState(state, '', full);
  activate(false);
}

export function setQuery(params: Record<string, string | null>, replace = true): void {
  const url = new URL(location.href);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === '') url.searchParams.delete(k);
    else url.searchParams.set(k, v);
  }
  const next = url.pathname + url.search + url.hash;
  if (next === location.pathname + location.search + location.hash) return;
  if (replace) history.replaceState(history.state, '', next);
  else history.pushState({ key: Math.random().toString(36).slice(2) }, '', next);
}

export function onRoute(fn: RouteListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function currentView(): View | null {
  return active;
}

export function startRouter(stageEl: HTMLElement): void {
  stage = stageEl;
  compiled = allViews().map(compile).sort((a, b) => b.weight - a.weight);
  if (!history.state?.key) history.replaceState({ key: 'start' }, '', location.href);
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || a.target === '_blank' || a.hasAttribute('download') || a.dataset.native !== undefined) return;
    const url = new URL(a.href, location.href);
    const inner = stripBase(url.pathname);
    if (url.origin !== location.origin) {
      if (/^https?:$/.test(url.protocol)) {
        e.preventDefault();
        window.open(url.href, '_blank', 'noopener');
      }
      return;
    }
    if (inner.startsWith('/api/') || inner.startsWith('/embed/')) return;
    e.preventDefault();
    if (url.pathname === location.pathname && url.search === location.search) {
      if (url.hash) location.hash = url.hash;
      return;
    }
    navigate(inner + url.search + url.hash);
  });
  window.addEventListener('popstate', () => activate(true));
  activate(true);
}
