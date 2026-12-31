import { atLeast, onMe, ready } from '../engine/session';
import { h, setAttr, show } from '../ui/dom';
import { icon } from '../ui/icons';
import { contributed, registerView, type Contributions, type Panel, type RouteContext } from './registry';
import { setQuery } from './router';

type PanelPoint = 'admin.panels' | 'mod.panels' | 'settings.panels';

function tabbedView(opts: { id: string; path: string; title: string; lede: string; point: PanelPoint; minRole: 'tester' | 'maintainer' | 'admin' }): void {
  let tabs: HTMLElement;
  let body: HTMLElement;
  let gate: HTMLElement;
  let wrap: HTMLElement;
  const built = new Map<string, HTMLElement>();
  let panels: Panel[] = [];
  let current = '';

  const select = (id: string) => {
    const panel = panels.find((p) => p.id === id) ?? panels[0];
    if (!panel) return;
    current = panel.id;
    let el = built.get(panel.id);
    if (!el) {
      el = h('div', { class: 'tab-panel', 'data-panel': panel.id }, panel.render());
      built.set(panel.id, el);
      body.appendChild(el);
    }
    for (const [pid, node] of built) show(node, pid === panel.id);
    tabs.querySelectorAll<HTMLElement>('.tab').forEach((t) => setAttr(t, 'aria-selected', String(t.dataset.tab === panel.id)));
  };

  const permitted = () => atLeast(opts.minRole);

  const refreshGate = () => {
    show(gate, !permitted());
    show(wrap, permitted());
    tabs.querySelectorAll<HTMLElement>('.tab').forEach((t) => {
      const p = panels.find((x) => x.id === t.dataset.tab);
      show(t, !p?.minRole || atLeast(p.minRole));
    });
    if (permitted() && !current && panels.length) select(new URLSearchParams(location.search).get('tab') ?? panels[0].id);
  };

  registerView({
    id: opts.id,
    path: opts.path,
    title: () => opts.title,
    mount(root: HTMLElement) {
      panels = contributed(opts.point) as Contributions[PanelPoint][];
      tabs = h('div', { class: 'tabs', role: 'tablist' });
      for (const p of panels) {
        const t = h('button', { class: 'tab', type: 'button', role: 'tab', 'data-tab': p.id, 'aria-selected': 'false' }, p.icon ? icon(p.icon, 's') : null, p.label);
        t.addEventListener('click', () => {
          select(p.id);
          setQuery({ tab: p.id });
        });
        tabs.appendChild(t);
      }
      body = h('div', { class: 'tab-body' });
      gate = h('div', { class: 'empty', hidden: true, text: opts.minRole === 'tester' ? 'Sign in to see this page.' : `This page is for the ${opts.minRole} role.` });
      wrap = h('div', { class: 'section', hidden: true }, panels.length ? tabs : h('div', { class: 'empty', text: 'Nothing here yet.' }), body);
      root.appendChild(h('div', { class: 'page' }, h('div', { class: 'page-head' }, h('h2', { class: 'page-title', text: opts.title }), h('p', { class: 'lede', text: opts.lede })), gate, wrap));
      void ready.then(refreshGate);
      onMe(refreshGate);
    },
    enter(ctx: RouteContext) {
      const tab = ctx.query.get('tab');
      if (tab && tab !== current && permitted()) select(tab);
    },
  });
}

tabbedView({ id: 'admin', path: '/admin', title: 'Admin', lede: 'Roles, products, tickets and site rules.', point: 'admin.panels', minRole: 'admin' });
tabbedView({ id: 'mod', path: '/mod', title: 'Moderation', lede: 'Triage reports, review benchmarks and grade proposals, decide data updates and resolve flags.', point: 'mod.panels', minRole: 'maintainer' });
tabbedView({ id: 'settings', path: '/settings', title: 'Your settings', lede: document.documentElement.hasAttribute('data-local') ? 'Your profile, your GitHub account and access tokens for agents.' : 'Profile, sign-in methods and access tokens for agents.', point: 'settings.panels', minRole: 'tester' });
