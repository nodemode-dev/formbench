import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/instrument-sans';
import '@fontsource-variable/jetbrains-mono';
{
  const root = document.documentElement;
  const ready = () => root.setAttribute('data-fonts', '');
  window.setTimeout(ready, 1200);
  try {
    void Promise.all([
      document.fonts.load('800 1em "Bricolage Grotesque Variable"'),
      document.fonts.load('600 1em "Instrument Sans Variable"'),
      document.fonts.load('600 1em "JetBrains Mono Variable"'),
    ]).then(ready, ready);
  } catch {
    ready();
  }
}
import { installBase, stripBase, withBase } from './app/base';
import { mountShell } from './app/shell';
import { revealWindow } from './app/reveal';
import { startRouter } from './app/router';
import { startAgentConsent } from './app/agent-consent';
import './app/core-views';
import { events, publicConfig } from './engine/client';
import { load, me } from './engine/session';

const modules = import.meta.glob('./modules/*/index.ts', { eager: true });

function boot(): void {
  const stage = document.getElementById('fb-stage');
  if (!stage) return;
  installBase();
  document.documentElement.dataset.modules = String(Object.keys(modules).length);
  mountShell();
  void Promise.all([load(), publicConfig().catch(() => null)]).then(([, cfg]) => {
    const path = stripBase(location.pathname);
    if (!me() && !cfg?.open_read && path.replace(/\/+$/, '') !== '/signin') {
      const next = path + location.search;
      history.replaceState(history.state, '', withBase('/signin') + (next === '/' ? '' : `?next=${encodeURIComponent(next)}`));
    }
    startRouter(stage);
    revealWindow();
    events.start();
    void startAgentConsent();
  });
}

boot();
