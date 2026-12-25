import { registerView } from '../../app/registry';
import { lendSidebar } from '../../app/shell';
import { cmd, events } from '../../engine/client';
import type { Observed, Page, SessionDetailDTO, SessionDTO } from '../../engine/types';
import { uploadFile } from '../reports/parts';
import { busy, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { detectOS, segmented, textArea } from '../../ui/fields';
import { icon } from '../../ui/icons';
import { appIcon } from '../../ui/appicon';
import { toast } from '../../ui/overlay';
import { BridgeError, NOT_IN_VERSION, StageBridge, enterFrame, newNonce } from '../stage-bench/bridge';
import { makeDock } from '../stage-bench/dock';
import { fitFrames } from '../stage-bench/fit';
import { makeMeter, type Tally } from '../stage-bench/meter';
import type { BridgeHello, BridgeTarget, CommandRan, GuideShown, StageApp, StageComparison, StageInstall, StageOpen, StageRow } from '../stage-bench/types';
import { makeWalk } from '../stage-bench/walk';
import { followTheme } from './theme';
import './live.css';

const KEY = 'formbench.stage';
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads';
const ALLOW = 'clipboard-read; clipboard-write; fullscreen; autoplay';
const CAPTURE = ['camera', 'microphone', 'display-capture', 'speaker-selection', 'midi', 'hid', 'local-fonts', 'keyboard-map', 'window-management'];
const LOOPBACK = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/;
const POLL = 3000;
const CLAIM_WAIT = 12000;
const STAYED = 2500;
const OUTCOMES: { value: Observed; label: string }[] = [
  { value: 'works', label: 'Works' },
  { value: 'partial', label: 'Partial' },
  { value: 'broken', label: 'Broken' },
  { value: 'missing', label: 'Missing' },
  { value: 'skip', label: 'Skip' },
];

type Outcome = Observed | '';
type BridgeStatus = 'connecting' | 'on' | 'off';

interface Held {
  product: string;
  frame: HTMLIFrameElement;
  base: string;
  nonce: string;
  loaded: boolean;
  blanking: boolean;
  bridge: StageBridge | null;
  status: BridgeStatus;
  guide: boolean;
  hello: BridgeHello | null;
  targets: BridgeTarget[];
}

interface Rows {
  rows: StageRow[];
  categories: Map<string, string>;
  tested: string;
  error: string;
}

const apps = new Map<string, StageApp>();
const frames = new Map<string, Held>();
const claims = new Map<string, string>();
const usedClaims = new Set<string>();
const claimWait = new Map<string, number>();
const rowsOf = new Map<string, Rows>();
const versions = new Map<string, { value: string; touched: boolean }>();
const sessions = new Map<string, number>();
const recorded = new Map<string, Map<string, Observed>>();
const seen = new Map<string, CommandRan>();
const notes = new Map<string, string>();
const missing = new Set<string>();
let selected = '';
let activeRow = '';
let listed = false;
let here = false;
let wantRow = '';

function stored(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

function store(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    return;
  }
}

const baseOf = (url: string): string => url.split('#')[0] ?? '';
const SELECTOR = /^\.|[#[\]>\s]/;
const SECRET = /[?&#](?:claim|launch|dam-key|key|token)=/;
const originOf = (url: string): string => {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
};
const isBlank = (frame: HTMLIFrameElement): boolean => {
  try {
    return frame.contentDocument?.URL === 'about:blank';
  } catch {
    return false;
  }
};
const allowOf = (base: string): string => {
  const own = originOf(base);
  return LOOPBACK.test(own) ? `${ALLOW}; ${CAPTURE.map((name) => `${name} ${own}`).join('; ')}` : ALLOW;
};
const plainOf = (a: StageApp): string => (SECRET.test(a.outside) ? (originOf(a.outside) ? `${originOf(a.outside)}/` : '') : baseOf(a.outside));
const sameWindow = (x: string, y: string): boolean => {
  if (x === y) return true;
  try {
    const a = new URL(x);
    const b = new URL(y);
    return a.protocol === b.protocol && a.port === b.port && a.pathname === b.pathname;
  } catch {
    return false;
  }
};
const clean = (v: string): string => v.trim().replace(/^[vV](?=\d)/, '');
const sessionKey = (product: string, version: string): string => `${product}|${clean(version)}`;
const onComputer = (a: StageApp): boolean => Boolean(a.installed || a.checkout || a.running);
const embeddable = (a: StageApp): boolean => a.run?.stopping !== true && a.ready && a.address !== '' && (a.frame.state === 'ok' || a.frame.state === 'unknown');

const hasWindow = (a: StageApp): boolean => Boolean(a.ports.engine || a.ports.window || a.ports.shared_with_formbench.length);
const ownWindow = (a: StageApp): boolean =>Boolean(a.run?.alive && !a.run.stopping && !a.opens_here && !a.ready);

function where(a: StageApp): string {
  const parts: string[] = [];
  if (a.installed) parts.push(`installed ${a.installed.version || 'version unknown'}${a.installed.channel ? ` (${a.installed.channel})` : ''}`);
  else if (a.checkout) parts.push(`checkout ${a.checkout}`);
  else parts.push('not installed');
  if (a.window) parts.push(`window on localhost:${a.ports.window}`);
  else if (a.engine) parts.push(`engine on 127.0.0.1:${a.ports.engine}`);
  else parts.push(ownWindow(a) ? 'open as its own app' : 'not running');
  if (a.started_by_formbench) parts.push('started by FormBench');
  if (a.ports.shared_with_formbench.length) parts.push(`shares port ${a.ports.shared_with_formbench.join(', ')} with FormBench`);
  return parts.join(' · ');
}

function whereShort(a: StageApp): string {
  const copy = a.installed ? `${a.installed.version || 'version unknown'}${a.installed.channel ? ` (${a.installed.channel})` : ''}` : a.checkout ? `checkout ${a.checkout}` : 'not installed';
  return `${copy} · ${a.started_by_formbench ? 'started by FormBench' : 'started outside FormBench'}`;
}

function noteApp(a: StageApp): StageApp {
  if (!a.running) {
    claims.delete(a.product);
    claimWait.delete(a.product);
  } else if (a.claim && !usedClaims.has(a.address)) {
    claims.set(a.product, a.address);
  }
  const app = { ...a, address: a.base };
  apps.set(a.product, app);
  return app;
}

function awaitingClaim(a: StageApp): boolean {
  if (!a.started_by_formbench || claims.has(a.product) || frames.has(a.product)) return false;
  const since = claimWait.get(a.product) ?? Date.now();
  claimWait.set(a.product, since);
  return Date.now() - since < CLAIM_WAIT;
}

registerView({
  id: 'stage',
  path: '/stage',
  nav: 'stage',
  title: () => 'Test stage',
  mount(root) {
    const groupHere = h('optgroup', { label: 'On this computer' });
    const groupElse = h('optgroup', { label: 'Not on this computer' });
    const pick = h('select', { class: 'input select fb-stage-pick', 'aria-label': 'Open another Form app' }, h('option', { value: '', text: 'All Form apps' }), groupHere, groupElse);
    const liveSet = h('div', { class: 'fb-stage-tabset' });
    const restSet = h('div', { class: 'fb-stage-tabset' });
    const liveCount = h('b', { text: '0' });
    const restCount = h('b', { text: '0' });
    const tabs = h('div', { class: 'fb-stage-tabs', role: 'tablist', 'aria-label': 'Form apps on the stage' },
      h('span', { class: 'fb-stage-group', 'data-g': 'live' }, icon('play', 's'), h('span', { text: 'Live' }), liveCount),
      liveSet,
      h('span', { class: 'fb-stage-group', 'data-g': 'rest' }, h('span', { text: 'All apps' }), restCount),
      restSet);
    const version = h('input', { class: 'input fb-stage-version', type: 'text', maxlength: '40', placeholder: 'Version', autocomplete: 'off', 'aria-label': 'Version you are testing' });
    const versionFrom = h('p', { class: 'fb-stage-version-from', text: '' });
    const dot = h('i', { class: 'fb-stage-dot', 'aria-hidden': 'true' });
    const whoName = h('b', { class: 'fb-stage-name', text: 'Test stage' });
    const addr = h('code', { class: 'fb-stage-addr', hidden: true });
    const relay = h('span', { class: 'fb-stage-relay', hidden: true }, icon('link', 's'), 'Relay');
    const whereText = h('span', { class: 'fb-stage-where', text: 'Looking for Form apps on this computer.' });
    const who = h('div', { class: 'fb-stage-who' }, dot, whoName, whereText, addr, relay);
    const btnRun = h('button', { class: 'btn btn-small', type: 'button', disabled: true, title: 'Start it and show its window here' }, icon('play', 's'), 'Start');
    const btnReload = h('button', { class: 'btn btn-small', type: 'button', disabled: true }, icon('refresh', 's'), 'Reload');
    const btnOutside = h('button', { class: 'btn btn-small', type: 'button', disabled: true }, icon('external', 's'), 'Open outside');
    const btnStop = h('button', { class: 'btn btn-small', type: 'button', disabled: true }, icon('close', 's'), 'Stop');
    const btnChecks = h('button', { class: 'btn btn-small fb-stage-checks-btn', type: 'button', 'aria-pressed': 'true' }, icon('test', 's'), h('span', { class: 'fb-stage-checks-label', text: 'Checks' }));

    const framesHost = h('div', { class: 'fb-stage-frames' });
    const fitted = fitFrames(framesHost);
    const kicker = h('span', { class: 'eyebrow', text: 'Test stage' });
    const cardTitle = h('h2', { class: 'fb-stage-card-title', text: 'Looking for Form apps' });
    const cardBody = h('p', { class: 'fb-stage-card-body', text: 'FormBench is checking which Form apps are on this computer and which are running.' });
    const cardNotes = h('ul', { class: 'fb-stage-notes' });
    const cardLink = h('code', { class: 'fb-stage-link', hidden: true });
    const btnInstall = h('button', { class: 'btn btn-primary', type: 'button', hidden: true }, icon('download', 's'), 'Install with FormPortal');
    const btnStart = h('button', { class: 'btn btn-primary', type: 'button', hidden: true }, icon('play', 's'), 'Start and open');
    const btnCardOutside = h('button', { class: 'btn btn-primary', type: 'button', hidden: true }, icon('external', 's'), 'Open outside');
    const card = h('div', { class: 'fb-stage-card' }, h('div', { class: 'card fb-stage-note' }, kicker, cardTitle, cardBody, cardNotes, cardLink, h('div', { class: 'actions' }, btnInstall, btnStart, btnCardOutside)));

    const sideTitle = h('h2', { class: 'fb-stage-side-title', text: 'Guided checks' });
    const meter = makeMeter();
    const bridgeText = h('p', { class: 'fb-stage-bridge', text: 'Guide: off, no window is open' });
    const ranText = h('p', { class: 'fb-stage-ran', text: '' });
    const rowsList = h('ol', { class: 'fb-stage-rows' });
    const rowsEmpty = h('p', { class: 'empty fb-stage-empty', text: 'Pick an app to see its guided checks.' });
    const dMeta = h('p', { class: 'fb-stage-meta', text: '' });
    const dSteps = h('p', { class: 'fb-stage-steps', text: '' });
    const dExpect = h('p', { class: 'fb-stage-expect', text: '' });
    const dTargets = h('div', { class: 'fb-stage-targets' });
    const dMsg = h('p', { class: 'fb-stage-msg', role: 'status', text: '' });
    const dSeen = h('p', { class: 'fb-stage-seen', text: '' });
    let outcome: Outcome = '';
    let outcomeRow = '';
    let recording = false;
    const seg = segmented<Outcome>(OUTCOMES, '', (v) => { outcome = v; }, 'What you saw');
    const note = textArea({ rows: 3, maxLength: 4000, placeholder: 'What you did and what happened' });
    const btnRecord = h('button', { class: 'btn btn-primary', type: 'button', disabled: true }, icon('check', 's'), 'Record');
    const detail = h('section', { class: 'fb-stage-detail', hidden: true },
      dMeta,
      h('div', { class: 'fb-stage-block' }, h('span', { class: 'eyebrow', text: 'Steps' }), dSteps),
      h('div', { class: 'fb-stage-block' }, h('span', { class: 'eyebrow', text: 'Expect' }), dExpect),
      dTargets, dMsg, dSeen,
      h('div', { class: 'fb-stage-record' }, h('span', { class: 'eyebrow', text: 'What you saw' }), seg.el, note, h('div', { class: 'actions' }, btnRecord)));

    const walkLabel = h('span', { text: 'Start guided benchmark' });
    const btnWalk = h('button', { class: 'btn btn-primary fb-stage-walk-btn', type: 'button', disabled: true }, icon('target', 's'), walkLabel);
    const walk = makeWalk({
      name: () => current()?.name ?? 'the app',
      rows: () => rowsNow(),
      recorded: () => recordedNow(),
      category: (row) => rowsOf.get(selected)?.categories.get(row.category ?? '') ?? row.category ?? '',
      bridge: () => {
        const held = frames.get(selected);
        return held?.bridge && held.guide ? { bridge: held.bridge, own: held.hello !== null } : null;
      },
      outside: () => {
        const a = current();
        return Boolean(a && !embeddable(a) && (a.ready || (!a.opens_here && a.why)));
      },
      place: () => {
        const a = current();
        return !a || hasWindow(a) ? `${a?.name ?? 'the app'}'s own window` : 'a terminal';
      },
      scale: () => fitted.scale(),
      widen: (by) => fitted.widen(by),
      narrow: () => fitted.narrow(),
      reload: () => {
        const held = frames.get(selected);
        if (held) reload(held);
      },
      chosen: (id) => { activeRow = id; },
      record: async (r) => {
        const v = versionNow();
        if (!v) throw new Error('Enter the version you are testing first.');
        const product = selected;
        const session = await ensureSession(product, v);
        const files = r.shot ? [(await uploadFile(r.shot)).id] : [];
        await cmd('sessions.record', { session, row: r.row.id, observed: r.observed, note: r.note || undefined, attachments: files, guided: r.guided, command_seen: r.commandSeen });
        recorded.get(sessionKey(product, v))?.set(r.row.id, r.observed);
      },
      finish: async () => {
        const key = sessionKey(selected, version.value);
        const id = await ensureSession(selected, versionNow());
        await cmd('sessions.finish', { session: id });
        sessions.delete(key);
        return id;
      },
      fresh: () => { recorded.delete(sessionKey(selected, version.value)); },
      changed: () => paint(),
    });

    const body = h('div', { class: 'fb-stage-body' });
    const side = h('aside', { class: 'fb-stage-side', 'aria-label': 'Guided checks' });
    const dock = makeDock({ node: side, host: body, widthVar: '--fb-stage-dock-w', storeKey: 'formbench.stage.dock', label: 'Guided checks', min: 300, max: 640 });
    side.append(
      h('header', { class: 'fb-stage-side-head' },
        h('div', { class: 'fb-stage-side-line' }, sideTitle, dock.closeButton),
        h('div', { class: 'fb-stage-version-set' },
          h('label', { class: 'fb-stage-version-field' }, h('span', { text: 'Version under test' }), version),
          versionFrom),
        meter.el,
        h('div', { class: 'fb-stage-wire' }, bridgeText, ranText),
        btnWalk),
      rowsList, walk.el, rowsEmpty);
    body.append(h('div', { class: 'fb-stage-view' }, framesHost, card), side);

    root.appendChild(h('div', { class: 'page fb-stage-page' },
      h('div', { class: 'fb-stage-shell' },
        h('div', { class: 'fb-stage-strip' }, tabs, h('div', { class: 'fb-stage-more' }, pick)),
        h('header', { class: 'fb-stage-tools' },
          who,
          h('div', { class: 'fb-stage-acts' }, btnRun, btnReload, btnOutside, btnStop, h('i', { class: 'fb-stage-sep', 'aria-hidden': 'true' }), btnChecks)),
        body)));
    const paintDock = (open: boolean): void => {
      setAttr(btnChecks, 'aria-pressed', String(open));
      setAttr(btnChecks, 'title', open ? 'Hide the guided checks' : 'Show the guided checks');
    };
    dock.onChange(paintDock);
    paintDock(dock.isOpen);
    btnChecks.addEventListener('click', () => dock.toggle());

    const current = (): StageApp | undefined => apps.get(selected);
    const rowsNow = (): StageRow[] => rowsOf.get(selected)?.rows ?? [];
    const versionNow = (): string => clean(version.value);
    const recordedNow = (): Map<string, Observed> => {
      const key = sessionKey(selected, version.value);
      let found = recorded.get(key);
      if (!found) {
        found = new Map();
        recorded.set(key, found);
      }
      return found;
    };

    const drop = (product: string): void => {
      const held = frames.get(product);
      if (!held) return;
      held.bridge?.close();
      held.frame.remove();
      frames.delete(product);
    };

    const connect = async (held: Held): Promise<void> => {
      held.bridge?.close();
      held.loaded = true;
      held.status = 'connecting';
      held.hello = null;
      held.guide = false;
      held.targets = [];
      const bridge = new StageBridge(held.frame, held.base, held.nonce, (ran) => onRan(held.product, ran, true), (e) => {
        if (held.product === selected && walk.on) walk.guide(e);
        else if (e.name === 'guide.next' || e.name === 'guide.back') void held.bridge?.call('guide.clear').catch(() => undefined);
      });
      held.bridge = bridge;
      paint();
      void Promise.all([bridge.guide(), Promise.race([bridge.call('bench.hello', { nonce: held.nonce }).catch(() => undefined), new Promise((done) => { window.setTimeout(done, 1500); })])]).then(([found]) => {
        if (held.bridge !== bridge || !found) return;
        held.guide = true;
        paint();
        if (held.product !== selected) return;
        if (walk.on) walk.connected();
        else if (held.status !== 'on') void highlight(undefined, true);
      });
      let hello: BridgeHello | null = null;
      try {
        hello = await bridge.hello(() => {
          if (held.bridge !== bridge) return;
          held.status = 'off';
          paint();
        });
      } catch {
        hello = null;
      }
      if (held.bridge !== bridge) return;
      if (!hello) {
        held.status = 'off';
        paint();
        return;
      }
      held.hello = hello;
      try {
        const list = await bridge.call<BridgeTarget[]>('ui.targets');
        held.targets = Array.isArray(list) ? list : [];
      } catch {
        held.targets = [];
      }
      held.status = 'on';
      const v = versions.get(held.product);
      if (hello.version && (!v || !v.touched)) {
        versions.set(held.product, { value: hello.version, touched: false });
        if (held.product === selected && version.value !== hello.version) {
          version.value = hello.version;
          void loadSession(selected);
        }
      }
      paint();
      if (held.product === selected) void highlight(undefined, true);
    };

    const hold = (a: StageApp): Held => {
      const base = a.base;
      let held = frames.get(a.product);
      if (held && !sameWindow(held.base, base)) {
        drop(a.product);
        held = undefined;
      }
      if (held) return held;
      const frame = h('iframe', { class: 'fb-stage-frame', title: `${a.name} window`, sandbox: SANDBOX, allow: allowOf(base), referrerpolicy: 'origin', 'data-app': a.product });
      followTheme(frame);
      const nonce = newNonce();
      const claim = claims.get(a.product);
      const src = claim !== undefined && originOf(claim) === originOf(base) ? claim : base;
      claims.delete(a.product);
      claimWait.delete(a.product);
      if (claim) usedClaims.add(claim);
      const made: Held = { product: a.product, frame, base, nonce, loaded: false, blanking: false, bridge: null, status: 'connecting', guide: false, hello: null, targets: [] };
      frame.addEventListener('load', () => {
        if (made.blanking || isBlank(frame)) {
          made.blanking = false;
          enterFrame(frame, made.base, made.nonce);
          return;
        }
        void connect(made);
      });
      enterFrame(frame, src, nonce);
      frames.set(a.product, made);
      framesHost.appendChild(frame);
      return made;
    };

    const reload = (held: Held): void => {
      const before = held.nonce;
      held.bridge?.close();
      held.bridge = null;
      held.loaded = false;
      held.status = 'connecting';
      held.nonce = newNonce();
      held.blanking = true;
      held.frame.src = 'about:blank';
      paint();
      window.setTimeout(() => {
        if (!held.blanking || frames.get(held.product) !== held) return;
        held.blanking = false;
        held.nonce = before;
        void connect(held);
      }, STAYED);
    };

    const setCard = (k: string, title: string, body: string, list: string[], action: 'install' | 'start' | 'outside' | '', link = ''): void => {
      setText(kicker, k);
      setText(cardTitle, title);
      setText(cardBody, body);
      keyed(cardNotes, list.map((text, i) => ({ text, i })), { key: (n) => String(n.i), create: (n) => h('li', { text: n.text }), update: (el, n) => setText(el, n.text) });
      show(cardNotes, list.length > 0);
      setText(cardLink, link);
      show(cardLink, link !== '');
      show(btnInstall, action === 'install');
      show(btnStart, action === 'start');
      show(btnCardOutside, action === 'outside');
    };

    const paintCard = (a: StageApp | undefined, held: Held | undefined): void => {
      if (!listed) {
        setCard('Test stage', 'Looking for Form apps', 'FormBench is checking which Form apps are on this computer and which are running.', [], '');
        return;
      }
      if (!a) {
        setCard('Test stage', 'Pick an app to test', 'Choose a Form app above. FormBench shows its own window here and walks you through the checks its comparison lists.', [], '');
        return;
      }
      const lines = (a.run?.lines ?? []).slice(-6);
      if (a.run?.alive && a.run.stopping) {
        setCard('Stopping', `Stopping ${a.name}`, 'FormBench asked it to quit and ends it after a few seconds if it has not.', [], '');
        return;
      }
      if (!a.running && !a.can_start && !a.installed && !a.checkout) {
        setCard('Not installed', `${a.name} is not installed`, 'FormBench never installs software itself. Install with FormPortal opens its page in FormPortal, where you install it; then come back here and press Start and open.', [], 'install', a.link);
        return;
      }
      if (!hasWindow(a)) {
        setCard('No window', `${a.name} has no window to show`, `${a.why || 'It serves no window FormBench could show.'}${a.installed ? ` It is installed in ${a.installed.path}.` : ''} The guided benchmark shows each check's steps on the right; do them there and record what you see here.`, [], '');
        return;
      }
      if (!a.running) {
        const ended = a.run && a.run.exit !== null && !a.run.stopping;
        const why: string[] = [];
        if (!a.opens_here && a.why) why.push(a.why);
        if (a.strangers.length) why.push(`Another program, not ${a.name}, answers on port ${a.strangers.join(' and ')}, so FormBench does not show it here.${a.opens_here && !a.checkout ? ` Start and open runs ${a.name}'s engine on a free port instead.` : ''}`);
        setCard(ended ? 'Stopped' : 'Not running', ended ? `${a.name} stopped` : `${a.name} is not running`,
          ended ? `It ended with exit code ${a.run?.exit}. Its last lines are below.`
            : a.opens_here ? `Start and open runs ${a.installed && !a.checkout ? `the engine of the installed ${a.installed.version || 'copy'} on its own` : `its checkout in ${a.checkout}`} and shows its window here.`
            : `Start and open runs the installed ${a.installed?.version || 'copy'} as its own app, outside FormBench; you can still walk the checks and record here.`,
          ended ? lines : why, 'start');
        return;
      }
      if (!a.ready && !a.opens_here && a.why) {
        setCard('Open outside', `${a.name} is open as its own app`, `${a.why} The guided benchmark shows each check's steps on the right; do them in ${a.name}'s own window and record what you see here.`, [], '');
        return;
      }
      if (!a.ready) {
        setCard('Starting', `Starting ${a.name}`, 'FormBench is waiting for its window to answer. A first start can take a while.', lines, '');
        return;
      }
      if (!a.address) {
        setCard('Running', `${a.name} has no window to show`, 'Its engine answers, but it serves no window FormBench knows of.', [], '');
        return;
      }
      if (!embeddable(a)) {
        const refused = a.frame.state === 'refused';
        setCard('Open outside', refused ? `${a.name} will not show inside FormBench` : `${a.name} has no window here`,
          `${a.frame.reason} Open it in its own window instead; you can still walk the checks and record what you see here.`, a.frame.notes, 'outside');
        return;
      }
      if (!held) {
        setCard('Starting', `Opening ${a.name}`, 'Waiting for its window to announce its address and sign-in code.', [], '');
        return;
      }
      if (!held.loaded) {
        setCard('Loading', `Opening ${a.name}`, `Loading ${plainOf(a)}.`, a.frame.notes, '');
      }
    };

    const rowState = (row: StageRow): { text: string; observed: string; seen: boolean } => {
      const got = recordedNow().get(row.id);
      const was = seen.get(row.id);
      const label = got ? OUTCOMES.find((o) => o.value === got)?.label ?? got : was ? 'Seen' : '';
      return { text: label, observed: got ?? '', seen: Boolean(was) };
    };

    const makeRow = (): HTMLElement => h('li', { class: 'fb-stage-row-item' },
      h('button', { class: 'fb-stage-row', type: 'button', 'aria-expanded': 'false' },
        h('span', { class: 'fb-stage-row-name' }),
        h('span', { class: 'fb-stage-row-cat' }),
        h('span', { class: 'fb-stage-row-state' })));

    const fillRow = (el: HTMLElement, row: StageRow): void => {
      const btn = el.firstElementChild as HTMLElement;
      const st = rowState(row);
      const on = row.id === activeRow;
      setText(btn.children[0], row.feature);
      setText(btn.children[1], rowsOf.get(selected)?.categories.get(row.category ?? '') ?? row.category ?? '');
      setText(btn.children[2], st.text);
      setAttr(btn, 'data-observed', st.observed || null);
      setAttr(btn, 'data-seen', st.seen ? '' : null);
      setAttr(btn, 'aria-current', on ? 'true' : null);
      setAttr(btn, 'aria-expanded', String(on));
      setAttr(el, 'data-observed', st.observed || null);
      setAttr(el, 'data-open', on ? '' : null);
    };

    const paintRows = (): void => {
      const info = rowsOf.get(selected);
      const list = info?.rows ?? [];
      keyed(rowsList, list, { key: (r) => r.id, create: (r) => { const el = makeRow(); fillRow(el, r); return el; }, update: fillRow });
      show(rowsList, !walk.on && list.length > 0);
      const a = current();
      const empty = !a ? 'Pick an app to see its guided checks.'
        : !info ? `Loading ${a.name}'s checks.`
        : info.error ? info.error
        : list.length === 0 ? `${a.name}'s comparison has no guided checks yet. Rows gain one when their probe lists steps and the commands or controls to point at.` : '';
      setText(rowsEmpty, empty);
      show(rowsEmpty, !walk.on && empty !== '');
      const rec = recordedNow();
      const tally: Tally = { works: 0, partial: 0, broken: 0, missing: 0, skip: 0 };
      for (const r of list) {
        const got = rec.get(r.id);
        if (got && got in tally) tally[got as keyof Tally] += 1;
      }
      const done = list.filter((r) => rec.has(r.id)).length;
      const sawn = list.filter((r) => seen.has(r.id)).length;
      setText(sideTitle, a ? `${a.name} checks` : 'Guided checks');
      meter.set(tally, list.length, sawn);
      setText(dock.tabCount, list.length ? `${done}/${list.length}` : '');
    };

    const targetsOf = (row: StageRow): { kind: 'target' | 'command'; id: string }[] => [
      ...(row.probe?.targets ?? []).map((id) => ({ kind: 'target' as const, id })),
      ...(row.probe?.commands ?? []).map((id) => ({ kind: 'command' as const, id })),
    ];

    const paintDetail = (): void => {
      const row = rowsNow().find((r) => r.id === activeRow);
      const home = row ? rowsList.querySelector<HTMLElement>(`:scope > [data-key="${CSS.escape(row.id)}"]`) : null;
      show(detail, Boolean(row && home));
      if (!row || !home) return;
      if (detail.parentElement !== home) home.appendChild(detail);
      setText(dMeta, row.id);
      setText(dSteps, row.probe?.steps || 'No steps written for this check.');
      setText(dExpect, row.probe?.expect || 'No expected result written for this check.');
      const held = frames.get(selected);
      const known = new Map((held?.targets ?? []).map((t) => [t.id, t]));
      const fillTarget = (el: HTMLElement, t: { kind: 'target' | 'command'; id: string }): void => {
        const off = missing.has(`${selected}|${t.kind}:${t.id}`);
        const at = t.kind === 'target' ? known.get(t.id)?.where : '';
        setText(el.lastElementChild, at || t.id);
        setAttr(el, 'data-missing', off ? '' : null);
        setAttr(el, 'title', off ? `Not in this version: ${t.id}` : `Point at ${t.id}`);
      };
      const chips = row.probe?.guide?.steps?.length ? [] : targetsOf(row).filter((t) => !SELECTOR.test(t.id));
      keyed(dTargets, chips, {
        key: (t) => `${t.kind}:${t.id}`,
        create: (t) => {
          const el = h('button', { class: 'chip fb-stage-target', type: 'button', 'data-kind': t.kind, 'data-id': t.id }, icon(t.kind === 'target' ? 'target' : 'terminal', 's'), h('span'));
          fillTarget(el, t);
          return el;
        },
        update: fillTarget,
      });
      show(dTargets, chips.length > 0);
      const was = seen.get(row.id);
      setText(dSeen, was ? `Seen in the app: ${was.command} ran${was.ok ? '' : ' and failed'} (via ${was.via}).` : '');
      if (outcomeRow !== `${selected}|${row.id}`) {
        outcomeRow = `${selected}|${row.id}`;
        outcome = recordedNow().get(row.id) ?? '';
        seg.set(outcome);
      }
      btnRecord.disabled = recording;
    };

    const paintBridge = (held: Held | undefined): void => {
      const a = current();
      let text = 'Guide: off, no window is open';
      if (held && !held.loaded) text = 'Guide: waiting for the window';
      else if (held?.guide || (held?.status === 'on' && held.hello)) text = `Guide: on, it points at the controls in ${a?.name ?? 'the app'}`;
      else if (held?.status === 'connecting') text = 'Guide: connecting';
      else if (held?.status === 'off') text = `Guide: ${a?.name ?? 'this app'} has not answered yet; FormBench keeps asking. Recording still works.`;
      setText(bridgeText, text);
      setAttr(bridgeText, 'data-state', held?.status === 'on' || held?.guide ? 'on' : held?.status === 'off' ? 'off' : null);
    };

    const paintVersion = (a: StageApp | undefined): void => {
      const v = version.value.trim();
      const guess = Boolean(a && v && !versions.get(a.product)?.touched && a.version !== v && frames.get(a.product)?.hello?.version !== v && a.installed?.version !== v);
      setText(versionFrom, !a ? '' : !v ? 'Enter the version you are testing.' : versions.get(a.product)?.touched ? 'Typed by you.' : guess ? 'The last graded version, not read from the app. Check it.' : a.installed?.version === v && a.version !== v ? 'From the installed copy.' : 'Read from the running app.');
      setAttr(versionFrom, 'data-guess', guess ? '' : null);
    };

    const paintWalk = (a: StageApp | undefined): void => {
      const list = rowsNow();
      const done = list.filter((r) => recordedNow().has(r.id)).length;
      if (walk.on && (!a || !list.length)) walk.stop();
      setText(walkLabel, walk.on ? 'Guided benchmark is running' : done && done < list.length ? 'Continue guided benchmark' : 'Start guided benchmark');
      btnWalk.disabled = walk.on || !a || !list.length;
      setAttr(side, 'data-walk', walk.on ? '' : null);
      lendSidebar(walk.on && here);
    };

    const fillTab = (el: HTMLElement, a: StageApp): void => {
      const on = a.product === selected;
      setText(el.children[1], a.name);
      setAttr(el, 'data-product', a.product);
      setAttr(el, 'aria-selected', String(on));
      setAttr(el, 'tabindex', on ? '0' : '-1');
      const own = ownWindow(a);
      setAttr(el, 'data-state', a.running ? (a.ready || own ? 'ready' : 'wait') : onComputer(a) ? 'idle' : 'absent');
      setAttr(el, 'data-framed', frames.get(a.product)?.loaded ? '' : null);
      setAttr(el, 'data-live', a.running ? '' : null);
      const leds = el.children[2];
      setAttr(leds.children[0], 'data-on', a.engine || own ? '1' : a.run?.alive ? 'wait' : '0');
      setAttr(leds.children[1], 'data-on', a.window ? '1' : a.run?.alive && !a.ready && !own ? 'wait' : '0');
      const state = a.running ? (a.ready ? 'running' : own ? 'open as its own app' : 'starting') : a.installed ? 'installed, not running' : a.checkout ? 'checkout, not running' : 'not installed';
      setAttr(el, 'title', `${a.name}: ${state}${frames.get(a.product)?.loaded ? ', window kept on the stage' : ''}`);
    };

    const chosenTab = (): HTMLElement | null => tabs.querySelector<HTMLElement>('.fb-stage-tab[aria-selected="true"]');
    const tabInView = (): void => {
      const tab = chosenTab();
      if (!tab) return;
      const box = tabs.getBoundingClientRect();
      const at = tab.getBoundingClientRect();
      if (at.left < box.left) tabs.scrollLeft += at.left - box.left - 8;
      else if (at.right > box.right) tabs.scrollLeft += at.right - box.right + 8;
    };

    const paintTabs = (): void => {
      const stood = chosenTab()?.parentElement;
      const list =Array.from(apps.values())
        .filter((a) => onComputer(a) || frames.has(a.product) || a.product === selected)
        .sort((x, y) => x.name.localeCompare(y.name));
      const live = list.filter((a) => a.running);
      const rest = list.filter((a) => !a.running);
      const spec = {
        key: (a: StageApp) => a.product,
        create: (a: StageApp) => {
          const el = h('button', { class: 'fb-stage-tab', type: 'button', role: 'tab' },
            appIcon(a.product, a.name, 16, { cls: 'fb-stage-tab-dot', eager: true }),
            h('span', { class: 'fb-stage-tab-name' }),
            h('span', { class: 'fb-stage-leds', 'aria-hidden': 'true' }, h('i', { 'data-led': 'engine' }), h('i', { 'data-led': 'window' })));
          fillTab(el, a);
          return el;
        },
        update: fillTab,
      };
      const carry = (from: HTMLElement, to: HTMLElement, items: StageApp[]): void => {
        for (const a of items) {
          const node = Array.from(from.children).find((c) => (c as HTMLElement).dataset.key === a.product) as HTMLElement | undefined;
          if (!node) continue;
          const focused = document.activeElement === node;
          to.appendChild(node);
          if (focused) node.focus();
        }
      };
      carry(restSet, liveSet, live);
      carry(liveSet, restSet, rest);
      keyed(liveSet, live, spec);
      keyed(restSet, rest, spec);
      setText(liveCount, live.length);
      setText(restCount, rest.length);
      setAttr(tabs, 'data-empty', list.length ? null : '');
      if (stood && chosenTab()?.parentElement !== stood) tabInView();
    };

    const paint = (): void => {
      const a = current();
      if (pick.value !== '') pick.value = '';
      paintTabs();
      setAttr(who, 'data-product', a?.product ?? null);
      setAttr(card, 'data-product', a?.product ?? null);
      setAttr(dot, 'data-on', a?.running ? (a.ready || ownWindow(a) ? '1' : 'wait') : '0');
      setText(whoName, a?.name ?? 'Test stage');
      const shownAt = a?.running && a.ready && a.address ? plainOf(a).replace(/^https?:\/\//, '').replace(/\/$/, '') : '';
      setText(addr, shownAt);
      setAttr(addr, 'title', shownAt ? `The window's own address: ${plainOf(a as StageApp)}` : null);
      show(addr, shownAt !== '');
      const relayAt = a?.address && originOf(a.address) !== originOf(a.outside) ? originOf(a.address).replace(/^https?:\/\//, '') : '';
      show(relay, relayAt !== '');
      setAttr(relay, 'title', relayAt ? `FormBench shows this window through its own relay on ${relayAt}, which adds the guide. The app itself is unchanged.` : null);
      setText(whereText, a ? (shownAt ? whereShort(a) : where(a)) : listed ? 'Choose an app to test.' : 'Looking for Form apps on this computer.');
      setAttr(whereText, 'title', a ? [where(a), ...a.frame.notes].join('\n') : null);
      for (const [id] of frames) {
        const x = apps.get(id);
        if (!x || !x.running || !embeddable(x) || !sameWindow(frames.get(id)?.base ?? '', baseOf(x.address))) drop(id);
      }
      const held = a && embeddable(a) && !awaitingClaim(a) ? hold(a) : undefined;
      for (const [id, item] of frames) setAttr(item.frame, 'data-on', id === selected && item.loaded ? '' : null);
      show(card, !(held && held.loaded));
      paintCard(a, held);
      btnRun.disabled = !a || a.running || !a.can_start;
      btnReload.disabled = !held;
      btnOutside.disabled = !a?.address;
      btnStop.disabled = !a?.started_by_formbench || Boolean(a.run?.stopping);
      paintBridge(held);
      paintRows();
      paintDetail();
      paintWalk(a);
      paintVersion(a);
    };

    const loadSession = async (product: string): Promise<void> => {
      const v = clean(version.value);
      if (!product || !v) {
        paint();
        return;
      }
      const probes = rowsOf.get(product)?.rows.map((r) => r.id);
      if (!probes) return;
      try {
        const page = await cmd<Page<SessionDTO>>('sessions.list', { mine: true, product, status: 'open', limit: 50 });
        const open = page.items.filter((s) => clean(s.release) === v && s.mode === 'manual' && s.rows_total >= probes.length);
        for (const s of open) {
          const got = await cmd<SessionDetailDTO>('sessions.get', { session: s.id });
          const scope = new Set(got.rows.map((r) => r.id));
          if (!probes.every((id) => scope.has(id))) continue;
          sessions.set(sessionKey(product, v), s.id);
          const map = recorded.get(sessionKey(product, v)) ?? new Map<string, Observed>();
          for (const r of got.rows) if (r.result) map.set(r.id, r.result.observed);
          recorded.set(sessionKey(product, v), map);
          return;
        }
      } catch {
        return;
      } finally {
        if (product === selected) paint();
      }
    };

    const loadRows = async (product: string): Promise<void> => {
      if (rowsOf.has(product)) return;
      try {
        const c = await cmd<StageComparison>('comparisons.get', { product });
        const rows = (c.rows ?? []).filter((r) => r.probe && ((r.probe.steps ?? '') !== '' || (r.probe.guide?.steps ?? []).length > 0 ||(r.probe.commands ?? []).length > 0 || (r.probe.targets ?? []).length > 0));
        const categories = new Map((c.categories ?? []).map((cat) => [String(cat.id), cat.name]));
        rowsOf.set(product, { rows, categories, tested: c.tested?.[product]?.version ?? c.tested_version ?? '', error: '' });
      } catch (err) {
        rowsOf.set(product, { rows: [], categories: new Map(), tested: '', error: (err as Error).message });
      }
      if (product !== selected) return;
      const info = rowsOf.get(product);
      const v = versions.get(product);
      if (!version.value && info?.tested && !v?.touched) {
        version.value = info.tested;
        versions.set(product, { value: info.tested, touched: false });
      }
      void loadSession(product);
      const asked = wantRow !== '' && rowsNow().some((r) => r.id === wantRow);
      if (asked) activeRow = wantRow;
      wantRow = '';
      if (!rowsNow().some((r) => r.id === activeRow)) activeRow = firstOpen();
      paint();
      if (asked) reveal(activeRow);
      void highlight(undefined, true);
    };

    const reveal = (id: string): void => {
      const li = rowsList.querySelector<HTMLElement>(`:scope > [data-key="${CSS.escape(id)}"]`);
      if (!li) return;
      const box = rowsList.getBoundingClientRect();
      const at = li.getBoundingClientRect();
      const pad = 12;
      if (at.top < box.top + pad || at.bottom > box.bottom) rowsList.scrollTop += at.top - box.top - pad;
    };

    const firstOpen = (): string => {
      const rec = recordedNow();
      return (rowsNow().find((r) => !rec.has(r.id)) ?? rowsNow()[0])?.id ?? '';
    };

    const highlight = async (which?: { kind: 'target' | 'command'; id: string }, auto = false): Promise<void> => {
      const held = frames.get(selected);
      const row = rowsNow().find((r) => r.id === activeRow);
      if (!held?.bridge || walk.on) return;
      if (auto && row?.probe?.guide?.steps?.length) {
        void held.bridge.call(held.status === 'on' ? 'ui.highlight' : 'guide.clear', { clear: true }).catch(() => undefined);
        return;
      }
      if (held.status !== 'on') {
        const one = row && held.guide ? which ?? targetsOf(row)[0] : undefined;
        if (!held.guide) return;
        if (!row || !one) {
          void held.bridge.call('guide.clear').catch(() => undefined);
          return;
        }
        const find = one.kind === 'command' ? { cmd: one.id } : SELECTOR.test(one.id) ? { css: one.id } : { target: one.id };
        try {
          const got = await held.bridge.call<GuideShown>('guide.step', { step: { do: 'look', find, say: row.feature }, n: 1, of: 1, title: row.feature, enlarge: 1 / fitted.scale() }, 12000);
          if (!got.shown && !which) void held.bridge.call('guide.clear').catch(() => undefined);
          if (activeRow === row.id) setText(dMsg, got.shown ? `Pointed at it in ${apps.get(held.product)?.name ?? 'the app'}.` : which ? got.reason ?? '' : '');
        } catch {
          return;
        }
        return;
      }
      if (!row) {
        void held.bridge.call('ui.highlight', { clear: true }).catch(() => undefined);
        return;
      }
      const pickOne = which ?? targetsOf(row)[0];
      if (!pickOne) {
        void held.bridge.call('ui.highlight', { clear: true }).catch(() => undefined);
        setText(dMsg, 'This check names no control or command to point at; follow the steps.');
        return;
      }
      const product = selected;
      const rowId = row.id;
      try {
        await held.bridge.call('ui.highlight', { [pickOne.kind]: pickOne.id, label: row.feature });
        if (walk.on) void held.bridge.call('ui.highlight', { clear: true }).catch(() => undefined);
        missing.delete(`${product}|${pickOne.kind}:${pickOne.id}`);
        if (activeRow === rowId) setText(dMsg, `Pointed at ${pickOne.id} in ${held.hello?.product ?? 'the app'}.`);
      } catch (err) {
        const e = err as BridgeError;
        if (e.code === NOT_IN_VERSION) {
          missing.add(`${product}|${pickOne.kind}:${pickOne.id}`);
          if (activeRow === rowId) setText(dMsg, `${pickOne.id} does not exist in this version of ${apps.get(product)?.name ?? 'the app'}. You can still record what you see.`);
        } else if (activeRow === rowId) {
          setText(dMsg, `${apps.get(product)?.name ?? 'The app'} could not point at ${pickOne.id}: ${e.message}`);
        }
      }
      if (product === selected) paintDetail();
    };

    const onRan = (product: string, ran: CommandRan, trusted: boolean): void => {
      if (product === selected && walk.on) walk.ran(ran, trusted);
      if (!trusted) return;
      const list = rowsOf.get(product)?.rows ?? [];
      for (const row of list) if ((row.probe?.commands ?? []).includes(ran.command)) seen.set(row.id, ran);
      if (product !== selected) return;
      setText(ranText, `Last command in ${apps.get(product)?.name ?? 'the app'}: ${ran.command}${ran.ok ? '' : ' (failed)'} via ${ran.via}`);
      paintRows();
      paintDetail();
    };

    const choose = (id: string): void => {
      if (id === selected) return;
      walk.stop();
      const before = frames.get(selected);
      if (before?.bridge && before.status === 'on') void before.bridge.call('ui.highlight', { clear: true }).catch(() => undefined);
      selected = id;
      store(id);
      const a = apps.get(id);
      const v = versions.get(id);
      const tested = rowsOf.get(id)?.tested ?? '';
      const next = v?.value ?? a?.installed?.version ?? tested;
      if (version.value !== next) version.value = next;
      if (!v && next) versions.set(id, { value: next, touched: false });
      activeRow = rowsNow().some((r) => r.id === activeRow) ? activeRow : firstOpen();
      setText(dMsg, '');
      setText(ranText, '');
      paint();
      tabInView();
      if (id) {
        void loadRows(id);
        void loadSession(id);
      }
    };

    const refresh = async (): Promise<void> => {
      let list: StageApp[];
      try {
        list = await cmd<StageApp[]>('stage.apps');
      } catch {
        return;
      }
      const fresh = !listed;
      listed = true;
      for (const a of list) {
        noteApp(a);
        const v = versions.get(a.product);
        if (!a.version || v?.touched || v?.value === a.version || frames.get(a.product)?.hello) continue;
        versions.set(a.product, { value: a.version, touched: false });
        if (a.product !== selected) continue;
        version.value = a.version;
        void loadSession(selected);
      }
      if (fresh) {
        const sorted = list.slice().sort((x, y) => x.name.localeCompare(y.name));
        for (const a of sorted) (onComputer(a) ? groupHere : groupElse).appendChild(h('option', { value: a.product, text: a.name }));
        show(groupHere, groupHere.childElementCount > 0);
        const want = selected || stored();
        selected = '';
        if (want && apps.has(want)) choose(want);
        else paint();
        return;
      }
      paint();
    };

    const ensureSession = async (product: string, v: string): Promise<number> => {
      const key = sessionKey(product, v);
      const have = sessions.get(key);
      if (have) return have;
      const ids = (rowsOf.get(product)?.rows ?? []).map((r) => r.id);
      const got = await cmd<SessionDetailDTO>('sessions.start', {
        product, release: v, mode: 'manual', rows: ids,
        environment: { os: detectOS() || undefined, notes: 'FormBench test stage' },
      });
      sessions.set(key, got.session.id);
      const map = recorded.get(key) ?? new Map<string, Observed>();
      for (const r of got.rows) if (r.result) map.set(r.id, r.result.observed);
      recorded.set(key, map);
      return got.session.id;
    };

    pick.addEventListener('change', () => {
      const id = pick.value;
      pick.value = '';
      if (id) choose(id);
    });
    tabs.addEventListener('click', (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('.fb-stage-tab')?.dataset.key;
      if (id) choose(id);
    });
    tabs.addEventListener('keydown', (e) => {
      const all = Array.from(tabs.querySelectorAll<HTMLElement>('.fb-stage-tab'));
      const at = all.findIndex((t) => t.dataset.key === selected);
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      const jump = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
      if (!all.length || (!step && jump < 0)) return;
      e.preventDefault();
      const next = all[jump >= 0 ? jump : (at + step + all.length) % all.length];
      const id = next?.dataset.key;
      if (!id) return;
      choose(id);
      next.focus();
    });
    version.addEventListener('change', () => {
      versions.set(selected, { value: version.value.trim(), touched: true });
      paint();
      void loadSession(selected);
    });
    rowsList.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.fb-stage-row')?.parentElement;
      const id = btn?.dataset.key;
      if (!id || id === activeRow) return;
      notes.set(activeRow, note.value);
      activeRow = id;
      const keep = notes.get(id) ?? '';
      if (note.value !== keep) note.value = keep;
      setText(dMsg, '');
      paint();
      reveal(id);
      void highlight();
    });
    dTargets.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.fb-stage-target');
      const kind = btn?.dataset.kind;
      const id = btn?.dataset.id;
      if (!btn || !id || (kind !== 'target' && kind !== 'command')) return;
      if (frames.get(selected)?.status !== 'on' && !frames.get(selected)?.guide) {
        setText(dMsg, 'The app window is not connected to FormBench, so it cannot point at anything.');
        return;
      }
      void highlight({ kind, id });
    });
    note.addEventListener('input', () => notes.set(activeRow, note.value));
    btnRecord.addEventListener('click', () => {
      const product = selected;
      const row = rowsNow().find((r) => r.id === activeRow);
      if (!row || recording) return;
      const v = versionNow();
      if (!v) {
        toast('Enter the version you are testing first.', 'fault');
        version.focus();
        return;
      }
      if (!outcome) {
        toast('Choose Works, Partial, Broken, Missing or Skip.', 'fault');
        return;
      }
      const chosen = outcome;
      const was = seen.get(row.id);
      const text = [note.value.trim(), was ? `FormBench saw ${was.command} run${was.ok ? '' : ' and fail'} via ${was.via} during this check.` : '']
        .filter(Boolean).join('\n\n');
      recording = true;
      void busy(btnRecord, async () => {
        try {
          const session = await ensureSession(product, v);
          await cmd('sessions.record', { session, row: row.id, observed: chosen, note: text || undefined, command_seen: Boolean(was?.ok) });
          recorded.get(sessionKey(product, v))?.set(row.id, chosen);
          notes.delete(row.id);
          toast(`Recorded ${row.feature}: ${OUTCOMES.find((o) => o.value === chosen)?.label}.`, 'ok');
          if (product === selected && activeRow === row.id) {
            const next = rowsNow().find((r) => !recordedNow().has(r.id));
            if (next) {
              activeRow = next.id;
              note.value = notes.get(next.id) ?? '';
              setText(dMsg, '');
              void highlight(undefined, true);
            }
          }
          paint();
          reveal(activeRow);
        } catch (err) {
          toast((err as Error).message, 'fault');
        } finally {
          recording = false;
        }
      });
    });
    btnInstall.addEventListener('click', () => {
      const a = current();
      if (!a) return;
      void busy(btnInstall, async () => {
        try {
          const got = await cmd<StageInstall>('stage.install', { product: a.product, confirm: true });
          toast(got.opened ? `FormPortal is opening ${a.name}'s page. Install it there, then press Start and open.` : got.next, got.opened ? 'ok' : 'info');
        } catch (err) {
          toast((err as Error).message, 'fault');
        }
      });
    });
    const start = (button: HTMLButtonElement): void => {
      const a = current();
      if (!a) return;
      void busy(button, async () => {
        try {
          const got = await cmd<StageOpen>('stage.open', { product: a.product });
          noteApp(got);
          if (got.next && (got.opens_here || !got.why)) toast(got.next, 'info');
          paint();
        } catch (err) {
          toast((err as Error).message, 'fault');
        }
      }).finally(paint);
    };
    btnStart.addEventListener('click', () => start(btnStart));
    btnRun.addEventListener('click', () => start(btnRun));
    const outside = (): void => {
      const a = current();
      if (!a?.address) return;
      let url = plainOf(a);
      const claim = claims.get(a.product);
      if (claim !== undefined && !frames.has(a.product) && SECRET.test(a.outside)) {
        usedClaims.add(claim);
        claims.delete(a.product);
        url = a.outside;
      }
      if (url) window.open(url, '_blank', 'noopener');
    };
    btnOutside.addEventListener('click', outside);
    btnCardOutside.addEventListener('click', outside);
    btnReload.addEventListener('click', () => {
      const held = frames.get(selected);
      if (held) reload(held);
    });
    btnStop.addEventListener('click', () => {
      const a = current();
      if (!a) return;
      void busy(btnStop, async () => {
        try {
          await cmd('stage.stop', { product: a.product });
          await refresh();
        } catch (err) {
          toast((err as Error).message, 'fault');
        }
      });
    });

    btnWalk.addEventListener('click', () => {
      const a = current();
      if (!a || !versionNow()) {
        toast('Enter the version you are testing first.', 'fault');
        version.focus();
        return;
      }
      walk.start(rowsList.querySelector('[data-open]') && !recordedNow().has(activeRow) ? activeRow : undefined);
      paint();
      if (!a.running && a.can_start && (a.ports.engine || a.ports.window)) start(btnWalk);
    });
    events.on('stage.ran', (e) => {
      const product = String(e.product ?? '');
      if (frames.get(product)?.hello) return;
      onRan(product, { command: String(e.command ?? ''), ok: e.ok !== false, via: String(e.via ?? 'relay'), at: String(e.at ?? '') }, false);
    });
    document.addEventListener('paste', (e) => {
      if (walk.el.offsetParent !== null && walk.paste(e.clipboardData)) e.preventDefault();
    });

    let timer = 0;
    const tick = (): void => {
      void refresh().finally(() => {
        if (timer) timer = window.setTimeout(tick, POLL);
      });
    };
    startPolling = () => {
      if (timer) return;
      timer = window.setTimeout(tick, POLL);
      void refresh();
    };
    stopPolling = () => {
      window.clearTimeout(timer);
      timer = 0;
    };
    chooseApp = (id: string) => {
      if (listed && apps.has(id)) choose(id);
      else if (id) selected = id;
    };
    openRow = (id: string) => {
      dock.setOpen(true);
      const li = rowsList.querySelector<HTMLElement>(`:scope > [data-key="${CSS.escape(id)}"]`);
      if (!rowsOf.has(selected) || !li) {
        wantRow = rowsOf.has(selected) ? '' : id;
        return;
      }
      if (id !== activeRow) {
        notes.set(activeRow, note.value);
        activeRow = id;
        const keep = notes.get(id) ?? '';
        if (note.value !== keep) note.value = keep;
        setText(dMsg, '');
        paint();
        void highlight();
      }
      reveal(id);
    };
    paint();
  },
  enter(ctx) {
    here = true;
    const want = ctx.query.get('app');
    if (want) chooseApp(want);
    const row = ctx.query.get('row');
    if (row) openRow(row);
    startPolling();
  },
  leave() {
    here = false;
    lendSidebar(false);
    stopPolling();
  },
});

let startPolling = (): void => undefined;
let stopPolling = (): void => undefined;
let chooseApp = (_id: string): void => undefined;
let openRow = (_id: string): void => undefined;
