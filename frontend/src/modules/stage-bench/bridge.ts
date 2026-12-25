import type { BridgeHello, CommandRan, GuideEvent } from './types';

export const NOT_IN_VERSION = -32003;
const CALL_WAIT = 4000;
const HELLO_EVERY = 600;
const HELLO_TRIES = 15;
const HELLO_MAX = 8000;

export class BridgeError extends Error {
  constructor(readonly code: number, message: string) {
    super(message);
  }
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: BridgeError) => void;
  timer: number;
}

export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function withNonce(address: string, nonce: string): string {
  return `${address}${address.includes('#') ? '&' : '#'}formbench=${nonce}`;
}

export function enterFrame(frame: HTMLIFrameElement, address: string, nonce: string): void {
  frame.name = `formbench=${nonce}`;
  try {
    if (frame.contentWindow) frame.contentWindow.name = frame.name;
  } catch {
    frame.name = '';
  }
  frame.src = withNonce(address, nonce);
}

export class StageBridge {
  readonly origin: string;
  private seq = 0;
  private pending = new Map<string, Pending>();
  private closed = false;
  private readonly listener: (e: MessageEvent) => void;

  constructor(private readonly frame: HTMLIFrameElement, address: string, readonly nonce: string, private readonly onRan: (ran: CommandRan) => void, private readonly onGuide?: (e: GuideEvent) => void) {
    this.origin = new URL(address).origin;
    this.listener = (e) => this.receive(e);
    window.addEventListener('message', this.listener);
  }

  private receive(e: MessageEvent): void {
    if (this.closed || e.source !== this.frame.contentWindow || e.origin !== this.origin) return;
    const data = e.data as { formbench?: number; id?: string; result?: unknown; error?: { code?: number; message?: string }; event?: string; data?: unknown };
    if (!data || typeof data !== 'object' || data.formbench !== 1) return;
    if (typeof data.id === 'string') {
      const wait = this.pending.get(data.id);
      if (!wait) return;
      this.pending.delete(data.id);
      window.clearTimeout(wait.timer);
      if (data.error) wait.reject(new BridgeError(Number(data.error.code ?? 0), String(data.error.message ?? 'The app refused the request.')));
      else wait.resolve(data.result);
      return;
    }
    if (typeof data.event === 'string' && data.event.startsWith('guide.')) {
      const got = (data.data && typeof data.data === 'object' ? data.data : {}) as Record<string, unknown>;
      this.onGuide?.({ name: data.event, n: Number(got.n ?? 0), how: String(got.how ?? ''), reason: String(got.reason ?? '') });
      return;
    }
    if (data.event === 'command.ran' && data.data && typeof data.data === 'object') {
      const ran = data.data as Partial<CommandRan>;
      if (typeof ran.command === 'string') this.onRan({ command: ran.command, ok: ran.ok !== false, via: String(ran.via ?? 'window'), at: String(ran.at ?? new Date().toISOString()) });
    }
  }

  call<T>(method: string, params: Record<string, unknown> = {}, wait = CALL_WAIT): Promise<T> {
    const target = this.frame.contentWindow;
    if (this.closed || !target) return Promise.reject(new BridgeError(0, 'The app window is closed.'));
    const id = `fb${++this.seq}`;
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new BridgeError(0, 'The app did not answer.'));
      }, wait);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      target.postMessage({ formbench: 1, id, method, params, nonce: this.nonce }, this.origin);
    });
  }

  async guide(tries = 40): Promise<boolean> {
    for (let i = 0; i < tries && !this.closed && this.frame.contentWindow; i++) {
      try {
        await this.call<unknown>('guide.hello', {}, HELLO_EVERY);
        return true;
      } catch (err) {
        if ((err as BridgeError).code) return false;
      }
    }
    return false;
  }

  async hello(onSlow?: () => void): Promise<BridgeHello | null> {
    let wait = HELLO_EVERY;
    for (let i = 0; !this.closed && this.frame.contentWindow; i++) {
      if (i === HELLO_TRIES) onSlow?.();
      try {
        return await this.call<BridgeHello>('bench.hello', { nonce: this.nonce }, wait);
      } catch (err) {
        if ((err as BridgeError).code) throw err;
      }
      if (i >= HELLO_TRIES) wait = Math.min(Math.round(wait * 1.5), HELLO_MAX);
    }
    return null;
  }

  close(): void {
    this.closed = true;
    window.removeEventListener('message', this.listener);
    for (const wait of this.pending.values()) window.clearTimeout(wait.timer);
    this.pending.clear();
  }
}
