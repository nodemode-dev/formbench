import { contributed, registerView, render } from '../../app/registry';
import { cmd, events } from '../../engine/client';
import { products } from '../../engine/catalog';
import { atLeast, atLeastOrOwner, onMe, requireSignIn } from '../../engine/session';
import type { ReportDetailDTO, ReportDTO, ReportStatus } from '../../engine/types';
import { accountLink, STATUS_LABEL, statusPill } from '../../ui/badges';
import { busy, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { detectOS, field, select, textArea, textInput } from '../../ui/fields';
import { dateTime, timeEl } from '../../ui/format';
import { icon } from '../../ui/icons';
import { markdown } from '../../ui/markdown';
import { openDialog, toast } from '../../ui/overlay';
import { productBadge } from './list';
import { errMsg, kindMeta } from './parts';

const SETTABLE: ReportStatus[] = ['open', 'triaged', 'verified', 'in_progress', 'fixed', 'verified_fixed', 'roadmap', 'wont_fix', 'closed'];

function nonEmpty(label: string, text: string): HTMLElement | null {
  return text.trim() ? h('div', { class: 'rp-fact' }, h('dt', { text: label }), h('dd', { class: 'rp-pre', text })) : null;
}

registerView({
  id: 'report',
  path: '/reports/:id',
  title: () => 'Report',
  mount(root, ctx) {
    let id = 0;
    let data: ReportDetailDTO | null = null;
    let built = 0;
    let timer = 0;

    const back = h('a', { class: 'link-btn rp-back', href: '/reports' }, icon('fold', 's'), h('span', { text: 'All reports' }));
    const kindIcon = h('span', { class: 'rp-kind rp-kind-lg' });
    const eyebrow = h('p', { class: 'eyebrow' });
    const title = h('h2', { class: 'page-title rp-title' });
    const meta = h('div', { class: 'list-meta rp-meta' });
    const statusLine = h('p', { class: 'rp-statusline', hidden: true });
    const actions = h('div', { class: 'rp-actions' });
    const missing = h('div', { class: 'empty', hidden: true }, h('p', { text: 'We could not find that report. It may have been removed.' }), h('a', { class: 'btn', href: '/reports', text: 'Back to reports' }));
    const bodyBox = h('div', { class: 'card rp-body' });
    const facts = h('dl', { class: 'rp-facts' });
    const factsCard = h('div', { class: 'card', hidden: true }, h('h3', { class: 'section-title', text: 'Details' }), facts);
    const shots = h('div', { class: 'card', hidden: true });
    const dupes = h('p', { class: 'rp-muted', hidden: true });
    const ticketSlot = h('div', { class: 'rp-ticket' });
    const panelsBox = h('div', { class: 'rp-panels' });
    const reproList = h('div', { class: 'list rp-repros' });
    const reproCard = h('div', { class: 'card', hidden: true }, h('h3', { class: 'section-title', text: 'People who reproduced this' }), reproList);
    const historyList = h('ol', { class: 'rp-history' });
    const historyCard = h('div', { class: 'card', hidden: true }, h('h3', { class: 'section-title', text: 'What has happened so far' }), historyList);
    const commentsBox = h('div', { class: 'rp-comments-wrap' });

    // maintainer controls
    const statusSel = select(SETTABLE.map((s) => ({ value: s, label: STATUS_LABEL[s] })), 'open');
    const note = textInput({ maxLength: 500, placeholder: 'A note for the author and followers (required for roadmap and won\'t fix)' });
    const fixedIn = textInput({ maxLength: 40, placeholder: 'Version, for example 2.4.1' });
    const apply = h('button', { class: 'btn btn-primary', type: 'button', text: 'Update status' });
    const verifyBtn = h('button', { class: 'btn', type: 'button' }, icon('verified', 's'), h('span', { text: 'Mark as verified' }));
    const mod = h('div', { class: 'card rp-mod', hidden: true },
      h('h3', { class: 'section-title', text: 'Change its status' }),
      h('div', { class: 'rp-two' }, field('Status', statusSel), field('Fixed in', fixedIn)), field('Note', note),
      h('div', { class: 'actions' }, apply, verifyBtn));
    apply.addEventListener('click', () => void busy(apply, async () => {
      try {
        const params: Record<string, unknown> = { report: id, status: statusSel.value };
        if (note.value.trim()) params.note = note.value.trim();
        if (fixedIn.value.trim()) params.fixed_in = fixedIn.value.trim();
        await cmd('reports.set_status', params);
        note.value = '';
        toast('Status updated.', 'ok');
        await load(false);
      } catch (err) { toast(errMsg(err), 'fault'); }
    }));
    verifyBtn.addEventListener('click', () => void busy(verifyBtn, async () => {
      try { await cmd('reports.verify', { report: id }); toast('Marked as verified.', 'ok'); await load(false); } catch (err) { toast(errMsg(err), 'fault'); }
    }));
    const syncMod = () => {
      show(mod, !!data && atLeastOrOwner('maintainer'));
      for (const option of statusSel.options) if (option.value === 'verified') option.disabled = !atLeast('maintainer');
      show(verifyBtn, data?.report.kind === 'bug' && !data.report.verified_at && atLeast('maintainer'));
    };
    onMe(syncMod);

    // reproduce action
    const reproBtn = h('button', { class: 'btn', type: 'button' }, icon('verified', 's'), h('span', { text: 'I can reproduce this' }));
    const reproLabel = reproBtn.querySelector('span') as HTMLElement;
    reproBtn.addEventListener('click', () => {
      if (!data) return;
      if (!requireSignIn('Sign in to confirm a bug')) return;
      const r = data.report;
      if (data.mine_reproduced) {
        void busy(reproBtn, async () => {
          try { await cmd('reports.unreproduce', { report: r.id }); toast('Withdrawn. Thanks for checking.', 'ok'); await load(false); } catch (err) { toast(errMsg(err), 'fault'); }
        });
        return;
      }
      const rel = textInput({ maxLength: 40, value: r.release ?? '', placeholder: 'App version' });
      const os = textInput({ maxLength: 60, value: detectOS(), placeholder: 'macOS, Windows, Linux' });
      const nt = textArea({ rows: 3, maxLength: 2000, placeholder: 'Anything different on your side? Optional.' });
      openDialog({
        title: 'Confirm you can reproduce this',
        body: h('div', { class: 'form' }, h('p', { class: 'dialog-text', text: 'Thanks for double checking. Independent reproductions are how bugs get verified and fixed sooner.' }), field('App version', rel), field('Your system', os), field('Notes', nt)),
        actions: [
          { label: 'Cancel' },
          {
            label: 'I can reproduce this',
            primary: true,
            onClick: async () => {
              try {
                const params: Record<string, unknown> = { report: r.id, environment: os.value.trim() ? { os: os.value.trim() } : {} };
                if (rel.value.trim()) params.release = rel.value.trim();
                if (nt.value.trim()) params.note = nt.value.trim();
                await cmd('reports.reproduce', params);
                toast('Counted. Thank you.', 'ok');
                await load(false);
              } catch (err) { toast(errMsg(err), 'fault'); return true; }
            },
          },
        ],
      });
    });

    const buildStatic = (r: ReportDTO) => {
      // rebuilt only when the report changes
      actions.replaceChildren(...[render('upvote', `report:${r.id}`, null), r.kind === 'bug' ? reproBtn : null, render('follow', `report:${r.id}`), render('flag', `report:${r.id}`)].filter((x): x is HTMLElement => !!x));
      commentsBox.replaceChildren(render('comments', `report:${r.id}`));
      built = r.id;
    };

    const paintPanels = (r: ReportDTO) => {
      const nodes = contributed('report.panels').filter((p) => !p.minRole || atLeast(p.minRole)).map((p) => h('section', { class: 'card rp-panel' }, h('h3', { class: 'section-title', text: p.label }), p.render(r)));
      panelsBox.replaceChildren(...nodes);
    };

    const paint = (d: ReportDetailDTO) => {
      const r = d.report;
      const fresh = built !== r.id;
      if (fresh) buildStatic(r);
      const meta0 = kindMeta(r.kind);
      kindIcon.replaceChildren(icon(meta0.icon));
      setText(eyebrow, meta0.label);
      setText(title, r.title);
      document.title = `${r.title} · FormBench`;
      meta.replaceChildren(...[productBadge(r), statusPill(r.status), accountLink(r.author), timeEl(r.created_at),
        r.release ? h('span', { class: 'rp-muted', text: `on ${r.release}` }) : null,
        r.severity ? h('span', { class: 'chip rp-sev', 'data-sev': r.severity, text: `${r.severity} severity` }) : null].filter((x): x is HTMLElement => !!x));
      const bits: string[] = [];
      if (r.verified_at) bits.push(`Verified ${dateTime(r.verified_at)}`);
      if (r.fixed_in) bits.push(`Fixed in ${r.fixed_in}`);
      if (r.status_note) bits.push(r.status_note);
      setText(statusLine, bits.join('. '));
      show(statusLine, bits.length > 0);
      setText(reproLabel, d.mine_reproduced ? 'You reproduced this (withdraw)' : r.reproductions ? `I can reproduce this (${r.reproductions})` : 'I can reproduce this');
      setAttr(reproBtn, 'aria-pressed', String(d.mine_reproduced));

      bodyBox.replaceChildren(r.body.trim() ? markdown(r.body) : h('p', { class: 'rp-muted', text: 'No further details were added.' }));
      const env = [r.environment.os, r.environment.os_version, r.environment.hardware, r.environment.notes].filter(Boolean).join(', ');
      const rows = d.rows.length ? h('div', { class: 'rp-fact' }, h('dt', { text: 'About' }), h('dd', null, d.rows.map((x) => h('a', { class: 'chip', href: `/compare/${x.product}?row=${x.id}`, text: x.feature })))) : null;
      facts.replaceChildren(...[nonEmpty('Steps to reproduce', r.steps), nonEmpty('Expected', r.expected), nonEmpty('Actual', r.actual), nonEmpty('System', env), rows].filter((x): x is HTMLElement => !!x));
      show(factsCard, facts.childElementCount > 0);
      shots.replaceChildren(h('h3', { class: 'section-title', text: 'Attachments' }), render('attachmentList', d.attachments));
      show(shots, d.attachments.length > 0);
      if (d.duplicates.length) {
        dupes.replaceChildren('Marked as a duplicate of this: ', ...d.duplicates.map((x) => h('a', { href: `/reports/${x.id}`, text: `#${x.id} ${x.title} ` })));
      }
      show(dupes, d.duplicates.length > 0);
      if (r.duplicate_of) { setText(statusLine, `Duplicate of #${r.duplicate_of}`); show(statusLine, true); }
      ticketSlot.replaceChildren(render('ticket', r));
      paintPanels(r);

      keyed(reproList, d.reproductions, {
        key: (x) => String(x.id),
        create: (x) => h('div', { class: 'list-row' }, accountLink(x.account), h('div', { class: 'list-main' },
          h('span', { class: 'list-meta', text: [x.release ? `on ${x.release}` : '', x.environment.os ?? '', x.via === 'agent' ? 'via an agent' : ''].filter(Boolean).join(', ') }),
          x.note ? markdown(x.note) : null), timeEl(x.created_at)),
      });
      show(reproCard, d.reproductions.length > 0);
      keyed(historyList, d.history, {
        key: (x) => String(x.id),
        create: (x) => h('li', { class: 'rp-step' }, h('span', { class: 'rp-dot', 'aria-hidden': 'true' }),
          h('div', null, h('p', null, x.account ? accountLink(x.account) : 'The system', ' moved it to ', statusPill(x.to_status), ' ', timeEl(x.at)), x.note ? h('p', { class: 'rp-muted', text: x.note }) : null)),
      });
      show(historyCard, d.history.length > 0);
      if (SETTABLE.includes(r.status) && statusSel.value !== r.status && document.activeElement !== statusSel) statusSel.value = r.status;
      show(verifyBtn, r.kind === 'bug' && !r.verified_at && atLeast('maintainer'));
      syncMod();
      show(missing, false);
      show(page, true);
    };

    const page = h('div', { class: 'rp-detail', hidden: true },
      h('header', { class: 'page-head rp-head' }, kindIcon, h('div', null, eyebrow, title, meta)),
      statusLine, actions, bodyBox, factsCard, shots, dupes, ticketSlot, panelsBox, reproCard, mod, historyCard, commentsBox);
    root.appendChild(h('div', { class: 'page rp-page' }, back, missing, page));

    async function load(reset: boolean): Promise<void> {
      const mine = id;
      if (reset) { data = null; show(page, false); show(missing, false); built = 0; }
      try {
        await products();
        const d = await cmd<ReportDetailDTO>('reports.get', { report: mine });
        if (mine !== id) return;
        data = d;
        paint(d);
      } catch {
        if (mine === id && !data) show(missing, true);
      }
    }

    events.on('report', (e) => {
      if (e.id !== id || !data) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void load(false), 400);
    });

    this.enter = (c) => {
      const next = Number(c.params.id);
      const changed = next !== id;
      id = next;
      void load(changed);
    };
    void ctx;
  },
});
