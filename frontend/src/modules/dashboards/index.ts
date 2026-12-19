import { registerView } from '../../app/registry';
import { mount as flows } from './flows';
import { mount as history } from './history';
import { mount as rivals } from './rivals';
import { mount as sources } from './sources';
import { mount as testing } from './testing';

const PAGES: { id: string; title: string; mount: (root: HTMLElement) => () => void }[] = [
  { id: 'flows', title: 'Flows', mount: flows },
  { id: 'history', title: 'History', mount: history },
  { id: 'rivals', title: 'Rivals', mount: rivals },
  { id: 'sources', title: 'Sources', mount: sources },
  { id: 'testing', title: 'Testing', mount: testing },
];

for (const page of PAGES) {
  registerView({
    id: `dashboard-${page.id}`,
    path: `/dashboard/${page.id}`,
    nav: 'dashboard',
    title: () => `${page.title} · Dashboards`,
    mount: (root) => {
      page.mount(root);
    },
  });
}
