import { contribute, provide } from '../../app/registry';
import { cmd } from '../../engine/client';
import { products } from '../../engine/catalog';
import type { Page, ReportDTO } from '../../engine/types';
import { h, keyed } from '../../ui/dom';
import { reportRow, patchRow } from './list';
import { makeAttachmentList, makeComments, makeFlag, makePicker, makeReportButton } from './parts';
import './detail';
import './new';
import './reports.css';

provide('comments', makeComments);
provide('attachmentPicker', makePicker);
provide('attachmentList', makeAttachmentList);
provide('flag', makeFlag);
provide('reportButton', makeReportButton);

function reportsPanel(filter: Record<string, unknown>, footer: HTMLElement | null, emptyText: string): HTMLElement {
  const list = h('div', { class: 'list rp-list' });
  const empty = h('p', { class: 'empty', hidden: true, text: emptyText });
  const el = h('div', { class: 'rp-panel-body' }, list, empty, footer);
  void products().then(() => cmd<Page<ReportDTO>>('reports.list', { ...filter, limit: 20 })).then((page) => {
    keyed(list, page.items, { key: (r) => String(r.id), create: (r) => reportRow(r, filter.author === undefined), update: patchRow });
    empty.hidden = page.items.length > 0;
  }).catch(() => {
    empty.hidden = false;
  });
  return el;
}

contribute('row.panels', {
  id: 'reports',
  label: 'Reports',
  order: 40,
  icon: 'bug',
  render: (row, product) => reportsPanel({ row: row.id, status: 'active', sort: 'top' },
    h('div', { class: 'actions' }, makeReportButton({ product: product.id, row: row.id, label: 'Report a problem with this' })),
    'Nothing reported against this row. That is good news, or nobody has looked yet.'),
});

contribute('profile.tabs', {
  id: 'reports',
  label: 'Reports',
  order: 30,
  icon: 'bug',
  render: (profile) => reportsPanel({ author: profile.handle, sort: 'new' }, null, 'No reports from this person yet.'),
});
