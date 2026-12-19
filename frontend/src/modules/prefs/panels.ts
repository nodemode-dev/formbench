import { h, setAttr, setText, show } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { CATEGORIES, type Category } from './panes';
import { lessMotion, scaleFactor } from './looks';

const SVG = 'http://www.w3.org/2000/svg';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const SHEET = '(max-width: 640px)';
const EDGE = 12;
const GRIP = 72;
const TWEEN_MS = 280;
const LEAVE_MS = 140;

interface Pos { x: number; y: number }

type Listener = (byLink: boolean) => void;

let root: HTMLElement | null = null;
let nav: HTMLElement;
let pane: HTMLElement;
let cats: HTMLElement;
let paneHead: HTMLElement;
let paneTitle: HTMLElement;
let paneBlurb: HTMLElement;
let paneScroll: HTMLElement;
let wire: SVGSVGElement;
let wireGlow: SVGPathElement;
let wireLine: SVGPathElement;
let wireFlow: SVGPathElement;
let endA: SVGCircleElement;
let endB: SVGCircleElement;
let placed = false;
let current = '';
let returnFocus: HTMLElement | null = null;
let leaveTimer = 0;
const pos: { nav: Pos; pane: Pos } = { nav: { x: 0, y: 0 }, pane: { x: 0, y: 0 } };
const bodies = new Map<string, HTMLElement>();
const tabs = new Map<string, HTMLButtonElement>();
const closeListeners = new Set<Listener>();
const pickListeners = new Set<(id: string) => void>();
const wireY = { from: 0, to: 0, now: 0, start: 0, raf: 0 };
const sheet = window.matchMedia(SHEET);

function svg<K extends keyof SVGElementTagNameMap>(tag: K, cls: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  el.setAttribute('class', cls);
  return el;
}

function categoryOf(id: string | null | undefined): Category {
  return CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[0];
}

function viewport(): { w: number; h: number } {
  return { w: root?.clientWidth ?? window.innerWidth, h: root?.clientHeight ?? window.innerHeight };
}

function clamp(p: Pos, el: HTMLElement): Pos {
  const v = viewport();
  const w = el.offsetWidth;
  return {
    x: Math.min(Math.max(p.x, GRIP - w), v.w - GRIP),
    y: Math.min(Math.max(p.y, EDGE), Math.max(EDGE, v.h - GRIP)),
  };
}

function place(el: HTMLElement, p: Pos): void {
  const next = `${Math.round(p.x)}px ${Math.round(p.y)}px`;
  if (el.style.translate !== next) el.style.translate = next;
}

function layout(): void {
  const v = viewport();
  const gap = Math.round(Math.min(120, Math.max(64, v.w * 0.06)));
  const total = nav.offsetWidth + gap + pane.offsetWidth;
  const x0 = Math.max(EDGE, (v.w - total) / 2);
  const paneY = Math.max(EDGE, (v.h - pane.offsetHeight) / 2);
  pos.pane = { x: x0 + nav.offsetWidth + gap, y: paneY };
  pos.nav = { x: x0, y: Math.min(paneY + 28, Math.max(EDGE, v.h - nav.offsetHeight - EDGE)) };
  placed = true;
}

function reclamp(): void {
  pos.nav = clamp(pos.nav, nav);
  pos.pane = clamp(pos.pane, pane);
  place(nav, pos.nav);
  place(pane, pos.pane);
}

function startY(): number {
  const tab = tabs.get(current);
  if (!tab) return pos.nav.y + nav.offsetHeight / 2;
  return pos.nav.y + tab.offsetTop + tab.offsetHeight / 2;
}

function draw(): void {
  if (!root || sheet.matches) return;
  const x1 = pos.nav.x + nav.offsetWidth;
  const y1 = wireY.now;
  const x2 = pos.pane.x;
  const y2 = pos.pane.y + paneHead.offsetHeight / 2;
  const reach = Math.max(48, Math.abs(x2 - x1) * 0.5);
  const d = `M${x1.toFixed(1)} ${y1.toFixed(1)}C${(x1 + reach).toFixed(1)} ${y1.toFixed(1)} ${(x2 - reach).toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  if (wireLine.getAttribute('d') !== d) {
    wireLine.setAttribute('d', d);
    wireGlow.setAttribute('d', d);
    wireFlow.setAttribute('d', d);
  }
  endA.setAttribute('cx', x1.toFixed(1));
  endA.setAttribute('cy', y1.toFixed(1));
  endB.setAttribute('cx', x2.toFixed(1));
  endB.setAttribute('cy', y2.toFixed(1));
}

function ease(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function tweenWire(animate: boolean): void {
  const target = startY();
  window.cancelAnimationFrame(wireY.raf);
  if (!animate || lessMotion() || Math.abs(target - wireY.now) < 1) {
    wireY.now = target;
    wireY.to = target;
    draw();
    return;
  }
  wireY.from = wireY.now;
  wireY.to = target;
  wireY.start = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - wireY.start) / TWEEN_MS);
    wireY.now = wireY.from + (wireY.to - wireY.from) * ease(k);
    draw();
    if (k < 1) wireY.raf = window.requestAnimationFrame(step);
  };
  wireY.raf = window.requestAnimationFrame(step);
}

function follow(): void {
  window.cancelAnimationFrame(wireY.raf);
  wireY.now = startY();
  draw();
}

function runFlow(): void {
  if (!root || root.hidden || lessMotion()) return;
  wireFlow.classList.remove('is-run');
  void wireFlow.getBoundingClientRect();
  wireFlow.classList.add('is-run');
}

function select(id: string, focus = false): void {
  const cat = categoryOf(id);
  const changed = cat.id !== current;
  current = cat.id;
  for (const [cid, tab] of tabs) {
    const on = cid === cat.id;
    setAttr(tab, 'aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
  }
  const tab = tabs.get(cat.id);
  if (focus) tab?.focus();
  setText(paneTitle, cat.label);
  setText(paneBlurb, cat.blurb);
  setAttr(pane, 'aria-labelledby', tab?.id ?? null);
  setAttr(pane, 'data-category', cat.id);
  let body = bodies.get(cat.id);
  if (!body) {
    body = h('div', { class: 'pf-body', 'data-category': cat.id }, cat.build());
    bodies.set(cat.id, body);
    paneScroll.appendChild(body);
  }
  for (const [cid, el] of bodies) show(el, cid === cat.id);
  if (changed) {
    tweenWire(placed);
    runFlow();
    pickListeners.forEach((fn) => fn(cat.id));
  }
}

function startDrag(which: 'nav' | 'pane', e: PointerEvent): void {
  if (sheet.matches || e.button !== 0) return;
  if ((e.target as Element).closest('button, a, input, select, textarea')) return;
  const el = which === 'nav' ? nav : pane;
  const head = e.currentTarget as HTMLElement;
  const origin = { ...pos[which] };
  const sx = e.clientX;
  const sy = e.clientY;
  const z = scaleFactor();
  head.setPointerCapture(e.pointerId);
  setAttr(el, 'data-dragging', '');
  e.preventDefault();
  const move = (ev: PointerEvent) => {
    pos[which] = clamp({ x: origin.x + (ev.clientX - sx) / z, y: origin.y + (ev.clientY - sy) / z }, el);
    place(el, pos[which]);
    follow();
  };
  const end = () => {
    head.removeEventListener('pointermove', move);
    head.removeEventListener('pointerup', end);
    head.removeEventListener('pointercancel', end);
    setAttr(el, 'data-dragging', null);
  };
  head.addEventListener('pointermove', move);
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
}

function nudge(which: 'nav' | 'pane', e: KeyboardEvent): void {
  if (sheet.matches || !e.altKey) return;
  const step = e.shiftKey ? 40 : 10;
  const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
  const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
  if (!dx && !dy) return;
  e.preventDefault();
  const el = which === 'nav' ? nav : pane;
  pos[which] = clamp({ x: pos[which].x + dx, y: pos[which].y + dy }, el);
  place(el, pos[which]);
  follow();
}

function trap(e: KeyboardEvent): void {
  if (!root || e.key !== 'Tab') return;
  const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null && el.tabIndex >= 0);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const at = document.activeElement;
  if (e.shiftKey && (at === first || !root.contains(at))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (at === last || !root.contains(at))) {
    e.preventDefault();
    first.focus();
  }
}

function onTabsKey(e: KeyboardEvent): void {
  const ids = CATEGORIES.map((c) => c.id);
  const at = ids.indexOf(current);
  let next = -1;
  if (e.key === 'ArrowDown' || (sheet.matches && e.key === 'ArrowRight')) next = (at + 1) % ids.length;
  else if (e.key === 'ArrowUp' || (sheet.matches && e.key === 'ArrowLeft')) next = (at - 1 + ids.length) % ids.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = ids.length - 1;
  if (next < 0 || e.altKey) return;
  e.preventDefault();
  select(ids[next], true);
}

function build(): HTMLElement {
  wire = svg('svg', 'pf-wire');
  wire.setAttribute('aria-hidden', 'true');
  wireGlow = svg('path', 'pf-wire-glow');
  wireLine = svg('path', 'pf-wire-line');
  wireFlow = svg('path', 'pf-wire-flow');
  endA = svg('circle', 'pf-wire-end');
  endB = svg('circle', 'pf-wire-end');
  endA.setAttribute('r', '4');
  endB.setAttribute('r', '4');
  wire.append(wireGlow, wireLine, wireFlow, endA, endB);
  wireFlow.addEventListener('animationend', () => wireFlow.classList.remove('is-run'));

  cats = h('div', { class: 'pf-cats', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Preference categories' });
  for (const c of CATEGORIES) {
    const tab = h('button', { class: 'pf-cat', type: 'button', role: 'tab', id: `pf-tab-${c.id}`, 'aria-controls': 'pf-pane', 'aria-selected': 'false', tabindex: '-1', 'data-category': c.id },
      h('span', { class: 'pf-cat-icon' }, icon(c.icon, 's')),
      h('span', { class: 'pf-cat-label', text: c.label }),
      h('span', { class: 'pf-port pf-port-out', 'aria-hidden': 'true' }));
    tab.addEventListener('click', () => select(c.id));
    tabs.set(c.id, tab);
    cats.appendChild(tab);
  }
  cats.addEventListener('keydown', onTabsKey);

  const navHead = h('header', { class: 'pf-head pf-head-nav', title: 'Drag to move' },
    h('span', { class: 'pf-head-mark', 'aria-hidden': 'true' }, icon('settings', 's')),
    h('div', { class: 'pf-head-text' }, h('h2', { class: 'pf-head-title', id: 'pf-title', text: 'Preferences' }), h('span', { class: 'pf-head-sub', text: 'FormBench' })));
  nav = h('div', { class: 'pf-panel pf-nav' }, navHead, cats,
    h('p', { class: 'pf-nav-foot' }, h('kbd', { class: 'pf-kbd', text: 'Esc' }), h('span', { text: 'to close' })));

  const close = h('button', { class: 'icon-btn pf-icon-btn pf-close', type: 'button', 'aria-label': 'Close Preferences' }, icon('close', 's'));
  close.addEventListener('click', () => closePrefs());
  paneTitle = h('h2', { class: 'pf-head-title', id: 'pf-pane-title', text: '\u00a0' });
  paneBlurb = h('span', { class: 'pf-head-sub', text: '\u00a0' });
  paneHead = h('header', { class: 'pf-head pf-head-pane', title: 'Drag to move' }, h('span', { class: 'pf-port pf-port-in', 'aria-hidden': 'true' }),
    h('div', { class: 'pf-head-text' }, paneTitle, paneBlurb), close);
  paneScroll = h('div', { class: 'pf-scroll' });
  pane = h('div', { class: 'pf-panel pf-pane', role: 'tabpanel', id: 'pf-pane', tabindex: '-1' }, paneHead, paneScroll);

  navHead.addEventListener('pointerdown', (e) => startDrag('nav', e));
  paneHead.addEventListener('pointerdown', (e) => startDrag('pane', e));
  navHead.tabIndex = -1;
  nav.addEventListener('keydown', (e) => nudge('nav', e));
  paneHead.addEventListener('keydown', (e) => nudge('pane', e));

  const backdrop = h('div', { class: 'pf-backdrop' });
  backdrop.addEventListener('pointerdown', (e) => {
    if (e.button === 0) closePrefs();
  });
  const el = h('div', { class: 'pf-root', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pf-title' }, backdrop, wire, nav, pane);
  el.addEventListener('keydown', trap);
  el.addEventListener('click', (e) => {
    const a = (e.target as Element).closest('a[href]') as HTMLAnchorElement | null;
    if (a && a.target !== '_blank' && new URL(a.href, location.href).origin === location.origin) closePrefs(true);
  });
  const host = document.getElementById('fb-overlay-root') ?? document.body;
  host.prepend(el);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && isPrefsOpen()) {
      e.preventDefault();
      closePrefs();
    }
  });
  window.addEventListener('resize', () => {
    if (!root || root.hidden || sheet.matches) return;
    reclamp();
    follow();
  });
  window.addEventListener('fb:ui-scale', () => {
    if (!root || root.hidden || sheet.matches) return;
    reclamp();
    follow();
  });
  sheet.addEventListener('change', () => {
    if (!root || root.hidden) return;
    if (!sheet.matches) {
      if (!placed) layout();
      reclamp();
      follow();
    }
  });
  return el;
}

export function isPrefsOpen(): boolean {
  return !!root && !root.hidden && !root.hasAttribute('data-leaving');
}

export function currentCategory(): string {
  return current;
}

export function openPrefs(category?: string | null): void {
  root ??= build();
  window.clearTimeout(leaveTimer);
  const wasOpen = isPrefsOpen();
  if (!wasOpen && !root.contains(document.activeElement)) returnFocus = document.activeElement as HTMLElement | null;
  setAttr(root, 'data-leaving', null);
  if (root.hidden) {
    setAttr(root, 'data-entering', '');
    root.hidden = false;
  }
  if (!wasOpen) document.documentElement.setAttribute('data-prefs-open', '');
  select(category ?? (current || CATEGORIES[0].id));
  if (!sheet.matches) {
    if (!placed) layout();
    reclamp();
    follow();
  }
  if (root.hasAttribute('data-entering')) {
    const el = root;
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => setAttr(el, 'data-entering', null)));
  }
  if (!wasOpen) tabs.get(current)?.focus({ preventScroll: true });
}

export function closePrefs(byLink = false): void {
  if (!root || root.hidden || root.hasAttribute('data-leaving')) return;
  const el = root;
  document.documentElement.removeAttribute('data-prefs-open');
  window.cancelAnimationFrame(wireY.raf);
  const done = () => {
    el.hidden = true;
    setAttr(el, 'data-leaving', null);
  };
  if (lessMotion()) done();
  else {
    setAttr(el, 'data-leaving', '');
    leaveTimer = window.setTimeout(done, LEAVE_MS);
  }
  if (!byLink && returnFocus && document.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
  closeListeners.forEach((fn) => fn(byLink));
}

export function togglePrefs(category?: string | null): void {
  if (isPrefsOpen()) closePrefs();
  else openPrefs(category);
}

export function onPrefsClose(fn: Listener): () => void {
  closeListeners.add(fn);
  return () => closeListeners.delete(fn);
}

export function onCategoryPick(fn: (id: string) => void): () => void {
  pickListeners.add(fn);
  return () => pickListeners.delete(fn);
}

export function categoryIds(): string[] {
  return CATEGORIES.map((c) => c.id);
}
