import { installBase } from './app/base';
import { mountShell } from './app/shell';
import { startRouter } from './app/router';
import './app/core-views';
import { events } from './engine/client';
import { load } from './engine/session';

const modules = import.meta.glob('./modules/*/index.ts', { eager: true });

function boot(): void {
  const stage = document.getElementById('fr-stage');
  if (!stage) return;
  installBase();
  document.documentElement.dataset.modules = String(Object.keys(modules).length);
  mountShell();
  void load();
  startRouter(stage);
  events.start();
}

boot();
