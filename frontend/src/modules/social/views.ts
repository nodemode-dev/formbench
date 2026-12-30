import { contribute, registerView, render, type RouteContext } from '../../app/registry';
import { currentView, navigate, setQuery } from '../../app/router';
import { productSync, products } from '../../engine/catalog';
import { cmd, events, publicConfig } from '../../engine/client';
import { atLeast, atLeastOrOwner, me, onMe, ready, requireSignIn } from '../../engine/session';
import type { ActivityDTO, PollDTO, Page, Role } from '../../engine/types';
import { delayedIndicator, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { checkbox, field, productSelect, segmented, select, textArea, textInput } from '../../ui/fields';
import { dateTime, plural, relTime } from '../../ui/format';
import { icon } from '../../ui/icons';
import { markdown } from '../../ui/markdown';
import { avatar, productChip } from '../../ui/badges';
import { confirmDialog, toast } from '../../ui/overlay';
import { follow, iconFor, rating, stance } from './widgets';

const KIND_LABEL: Record<PollDTO['kind'], string> = { single: 'Single choice', multiple: 'Multiple choice', ranked: 'Ranked' };
const polls = new Map<number, PollDTO>();

function fail(err: unknown): void {
  toast((err as Error).message || 'That did not work', 'fault');
}

function closesText(p: PollDTO): string {
  if (!p.open) return `Closed ${relTime(p.closed_at)}`;
  return p.closes_at ? `Closes ${relTime(p.closes_at)}` : 'No closing date';
}

function hiddenNote(p: PollDTO): string {
  if (p.results_visibility === 'after_close') return 'Results appear when the poll closes';
  return p.open ? 'Vote to see results' : 'Results are hidden';
}

function resultBars(): { el: HTMLElement; update: (p: PollDTO, cap?: number) => void } {
  const bars = h('ol', { class: 'so-bars' });
  const note = h('p', { class: 'so-hidden-note' }, icon('eye-off', 's'), h('span'));
  const extra = h('p', { class: 'so-more fine', hidden: true });
  const el = h('div', { class: 'so-results' }, bars, note, extra);
  const update = (p: PollDTO, cap = 10) => {
    show(bars, p.results_visible);
    show(note, !p.results_visible);
    setText(note.lastElementChild, hiddenNote(p));
    const shown = p.results_visible ? p.options.slice(0, cap) : [];
    const top = Math.max(0, ...p.options.map((o) => o.share ?? 0));
    keyed(bars, shown, {
      key: (o) => String(o.id),
      create: () => h('li', { class: 'so-bar' }, h('span', { class: 'so-bar-label' }), h('span', { class: 'so-bar-value num' }), h('span', { class: 'so-bar-track' }, h('i', { class: 'so-bar-fill' }))),
      update: () => undefined,
    });
    for (const o of shown) {
      const li = bars.querySelector<HTMLElement>(`[data-key="${o.id}"]`);
      if (!li) continue;
      setText(li.children[0], o.label);
      const pct = `${Math.round(o.share ?? 0)}%`;
      setText(li.children[1], p.kind === 'ranked' ? `${pct} · ${o.points ?? 0} pts` : `${pct} · ${o.votes ?? 0}`);
      (li.querySelector('.so-bar-fill') as HTMLElement).style.inlineSize = `${o.share ?? 0}%`;
      setAttr(li, 'data-mine', p.mine?.includes(o.id) ? '' : null);
      setAttr(li, 'data-top', p.ballots && (o.share ?? 0) === top ? '' : null);
    }
    const rest = p.results_visible ? p.options.length - shown.length : 0;
    show(extra, rest > 0);
    setText(extra, `${rest} more option${rest === 1 ? '' : 's'}`);
  };
  return { el, update };
}

function pollCard(p: PollDTO): HTMLElement {
  const q = h('a', { class: 'so-poll-q', href: `/polls/${p.id}` });
  const badges = h('div', { class: 'so-badges' });
  const res = resultBars();
  const meta = h('p', { class: 'list-meta so-poll-meta' }, h('span', { class: 'num so-ballots' }), h('span', { class: 'so-closes' }), h('span', { class: 'so-by' }));
  const card = h('article', { class: 'card so-poll-card' }, h('header', { class: 'so-poll-head' }, q, badges), res.el, meta);
  (card as HTMLElement & { patch?: (p: PollDTO) => void }).patch = (x: PollDTO) => {
    setText(q, x.question);
    badges.replaceChildren(...[x.official ? h('span', { class: 'pill so-official' }, icon('verified', 's'), 'Official') : null,
      x.product ? productChip(productSync(x.product) ?? { id: x.product, name: x.product }) : null,
      h('span', { class: 'pill', text: KIND_LABEL[x.kind] }), x.open ? null : h('span', { class: 'pill', text: 'Closed' })].filter((n): n is HTMLElement => n !== null));
    res.update(x, 5);
    setText(meta.children[0], plural(x.ballots, 'ballot'));
    setText(meta.children[1], closesText(x));
    setText(meta.children[2], x.created_by ? `by ${x.created_by.display_name}` : '');
  };
  (card as HTMLElement & { patch: (p: PollDTO) => void }).patch(p);
  return card;
}

function patchCard(el: HTMLElement, p: PollDTO): void {
  (el as HTMLElement & { patch?: (p: PollDTO) => void }).patch?.(p);
}

let minRole: Role = 'verified';
void publicConfig().then((c) => {
  const v = c.settings?.['polls.min_role'];
  if (typeof v === 'string') minRole = v as Role;
}).catch(() => undefined);

function canStart(): boolean {
  return Boolean(me()) && atLeastOrOwner(minRole);
}

registerView({
  id: 'polls',
  path: '/polls',
  nav: 'polls',
  title: () => 'Polls',
  mount(root) {
    let status: 'open' | 'closed' = 'open';
    let scope = '';
    let product = '';
    let items: PollDTO[] = [];
    let next: number | null = null;
    let seq = 0;
    const list = h('div', { class: 'so-poll-list reserve', style: '--reserve: 16rem', 'aria-live': 'polite' });
    const emptyText = h('p', { class: 'fb-warm-line' });
    const empty = h('div', { class: 'empty fb-warm', hidden: true }, emptyText,
      h('div', { class: 'fb-warm-cta' }, h('a', { class: 'btn btn-primary', href: '/polls/new', text: 'Start a poll' })));
    const more = h('button', { class: 'btn btn-ghost', type: 'button', text: 'Load more', hidden: true });
    const start = h('a', { class: 'btn btn-primary btn-small so-start', href: '/polls/new' }, icon('plus', 's'), 'Start a poll');
    const tabs = segmented<'open' | 'closed'>([{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }], 'open', (v) => { status = v; void load(); }, 'Poll status');
    const scopeSel = select([{ value: '', label: 'Everywhere' }, { value: 'family', label: 'Form family' }, { value: 'product', label: 'One app' }, { value: 'site', label: 'Sites' }]);
    scopeSel.setAttribute('aria-label', 'Scope');
    const prodSel = productSelect('', { placeholder: 'Any app' });
    prodSel.setAttribute('aria-label', 'App');
    scopeSel.addEventListener('change', () => {
      scope = scopeSel.value;
      if (scope !== 'product' && prodSel.value) prodSel.value = product = '';
      void load();
    });
    prodSel.addEventListener('change', () => {
      product = prodSel.value;
      if (product) scopeSel.value = scope = 'product';
      void load();
    });
    const paint = () => {
      keyed(list, items, { key: (p) => String(p.id), create: pollCard, update: patchCard });
      show(empty, !items.length);
      setText(emptyText, status === 'open' ? 'No open polls match. Start one, or look at closed polls.' : 'No closed polls match.');
      show(more, next !== null);
    };
    const params = () => ({ status, ...(scope ? { scope } : {}), ...(product ? { product } : {}) });
    const load = async () => {
      const mine = ++seq;
      setQuery({ status: status === 'open' ? null : status, scope: scope || null, product: product || null });
      const done = delayedIndicator(() => list.setAttribute('aria-busy', 'true'), () => list.removeAttribute('aria-busy'));
      try {
        const res = await cmd<Page<PollDTO>>('polls.list', params());
        if (mine !== seq) return;
        res.items.forEach((p) => polls.set(p.id, p));
        items = res.items;
        next = res.next;
        paint();
      } catch (err) {
        fail(err);
      } finally {
        done();
      }
    };
    more.addEventListener('click', async () => {
      if (next === null) return;
      const res = await cmd<Page<PollDTO>>('polls.list', { ...params(), cursor: next }).catch((err) => { fail(err); return null; });
      if (!res) return;
      items = [...items, ...res.items.filter((p) => !items.some((x) => x.id === p.id))];
      next = res.next;
      paint();
    });
    const gate = () => show(start, canStart());
    const q = new URLSearchParams(location.search);
    if (q.get('status') === 'closed') { status = 'closed'; tabs.set('closed'); }
    scope = q.get('scope') ?? '';
    scopeSel.value = scope;
    product = q.get('product') ?? '';
    if (product) prodSel.value = product;
    root.appendChild(h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('h2', { class: 'page-title', text: 'Polls' }),
        h('p', { class: 'lede', text: 'Ask the community what matters next, vote on what others ask, and see where the Form family is heading.' })),
      h('div', { class: 'so-toolbar' }, tabs.el, scopeSel, prodSel, h('span', { class: 'so-spacer' }), start),
      list, empty, h('div', { class: 'actions so-more-row' }, more)));
    gate();
    void ready.then(gate);
    onMe(gate);
    events.on('poll', async (e) => {
      const id = Number(e.id);
      const el = list.querySelector<HTMLElement>(`[data-key="${id}"]`);
      if (e.action === 'created' && status === 'open') return void load();
      if (!el) return;
      try {
        const p = await cmd<PollDTO>('polls.get', { poll: id });
        polls.set(id, p);
        items = items.map((x) => (x.id === id ? p : x));
        patchCard(el, p);
      } catch {
        return;
      }
    });
    void load();
  },
});

function rankedBallot(p: PollDTO, onChange: (ids: number[]) => void): { el: HTMLElement; value: () => number[] } {
  let order = [...(p.mine ?? [])];
  const ranked = h('ol', { class: 'so-ranked', 'aria-label': 'Your order, best first' });
  const pool = h('ul', { class: 'so-pool', 'aria-label': 'Not ranked yet' });
  const live = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const label = (id: number) => p.options.find((o) => o.id === id)?.label ?? '';
  const move = (id: number, to: number, focus: string) => {
    order = order.filter((x) => x !== id);
    if (to >= 0) order.splice(Math.min(to, order.length), 0, id);
    paint();
    onChange(order);
    setText(live, to >= 0 ? `${label(id)} is now number ${to + 1}` : `${label(id)} removed from your order`);
    const host = to >= 0 ? ranked : pool;
    (host.querySelector<HTMLElement>(`[data-key="${id}"] [data-act="${focus}"]`) ?? host.querySelector<HTMLElement>(`[data-key="${id}"] button:not([disabled])`))?.focus();
  };
  const btn = (act: string, ic: string, text: string, fn: () => void) => h('button', { class: 'icon-btn so-mini', type: 'button', 'data-act': act, 'aria-label': text, title: text, onclick: fn }, icon(ic, 's'));
  const paint = () => {
    keyed(ranked, order, {
      key: (id) => String(id),
      create: (id) => h('li', { class: 'so-rank-item' }, h('span', { class: 'so-rank-n num' }), h('span', { class: 'so-rank-label', text: label(id) }),
        btn('up', 'chevron-up', `Move ${label(id)} up`, () => move(id, order.indexOf(id) - 1, 'up')),
        btn('down', 'chevron-down', `Move ${label(id)} down`, () => move(id, order.indexOf(id) + 1, 'down')),
        btn('remove', 'close', `Remove ${label(id)} from your order`, () => move(id, -1, 'add'))),
    });
    order.forEach((id, i) => {
      const li = ranked.querySelector<HTMLElement>(`[data-key="${id}"]`);
      if (!li) return;
      setText(li.children[0], `${i + 1}`);
      (li.querySelector('[data-act="up"]') as HTMLButtonElement).disabled = i === 0;
      (li.querySelector('[data-act="down"]') as HTMLButtonElement).disabled = i === order.length - 1;
    });
    const rest = p.options.filter((o) => !order.includes(o.id)).map((o) => o.id);
    keyed(pool, rest, {
      key: (id) => String(id),
      create: (id) => h('li', { class: 'so-pool-item' }, h('button', { class: 'btn btn-small btn-ghost', type: 'button', 'data-act': 'add', onclick: () => move(id, order.length, 'down') }, icon('plus', 's'), label(id))),
    });
  };
  paint();
  return { el: h('div', { class: 'so-ranked-wrap' }, h('p', { class: 'fine', text: 'Add options in the order you prefer them. You can rank all of them or only your top few.' }), ranked, pool, live), value: () => order };
}

function ballot(p: PollDTO, onVoted: (p: PollDTO) => void): HTMLElement {
  const submit = h('button', { class: 'btn btn-primary', type: 'button', text: p.mine ? 'Update vote' : 'Vote' });
  const status = h('span', { class: 'fine so-ballot-status', text: p.mine ? 'Your vote is counted. You can change it until the poll closes.' : '' });
  let value: () => number[];
  let body: HTMLElement;
  const sync = (ids: number[]) => { submit.disabled = !ids.length; };
  if (p.kind === 'ranked') {
    const r = rankedBallot(p, sync);
    body = r.el;
    value = r.value;
  } else {
    const name = `so-poll-${p.id}`;
    const max = p.kind === 'multiple' ? p.max_choices ?? p.options.length : 1;
    const inputs = p.options.map((o) => h('input', { type: p.kind === 'single' ? 'radio' : 'checkbox', class: 'check', name, value: String(o.id), checked: Boolean(p.mine?.includes(o.id)) }));
    value = () => inputs.filter((i) => i.checked).map((i) => Number(i.value));
    const limit = () => {
      const n = value().length;
      if (p.kind === 'multiple') inputs.forEach((i) => { i.disabled = !i.checked && n >= max; });
      sync(value());
    };
    inputs.forEach((i) => i.addEventListener('change', limit));
    body = h('fieldset', { class: 'so-choices' }, h('legend', { class: 'sr-only', text: p.question }),
      p.kind === 'multiple' ? h('p', { class: 'fine', text: `Choose up to ${max}.` }) : null,
      ...p.options.map((o, i) => h('label', { class: 'so-choice' }, inputs[i], h('span', { text: o.label }))));
    limit();
  }
  sync(value());
  submit.addEventListener('click', async () => {
    if (!requireSignIn('Sign in to vote')) return;
    submit.disabled = true;
    try {
      const res = await cmd<PollDTO>('polls.vote', { poll: p.id, choices: value() });
      setText(submit, 'Update vote');
      setText(status, 'Your vote is counted. You can change it until the poll closes.');
      onVoted(res);
    } catch (err) {
      fail(err);
    } finally {
      submit.disabled = !value().length;
    }
  });
  return h('div', { class: 'so-ballot' }, body, h('div', { class: 'actions' }, submit, status));
}

registerView({
  id: 'poll',
  path: '/polls/:id',
  nav: 'polls',
  title: (ctx) => polls.get(Number(ctx.params.id))?.question ?? 'Poll',
  mount(root) {
    const eyebrow = h('div', { class: 'so-badges' });
    const title = h('h2', { class: 'page-title' });
    const desc = h('div', { class: 'so-desc' });
    const meta = h('p', { class: 'list-meta' });
    const tools = h('div', { class: 'actions' });
    const closeBtn = h('button', { class: 'btn btn-small btn-danger', type: 'button', text: 'Close poll', hidden: true });
    const voteBox = h('section', { class: 'card so-vote-box reserve', style: '--reserve: 10rem', 'aria-label': 'Your vote' });
    const res = resultBars();
    const resHead = h('h3', { class: 'section-title', text: 'Results' });
    const talk = h('section', { class: 'section' });
    const body = h('div', { class: 'section so-poll-body', hidden: true }, voteBox, h('section', { class: 'card' }, resHead, res.el), talk);
    const missing = h('p', { class: 'empty', hidden: true, text: 'That poll was not found.' });
    let id = 0;
    let built = 0;
    let current: PollDTO | null = null;
    const paint = (p: PollDTO, fresh: boolean) => {
      current = p;
      polls.set(p.id, p);
      show(body, true);
      show(missing, false);
      eyebrow.replaceChildren(...[p.official ? h('span', { class: 'pill so-official' }, icon('verified', 's'), 'Official') : null,
        p.product ? productChip(productSync(p.product) ?? { id: p.product, name: p.product }) : h('span', { class: 'chip', text: p.site ? (p.site === 'formbench' ? 'FormBench' : 'formai.dev') : 'Form family' }),
        h('span', { class: 'pill', text: KIND_LABEL[p.kind] })].filter((n): n is HTMLElement => n !== null));
      setText(title, p.question);
      if (fresh) desc.replaceChildren(...(p.description ? [markdown(p.description)] : []));
      meta.replaceChildren(h('span', { class: 'num', text: plural(p.ballots, 'ballot') }), h('span', { text: closesText(p), title: dateTime(p.closes_at ?? p.closed_at) }),
        h('span', { text: p.created_by ? `Started by ${p.created_by.display_name} ${relTime(p.created_at)}` : '' }));
      show(closeBtn, p.open && Boolean(me()) && (me()?.id === p.created_by?.id || atLeast('maintainer')));
      if (fresh || built !== p.id) {
        built = p.id;
        voteBox.replaceChildren(h('h3', { class: 'section-title', text: p.open ? 'Your vote' : 'Voting has ended' }),
          p.open ? ballot(p, (np) => paint(np, false)) : h('p', { class: 'fine', text: `This poll closed ${dateTime(p.closed_at)}.` }));
        tools.replaceChildren(follow(`poll:${p.id}`), closeBtn);
        talk.replaceChildren(h('h3', { class: 'section-title', text: 'Discussion' }), render('comments', `poll:${p.id}`));
      }
      res.update(p);
      const el = document.getElementById('fb-title');
      if (currentView()?.id === 'poll' && el) {
        setText(el, p.question);
        document.title = `${p.question} · FormBench`;
      }
    };
    const load = async (fresh: boolean) => {
      const want = id;
      try {
        const p = await cmd<PollDTO>('polls.get', { poll: want });
        if (want !== id) return;
        const wasOpen = current?.id === p.id ? current.open : p.open;
        paint(p, fresh || wasOpen !== p.open);
      } catch {
        if (want !== id) return;
        show(body, false);
        show(missing, true);
      }
    };
    closeBtn.addEventListener('click', async () => {
      if (!(await confirmDialog('Close this poll?', 'Voting ends now and the results become visible to everyone.', 'Close poll', true))) return;
      try {
        paint(await cmd<PollDTO>('polls.close', { poll: id }), true);
      } catch (err) {
        fail(err);
      }
    });
    root.appendChild(h('div', { class: 'page' }, h('a', { class: 'link-btn so-back', href: '/polls' }, 'All polls'),
      h('div', { class: 'page-head' }, eyebrow, title, desc, meta, tools), body, missing));
    events.on('poll', (e) => {
      if (Number(e.id) === id && currentView()?.id === 'poll') void load(false);
    });
    (this as unknown as { enterId: (n: number) => void }).enterId = (n: number) => {
      if (n === id) return;
      id = n;
      current = null;
      const cached = polls.get(n);
      if (cached) paint(cached, true);
      else show(body, false);
      void load(true);
    };
  },
  enter(ctx: RouteContext) {
    (this as unknown as { enterId?: (n: number) => void }).enterId?.(Number(ctx.params.id));
  },
});

function addDays(days: number): string {
  const d = new Date(Date.now() + days * 86400000);
  d.setSeconds(0, 0);
  return d.toISOString();
}

registerView({
  id: 'poll-new',
  path: '/polls/new',
  nav: 'polls',
  title: () => 'Start a poll',
  mount(root) {
    const question = textInput({ maxLength: 240, placeholder: 'What do you want to ask?', required: true });
    const description = textArea({ rows: 3, maxLength: 4000, placeholder: 'Optional context, in Markdown' });
    let kind: PollDTO['kind'] = 'single';
    const maxInput = textInput({ type: 'number', placeholder: 'No limit' });
    maxInput.min = '1';
    const maxField = field('Most options one ballot may pick', maxInput);
    show(maxField, false);
    const kindSeg = segmented<PollDTO['kind']>([{ value: 'single', label: 'Single choice' }, { value: 'multiple', label: 'Multiple choice' }, { value: 'ranked', label: 'Ranked' }], 'single', (v) => { kind = v; show(maxField, v === 'multiple'); }, 'Kind');
    const opts = h('ol', { class: 'so-opt-list' });
    let rows: { key: string; input: HTMLInputElement }[] = [];
    let n = 0;
    const addOpt = h('button', { class: 'btn btn-small btn-ghost', type: 'button' }, icon('plus', 's'), 'Add option');
    const paintOpts = () => {
      keyed(opts, rows, {
        key: (r) => r.key,
        create: (r) => {
          const b = (act: string, ic: string, label: string, fn: () => void) => h('button', { class: 'icon-btn so-mini', type: 'button', 'data-act': act, 'aria-label': label, title: label, onclick: fn }, icon(ic, 's'));
          const at = () => rows.indexOf(r);
          const swap = (d: number) => {
            const i = at();
            const j = i + d;
            if (j < 0 || j >= rows.length) return;
            [rows[i], rows[j]] = [rows[j], rows[i]];
            paintOpts();
            (opts.querySelector<HTMLElement>(`[data-key="${r.key}"] [data-act="${d < 0 ? 'up' : 'down'}"]:not([disabled])`) ?? r.input).focus();
          };
          return h('li', { class: 'so-opt' }, h('span', { class: 'so-rank-n num' }), r.input, b('up', 'chevron-up', 'Move option up', () => swap(-1)), b('down', 'chevron-down', 'Move option down', () => swap(1)),
            b('remove', 'trash', 'Remove option', () => { rows = rows.filter((x) => x !== r); paintOpts(); }));
        },
      });
      rows.forEach((r, i) => {
        const li = opts.querySelector<HTMLElement>(`[data-key="${r.key}"]`);
        if (!li) return;
        setText(li.children[0], `${i + 1}`);
        r.input.setAttribute('aria-label', `Option ${i + 1}`);
        (li.querySelector('[data-act="up"]') as HTMLButtonElement).disabled = i === 0;
        (li.querySelector('[data-act="down"]') as HTMLButtonElement).disabled = i === rows.length - 1;
        (li.querySelector('[data-act="remove"]') as HTMLButtonElement).disabled = rows.length <= 2;
      });
      addOpt.disabled = rows.length >= 10;
    };
    const newRow = () => {
      rows.push({ key: `o${++n}`, input: textInput({ maxLength: 160, placeholder: 'An answer' }) });
      paintOpts();
    };
    addOpt.addEventListener('click', () => {
      newRow();
      rows[rows.length - 1].input.focus();
    });
    const scopeSel = select([{ value: 'family', label: 'The whole Form family' }, { value: 'product', label: 'One app' }, { value: 'formbench', label: 'This site, FormBench' }, { value: 'formai.dev', label: 'formai.dev' }], 'family');
    const prod = productSelect('');
    const prodField = field('App', prod);
    show(prodField, false);
    scopeSel.addEventListener('change', () => show(prodField, scopeSel.value === 'product'));
    const closeSel = select([{ value: '1', label: 'In 1 day' }, { value: '3', label: 'In 3 days' }, { value: '7', label: 'In a week' }, { value: '14', label: 'In 2 weeks' }, { value: '30', label: 'In a month' }, { value: 'pick', label: 'Pick a date' }, { value: '', label: 'Never, close by hand' }], '7');
    const pick = textInput({ type: 'datetime-local' });
    show(pick, false);
    closeSel.addEventListener('change', () => show(pick, closeSel.value === 'pick'));
    const vis = select([{ value: 'after_vote', label: 'After someone votes' }, { value: 'always', label: 'Always' }, { value: 'after_close', label: 'When the poll closes' }], 'after_vote');
    const official = checkbox('Official poll from the maintainers');
    show(official.el, false);
    const submit = h('button', { class: 'btn btn-primary', type: 'submit', text: 'Start poll' });
    const reset = () => {
      question.value = '';
      description.value = '';
      rows = [];
      newRow();
      newRow();
    };
    reset();
    const form = h('form', { class: 'form card so-new' },
      field('Question', question), field('Description', description), field('Kind', kindSeg.el), maxField,
      h('div', { class: 'field' }, h('span', { class: 'field-label', text: 'Options' }), opts, h('div', { class: 'actions' }, addOpt)),
      h('div', { class: 'form-row' }, field('About', scopeSel), prodField),
      h('div', { class: 'form-row' }, field('Voting ends', closeSel), field('Results visible', vis)), pick, official.el,
      h('div', { class: 'actions' }, submit, h('a', { class: 'btn btn-ghost', href: '/polls', text: 'Cancel' })));
    const gate = h('p', { class: 'empty', hidden: true });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!requireSignIn('Sign in to start a poll')) return;
      let closes: string | undefined;
      if (closeSel.value === 'pick') closes = pick.value ? new Date(pick.value).toISOString() : undefined;
      else if (closeSel.value) closes = addDays(Number(closeSel.value));
      const s = scopeSel.value;
      const params: Record<string, unknown> = {
        question: question.value, kind, options: rows.map((r) => r.input.value).filter((v) => v.trim()),
        description: description.value || undefined, closes_at: closes, results_visibility: vis.value,
        product: s === 'product' ? prod.value || undefined : undefined, site: s === 'formbench' || s === 'formai.dev' ? s : undefined,
        max_choices: kind === 'multiple' && maxInput.value ? Number(maxInput.value) : undefined, official: official.input.checked || undefined,
      };
      submit.disabled = true;
      try {
        const p = await cmd<PollDTO>('polls.create', params);
        polls.set(p.id, p);
        toast('Poll started', 'ok');
        reset();
        navigate(`/polls/${p.id}`);
      } catch (err) {
        fail(err);
      } finally {
        submit.disabled = false;
      }
    });
    const refresh = () => {
      const ok = canStart();
      show(form, ok);
      show(gate, !ok);
      setText(gate, me() ? `Starting a poll needs the ${minRole === 'verified' ? 'verified tester' : minRole} role. Testing apps and filing verified reports earns it.` : 'Sign in to start a poll.');
      show(official.el, atLeast('maintainer'));
    };
    root.appendChild(h('div', { class: 'page' }, h('a', { class: 'link-btn so-back', href: '/polls' }, 'All polls'),
      h('div', { class: 'page-head' }, h('h2', { class: 'page-title', text: 'Start a poll' }), h('p', { class: 'lede', text: 'Ask one clear question with 2 to 10 answers.' })), gate, form));
    refresh();
    void ready.then(refresh);
    void publicConfig().then(refresh).catch(() => undefined);
    onMe(refresh);
  },
});

const ACT_ICON: Record<string, string> = { report: 'bug', comment: 'comment', poll: 'polls', session: 'test', row: 'verified', grade: 'compare', proposal: 'compare', release: 'tag', ticket: 'ticket' };

function activityItem(a: ActivityDTO): HTMLElement {
  const p = a.product ? productSync(a.product) ?? { id: a.product, name: a.product } : null;
  return h('li', { class: 'so-act' },
    h('span', { class: 'so-act-icon', 'data-family': a.kind.split('.')[0] }, icon(iconFor(a.kind, ACT_ICON), 's')),
    h('div', { class: 'so-act-main' },
      h('p', { class: 'so-act-text' }, a.actor ? h('a', { class: 'so-act-who', href: `/u/${a.actor.handle}`, 'aria-label': a.actor.display_name }, avatar(a.actor, 's')) : null, h('span', { text: a.text })),
      h('p', { class: 'so-act-meta' }, a.target_url ? h('a', { class: 'so-act-target', href: a.target_url, text: a.target_title ?? '' }) : null,
        p ? productChip(p) : null, h('time', { class: 'num', 'data-at': a.created_at, title: dateTime(a.created_at), text: relTime(a.created_at) }))));
}

function feedList(params: () => Record<string, unknown>, live: () => boolean): { el: HTMLElement; reload: () => void } {
  let items: ActivityDTO[] = [];
  let next: number | null = null;
  let waiting: ActivityDTO[] = [];
  let seq = 0;
  let timer = 0;
  const list = h('ol', { class: 'so-feed' });
  const empty = h('div', { class: 'empty fb-warm', hidden: true },
    h('p', { class: 'fb-warm-line', text: 'It is quiet in here. Test an app or report something and this fills up fast.' }),
    h('div', { class: 'fb-warm-cta' }, h('a', { class: 'btn btn-primary', href: '/test', text: 'Start testing' }), h('a', { class: 'btn btn-ghost', href: '/reports', text: 'Report something' })));
  const more = h('button', { class: 'btn btn-ghost', type: 'button', text: 'Load more', hidden: true });
  const pill = h('button', { class: 'so-new-pill', type: 'button', hidden: true });
  const paint = () => {
    keyed(list, items, { key: (a) => String(a.id), create: activityItem });
    show(empty, !items.length);
    show(more, next !== null);
    show(pill, waiting.length > 0);
    setText(pill, `${waiting.length} new update${waiting.length === 1 ? '' : 's'}`);
  };
  const reload = async () => {
    const mine = ++seq;
    waiting = [];
    const done = delayedIndicator(() => list.setAttribute('aria-busy', 'true'), () => list.removeAttribute('aria-busy'));
    try {
      const res = await cmd<Page<ActivityDTO>>('feed.list', params());
      if (mine !== seq) return;
      items = res.items;
      next = res.next;
      paint();
    } catch (err) {
      fail(err);
    } finally {
      done();
    }
  };
  more.addEventListener('click', async () => {
    if (next === null) return;
    const res = await cmd<Page<ActivityDTO>>('feed.list', { ...params(), cursor: next }).catch((err) => { fail(err); return null; });
    if (!res) return;
    items = [...items, ...res.items.filter((a) => !items.some((x) => x.id === a.id))];
    next = res.next;
    paint();
  });
  const stage = () => document.getElementById('fb-stage');
  pill.addEventListener('click', () => {
    items = [...waiting, ...items];
    waiting = [];
    paint();
    stage()?.scrollTo({ top: 0, behavior: 'smooth' });
  });
  const fetchNew = async () => {
    const mine = seq;
    const res = await cmd<Page<ActivityDTO>>('feed.list', params()).catch(() => null);
    if (!res || mine !== seq) return;
    const known = new Set([...items, ...waiting].map((a) => a.id));
    const top = items[0]?.id ?? 0;
    const fresh = res.items.filter((a) => a.id > top && !known.has(a.id));
    if (!fresh.length) return;
    const st = stage();
    if (st && st.scrollTop > 120 && list.getBoundingClientRect().top < 0) waiting = [...fresh, ...waiting];
    else items = [...fresh, ...items];
    paint();
  };
  events.on('activity', (e) => {
    if (!live()) return;
    const p = params();
    if (p.product && e.product !== p.product) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void fetchNew(), 250);
  });
  window.setInterval(() => {
    if (!list.isConnected || list.offsetParent === null) return;
    list.querySelectorAll<HTMLElement>('time[data-at]').forEach((t) => setText(t, relTime(t.dataset.at)));
  }, 60000);
  return { el: h('div', { class: 'so-feed-wrap reserve', style: '--reserve: 20rem' }, h('div', { class: 'so-pill-dock' }, pill), list, empty, h('div', { class: 'actions so-more-row' }, more)), reload: () => void reload() };
}

let pulseActive = false;

registerView({
  id: 'pulse',
  path: '/pulse',
  nav: 'pulse',
  title: () => 'Pulse',
  mount(root) {
    let scope: 'all' | 'following' = new URLSearchParams(location.search).get('scope') === 'following' ? 'following' : 'all';
    let product = new URLSearchParams(location.search).get('product') ?? '';
    const feed = feedList(() => ({ scope: scope === 'following' && me() ? 'following' : 'all', ...(product ? { product } : {}) }), () => pulseActive);
    const tabs = h('div', { class: 'tabs', role: 'tablist' });
    const tab = (value: 'all' | 'following', label: string) => {
      const t = h('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(scope === value), 'data-tab': value }, label);
      if (value === 'following') t.setAttribute('data-min-role', 'tester');
      t.addEventListener('click', () => {
        scope = value;
        tabs.querySelectorAll('.tab').forEach((x) => setAttr(x, 'aria-selected', String((x as HTMLElement).dataset.tab === value)));
        setQuery({ scope: value === 'all' ? null : value });
        feed.reload();
      });
      return t;
    };
    tabs.append(tab('all', 'All'), tab('following', 'Following'));
    const prodSel = productSelect(product, { placeholder: 'Every app' });
    prodSel.setAttribute('aria-label', 'App');
    prodSel.addEventListener('change', () => {
      product = prodSel.value;
      setQuery({ product: product || null });
      feed.reload();
    });
    root.appendChild(h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('h2', { class: 'page-title', text: 'Pulse' }), h('p', { class: 'lede', text: 'Everything happening across the Form family as it happens: reports, test sessions, verified results, grade changes, polls and releases.' })),
      h('div', { class: 'so-toolbar' }, tabs, h('span', { class: 'so-spacer' }), prodSel), feed.el));
    let signedIn = Boolean(me());
    onMe((m) => {
      if (Boolean(m) === signedIn) return;
      signedIn = Boolean(m);
      if (scope === 'following') feed.reload();
    });
    void ready.then(() => feed.reload());
  },
  enter() {
    pulseActive = true;
  },
  leave() {
    pulseActive = false;
  },
});

contribute('row.panels', {
  id: 'community', label: 'Community', order: 20, icon: 'comment',
  render: (row) => h('div', { class: 'section so-panel' }, h('p', { class: 'fine', text: 'Do you agree with this grade? Your view is shown beside the official one and never changes it.' }), stance(`row:${row.id}`), render('comments', `row:${row.id}`)),
});

contribute('product.panels', {
  id: 'community', label: 'Community', order: 10, icon: 'star',
  render: (product) => h('div', { class: 'so-product-panel' }, h('div', { class: 'so-field' }, h('span', { class: 'field-label', text: `Rate ${product.name}` }), rating(`product:${product.id}`)), follow(`product:${product.id}`, `Follow ${product.name}`)),
});

contribute('profile.tabs', {
  id: 'activity', label: 'Activity', order: 30, icon: 'pulse',
  render: (profile) => {
    const feed = feedList(() => ({ actor: profile.handle }), () => false);
    feed.reload();
    return feed.el;
  },
});

const FOLLOW_ICON: Record<string, string> = { product: 'apps', row: 'compare', report: 'bug', poll: 'polls', account: 'user', session: 'test', ticket: 'ticket', comment: 'comment' };

contribute('account.menu', {
  id: 'following', label: 'Following', order: 10, icon: 'bookmark',
  render: () => {
    const list = h('div', { class: 'menu so-following', 'aria-label': 'Following' });
    const head = h('div', { class: 'search-group', text: 'Following' });
    const box = h('div', { class: 'so-following-box' }, head, list);
    void products();
    cmd<{ target: string; title: string; url: string; kind: string }[]>('follows.list').then((items) => {
      const shown = items.slice(0, 10);
      keyed(list, shown, { key: (i) => i.target, create: (i) => h('a', { class: 'menu-item', href: i.url }, icon(FOLLOW_ICON[i.kind] ?? 'bookmark', 's'), h('span', { class: 'list-title', text: i.title }), h('span')) });
      if (!items.length) list.appendChild(h('p', { class: 'fine so-following-empty', text: 'Follow apps, reports and polls to see them here.' }));
      else if (items.length > shown.length) list.appendChild(h('p', { class: 'fine so-following-empty', text: `and ${items.length - shown.length} more` }));
    }).catch(() => show(box, false));
    return box;
  },
});
