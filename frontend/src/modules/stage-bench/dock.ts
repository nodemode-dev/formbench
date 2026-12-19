import { h, setAttr, setText, toggle } from '../../ui/dom';
import { icon } from '../../ui/icons';

export interface DockOptions {
  node: HTMLElement;
  host: HTMLElement;
  widthVar: string;
  storeKey: string;
  label: string;
  min: number;
  max: number;
}

export interface Dock {
  readonly isOpen: boolean;
  setOpen(open: boolean): void;
  toggle(): void;
  onChange(fn: (open: boolean) => void): void;
  closeButton: HTMLButtonElement;
  tabCount: HTMLElement;
}

interface Saved {
  open: boolean;
  width: number;
}

function load(key: string): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Saved> | null;
    return { open: raw?.open !== false, width: typeof raw?.width === 'number' && Number.isFinite(raw.width) ? raw.width : 0 };
  } catch {
    return { open: true, width: 0 };
  }
}

export function makeDock(o: DockOptions): Dock {
  const saved = load(o.storeKey);
  let open = saved.open;
  const fit = (w: number): number => Math.round(Math.max(o.min, Math.min(o.max, w)));
  let width = saved.width ? fit(saved.width) : 0;
  const watchers: ((open: boolean) => void)[] = [];

  const grip = h('div', { class: 'fb-dock-grip', role: 'separator', 'aria-orientation': 'vertical', tabindex: '0' });
  const tabCount = h('span', { class: 'fb-dock-tab-count' });
  const tab = h('button', { class: 'fb-dock-tab', type: 'button' }, icon('test', 's'), h('span', { class: 'fb-dock-tab-label', text: o.label }), tabCount);
  const closeButton = h('button', { class: 'icon-btn fb-dock-close', type: 'button' }, icon('chevron-right', 's'));
  o.node.classList.add('fb-dock');
  o.node.prepend(tab, grip);

  const persist = (): void => {
    try {
      localStorage.setItem(o.storeKey, JSON.stringify({ open, width }));
    } catch {
      return;
    }
  };

  const apply = (): void => {
    toggle(o.node, 'is-closed', !open);
    setAttr(o.node, 'data-dock', open ? 'open' : 'closed');
    setAttr(o.host, 'data-dock', open ? 'open' : 'closed');
    const want = open && width ? `${width}px` : '';
    if (o.host.style.getPropertyValue(o.widthVar) !== want) {
      if (want) o.host.style.setProperty(o.widthVar, want);
      else o.host.style.removeProperty(o.widthVar);
    }
    setAttr(tab, 'aria-expanded', String(open));
    setAttr(closeButton, 'aria-expanded', String(open));
  };

  const words = (): void => {
    const hide = `Hide ${o.label}`;
    const reveal = `Show ${o.label}`;
    setAttr(closeButton, 'aria-label', hide);
    setAttr(closeButton, 'title', hide);
    setAttr(tab, 'aria-label', reveal);
    setAttr(tab, 'title', reveal);
    setAttr(grip, 'aria-label', `Resize ${o.label}. Double-click for the usual width`);
    setAttr(grip, 'title', `Drag to resize ${o.label}. Double-click for the usual width`);
  };

  const setOpen = (next: boolean): void => {
    if (next === open) return;
    open = next;
    apply();
    persist();
    if (!open && o.node.contains(document.activeElement)) tab.focus({ preventScroll: true });
    for (const fn of watchers) fn(open);
  };

  const measured = (): number => o.node.getBoundingClientRect().width;

  grip.addEventListener('pointerdown', (e) => {
    if (!open || e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = width || measured();
    const root = document.documentElement;
    root.setAttribute('data-dock-drag', '');
    grip.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent): void => {
      width = fit(w0 - (ev.clientX - x0));
      apply();
    };
    const end = (ev: PointerEvent): void => {
      if (grip.hasPointerCapture(ev.pointerId)) grip.releasePointerCapture(ev.pointerId);
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      root.removeAttribute('data-dock-drag');
      persist();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  });
  grip.addEventListener('dblclick', () => {
    width = 0;
    apply();
    persist();
  });
  grip.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.shiftKey ? 48 : 12;
    width = fit((width || measured()) + (e.key === 'ArrowLeft' ? step : -step));
    apply();
    persist();
  });
  tab.addEventListener('click', () => setOpen(true));
  closeButton.addEventListener('click', () => setOpen(false));

  words();
  apply();
  setText(tabCount, '');

  return {
    get isOpen() {
      return open;
    },
    setOpen,
    toggle: () => setOpen(!open),
    onChange: (fn) => {
      watchers.push(fn);
    },
    closeButton,
    tabCount,
  };
}
