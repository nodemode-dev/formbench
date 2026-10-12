import { contributed, registerView, type Panel, type RouteContext } from '../../app/registry';
import { setQuery } from '../../app/router';
import { cmd, EngineError } from '../../engine/client';
import { atLeast, me, onMe } from '../../engine/session';
import type { Profile } from '../../engine/types';
import { delayedIndicator, h, setAttr, setText, show } from '../../ui/dom';
import { num, shortDate } from '../../ui/format';
import { icon } from '../../ui/icons';
import { markdown } from '../../ui/markdown';
import { avatarBox, retitle, roleTag } from './parts';

interface Block {
  el: HTMLElement;
  patch: (p: Profile) => void;
  selectTab: (id: string | null) => void;
}

const titles = new Map<string, string>();

function fig(label: string): { el: HTMLElement; value: HTMLElement; note: HTMLElement } {
  const value = h('div', { class: 'fig-value' });
  const note = h('div', { class: 'fig-note' });
  return { el: h('div', { class: 'fig' }, h('div', { class: 'fig-note ac-fig-label', text: label }), value, note), value, note };
}

function buildBlock(tabs: Panel<[Profile]>[]): Block {
  let profile: Profile | null = null;
  const face = avatarBox('l');
  const name = h('h2', { class: 'ac-prof-name' });
  const role = roleTag();
  const handle = h('span', { class: 'ac-prof-handle' });
  const rep = h('span', { class: 'num' });
  const since = h('span');
  const gh = h('a', { class: 'ac-prof-gh', target: '_blank', rel: 'noopener noreferrer', hidden: true }, icon('branch', 's'), h('span'));
  const badges = h('div', { class: 'ac-badges' });
  const edit = h('a', { class: 'btn btn-small btn-ghost', href: '/settings?tab=profile', hidden: true }, icon('edit', 's'), 'Edit profile');
  let bioSource = '';
  let bio = markdown('');
  const links = h('ul', { class: 'ac-links' });
  const about = h('div', { class: 'ac-prof-about' }, bio, links);
  const figs = { reports: fig('Reports filed'), results: fig('Test results'), sessions: fig('Test sessions'), comments: fig('Comments') };
  const tabBar = h('div', { class: 'tabs', role: 'tablist' });
  const tabBody = h('div', { class: 'tab-body ac-prof-tabbody' });
  const built = new Map<string, HTMLElement>();
  let current = '';

  const select = (id: string | null) => {
    if (!profile) return;
    const visible = tabs.filter((t) => !t.minRole || atLeast(t.minRole));
    const panel = visible.find((t) => t.id === id) ?? visible[0];
    if (!panel) return;
    current = panel.id;
    let node = built.get(panel.id);
    if (!node) {
      node = h('div', { class: 'tab-panel', 'data-panel': panel.id }, panel.render(profile));
      built.set(panel.id, node);
      tabBody.appendChild(node);
    }
    for (const [pid, n] of built) show(n, pid === panel.id);
    tabBar.querySelectorAll<HTMLElement>('.tab').forEach((t) => setAttr(t, 'aria-selected', String(t.dataset.tab === panel.id)));
  };
  for (const t of tabs) {
    const b = h('button', { class: 'tab', type: 'button', role: 'tab', 'data-tab': t.id, 'aria-selected': 'false' }, t.icon ? icon(t.icon, 's') : null, t.label);
    b.addEventListener('click', () => {
      select(t.id);
      setQuery({ tab: t.id });
    });
    tabBar.appendChild(b);
  }
  const gateTabs = () => tabBar.querySelectorAll<HTMLElement>('.tab').forEach((b) => {
    const t = tabs.find((x) => x.id === b.dataset.tab);
    show(b, !t?.minRole || atLeast(t.minRole));
  });

  const el = h('div', { class: 'ac-prof' },
    h('header', { class: 'ac-prof-head' }, face.el,
      h('div', { class: 'ac-prof-id' }, h('div', { class: 'ac-prof-line' }, name, role.el),
        h('div', { class: 'ac-prof-meta' }, handle, h('span', null, rep, ' reputation'), since, gh), badges),
      h('div', { class: 'ac-prof-actions' }, edit)),
    about,
    h('div', { class: 'figs ac-prof-figs' }, figs.reports.el, figs.results.el, figs.sessions.el, figs.comments.el),
    tabs.length ? h('div', { class: 'section' }, tabBar, tabBody) : null);

  const mine = () => show(edit, !!profile && me()?.id === profile.id);
  onMe(() => {
    mine();
    gateTabs();
  });

  const patch = (p: Profile) => {
    const first = !profile;
    profile = p;
    face.set(p);
    setText(name, p.display_name || p.handle);
    role.set(p.role);
    setText(handle, `@${p.handle}`);
    setText(rep, num(p.reputation));
    setText(since, `Member since ${shortDate(p.created_at)}`);
    show(gh, !!p.github_login);
    if (p.github_login) {
      setAttr(gh, 'href', `https://github.com/${encodeURIComponent(p.github_login)}`);
      setText(gh.lastElementChild, p.github_login);
    }
    if (badges.dataset.key !== p.badges.join('|')) badges.dataset.key = p.badges.join('|'), badges.replaceChildren(...p.badges.map((b) => h('span', { class: 'pill ac-badge' }, icon(b === 'Early tester' ? 'star' : 'verified', 's'), b)));
    if (p.bio !== bioSource || first) {
      bioSource = p.bio;
      const fresh = markdown(p.bio);
      bio.replaceWith(fresh);
      bio = fresh;
      show(bio, !!p.bio);
    }
    const linkKey = JSON.stringify(p.links);
    if (links.dataset.key !== linkKey) {
      links.dataset.key = linkKey;
      links.replaceChildren(...p.links.map((l) => h('li', null, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer nofollow' }, icon('link', 's'), l.label))));
    }
    show(links, p.links.length > 0);
    show(about, !!p.bio || p.links.length > 0);
    setText(figs.reports.value, num(p.stats.reports));
    setText(figs.reports.note, `${num(p.stats.verified_reports)} verified`);
    setText(figs.results.value, num(p.stats.results));
    setText(figs.results.note, `${num(p.stats.verified_results)} agree with the verified outcome`);
    setText(figs.sessions.value, num(p.stats.sessions));
    setText(figs.sessions.note, 'started or finished');
    setText(figs.comments.value, num(p.stats.comments));
    setText(figs.comments.note, 'on reports, rows and polls');
    mine();
    gateTabs();
    if (first) select(new URLSearchParams(location.search).get('tab'));
  };
  return { el, patch, selectTab: (id) => { if (id && id !== current) select(id); } };
}

registerView({
  id: 'profile',
  path: '/u/:handle',
  title: (ctx) => titles.get(ctx.params.handle.toLowerCase()) ?? `@${ctx.params.handle}`,
  mount(root) {
    const tabs = contributed('profile.tabs');
    const blocks = new Map<string, Block>();
    const missing = h('div', { class: 'empty', hidden: true });
    const stage = h('div', { class: 'reserve ac-prof-stage', style: '--reserve: 30rem' }, missing);
    root.appendChild(h('div', { class: 'page' }, stage));
    let active = '';
    let seq = 0;

    const reveal = (key: string | null) => {
      for (const [k, b] of blocks) show(b.el, k === key);
      show(missing, key === null);
    };

    this.enter = (ctx: RouteContext) => {
      const key = ctx.params.handle.toLowerCase();
      const known = blocks.get(key);
      if (known) {
        reveal(key);
        known.selectTab(ctx.query.get('tab'));
      }
      if (key === active && known) return;
      active = key;
      const mine = ++seq;
      const done = delayedIndicator(() => setAttr(stage, 'data-busy', ''), () => setAttr(stage, 'data-busy', null));
      cmd<Profile>('account.get', { handle: key })
        .then((p) => {
          if (mine !== seq) return;
          let block = blocks.get(key);
          if (!block) {
            block = buildBlock(tabs);
            block.el.hidden = true;
            blocks.set(key, block);
            stage.appendChild(block.el);
          }
          block.patch(p);
          reveal(key);
          titles.set(key, p.display_name || p.handle);
          if (location.pathname.toLowerCase() === `/u/${key}`) retitle(p.display_name || p.handle);
        })
        .catch((err: unknown) => {
          if (mine !== seq) return;
          active = '';
          setText(missing, err instanceof EngineError && err.status === 404 ? `No one on FormRanker goes by @${key}.` : (err as Error).message);
          reveal(null);
        })
        .finally(done);
    };
  },
});
