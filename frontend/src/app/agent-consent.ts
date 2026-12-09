import { h } from '../ui/dom';
import { openDialog, type DialogHandle } from '../ui/overlay';

type Choice = 'deny' | 'once' | 'always';

interface AgentRequest {
  id: string;
  command: string;
  what: string;
  notes: string[];
  offers: Choice[];
  expires: number;
}

const STORE = 'formbench-window-key';
const POLL_MS = 1000;
const CLAIM_EVERY = 10;
let key = '';
let polling = false;
let misses = 0;
const answered = new Set<string>();
let open: { id: string; dialog: DialogHandle } | null = null;
const queue: AgentRequest[] = [];

function remember(value: string): void {
  key = value;
  try { sessionStorage.setItem(STORE, value); } catch { return; }
}

function remembered(): string {
  try { return sessionStorage.getItem(STORE) ?? ''; } catch { return ''; }
}

async function claim(): Promise<{ key: string; header: string } | null> {
  const res = await fetch('/api/window/key', { method: 'POST', credentials: 'same-origin' });
  if (!res.ok) return null;
  const body = await res.json() as { key?: unknown; header?: unknown };
  return typeof body.key === 'string' && typeof body.header === 'string' ? { key: body.key, header: body.header } : null;
}

async function send(id: string, choice: Choice, header: string): Promise<void> {
  await fetch(`/api/agent/consent/${encodeURIComponent(id)}`, {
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
  const answer = (choice: Choice) => () => { done = true; answered.add(r.id); void send(r.id, choice, header); };
  const body = h('div', null,
    h('p', { class: 'dialog-text', text: `An outside agent asked to ${r.what}. The agent's own name is not shown because any program can claim one.` }),
    r.notes.length ? h('ul', { class: 'dialog-text' }, r.notes.map((line) => h('li', { text: line }))) : null);
  const dialog = openDialog({
    title: 'Allow an outside agent to change FormBench?',
    body,
    actions: [
      { label: 'Deny', onClick: answer('deny') },
      { label: 'Allow once', onClick: answer('once') },
      { label: 'Always allow this action', primary: true, onClick: answer('always') },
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
  const res = await fetch('/api/agent/consent', { credentials: 'same-origin', headers: { [header]: key } }).catch(() => null);
  if (res?.status === 403) {
    key = '';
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

export async function startAgentConsent(): Promise<void> {
  const header = 'x-formbench-window-key';
  key = remembered();
  if (!key) {
    const res = await fetch('/api/window/key', { method: 'POST', credentials: 'same-origin' }).catch(() => null);
    if (res?.status === 404) return;
    const body = res?.ok ? await res.json() as { key?: unknown } : {};
    if (typeof body.key === 'string' && body.key) remember(body.key);
  }
  window.setInterval(() => { void poll(header); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(header); });
  void poll(header);
}
