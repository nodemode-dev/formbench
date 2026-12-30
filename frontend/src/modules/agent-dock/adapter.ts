import { BASE } from '../../app/base';
import { keyHeader, whenKey } from '../../app/window-key';
import { EngineError } from '../../engine/client';
import type { DockAdapter, DockAgentStatus, DockChannel, DockChatEngine, DockChatEvent, DockChatStatus, DockErrorKind, DockTerminal } from '../../dock/adapter';

export type BenchAgent = 'opencode' | 'grok' | 'antigravity' | 'ollama';
type Kind = 'claude' | 'codex' | 'cursor' | BenchAgent;

export const DOCK_KEY = 'formbench-dock';
const KINDS: readonly Kind[] = ['claude', 'codex', 'opencode', 'grok', 'cursor', 'antigravity', 'ollama'];
const NO_KEY = 'The agent dock works only in the FormBench app, or in a window opened from the link the engine printed in the terminal that started it.';
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

interface EngineTerminal { id: string; title: string; alive: boolean; kind: string; cwd: string }
interface EngineProgram { installed: boolean; version: string | null; install: string; signedIn: boolean | null; note: string }

async function call<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  if (!(await whenKey(2500))) throw new EngineError(NO_KEY, path, 403);
  const res = await fetch(`${BASE}/api/dock/${path}`, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: { ...keyHeader(), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null) as (T & { detail?: unknown }) | null;
  if (!res.ok || data === null) throw new EngineError(typeof data?.detail === 'string' ? data.detail : `FormBench answered ${res.status}`, path, res.status);
  return data;
}

function record(x: EngineTerminal): DockTerminal<BenchAgent> {
  const kind = KINDS.find((k) => k === x.kind) ?? 'shell';
  return { id: x.id, title: x.title, alive: x.alive, kind, tip: x.cwd };
}

function errorKind(err: unknown): DockErrorKind | null {
  if (err instanceof TypeError) return 'unreachable';
  if (!(err instanceof EngineError)) return null;
  if (err.status === 403) return 'refused';
  if (err.status === 404 && err.message === 'Not Found') return 'oldEngine';
  return err.status === 409 && err.message.includes(' was not found. ') ? 'notInstalled' : null;
}

function channel(socket: WebSocket): DockChannel {
  let data = (_text: string | Uint8Array): void => undefined;
  let exit = (): void => undefined;
  let closed = (): void => undefined;
  socket.addEventListener('message', (e) => {
    let got: { type?: string; data?: string };
    try { got = JSON.parse(String(e.data)) as typeof got; } catch { return; }
    if (got.type === 'data') data(got.data ?? '');
    else if (got.type === 'hello') data('');
    else if (got.type === 'exit') exit();
  });
  socket.addEventListener('close', () => closed());
  const send = (message: Record<string, unknown>): void => {
    const text = JSON.stringify(message);
    if (socket.readyState === WebSocket.OPEN) socket.send(text);
    else if (socket.readyState === WebSocket.CONNECTING) socket.addEventListener('open', () => socket.send(text), { once: true });
  };
  return {
    send: (text) => send({ type: 'input', data: text }),
    resize: (cols, rows) => send({ type: 'resize', cols, rows }),
    onData: (handler) => { data = handler; },
    onExit: (handler) => { exit = handler; },
    onClose: (handler) => { closed = handler; },
    close: () => socket.close(),
  };
}

function socketTo(path: string, ticket: string): WebSocket {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return new WebSocket(`${proto}//${location.host}${BASE}/api/dock/${path}/socket?ticket=${encodeURIComponent(ticket)}`);
}

const chat: DockChatEngine = {
  status: () => call<DockChatStatus>('chat').catch((err: unknown) => {
    if (err instanceof EngineError && err.status === 403) {
      return { installed: false, version: null, signedIn: null, install: '', running: false, state: 'idle', session: null, refused: err.message };
    }
    return null;
  }),
  start: async (mode, fresh) => { await call('chat/start', { mode: mode ?? 'ask', fresh }); },
  send: async (text) => { await call('chat/send', { text }); },
  stop: async () => { await call('chat/stop', {}); },
  answer: async (id, allow) => { await call('chat/answer', { id, allow }); },
  modes: ['ask', 'auto-edits', 'plan'],
  subscribe: (handlers) => {
    let socket: WebSocket | null = null;
    let over = false;
    void call<{ ticket: string }>('chat/ticket', {}).then(({ ticket }) => {
      if (over) return;
      socket = socketTo('chat', ticket);
      socket.addEventListener('open', () => handlers.open());
      socket.addEventListener('message', (e) => {
        try { handlers.event(JSON.parse(String(e.data)) as DockChatEvent); } catch { return; }
      });
      socket.addEventListener('close', () => { if (!over) handlers.close(); });
    }).catch(() => { if (!over) handlers.close(); });
    return () => { over = true; socket?.close(); };
  },
};

export function dockChord(e: KeyboardEvent): boolean {
  return e.code === 'KeyJ' && !e.shiftKey && !e.altKey && (isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
}

export function benchDock(): DockAdapter<BenchAgent> {
  return {
    words: {
      app: 'FormBench',
      noun: 'benchmarks',
      lead: 'Ask Claude to test a Form app or to explain a grade, in the line below. It opens the app on the Stage and records what it saw; every change asks you first, and only you can submit a benchmark.',
      example: 'test FormLit, the missing features only',
    },
    strings: {
      terminal: 'Agents and terminal',
      resize: 'Resize the agent dock',
      hide: 'Hide the agent dock',
      hideTitle: 'Hide the agent dock ({chord}); programs keep running',
      toRight: 'Move the dock to the right',
      toBottom: 'Move the dock to the bottom',
      askPlaceholder: 'Ask Claude Code, for example: test FormLit, the missing features only',
      chatPlaceholder: 'Ask Claude, for example: test FormLit, the missing features only (Enter to send)',
      tourPanelBody: 'Here Claude, or another agent, can test a Form app for you. It stays out of the way until you open it.',
      tourMissingBody: 'Claude Code is the free program that does the work. The robot button here offers to install it with one click, or copy the line below into a terminal.',
      tourInstalledBody: 'The robot button here opens it; the first time, it may ask you to sign in. Codex, OpenCode, Grok Build, Cursor, Antigravity and Ollama each get a button of their own when they are on this computer, and More agents installs any that are missing.',
      tourReadyBody: 'Claude Code is installed and signed in. The robot button here opens it. Codex, OpenCode, Grok Build, Cursor, Antigravity and Ollama each get a button of their own when they are on this computer, and More agents installs any that are missing.',
    },
    placement: {
      mode: 'own',
      storage: { key: DOCK_KEY },
      sizes: { minHeight: 160, maxHeightShare: 0.7, defaultHeight: 300, minWidth: 340, maxWidthShare: 0.45, defaultWidth: 460, keepWidth: 900 },
    },
    isDockChord: () => false,
    passKey: dockChord,
    chordLabel: () => (isMac ? 'Cmd+J' : 'Ctrl+J'),
    tabs: () => ({ builtin: ['chat', 'shell', ...KINDS] }),
    classes: { iconButton: 'icon-btn', button: 'btn btn-small', primaryButton: 'btn-primary', input: 'input', select: 'input select', note: 'fine' },
    t: (_key, english) => english,
    onTheme: () => undefined,
    errors: { message: (err) => (err instanceof EngineError ? err.message : null), kind: errorKind },
    firstRun: () => !document.querySelector('.dialog-wrap'),
    terminal: {
      list: async () => (await call<{ terminals: EngineTerminal[] }>('terminals')).terminals.map(record),
      open: async (kind, o) => record(await call<EngineTerminal>('terminals', { kind, cols: o.cols, rows: o.rows, ...(o.prompt ? { prompt: o.prompt } : {}), ...(o.resume ? { resume: o.resume } : {}) })),
      restart: async (id) => { await call(`terminals/${encodeURIComponent(id)}/restart`, {}); },
      close: async (id) => { await call(`terminals/${encodeURIComponent(id)}/close`, {}); },
      channel: async (id) => {
        const { ticket } = await call<{ ticket: string }>(`terminals/${encodeURIComponent(id)}/ticket`, {});
        return channel(socketTo(`terminals/${encodeURIComponent(id)}`, ticket));
      },
      scrollback: 5000,
    },
    agentStatus: async () => {
      const now = await call<Partial<Record<Kind, EngineProgram>>>('agents');
      const out: DockAgentStatus<BenchAgent> = {};
      for (const kind of KINDS) {
        const p = now[kind];
        if (p) out[kind] = { installed: p.installed, version: p.version, install: p.install, signedIn: p.signedIn, ...(p.note ? { note: p.note } : {}) };
      }
      return out;
    },
    install: async (kind, o) => record(await call<EngineTerminal>('install', { kind, cols: o.cols, rows: o.rows })),
    chat,
    openSettings: () => { window.dispatchEvent(new CustomEvent('fb:prefs-open', { detail: { category: 'agents' } })); },
  };
}
