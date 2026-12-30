type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
      } else if (key === 'class') {
        el.className = String(value);
      } else if (key === 'text') {
        el.textContent = String(value);
      } else if (key === 'html') {
        el.innerHTML = String(value);
      } else if (key === 'style' && typeof value === 'object') {
        Object.assign(el.style, value);
      } else if (value === true) {
        el.setAttribute(key, '');
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  append(el, children);
  return el;
}

export function append(parent: Node, children: (Child | Child[])[]): void {
  for (const child of children) {
    if (Array.isArray(child)) append(parent, child);
    else if (child !== null && child !== undefined && child !== false) parent.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)));
  }
}

export function setText(el: Element | null | undefined, text: string | number): void {
  if (!el) return;
  const next = String(text);
  if (el.textContent !== next) el.textContent = next;
}

export function setCoded(el: Element | null | undefined, text: string): void {
  if (!el) return;
  const parts = text.split(/`([^`]+)`/);
  if (el.textContent === parts.join('')) return;
  el.replaceChildren(...parts.map((part, i) => (i % 2 ? h('code', { class: 'in-code', text: part }) : part)).filter((part) => part !== ''));
}

export function setAttr(el: Element | null | undefined, name: string, value: string | null): void {
  if (!el) return;
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

export function toggle(el: Element | null | undefined, name: string, on: boolean): void {
  if (el && el.classList.contains(name) !== on) el.classList.toggle(name, on);
}

export function show(el: HTMLElement | null | undefined, visible: boolean): void {
  if (el && el.hidden === visible) el.hidden = !visible;
}

export function $(selector: string, root: ParentNode = document): HTMLElement | null {
  return root.querySelector<HTMLElement>(selector);
}

export function $$(selector: string, root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(selector));
}

export interface KeyedOptions<T> {
  key: (item: T) => string;
  create: (item: T) => HTMLElement;
  update?: (el: HTMLElement, item: T) => void;
}

export function keyed<T>(container: HTMLElement, items: T[], opts: KeyedOptions<T>): void {
  const existing = new Map<string, HTMLElement>();
  for (const child of Array.from(container.children) as HTMLElement[]) {
    const k = child.dataset.key;
    if (k !== undefined) existing.set(k, child);
  }
  const wanted = new Set<string>();
  let cursor: Element | null = container.firstElementChild;
  for (const item of items) {
    const k = opts.key(item);
    wanted.add(k);
    let el = existing.get(k);
    if (el) {
      opts.update?.(el, item);
    } else {
      el = opts.create(item);
      el.dataset.key = k;
    }
    if (el !== cursor) container.insertBefore(el, cursor);
    else cursor = cursor.nextElementSibling;
  }
  for (const [k, el] of existing) if (!wanted.has(k)) el.remove();
}

export function delayedIndicator(showFn: () => void, hideFn: () => void, delay = 300, minVisible = 250): () => void {
  let shownAt = 0;
  const timer = window.setTimeout(() => {
    shownAt = performance.now();
    showFn();
  }, delay);
  return () => {
    if (shownAt === 0) {
      window.clearTimeout(timer);
      return;
    }
    const remaining = Math.max(0, minVisible - (performance.now() - shownAt));
    window.setTimeout(hideFn, remaining);
  };
}

export function busy<T>(button: HTMLButtonElement, work: () => Promise<T>): Promise<T> {
  button.disabled = true;
  const done = delayedIndicator(() => button.setAttribute('aria-busy', 'true'), () => button.removeAttribute('aria-busy'));
  return work().finally(() => {
    done();
    button.disabled = false;
  });
}

export function onEsc(fn: () => void): () => void {
  const handler = (e: KeyboardEvent) => {
    if (e.key === 'Escape') fn();
  };
  document.addEventListener('keydown', handler);
  return () => document.removeEventListener('keydown', handler);
}
