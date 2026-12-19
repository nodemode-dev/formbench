import './prefs.css';
import { registerView } from '../../app/registry';
import { navigate, onRoute, setQuery } from '../../app/router';
import { h, setAttr } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { applyLooks } from './looks';
import { categoryIds, closePrefs, isPrefsOpen, onCategoryPick, onPrefsClose, openPrefs, togglePrefs } from './panels';

applyLooks();

const BUTTON = 'fb-prefs-btn';
let viaRoute = false;
let routeLeaving = false;
let routes = 0;
let cameFromApp = false;

function syncButton(): void {
  const btn = document.getElementById(BUTTON);
  if (!btn) return;
  setAttr(btn, 'aria-haspopup', 'dialog');
  setAttr(btn, 'aria-expanded', String(isPrefsOpen()));
}

function wanted(value: unknown): string | null {
  return typeof value === 'string' && categoryIds().includes(value) ? value : null;
}

function bind(): void {
  const btn = document.getElementById(BUTTON);
  if (btn) {
    setAttr(btn, 'aria-haspopup', 'dialog');
    setAttr(btn, 'aria-controls', 'pf-pane');
    setAttr(btn, 'aria-expanded', 'false');
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      togglePrefs();
      syncButton();
    });
  } else {
    document.documentElement.setAttribute('data-prefs-button', 'missing');
  }
  window.addEventListener('fb:prefs-open', (e) => {
    const detail = (e as CustomEvent<{ category?: string } | string | undefined>).detail;
    openPrefs(wanted(typeof detail === 'string' ? detail : detail?.category));
    syncButton();
  });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === ',') {
      e.preventDefault();
      togglePrefs();
      syncButton();
    }
  });
}

onPrefsClose((byLink) => {
  syncButton();
  if (!viaRoute || routeLeaving || byLink) return;
  viaRoute = false;
  if (cameFromApp) history.back();
  else navigate('/', true);
});

onCategoryPick((id) => {
  if (viaRoute) setQuery({ cat: id });
});

onRoute(() => {
  routes += 1;
});

registerView({
  id: 'prefs',
  path: '/prefs',
  nav: 'prefs',
  title: () => 'Preferences',
  mount(root) {
    const again = h('button', { class: 'btn', type: 'button' }, icon('settings', 's'), h('span', { text: 'Open Preferences' }));
    again.addEventListener('click', () => {
      viaRoute = true;
      openPrefs();
      syncButton();
    });
    root.appendChild(h('div', { class: 'page pf-route' },
      h('div', { class: 'page-head' }, h('h2', { class: 'page-title', text: 'Preferences' }),
        h('p', { class: 'lede', text: 'Theme, data, the stage, your account, agents, shortcuts and what FormBench is.' })),
      again));
  },
  enter(ctx) {
    cameFromApp = routes > 0;
    viaRoute = true;
    openPrefs(wanted(ctx.query.get('cat')));
    syncButton();
  },
  leave() {
    routeLeaving = true;
    if (isPrefsOpen()) closePrefs(true);
    routeLeaving = false;
    viaRoute = false;
  },
});

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind, { once: true });
else bind();
