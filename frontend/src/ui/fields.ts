import { h } from './dom';
import { formApps, products } from '../engine/catalog';

let uid = 0;

export function field(label: string, control: HTMLElement, hint = ''): HTMLElement {
  const id = control.id || `fb-f${++uid}`;
  control.id = id;
  return h('div', { class: 'field' }, h('label', { class: 'field-label', for: id, text: label }), control, hint ? h('p', { class: 'field-hint', text: hint }) : null);
}

export function textInput(opts: { value?: string; placeholder?: string; maxLength?: number; required?: boolean; type?: string; name?: string } = {}): HTMLInputElement {
  return h('input', {
    class: 'input',
    type: opts.type ?? 'text',
    value: opts.value ?? '',
    placeholder: opts.placeholder ?? '',
    maxlength: opts.maxLength ? String(opts.maxLength) : undefined,
    required: opts.required ?? false,
    name: opts.name,
    autocomplete: 'off',
  });
}

export function textArea(opts: { value?: string; placeholder?: string; rows?: number; maxLength?: number; name?: string } = {}): HTMLTextAreaElement {
  const el = h('textarea', { class: 'input textarea', rows: String(opts.rows ?? 5), placeholder: opts.placeholder ?? '', maxlength: opts.maxLength ? String(opts.maxLength) : undefined, name: opts.name });
  el.value = opts.value ?? '';
  return el;
}

export function select(options: { value: string; label: string }[], value = '', name?: string): HTMLSelectElement {
  const el = h('select', { class: 'input select', name });
  for (const o of options) el.appendChild(h('option', { value: o.value, text: o.label, selected: o.value === value }));
  return el;
}

export function productSelect(value = '', opts: { allowSite?: boolean; placeholder?: string } = {}): HTMLSelectElement {
  const el = select([{ value: '', label: opts.placeholder ?? 'Choose an app' }], value);
  if (opts.allowSite) {
    el.appendChild(h('option', { value: 'site:formbench', text: 'FormBench (this site)' }));
    el.appendChild(h('option', { value: 'site:formai.dev', text: 'formai.dev' }));
  }
  void products().then((list) => {
    const group = h('optgroup', { label: 'Form apps' });
    for (const p of formApps(list)) group.appendChild(h('option', { value: p.id, text: p.name, selected: p.id === value }));
    el.appendChild(group);
    if (value) el.value = value;
  });
  return el;
}

export function segmented<T extends string>(options: { value: T; label: string }[], value: T, onChange: (v: T) => void, label = 'Choose'): { el: HTMLElement; set: (v: T) => void } {
  const el = h('div', { class: 'seg', role: 'group', 'aria-label': label });
  const buttons = options.map((o) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(o.value === value), 'data-value': o.value, text: o.label });
    b.addEventListener('click', () => {
      set(o.value);
      onChange(o.value);
    });
    el.appendChild(b);
    return b;
  });
  const set = (v: T) => {
    for (const b of buttons) {
      const on = String(b.dataset.value === v);
      if (b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on);
    }
  };
  return { el, set };
}

export function checkbox(label: string, checked = false): { el: HTMLElement; input: HTMLInputElement } {
  const input = h('input', { type: 'checkbox', class: 'check', checked });
  return { el: h('label', { class: 'check-row' }, input, h('span', { text: label })), input };
}

export function detectOS(): string {
  const ua = navigator.userAgent;
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/Windows/.test(ua)) return 'Windows';
  if (/Android/.test(ua)) return 'Android';
  if (/Linux/.test(ua)) return 'Linux';
  return '';
}
