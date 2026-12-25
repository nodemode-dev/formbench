import { contributed } from '../../app/registry';
import { alwaysAllowed } from '../../app/agent-consent';
import { cmd, CLIENT_HEADER, postJSON, publicConfig } from '../../engine/client';
import { atLeast, me, onMe, setMe } from '../../engine/session';
import type { Me, ReleaseStatusDTO } from '../../engine/types';
import { avatar, roleLabel } from '../../ui/badges';
import { busy, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { detectOS } from '../../ui/fields';
import { dateTime, num, shortDate } from '../../ui/format';
import { icon } from '../../ui/icons';
import { toast } from '../../ui/overlay';
import { onRelease, releaseLoaded, releaseStatus } from '../parity/store';
import { ACCENTS, APP_HUE, THEMES, applyAccent, applyTheme, currentAccent, currentTheme, followSystem, followsSystem, liveAccent, onAccent, onThemeChange, swatchOf, type ThemeDef } from './theme-api';
import { MOTION_KEY, SCALES, SCALE_KEY, readMotion, readScale, setMotion, setScale } from './looks';
import { framesFollowTheme, setFramesFollowTheme } from '../stage-bench/theme-follow';

export interface Category {
  id: string;
  label: string;
  icon: string;
  blurb: string;
  build: () => HTMLElement;
}

function row(label: string, hint: string, control: HTMLElement | null, wide = false): HTMLElement {
  return h('div', { class: `pf-row${wide ? ' pf-row-wide' : ''}` },
    h('div', { class: 'pf-row-text' }, h('span', { class: 'pf-row-label', text: label }), hint ? h('span', { class: 'pf-row-hint', text: hint }) : null),
    control);
}

function group(title: string, ...children: (HTMLElement | null)[]): HTMLElement {
  return h('section', { class: 'pf-group' }, h('h3', { class: 'pf-group-title', text: title }), ...children);
}

function toggleSwitch(label: string, on: boolean, change: (on: boolean) => void): { el: HTMLButtonElement; set: (on: boolean) => void } {
  const el = h('button', { class: 'pf-switch', type: 'button', role: 'switch', 'aria-checked': String(on), 'aria-label': label }, h('span', { class: 'pf-switch-knob' }));
  const set = (next: boolean) => setAttr(el, 'aria-checked', String(next));
  el.addEventListener('click', () => {
    const next = el.getAttribute('aria-checked') !== 'true';
    set(next);
    change(next);
  });
  return { el, set };
}

function seg<T extends string>(label: string, options: { value: T; label: string }[], value: T, change: (v: T) => void): { el: HTMLElement; set: (v: T) => void } {
  const el = h('div', { class: 'seg pf-seg', role: 'radiogroup', 'aria-label': label });
  const buttons = options.map((o) => {
    const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(o.value === value), 'aria-pressed': String(o.value === value), 'data-value': o.value, text: o.label });
    b.addEventListener('click', () => {
      set(o.value);
      change(o.value);
    });
    el.appendChild(b);
    return b;
  });
  const set = (v: T) => {
    for (const b of buttons) {
      const on = String(b.dataset.value === v);
      setAttr(b, 'aria-pressed', on);
      setAttr(b, 'aria-checked', on);
    }
  };
  return { el, set };
}

function themeTile(t: ThemeDef, pick: (id: string) => void): HTMLElement {
  const s = swatchOf(t);
  const chip = h('span', { class: 'pf-theme-chip', 'aria-hidden': 'true', style: { background: s.ground, boxShadow: `inset 0 0 0 1px ${s.edge}` } },
    h('span', { class: 'pf-theme-chip-pane', style: { background: s.pane } },
      h('span', { class: 'pf-theme-chip-line', style: { background: s.ink } }),
      h('span', { class: 'pf-theme-chip-line pf-theme-chip-short', style: { background: s.ink } })),
    h('span', { class: 'pf-theme-chip-dot' }));
  const b = h('button', { class: 'pf-theme', type: 'button', role: 'radio', 'aria-checked': 'false', 'data-theme-id': t.id, title: t.label },
    chip, h('span', { class: 'pf-theme-name', text: t.label }));
  b.addEventListener('click', () => pick(t.id));
  return b;
}

function appearance(): HTMLElement {
  const list = THEMES;
  const pick = (id: string) => {
    applyTheme(id);
    mark(id);
    system.set(false);
  };
  const dark = h('div', { class: 'pf-themes', role: 'radiogroup', 'aria-label': 'Dark themes' }, list.filter((t) => !t.light).map((t) => themeTile(t, pick)));
  const light = h('div', { class: 'pf-themes', role: 'radiogroup', 'aria-label': 'Light themes' }, list.filter((t) => t.light).map((t) => themeTile(t, pick)));
  const tiles = () => Array.from(dark.children).concat(Array.from(light.children)) as HTMLElement[];
  const mark = (id: string) => {
    for (const tile of tiles()) {
      const on = tile.dataset.themeId === id;
      setAttr(tile, 'aria-checked', String(on));
      tile.tabIndex = on ? 0 : -1;
    }
  };
  const roving = (e: KeyboardEvent) => {
    const all = tiles();
    const at = all.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = all[(at + step + all.length) % all.length];
    next.focus();
    pick(next.dataset.themeId ?? '');
  };
  dark.addEventListener('keydown', roving);
  light.addEventListener('keydown', roving);
  const system = toggleSwitch('Follow the system', followsSystem(), (on) => {
    if (on) followSystem();
    else applyTheme(currentTheme());
    mark(currentTheme());
  });
  mark(currentTheme());
  onThemeChange((id) => {
    mark(id);
    system.set(followsSystem());
  });

  const swatches = h('div', { class: 'pf-accents', role: 'radiogroup', 'aria-label': 'Accent colour' });
  const custom = h('input', { class: 'pf-accent-pick', type: 'color', 'aria-label': 'Custom accent colour', title: 'Pick any colour' });
  const reset = h('button', { class: 'btn btn-small btn-ghost', type: 'button', text: 'Reset' });
  const paintAccent = () => {
    const cur = currentAccent();
    for (const b of Array.from(swatches.querySelectorAll<HTMLElement>('.pf-accent'))) setAttr(b, 'aria-checked', String(b.dataset.accent === cur));
    const hex = liveAccent();
    if (document.activeElement !== custom && custom.value !== hex) custom.value = hex;
    setAttr(custom, 'aria-checked', String(!ACCENTS.some((a) => a.id === cur)));
    reset.disabled = hex === APP_HUE;
  };
  for (const a of ACCENTS) {
    const b = h('button', { class: 'pf-accent', type: 'button', role: 'radio', 'aria-checked': 'false', 'data-accent': a.id, 'aria-label': a.label, title: a.label });
    b.style.setProperty('--pf-accent-c', a.hex);
    b.addEventListener('click', () => {
      applyAccent(a.id);
      paintAccent();
    });
    swatches.appendChild(b);
  }
  swatches.appendChild(custom);
  custom.addEventListener('input', () => {
    applyAccent(custom.value);
    paintAccent();
  });
  reset.addEventListener('click', () => {
    applyAccent(null);
    paintAccent();
  });
  paintAccent();
  onAccent(paintAccent);
  const accentRow = h('div', { class: 'pf-row pf-row-stack' },
    h('div', { class: 'pf-row-text' }, h('span', { class: 'pf-row-label', text: 'Accent colour' }), h('span', { class: 'pf-row-hint', text: 'Highlights, focus rings, the first chart series and the wire. Light themes show it a shade deeper.' })),
    h('div', { class: 'pf-inline-end' }, swatches, reset));

  const scale = seg('Interface size', SCALES.map((v) => ({ value: String(v), label: `${v}%` })), String(readScale()), (v) => setScale(Number(v)));
  const motion = toggleSwitch('Reduce motion', readMotion(), setMotion);
  window.addEventListener('storage', (e) => {
    if (e.key === SCALE_KEY) scale.set(String(readScale()));
    if (e.key === MOTION_KEY) motion.set(readMotion());
  });

  return h('div', { class: 'pf-pane-body' },
    group('Theme', h('p', { class: 'pf-note', text: `${list.length} themes. The window changes at once and remembers your choice.` }),
      row('Follow the system', 'Use FORM-DARK or Light to match your computer until you pick a theme.', system.el),
      h('h4', { class: 'pf-sub', text: 'Dark' }), dark,
      light.children.length ? h('h4', { class: 'pf-sub', text: 'Light' }) : null, light.children.length ? light : null),
    group('Look', accentRow,
      row('Interface size', 'Scales the whole window; text stays sharp.', scale.el),
      row('Reduce motion', 'Stops slides, fades and the moving wire. Your system setting also turns this on.', motion.el)));
}

const SOURCE_LABEL: Record<string, string> = { bundled: 'Bundled with FormBench', cache: 'Cached download', download: 'Downloaded' };

function data(): HTMLElement {
  const version = h('span', { class: 'pf-big', text: '\u00a0' });
  const released = h('span', { class: 'pf-row-hint', text: '\u00a0' });
  const source = h('span', { class: 'pill', text: '\u00a0' });
  const sha = h('code', { class: 'pf-code', text: '\u00a0' });
  const counts = h('span', { class: 'pf-row-hint', text: '\u00a0' });
  const newer = h('p', { class: 'pf-note pf-note-accent', hidden: true });
  const fault = h('p', { class: 'pf-error', role: 'alert', hidden: true });
  const copy = h('button', { class: 'icon-btn pf-icon-btn', type: 'button', 'aria-label': 'Copy the sha256' }, icon('copy', 's'));
  const refresh = h('button', { class: 'btn btn-small', type: 'button' }, icon('refresh', 's'), h('span', { text: 'Refresh' }));
  const refreshWrap = h('div', { class: 'pf-actions' }, refresh);
  const paint = (s: ReleaseStatusDTO) => {
    setText(version, `v${s.version}`);
    setText(released, `Released ${shortDate(s.released)}, methodology ${s.methodology_version}, loaded ${dateTime(s.loaded_at)}`);
    setText(source, SOURCE_LABEL[s.source] ?? s.source);
    setAttr(source, 'data-source', s.source);
    setText(sha, s.sha256 || 'Not recorded');
    setText(counts, `${num(s.counts.comparisons)} comparisons, ${num(s.counts.rows)} rows, ${num(s.counts.products)} apps`);
    const note = s.newest && s.newest.version !== s.version ? `A newer release, v${s.newest.version}, was seen ${shortDate(s.newest.checked_at)}.` : '';
    setText(newer, note);
    show(newer, !!note);
    show(fault, !!s.error);
    if (s.error) setText(fault, `Kept v${s.version}: ${s.error}`);
  };
  onRelease(paint);
  releaseStatus().then(paint).catch((err: Error) => {
    setText(fault, err.message);
    show(fault, true);
  });
  copy.addEventListener('click', () => {
    const text = sha.textContent ?? '';
    void navigator.clipboard?.writeText(text).then(() => toast('sha256 copied', 'ok'), () => toast('The clipboard refused the copy', 'fault'));
  });
  refresh.addEventListener('click', () => {
    void busy(refresh, () => cmd<ReleaseStatusDTO>('parity.release.refresh'))
      .then((s) => {
        releaseLoaded(s);
        if (!s.error) toast(`Parity data v${s.version} is loaded`, 'ok');
      })
      .catch((err: Error) => {
        setText(fault, err.message || 'Could not refresh the parity data');
        show(fault, true);
      });
  });
  const roleGate = () => show(refreshWrap, atLeast('maintainer'));
  roleGate();
  onMe(roleGate);

  const input = h('input', { class: 'input pf-input mono', type: 'text', spellcheck: 'false', autocomplete: 'off', placeholder: '~/code/formai-parity', 'aria-label': 'formai-parity checkout folder' });
  const save = h('button', { class: 'btn btn-small', type: 'button', text: 'Save' });
  const err = h('p', { class: 'pf-error', role: 'alert', hidden: true });
  const ok = h('p', { class: 'pf-note', hidden: true });
  const locked = h('p', { class: 'pf-note', text: 'Only the owner can choose the checkout, in FormBench on their own computer.' });
  const editor = h('div', { class: 'pf-field' }, h('div', { class: 'pf-inline' }, input, save), err, ok);
  const checkout = group('formai-parity checkout',
    h('p', { class: 'pf-note', text: 'The folder of your own formai-parity clone. FormBench writes accepted grade proposals there as branches.' }),
    editor, locked);
  let canEdit = false;
  const gate = async () => {
    const cfg = await publicConfig().catch(() => null);
    canEdit = !!cfg?.local && atLeast('admin');
    show(editor, canEdit);
    show(locked, !canEdit);
    if (!canEdit) return;
    const values = await cmd<Record<string, unknown>>('settings.get').catch(() => null);
    const v = typeof values?.parity_checkout === 'string' ? values.parity_checkout : '';
    if (document.activeElement !== input) input.value = v;
  };
  void gate();
  onMe(() => void gate());
  const submit = () => {
    show(err, false);
    show(ok, false);
    void busy(save, () => cmd<{ value: string }>('settings.set', { key: 'parity_checkout', value: input.value.trim() }))
      .then((r) => {
        input.value = r.value;
        setText(ok, r.value ? `Saved. FormBench uses ${r.value}.` : 'Cleared.');
        show(ok, true);
        setAttr(input, 'aria-invalid', null);
      })
      .catch((e: Error) => {
        setText(err, e.message);
        show(err, true);
        setAttr(input, 'aria-invalid', 'true');
      });
  };
  save.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submit();
  });

  return h('div', { class: 'pf-pane-body' },
    group('Parity release',
      h('div', { class: 'pf-release' },
        h('div', { class: 'pf-release-head' }, version, source),
        released, counts,
        h('div', { class: 'pf-sha' }, h('span', { class: 'pf-row-label', text: 'sha256' }), sha, copy)),
      newer, fault, refreshWrap),
    checkout);
}

interface StageApp {
  product: string;
  name?: string;
  checkout?: string;
}

function parentOf(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return cut > 0 ? path.slice(0, cut) : path;
}

function stage(): HTMLElement {
  const roots = h('div', { class: 'pf-paths', 'aria-live': 'polite' }, h('code', { class: 'pf-code', text: '\u00a0' }));
  const note = h('p', { class: 'pf-note', text: 'Set FB_FAMILY_ROOT before starting FormBench to point it at the folder that holds your Form app checkouts. FormBench also looks beside its own checkout.' });
  const count = h('span', { class: 'pf-row-hint', text: '\u00a0' });
  void cmd<StageApp[]>('stage.apps').then((apps) => {
    const found = apps.filter((a) => a.checkout).map((a) => parentOf(a.checkout as string));
    const unique = Array.from(new Set(found));
    keyed(roots, unique.length ? unique : [''], {
      key: (p) => p || 'none',
      create: (p) => h('code', { class: 'pf-code', text: p || 'No app checkouts found' }),
    });
    setText(count, `${apps.length} Form apps known, ${found.length} with a checkout here`);
  }).catch((e: Error) => {
    keyed(roots, [''], { key: () => 'none', create: () => h('code', { class: 'pf-code', text: 'Not available' }) });
    setText(count, e.message);
  });
  const open = h('a', { class: 'btn btn-small', href: '/stage' }, icon('apps', 's'), h('span', { text: 'Open the stage' }));
  const follow = toggleSwitch('Send my theme to apps on the Stage', framesFollowTheme(), setFramesFollowTheme);
  return h('div', { class: 'pf-pane-body' },
    group('Family root',
      h('div', { class: 'pf-field' }, h('span', { class: 'pf-row-label', text: 'Folder (read-only)' }), roots, count),
      note,
      h('div', { class: 'pf-actions' }, open)),
    group('Theme',
      row('Send my theme to apps on the Stage', 'Framed apps are sent your theme, accent and colours when they load and when you change them. Each app follows them once it listens for them.', follow.el)));
}

function account(): HTMLElement {
  const face = h('div', { class: 'pf-face' });
  const name = h('span', { class: 'pf-big', text: '\u00a0' });
  const handle = h('span', { class: 'pf-row-hint', text: '\u00a0' });
  const role = h('span', { class: 'pill pf-role', text: '\u00a0' });
  const email = h('span', { class: 'pf-row-hint', text: '\u00a0' });
  const since = h('span', { class: 'pf-row-hint', text: '\u00a0' });
  const profile = h('a', { class: 'btn btn-small btn-ghost', href: '/settings' }, icon('user', 's'), h('span', { text: 'Your settings' }));
  const signOut = h('button', { class: 'btn btn-small btn-danger', type: 'button' }, icon('signout', 's'), h('span', { text: 'Sign out' }));
  const signedIn = h('div', { class: 'pf-card pf-account' }, face,
    h('div', { class: 'pf-account-text' }, h('div', { class: 'pf-account-name' }, name, role), handle, email, since));
  const inActions = h('div', { class: 'pf-actions' }, profile, signOut);
  const signIn = h('a', { class: 'btn btn-small btn-primary', href: '/signin' }, h('span', { text: 'Sign in' }));
  const out = h('div', { class: 'pf-card pf-empty' }, h('p', { class: 'pf-note', text: 'You are not signed in. Sign in to test apps, file reports and create tokens for agents.' }), h('div', { class: 'pf-actions' }, signIn));
  const paint = (m: Me | null) => {
    show(signedIn, !!m);
    show(inActions, !!m);
    show(out, !m);
    if (!m) return;
    face.replaceChildren(avatar(m, 'l'));
    setText(name, m.display_name || m.handle);
    setText(handle, `@${m.handle}, ${num(m.reputation)} reputation`);
    setText(role, roleLabel(m.role));
    setAttr(role, 'data-role', m.role);
    setText(email, m.email ?? (m.github_login ? `GitHub ${m.github_login}` : 'No email on file'));
    setText(since, `Member since ${shortDate(m.created_at)}`);
    profile.setAttribute('href', '/settings');
  };
  paint(me());
  onMe(paint);
  signOut.addEventListener('click', () => {
    void busy(signOut, () => postJSON('/api/auth/logout', {}))
      .then(() => {
        setMe(null);
        toast('Signed out', 'ok');
      })
      .catch((e: Error) => toast(e.message, 'fault'));
  });
  return h('div', { class: 'pf-pane-body' }, group('Signed in as', signedIn, out, inActions));
}

function agents(): HTMLElement {
  const tokenSlot = h('div', { class: 'pf-embed' });
  const tokensGate = h('p', { class: 'pf-note', text: 'Sign in to create access tokens for Claude Code, Codex or Cursor.' });
  const tokens = contributed('settings.panels').find((p) => p.id === 'tokens');
  let built = false;
  const gate = () => {
    const allowed = atLeast('tester') && !!tokens;
    if (allowed && !built && tokens) {
      tokenSlot.appendChild(tokens.render());
      built = true;
    }
    show(tokenSlot, allowed);
    show(tokensGate, !allowed);
  };
  gate();
  onMe(gate);

  const consent = h('div', { class: 'pf-field', 'aria-live': 'polite' }, h('p', { class: 'pf-note', text: '\u00a0' }));
  const paintConsent = (list: string[] | null) => {
    const items: { key: string; el: () => HTMLElement }[] = [];
    if (list === null) {
      items.push({ key: 'off', el: () => h('p', { class: 'pf-note', text: 'This window was not opened from the claim link FormBench printed when it started, so it cannot answer agent requests. Open that link to turn them on.' }) });
    } else if (!list.length) {
      items.push({ key: 'none', el: () => h('p', { class: 'pf-note', text: 'This window answers agent requests. No tool is allowed without asking.' }) });
    } else {
      items.push({ key: 'head', el: () => h('p', { class: 'pf-note', text: 'Allowed without asking until FormBench restarts:' }) });
      for (const c of list) items.push({ key: `c-${c}`, el: () => h('code', { class: 'pf-code', text: c }) });
    }
    keyed(consent, items, { key: (i) => i.key, create: (i) => i.el() });
  };
  void alwaysAllowed().then(paintConsent).catch(() => paintConsent(null));

  return h('div', { class: 'pf-pane-body' },
    group('Agent requests', h('p', { class: 'pf-note', text: 'When an outside agent asks to change FormBench, this window asks you first: deny, allow once, or always allow that tool.' }), consent),
    group('MCP access tokens', tokensGate, tokenSlot));
}

function shortcuts(): HTMLElement {
  const mod = detectOS() === 'macOS' ? 'Cmd' : 'Ctrl';
  const list: [string[], string][] = [
    [[mod, ','], 'Open or close Preferences'],
    [['/'], 'Search apps and features'],
    [['Esc'], 'Close a dialog, menu or Preferences'],
    [['J'], 'Next capability in a test session'],
    [['K'], 'Previous capability in a test session'],
    [['Arrow keys'], 'Move a star rating or a choice in a group'],
    [['Enter'], 'Open the first search result'],
  ];
  const keys = (k: string[]) => h('span', { class: 'pf-keys' }, k.map((x) => h('kbd', { class: 'pf-kbd', text: x })));
  return h('div', { class: 'pf-pane-body' },
    group('Keyboard', h('div', { class: 'pf-shortcuts', role: 'table', 'aria-label': 'Keyboard shortcuts' },
      list.map(([k, what]) => h('div', { class: 'pf-shortcut', role: 'row' }, h('span', { role: 'cell', class: 'pf-shortcut-what', text: what }), h('span', { role: 'cell' }, keys(k)))))));
}

function about(): HTMLElement {
  const version = h('span', { class: 'pf-big', text: '\u00a0' });
  const env = h('span', { class: 'pf-row-hint', text: '\u00a0' });
  void publicConfig().then((c) => {
    setText(version, `FormBench ${c.version}`);
    setText(env, `${c.env === 'desktop' ? 'Desktop' : c.env} build${c.local ? ', on this computer' : ''}`);
  }).catch(() => setText(version, 'FormBench'));
  const text = h('pre', { class: 'pf-notices', tabindex: '0', text: 'Loading the notices...' });
  const notices = h('details', { class: 'pf-details' }, h('summary', { text: 'Third-party notices' }), text);
  let asked = false;
  notices.addEventListener('toggle', () => {
    if (!notices.open || asked) return;
    asked = true;
    void fetch('/api/notices', { credentials: 'same-origin', headers: { [CLIENT_HEADER]: 'window' } })
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => setText(text, t))
      .catch(() => {
        asked = false;
        setText(text, 'The notices could not be loaded. THIRD-PARTY-NOTICES.txt beside the app holds the same text.');
      });
  });
  const link = (href: string, label: string, hint: string) => h('a', { class: 'pf-link', href, target: '_blank', rel: 'noopener' },
    icon('external', 's'), h('span', { class: 'pf-link-text' }, h('span', { class: 'pf-row-label', text: label }), h('span', { class: 'pf-row-hint', text: hint })));
  return h('div', { class: 'pf-pane-body' },
    group('FormBench', h('div', { class: 'pf-card pf-about' }, h('span', { class: 'pf-mark', 'aria-hidden': 'true' }, icon('mark')), h('div', { class: 'pf-account-text' }, version, env,
      h('span', { class: 'pf-row-hint', text: 'Licensed under the Apache License 2.0' })))),
    group('Links',
      link('https://formai.tools/formbench/', 'FormBench', 'formai.tools/formbench'),
      link('https://formai.tools/benchmarks/', 'Benchmarks', 'Parity data and methodology'),
      link('https://github.com/nodemode-dev/formcompiler/releases?q=formbench-v&expanded=true', 'Releases', 'Downloads for macOS, Windows and Linux')),
    group('Licences', h('p', { class: 'pf-note', text: 'The software FormBench ships with keeps its own licences, listed here in full.' }), notices));
}

export const CATEGORIES: Category[] = [
  { id: 'appearance', label: 'Appearance', icon: 'sun', blurb: 'Theme, accent, size and motion', build: appearance },
  { id: 'data', label: 'Data', icon: 'layers', blurb: 'The parity release FormBench holds', build: data },
  { id: 'stage', label: 'Stage', icon: 'apps', blurb: 'Where the Form apps live', build: stage },
  { id: 'account', label: 'Account', icon: 'user', blurb: 'Who is signed in', build: account },
  { id: 'agents', label: 'Agents', icon: 'agent', blurb: 'Agent requests and MCP tokens', build: agents },
  { id: 'shortcuts', label: 'Shortcuts', icon: 'code', blurb: 'Keys that work everywhere', build: shortcuts },
  { id: 'about', label: 'About', icon: 'info', blurb: 'Version, licences and links', build: about },
];
