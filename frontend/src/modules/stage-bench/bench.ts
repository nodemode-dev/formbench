import { cmd, lastCmd } from '../../engine/client';
import type { Observed, Page, ResultDTO, ScopeGrade, SessionDetailDTO, SessionDTO, SuggestionDTO } from '../../engine/types';
import { h, setAttr, setText } from '../../ui/dom';
import { detectOS } from '../../ui/fields';
import { num } from '../../ui/format';
import { toast } from '../../ui/overlay';
import { makeJots, type Jot, type JotPatch } from '../testing/jots';
import { SCOPE_GRADES, SCOPE_WORD, asksOnly } from '../testing/scope';
import type { StageRow } from './types';

const STAGE_NOTE = 'FormBench test stage';

export type Filter = ScopeGrade | '';

interface Open {
  id: number;
  scope: Set<string>;
}

export interface Seen {
  observed: Observed;
  attachments?: number[];
  guided?: boolean;
  command_seen?: boolean;
  saw?: string;
}

export interface Bench {
  el: HTMLElement;
  filter(product: string): Filter;
  setFilter(product: string, value: Filter): void;
  rows(product: string, all: StageRow[]): StageRow[];
  paint(product: string, all: StageRow[]): void;
  gradeWord(product: string, row: StageRow): string;
  asks(product: string, row: StageRow): boolean;
  recorded(product: string, version: string): Map<string, Observed>;
  load(product: string, version: string): Promise<void>;
  record(product: string, version: string, row: string, seen: Seen): Promise<void>;
  finish(product: string, version: string): Promise<number>;
  fresh(product: string, version: string): void;
  jot(product: string, version: string, row: string): Jot;
  jotted(product: string, version: string, row: string, patch: JotPatch): void;
  suggested(product: string, version: string, all: StageRow[]): { feature: string; suggestion: SuggestionDTO }[];
  flush(): Promise<void>;
}

const gradeOf = (product: string, row: StageRow): string => (row.grades?.[product] ?? row.grades?.m)?.grade ?? '';

export function makeBench(changed: (product: string, value: Filter) => void): Bench {
  const open = new Map<string, Open>();
  const opening = new Map<string, Promise<unknown>>();
  const marks = new Map<string, Map<string, Observed>>();
  const filters = new Map<string, Filter>();
  const touched = new Set<string>();
  let painted = '';

  const keyOf = (product: string, version: string): string => `${product}|${version}`;
  const jotKey = (product: string, version: string, row: string): string => `${product}|${version}|${row}`;

  const jots = makeJots(async (key, patch) => {
    const [product, version, row] = key.split('|');
    const session = await ensure(product, version, row);
    await cmd('sessions.jot', { session, row, ...patch });
  }, (err) => toast(err.message, 'fault'));

  const buttons = (['', ...SCOPE_GRADES] as Filter[]).map((value) => {
    const count = h('span', { class: 'fb-stage-filter-n', text: '' });
    const el = h('button', { type: 'button', 'aria-pressed': String(value === ''), 'data-value': value || 'all' }, h('span', { text: value ? SCOPE_WORD[value] : 'All' }), count);
    el.addEventListener('click', () => {
      if (!painted || (filters.get(painted) ?? '') === value) return;
      filters.set(painted, value);
      touched.add(painted);
      changed(painted, value);
    });
    return { value, el, count };
  });
  const el = h('div', { class: 'seg fb-stage-filter', role: 'group', 'aria-label': 'Show checks by official grade' }, buttons.map((b) => b.el));

  const recorded = (product: string, version: string): Map<string, Observed> => {
    const key = keyOf(product, version);
    let found = marks.get(key);
    if (!found) {
      found = new Map();
      marks.set(key, found);
    }
    return found;
  };

  const take = (product: string, version: string, got: SessionDetailDTO): Open => {
    const held: Open = { id: got.session.id, scope: new Set(got.rows.map((r) => r.id)) };
    const key = keyOf(product, version);
    if (open.get(key)?.id !== held.id) recorded(product, version).clear();
    open.set(key, held);
    for (const r of got.rows) {
      if (r.result) recorded(product, version).set(r.id, r.result.observed);
      const kept = r.result ?? r.draft;
      jots.fill(jotKey(product, version, r.id), kept?.note, kept?.suggestion);
    }
    return held;
  };

  const queued = async <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const before = opening.get(key) ?? Promise.resolve();
    const mine = before.then(work, work);
    opening.set(key, mine.catch(() => undefined));
    return mine;
  };

  const ensure = (product: string, version: string, row = ''): Promise<number> => queued(keyOf(product, version), async () => {
    if (!version) throw new Error('Enter the version you are testing first.');
    const have = open.get(keyOf(product, version));
    if (have && (!row || have.scope.has(row))) return have.id;
    const grade = filters.get(product) ?? '';
    const got = await cmd<SessionDetailDTO>('sessions.start', {
      product, release: version, mode: 'manual', ...(grade ? { grades: [grade] } : {}), ...(have ? { into: have.id } : {}),
      environment: { os: detectOS() || undefined, notes: STAGE_NOTE },
    });
    return take(product, version, got).id;
  });

  const early = new Set<string>();
  const openEarly = (product: string, version: string, row: string): void => {
    const key = jotKey(product, version, row);
    if (!version || early.has(key) || open.get(keyOf(product, version))?.scope.has(row)) return;
    early.add(key);
    void ensure(product, version, row).catch(() => undefined).finally(() => early.delete(key));
  };

  window.addEventListener('pagehide', () => jots.leave((key, patch) => {
    const [product, version, row] = key.split('|');
    const held = open.get(keyOf(product, version));
    if (held) lastCmd('sessions.jot', { session: held.id, row, ...patch });
  }));

  return {
    el,
    filter: (product) => filters.get(product) ?? '',
    setFilter: (product, value) => {
      filters.set(product, value);
      touched.add(product);
    },
    rows: (product, all) => {
      const grade = filters.get(product) ?? '';
      return grade ? all.filter((r) => gradeOf(product, r) === grade) : all;
    },
    paint(product, all) {
      painted = product;
      const on = filters.get(product) ?? '';
      for (const b of buttons) {
        const n = b.value ? all.filter((r) => gradeOf(product, r) === b.value).length : all.length;
        setText(b.count, all.length ? num(n) : '');
        setAttr(b.el, 'aria-pressed', String(b.value === on));
        b.el.disabled = !n;
      }
    },
    gradeWord: (product, row) => SCOPE_WORD[gradeOf(product, row) as ScopeGrade] ?? '',
    asks: (product, row) => asksOnly(gradeOf(product, row), row),
    recorded,
    load: (product, version) => queued(keyOf(product, version), async () => {
      if (!version) return;
      const key = keyOf(product, version);
      const have = open.get(key);
      const page = await cmd<Page<SessionDTO>>('sessions.list', { mine: true, product, status: 'open', limit: 50 });
      const mine = page.items.filter((s) => s.release === version && s.mode === 'manual');
      const best = mine.find((s) => s.id === have?.id) ?? mine.find((s) => s.environment?.notes === STAGE_NOTE) ?? mine.find((s) => s.scope?.kind === 'all' || s.scope?.kind === 'grades');
      if (have && best?.id !== have.id) {
        open.delete(key);
        marks.delete(key);
        jots.forget(`${key}|`);
      }
      if (!best) return;
      take(product, version, await cmd<SessionDetailDTO>('sessions.get', { session: best.id }));
      const only = best.scope?.kind === 'grades' && best.scope.grades?.length === 1 ? best.scope.grades[0] : '';
      if (only && !touched.has(product)) filters.set(product, only);
    }),
    async record(product, version, row, { saw = '', ...rest }) {
      const session = await ensure(product, version, row);
      const key = jotKey(product, version, row);
      const out = await jots.along(key, (jot) => cmd<{ result: ResultDTO }>('sessions.record', {
        session, row, ...rest, suggestion: jot.suggestion, note: [jot.note.trim(), saw && !jot.note.includes(saw) ? saw : ''].filter(Boolean).join('\n\n'),
      }));
      jots.fill(key, out.result.note, out.result.suggestion);
      recorded(product, version).set(row, out.result.observed);
    },
    async finish(product, version) {
      await jots.flush();
      const id = await ensure(product, version);
      await cmd('sessions.finish', { session: id });
      open.delete(keyOf(product, version));
      return id;
    },
    fresh(product, version) {
      marks.delete(keyOf(product, version));
      jots.forget(`${keyOf(product, version)}|`);
    },
    jot: (product, version, row) => jots.get(jotKey(product, version, row)),
    jotted: (product, version, row, patch) => {
      jots.put(jotKey(product, version, row), patch);
      if (patch.note?.trim() || patch.suggestion?.text.trim()) openEarly(product, version, row);
    },
    suggested: (product, version, all) => all.map((r) => ({ feature: r.feature, suggestion: jots.get(jotKey(product, version, r.id)).suggestion })).filter((s) => s.suggestion.text.trim()),
    flush: () => jots.flush(),
  };
}
