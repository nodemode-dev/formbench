import { h, setAttr } from '../../ui/dom';
import { command, runCommand } from './commands';
import { comboOf, keysLabel, menusFor, mnemonic, normal, type Entry, type Kind, type MenuDef } from './model';

interface Built {
  def: MenuDef;
  key: string;
  button: HTMLButtonElement;
  list: HTMLElement;
  items: { entry: Entry; el: HTMLButtonElement; key: string }[];
}

function labelNodes(label: string): (Node | string)[] {
  const at = label.indexOf('&');
  if (at < 0) return [label];
  return [label.slice(0, at), h('span', { class: 'fb-mb-mn', text: label.charAt(at + 1) }), label.slice(at + 2)];
}

function overlayRoot(): HTMLElement {
  return document.getElementById('fb-overlay-root') ?? document.body;
}

export function mountMenubar(host: HTMLElement, kind: Kind): void {
  const root = document.documentElement;
  const bar = h('div', { class: 'fb-mb', role: 'menubar', 'aria-label': 'FormBench', 'aria-orientation': 'horizontal' });
  const layer = h('div', { class: 'fb-mb-layer', 'data-kind': kind });
  const built: Built[] = menusFor(kind).map((def, n) => {
    const id = `fb-mb-${n}`;
    const button = h('button', { class: 'fb-mb-top', type: 'button', id, role: 'menuitem', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': `${id}-menu`, tabindex: n === 0 ? '0' : '-1' }, ...labelNodes(def.label));
    const list = h('div', { class: 'fb-mb-menu', id: `${id}-menu`, role: 'menu', 'aria-labelledby': id, hidden: true });
    const items: Built['items'] = [];
    for (const line of def.items) {
      if (line === '-') {
        list.appendChild(h('div', { class: 'fb-mb-sep', role: 'separator' }));
        continue;
      }
      const el = h('button', { class: 'fb-mb-item', type: 'button', role: 'menuitem', tabindex: '-1', 'data-command': line.id },
        h('span', { class: 'fb-mb-label' }, ...labelNodes(line.label)),
        h('span', { class: 'fb-mb-keys', text: line.keys ? keysLabel(line.keys, kind) : '' }));
      if (line.keys) el.setAttribute('aria-keyshortcuts', keysLabel(line.keys, 'windows').replace('Ctrl', 'Control'));
      items.push({ entry: line, el, key: mnemonic(line.label) });
      list.appendChild(el);
    }
    bar.appendChild(button);
    layer.appendChild(list);
    return { def, key: mnemonic(def.label), button, list, items };
  });
  host.setAttribute('data-kind', kind);
  host.replaceChildren(bar);
  overlayRoot().appendChild(layer);

  let open: Built | null = null;
  let current = 0;
  let back: HTMLElement | null = null;
  let altArmed = false;

  const marks = (on: boolean) => {
    setAttr(bar, 'data-mnemonics', on ? '' : null);
    setAttr(layer, 'data-mnemonics', on ? '' : null);
  };
  const inBar = () => bar.contains(document.activeElement) || layer.contains(document.activeElement);
  const rove = (n: number) => {
    current = (n + built.length) % built.length;
    built.forEach((b, i) => setAttr(b.button, 'tabindex', i === current ? '0' : '-1'));
  };
  const usable = (b: Built) => b.items.filter((i) => !i.el.disabled);
  const place = (b: Built) => {
    const at = b.button.getBoundingClientRect();
    const edge = host.getBoundingClientRect().bottom;
    const width = b.list.offsetWidth;
    const left = Math.max(0, Math.min(at.left, window.innerWidth - width - 4));
    b.list.style.left = `${Math.round(left)}px`;
    b.list.style.top = `${Math.round(edge)}px`;
  };
  const refresh = (b: Built) => {
    for (const i of b.items) {
      const c = command(i.entry.id);
      const off = !c || (c.enabled ? !c.enabled() : false);
      if (i.el.disabled !== off) i.el.disabled = off;
      setAttr(i.el, 'aria-disabled', off ? 'true' : null);
    }
  };
  const close = () => {
    if (!open) return;
    open.list.hidden = true;
    setAttr(open.button, 'aria-expanded', 'false');
    open = null;
  };
  const leave = () => {
    close();
    marks(false);
    const to = back;
    back = null;
    if (to?.isConnected) to.focus();
    else if (inBar()) (document.activeElement as HTMLElement | null)?.blur();
  };
  const enter = () => {
    if (!inBar()) back = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  };
  const focusTop = (n: number) => {
    enter();
    rove(n);
    built[current].button.focus();
  };
  const show = (b: Built, focus: 'first' | 'last' | 'none') => {
    enter();
    if (open !== b) {
      close();
      refresh(b);
      b.list.hidden = false;
      place(b);
      setAttr(b.button, 'aria-expanded', 'true');
      open = b;
      rove(built.indexOf(b));
    }
    const list = usable(b);
    if (focus === 'first') list[0]?.el.focus();
    else if (focus === 'last') list[list.length - 1]?.el.focus();
    else b.button.focus();
  };
  const activate = (id: string) => {
    leave();
    runCommand(id);
  };

  built.forEach((b, n) => {
    b.button.addEventListener('click', () => {
      if (open === b) {
        close();
        b.button.focus();
      } else show(b, 'none');
    });
    b.button.addEventListener('pointerenter', () => {
      if (open && open !== b) show(b, 'none');
    });
    b.button.addEventListener('keydown', (e) => {
      const go = (to: number) => {
        e.preventDefault();
        if (open) show(built[(to + built.length) % built.length], 'first');
        else focusTop(to);
      };
      switch (e.key) {
        case 'ArrowRight': go(n + 1); break;
        case 'ArrowLeft': go(n - 1); break;
        case 'Home': go(0); break;
        case 'End': go(built.length - 1); break;
        case 'ArrowDown': case 'Enter': case ' ': e.preventDefault(); show(b, 'first'); break;
        case 'ArrowUp': e.preventDefault(); show(b, 'last'); break;
        case 'Escape': e.preventDefault(); leave(); break;
        case 'Tab': close(); marks(false); back = null; break;
        default: {
          const hit = !e.ctrlKey && !e.metaKey && e.key.length === 1 ? built.find((x) => x.key === e.key.toLowerCase()) : undefined;
          if (hit) {
            e.preventDefault();
            show(hit, 'first');
          }
        }
      }
    });
    b.list.addEventListener('click', (e) => {
      const el = (e.target as Element).closest<HTMLButtonElement>('.fb-mb-item');
      if (el && !el.disabled && el.dataset.command) activate(el.dataset.command);
    });
    b.list.addEventListener('pointermove', (e) => {
      const el = (e.target as Element).closest<HTMLButtonElement>('.fb-mb-item');
      if (el && !el.disabled && document.activeElement !== el) el.focus({ preventScroll: true });
    });
    b.list.addEventListener('keydown', (e) => {
      const list = usable(b);
      const at = list.findIndex((i) => i.el === document.activeElement);
      const step = (to: number) => {
        e.preventDefault();
        list[(to + list.length) % list.length]?.el.focus();
      };
      switch (e.key) {
        case 'ArrowDown': step(at + 1); break;
        case 'ArrowUp': step(at < 0 ? list.length - 1 : at - 1); break;
        case 'Home': step(0); break;
        case 'End': step(list.length - 1); break;
        case 'ArrowRight': e.preventDefault(); show(built[(n + 1) % built.length], 'first'); break;
        case 'ArrowLeft': e.preventDefault(); show(built[(n - 1 + built.length) % built.length], 'first'); break;
        case 'Escape': e.preventDefault(); e.stopPropagation(); close(); b.button.focus(); break;
        case 'Tab': e.preventDefault(); leave(); break;
        case 'Enter': case ' ': {
          e.preventDefault();
          const id = list[at]?.entry.id;
          if (id) activate(id);
          break;
        }
        default: {
          if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
          const hit = list.find((i) => i.key === e.key.toLowerCase());
          if (hit) {
            e.preventDefault();
            activate(hit.entry.id);
          }
        }
      }
    });
  });

  const accelerators = new Map<string, string>();
  for (const b of built) {
    for (const i of b.items) {
      const c = command(i.entry.id);
      if (i.entry.keys && !c?.editing && !c?.keyElsewhere && !accelerators.has(normal(i.entry.keys))) accelerators.set(normal(i.entry.keys), i.entry.id);
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Alt') {
      altArmed = !e.repeat && !e.ctrlKey && !e.metaKey && !e.shiftKey;
      if (altArmed) marks(true);
      return;
    }
    altArmed = false;
    if (e.defaultPrevented || e.isComposing) return;
    if (e.key === 'F10' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      marks(true);
      if (inBar()) leave();
      else if (kind === 'linux') show(built[0], 'first');
      else focusTop(0);
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && /^Key[A-Z]$/.test(e.code)) {
      const hit = built.find((b) => b.key === e.code.slice(3).toLowerCase());
      if (hit) {
        e.preventDefault();
        marks(true);
        show(hit, 'first');
      }
      return;
    }
    const id = accelerators.get(comboOf(e));
    if (id && runCommand(id)) {
      e.preventDefault();
      if (open) leave();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Alt') return;
    const armed = altArmed;
    altArmed = false;
    if (!armed) {
      if (!inBar()) marks(false);
      return;
    }
    e.preventDefault();
    if (inBar()) leave();
    else focusTop(0);
  });
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as Node;
    if (open && !bar.contains(t) && !layer.contains(t)) close();
    if (!inBar() && !layer.contains(t)) marks(false);
  });
  bar.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (!to || (!bar.contains(to) && !layer.contains(to))) {
      if (!open) marks(false);
    }
  });
  layer.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (to && !bar.contains(to) && !layer.contains(to)) {
      close();
      marks(false);
    }
  });
  window.addEventListener('resize', () => close());
  window.addEventListener('blur', () => {
    altArmed = false;
    close();
    marks(false);
  });
  root.setAttribute('data-menubar', kind);
}
