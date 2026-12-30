import type { SuggestionDTO } from '../../engine/types';

const WAIT = 600;

export interface Jot {
  note: string;
  suggestion: SuggestionDTO;
}

export type JotPatch = Partial<Jot>;

export interface Jots {
  get(key: string): Jot;
  fill(key: string, note: string | undefined, suggestion: SuggestionDTO | null | undefined): void;
  put(key: string, patch: JotPatch): void;
  along<T>(key: string, work: (jot: Jot) => Promise<T>): Promise<T>;
  forget(start: string): void;
  flush(): Promise<void>;
  leave(write: (key: string, patch: JotPatch) => void): void;
}

interface Held extends Jot {
  dirty: Set<keyof Jot>;
  going: Set<keyof Jot>;
  sending: Set<keyof Jot>;
  timer: number;
  busy: Promise<void>;
}

export function makeJots(save: (key: string, patch: JotPatch) => Promise<void>, failed: (err: Error) => void): Jots {
  const all = new Map<string, Held>();

  const held = (key: string): Held => {
    let found = all.get(key);
    if (!found) {
      found = { note: '', suggestion: { kind: 'improve', text: '' }, dirty: new Set(), going: new Set(), sending: new Set(), timer: 0, busy: Promise.resolve() };
      all.set(key, found);
    }
    return found;
  };

  const send = (key: string): Promise<void> => {
    const item = held(key);
    window.clearTimeout(item.timer);
    item.timer = 0;
    item.busy = item.busy.then(async () => {
      if (!item.dirty.size) return;
      const parts = [...item.dirty];
      const patch: JotPatch = {};
      if (parts.includes('note')) patch.note = item.note;
      if (parts.includes('suggestion')) patch.suggestion = { ...item.suggestion };
      item.dirty.clear();
      for (const part of parts) {
        item.going.add(part);
        item.sending.add(part);
      }
      try {
        await save(key, patch);
      } catch (err) {
        for (const part of parts) item.dirty.add(part);
        failed(err as Error);
      } finally {
        item.going.clear();
        item.sending.clear();
      }
    });
    return item.busy;
  };

  return {
    get: (key) => {
      const { note, suggestion } = held(key);
      return { note, suggestion: { ...suggestion } };
    },
    fill(key, note, suggestion) {
      const item = held(key);
      if (!item.dirty.has('note') && !item.going.has('note')) item.note = note ?? '';
      if (!item.dirty.has('suggestion') && !item.going.has('suggestion')) item.suggestion = suggestion ? { kind: suggestion.kind, text: suggestion.text } : { kind: 'improve', text: '' };
    },
    put(key, patch) {
      const item = held(key);
      if (patch.note !== undefined && patch.note !== item.note) {
        item.note = patch.note;
        item.dirty.add('note');
      }
      if (patch.suggestion !== undefined && (patch.suggestion.text !== item.suggestion.text || patch.suggestion.kind !== item.suggestion.kind)) {
        if (patch.suggestion.text.trim() || item.suggestion.text.trim()) item.dirty.add('suggestion');
        item.suggestion = { ...patch.suggestion };
      }
      if (!item.dirty.size) return;
      window.clearTimeout(item.timer);
      item.timer = window.setTimeout(() => void send(key), WAIT);
    },
    along(key, work) {
      const item = held(key);
      const done = item.busy.then(async () => {
        window.clearTimeout(item.timer);
        item.timer = 0;
        const parts = [...item.dirty];
        item.dirty.clear();
        for (const part of ['note', 'suggestion'] as const) item.going.add(part);
        try {
          return await work({ note: item.note, suggestion: { ...item.suggestion } });
        } catch (err) {
          for (const part of parts) item.dirty.add(part);
          throw err;
        } finally {
          item.going.clear();
        }
      });
      item.busy = done.then(() => undefined, () => undefined);
      return done;
    },
    forget(start) {
      for (const [key, item] of all) {
        if (!key.startsWith(start)) continue;
        window.clearTimeout(item.timer);
        all.delete(key);
      }
    },
    async flush() {
      await Promise.all([...all.entries()].filter(([, item]) => item.dirty.size || item.timer).map(([key]) => send(key)));
      await Promise.all([...all.values()].map((item) => item.busy));
    },
    leave(write) {
      for (const [key, item] of all) {
        const parts = new Set([...item.dirty, ...item.sending]);
        if (parts.size) write(key, { ...(parts.has('note') ? { note: item.note } : {}), ...(parts.has('suggestion') ? { suggestion: { ...item.suggestion } } : {}) });
      }
    },
  };
}
