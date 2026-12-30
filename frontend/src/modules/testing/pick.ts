import './pick.css';
import { registerView } from '../../app/registry';
import { navigate } from '../../app/router';
import { cmd } from '../../engine/client';
import { productVersion, products } from '../../engine/catalog';
import { loadAnalytics } from '../../engine/analytics';
import type { BoardItemDTO, Page, ProductDTO, SessionDTO } from '../../engine/types';
import { h, keyed, setAttr, setText, show } from '../../ui/dom';
import { num, plural, shortDate } from '../../ui/format';
import { icon } from '../../ui/icons';
import { dataTable, searchField, type TableColumn } from '../../ui/table';
import { againstOf, appIcon, patchIcon } from '../parity/board';
import { coverWords, shortVersion } from '../parity/lanes';
import { loadOverview, pctText } from '../parity/store';
import { sessionRow } from './shared';
import { openStart } from './test';

interface PickRow {
  id: string;
  name: string;
  release: string;
  board: BoardItemDTO | undefined;
  checks: number | null;
  guided: number | null;
  last: SessionDTO | undefined;
  open: number;
}

const STEPS = [
  { title: 'Pick an app', text: 'On the stage a guide walks you through it. The checklist is for an app that is open somewhere else.' },
  { title: 'Try each check', text: 'Say what you saw: Works, Partial, Broken, Missing or Skip.' },
  { title: 'Finish and submit', text: 'Look at what goes, then send it to formai.tools or save it as a file. It is Verified once nodemode-ai or gbarnai has reviewed it.' },
];

function lastText(s: SessionDTO | undefined): string {
  if (!s) return 'Not yet';
  const done = `${num(s.rows_done)} of ${num(s.rows_total)}`;
  if (s.status === 'open') return `Started, ${done}`;
  return `${shortDate(s.finished_at ?? s.started_at)}, ${done}`;
}

function columns(): TableColumn<PickRow>[] {
  return [
    { key: 'app', label: 'Form app', width: '12.5rem', rowHead: true, hideable: false, sort: (r) => r.name, first: 'asc',
      create: () => h('span', { class: 'fb-appcell' }, appIcon(), h('a', { class: 'fb-appcell-name' })),
      update: (td, r) => {
        patchIcon(td.querySelector('.fb-appicon'), { product: r.id, name: r.name });
        const a = td.querySelector('a');
        setText(a, r.name);
        setAttr(a, 'href', `/compare/${r.id}`);
      } },
    { key: 'baseline', label: 'Used instead of', sort: (r) => (r.board ? againstOf(r.board) : ''), first: 'asc', create: () => h('span'),
      update: (td, r) => {
        setText(td.firstElementChild, r.board ? againstOf(r.board) : '');
        setAttr(td.firstElementChild, 'class', r.board && !r.board.rivals_only ? null : 'fb-muted');
      } },
    { key: 'parity', label: 'Parity', width: '6rem', sort: (r) => (r.board && !r.board.unranked ? r.board.parity : null), first: 'desc', create: () => h('span', { class: 'ts-num' }),
      update: (td, r) => {
        setText(td.firstElementChild, pctText(r.board?.parity ?? null));
        setAttr(td, 'title', r.board ? coverWords(r.board) : null);
      } },
    { key: 'release', label: 'Release', width: '6rem', sort: (r) => r.release, first: 'desc', create: () => h('span', { class: 'ts-num' }),
      update: (td, r) => setText(td.firstElementChild, shortVersion(r.release) || r.release || 'Not known') },
    { key: 'checks', label: 'Checks', width: '5.5rem', sort: (r) => r.checks, first: 'desc', create: () => h('span', { class: 'ts-num' }),
      update: (td, r) => {
        setText(td.firstElementChild, r.checks === null ? '' : num(r.checks));
        setAttr(td, 'title', r.guided === null ? null : `${num(r.guided)} with a guide in the app`);
      } },
    { key: 'last', label: 'Your last test', width: '10.5rem', sort: (r) => r.last?.started_at ?? '', first: 'desc', create: () => h('span', { class: 'ts-num' }),
      update: (td, r) => {
        setText(td.firstElementChild, lastText(r.last));
        setAttr(td.firstElementChild, 'class', r.last ? 'ts-num' : 'ts-num fb-muted');
      } },
    { key: 'go', label: 'Start', width: '17.75rem', hideable: false,
      create: () => {
        const list = h('button', { class: 'btn btn-small btn-ghost', type: 'button' });
        list.addEventListener('click', () => {
          const open = list.dataset.session;
          if (open) navigate(`/test/${open}`);
          else void openStart(list.dataset.app ?? '');
        });
        const more = h('button', { class: 'icon-btn', type: 'button', title: 'Start with other checks' }, icon('plus', 's'));
        more.addEventListener('click', () => void openStart(list.dataset.app ?? ''));
        return h('span', { class: 'pk-go' }, h('a', { class: 'btn btn-small' }, icon('stage', 's'), h('span', { text: 'On the stage' })), list, more);
      },
      update: (td, r) => {
        const a = td.querySelector('a');
        setAttr(a, 'href', `/stage?app=${encodeURIComponent(r.id)}`);
        setAttr(a, 'aria-label', `Test ${r.name} on the stage`);
        const b = td.querySelector('button');
        const open = r.open === 1 && r.last ? String(r.last.id) : null;
        setAttr(b, 'data-app', r.id);
        setAttr(b, 'data-session', open);
        setText(b, r.open ? 'Continue' : 'Checklist');
        setAttr(b, 'title', r.open > 1 ? `${num(r.open)} sessions are open; choose which one` : null);
        setAttr(b, 'aria-label', r.open ? `Continue your test of ${r.name}` : `Start a checklist for ${r.name}`);
        const more = td.querySelector('.icon-btn') as HTMLButtonElement | null;
        setAttr(more, 'data-off', open ? null : '');
        setAttr(more, 'aria-label', `Test ${r.name} with other checks`);
        if (more) more.disabled = !open;
      } },
  ];
}

function mountPick(root: HTMLElement): () => Promise<void> {
  let rows: PickRow[] = [];
  let q = '';
  const table = dataTable<PickRow>({ id: 'test-apps', label: 'Form apps to test', columns: columns(), key: (r) => r.id, sortKey: 'app', sortDir: 'asc', reserveRows: 47, empty: 'No app matches.' });
  const count = h('span', { class: 'pk-count', 'aria-live': 'polite', text: '\u00a0' });
  const filter = () => {
    table.setFilter(q ? (r) => `${r.name} ${r.board ? againstOf(r.board) : ''}`.toLowerCase().includes(q) : null);
    const shown = q ? rows.filter((r) => `${r.name} ${r.board ? againstOf(r.board) : ''}`.toLowerCase().includes(q)).length : rows.length;
    setText(count, shown === rows.length ? plural(rows.length, 'app') : `${num(shown)} of ${plural(rows.length, 'app')}`);
  };
  const box = searchField('Find an app, or what you use now', (s) => {
    q = s;
    filter();
  });
  const recent = h('div', { class: 'list ts-list' });
  const recentEmpty = h('p', { class: 'pk-quiet', hidden: true, text: 'Nobody has tested an app on this computer yet.' });
  root.appendChild(h('div', { class: 'page page-wide fb-db ts-page pk-page' },
    h('header', { class: 'fb-dbhead' },
      h('h1', { class: 'fb-dbhead-title', text: 'Test an app' }),
      h('p', { class: 'fb-dbhead-lede', text: 'Official scores say what a Form app should do. You find out what it does on your machine. Your results stay on this computer until you submit them.' })),
    h('ol', { class: 'pk-steps' }, STEPS.map((s) => h('li', null, h('strong', { text: s.title }), h('p', { text: s.text })))),
    h('section', { class: 'fb-db-section', 'aria-label': 'Apps' }, h('div', { class: 'fb-dbbar pk-bar' }, box.el, count), table.el),
    h('section', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: 'Tested lately on this computer' })), recent, recentEmpty)));

  const byId = <T,>(list: T[], id: (x: T) => string) => new Map(list.map((x) => [id(x), x]));
  return async () => {
    const mine = cmd<Page<SessionDTO>>('sessions.list', { mine: true, limit: 100 }).then((p) => p.items, () => [] as SessionDTO[]);
    const [list, over, own] = await Promise.all([products(), loadOverview().catch(() => null), mine]);
    const board = byId(over?.board ?? [], (b) => b.product);
    const last = new Map<string, SessionDTO>();
    for (const s of own) {
      const had = last.get(s.product);
      if (s.mode === 'manual' && s.status !== 'abandoned' && (!had || (s.status === 'open' && had.status !== 'open'))) last.set(s.product, s);
    }
    const checks = byId(rows, (r) => r.id);
    rows = list.filter((p: ProductDTO) => p.kind === 'form' && p.has_comparison).map((p) => ({
      id: p.id, name: p.name, release: board.get(p.id)?.graded?.current || productVersion(p), board: board.get(p.id), checks: checks.get(p.id)?.checks ?? null, guided: checks.get(p.id)?.guided ?? null, last: last.get(p.id),
      open: own.filter((s) => s.product === p.id && s.status === 'open' && s.mode === 'manual').length,
    }));
    table.setRows(rows);
    filter();
    void loadAnalytics().then((a) => {
      const n = byId(a.apps, (x) => x.product);
      rows = rows.map((r) => ({ ...r, checks: n.get(r.id)?.checks ?? 0, guided: n.get(r.id)?.guided ?? 0 }));
      table.setRows(rows);
    }, () => undefined);
    const lately = await cmd<Page<SessionDTO>>('sessions.list', { limit: 8 }).then((p) => p.items, () => [] as SessionDTO[]);
    keyed(recent, lately, { key: (s) => `${s.id}:${s.status}:${s.rows_done}`, create: (s) => sessionRow(s, true) });
    show(recent, lately.length > 0);
    show(recentEmpty, lately.length === 0);
  };
}

let load: (() => Promise<void>) | null = null;

registerView({
  id: 'test',
  path: '/test',
  nav: 'test',
  title: () => 'Test an app',
  mount(root) {
    load = mountPick(root);
  },
  enter(ctx) {
    void load?.();
    const pid = ctx.query.get('product');
    if (pid) void openStart(pid);
  },
});
