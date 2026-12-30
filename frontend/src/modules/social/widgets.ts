import { cmd, events } from '../../engine/client';
import { me, onMe, requireSignIn } from '../../engine/session';
import type { FollowStateDTO, NotificationDTO, Page, TallyDTO } from '../../engine/types';
import { h, keyed, setAttr, setText, show } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { openPopover, toast, type PopoverHandle } from '../../ui/overlay';
import { relTime } from '../../ui/format';

interface Holder<T> {
  fn: (value: T) => void;
}

const keep = new WeakMap<HTMLElement, Holder<unknown>[]>();

function store<T>(command: string) {
  const sinks = new Map<string, Set<WeakRef<Holder<T>>>>();
  let queue = new Set<string>();
  let scheduled = false;
  const deliver = (target: string, value: T) => {
    const set = sinks.get(target);
    if (!set) return;
    for (const ref of set) {
      const holder = ref.deref();
      if (holder) holder.fn(value);
      else set.delete(ref);
    }
  };
  const flush = async () => {
    scheduled = false;
    const list = [...queue];
    queue = new Set();
    for (let i = 0; i < list.length; i += 400) {
      try {
        const res = await cmd<Record<string, T>>(command, { targets: list.slice(i, i + 400) });
        for (const [k, v] of Object.entries(res)) deliver(k, v);
      } catch {
        continue;
      }
    }
  };
  const request = (target: string) => {
    queue.add(target);
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(() => void flush());
    }
  };
  const watch = (el: HTMLElement, target: string, fn: (value: T) => void) => {
    const holder: Holder<T> = { fn };
    const list = keep.get(el) ?? [];
    list.push(holder as Holder<unknown>);
    keep.set(el, list);
    let set = sinks.get(target);
    if (!set) {
      set = new Set();
      sinks.set(target, set);
    }
    set.add(new WeakRef(holder));
  };
  const refreshAll = () => {
    for (const [target, set] of sinks) {
      for (const ref of set) if (!ref.deref()) set.delete(ref);
      if (set.size) request(target);
      else sinks.delete(target);
    }
  };
  return { request, watch, deliver, refreshAll };
}

const tallies = store<TallyDTO>('votes.tally');
const follows = store<FollowStateDTO>('follows.state');

events.on('vote', (e) => {
  const t = e.tally as TallyDTO | undefined;
  if (t && typeof e.target === 'string') tallies.deliver(e.target, { ...t, mine: undefined as unknown as TallyDTO['mine'] });
});

let who: number | null = null;
onMe((next) => {
  const id = next?.id ?? null;
  if (id === who) return;
  who = id;
  tallies.refreshAll();
  follows.refreshAll();
});

function failed(err: unknown): void {
  toast((err as Error).message || 'That did not work', 'fault');
}

function counter(): HTMLElement {
  return h('span', { class: 'so-count num' });
}

export function upvote(target: string, initial?: TallyDTO | null, label?: string): HTMLElement {
  const count = counter();
  const name = label || 'Upvote';
  const btn = h('button', { class: 'so-up', type: 'button', 'aria-pressed': 'false', title: name }, icon('up', 's'), count, h('span', { class: 'sr-only', text: name }));
  let up = 0;
  let mine = false;
  let seq = 0;
  let pending = 0;
  const paint = () => {
    setText(count, String(up));
    setAttr(btn, 'aria-pressed', String(mine));
  };
  const apply = (t: TallyDTO) => {
    if (pending) return;
    up = t.up;
    if (t.mine && 'up' in t.mine) mine = Boolean(t.mine.up);
    paint();
  };
  tallies.watch(btn, target, apply);
  if (initial) apply(initial);
  else tallies.request(target);
  btn.addEventListener('click', () => {
    if (!requireSignIn('Sign in to vote')) return;
    const before = { up, mine };
    mine = !mine;
    up = Math.max(0, up + (mine ? 1 : -1));
    paint();
    const my = ++seq;
    pending += 1;
    cmd<TallyDTO>('votes.cast', { target, dimension: 'up', value: mine ? 1 : 0 })
      .then((t) => {
        if (my !== seq) return;
        up = t.up;
        mine = Boolean(t.mine?.up);
      })
      .catch((err) => {
        if (my === seq) ({ up, mine } = before);
        failed(err);
      })
      .finally(() => {
        pending -= 1;
        paint();
      });
  });
  return btn;
}

const GRADES: { value: string; label: string }[] = [
  { value: 'full', label: 'Full' },
  { value: 'partial', label: 'Partial' },
  { value: 'none', label: 'Missing' },
];

export function stance(rowTarget: string, initial?: TallyDTO | null): HTMLElement {
  const agreeN = counter();
  const disagreeN = counter();
  const mattersN = counter();
  const agree = h('button', { class: 'so-chip', type: 'button', 'aria-pressed': 'false' }, icon('agree', 's'), h('span', { text: 'Agree' }), agreeN);
  const disagree = h('button', { class: 'so-chip', type: 'button', 'aria-pressed': 'false', 'aria-haspopup': 'dialog' }, icon('disagree', 's'), h('span', { text: 'Disagree' }), disagreeN);
  const matters = h('button', { class: 'so-chip so-matters', type: 'button', 'aria-pressed': 'false' }, icon('heart', 's'), h('span', { text: 'Matters to me' }), mattersN);
  const el = h('div', { class: 'so-stance', role: 'group', 'aria-label': 'Do you agree with this grade?' }, agree, disagree, matters);
  const s = { agree: 0, disagree: 0, matters: 0, stance: null as 'agree' | 'disagree' | null, grade: null as string | null, mine: false };
  let pending = 0;
  const paint = () => {
    setText(agreeN, String(s.agree));
    setText(disagreeN, String(s.disagree));
    setText(mattersN, String(s.matters));
    setAttr(agree, 'aria-pressed', String(s.stance === 'agree'));
    setAttr(disagree, 'aria-pressed', String(s.stance === 'disagree'));
    setAttr(disagree, 'title', s.stance === 'disagree' && s.grade ? `You would grade it ${s.grade}` : null);
    setAttr(matters, 'aria-pressed', String(s.mine));
  };
  const apply = (t: TallyDTO) => {
    if (pending) return;
    s.agree = t.agree;
    s.disagree = t.disagree;
    s.matters = t.matters;
    if (t.mine) {
      s.stance = t.mine.stance ?? null;
      s.grade = t.mine.grade ?? null;
      s.mine = Boolean(t.mine.matters);
    }
    paint();
  };
  tallies.watch(el, rowTarget, apply);
  if (initial) apply(initial);
  else tallies.request(rowTarget);
  const send = (params: Record<string, unknown>, change: () => void) => {
    const before = { ...s };
    change();
    paint();
    pending += 1;
    cmd<TallyDTO>('votes.cast', { target: rowTarget, ...params })
      .then((t) => {
        pending -= 1;
        apply(t);
      })
      .catch((err) => {
        pending -= 1;
        Object.assign(s, before);
        paint();
        failed(err);
      });
  };
  const setStance = (next: 'agree' | 'disagree' | null, grade: string | null) => {
    send({ dimension: 'stance', stance: next, grade }, () => {
      if (s.stance) s[s.stance] -= 1;
      if (next) s[next] += 1;
      s.stance = next;
      s.grade = grade;
    });
  };
  agree.addEventListener('click', () => {
    if (!requireSignIn('Sign in to vote')) return;
    setStance(s.stance === 'agree' ? null : 'agree', null);
  });
  let pop: PopoverHandle | null = null;
  disagree.addEventListener('click', () => {
    if (!requireSignIn('Sign in to vote')) return;
    if (s.stance === 'disagree') {
      setStance(null, null);
      return;
    }
    if (pop) return pop.close();
    const choose = (grade: string | null) => {
      pop?.close();
      setStance('disagree', grade);
    };
    const buttons = GRADES.map((g) => h('button', { class: 'pill so-grade', type: 'button', 'data-grade': g.value, text: g.label, onclick: () => choose(g.value) }));
    const body = h('div', { class: 'so-pop' }, h('p', { class: 'so-pop-title', text: 'Which grade would you give?' }),
      h('div', { class: 'so-pop-row' }, ...buttons, h('button', { class: 'link-btn', type: 'button', text: 'Skip', onclick: () => choose(null) })));
    pop = openPopover(disagree, body, { align: 'start', width: '17rem', onClose: () => { pop = null; } });
    buttons[0].focus();
  });
  matters.addEventListener('click', () => {
    if (!requireSignIn('Sign in to vote')) return;
    send({ dimension: 'matters', value: s.mine ? 0 : 1 }, () => {
      s.mine = !s.mine;
      s.matters += s.mine ? 1 : -1;
    });
  });
  return el;
}

export function rating(productTarget: string, initial?: TallyDTO | null): HTMLElement {
  const stars = [1, 2, 3, 4, 5].map((n) =>
    h('button', { class: 'so-star', type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': `${n} star${n > 1 ? 's' : ''}`, tabindex: n === 1 ? '0' : '-1', 'data-n': String(n) },
      icon('star', 's', 'so-star-off'), icon('star-fill', 's', 'so-star-on')));
  const group = h('div', { class: 'so-stars', role: 'radiogroup', 'aria-label': 'Your rating' }, ...stars);
  const summary = h('span', { class: 'so-rating-sum num' });
  const el = h('div', { class: 'so-rating' }, group, summary);
  let avg: number | null = null;
  let n = 0;
  let mine = 0;
  let hover = 0;
  let pending = 0;
  let timer = 0;
  const paint = () => {
    const lit = hover || mine;
    stars.forEach((b, i) => {
      setAttr(b, 'data-on', i < lit ? '' : null);
      setAttr(b, 'aria-checked', String(i + 1 === mine));
      setAttr(b, 'tabindex', (mine ? i + 1 === mine : i === 0) ? '0' : '-1');
    });
    setText(summary, n ? `${avg?.toFixed(1)} · ${n} rating${n === 1 ? '' : 's'}` : 'No ratings yet');
  };
  const apply = (t: TallyDTO) => {
    if (pending) return;
    avg = t.rating_avg;
    n = t.rating_count;
    if (t.mine && 'rating' in t.mine) mine = t.mine.rating ?? 0;
    paint();
  };
  tallies.watch(el, productTarget, apply);
  if (initial) apply(initial);
  else tallies.request(productTarget);
  const choose = (value: number) => {
    if (!requireSignIn('Sign in to rate this app')) return;
    const before = { avg, n, mine };
    const total = (avg ?? 0) * n - mine + value;
    n = n + (mine ? 0 : 1) - (value ? 0 : 1);
    avg = n ? total / n : null;
    mine = value;
    paint();
    window.clearTimeout(timer);
    pending += 1;
    timer = window.setTimeout(() => {
      cmd<TallyDTO>('votes.cast', { target: productTarget, dimension: 'rating', value: mine })
        .then((t) => {
          pending = 0;
          apply(t);
        })
        .catch((err) => {
          pending = 0;
          ({ avg, n, mine } = before);
          paint();
          failed(err);
        });
    }, 450);
  };
  stars.forEach((b, i) => {
    b.addEventListener('click', () => choose(mine === i + 1 ? 0 : i + 1));
    b.addEventListener('pointerenter', () => {
      hover = i + 1;
      paint();
    });
    b.addEventListener('keydown', (e) => {
      let next = 0;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = Math.min(5, (mine || 0) + 1);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = Math.max(1, (mine || 2) - 1);
      else if (e.key === 'Home') next = 1;
      else if (e.key === 'End') next = 5;
      else if (e.key === 'Delete' || e.key === 'Backspace') next = -1;
      else return;
      e.preventDefault();
      choose(next < 0 ? 0 : next);
      stars[Math.max(0, (mine || 1) - 1)].focus();
    });
  });
  group.addEventListener('pointerleave', () => {
    hover = 0;
    paint();
  });
  paint();
  return el;
}

export function follow(target: string, label?: string): HTMLElement {
  const count = counter();
  const off = h('span', { class: 'so-follow-off', text: label || 'Follow' });
  const on = h('span', { class: 'so-follow-on', text: 'Following' });
  const btn = h('button', { class: 'btn btn-small btn-ghost so-follow', type: 'button', 'aria-pressed': 'false' }, icon('bookmark', 's'), h('span', { class: 'so-follow-label' }, off, on), count);
  let state: FollowStateDTO = { on: false, followers: 0 };
  let pending = 0;
  let loaded = false;
  const paint = () => {
    setAttr(btn, 'aria-pressed', String(state.on));
    if (loaded) setText(count, String(state.followers));
  };
  follows.watch(btn, target, (s) => {
    if (pending) return;
    loaded = true;
    state = s;
    paint();
  });
  follows.request(target);
  btn.addEventListener('click', () => {
    if (!requireSignIn('Sign in to follow')) return;
    const before = state;
    state = { on: !state.on, followers: Math.max(0, state.followers + (state.on ? -1 : 1)) };
    paint();
    pending += 1;
    cmd<{ on: boolean; followers: number }>('follows.set', { target, on: state.on })
      .then((r) => {
        state = { on: r.on, followers: r.followers };
      })
      .catch((err) => {
        state = before;
        failed(err);
      })
      .finally(() => {
        pending -= 1;
        paint();
      });
  });
  return btn;
}

const NOTE_ICON: Record<string, string> = { comment: 'comment', report: 'bug', poll: 'polls', release: 'tag', role: 'verified', proposal: 'compare', ticket: 'ticket', session: 'test' };

export function iconFor(kind: string, table: Record<string, string>): string {
  return table[kind.split('.')[0]] ?? 'pulse';
}

export function bell(): HTMLElement {
  const dot = h('span', { class: 'so-bell-dot', 'aria-hidden': 'true' });
  const btn = h('button', { class: 'icon-btn so-bell', type: 'button', 'aria-label': 'Notifications', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, icon('bell'), dot);
  const list = h('ol', { class: 'so-bell-list' });
  const empty = h('p', { class: 'so-bell-empty', text: 'Nothing yet. Replies, changes to your reports and polls you follow land here.' });
  const more = h('button', { class: 'link-btn', type: 'button', text: 'Load more', hidden: true });
  const markAll = h('button', { class: 'link-btn', type: 'button', text: 'Mark all read' });
  const panel = h('section', { class: 'so-bell-panel', 'aria-label': 'Notifications' },
    h('header', { class: 'so-bell-head' }, h('h2', { text: 'Notifications' }), markAll), list, empty, h('div', { class: 'so-bell-foot' }, more));
  let unread = 0;
  let items: NotificationDTO[] = [];
  let next: number | null = null;
  let loaded = false;
  let pop: PopoverHandle | null = null;
  const setUnread = (n: number) => {
    unread = Math.max(0, n);
    setAttr(btn, 'data-unread', unread ? '' : null);
    setAttr(btn, 'aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications');
  };
  const markRead = (ids: number[] | null) => {
    items = items.map((i) => (ids === null || ids.includes(i.id) ? { ...i, read: true } : i));
    paintList();
    cmd<{ unread: number }>('notifications.read', ids === null ? { all: true } : { ids })
      .then((r) => setUnread(r.unread))
      .catch(failed);
  };
  const create = (n: NotificationDTO) => {
    const text = h('span', { class: 'so-note-text', text: n.text });
    const time = h('time', { class: 'so-note-time num', 'data-at': n.created_at, text: relTime(n.created_at) });
    const body = n.target_url ? h('a', { class: 'so-note-main', href: n.target_url }, text, time) : h('div', { class: 'so-note-main' }, text, time);
    const li = h('li', { class: 'so-note' }, h('span', { class: 'so-note-icon' }, icon(iconFor(n.kind, NOTE_ICON), 's')), body);
    body.addEventListener('click', () => {
      if (!n.read) markRead([n.id]);
      pop?.close();
    });
    return li;
  };
  const paintList = () => {
    keyed(list, items, { key: (i) => String(i.id), create, update: (el, i) => setAttr(el, 'data-unread', i.read ? null : '') });
    for (const i of items) setAttr(list.querySelector(`[data-key="${i.id}"]`), 'data-unread', i.read ? null : '');
    show(empty, loaded && !items.length);
    show(more, next !== null);
  };
  const fetchPage = async (cursor: number | null) => {
    const res = await cmd<Page<NotificationDTO> & { unread: number }>('notifications.list', cursor ? { cursor, limit: 20 } : { limit: 20 });
    setUnread(res.unread);
    return res;
  };
  const load = async () => {
    try {
      const res = await fetchPage(null);
      const known = new Set(items.map((i) => i.id));
      const fresh = res.items.filter((i) => !known.has(i.id));
      const before = panel.parentElement?.scrollHeight ?? 0;
      const scroller = panel.parentElement;
      items = loaded ? [...fresh, ...items] : res.items;
      if (!loaded) next = res.next;
      loaded = true;
      paintList();
      if (scroller && scroller.scrollTop > 0) scroller.scrollTop += scroller.scrollHeight - before;
    } catch (err) {
      failed(err);
    }
  };
  btn.addEventListener('click', () => {
    if (pop) return pop.close();
    pop = openPopover(btn, panel, { align: 'end', width: 'min(24rem, calc(100vw - 24px))', onClose: () => { pop = null; } });
    if (!loaded) void load();
  });
  markAll.addEventListener('click', () => markRead(null));
  more.addEventListener('click', async () => {
    if (next === null) return;
    try {
      const res = await fetchPage(next);
      items = [...items, ...res.items.filter((i) => !items.some((x) => x.id === i.id))];
      next = res.next;
      paintList();
    } catch (err) {
      failed(err);
    }
  });
  events.on('notification', () => {
    if (!me()) return;
    setUnread(unread + 1);
    if (loaded) void load();
  });
  let owner: number | null = null;
  onMe((m) => {
    if ((m?.id ?? null) === owner) return;
    owner = m?.id ?? null;
    items = [];
    next = null;
    loaded = false;
    paintList();
    setUnread(m?.unread ?? 0);
  });
  window.setInterval(() => {
    if (!pop) return;
    list.querySelectorAll<HTMLElement>('time[data-at]').forEach((t) => setText(t, relTime(t.dataset.at)));
  }, 60000);
  return btn;
}
