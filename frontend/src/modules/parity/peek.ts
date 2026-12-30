import { contributed } from '../../app/registry';
import type { ComparisonDTO, ParityRowDTO, ParitySourceDTO, ProductDTO, RowDTO } from '../../engine/types';
import { h, keyed, setAttr, setCoded, setText, show } from '../../ui/dom';
import { shortDate } from '../../ui/format';
import { icon } from '../../ui/icons';
import { draftFor, editCell, editGap, editProbe, pendingCell } from './maintain';
import { BY_DEFINITION, derivedLane, gradeAt, laneKeys, nameOf, ROLE_WORD, shortVersion, starAt, supportLabel } from './lanes';
import { sourcesWords, starred, starWords } from './stars';
import { freshnessOf, freshText, GRADE_LABEL, gradeOf, keyedFull, laneName, laneRole, rowCategory, SECTIONS } from './store';
import { rowTesters, type TesterMark } from './testers';

export function gradeChip(grade = 'untested'): HTMLElement {
  return h('span', { class: 'fb-grade', 'data-grade': grade, text: GRADE_LABEL[grade as keyof typeof GRADE_LABEL] ?? grade });
}

export function setGrade(el: Element | null, grade: string, draft = false, star = false): void {
  setAttr(el, 'data-grade', grade);
  setText(el, starred(GRADE_LABEL[grade as keyof typeof GRADE_LABEL] ?? grade, star));
  setAttr(el, 'data-draft', draft ? '' : null);
}

function gradeWas(grade: string | null | undefined): string {
  return grade ? GRADE_LABEL[grade as keyof typeof GRADE_LABEL] ?? grade : 'not recorded';
}

function sourceLink(s: ParitySourceDTO | undefined, id: string): HTMLElement {
  if (!s) return h('li', { class: 'fb-src' }, h('span', { class: 'fb-muted', text: id }));
  return h('li', { class: 'fb-src' },
    h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', 'data-native': '' }, s.publisher || s.title),
    h('span', { class: 'fb-src-title', text: ` ${s.title}` }),
    h('small', { class: 'fb-src-read', text: ` read ${shortDate(s.date_read)}` }));
}

function prop(label: string, value: HTMLElement): HTMLElement {
  return h('div', { class: 'fb-pk-prop' }, h('span', { class: 'fb-pk-k', text: label }), value);
}

function block(title: string, iconName: string, ...body: HTMLElement[]): HTMLElement {
  return h('section', { class: 'fb-pk-block' }, h('h3', { class: 'fb-pk-h' }, icon(iconName, 's'), h('span', { text: title })), ...body);
}

export interface Peek {
  el: HTMLElement;
  open: (c: ComparisonDTO, row: ParityRowDTO, mark?: TesterMark) => void;
  update: (c: ComparisonDTO, mark?: TesterMark) => void;
  close: () => void;
  rowId: () => string;
}

export function createPeek(opts: { onClose: () => void; onStep: (dir: 1 | -1) => void }): Peek {
  let c: ComparisonDTO | null = null;
  let row: ParityRowDTO | null = null;
  let panelsFor = '';

  const crumb = h('span', { class: 'fb-pk-crumb' });
  const prev = h('button', { class: 'icon-btn fb-pk-step', type: 'button', 'aria-label': 'Previous row', title: 'Previous row' }, icon('up', 's'));
  const next = h('button', { class: 'icon-btn fb-pk-step', type: 'button', 'aria-label': 'Next row', title: 'Next row' }, icon('down', 's'));
  const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close the row', title: 'Close (Esc)' }, icon('close', 's'));
  const editing = h('span', { class: 'fb-pk-editing fb-mt-only' }, icon('edit', 's'), h('span', { text: 'Editing' }));
  const title = h('h2', { class: 'fb-pk-title', id: 'fb-pk-title' });
  const note = h('p', { class: 'fb-pk-note' });
  const secChip = h('span', { class: 'fb-tag', 'data-tone': 'section' });
  const catChip = h('span', { class: 'fb-tag', 'data-tone': 'category' });
  const scored = h('span', { class: 'fb-pk-v' });
  const idText = h('code', { class: 'fb-pk-v fb-pk-id' });
  const added = h('span', { class: 'fb-pk-v' });
  const props = h('div', { class: 'fb-pk-props' }, prop('Section', secChip), prop('Category', catChip), prop('Scored', scored), prop('Added in', added), prop('Row id', idText));

  const seen = rowTesters();
  const seenWrap = block('What testers saw', 'eye', seen.el);
  const lanesEl = h('div', { class: 'fb-pk-lanes' });
  const drafts = h('ul', { class: 'fb-pk-drafts' });
  const draftWrap = h('div', { class: 'fb-pk-draftwrap fb-mt-only' }, h('p', { class: 'fb-pk-sub', text: 'Pending on this row' }), drafts);
  const gapReason = h('p', { class: 'fb-gap-reason' });
  const gapMeta = h('p', { class: 'fb-gap-meta' });
  const gapNone = h('p', { class: 'fb-muted fb-pk-none', text: 'No reason is recorded.' });
  const gapBtn = h('button', { class: 'btn btn-small', type: 'button' }, icon('alert', 's'), h('span', { text: 'Edit gap' }));
  const gapBox = h('div', { class: 'fb-gap' }, gapReason, gapMeta);
  const gap = block('Why it falls short', 'alert', gapBox, gapNone, h('div', { class: 'actions fb-mt-only' }, gapBtn));
  const probeSteps = h('p');
  const probeExpect = h('p', { class: 'fb-gap-meta' });
  const probeCmds = h('p', { class: 'fb-gap-meta' });
  const stageLink = h('a', { class: 'btn btn-small btn-primary fb-pk-stage', href: '/stage' }, icon('test', 's'), h('span', { text: 'Test this in the Stage' }));
  const probeBtn = h('button', { class: 'btn btn-small fb-mt-only', type: 'button' }, icon('test', 's'), h('span', { text: 'Edit probe' }));
  const probeBox = h('div', { class: 'fb-probe' }, probeSteps, probeExpect, probeCmds);
  const probeNone = h('p', { class: 'fb-muted fb-pk-none', text: 'Nobody has written a check for this row yet.' });
  const probe = block('How to check it', 'test', probeBox, probeNone, h('div', { class: 'actions' }, stageLink, probeBtn));
  const rowSrc = h('ul', { class: 'fb-srcs' });
  const rowSrcWrap = block('Row sources', 'link', rowSrc);
  const hist = h('ul', { class: 'fb-hist' });
  const histNone = h('p', { class: 'fb-muted fb-pk-none', text: 'No changes recorded since the row was added.' });
  const history = block('History', 'history', hist, histNone);
  const panels = h('div', { class: 'fb-row-panels' });

  const body = h('div', { class: 'fb-pk-body' },
    title, note,
    block('Every app on this feature', 'compare', lanesEl), draftWrap, seenWrap, probe, gap, rowSrcWrap, history, block('About this row', 'info', props), panels);
  const el = h('aside', { class: 'fb-pk', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'fb-pk-title', 'aria-hidden': 'true', inert: true },
    h('div', { class: 'fb-pk-bar' }, crumb, editing, h('span', { class: 'fb-pk-tools' }, prev, next, closeBtn)),
    body);

  closeBtn.addEventListener('click', () => opts.onClose());
  prev.addEventListener('click', () => opts.onStep(-1));
  next.addEventListener('click', () => opts.onStep(1));
  gapBtn.addEventListener('click', () => c && row && editGap(c, row));
  probeBtn.addEventListener('click', () => c && row && editProbe(c, row));

  const paint = () => {
    if (!c || !row) return;
    const cc = c;
    const r = row;
    const byId = new Map(cc.sources.map((s) => [s.id, s]));
    setAttr(el, 'data-row', r.id);
    setText(crumb, `${laneName(cc, cc.product)} / ${rowCategory(cc, r)}`);
    setText(title, r.feature);
    setText(note, r.baseline_note ?? '');
    show(note, Boolean(r.baseline_note));
    setText(secChip, SECTIONS.find((s) => s.id === r.section)?.title ?? r.section);
    setAttr(secChip, 'data-section', r.section);
    setText(catChip, rowCategory(cc, r));
    setText(scored, r.section === 'beyond' ? 'Yes, in the Beyond grade' : r.section === 'reference' ? 'No, shown for reference' : r.scored ? 'Yes, in the parity grade' : 'No, shown only');
    setText(added, r.added_in ? `v${r.added_in}` : 'Unknown');
    setText(idText, r.id);
    keyedFull(lanesEl, laneKeys(cc), {
      key: (l) => l,
      create: (lane) => {
        const edit = h('button', { class: 'btn btn-small btn-ghost fb-mt-only', type: 'button' }, icon('edit', 's'), h('span', { text: 'Edit' }));
        edit.addEventListener('click', () => c && row && editCell(c, row, lane));
        return h('div', { class: 'fb-ld' },
          h('div', { class: 'fb-ld-head' }, h('strong', { class: 'fb-ld-name' }), h('span', { class: 'fb-ld-role' }), gradeChip(), h('span', { class: 'fb-ld-verified', hidden: true }, icon('verified', 's'), h('span')), edit),
          h('small', { class: 'fb-ld-tested' }),
          h('p', { class: 'fb-ld-star', hidden: true }),
          h('p', { class: 'fb-ld-ev' }),
          h('ul', { class: 'fb-srcs' }));
      },
      update: (node, lane) => {
        const star = starAt(cc, r, lane) && !pendingCell(cc.product, r.id, lane);
        const starLine = node.querySelector<HTMLElement>('.fb-ld-star');
        setText(starLine, star ? `* ${starWords(r.grades[lane])}` : '');
        show(starLine, star);
        if (lane === derivedLane(cc)) {
          setAttr(node, 'data-role', 'baseline');
          setAttr(node, 'data-derived', '');
          setText(node.querySelector('.fb-ld-name'), nameOf(cc, lane));
          setText(node.querySelector('.fb-ld-role'), ROLE_WORD.baseline);
          setGrade(node.querySelector('.fb-grade'), gradeAt(cc, r, lane));
          setText(node.querySelector('.fb-ld-tested'), 'Not tested');
          setText(node.querySelector('.fb-ld-ev'), r.section === 'parity' ? `Full ${BY_DEFINITION}.${r.baseline_note ? ` ${r.baseline_note}` : ''}` : `Missing by definition: this section lists what it does not have.`);
          keyed(node.querySelector('.fb-srcs') as HTMLElement, [] as string[], { key: (id) => id, create: (id) => sourceLink(undefined, id) });
          show(node.querySelector<HTMLElement>('.fb-ld-verified'), false);
          return;
        }
        setAttr(node, 'data-derived', null);
        const cell = r.grades[lane];
        const draft = pendingCell(cc.product, r.id, lane);
        const role = laneRole(cc, lane);
        setAttr(node, 'data-role', role);
        setText(node.querySelector('.fb-ld-name'), laneName(cc, lane));
        setText(node.querySelector('.fb-ld-role'), ROLE_WORD[role]);
        const t = cc.tested?.[lane];
        const f = freshnessOf(cc, lane);
        const tested = node.querySelector('.fb-ld-tested');
        const st = cc.standing?.[lane];
        const at = shortVersion(t?.version ?? '') || t?.version || 'no version number';
        const counts = cell?.source_count !== undefined;
        const support = cell?.support && !(counts && cell.support === 'single') ? supportLabel(cell.support, counts) : '';
        const how = draft ? '' : [support, sourcesWords(cell)].filter(Boolean).map((t) => ` · ${t}`).join('');
        setText(tested, st?.behind ? `Graded at ${at}, now ${shortVersion(st.current ?? '')}${how}` : `Graded at ${at} · ${freshText(f.days, f.stale)}${how}`);
        setAttr(tested, 'data-stale', f.stale || st?.behind ? '' : null);
        setGrade(node.querySelector('.fb-grade'), draft ? String(draft.to) : gradeOf(cell), Boolean(draft), star);
        const level = cell?.verified === true ? 'owner-tested' : cell?.verified;
        const word = level === 'community-verified' ? 'Verified by a reviewer' : level === 'owner-tested' ? 'Owner tested' : '';
        const badge = node.querySelector<HTMLElement>('.fb-ld-verified');
        show(badge, Boolean(word) && !draft);
        setText(badge?.lastElementChild, word);
        setCoded(node.querySelector('.fb-ld-ev'), draft?.evidence ?? cell?.evidence ?? 'Not graded.');
        const ids = draft?.sources ?? cell?.sources ?? [];
        keyed(node.querySelector('.fb-srcs') as HTMLElement, ids, { key: (id) => id, create: (id) => sourceLink(byId.get(id), id) });
      },
    });
    const mine = draftFor(cc.product).filter((d) => d.row === r.id);
    keyedFull(drafts, mine, {
      key: (d) => `${d.op}:${d.lane ?? ''}`,
      create: () => h('li', null, h('span', { class: 'fb-mt-op' }), h('span')),
      update: (li, d) => {
        setText(li.firstElementChild, d.op);
        setText(li.lastElementChild, d.op === 'grade' ? `${laneName(cc, d.lane ?? '')} to ${GRADE_LABEL[gradeOf({ grade: d.to as never, evidence: '' })]}` : d.op === 'gap' ? 'Gap changed' : d.op === 'probe' ? 'Probe changed' : d.op);
      },
    });
    show(draftWrap, mine.length > 0);
    show(gapBox, Boolean(r.gap));
    show(gapNone, !r.gap);
    setAttr(gap, 'data-empty', r.gap ? null : '');
    setCoded(gapReason, r.gap?.reason ?? '');
    setText(gapMeta, r.gap ? [r.gap.plan ? `Plan: ${r.gap.plan}` : 'No plan yet', r.gap.target_version ? `Target v${r.gap.target_version}` : '', r.gap.tracking ? `Tracking ${r.gap.tracking}` : ''].filter(Boolean).join(' · ') : '');
    setText(gapBtn.lastElementChild, r.gap ? 'Edit gap' : 'Add a gap');
    show(probeBox, Boolean(r.probe));
    show(probeNone, !r.probe);
    setCoded(probeSteps, r.probe?.steps ?? '');
    setCoded(probeExpect, r.probe ? `Expect: ${r.probe.expect}` : '');
    setText(probeCmds, r.probe?.commands.length ? `Commands: ${r.probe.commands.join(', ')}` : '');
    setText(probeBtn.lastElementChild, r.probe ? 'Edit probe' : 'Add a probe');
    setAttr(stageLink, 'href', `/stage?app=${encodeURIComponent(cc.product)}&row=${encodeURIComponent(r.id)}`);
    keyed(rowSrc, r.sources ?? [], { key: (id) => id, create: (id) => sourceLink(byId.get(id), id) });
    show(rowSrcWrap, Boolean(r.sources?.length));
    show(hist, r.history.length > 0);
    show(histNone, r.history.length === 0);
    keyedFull(hist, r.history.slice(-12).reverse(), {
      key: (x) => `${x.date}|${x.lane ?? ''}|${x.proposal ?? ''}|${x.to ?? ''}`,
      create: () => h('li', null, h('span'), h('small', { class: 'fb-muted' })),
      update: (li, x) => {
        setCoded(li.firstElementChild, x.lane ? `${laneName(cc, x.lane)}: ${gradeWas(x.from)} to ${gradeWas(x.to)}. ${x.reason ?? ''}` : x.reason ?? 'Changed');
        setText(li.lastElementChild, ` ${shortDate(x.date)}${x.who ? `, ${x.who}` : ''}`);
      },
    });
    if (panelsFor !== `${cc.product}|${r.id}`) {
      panelsFor = `${cc.product}|${r.id}`;
      panels.replaceChildren();
      const rowRef = { id: r.id, product: cc.product, feature: r.feature } as unknown as RowDTO;
      const prodRef = { id: cc.product, name: laneName(cc, cc.product) } as unknown as ProductDTO;
      for (const p of contributed('row.panels')) panels.appendChild(h('details', { class: 'fb-panel' }, h('summary', { text: p.label }), p.render(rowRef, prodRef)));
    }
  };

  return {
    el,
    open(nc, nr, mark) {
      const was = row?.id;
      seen.set(mark);
      show(seenWrap, Boolean(mark));
      c = nc;
      row = nr;
      paint();
      if (was !== nr.id) body.scrollTop = 0;
      setAttr(el, 'data-open', '');
      setAttr(el, 'aria-hidden', 'false');
      el.inert = false;
    },
    update(nc, mark) {
      if (!row) return;
      seen.set(mark);
      show(seenWrap, Boolean(mark));
      c = nc;
      const found = nc.rows.find((x) => x.id === row?.id);
      if (!found) return;
      row = found;
      paint();
    },
    close() {
      setAttr(el, 'data-open', null);
      setAttr(el, 'aria-hidden', 'true');
      el.inert = true;
      row = null;
    },
    rowId: () => (el.hasAttribute('data-open') ? row?.id ?? '' : ''),
  };
}
