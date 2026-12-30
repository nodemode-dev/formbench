import { keyHeader } from '../app/window-key';
import type { PublicConfig } from './types';

export class EngineError extends Error {
  constructor(message: string, readonly command: string, readonly status: number) {
    super(message);
  }
}

interface Reply<T> {
  ok: boolean;
  command: string;
  result?: T;
  error?: string;
}

export const CLIENT_HEADER = 'x-formbench-client';

export async function cmd<T>(id: string, params: Record<string, unknown> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/commands/${encodeURIComponent(id)}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', [CLIENT_HEADER]: 'window', ...keyHeader() },
      body: JSON.stringify(params),
    });
  } catch {
    throw new EngineError('FormBench could not be reached. Check your connection and try again.', id, 0);
  }
  let body: Reply<T>;
  try {
    body = await res.json();
  } catch {
    throw new EngineError(`FormBench answered ${res.status} without JSON`, id, res.status);
  }
  if (!res.ok || !body.ok) {
    const err = new EngineError(body.error || `FormBench answered ${res.status}`, id, res.status);
    if (res.status === 401) window.dispatchEvent(new CustomEvent('fb:auth-required', { detail: { command: id, message: err.message } }));
    throw err;
  }
  return body.result as T;
}

export function lastCmd(id: string, params: Record<string, unknown>): void {
  void fetch(`/api/commands/${encodeURIComponent(id)}`, {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'content-type': 'application/json', [CLIENT_HEADER]: 'window', ...keyHeader() },
    body: JSON.stringify(params),
  }).catch(() => undefined);
}

export async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: 'same-origin', headers: { [CLIENT_HEADER]: 'window' } });
  if (!res.ok) throw new EngineError(`${url} answered ${res.status}`, url, res.status);
  return res.json() as Promise<T>;
}

export async function postJSON<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', [CLIENT_HEADER]: 'window' },
    body: JSON.stringify(body ?? {}),
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message = (data && typeof data === 'object' && ('error' in data || 'detail' in data) ? String((data as Record<string, unknown>).error ?? (data as Record<string, unknown>).detail) : '') || `${url} answered ${res.status}`;
    throw new EngineError(message, url, res.status);
  }
  return data as T;
}

let configPromise: Promise<PublicConfig> | null = null;

export function publicConfig(): Promise<PublicConfig> {
  configPromise ??= getJSON<PublicConfig>('/api/config');
  return configPromise;
}

export interface EngineEvent {
  seq: number;
  type: string;
  [key: string]: unknown;
}

type Listener = (event: EngineEvent) => void;

class EventStream {
  private socket: WebSocket | null = null;
  private listeners = new Map<string, Set<Listener>>();
  private retry = 0;
  private timer = 0;
  private started = false;

  start(): void {
    if (this.started) return;
    this.started = true;
    this.connect();
  }

  reconnect(): void {
    window.clearTimeout(this.timer);
    this.retry = 0;
    const old = this.socket;
    this.socket = null;
    if (old) {
      old.onclose = null;
      old.close();
    }
    this.connect();
  }

  on(type: string, fn: Listener): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
    return () => set?.delete(fn);
  }

  private emit(event: EngineEvent): void {
    this.listeners.get(event.type)?.forEach((fn) => fn(event));
    this.listeners.get('*')?.forEach((fn) => fn(event));
  }

  private connect(): void {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${proto}//${location.host}${import.meta.env.BASE_URL.replace(/\/+$/, '')}/api/events`);
    this.socket = socket;
    socket.onopen = () => {
      this.retry = 0;
      this.emit({ seq: 0, type: 'connection', state: 'open' });
    };
    socket.onmessage = (msg) => {
      try {
        this.emit(JSON.parse(String(msg.data)) as EngineEvent);
      } catch {
        return;
      }
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.emit({ seq: 0, type: 'connection', state: 'closed' });
      const delay = Math.min(15000, 500 * 2 ** this.retry++);
      this.timer = window.setTimeout(() => this.connect(), delay);
    };
  }
}

export const events = new EventStream();
