(() => {
  'use strict';
  const OWN_BRIDGE = document.currentScript?.dataset.bridge !== undefined;
  document.currentScript?.remove();
  if (window.parent === window || window.parent !== window.top) return;
  for (const name of ['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker']) delete window[name];

  const STORE = 'formbench.guide';
  const NONCE = /^[0-9a-f]{32}$/i;
  const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost):\d{1,5}$/;
  const TAURI = new Set(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost']);
  const GAP = 12;
  const EDGE = 8;
  const PAD = 4;
  let FIND_WAIT = 2500;
  let MENU_WAIT = 1500;
  const OPEN_WAIT = 1200;
  const LOST_AFTER = 700;
  const LOOK_EVERY = 250;
  const FOLD_AFTER = 700;
  const FOLD_WAIT = 600;
  const SAME_WAIT = 10000;
  const AGAIN_AFTER = 1500;
  const QUESTION_MAX = 14;
  const HOME = /(^|\s)([a-z]+--?)?((home|welcome)([-_]+(page|host|mount|view|screen|layer|root))?|start[-_]?(page|view|screen))(\s|$)|(^|\s)(ui-)?start(\s|$)/i;
  const MORE = /^(show )?(more|overflow)( (menus?|items?|tools?|commands?|controls?|options|actions|buttons|tabs|panels))?$/;
  const PRESSABLE = 'button, a[href], summary, label, input, select, [role="button"], [role="tab"], [role="link"], [role="option"], [role="treeitem"], [role="switch"], [role="radio"], [role="checkbox"], [role^="menuitem"], [data-cmd], [data-command], [data-act], [data-action]';
  const DIALOGS = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
  const MENUS = '[role="menu"], [role="listbox"], [popover], [class*="menu"], [class*="dropdown"]';
  const COMMANDS = ['data-cmd', 'data-command', 'data-act', 'data-action'];
  const FIELDS = 'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="image"]):not([type="file"]), textarea, select, [contenteditable=""], [contenteditable="true"]';
  const ROLES = {
    button: 'button, input[type="button"], input[type="submit"], input[type="reset"], summary',
    link: 'a[href]',
    textbox: 'input:not([type]), input[type="text"], input[type="email"], input[type="url"], input[type="tel"], input[type="password"], textarea, [contenteditable="true"], [contenteditable=""]',
    searchbox: 'input[type="search"]',
    spinbutton: 'input[type="number"]',
    slider: 'input[type="range"]',
    checkbox: 'input[type="checkbox"]',
    radio: 'input[type="radio"]',
    combobox: 'select, input[list]',
    option: 'option',
    heading: 'h1, h2, h3, h4, h5, h6',
    dialog: 'dialog',
    img: 'img, svg[aria-label]',
    list: 'ul, ol',
    listitem: 'li',
    table: 'table',
    row: 'tr',
    cell: 'td',
    columnheader: 'th',
    navigation: 'nav',
    main: 'main',
    banner: 'header',
    contentinfo: 'footer',
    complementary: 'aside',
    region: 'section[aria-label], section[aria-labelledby]',
    form: 'form',
    group: 'fieldset',
    progressbar: 'progress',
    menubar: 'nav[class*="menubar"]',
    tab: '',
    tabpanel: '',
    menuitem: '',
    menu: '',
    switch: '',
    tree: '',
    treeitem: '',
    grid: '',
    gridcell: '',
    toolbar: '',
    status: 'output',
  };

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
  const quote = (value) => CSS.escape(String(value));
  const norm = (value) => String(value ?? '').replace(/\s+/g, ' ').trim().replace(/(\u2026|\.{3})$/, '').trim().toLowerCase();

  let nonce = '';
  let origin = '';
  let step = null;
  let turn = 0;
  let host = null;
  let ui = null;
  let frame = 0;
  let parked = null;
  let lastDone = 0;

  function take() {
    const parts = [...location.hash.replace(/^#/, '').split('&'), window.name];
    const mine = parts.find((p) => p.startsWith('formbench='));
    if (window.name.startsWith('formbench=')) window.name = '';
    if (!OWN_BRIDGE) tidy();
    if (!mine) return false;
    const value = mine.slice('formbench='.length);
    if (!NONCE.test(value)) return false;
    nonce = value;
    origin = '';
    try { sessionStorage.setItem(STORE, value); } catch { return true; }
    return true;
  }

  function tidy() {
    const parts = location.hash.replace(/^#/, '').split('&');
    if (!parts.some((p) => p.startsWith('formbench='))) return;
    const rest = parts.filter((p) => !p.startsWith('formbench='));
    history.replaceState(history.state, '', location.pathname + location.search + (rest.length ? `#${rest.join('&')}` : ''));
  }

  if (!take()) {
    try { nonce = sessionStorage.getItem(STORE) ?? ''; } catch { nonce = ''; }
    if (!NONCE.test(nonce)) nonce = '';
  }
  window.addEventListener('hashchange', () => { if (take()) { clear(); setTimeout(tidy, 0); } });
  if (document.readyState === 'complete') tidy();
  else window.addEventListener('load', () => setTimeout(tidy, 0));

  const post = (message) => { if (origin) window.parent.postMessage({ formbench: 1, ...message }, origin); };
  const tell = (event, data = {}) => post({ event, data });

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window.parent || !m || typeof m !== 'object' || m.formbench !== 1 || typeof m.method !== 'string' || !m.method.startsWith('guide.')) return;
    e.stopImmediatePropagation();
    if (!nonce || m.nonce !== nonce || typeof m.id !== 'string') return;
    if (!origin) {
      if (!LOOPBACK.test(e.origin) && !TAURI.has(e.origin)) return;
      origin = e.origin;
    } else if (e.origin !== origin) return;
    const params = m.params && typeof m.params === 'object' ? m.params : {};
    answer(m.method, params).then(
      (result) => post({ id: m.id, result }),
      (err) => post({ id: m.id, error: { code: err?.code ?? -32603, message: String(err?.message ?? err) } }),
    );
  }, true);

  const fault = (code, message) => Object.assign(new Error(message), { code });

  async function answer(method, params) {
    if (method === 'guide.hello') return { guide: 1, title: document.title };
    if (method === 'guide.clear') { clear(); return { shown: false }; }
    if (method === 'guide.seen') {
      if (step && step.do === 'act') { step.over = true; hint(); }
      return { shown: Boolean(step) };
    }
    if (method === 'guide.step') return show(params);
    throw fault(-32601, `Unknown method: ${method}`);
  }

  let shadowRoots = [];
  let shadowsAt = -1e9;
  function roots() {
    const now = performance.now();
    if (now - shadowsAt > (shadowRoots.length ? 1000 : 4000)) {
      shadowsAt = now;
      shadowRoots = [];
      const visit = (root) => {
        for (const node of root.querySelectorAll('*')) if (node.shadowRoot && node !== host) { shadowRoots.push(node.shadowRoot); visit(node.shadowRoot); }
      };
      visit(document);
    }
    return [document, ...shadowRoots];
  }

  const all = (selector) => {
    const out = [];
    for (const root of roots()) for (const node of root.querySelectorAll(selector)) if (node !== host) out.push(node);
    return out;
  };

  const box = (el) => el.getBoundingClientRect();
  function visible(el) {
    if (!el || !el.isConnected) return false;
    const r = box(el);
    if (r.width <= 0 || r.height <= 0) return false;
    if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
  }
  function clips(el) {
    const out = [];
    let fixed = getComputedStyle(el).position === 'fixed';
    for (let at = el.assignedSlot ?? el.parentElement ?? el.getRootNode().host; at && at !== document.body && at !== document.documentElement; at = at.assignedSlot ?? at.parentElement ?? at.getRootNode().host) {
      const s = getComputedStyle(at);
      if (!fixed && s.display !== 'contents' && (s.overflowX !== 'visible' || s.overflowY !== 'visible')) out.push(at);
      if (s.position === 'fixed') fixed = true;
      else if (s.transform !== 'none' || s.contain.includes('paint')) fixed = false;
    }
    return out;
  }
  function seenBox(el, by) {
    const r = box(el);
    const out = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (const at of by) {
      const c = box(at);
      out.left = Math.max(out.left, c.left);
      out.top = Math.max(out.top, c.top);
      out.right = Math.min(out.right, c.right);
      out.bottom = Math.min(out.bottom, c.bottom);
    }
    return out;
  }
  const inView = (el) => {
    const r = seenBox(el, clips(el));
    return r.right - r.left > 1 && r.bottom - r.top > 1 && r.right > 1 && r.bottom > 1 && r.left < innerWidth - 1 && r.top < innerHeight - 1;
  };
  function within(outer, el) {
    for (let at = el; at; at = at.parentNode ?? at.host) if (at === outer) return true;
    return false;
  }
  function topAt(x, y) {
    let root = document;
    let hit = null;
    for (;;) {
      const next = root.elementsFromPoint(x, y).find((n) => n !== host);
      if (!next || next === hit) return hit ?? next ?? null;
      hit = next;
      if (!next.shadowRoot) return hit;
      root = next.shadowRoot;
    }
  }
  function covered(el) {
    const r = seenBox(el, clips(el));
    const left = Math.max(0, r.left), right = Math.min(innerWidth, r.right), top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom);
    if (right <= left || bottom <= top) return true;
    const spots = [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.15], [0.5, 0.85]];
    const passes = getComputedStyle(el).pointerEvents === 'none';
    const free = spots.map(([fx, fy]) => {
      const hit = topAt(left + (right - left) * fx, top + (bottom - top) * fy);
      return Boolean(hit && (within(el, hit) || (passes && within(hit, el))));
    });
    const large = (right - left) * (bottom - top) > innerWidth * innerHeight * 0.3;
    return !free[0] && free.filter(Boolean).length < (large ? 3 : 1);
  }
  const off = (el) => el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true';

  function words(el) {
    const out = [el.getAttribute('aria-label'), el.getAttribute('title'), el.getAttribute('alt'), el.getAttribute('placeholder')];
    const by = el.getAttribute('aria-labelledby');
    if (by) out.push(by.split(/\s+/).map((id) => el.getRootNode().getElementById?.(id)?.textContent ?? '').join(' '));
    if (el.matches('input, select, textarea')) {
      out.push(el.closest('label')?.textContent);
      if (el.id) out.push(el.getRootNode().querySelector(`label[for="${quote(el.id)}"]`)?.textContent);
      if (/^(button|submit|reset)$/.test(el.type)) out.push(el.value);
    }
    out.push(el.textContent, Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '));
    for (const child of el.children) { out.push(child.textContent); for (const leaf of child.children) out.push(leaf.textContent); }
    return out.map(norm).filter(Boolean);
  }
  const called = (el, name) => words(el).includes(norm(name));

  function seen(list) {
    const near = [];
    const far = [];
    for (const n of list) if (visible(n)) (inView(n) ? near : far).push(n);
    return [...near, ...far];
  }

  function byRole(role, name) {
    const native = ROLES[role] ?? '';
    const list = all(`[role="${quote(role)}"]${native ? `, ${native.split(', ').map((s) => `${s}:not([role])`).join(', ')}` : ''}`);
    if (name === undefined || name === '') return list;
    const exact = list.filter((n) => called(n, name));
    if (exact.length) return exact;
    const want = norm(name);
    return list.filter((n) => words(n).some((w) => w.includes(want)));
  }

  function byText(text) {
    const want = norm(text);
    const exact = [];
    const loose = [];
    for (const root of roots()) {
      const walk = document.createTreeWalker(root === document ? document.body ?? document : root, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const node = walk.currentNode;
        const parent = node.parentElement;
        if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(parent.tagName)) continue;
        const has = norm(node.data);
        if (!has) continue;
        if (has === want) exact.push(parent);
        else if (want.length > 3 && has.includes(want)) loose.push(parent);
      }
    }
    if (exact.length) return exact;
    const whole = all('button, a, label, summary, h1, h2, h3, h4, h5, h6, [role]').filter((n) => norm(n.textContent) === want);
    return whole.length ? whole.reverse() : loose;
  }

  function topItems(name) {
    const list = all('[role="menubar"] *, [class*="menubar"] *, header *, nav *').filter((n) => n.matches('button, a, [role="menuitem"], [role="button"], [role="tab"], summary, [data-menu]') && called(n, name));
    const rest = all('button, [role="menuitem"], [role="button"], summary').filter((n) => called(n, name));
    return seen([...new Set([...list, ...rest])]);
  }

  const inBar = (n) => {
    const bar = n.closest('[role="menubar"], [class*="menubar"]');
    const pop = n.parentElement?.closest('[role="menu"], [role="listbox"], [popover], [class*="dropdown"]');
    return Boolean(bar && !(pop && bar.contains(pop) && pop !== bar));
  };

  function menuItems(name, not) {
    const list = all('button, a, li, label, [role^="menuitem"], [role="option"], [data-cmd], [data-command]')
      .filter((n) => visible(n) && !not.some((x) => within(x, n)) && n.closest(MENUS) && called(n, name));
    const leaf = list.filter((n) => !list.some((x) => x !== n && n.contains(x)));
    const exact = leaf.filter((n) => n.matches('[role^="menuitem"], [role="option"]'));
    return exact.length ? exact : leaf;
  }

  function candidates(loc, strict) {
    let list = [];
    if (typeof loc.target === 'string') list = all(`[data-formext-target="${quote(loc.target)}"]`);
    else if (typeof loc.cmd === 'string') list = all(COMMANDS.map((a) => `[${a}="${quote(loc.cmd)}"]`).join(', '));
    else if (typeof loc.css === 'string') {
      try { list = all(loc.css); } catch { throw fault(-32602, `Not a valid selector: ${loc.css}`); }
    } else if (typeof loc.role === 'string') list = byRole(loc.role, loc.name);
    else if (typeof loc.text === 'string') list = byText(loc.text);
    else if (Array.isArray(loc.menu) && loc.menu.length) {
      const last = loc.menu[loc.menu.length - 1];
      list = loc.menu.length > 1 ? menuItems(last, []).filter((n) => !inBar(n)) : [];
      if (!list.length && (loc.menu.length === 1 || !strict)) list = topItems(loc.menu[0]);
      if (!list.length && !strict) list = moreButtons().filter(inBar);
    } else throw fault(-32602, 'A locator is one of target, cmd, css, role and name, text, or menu.');
    if (typeof loc.in === 'string') {
      let areas = [];
      try { areas = all(loc.in); } catch { throw fault(-32602, `Not a valid selector: ${loc.in}`); }
      list = list.filter((n) => areas.some((a) => a !== n && within(a, n)));
    }
    return list;
  }

  function resolve(loc, strict = false) {
    const list = candidates(loc, strict);
    const shown = seen(list);
    const clear = shown.find((n) => inView(n) && !covered(n));
    if (clear) return { el: clear };
    if (shown.length) return { el: shown[0], why: inView(shown[0]) ? 'covered' : 'outside' };
    return { el: null, why: list.length ? 'hidden' : 'missing' };
  }

  const shownOf = (loc) => candidates(loc, true).filter(visible).length;
  const beyond = (el) => {
    const r = box(el);
    return Math.ceil(Math.max(r.right - innerWidth, -r.left, 0)) + 16;
  };

  function front(el) {
    const r = el && visible(el) && inView(el) ? seenBox(el, clips(el)) : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const hit = topAt((Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2);
    if (el && visible(el)) {
      let over = hit && !within(hit, el) ? hit : null;
      for (let at = over; at && at !== document.body && !within(at, el); at = at.parentElement ?? at.getRootNode().host) if (visible(at) && inView(at)) over = at;
      return over;
    }
    for (let at = hit; at && at !== document.body; at = at.parentElement ?? at.getRootNode().host) {
      if (at.matches(DIALOGS)) return at;
      const b = box(at);
      if (!/^(fixed|absolute)$/.test(getComputedStyle(at).position) || b.width * b.height < innerWidth * innerHeight * 0.5) continue;
      const under = (x, y) => document.elementsFromPoint(innerWidth * x, innerHeight * y).some((n) => n !== host && n !== document.body && n !== document.documentElement && !within(at, n) && !within(n, at));
      return asks(at) && [0.5, 0.02, 0.98].some((x) => [0.5, 0.02, 0.98].some((y) => under(x, y))) ? at : null;
    }
    return null;
  }
  const homely = (at) => HOME.test(`${at.getAttribute('class') ?? ''} ${at.id}`);
  function homePage() {
    for (let at = topAt(innerWidth / 2, innerHeight / 2); at && at !== document.body; at = at.parentElement ?? at.getRootNode().host) {
      const b = box(at);
      if (homely(at) && b.width * b.height >= innerWidth * innerHeight * 0.45) return at;
    }
    return null;
  }
  const asks = (at) => {
    if (at.matches(DIALOGS) || Array.from(at.querySelectorAll(DIALOGS)).some((d) => visible(d) && inView(d))) return true;
    if (homely(at)) return false;
    const n =Array.from(at.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="radio"], [role="option"]')).filter(visible).length;
    return n > 0 && n <= QUESTION_MAX;
  };
  let touched = false;
  const asking = new WeakSet();
  function unprompted() {
    if (!touched) for (const d of dialogs()) asking.add(d);
  }
  function reason(el, why, held = null) {
    if (why !== 'covered' && why !== 'missing' && why !== 'hidden') return { why, over: null };
    const middle = front(null);
    const over = held ?? (why === 'covered' ? front(el) : middle);
    for (const at of [middle, over]) {
      if (!at || !asks(at) || (touched && !asking.has(at) && !Array.from(at.querySelectorAll(DIALOGS)).some((d) => asking.has(d)))) continue;
      asking.add(at);
      return { why: 'asked', over: at };
    }
    const page = homePage();
    if (page && !(over && box(over).width < innerWidth * 0.5)) return { why: why === 'covered' || !touched ? 'start' : 'home', over: page };
    if (!over || why !== 'covered') return { why, over: null };
    return { why: asks(over) || box(over).width < innerWidth * 0.5 ? 'covered' : 'page', over };
  }

  function say(loc) {
    if (loc.role && loc.name) return loc.name;
    if (loc.text) return `the text ${loc.text}`;
    if (loc.menu) return loc.menu.join(', ');
    return 'this part of the app';
  }
  const exact = (loc) => (loc.menu || loc.text || (loc.role && loc.name) ? '' : String(loc.target ?? loc.cmd ?? loc.css ?? loc.role ?? ''));
  const label = (el) => {
    const text = String(el?.getAttribute('aria-label') || el?.innerText || '').replace(/\s+/g, ' ').trim();
    return text && text.length <= 40 ? text : 'This control';
  };
  const cap = (text) =>text.charAt(0).toUpperCase() + text.slice(1);
  const REASONS = {
    missing: (loc) => `${cap(say(loc))} is not in the window now. It may not exist in this version.`,
    hidden: (loc) => `${cap(say(loc))} is there but not on the screen now.`,
    start: () => 'Open or start something on the app\'s start page first. The guide then goes on by itself.',
    home: () => REASONS.start(),
    asked: () => 'The app asks something first. Answer or close it, and the guide goes on by itself.',
    covered: (loc) => `Something in front covers ${say(loc)}. Close it, and the guide goes on.`,
    page: (loc) => `${cap(say(loc))} is behind the open page. Leave that page, and the guide goes on.`,
    outside: (loc) => `${cap(say(loc))} is past the window's edge and out of reach at this size.`,
    disabled: (loc, el) => `${loc.css || loc.cmd || loc.target ? label(el) : cap(say(loc))} is switched off now. It may need something open or selected first.`,
  };

  function describe(el) {
    const r = box(el);
    const role = el.getAttribute('role') ?? el.tagName.toLowerCase();
    const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    return `${role}${label ? ` "${label}"` : ''} at ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  }

  function hover(el) {
    const r = box(el);
    const at = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    const pointer = { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerover', pointer));
    el.dispatchEvent(new PointerEvent('pointerenter', { ...pointer, bubbles: false }));
    el.dispatchEvent(new MouseEvent('mouseover', at));
    el.dispatchEvent(new MouseEvent('mouseenter', { ...at, bubbles: false }));
    el.dispatchEvent(new PointerEvent('pointermove', pointer));
    el.dispatchEvent(new MouseEvent('mousemove', at));
  }

  function press(el) {
    touched = true;
    hover(el);
    const r = box(el);
    const at = { bubbles: true, cancelable: true, composed: true, view: window, detail: 1, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    const pointer = { ...at, detail: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, buttons: 1 }));
    el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }));
    if (!el.isConnected) return;
    el.dispatchEvent(new PointerEvent('pointerup', pointer));
    el.dispatchEvent(new MouseEvent('mouseup', at));
    el.dispatchEvent(new MouseEvent('click', at));
  }

  function pressable(el) {
    const at = el.closest(PRESSABLE);
    if (at && box(at).width < innerWidth * 0.9) return at;
    return getComputedStyle(el).cursor === 'pointer' ? el : null;
  }
  const isOpen = (el) => ['aria-expanded', 'aria-selected', 'aria-pressed', 'aria-checked'].some((a) => el.getAttribute(a) === 'true')
    || (!el.matches('a[href], [aria-current], nav *, [role="navigation"] *') && /(^|[\s_-])(active|open|selected)(\s|$)/.test(el.getAttribute('class') ?? ''));
  const dead = (el) => off(el) || off(el.closest(PRESSABLE) ?? el);

  const dialogs = () => all(DIALOGS).filter((n) => visible(n) && inView(n));
  function topDialog() {
    const list = dialogs();
    return list.find((n) => { const r = box(n); const hit = topAt((Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2); return hit && within(n, hit); }) ?? list[list.length - 1] ?? null;
  }

  const LEFT = new Error('Another step was asked for.');
  async function pause(ms) {
    const mine = turn;
    await sleep(ms);
    if (turn !== mine) throw LEFT;
  }
  async function until(test, wait) {
    const end = performance.now() + wait;
    for (;;) {
      const got = test();
      if (got) return got;
      if (performance.now() >= end) return null;
      await pause(50);
    }
  }

  const isTour = (d) => Array.from(d.querySelectorAll('button, [role="button"]')).some((n) => visible(n) && ['skip', 'skip tour', 'skip the tour', 'got it'].some((name) => called(n, name)));
  async function settle(before) {
    let quiet = performance.now();
    const watch = new MutationObserver(() => { quiet = performance.now(); });
    watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'style', 'open', 'aria-expanded', 'aria-selected'] });
    const start = quiet;
    const found = await until(() => {
      const fresh = dialogs().find((d) => !before.includes(d) && !isTour(d));
      if (fresh) return fresh;
      const now = performance.now();
      return now - start > 200 && now - quiet > 250 ? 'quiet' : null;
    }, OPEN_WAIT).finally(() => watch.disconnect());
    return found instanceof Element ? found : null;
  }

  async function walkMenu(path, last) {
    const from = performance.now();
    const behindHome = last && Boolean(homePage()) && !front(null);
    let more = null;
    const top = await until(() => {
      const got = topItems(path[0]);
      if (got.some(inBar)) return got;
      more = performance.now() - from > 300 ? moreButtons().find(inBar) ?? null : null;
      return more || got.length ? got : null;
    }, FIND_WAIT);
    if (!top) {
      const under = moreButtons(true).find(inBar);
      if (under && behindHome) return follow(under, ['', ...path], path.length > 1);
      return { el: under ?? null, why: under ? 'covered' : 'missing', loc: { menu: [path[0]] } };
    }
    if (more) {
      const got = await follow(more, ['', ...path], last && path.length > 1);
      if (!got.why || got.why !== 'missing' || got.at > 1) return got;
      await shut(more);
      if (!top.length) return { el: null, why: 'missing', loc: { menu: [path[0]] } };
    }
    const at = top.find((n) => !covered(n)) ?? (behindHome ? top.find(inBar) : null);
    if (!at) return { el: top[0], why: inView(top[0]) ? 'covered' : 'outside', loc: { menu: [path[0]] } };
    if (path.length === 1) {
      if (last && !isOpen(at)) press(at);
      return { el: at };
    }
    return follow(at, path, last);
  }

  async function follow(at, path, last) {
    const loc = { menu: path.filter(Boolean) };
    const trail = [at];
    const was = menuItems(path[1], trail).filter(inBar);
    const item = (name) => menuItems(name, trail).find((n) => !was.includes(n)) ?? null;
    if (!item(path[1])) {
      hover(at);
      if (!await until(() => item(path[1]), 120)) press(at);
    }
    for (let i = 1; i < path.length; i++) {
      let next = await until(() => item(path[i]), i === 1 ? MENU_WAIT : 400);
      if (!next && i > 1) {
        press(at);
        next = await until(() => item(path[i]), MENU_WAIT);
      }
      if (!next) return { el: at, why: 'missing', at: i, loc: { menu: path.slice(0, i + 1).filter(Boolean) } };
      bring(next, 'nearest');
      at = next;
      trail.push(at);
      if (i < path.length - 1) hover(at);
    }
    if (off(at)) return { el: at, why: 'disabled', loc };
    if (last) press(at);
    else {
      shownMenu = at;
      if (covered(at)) {
        const over = front(at);
        const spot = box(at);
        await closeMenu();
        return { el: at, why: 'covered', loc, over, spot };
      }
    }
    return { el: at };
  }

  let shownMenu = null;
  async function closeMenu() {
    const at = shownMenu;
    shownMenu = null;
    for (let i = 0; at && i < 4 && visible(at); i++) {
      escape(at);
      await pause(60);
    }
  }
  function escape(at) {
    const key = { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, composed: true };
    at.dispatchEvent(new KeyboardEvent('keydown', key));
    at.dispatchEvent(new KeyboardEvent('keyup', key));
  }

  const POPUP = '[role="menu"], [role="listbox"], [role="toolbar"], [popover], [class*="pop"], [class*="menu"], [class*="dropdown"]';
  function moreButtons(under = false) {
    return all('button, [role="button"], [role="menuitem"], summary').filter((n) => {
      if (!visible(n) || off(n) || !words(n).some((w) => MORE.test(w)) || !inView(n) || covered(n) !== under) return false;
      return inBar(n) || (n.getAttribute('aria-haspopup') ?? 'false') !== 'false' || n.hasAttribute('aria-expanded');
    }).filter((n) => inBar(n) || n.closest('header, nav, footer, [role="toolbar"], [role="tablist"], [class*="bar"], [class*="ribbon"], [class*="tools"]')).slice(0, 3);
  }
  async function shut(opener) {
    const pop = all(POPUP).filter((n) => visible(n) && !within(n, opener)).pop();
    escape(pop ?? opener);
    await pause(80);
    if (opener.getAttribute('aria-expanded') === 'true') { press(opener); await pause(80); }
  }

  const opens = (n) => visible(n) && !off(n) && inView(n) && !covered(n) && n.getAttribute('aria-expanded') !== 'true' && n.getAttribute('aria-selected') !== 'true';
  function foldOf(el) {
    for (let at = el, up = 0; at && at !== document.body && up < 10; at = at.parentElement ?? at.getRootNode().host, up++) {
      if (at.id && !visible(at)) {
        const by = all(`[aria-controls~="${quote(at.id)}"]`).find(opens);
        if (by) return by;
      }
      if (at === el || !visible(at)) continue;
      const b = box(at);
      if (b.width * b.height > innerWidth * innerHeight * 0.4) return null;
      const near =Array.from(at.querySelectorAll('button, [role="button"], summary')).filter((n) => (n.getAttribute('aria-haspopup') ?? 'false') !== 'false' && opens(n));
      if (near.length) return near.length === 1 ? near[0] : null;
    }
    return null;
  }
  async function unfold(loc) {
    const before = dialogs();
    const tried = [];
    for (let i = 0; i < 3; i++) {
      const by = candidates(loc, true).filter((n) => !visible(n)).slice(0, 6).map(foldOf).find(Boolean);
      if (!by || tried.includes(by)) break;
      tried.push(by);
      press(by);
      if (await until(() => { const r = resolve(loc, true); return r.el && !r.why; }, FOLD_WAIT)) return true;
    }
    await putAway(dialogs().filter((d) => !before.includes(d)));
    for (const by of tried.reverse()) if (by.isConnected && by.getAttribute('aria-expanded') === 'true') await shut(by);
    return false;
  }
  async function tryMore(loc) {
    for (const by of moreButtons()) {
      press(by);
      if (await until(() => { const r = resolve(loc, true); return r.el && !r.why; }, FOLD_WAIT)) return true;
      await shut(by);
    }
    return false;
  }

  function bring(el, block, lift = false) {
    const fixed = [];
    for (let at = el.parentNode ?? el.host; at; at = at.parentNode ?? at.host) {
      if (at.nodeType !== 1) continue;
      const css = getComputedStyle(at);
      const x = /hidden|clip/.test(css.overflowX);
      const y = !lift && /hidden|clip/.test(css.overflowY);
      if (x || y) fixed.push([at, x ? at.scrollLeft : null, y ? at.scrollTop : null]);
    }
    el.scrollIntoView({ block, inline: 'nearest', behavior: 'instant' });
    for (const [at, x, y] of fixed) {
      if (x !== null && at.scrollLeft !== x) at.scrollLeft = x;
      if (y !== null && at.scrollTop !== y) at.scrollTop = y;
    }
  }

  function sliver(el) {
    const whole = box(el);
    const r = seenBox(el, clips(el));
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return (whole.height < innerHeight * 0.8 && h < whole.height * 0.5) || (whole.width < innerWidth * 0.8 && w < whole.width * 0.5);
  }

  function reveal(el, tries) {
    if (tries > 8 || (inView(el) && !covered(el))) return;
    const r = seenBox(el, clips(el));
    bring(el, tries > 3 ? 'center' : 'nearest', tries > 3 && Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) <= 1);
  }

  let present = [];
  let playing = '';
  async function putAway(list) {
    for (const at of list.reverse()) {
      if (!visible(at)) continue;
      escape(at);
      if (await until(() => !visible(at), 300)) continue;
      const shut = Array.from(at.querySelectorAll('button, [role="button"]')).find((n) => visible(n) && ['close', 'cancel'].some((name) => called(n, name)));
      if (shut) { press(shut); await until(() => !visible(at), 400); }
    }
  }
  function blocked(loc) {
    if (Array.isArray(loc.menu)) {
      const own = topItems(loc.menu[0]);
      return own.length ? own.every(covered) : !moreButtons().some(inBar);
    }
    const r = resolve(loc);
    return !r.el || Boolean(r.why);
  }

  const show = (p) => perform(p).catch((err) => {
    if (err === LEFT) return { shown: false, reason: err.message };
    throw err;
  });
  async function perform(p) {
    const s = p.step;
    if (!s || typeof s !== 'object' || !s.find || typeof s.find !== 'object' || !['open', 'act', 'look'].includes(s.do)) throw fault(-32602, 'guide.step takes step {do, find, say}, n, of and title.');
    turn++;
    FIND_WAIT = Math.min(Math.max(Number(p.wait) || 2500, 200), 15000);
    MENU_WAIT = Math.min(FIND_WAIT, 5000);
    const n = Number(p.n) || 1;
    stop();
    build();
    ui.wrap.style.setProperty('--k', String(Math.min(Math.max(Number(p.enlarge) || 1, 1), 1.6)));
    const loc = s.find;
    const other = !same(loc, step?.find);
    if (step && step.asked !== p) looking(p, s, n);
    const tried = step?.asked === p ? step.tried + 1 : 0;
    let held = null;
    step = null;
    if (other) await closeMenu();
    const menu = Array.isArray(loc.menu);
    const again = p.back === true;
    unprompted();
    if (n === 1 && !again) {
      const stale = dialogs().filter((d) => !present.includes(d) && !asking.has(d));
      const next = String(p.title ?? '') !== playing;
      const own = next && !menu ? resolve(loc).el : null;
      if (stale.length && (next || blocked(loc))) await putAway(stale.filter((d) => !(own && within(d, own))));
      playing = String(p.title ?? '');
      if (next) present = dialogs();
    }
    let el = null;
    let why = '';
    let whyLoc = loc;
    let opened = null;
    let name = '';
    if (menu && !again && (s.do === 'open' || !resolve(loc, true).el)) {
      const before = dialogs();
      const got = await walkMenu(loc.menu, s.do === 'open');
      el = got.el;
      why = got.why ?? '';
      whyLoc = got.loc ?? loc;
      if (got.spot) held = got;
      name = el ? describe(el) : '';
      if (s.do === 'open' && !why) opened = await settle(before);
    } else {
      let tries = 0;
      const look = (ms) => until(() => { const r = resolve(loc); if (r.el && !r.why) return r; if (r.el) reveal(r.el, ++tries); return null; }, ms);
      const soon = Math.min(FIND_WAIT, FOLD_AFTER);
      let got = await look(again ? 400 : soon);
      if (!got && !again && resolve(loc).why === 'hidden' && !front(null) && await unfold(loc)) got = resolve(loc);
      if (!got && !again) got = await look(FIND_WAIT - soon);
      if (!got && !again && !resolve(loc).el && !front(null) && await tryMore(loc)) got = resolve(loc);
      got ??= resolve(loc);
      el = got.el;
      why = got.why ?? '';
      name = el ? describe(el) : '';
      if (el && !why && sliver(el)) bring(el, 'nearest');
      if (el && !why && s.do === 'open' && !again) {
        const at = pressable(el);
        if (at && off(at)) why = 'disabled';
        else if (at && !isOpen(at)) {
          const before = dialogs();
          press(at);
          opened = await settle(before);
        }
      }
    }
    if (el && !why && s.do === 'act' && dead(el)) why = 'disabled';
    if (why === 'disabled' && s.do === 'look') why = '';
    if (again && s.do === 'open' && why) { why = ''; el = topDialog(); }
    const cause = reason(el, why, held?.over);
    const need = cause.why === 'outside' ? beyond(el) : 0;
    why = cause.why;
    const done = s.done ?? { used: true };
    step = {
      n, of: Number(p.of) || n, title: String(p.title ?? ''), say: String(s.say ?? ''), do: s.do, find: loc, done,
      el: why && why !== 'disabled' ? null : opened ?? (el && visible(el) ? el : null),
      free: s.do === 'open', asked: p, front: cause.over, spot: held?.spot ?? null, tried, stuck: Boolean(why) && (s.do === 'open' || menu) && (blocked(loc) || (menu && why === 'covered' && !cause.over && tried < 3)), lostAt: 0, lost: false, why: why ? REASONS[why](whyLoc, el) : '',
      acted: false, over: false, before: null, many: 0, actedAt: 0, used: false, lookAt: 0, shownAt: performance.now(), popups: popups(), last: n >= (Number(p.of) || n), dialog: topDialog(), brought: opened, behind: false,
    };
    step.behind = behind();
    raise();
    host.style.setProperty('display', 'block', 'important');
    fill();
    place();
    start();
    return why ? { shown: false, reason: step.why, kind: why, at: exact(whyLoc), found: name, need } : { shown: true, found: name, opened: opened ? describe(opened) : '' };
  }

  const behind = () => step.free && Boolean(step.el) && step.el !== step.brought && covered(step.el);

  function clear() {
    turn++;
    stop();
    step = null;
    if (host) host.style.setProperty('display', 'none', 'important');
  }

  const CSS_TEXT = `
    :host { --z-guide: 2147483647; }
    .g { --bg: #1b1e25; --ink: #eef0f4; --soft: #b4bac6; --line: #3b414e; --btn: #2a2f39; --acc: #8fb4ff; --on: #0d1420; --warn: #f2c063; --good: #7fd6a2;
      position: fixed; inset: 0; pointer-events: none; color: var(--ink); font: 400 13px/1.45 Inter, system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: 0; text-align: start; }
    .g[data-mode="light"] { --bg: #ffffff; --ink: #14161b; --soft: #4d5564; --line: #c5cad4; --btn: #eceef3; --acc: #2456c7; --on: #ffffff; --warn: #8a5300; --good: #12693a; }
    .ring { position: fixed; left: 0; top: 0; box-sizing: border-box; border: 2px solid var(--acc); border-radius: 7px; box-shadow: 0 0 0 1.5px var(--bg), inset 0 0 0 1px color-mix(in srgb, var(--bg) 70%, transparent), 0 0 0 5px color-mix(in srgb, var(--acc) 28%, transparent); }
    .ring[hidden] { display: none; }
    .ring.fresh { animation: fresh 900ms ease-out 1; }
    @keyframes fresh { 0% { outline: 2px solid var(--acc); outline-offset: 22px; } 100% { outline: 2px solid transparent; outline-offset: 2px; } }
    .card { position: fixed; left: 0; top: 0; box-sizing: border-box; width: min(calc(320px * var(--k, 1)), calc(100vw - 16px)); padding: calc(10px * var(--k, 1)) calc(12px * var(--k, 1)) calc(12px * var(--k, 1)); border: 1px solid var(--line); border-radius: calc(10px * var(--k, 1)); background: var(--bg); box-shadow: 0 12px 34px rgba(0, 0, 0, 0.38); pointer-events: auto; cursor: default; user-select: none; }
    .top { display: flex; align-items: center; gap: calc(8px * var(--k, 1)); min-height: calc(24px * var(--k, 1)); }
    .count { flex: 1; color: var(--soft); font-size: calc(12px * var(--k, 1)); font-variant-numeric: tabular-nums; }
    .title { margin: 2px 0 0; font-size: calc(13px * var(--k, 1)); font-weight: 600; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .say { margin: calc(6px * var(--k, 1)) 0 0; font-size: calc(14px * var(--k, 1)); }
    .note { margin: calc(6px * var(--k, 1)) 0 0; color: var(--soft); font-size: calc(12px * var(--k, 1)); min-height: 1.45em; }
    .note[data-tone="warn"] { color: var(--warn); }
    .note[data-tone="good"] { color: var(--good); }
    .nav { display: flex; gap: calc(8px * var(--k, 1)); justify-content: flex-end; margin-top: calc(10px * var(--k, 1)); }
    button { all: unset; box-sizing: border-box; min-height: calc(28px * var(--k, 1)); padding: calc(4px * var(--k, 1)) calc(12px * var(--k, 1)); border-radius: calc(7px * var(--k, 1)); background: var(--btn); color: var(--ink); font-size: calc(13px * var(--k, 1));font-weight: 550; text-align: center; cursor: pointer; }
    button:hover { background: color-mix(in srgb, var(--btn) 82%, var(--ink)); }
    button:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
    button[hidden] { display: inline-block; visibility: hidden; }
    .x { margin-inline-end: auto; }
    .go { background: var(--acc); color: var(--on); }
    .go:hover { background: color-mix(in srgb, var(--acc) 86%, var(--ink)); }
    .move { min-height: calc(24px * var(--k, 1)); padding: calc(3px * var(--k, 1)) calc(5px * var(--k, 1)); background: transparent; color: var(--soft); cursor: grab; touch-action: none; }
    .move svg { display: block; width: calc(14px * var(--k, 1)); height: calc(14px * var(--k, 1)); }
    @media (prefers-reduced-motion: reduce) { .ring.fresh { animation: none; } }
    @media (forced-colors: active) { .ring { border-color: Highlight; } .card, button { border: 1px solid CanvasText; } }
  `;

  const make = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const attr = (node, name, value) => { if (node.getAttribute(name) !== value) { if (value === null) node.removeAttribute(name); else node.setAttribute(name, value); } };

  function build() {
    if (!host) {
      host = document.createElement('formbench-guide');
      const base = { all: 'initial', position: 'fixed', inset: '0', width: '100vw', height: '100vh', 'max-width': 'none', 'max-height': 'none', margin: '0', padding: '0', border: '0', background: 'transparent', overflow: 'visible', 'pointer-events': 'none', 'z-index': '2147483647', display: 'block' };
      for (const [k, v] of Object.entries(base)) host.style.setProperty(k, v, 'important');
      const root = host.attachShadow({ mode: 'open' });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS_TEXT);
      root.adoptedStyleSheets = [sheet];
      const wrap = make('div', 'g');
      const ring = make('div', 'ring');
      ring.hidden = true;
      const card = make('section', 'card');
      card.setAttribute('role', 'group');
      card.setAttribute('aria-label', 'FormBench guide');
      const count = make('span', 'count');
      const move = make('button', 'move');
      move.type = 'button';
      move.dataset.do = 'move';
      move.setAttribute('aria-label', 'Move this card. Drag it, or use the arrow keys');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 14 14');
      svg.setAttribute('aria-hidden', 'true');
      for (const [x, y] of [[5, 3], [9, 3], [5, 7], [9, 7], [5, 11], [9, 11]]) {
        const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        for (const [k, v] of [['cx', x], ['cy', y], ['r', 1.2], ['fill', 'currentColor']]) dot.setAttribute(k, String(v));
        svg.append(dot);
      }
      move.append(svg);
      const top = make('div', 'top');
      top.append(count, move);
      const live = make('div');
      live.setAttribute('aria-live', 'polite');
      const title = make('p', 'title');
      const text = make('p', 'say');
      const note = make('p', 'note');
      live.append(title, text, note);
      const nav = make('div', 'nav');
      const button = (cls, action, label) => { const b = make('button', cls, label); b.type = 'button'; b.dataset.do = action; nav.append(b); return b; };
      const close = button('x', 'close', 'Close');
      const back = button('', 'back', 'Back');
      const next = button('go', 'next', 'Next');
      card.append(top, live, nav);
      wrap.append(ring, card);
      root.append(wrap);
      ui = { root, wrap, ring, card, count, title, text, note, close, back, next, move, at: '', cardAt: '', ringBox: '' };
      if ('popover' in host) host.popover = 'manual';
    }
  }

  function looking(p, s, n) {
    ui.ring.hidden = true;
    put(ui.count, `Step ${n} of ${Number(p.of) || n}`);
    put(ui.title, String(p.title ?? ''));
    put(ui.text, String(s.say ?? ''));
    put(ui.note, 'One moment.');
    attr(ui.note, 'data-tone', null);
  }

  function raise() {
    const modals = document.querySelectorAll(':modal');
    const home = modals.length ? modals[modals.length - 1] : document.documentElement;
    if (host.parentNode === home && (!host.popover || host.matches(':popover-open'))) return;
    if (host.parentNode !== home) home.append(host);
    if (host.popover) { try { if (!host.matches(':popover-open')) host.showPopover(); } catch { return; } }
  }

  function mode() {
    for (const el of [document.body, document.documentElement]) {
      const m = el && /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(getComputedStyle(el).backgroundColor);
      if (m && (m[4] === undefined || Number(m[4]) > 0.5)) return 0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3] > 140 ? 'light' : 'dark';
    }
    return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }

  const HINTS = { open: 'The guide opened this for you.', act: 'Your turn. The guide moves on when you have done it.', look: 'Look for this, then press Next.' };
  function fill() {
    attr(ui.wrap, 'data-mode', mode());
    put(ui.count, `Step ${step.n} of ${step.of}`);
    put(ui.title, step.title);
    put(ui.text, step.say);
    ui.back.hidden = step.n <= 1;
    put(ui.next, step.why ? 'Skip step' : step.last ? 'Done' : 'Next');
    hint();
    ui.at = '';
    ui.cardAt = '';
    ui.ringBox = '';
    ui.ring.classList.remove('fresh');
    void ui.ring.offsetWidth;
    ui.ring.classList.add('fresh');
  }
  function hint() {
    const manual = step.do === 'act' && step.done.manual;
    const text = step.why || (step.over ? 'Seen. Moving on.' : step.lost ? step.lostWhy || 'That control has gone from the screen. Bring it back, or press Next.' : manual ? 'Your turn. Press Next when you have done it.' : step.do === 'look' && step.last ? 'Look for this, then press Done and say what you saw.' : HINTS[step.do]);
    put(ui.note, text);
    attr(ui.note, 'data-tone', step.why || step.lost ? 'warn' : step.over ? 'good' : null);
  }

  const start = () => { if (!frame) frame = requestAnimationFrame(tick); };
  const stop = () => { if (frame) cancelAnimationFrame(frame); frame = 0; };

  function tick(now) {
    frame = 0;
    if (!step) return;
    if (now - step.lookAt > LOOK_EVERY) { step.lookAt = now; check(now); }
    if (step) { place(); start(); }
  }

  function check(now) {
    raise();
    unprompted();
    step.clipsOf = null;
    step.dialog = topDialog();
    step.popups = popups();
    step.behind = behind();
    const want = step.done.appears;
    if (step.do === 'act' && want && !step.over && step.acted) {
      const got = resolve(want);
      const there = got.el && !got.why ? got.el : null;
      if (there && (there !== step.before || shownOf(want) > step.many || now - step.actedAt > SAME_WAIT)) finish('appeared');
      else if (!there) step.before = null;
    }
    if (step.over) return;
    if (step.why && step.do !== 'open') {
      let now = { el: null };
      try { now = resolve(step.find, true); } catch { now = { el: null }; }
      if (now.el && !now.why && !(step.do === 'act' && dead(now.el))) {
        step.why = '';
        step.el = now.el;
        step.front = null;
        put(ui.next, step.last ? 'Done' : 'Next');
        hint();
        tell('guide.found', { n: step.n });
        return;
      }
    }
    const past = step.front && (!(visible(step.front) && inView(step.front)) || (step.spot && now - step.shownAt > AGAIN_AFTER && overlap(box(step.front), step.spot) === 0));
    if (step.why && past || step.why && step.stuck && now - step.shownAt > AGAIN_AFTER && !blocked(step.find)) {
      const { n, asked } = step;
      step.stuck = false;
      step.front = null;
      show(asked).then((r) => { if (r.shown) tell('guide.found', { n }); else if (r.kind) tell('guide.lost', { n, reason: r.reason }); }, () => undefined);
      return;
    }
    if (step.free || step.why) {
      if (step.el && !(visible(step.el) && inView(step.el))) step.el = null;
      return;
    }
    if (step.el && visible(step.el) && (step.el === step.dialog || !covered(step.el))) { found(); return; }
    let got = { el: null };
    try { got = resolve(step.find); } catch { got = { el: null }; }
    if (got.el && !got.why) { step.el = got.el; found(); return; }
    if (step.used) { step.el = null; return; }
    if (!step.lostAt) step.lostAt = now;
    if (now - step.lostAt > LOST_AFTER && !step.lost) {
      const cause = reason(got.el, got.why ?? 'missing');
      const back = cause.why === 'missing' || cause.why === 'hidden' ? ' Bring it back, or press Next.' : '';
      step.lost = true;
      step.el = null;
      step.front = cause.over;
      step.lostWhy = back ? '' : REASONS[cause.why](step.find);
      hint();
      tell('guide.lost', { n: step.n, reason: REASONS[cause.why](step.find) + back });
    }
  }
  function found() {
    step.lostAt = 0;
    if (step.lost) { step.lost = false; step.front = null; hint(); tell('guide.found', { n: step.n }); }
  }

  function finish(how) {
    if (!step || step.over || step.do !== 'act') return;
    step.over = true;
    hint();
    tell('guide.done', { n: step.n, how });
  }

  function move(node, x, y, w, h) {
    const tx = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    if (node.style.transform !== tx) node.style.transform = tx;
    if (w > 0 && node.style.width !== `${Math.round(w)}px`) node.style.width = `${Math.round(w)}px`;
    if (h > 0 && node.style.height !== `${Math.round(h)}px`) node.style.height = `${Math.round(h)}px`;
  }

  function popups() {
    return all('[role="menu"], [role="listbox"], [popover]').filter((n) => {
      if (!visible(n) || !inView(n) || !/^(fixed|absolute)$/.test(getComputedStyle(n).position)) return false;
      const b = box(n);
      return b.width * b.height < innerWidth * innerHeight * 0.4;
    }).slice(0, 4).map((n) => box(n));
  }
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

  const controlsIn = (dialog) => Array.from(dialog.querySelectorAll(`${PRESSABLE}, ${FIELDS}`)).slice(0, 400).filter((n) => visible(n) && inView(n)).map(box);

  function formOf(el) {
    const own = el.closest('form, fieldset, [role="form"], [role="group"]');
    if (own || !el.matches(FIELDS)) return own;
    for (let at = el.parentElement, up = 0; at && at !== document.body && up < 6; at = at.parentElement, up++) {
      if (Array.from(at.querySelectorAll(FIELDS)).filter(visible).length > 2) return at;
    }
    return null;
  }

  function place() {
    const vw = innerWidth, vh = innerHeight;
    const el = step.el && step.el.isConnected && !step.behind ? step.el : null;
    if (el && step.clipsOf !== el) { step.clipsOf = el; step.clips = clips(el); }
    const r = el ? seenBox(el, step.clips) : null;
    const on = r && r.right - r.left > 1 && r.bottom - r.top > 1;
    const b = on ? { left: Math.max(1, r.left - PAD), top: Math.max(1, r.top - PAD), right: Math.min(vw - 1, r.right + PAD), bottom: Math.min(vh - 1, r.bottom + PAD) } : null;
    if (b) move(ui.ring, b.left, b.top, b.right - b.left, b.bottom - b.top);
    if (ui.ring.hidden !== !b) ui.ring.hidden = !b;
    const cw = ui.card.offsetWidth || 320, ch = ui.card.offsetHeight || 150;
    const clampX = (x) => Math.min(Math.max(EDGE, x), Math.max(EDGE, vw - cw - EDGE));
    const clampY = (y) => Math.min(Math.max(EDGE, y), Math.max(EDGE, vh - ch - EDGE));
    if (parked) { move(ui.card, clampX(parked.x), clampY(parked.y), 0, 0); return; }
    const key = `${b ? [b.left, b.top, b.right, b.bottom].map(Math.round).join() : ''}|${vw}x${vh}|${ch}`;
    const dialog = step.dialog && step.dialog.isConnected ? step.dialog : null;
    const ahead = step.front && step.front.isConnected ? step.front : null;
    const wide = ahead && box(ahead).width * box(ahead).height > vw * vh * 0.8;
    const over = wide && dialog && dialog !== ahead ? null : ahead;
    const block = over ? (wide ? null : box(over)) : dialog && !(el && within(dialog, el)) ? box(dialog) : null;
    const whole = `${key}|${[...(block ? [block] : []), ...step.popups].map((q) => [q.left, q.top, q.right, q.bottom].map(Math.round).join()).join('|')}`;
    if (whole === ui.at) return;
    ui.at = whole;
    const spots = [];
    if (b) {
      const midX = clampX((b.left + b.right) / 2 - cw / 2), midY = clampY((b.top + b.bottom) / 2 - ch / 2);
      if (b.bottom + GAP + ch <= vh - EDGE) spots.push([midX, b.bottom + GAP]);
      if (b.top - GAP - ch >= EDGE) spots.push([midX, b.top - GAP - ch]);
      if (b.left - GAP - cw >= EDGE) spots.push([b.left - GAP - cw, midY]);
      if (b.right + GAP + cw <= vw - EDGE) spots.push([b.right + GAP, midY]);
    }
    const corners = [[vw - cw - EDGE, vh - ch - EDGE], [EDGE, vh - ch - EDGE], [vw - cw - EDGE, EDGE], [EDGE, EDGE]].map(([x, y]) => [clampX(x), clampY(y)]);
    const form = dialog || !el ? null : formOf(el);
    const near = over ? controlsIn(over) : dialog ? controlsIn(dialog) : form ? controlsIn(form) : [];
    const crowd = [...near, ...step.popups];
    if (near.length && (!over || wide)) corners[over ? 'push' : 'unshift']([(vw - cw) / 2, (vh - ch) / 2], [(vw - cw) / 2, vh - ch - EDGE], [EDGE, (vh - ch) / 2], [vw - cw - EDGE, (vh - ch) / 2]);
    const cost = ([x, y]) => {
      const at = { left: x, top: y, right: x + cw, bottom: y + ch };
      return crowd.reduce((sum, c) => sum + overlap(at, c), (block ? overlap(at, block) : 0) + (b && el !== dialog ? overlap(at, b) * 4 : 0));
    };
    let best = spots.find((s) => cost(s) === 0);
    if (!best) best = [...spots, ...corners].reduce((low, s) => (cost(s) < cost(low) ? s : low), spots[0] ?? corners[0]);
    move(ui.card, best[0], best[1], 0, 0);
    parkedFrom = best;
  }
  let parkedFrom = [EDGE, EDGE];

  function act(name) {
    if (!step) return;
    if (name === 'next') tell('guide.next', { n: step.n });
    else if (name === 'back') tell('guide.back', { n: step.n });
    else if (name === 'close') { const n = step.n; clear(); tell('guide.close', { n }); }
  }

  let drag = null;
  function ours(e, path) {
    e.stopImmediatePropagation();
    const button = path.find((n) => n instanceof HTMLElement && n.dataset?.do);
    const name = button?.dataset.do ?? '';
    if (e.type === 'mousedown') { e.preventDefault(); return; }
    if (e.type === 'pointerdown' && name === 'move' && e.isTrusted) {
      const r = box(ui.card);
      drag = { x: e.clientX - r.left, y: e.clientY - r.top };
      button.setPointerCapture(e.pointerId);
    } else if (e.type === 'pointermove' && drag) parked = { x: e.clientX - drag.x, y: e.clientY - drag.y };
    else if (e.type === 'pointerup' || e.type === 'pointercancel') drag = null;
    else if (e.type === 'click' && e.isTrusted && name && name !== 'move') act(name);
    else if (e.type === 'keydown' && e.isTrusted) {
      const by = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[e.key];
      if (e.key === 'Escape') { e.preventDefault(); act('close'); }
      else if (by && name === 'move') {
        e.preventDefault();
        const from = parked ?? { x: parkedFrom[0], y: parkedFrom[1] };
        parked = { x: from.x + by[0], y: from.y + by[1] };
      }
    }
  }

  let pressed = false;
  let typed = false;
  function theirs(e, path) {
    if (!step || !e.isTrusted || step.do !== 'act') return;
    if ((e.type === 'pointerdown' || e.type === 'keydown') && step.el && !step.el.isConnected) step.el = resolve(step.find).el;
    const top = Array.isArray(step.find.menu) && step.find.menu.length > 1 && step.el && inBar(step.el);
    const on = Boolean(step.el && !top && path.includes(step.el));
    if (on && (e.type === 'click' || e.type === 'drop' || (e.type === 'keydown' && /^(Enter| )$/.test(e.key)))) step.used = true;
    if (['pointerdown', 'keydown', 'drop', 'change'].includes(e.type)) {
      if (!step.acted) {
        step.acted = true;
        step.actedAt = performance.now();
        if (step.done.appears) {
          const was = resolve(step.done.appears);
          step.before = was.el && !was.why ? was.el : null;
          step.many = shownOf(step.done.appears);
        }
        tell('guide.acted', { n: step.n });
      }
      if (e.type === 'pointerdown') pressed = on;
    }
    if (e.type === 'click') {
      for (const node of path) {
        if (!(node instanceof Element)) continue;
        const own = node.getAttribute('data-cmd') ?? node.getAttribute('data-command');
        const id = own ?? COMMANDS.map((a) => node.getAttribute(a)).find((v) => v && v === step.done.command);
        if (id) { tell('command.ran', { command: id, ok: true, via: 'window', at: new Date().toISOString() }); break; }
      }
    }
    if (!step.done.used && step.done.used !== undefined) return;
    if (step.done.command || step.done.appears || step.done.manual) return;
    const field = path[0] instanceof Element && path[0].matches(FIELDS);
    if (e.type === 'input' && on) typed = true;
    if (e.type === 'change' && on) finish('used');
    else if (e.type === 'keydown' && on && (e.key === 'Enter' || (e.key === ' ' && !field))) finish('used');
    else if (e.type === 'focusout' && on && typed) { typed = false; finish('used'); }
    else if ((e.type === 'click' || e.type === 'auxclick' || e.type === 'contextmenu') && (on || pressed) && !field) { pressed = false; finish('used'); }
    else if (e.type === 'drop' && on) finish('used');
  }

  const HEARD = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'touchstart', 'touchend', 'keydown', 'keyup', 'keypress', 'focusin', 'focusout', 'input', 'change', 'drop', 'wheel'];
  const hear = (e) => {
    if (e.target !== host && e.isTrusted && (e.type === 'pointerdown' || e.type === 'keydown')) { unprompted(); touched = true; }
    if (!step || !host) return;
    if (e.target === host || drag) { ours(e, e.composedPath()); return; }
    if (e.type === 'pointermove' || e.type === 'wheel') return;
    theirs(e, e.composedPath());
  };
  for (const type of HEARD) window.addEventListener(type, hear, { capture: true, passive: type === 'wheel' || type === 'touchstart' || type === 'pointermove' });
})();
