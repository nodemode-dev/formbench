import { has, registerView, render } from '../../app/registry';
import { navigate } from '../../app/router';
import { cmd, lastCmd } from '../../engine/client';
import { productSync, products } from '../../engine/catalog';
import { me } from '../../engine/session';
import type { CategoryDTO, Observed, ResultDTO, RowVerificationDTO, SessionDetailDTO, SessionDTO, SessionRowDTO, SuggestionDTO, VerificationStatusDTO } from '../../engine/types';
import { gradePill } from '../../ui/badges';
import { starNote } from '../parity/stars';
import { h, setText, show, toggle } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { confirmDialog, openDialog, toast } from '../../ui/overlay';
import { makeJots, type Jots } from './jots';
import { proposeRow, type Mismatch } from './propose';
import { scopeText } from './scope';
import { OUTCOMES, fillMeter, mark, num, plural } from './shared';
import { suggestField, suggestionBox, type SuggestField } from './suggest';

interface RowView {
  data: SessionRowDTO;
  el: HTMLElement;
  buttons: Map<Observed, HTMLButtonElement>;
  noteBtn: HTMLButtonElement;
  ideaBtn: HTMLButtonElement;
  note: HTMLTextAreaElement;
  enableIdea: (on: boolean) => void;
  badge: HTMLElement;
  agreed: HTMLElement;
  seq: number;
}

interface FinishDTO {
  session: SessionDTO;
  agreed_rows: string[];
  mismatches: Mismatch[];
  suggestions: (Mismatch & SuggestionDTO)[];
  kept_as_skip: number;
}

let api: { load: (id: number) => Promise<void>; on: () => void; off: () => void } | null = null;

registerView({
  id: 'test-session',
  path: '/test/:session',
  nav: 'test',
  title: () => 'Test session',
  mount(root) {
    let detail: SessionDetailDTO | null = null;
    let sessionId = 0;
    let rows: RowView[] = [];
    let active = -1;
    let verification: Record<string, RowVerificationDTO> = {};
    let off: (() => void) | null = null;
    let loadSeq = 0;
    const newJots = (session: number): Jots => makeJots(
      async (row, patch) => { await cmd('sessions.jot', { session, row, ...patch }); },
      (err) => toast(err.message || 'That text could not be saved.', 'fault'));
    let jots = newJots(0);
    window.addEventListener('pagehide', () => jots.leave((row, patch) => lastCmd('sessions.jot', { session: sessionId, row, ...patch })));

    const product = h('span', { class: 'ts-bar-app' });
    const release = h('span', { class: 'ts-bar-release' });
    const big = h('span', { class: 'ts-big', text: '0' });
    const total = h('span', { class: 'ts-big-total', text: '/ 0' });
    const prog = fillMeter();
    const hint = h('span', { class: 'ts-bar-hint', text: 'Keys: j and k move, 1 to 5 record' });
    const finishBtn = h('button', { class: 'btn btn-primary', type: 'button', text: 'Finish' }) as HTMLButtonElement;
    const abandonBtn = h('button', { class: 'btn btn-ghost', type: 'button', text: 'Abandon' }) as HTMLButtonElement;
    const bar = h(
      'div',
      { class: 'ts-bar is-waiting' },
      h('div', { class: 'ts-bar-id' }, product, release),
      h('div', { class: 'ts-bar-progress', 'aria-live': 'polite' }, big, total, h('span', { class: 'ts-bar-label', text: 'capabilities checked' })),
      prog.el,
      h('div', { class: 'ts-bar-actions' }, hint, abandonBtn, finishBtn),
    );
    const banner = h('p', { class: 'empty ts-banner', hidden: true });
    const body = h('div', { class: 'ts-groups reserve', style: `--reserve: ${'24rem'}` });
    const submitSlot = h('div', { class: 'ts-submit', hidden: true });
    root.appendChild(h('div', { class: 'page ts-page' }, bar, banner, submitSlot, body));

    const prepareSubmit = async (s: SessionDTO): Promise<HTMLElement | null> => {
      if (s.status !== 'finished' || me()?.id !== s.account.id || !has('submitBenchmark')) return null;
      if (submitSlot.dataset.session === String(s.id)) return submitSlot.firstElementChild as HTMLElement | null;
      const el = render('submitBenchmark', s.id);
      if (!('ready' in el.dataset)) {
        await new Promise<void>((resolve) => {
          el.addEventListener('fb:ready', () => resolve(), { once: true });
          window.setTimeout(resolve, 800);
        });
      }
      return el;
    };
    const placeSubmit = (s: SessionDTO, el: HTMLElement | null) => {
      if (el && el.parentElement !== submitSlot) submitSlot.replaceChildren(el);
      if (el) submitSlot.dataset.session = String(s.id);
      else delete submitSlot.dataset.session;
      if (!el) submitSlot.replaceChildren();
      show(submitSlot, Boolean(el));
    };

    const isOpen = () => detail?.session.status === 'open';

    const doneCount = () => rows.filter((r) => r.data.result && r.data.result.observed !== 'skip').length;
    const patchProgress = () => {
      if (!detail) return;
      const done = doneCount();
      setText(big, num(done));
      setText(total, `/ ${num(detail.session.rows_total)}`);
      prog.set(detail.session.rows_total ? (done / detail.session.rows_total) * 100 : 0);
    };

    const patchNotes = (v: RowView) => {
      const { note, suggestion } = jots.get(v.data.id);
      const said = Boolean(suggestion.text.trim());
      v.noteBtn.disabled = !isOpen() && !note;
      v.ideaBtn.disabled = !isOpen() && !said;
      toggle(v.noteBtn, 'has-note', Boolean(note.trim()));
      toggle(v.ideaBtn, 'has-note', said);
    };

    const patchRow = (v: RowView) => {
      const res = v.data.result;
      for (const [o, b] of v.buttons) {
        const on = String(res?.observed === o);
        if (b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on);
        b.disabled = !isOpen();
      }
      v.el.dataset.observed = res?.observed ?? '';
      v.note.disabled = !isOpen();
      v.enableIdea(isOpen());
      patchNotes(v);
      const ver = verification[v.data.id];
      const same = Boolean(res && ver && ver.observed === res.observed);
      show(v.badge, same && Boolean(ver?.verified));
      show(v.agreed, same && !ver?.verified && (ver?.testers ?? 0) > 1);
      setText(v.agreed, `${num(ver?.testers ?? 0)} testers saw the same`);
    };

    const setActive = (i: number, scroll = true) => {
      if (!rows.length) return;
      const next = Math.max(0, Math.min(rows.length - 1, i));
      if (active >= 0 && rows[active]) toggle(rows[active].el, 'ts-active', false);
      active = next;
      toggle(rows[active].el, 'ts-active', true);
      if (scroll) rows[active].el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };

    const record = async (v: RowView, observed: Observed) => {
      if (!detail || !isOpen()) return;
      const before = v.data.result;
      const { note } = jots.get(v.data.id);
      const optimistic: ResultDTO = before
        ? { ...before, observed, note }
        : ({ id: 0, session: sessionId, row: v.data.id, product: detail.session.product, release: detail.session.release, account: detail.session.account, observed, note, attachments: [], created_at: '', updated_at: '' } as ResultDTO);
      v.data.result = optimistic;
      const mine = ++v.seq;
      patchRow(v);
      patchProgress();
      try {
        const out = await jots.along(v.data.id, (jot) => cmd<{ result: ResultDTO; verification: RowVerificationDTO | null; session: SessionDTO }>('sessions.record', { session: sessionId, row: v.data.id, observed, ...jot }));
        if (mine !== v.seq || !detail) return;
        v.data.result = out.result;
        v.data.draft = null;
        if (out.verification) verification[v.data.id] = out.verification;
        else delete verification[v.data.id];
        detail.session = out.session;
        patchRow(v);
        patchProgress();
      } catch (e) {
        if (mine !== v.seq) return;
        v.data.result = before;
        patchRow(v);
        patchProgress();
        toast((e as Error).message || 'That result could not be saved.', 'fault');
      }
    };

    const buildRow = (data: SessionRowDTO): RowView => {
      const buttons = new Map<Observed, HTMLButtonElement>();
      const seg = h('div', { class: 'seg ts-outcomes', role: 'group', 'aria-label': `Outcome for ${data.feature}` });
      const view = {} as RowView;
      for (const o of OUTCOMES) {
        const b = h('button', { type: 'button', 'aria-pressed': 'false', 'data-value': o.value, title: `${o.label} (${o.key})`, text: o.label }) as HTMLButtonElement;
        b.addEventListener('click', () => {
          setActive(rows.indexOf(view), false);
          void record(view, o.value);
        });
        buttons.set(o.value, b);
        seg.appendChild(b);
      }
      const noteBtn = h('button', { class: 'btn btn-ghost btn-small ts-note-btn', type: 'button', 'aria-expanded': 'false', disabled: true }, icon('edit', 's'), 'Note') as HTMLButtonElement;
      const note = h('textarea', { class: 'input textarea ts-note', rows: '2', maxlength: '2000', 'aria-label': `Note on ${data.feature}`, placeholder: 'What happened? Steps, error messages, anything a maintainer can check.' }) as HTMLTextAreaElement;
      const noteBox = h('div', { class: 'ts-note-box', hidden: true }, note);
      const ideaBtn = h('button', { class: 'btn btn-ghost btn-small ts-note-btn', type: 'button', 'aria-expanded': 'false', disabled: true, title: 'How it should work, a setting that should exist, a wrong grade or an unclear check' }, icon('idea', 's'), 'Suggest') as HTMLButtonElement;
      const ideaBox = h('div', { class: 'ts-note-box', hidden: true });
      let idea: SuggestField | null = null;
      const openIdea = (on: boolean): void => {
        if (on && !idea) {
          idea = suggestField((suggestion) => {
            jots.put(data.id, { suggestion });
            patchNotes(view);
          }, data.feature);
          idea.set(jots.get(data.id).suggestion);
          idea.enable(isOpen());
          ideaBox.appendChild(idea.el);
        }
        show(ideaBox, on);
        ideaBtn.setAttribute('aria-expanded', String(on));
      };
      ideaBtn.addEventListener('click', () => {
        const on = Boolean(ideaBox.hidden);
        openIdea(on);
        if (on) idea?.text.focus();
      });
      const badge = h('span', { class: 'pill ts-verified', 'data-status': 'verified', hidden: true }, icon('verified', 's'), 'Verified');
      const agreed = h('span', { class: 'pill ts-verified', hidden: true });
      noteBtn.addEventListener('click', () => {
        const open = noteBox.hidden;
        noteBox.hidden = !open;
        noteBtn.setAttribute('aria-expanded', String(open));
        if (open) note.focus();
      });
      note.addEventListener('input', () => {
        jots.put(data.id, { note: note.value });
        patchNotes(view);
      });
      const asks = data.official === 'none' && data.checkable === false;
      const el = h(
        'div',
        { class: 'ts-row', 'data-observed': '' },
        h('div', { class: 'ts-row-main' }, h('span', { class: 'ts-feature', text: data.feature }), data.baseline_note ? h('span', { class: 'ts-baseline', text: data.baseline_note }) : null,
          asks ? h('span', { class: 'ts-asks', text: 'Is it still missing in this version?' }) : null),
        h('div', { class: 'ts-row-tools' }, gradePill(data.official, data.starred), seg, noteBtn, ideaBtn, agreed, badge),
        noteBox,
        ideaBox,
      );
      el.addEventListener('focusin', () => setActive(rows.indexOf(view), false));
      Object.assign(view, { data, el, buttons, noteBtn, ideaBtn, note, enableIdea: (on: boolean) => idea?.enable(on), badge, agreed, seq: 0 });
      const kept = data.result ?? data.draft;
      jots.fill(data.id, kept?.note, kept?.suggestion);
      note.value = kept?.note ?? '';
      if (kept?.note) {
        noteBox.hidden = false;
        noteBtn.setAttribute('aria-expanded', 'true');
      }
      if (kept?.suggestion) openIdea(true);
      return view;
    };

    const build = (d: SessionDetailDTO) => {
      body.replaceChildren();
      rows = [];
      active = -1;
      const cats = new Map<number, SessionRowDTO[]>();
      for (const r of d.rows) cats.set(r.cat, [...(cats.get(r.cat) ?? []), r]);
      const names: CategoryDTO[] = d.categories;
      for (const [cat, list] of cats) {
        const group = h('div', { class: 'ts-rows' });
        for (const r of list) {
          const v = buildRow(r);
          rows.push(v);
          group.appendChild(v.el);
        }
        const done = list.length;
        body.appendChild(h('section', { class: 'ts-group' }, h('h2', { class: 'ts-group-title' }, names[cat]?.name ?? 'Capabilities', h('small', { text: plural(done, 'row') })), group));
      }
      if (d.rows.some((r) => r.starred)) body.appendChild(starNote());
      body.classList.remove('reserve');
      rows.forEach(patchRow);
      patchProgress();
      if (rows.length) setActive(0, false);
    };

    const counts = () => {
      const c: Record<string, number> = { works: 0, partial: 0, broken: 0, missing: 0, skip: 0 };
      for (const r of rows) if (r.data.result) c[r.data.result.observed] += 1;
      return c;
    };

    const openFinish = () => {
      if (!detail || !isOpen()) return;
      const d = detail;
      const c = counts();
      const untouched = rows.length - Object.values(c).reduce((a, b) => a + b, 0);
      const figs = h('div', { class: 'figs ts-finish-figs' });
      for (const o of OUTCOMES) figs.appendChild(h('div', { class: 'fig' }, h('span', { class: 'fig-value ts-num', text: String(c[o.value]) }), h('span', { class: 'fig-note', text: o.label })));
      figs.appendChild(h('div', { class: 'fig' }, h('span', { class: 'fig-value ts-num', text: String(untouched) }), h('span', { class: 'fig-note', text: 'Not marked' })));
      const summary = h('textarea', { class: 'input textarea', rows: '3', maxlength: '2000', placeholder: 'Optional: how did the run go?' }) as HTMLTextAreaElement;
      const mism = h('div', { class: 'ts-mism' });
      const said = rows.filter((r) => jots.get(r.data.id).suggestion.text.trim());
      const bare = rows.filter((r) => !r.data.result && (jots.get(r.data.id).suggestion.text.trim() || jots.get(r.data.id).note.trim())).length;
      const stage1 = h('div', { class: 'form' }, h('p', { class: 'dialog-text', text: untouched ? `${plural(untouched, 'capability', 'capabilities')} will be left unmarked. You can finish now and start another session later.` : 'Everything is marked. Nice work.' }), figs,
        said.length ? h('div', { class: 'ts-said' }, h('h3', { class: 'ts-mism-title', text: said.length === 1 ? 'Your suggestion' : `Your ${said.length} suggestions` }), h('div', { class: 'ts-said-list', tabindex: '0', role: 'list', 'aria-label': 'Your suggestions' },
          said.map((r) => h('div', { role: 'listitem' }, h('strong', { text: r.data.feature }), suggestionBox(jots.get(r.data.id).suggestion))))) : null,
        bare ? h('p', { class: 'field-hint', text: `${plural(bare, 'check')} with a note or a suggestion but no mark ${bare === 1 ? 'is' : 'are'} kept as Skip.` }) : null, summary);
      const stage2 = h('div', { class: 'form', hidden: true }, mism);
      const go = h('button', { class: 'btn btn-primary', type: 'button', text: 'Finish session' }) as HTMLButtonElement;
      const cancel = h('button', { class: 'btn btn-ghost', type: 'button', text: 'Keep testing' });
      const done = h('button', { class: 'btn btn-ghost', type: 'button', text: 'Not now', hidden: true }) as HTMLButtonElement;
      const submitNow = h('button', { class: 'btn btn-primary', type: 'button', text: 'See what submitting sends', hidden: true }) as HTMLButtonElement;
      const foot = h('div', { class: 'actions' }, cancel, go, done, submitNow);
      const dlg = openDialog({ title: 'Finish this session', body: h('div', { class: 'ts-finish' }, stage1, stage2, foot), wide: true });
      cancel.addEventListener('click', () => dlg.close());
      done.addEventListener('click', () => {
        dlg.close();
        navigate('/test');
      });
      submitNow.addEventListener('click', () => {
        dlg.close();
        submitSlot.scrollIntoView({ block: 'start' });
        submitSlot.querySelector<HTMLElement>('input[type="text"]')?.focus({ preventScroll: true });
      });
      go.addEventListener('click', async () => {
        go.disabled = true;
        try {
          await jots.flush();
          const out = await cmd<FinishDTO>('sessions.finish', { session: sessionId, summary: summary.value.trim() || undefined });
          d.session = out.session;
          rows.forEach(patchRow);
          showBanner();
          const doubts = new Map(out.suggestions.filter((s) => s.kind === 'grade').map((s) => [s.row, s]));
          const others = [...doubts.values()].filter((s) => !out.mismatches.some((m) => m.row === s.row));
          mism.replaceChildren(
            h('p', { class: 'dialog-text', text: `Session finished.${out.agreed_rows.length ? ` Another tester saw the same on ${plural(out.agreed_rows.length, 'result')}.` : ''} It is kept on this computer. You can submit it to formai.tools from this page.` }),
            out.mismatches.length
              ? h('h3', { class: 'ts-mism-title', text: `${plural(out.mismatches.length, 'difference')} from the official grade` })
              : h('p', { class: 'empty', text: 'Everything you saw matches the official grades.' }),
            ...out.mismatches.map((m) => proposeRow(d.session, m, jots.get(m.row).note, doubts.get(m.row)?.text ?? '')),
            others.length ? h('h3', { class: 'ts-mism-title', text: `${plural(others.length, 'grade')} you said ${others.length === 1 ? 'looks' : 'look'} wrong` }) : '',
            ...others.map((m) => proposeRow(d.session, m, jots.get(m.row).note, m.text)),
          );
          show(stage1, false);
          show(stage2, true);
          show(go, false);
          show(cancel, false);
          show(done, true);
          const submit = await prepareSubmit(out.session);
          placeSubmit(out.session, submit);
          show(submitNow, Boolean(submit));
        } catch (e) {
          go.disabled = false;
          toast((e as Error).message, 'fault');
        }
      });
    };

    const showBanner = () => {
      if (!detail) return;
      const s = detail.session.status;
      show(banner, s !== 'open');
      setText(banner, s === 'finished' ? 'This session is finished and kept on this computer. Results are locked; start a new session to test again.' : s === 'abandoned' ? 'This session was abandoned.' : '');
      finishBtn.disabled = s !== 'open';
      abandonBtn.disabled = s !== 'open';
      show(hint, s === 'open');
      toggle(bar, 'is-closed', s !== 'open');
    };

    finishBtn.addEventListener('click', openFinish);
    abandonBtn.addEventListener('click', async () => {
      if (!detail || !isOpen()) return;
      if (!(await confirmDialog('Abandon this session?', 'Your recorded results stay, but the session closes.', 'Abandon', true))) return;
      try {
        detail.session = await cmd<SessionDTO>('sessions.abandon', { session: sessionId });
        showBanner();
        rows.forEach(patchRow);
      } catch (e) {
        toast((e as Error).message, 'fault');
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (document.querySelector('.dialog-wrap')) return;
      if (e.key === 'j') setActive(active + 1);
      else if (e.key === 'k') setActive(active - 1);
      else if (/^[1-5]$/.test(e.key) && active >= 0 && isOpen()) void record(rows[active], OUTCOMES[Number(e.key) - 1].value);
      else return;
      e.preventDefault();
    };

    const load = async (id: number) => {
      const mine = ++loadSeq;
      try {
        await jots.flush();
        const [d, ver] = await Promise.all([cmd<SessionDetailDTO>('sessions.get', { session: id }), products()]);
        if (mine !== loadSeq) return;
        void ver;
        detail = d;
        sessionId = id;
        jots = newJots(id);
        const status = await cmd<VerificationStatusDTO>('verification.status', { product: d.session.product, release: d.session.release }).catch(() => null);
        verification = status?.rows ?? {};
        const submit = await prepareSubmit(d.session);
        if (mine !== loadSeq) return;
        const p = productSync(d.session.product);
        product.replaceChildren(p ? mark(p, false) : d.session.product);
        setText(release, [`Release ${d.session.release}`, scopeText(d.session.scope, d.categories)].filter(Boolean).join(' · '));
        placeSubmit(d.session, submit);
        build(d);
        showBanner();
        toggle(bar, 'is-waiting', false);
      } catch (e) {
        body.classList.remove('reserve');
        body.replaceChildren(h('p', { class: 'empty', text: (e as Error).message || 'This session could not be loaded.' }));
      }
    };

    api = {
      load,
      on: () => {
        off?.();
        document.addEventListener('keydown', onKey);
        off = () => document.removeEventListener('keydown', onKey);
      },
      off: () => {
        void jots.flush();
        off?.();
        off = null;
      },
    };
  },
  enter(ctx) {
    const id = Number(ctx.params.session);
    if (Number.isFinite(id)) void api?.load(id);
    api?.on();
  },
  leave() {
    api?.off();
  },
});
