import { contribute } from '../../app/registry';
import { cmd } from '../../engine/client';
import type { Observed, Page, RowResultsDTO, SessionDTO, VerificationStatusDTO } from '../../engine/types';
import { accountLink, observedPill } from '../../ui/badges';
import { h, keyed, setText, show } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { OUTCOMES, fillMeter, num, pct, relTime, sessionRow } from './shared';

contribute('row.panels', {
  id: 'test-results',
  label: 'Test results',
  order: 40,
  icon: 'test',
  render: (row) => {
    const tally = h('div', { class: 'ts-tally' });
    const verdict = h('p', { class: 'fig-note ts-verdict', text: 'Loading test results' });
    const list = h('div', { class: 'list ts-results' });
    const empty = h('p', { class: 'empty', hidden: true, text: 'Nobody has tested this capability on the current release yet.' });
    const el = h('section', { class: 'ts-panel reserve', style: `--reserve: ${'8rem'}` }, tally, verdict, list, empty);
    void cmd<RowResultsDTO>('results.for_row', { row: row.id })
      .then((out) => {
        el.classList.remove('reserve');
        keyed(tally, OUTCOMES.filter((o) => (out.tally[o.value] ?? 0) > 0), {
          key: (o) => o.value,
          create: (o) => h('span', { class: 'ts-tally-item' }, observedPill(o.value), h('b', { class: 'ts-num' })),
          update: (n, o) => setText(n.querySelector('b'), out.tally[o.value] ?? 0),
        });
        Array.from(tally.children).forEach((n, i) => {
          const o = OUTCOMES.filter((x) => (out.tally[x.value] ?? 0) > 0)[i];
          setText(n.querySelector('b'), out.tally[o.value] ?? 0);
        });
        const v = out.verification;
        const on = out.release ?? 'the current release';
        setText(verdict, v?.verified ? `Verified as ${v.observed} on ${on} by a reviewer.`
          : v && v.testers > 1 ? `${num(v.testers)} testers saw the same on ${on}: ${v.observed}. No reviewer has verified it.`
            : out.release ? `No reviewer has verified this on ${on}.` : 'This app has no release to test against.');
        keyed(list, out.results, {
          key: (r) => String(r.id),
          create: (r) =>
            h('div', { class: 'list-row ts-result' }, icon('user'), h('span', { class: 'list-main' }, accountLink(r.account), r.note ? h('span', { class: 'list-meta', text: r.note }) : null, h('span', { class: 'list-meta', text: `${r.release}, ${relTime(r.updated_at)}` })), observedPill(r.observed as Observed)),
        });
        show(empty, out.results.length === 0);
      })
      .catch(() => {
        el.classList.remove('reserve');
        setText(verdict, 'Test results are unavailable right now.');
      });
    return el;
  },
});

contribute('product.panels', {
  id: 'community-score',
  label: 'Community score',
  order: 40,
  icon: 'test',
  render: (product) => {
    const value = h('span', { class: 'fig-value ts-num', text: 'n/a' });
    const note = h('span', { class: 'fig-note', text: 'Loading' });
    const cov = fillMeter();
    const rows = h('span', { class: 'fig-note ts-num' });
    const el = h(
      'section',
      { class: 'ts-panel' },
      h('div', { class: 'figs' }, h('div', { class: 'fig' }, h('span', { class: 'eyebrow', text: 'What testers saw' }), value, note), h('div', { class: 'fig' }, h('span', { class: 'eyebrow', text: 'Coverage' }), cov.el, rows)),
      h('p', { class: 'fig-note', text: 'Shown beside the official score. It never changes an official grade.' }),
    );
    void cmd<VerificationStatusDTO>('verification.status', { product: product.id })
      .then((v) => {
        setText(value, pct(v.community.pct));
        setText(note, v.release ? `On release ${v.release}` : 'No release yet');
        cov.set(v.community.coverage_pct);
        setText(rows, `${num(v.community.agreed_rows)} of ${num(v.community.scored_rows)} rows settled, ${num(v.community.verified_rows)} verified by a reviewer`);
      })
      .catch(() => setText(note, 'Unavailable'));
    return el;
  },
});

contribute('profile.tabs', {
  id: 'test-sessions',
  label: 'Test sessions',
  order: 20,
  icon: 'test',
  render: (profile) => {
    const list = h('div', { class: 'list ts-list' });
    const empty = h('p', { class: 'empty', hidden: true, text: `${profile.display_name || profile.handle} has not run any test sessions yet.` });
    const el = h('div', { class: 'ts-panel reserve', style: `--reserve: ${'10rem'}` }, list, empty);
    void cmd<Page<SessionDTO>>('sessions.list', { account: profile.handle, limit: 20 })
      .then((page) => {
        el.classList.remove('reserve');
        keyed(list, page.items, { key: (s) => String(s.id), create: (s) => sessionRow(s, false) });
        show(empty, page.items.length === 0);
      })
      .catch(() => {
        el.classList.remove('reserve');
        show(empty, true);
      });
    return el;
  },
});
