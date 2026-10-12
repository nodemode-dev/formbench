import { registerView } from '../../app/registry';
import { navigate } from '../../app/router';
import { cmd } from '../../engine/client';
import { productSync } from '../../engine/catalog';
import { requireSignIn } from '../../engine/session';
import type { ReportDTO, ReportKind, ReportRef } from '../../engine/types';
import { busy, h, keyed, show, toggle } from '../../ui/dom';
import { detectOS, field, productSelect, select, textArea, textInput } from '../../ui/fields';
import { icon } from '../../ui/icons';
import { markdown } from '../../ui/markdown';
import { statusPill } from '../../ui/badges';
import { toast } from '../../ui/overlay';
import { errMsg, KINDS, makePicker } from './parts';

const DRAFT = 'rp-draft';

interface Draft {
  kind: ReportKind;
  product: string;
  title: string;
  body: string;
  release: string;
  os: string;
  steps: string;
  expected: string;
  actual: string;
  severity: string;
}

function readDraft(): Partial<Draft> {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT) ?? '{}') as Partial<Draft>;
  } catch {
    return {};
  }
}

registerView({
  id: 'report-new',
  path: '/reports/new',
  title: () => 'New report',
  mount(root, ctx) {
    const saved = readDraft();
    let kind: ReportKind = (KINDS.find((k) => k.value === (ctx.query.get('kind') ?? saved.kind))?.value ?? 'bug') as ReportKind;
    let rowId = ctx.query.get('row') ?? '';

    const kindCards = KINDS.map((k) => {
      const b = h('button', { class: 'card rp-kind-card', type: 'button', role: 'radio', 'data-kind': k.value, 'aria-checked': 'false' },
        icon(k.icon), h('strong', { text: k.label }), h('span', { class: 'rp-muted', text: k.blurb }));
      b.addEventListener('click', () => { setKind(k.value); persist(); });
      return b;
    });
    const product = productSelect(ctx.query.get('product') ?? saved.product ?? '', { allowSite: true, placeholder: 'Choose an app or the site' });
    const title = textInput({ maxLength: 200, placeholder: 'A short, specific summary', value: saved.title ?? '' });
    const body = textArea({ rows: 6, maxLength: 20000, placeholder: 'What happened, or what do you have in mind? Markdown works.', value: saved.body ?? '' });
    const preview = h('div', { class: 'rp-preview', hidden: true });
    const previewBtn = h('button', { class: 'btn btn-ghost btn-small', type: 'button', text: 'Preview' });
    previewBtn.addEventListener('click', () => {
      const on = preview.hidden === true;
      if (on) preview.replaceChildren(markdown(body.value || '*Nothing to preview yet.*'));
      show(preview, on);
      show(body, !on);
      previewBtn.textContent = on ? 'Keep writing' : 'Preview';
    });
    const release = textInput({ maxLength: 40, placeholder: 'Leave blank for the current version', value: saved.release ?? '' });
    const os = textInput({ maxLength: 60, placeholder: 'macOS, Windows, Linux', value: saved.os ?? detectOS() });
    const steps = textArea({ rows: 4, maxLength: 10000, placeholder: '1. Open...\n2. Click...', value: saved.steps ?? '' });
    const expected = textArea({ rows: 2, maxLength: 5000, value: saved.expected ?? '' });
    const actual = textArea({ rows: 2, maxLength: 5000, value: saved.actual ?? '' });
    const severity = select([{ value: '', label: 'Not sure' }, { value: 'low', label: 'Low, a nuisance' }, { value: 'medium', label: 'Medium, gets in the way' }, { value: 'high', label: 'High, blocks real work' }, { value: 'critical', label: 'Critical, data loss or crash' }], saved.severity ?? '');
    const picker = makePicker();
    const rowNote = h('p', { class: 'rp-rownote rp-muted', hidden: true });
    const rowDrop = h('button', { class: 'link-btn', type: 'button', text: 'Remove' });
    rowNote.append('This report is about a comparison row. ', rowDrop);
    rowDrop.addEventListener('click', () => { rowId = ''; show(rowNote, false); });

    const bugBox = h('div', { class: 'card rp-bug' },
      h('h3', { class: 'section-title', text: 'Help others reproduce it' }),
      h('div', { class: 'rp-two' }, field('App version', release), field('Your system', os)),
      field('Steps to reproduce', steps),
      h('div', { class: 'rp-two' }, field('What you expected', expected), field('What happened instead', actual)),
      field('How bad is it?', severity));

    const similarList = h('ul', { class: 'rp-similar-list' });
    const similar = h('div', { class: 'card rp-similar', hidden: true },
      h('p', { class: 'eyebrow', text: 'Already reported?' }),
      h('p', { class: 'rp-muted', text: 'These look close. If one is yours, add your vote or a reproduction there instead.' }), similarList);
    let timer = 0;
    let seq = 0;
    const lookup = () => {
      window.clearTimeout(timer);
      const text = title.value.trim();
      if (text.length < 8) { show(similar, false); return; }
      timer = window.setTimeout(async () => {
        const mine = ++seq;
        try {
          const params: Record<string, unknown> = { title: text, kind };
          if (product.value && !product.value.startsWith('site:')) params.product = product.value;
          const found = await cmd<ReportRef[]>('reports.similar', params);
          if (mine !== seq) return;
          keyed(similarList, found, {
            key: (r) => String(r.id),
            create: (r) => h('li', null, icon('link', 's'), h('a', { href: `/reports/${r.id}`, target: '_blank', rel: 'noopener', text: r.title }), statusPill(r.status)),
          });
          show(similar, found.length > 0);
        } catch {
          show(similar, false);
        }
      }, 450);
    };

    const setKind = (k: ReportKind) => {
      kind = k;
      for (const c of kindCards) {
        const on = c.dataset.kind === k;
        c.setAttribute('aria-checked', String(on));
        toggle(c, 'is-on', on);
      }
      show(bugBox, k === 'bug');
      lookup();
    };

    const snapshot = (): Draft => ({ kind, product: product.value, title: title.value, body: body.value, release: release.value, os: os.value, steps: steps.value, expected: expected.value, actual: actual.value, severity: severity.value });
    function persist(): void {
      try { sessionStorage.setItem(DRAFT, JSON.stringify(snapshot())); } catch { /* storage unavailable */ }
    }
    for (const el of [product, title, body, release, os, steps, expected, actual, severity]) el.addEventListener('input', persist);
    product.addEventListener('change', () => { persist(); lookup(); });
    title.addEventListener('input', lookup);

    const problem = h('p', { class: 'ac-alert', role: 'alert', hidden: true });
    const submit = h('button', { class: 'btn btn-primary', type: 'button', text: 'Send report' });
    submit.addEventListener('click', () => {
      persist();
      if (!requireSignIn('Sign in to send your report. Your draft is saved.')) return;
      const t = title.value.trim();
      const fail = (m: string) => { problem.textContent = m; show(problem, true); };
      if (t.length < 5) return fail('Give it a short title of at least 5 characters.');
      if (!product.value) return fail('Choose which app, or the site, this is about.');
      show(problem, false);
      void busy(submit, async () => {
        const params: Record<string, unknown> = { kind, title: t, body: body.value.trim() };
        if (product.value.startsWith('site:')) params.site = product.value.slice(5);
        else params.product = product.value;
        if (rowId) params.rows = [rowId];
        const ids = picker.ids();
        if (ids.length) params.attachments = ids;
        if (kind === 'bug') {
          if (release.value.trim()) params.release = release.value.trim();
          if (os.value.trim()) params.environment = { os: os.value.trim() };
          if (steps.value.trim()) params.steps = steps.value.trim();
          if (expected.value.trim()) params.expected = expected.value.trim();
          if (actual.value.trim()) params.actual = actual.value.trim();
          if (severity.value) params.severity = severity.value;
        }
        try {
          const res = await cmd<{ report: ReportDTO; similar: ReportRef[] }>('reports.submit', params);
          try { sessionStorage.removeItem(DRAFT); } catch { /* ignore */ }
          picker.clear();
          toast('Thanks, your report is in.', 'ok');
          navigate(`/reports/${res.report.id}`);
        } catch (err) {
          fail(errMsg(err));
        }
      });
    });

    root.appendChild(h('div', { class: 'page rp-page rp-new' },
      h('div', { class: 'page-head' }, h('p', { class: 'eyebrow', text: 'Community' }), h('h2', { class: 'page-title', text: 'New report' }),
        h('p', { class: 'lede', text: 'Tell us what you found or what you wish existed. Clear and kind beats long.' })),
      h('div', { class: 'rp-kinds', role: 'radiogroup', 'aria-label': 'What kind of report' }, kindCards),
      h('div', { class: 'card rp-form' },
        field('Which app is it about?', product),
        rowNote,
        field('Title', title),
        similar,
        h('div', { class: 'field' }, h('div', { class: 'rp-label-row' }, h('span', { class: 'field-label', text: 'Details' }), previewBtn), body, preview)),
      bugBox,
      h('div', { class: 'card' }, h('h3', { class: 'section-title', text: 'Screenshots and files' }), picker.el),
      problem,
      h('div', { class: 'actions' }, submit, h('a', { class: 'btn btn-ghost', href: '/reports', text: 'Cancel' }))));

    setKind(kind);
    show(rowNote, !!rowId);
    this.enter = (c) => {
      const k = c.query.get('kind');
      if (k && KINDS.some((x) => x.value === k)) setKind(k as ReportKind);
      const p = c.query.get('product');
      if (p) {
        product.value = p;
        if (!product.value && productSync(p)) product.value = p;
      }
      const r = c.query.get('row');
      if (r) { rowId = r; show(rowNote, true); }
    };
  },
});
