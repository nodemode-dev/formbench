import { registerView, render } from '../../app/registry';
import { navigate } from '../../app/router';
import { cmd, events } from '../../engine/client';
import { products, productSync } from '../../engine/catalog';
import { requireSignIn } from '../../engine/session';
import type { Page, ReportDTO, ReportKind } from '../../engine/types';
import { accountLink, productChip } from '../../ui/badges';
import { busy, h, keyed, setText, show } from '../../ui/dom';
import { productSelect, segmented } from '../../ui/fields';
import { timeEl } from '../../ui/format';
import { icon } from '../../ui/icons';
import { statusPill } from '../../ui/badges';
import { errMsg, KINDS, kindMeta } from './parts';

export function productBadge(r: Pick<ReportDTO, 'product' | 'site'>): HTMLElement {
  if (r.product) return productChip({ id: r.product, name: productSync(r.product)?.name ?? r.product });
  return h('span', { class: 'chip', text: r.site === 'formai.dev' ? 'formai.dev' : 'FormRanker' });
}

function counter(iconName: string, label: string): { el: HTMLElement; set: (n: number) => void } {
  const n = h('span', { class: 'rp-n', text: '0' });
  const el = h('span', { class: 'counter rp-counter', title: label }, icon(iconName, 's'), n, h('span', { class: 'sr-only', text: label }));
  return { el, set: (v) => setText(n, v) };
}

interface RowParts {
  pill: HTMLElement;
  title: HTMLElement;
  repro: (n: number) => void;
  comments: (n: number) => void;
}
const parts = new WeakMap<HTMLElement, RowParts>();

export function reportRow(r: ReportDTO, showAuthor = true): HTMLElement {
  const meta = kindMeta(r.kind);
  const title = h('a', { class: 'list-title', href: `/reports/${r.id}`, text: r.title });
  const pillSlot = h('span', { class: 'rp-pill-slot' }, statusPill(r.status));
  const repro = counter('verified', 'Reproductions');
  const comments = counter('comment', 'Comments');
  repro.set(r.reproductions);
  comments.set(r.comments);
  const row = h('div', { class: 'list-row rp-row', 'data-kind': r.kind },
    h('span', { class: 'rp-kind', title: meta.label }, icon(meta.icon)),
    h('div', { class: 'list-main' }, title,
      h('div', { class: 'list-meta rp-meta' }, productBadge(r), pillSlot, showAuthor ? accountLink(r.author) : null, timeEl(r.created_at))),
    h('div', { class: 'rp-side' }, render('upvote', `report:${r.id}`, null), r.kind === 'bug' ? repro.el : null, comments.el));
  parts.set(row, { pill: pillSlot, title, repro: repro.set, comments: comments.set });
  row.dataset.status = r.status;
  return row;
}

export function patchRow(el: HTMLElement, r: ReportDTO): void {
  const p = parts.get(el);
  if (!p) return;
  p.repro(r.reproductions);
  p.comments(r.comments);
  setText(p.title, r.title);
  if (el.dataset.status !== r.status) {
    el.dataset.status = r.status;
    p.pill.replaceChildren(statusPill(r.status));
  }
}

registerView({
  id: 'reports',
  path: '/reports',
  nav: 'reports',
  title: () => 'Reports',
  mount(root, ctx) {
    let kind: ReportKind | '' = (KINDS.find((k) => k.value === ctx.query.get('kind'))?.value ?? '') as ReportKind | '';
    let product = ctx.query.get('product') ?? '';
    let status: 'active' | 'all' = 'active';
    let sort: 'top' | 'new' | 'reproduced' = 'top';
    let items: ReportDTO[] = [];
    let next: number | null = null;
    let total = 0;
    let token = 0;

    const list = h('div', { class: 'list rp-list' });
    const empty = h('div', { class: 'empty rp-empty', hidden: true },
      h('p', { text: 'Nothing here yet. If you have seen something odd, or have an idea, this is the place to say so.' }));
    const more = h('button', { class: 'btn', type: 'button', text: 'Load more', hidden: true });
    const count = h('p', { class: 'rp-total rp-muted', text: '' });
    const fresh = h('p', { class: 'rp-muted', text: 'Loading reports' });

    const paint = () => {
      keyed(list, items, { key: (r) => String(r.id), create: (r) => reportRow(r), update: patchRow });
      show(empty, items.length === 0 && token === 0);
      show(more, next !== null);
      show(fresh, false);
      setText(count, total ? `${total} ${total === 1 ? 'report' : 'reports'}` : '');
    };

    const load = async (append: boolean) => {
      const mine = ++token;
      const params: Record<string, unknown> = { sort, limit: 25 };
      if (kind) params.kind = kind;
      if (product.startsWith('site:')) params.site = product.slice(5);
      else if (product) params.product = product;
      if (status === 'active') params.status = 'active';
      if (append && next !== null) params.cursor = next;
      try {
        await products();
        const page = await cmd<Page<ReportDTO>>('reports.list', params);
        if (mine !== token) return;
        items = append ? items.concat(page.items.filter((r) => !items.some((x) => x.id === r.id))) : page.items;
        next = page.next;
        total = page.total ?? items.length;
        token = 0;
        paint();
      } catch (err) {
        if (mine === token) {
          token = 0;
          setText(fresh, errMsg(err));
          show(fresh, true);
        }
      }
    };

    const kindSeg = segmented<ReportKind | ''>([{ value: '', label: 'All' }, ...KINDS.map((k) => ({ value: k.value as ReportKind | '', label: k.plural }))], kind, (v) => { kind = v; void load(false); }, 'Kind');
    const prod = productSelect(product, { allowSite: true, placeholder: 'All apps and the site' });
    prod.addEventListener('change', () => { product = prod.value; void load(false); });
    const statusSeg = segmented<'active' | 'all'>([{ value: 'active', label: 'Active' }, { value: 'all', label: 'All' }], status, (v) => { status = v; void load(false); }, 'Status');
    const sortSeg = segmented<'top' | 'new' | 'reproduced'>([{ value: 'top', label: 'Top' }, { value: 'new', label: 'New' }, { value: 'reproduced', label: 'Most reproduced' }], sort, (v) => { sort = v; void load(false); }, 'Sort');
    more.addEventListener('click', () => void busy(more, () => load(true)));

    const create = h('a', { class: 'btn btn-primary', href: '/reports/new' }, icon('plus', 's'), h('span', { text: 'New report' }));
    create.addEventListener('click', (e) => {
      if (!requireSignIn('Sign in to file a report')) {
        e.preventDefault();
        navigate('/reports/new');
      }
    });

    root.appendChild(h('div', { class: 'page rp-page' },
      h('div', { class: 'page-head rp-head' },
        h('div', null, h('p', { class: 'eyebrow', text: 'Community' }), h('h2', { class: 'page-title', text: 'Reports' }),
          h('p', { class: 'lede', text: 'Bugs people have hit, features they want, ideas and feedback about the site. Add your vote, confirm what you can reproduce, and join in.' })),
        create),
      h('div', { class: 'card rp-filters' }, kindSeg.el, h('div', { class: 'rp-filter-row' }, prod, statusSeg.el, sortSeg.el)),
      count, fresh, list, empty, h('div', { class: 'rp-more' }, more)));

    events.on('report', (e) => {
      const at = items.findIndex((r) => r.id === e.id);
      if (at < 0) return;
      const cur = items[at];
      const el = list.querySelector<HTMLElement>(`[data-key="${cur.id}"]`);
      items[at] = { ...cur, status: String(e.status ?? cur.status) as ReportDTO['status'], reproductions: Number(e.reproductions ?? cur.reproductions), comments: Number(e.comments ?? cur.comments) };
      if (el) patchRow(el, items[at]);
    });

    this.enter = (c) => {
      const k = c.query.get('kind');
      const p = c.query.get('product');
      if (k !== null && (KINDS.some((x) => x.value === k) || k === '')) { kind = k as ReportKind | ''; kindSeg.set(kind); }
      if (p !== null) { product = p; prod.value = p; }
      void load(false);
    };
  },
});
