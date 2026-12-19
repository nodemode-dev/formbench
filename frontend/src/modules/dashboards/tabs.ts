import { navigate } from '../../app/router';
import { h } from '../../ui/dom';
import { card, cardGrid, dashPage, pageHeader, skeleton, type DashTab, type PageHeader, type ToolbarOpts } from '../../ui/dashkit';

export const DASH_TABS: DashTab[] = [
  { id: 'overview', label: 'Overview', icon: 'dashboard', href: '/dashboard' },
  { id: 'flows', label: 'Flows', icon: 'flows', href: '/dashboard/flows' },
  { id: 'history', label: 'History', icon: 'history', href: '/dashboard/history' },
  { id: 'rivals', label: 'Rivals', icon: 'rivals', href: '/dashboard/rivals' },
  { id: 'sources', label: 'Sources', icon: 'sources', href: '/dashboard/sources' },
  { id: 'testing', label: 'Testing', icon: 'testing', href: '/dashboard/testing' },
  { id: 'board', label: 'Board', icon: 'board', href: '/board' },
];

export function dashTab(id: string): DashTab {
  return DASH_TABS.find((t) => t.id === id) ?? DASH_TABS[0];
}

export interface DashScaffold {
  page: HTMLElement;
  header: PageHeader;
}

export function dashScaffold(root: HTMLElement, active: string, opts: { title?: string; subtitle?: string; toolbar?: ToolbarOpts } = {}): DashScaffold {
  const page = dashPage(root);
  const header = pageHeader(page, {
    title: opts.title ?? 'Dashboards',
    subtitle: opts.subtitle,
    tabs: DASH_TABS,
    active,
    toolbar: opts.toolbar ?? {
      filter: true,
      dateRange: true,
      search: true,
      more: true,
      primary: {
        label: 'New',
        onClick: () => navigate('/test'),
        menu: [
          { label: 'New test session', icon: 'testing', onClick: () => navigate('/test') },
          { label: 'New report', icon: 'bug', onClick: () => navigate('/reports/new') },
          { label: 'New poll', icon: 'polls', onClick: () => navigate('/polls/new') },
        ],
      },
    },
  });
  return { page, header };
}

export function placeholderPage(root: HTMLElement, active: string, title: string, subtitle: string): () => void {
  const { page } = dashScaffold(root, active, { title, subtitle });
  const kpis = cardGrid(page, { columns: 4 });
  for (let i = 0; i < 4; i++) {
    const el = h('article', { class: 'dk-card dk-kpi', 'aria-hidden': 'true' });
    skeleton(el, 14).style.inlineSize = '60%';
    skeleton(el, 40).style.inlineSize = '45%';
    skeleton(el, 56);
    kpis.appendChild(el);
  }
  const grid = cardGrid(page, { columns: 2 });
  skeleton(card(grid, { title: 'Loading', span: 2 }), 280);
  skeleton(card(grid, { title: 'Loading' }), 240);
  skeleton(card(grid, { title: 'Loading' }), 240);
  return () => page.remove();
}
