import { h, keyed, setAttr, setText } from '../dom';
import type { Chart } from './core';
import './vs.css';

export interface GridCol {
  key: string;
  label: string;
  note?: string;
  kind: 'form' | 'base' | 'other';
  derived?: boolean;
  thin?: boolean;
}

export interface GridRow {
  key: string;
  label: string;
  note?: string;
  values: Record<string, number | null>;
  reads?: Record<string, number | null>;
  tips?: Record<string, string>;
}

export interface BarGridOpts {
  label: string;
  corner: string;
  cols: GridCol[];
  rows: GridRow[];
  lead?: string;
  leadWord?: string;
  onPick?: (row: string) => void;
}

export function barGrid(host: HTMLElement, opts: BarGridOpts): Chart<BarGridOpts> {
  let o = opts;
  const corner = h('th', { scope: 'col', class: 'bg-first' });
  const headRow = h('tr', null, corner);
  const body = h('tbody');
  const caption = h('caption', { class: 'fb-chart-sr' });
  const table = h('table', { class: 'bg-table' }, caption, h('thead', null, headRow), body);
  const root = h('div', { class: 'bg-wrap', tabindex: '0', role: 'region' }, table);
  host.appendChild(root);

  const fillCell = (td: HTMLElement, r: GridRow, c: GridCol) => {
    const v = r.values[c.key] ?? null;
    const lead = o.lead ? r.values[o.lead] ?? null : null;
    const ahead = Boolean(o.lead && c.key !== o.lead && c.kind === 'other' && !c.thin && v !== null && lead !== null && v > lead);
    setAttr(td, 'data-kind', c.kind);
    setAttr(td, 'data-derived', c.derived ? '' : null);
    setAttr(td, 'data-ahead', ahead ? '' : null);
    setAttr(td, 'data-empty', v === null ? '' : null);
    setAttr(td, 'title', r.tips?.[c.key] ?? null);
    const size = (el: HTMLElement | null, n: number) => {
      const w = `${Math.max(0, Math.min(100, n)).toFixed(1)}%`;
      if (el && el.style.inlineSize !== w) el.style.inlineSize = w;
    };
    size(td.querySelector('.bg-fill'), v ?? 0);
    size(td.querySelector('.bg-more'), Math.max(0, (r.reads?.[c.key] ?? v ?? 0) - (v ?? 0)));
    setText(td.querySelector('.bg-num'), v === null ? 'n/a' : String(Math.round(v)));
    setText(td.querySelector('.bg-word'), ahead ? o.leadWord ?? 'ahead' : '');
  };

  const fillRow = (tr: HTMLElement, r: GridRow) => {
    const th = tr.firstElementChild as HTMLElement;
    setText(th.querySelector('.bg-label'), r.label);
    setText(th.querySelector('.bg-note'), r.note ?? '');
    const list = [{ key: '' } as GridCol, ...o.cols];
    keyed(tr, list, {
      key: (c) => c.key,
      create: (c) => {
        const td = h('td', { class: 'bg-cell' }, h('span', { class: 'bg-track', 'aria-hidden': 'true' }, h('i', { class: 'bg-fill' }), h('i', { class: 'bg-more' })), h('span', { class: 'bg-read' }, h('b', { class: 'bg-num' }), h('span', { class: 'bg-word' })));
        fillCell(td, r, c);
        return td;
      },
      update: (td, c) => {
        if (c.key) fillCell(td, r, c);
      },
    });
  };

  const update = (next: BarGridOpts) => {
    o = next;
    setText(caption, o.label);
    setAttr(root, 'aria-label', o.label);
    setText(corner, o.corner);
    corner.dataset.key = '';
    root.style.setProperty('--bg-cols', String(o.cols.length));
    keyed(headRow, [{ key: '' } as GridCol, ...o.cols], {
      key: (c) => c.key,
      create: (c) => {
        const th = h('th', { scope: 'col', class: 'bg-head' }, h('span', { class: 'bg-hname', text: c.label }), h('small', { class: 'bg-hnote', text: c.note ?? '' }));
        setAttr(th, 'data-kind', c.kind);
        return th;
      },
      update: (th, c) => {
        if (!c.key) return;
        setText(th.querySelector('.bg-hname'), c.label);
        setText(th.querySelector('.bg-hnote'), c.note ?? '');
        setAttr(th, 'data-kind', c.kind);
      },
    });
    keyed(body, o.rows, {
      key: (r) => r.key,
      create: (r) => {
        const label = o.onPick ? h('button', { type: 'button', class: 'bg-label' }) : h('span', { class: 'bg-label' });
        if (o.onPick) label.addEventListener('click', () => o.onPick?.(r.key));
        const th = h('th', { scope: 'row', class: 'bg-first' }, label, h('small', { class: 'bg-note' }));
        th.dataset.key = '';
        const tr = h('tr', null, th);
        fillRow(tr, r);
        return tr;
      },
      update: fillRow,
    });
  };
  update(opts);
  return { update, destroy: () => root.remove() };
}
