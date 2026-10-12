import { h } from './dom';
import { icon } from './icons';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
let locks = 0;

function overlayRoot(): HTMLElement {
  return document.getElementById('fr-overlay-root') ?? document.body;
}

function lockScroll(): () => void {
  locks += 1;
  document.documentElement.setAttribute('data-scroll-locked', '');
  return () => {
    locks = Math.max(0, locks - 1);
    if (locks === 0) document.documentElement.removeAttribute('data-scroll-locked');
  };
}

export interface DialogAction {
  label: string;
  primary?: boolean;
  danger?: boolean;
  onClick?: (close: () => void) => void | boolean | Promise<void | boolean>;
}

export interface DialogHandle {
  el: HTMLElement;
  body: HTMLElement;
  close: () => void;
}

export function openDialog(opts: { title: string; body: HTMLElement; actions?: DialogAction[]; wide?: boolean; onClose?: () => void; label?: string }): DialogHandle {
  const previous = document.activeElement as HTMLElement | null;
  const unlock = lockScroll();
  const scrim = h('div', { class: 'scrim' });
  const body = h('div', { class: 'dialog-body' }, opts.body);
  const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close' }, icon('close'));
  const footer = h('div', { class: 'dialog-foot' });
  const panel = h('div', { class: `dialog${opts.wide ? ' dialog-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.label ?? opts.title },
    h('div', { class: 'dialog-head' }, h('h2', { class: 'dialog-title', text: opts.title }), closeBtn),
    body,
    opts.actions && opts.actions.length ? footer : null);
  const wrap = h('div', { class: 'dialog-wrap' }, scrim, panel);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    wrap.remove();
    unlock();
    opts.onClose?.();
    previous?.focus?.();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  for (const action of opts.actions ?? []) {
    const btn = h('button', { class: `btn${action.primary ? ' btn-primary' : ''}${action.danger ? ' btn-danger' : ''}`, type: 'button', text: action.label });
    btn.addEventListener('click', async () => {
      if (!action.onClick) {
        close();
        return;
      }
      btn.disabled = true;
      try {
        const keep = await action.onClick(close);
        if (keep !== true) close();
      } finally {
        btn.disabled = false;
      }
    });
    footer.appendChild(btn);
  }
  closeBtn.addEventListener('click', close);
  scrim.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  overlayRoot().appendChild(wrap);
  const first = panel.querySelector<HTMLElement>('input, textarea, select') ?? panel.querySelector<HTMLElement>(FOCUSABLE);
  first?.focus();
  return { el: panel, body, close };
}

export function confirmDialog(title: string, message: string, confirmLabel = 'Confirm', danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    openDialog({
      title,
      body: h('p', { class: 'dialog-text', text: message }),
      actions: [
        { label: 'Cancel' },
        { label: confirmLabel, primary: !danger, danger, onClick: () => { answered = true; resolve(true); } },
      ],
      onClose: () => {
        if (!answered) resolve(false);
      },
    });
  });
}

export interface PopoverHandle {
  close: () => void;
  el: HTMLElement;
}

export function openPopover(anchor: HTMLElement, content: HTMLElement, opts: { align?: 'start' | 'end'; width?: string; onClose?: () => void } = {}): PopoverHandle {
  const pop = h('div', { class: 'popover', role: 'dialog' }, content);
  if (opts.width) pop.style.inlineSize = opts.width;
  const rect = anchor.getBoundingClientRect();
  pop.style.insetBlockStart = `${Math.round(rect.bottom + 6)}px`;
  if (opts.align === 'start') pop.style.insetInlineStart = `${Math.round(rect.left)}px`;
  else pop.style.insetInlineEnd = `${Math.round(window.innerWidth - rect.right)}px`;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    anchor.setAttribute('aria-expanded', 'false');
    pop.remove();
    opts.onClose?.();
  };
  const onDown = (e: PointerEvent) => {
    const t = e.target as Node;
    if (!pop.contains(t) && !anchor.contains(t)) close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      close();
      anchor.focus();
    }
  };
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('keydown', onKey, true);
  anchor.setAttribute('aria-expanded', 'true');
  overlayRoot().appendChild(pop);
  return { close, el: pop };
}

export function toast(message: string, tone: 'info' | 'ok' | 'fault' = 'info', action?: { label: string; onClick: () => void }): void {
  const root = document.getElementById('fr-toast-root') ?? document.body;
  const item = h('div', { class: 'toast', 'data-tone': tone, role: tone === 'fault' ? 'alert' : 'status' },
    h('span', { class: 'toast-text', text: message }));
  if (action) {
    const btn = h('button', { class: 'link-btn', type: 'button', text: action.label });
    btn.addEventListener('click', () => {
      action.onClick();
      item.remove();
    });
    item.appendChild(btn);
  }
  root.appendChild(item);
  window.setTimeout(() => item.remove(), tone === 'fault' ? 7000 : 4200);
}
