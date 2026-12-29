import { h } from '../ui/dom';
import { events } from '../engine/client';
import { BASE } from './base';
import { navigate } from './router';
import { setWindowKey } from './window-key';
import { openDialog, type DialogHandle } from '../ui/overlay';

type Choice = 'deny' | 'once' | 'always';

interface AgentRequest {
  id: string;
  command: string;
  what: string;
  notes: string[];
  offers: Choice[];
  expires: number;
  owner?: boolean;
  title?: string;
  yes?: string;
}

const STORE = 'formbench-window-key';
const CODE_STORE = 'formbench-claim-code';
const CLAIM = /(?:^#|&)claim=([A-Za-z0-9_-]{16,200})(?:&|$)/;
const POLL_MS = 1000;
const CLAIM_EVERY = 10;
const SETTLE_MS = 800;
let key = '';
let polling = false;
let misses = 0;
const answered = new Set<string>();
let open: { id: string; dialog: DialogHandle } | null = null;
const queue: AgentRequest[] = [];

function remember(value: string): void {
  key = value;
  setWindowKey(value);
  try { sessionStorage.setItem(STORE, value); } catch { return; }
}

function remembered(): string {
  try { return sessionStorage.getItem(STORE) ?? ''; } catch { return ''; }
}

/** The desktop shell hands the key over before the page loads; a browser window brings the launcher's claim code in its address. */
function takeGiven(): string {
  const holder = window as unknown as { __FORMBENCH_WINDOW_KEY?: unknown };
  const given = holder.__FORMBENCH_WINDOW_KEY;
  delete holder.__FORMBENCH_WINDOW_KEY;
  return typeof given === 'string' ? given : '';
}

function takeCode(): string {
  const found = CLAIM.exec(location.hash);
  if (found) {
    history.replaceState(history.state, '', location.pathname + location.search);
    try { sessionStorage.setItem(CODE_STORE, found[1]); } catch { return found[1]; }
    return found[1];
  }
  try { return sessionStorage.getItem(CODE_STORE) ?? ''; } catch { return ''; }
}

const given = takeGiven();
const code = takeCode();

async function claim(): Promise<{ key: string; header: string } | null> {
  if (!code) return null;
  const res = await fetch(`${BASE}/api/window/key`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) return null;
  const body = await res.json() as { key?: unknown; header?: unknown };
  return typeof body.key === 'string' && typeof body.header === 'string' ? { key: body.key, header: body.header } : null;
}

async function send(id: string, choice: Choice, header: string): Promise<void> {
  await fetch(`${BASE}/api/agent/consent/${encodeURIComponent(id)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', [header]: key },
    body: JSON.stringify({ answer: choice }),
  }).catch(() => undefined);
}

function show(header: string): void {
  if (open || !queue.length) return;
  const r = queue[0];
  let done = false;
  const since = performance.now();
  const answer = (choice: Choice) => (): boolean => {
    if (performance.now() - since < SETTLE_MS) return true;
    done = true;
    answered.add(r.id);
    void send(r.id, choice, header);
    return false;
  };
  const told = r.owner
    ? `The command line on this computer asks to ${r.what}. If you did not start this yourself, a program did, for example an agent in a terminal: then choose Deny.`
    : `An outside agent asked to ${r.what}. The agent's own name is not shown because any program can claim one.`;
  const body = h('div', null,
    h('p', { class: 'dialog-text', text: told }),
    r.notes.length ? h('ul', { class: 'dialog-text dialog-facts' }, r.notes.map((line) => h('li', { text: line }))) : null);
  const dialog = openDialog({
    title: r.owner && r.title ? r.title : 'Allow an outside agent to change FormBench?',
    body,
    actions: [
      { label: 'Deny', onClick: answer('deny') },
      { label: r.owner && r.yes ? r.yes : 'Allow once', primary: !r.offers.includes('always'), onClick: answer('once') },
      ...(r.offers.includes('always') ? [{ label: 'Always allow this tool', primary: true, onClick: answer('always') }] : []),
    ],
    onClose: () => {
      if (!done && !answered.has(r.id)) {
        answered.add(r.id);
        void send(r.id, 'deny', header);
      }
      const at = queue.findIndex((x) => x.id === r.id);
      if (at >= 0) queue.splice(at, 1);
      open = null;
      show(header);
    },
  });
  open = { id: r.id, dialog };
  dialog.el.tabIndex = -1;
  dialog.el.style.outline = 'none';
  dialog.el.focus({ preventScroll: true });
}

async function poll(header: string): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    await pollOnce(header);
  } finally {
    polling = false;
  }
}

async function pollOnce(header: string): Promise<void> {
  if (!key) {
    misses += 1;
    if (misses % CLAIM_EVERY !== 1) return;
    const got = await claim().catch(() => null);
    if (got) remember(got.key);
    return;
  }
  const res = await fetch(`${BASE}/api/agent/consent`, { credentials: 'same-origin', headers: { [header]: key } }).catch(() => null);
  if (res?.status === 403) {
    key = '';
    setWindowKey('');
    misses = 0;
    return;
  }
  if (!res?.ok) return;
  const body = await res.json() as { requests?: AgentRequest[] };
  const now = (body.requests ?? []).filter((r) => !answered.has(r.id));
  const ids = new Set(now.map((r) => r.id));
  for (let i = queue.length - 1; i >= 0; i -= 1) if (!ids.has(queue[i].id)) queue.splice(i, 1);
  if (open && !ids.has(open.id)) open.dialog.close();
  for (const r of now) if (!queue.some((q) => q.id === r.id)) queue.push(r);
  show(header);
}

export async function alwaysAllowed(): Promise<string[] | null> {
  if (!key) return null;
  const res = await fetch(`${BASE}/api/agent/consent`, { credentials: 'same-origin', headers: { 'x-formbench-window-key': key } }).catch(() => null);
  if (!res?.ok) return null;
  const body = await res.json().catch(() => ({})) as { always?: unknown };
  return Array.isArray(body.always) ? body.always.filter((c): c is string => typeof c === 'string') : [];
}

export async function startAgentConsent(): Promise<void> {
  const header = 'x-formbench-window-key';
  key = given || remembered();
  if (given) remember(given);
  else setWindowKey(key);
  events.on('stage.show', (e) => { if (typeof e.product === 'string') navigate(`/stage?app=${encodeURIComponent(e.product)}`); });
  if (!key && !code) return;
  window.setInterval(() => { void poll(header); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(header); });
  void poll(header);
}
