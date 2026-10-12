export const BASE = import.meta.env.BASE_URL.replace(/\/+$/, '');

export function withBase(path: string): string {
  if (!BASE || !path.startsWith('/') || path.startsWith('//') || path === BASE || path.startsWith(`${BASE}/`)) return path;
  return BASE + path;
}

export function stripBase(pathname: string): string {
  if (BASE && (pathname === BASE || pathname.startsWith(`${BASE}/`))) return pathname.slice(BASE.length) || '/';
  return pathname;
}

function fixNode(el: Element): void {
  for (const attr of ['href', 'src', 'action']) {
    const value = el.getAttribute(attr);
    if (value && value.startsWith('/') && !value.startsWith('//')) {
      const next = withBase(value);
      if (next !== value) el.setAttribute(attr, next);
    }
  }
}

function fixTree(root: ParentNode): void {
  if (root instanceof Element && root.matches('a, img, iframe, form, source, video')) fixNode(root);
  root.querySelectorAll('a[href^="/"], img[src^="/"], iframe[src^="/"], form[action^="/"], source[src^="/"], video[src^="/"]').forEach(fixNode);
}

export function installBase(): void {
  if (!BASE) return;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string' && input.startsWith('/') && !input.startsWith('//')) input = withBase(input);
    return original(input, init);
  };
  fixTree(document);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes' && r.target instanceof Element) fixNode(r.target);
      r.addedNodes.forEach((n) => {
        if (n instanceof Element) fixTree(n);
      });
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['href', 'src', 'action'] });
}
