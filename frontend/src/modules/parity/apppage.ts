import { contributed, registerView, type RouteContext } from '../../app/registry';
import { setQuery } from '../../app/router';
import { onMe } from '../../engine/session';
import type { ComparisonDTO, ParityRowDTO, ParitySourceDTO, ProductDTO, RowDTO } from '../../engine/types';
import { delayedIndicator, h, keyed, setAttr, setText, show } from '../../ui/dom';
import { num, shortDate } from '../../ui/format';
import { icon } from '../../ui/icons';
import { canMaintain, editCell, editGap, editProbe, maintainTray, onDraft, pendingCell, type Tray } from './maintain';
import { releaseBadge } from './release';
import { ALL, beyondOf, freshnessOf, freshText, GRADE_LABEL, gradeOf, keyedFull, laneName, laneRole, loadComparison, names, onComparison, pctOf, pctText, ROLE_LABEL, SECTIONS, STATUS_LABEL } from './store';

function gradeChip(): HTMLElement {
  return h('span', { class: 'fb-grade', 'data-grade': 'untested', text: 'Untested' });
}

function setGrade(el: Element | null, grade: string, draft = false): void {
  setAttr(el, 'data-grade', grade);
  setText(el, GRADE_LABEL[grade as keyof typeof GRADE_LABEL] ?? grade);
  setAttr(el, 'data-draft', draft ? '' : null);
}

function sourceLink(s: ParitySourceDTO | undefined, id: string): HTMLElement {
  if (!s) return h('li', { class: 'fb-src' }, h('span', { class: 'fb-muted', text: id }));
  return h('li', { class: 'fb-src' },
    h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', 'data-native': '' }, s.publisher || s.title),
    h('span', { class: 'fb-src-title', text: ` ${s.title}` }),
    h('small', { class: 'fb-src-read', text: ` read ${shortDate(s.date_read)}` }));
}

interface RowView {
  el: HTMLDetailsElement;
  update: (c: ComparisonDTO, row: ParityRowDTO) => void;
  open: () => void;
}

function rowView(c0: ComparisonDTO, r0: ParityRowDTO): RowView {
  let c = c0;
  let row = r0;
  const feature = h('span', { class: 'fb-row-feature' });
  const note = h('small', { class: 'fb-row-note' });
  const flags = h('span', { class: 'fb-row-flags' });
  const cells = h('span', { class: 'fb-row-cells' });
  const summary = h('summary', { class: 'fb-row-sum' }, h('span', { class: 'fb-row-head' }, feature, note, flags), cells);
  const el = h('details', { class: 'fb-row' }, summary) as HTMLDetailsElement;
  let body: { update: () => void } | null = null;

  const buildBody = () => {
    const lanesEl = h('div', { class: 'fb-lanes-detail' });
    const rowSrc = h('ul', { class: 'fb-srcs' });
    const rowSrcWrap = h('div', { class: 'fb-row-srcs' }, h('h4', { class: 'fb-h4', text: 'Row sources' }), rowSrc);
    const gapReason = h('p', { class: 'fb-gap-reason' });
    const gapMeta = h('p', { class: 'fb-gap-meta' });
    const gap = h('div', { class: 'fb-gap' }, h('h4', { class: 'fb-h4' }, icon('alert', 's'), 'Gap'), gapReason, gapMeta);
    const probeSteps = h('p');
    const probeExpect = h('p', { class: 'fb-gap-meta' });
    const probeCmds = h('p', { class: 'fb-gap-meta' });
    const probe = h('div', { class: 'fb-probe' }, h('h4', { class: 'fb-h4', text: 'Probe' }), probeSteps, probeExpect, probeCmds);
    const hist = h('ul', { class: 'fb-hist' });
    const histWrap = h('div', { class: 'fb-hist-wrap' }, h('h4', { class: 'fb-h4', text: 'History' }), hist);
    const gapBtn = h('button', { class: 'btn btn-small fb-mt-only', type: 'button' }, icon('alert', 's'), h('span', { text: 'Gap' }));
    const probeBtn = h('button', { class: 'btn btn-small fb-mt-only', type: 'button' }, icon('test', 's'), h('span', { text: 'Probe' }));
    gapBtn.addEventListener('click', () => editGap(c, row));
    probeBtn.addEventListener('click', () => editProbe(c, row));
    const panels = h('div', { class: 'fb-row-panels' });
    const rowRef = { id: row.id, product: c.product, feature: row.feature } as unknown as RowDTO;
    const prodRef = { id: c.product, name: laneName(c, c.product) } as unknown as ProductDTO;
    for (const p of contributed('row.panels')) panels.appendChild(h('details', { class: 'fb-panel' }, h('summary', { text: p.label }), p.render(rowRef, prodRef)));
    el.appendChild(h('div', { class: 'fb-row-body' }, lanesEl, gap, probe, rowSrcWrap, histWrap, h('div', { class: 'actions fb-mt-only' }, gapBtn, probeBtn), panels));
    const srcById = () => new Map(c.sources.map((s) => [s.id, s]));
    return {
      update: () => {
        const byId = srcById();
        keyedFull(lanesEl, c.lanes, {
          key: (l) => l,
          create: (lane) => {
            const edit = h('button', { class: 'btn btn-small btn-ghost fb-mt-only', type: 'button' }, icon('edit', 's'), h('span', { text: 'Edit' }));
            edit.addEventListener('click', () => editCell(c, row, lane));
            return h('div', { class: 'fb-ld' },
              h('div', { class: 'fb-ld-head' }, h('strong', { class: 'fb-ld-name' }), h('small', { class: 'fb-ld-tested' }), gradeChip(), h('span', { class: 'fb-ld-verified', hidden: true }, icon('verified', 's'), h('span')), edit),
              h('p', { class: 'fb-ld-ev' }),
              h('ul', { class: 'fb-srcs' }));
          },
          update: (node, lane) => {
            const cell = row.grades[lane];
            const draft = pendingCell(c.product, row.id, lane);
            setAttr(node, 'data-role', laneRole(c, lane));
            setText(node.querySelector('.fb-ld-name'), laneName(c, lane));
            const t = c.tested?.[lane];
            const f = freshnessOf(c, lane);
            const tested = node.querySelector('.fb-ld-tested');
            setText(tested, `${t?.version ? `v${t.version}` : 'no version'} · ${freshText(f.days, f.stale)}`);
            setAttr(tested, 'data-stale', f.stale ? '' : null);
            setGrade(node.querySelector('.fb-grade'), draft ? String(draft.to) : gradeOf(cell), Boolean(draft));
            const level = cell?.verified === true ? 'owner-tested' : typeof cell?.verified === 'string' ? cell.verified : '';
            const badge = node.querySelector<HTMLElement>('.fb-ld-verified');
            show(badge, level === 'owner-tested' || level === 'community-verified');
            setText(badge?.lastElementChild, level === 'community-verified' ? 'Community verified' : 'Owner tested');
            setText(node.querySelector('.fb-ld-ev'), draft?.evidence ?? cell?.evidence ?? 'Not graded.');
            const ids = draft?.sources ?? cell?.sources ?? [];
            keyed(node.querySelector('.fb-srcs') as HTMLElement, ids, { key: (id) => id, create: (id) => sourceLink(byId.get(id), id) });
          },
        });
        keyed(rowSrc, row.sources ?? [], { key: (id) => id, create: (id) => sourceLink(byId.get(id), id) });
        show(rowSrcWrap, Boolean(row.sources?.length));
        show(gap, Boolean(row.gap));
        setText(gapReason, row.gap?.reason ?? '');
        const gm = row.gap ? [row.gap.plan ? `Plan: ${row.gap.plan}` : 'No plan yet', row.gap.target_version ? `Target v${row.gap.target_version}` : '', row.gap.tracking ? `Tracking ${row.gap.tracking}` : ''].filter(Boolean).join(' · ') : '';
        setText(gapMeta, gm);
        show(probe, Boolean(row.probe));
        setText(probeSteps, row.probe?.steps ?? '');
        setText(probeExpect, row.probe ? `Expect: ${row.probe.expect}` : '');
        setText(probeCmds, row.probe?.commands.length ? `Commands: ${row.probe.commands.join(', ')}` : '');
        show(histWrap, row.history.length > 0);
        keyedFull(hist, row.history.slice(-8).reverse(), {
          key: (x) => `${x.date}|${x.lane ?? ''}|${x.proposal ?? ''}|${x.to ?? ''}`,
          create: () => h('li', null, h('span'), h('small', { class: 'fb-muted' })),
          update: (li, x) => {
            setText(li.firstElementChild, x.lane ? `${laneName(c, x.lane)}: ${x.from ?? '?'} to ${x.to ?? '?'}. ${x.reason ?? ''}` : x.reason ?? 'Changed');
            setText(li.lastElementChild, ` ${shortDate(x.date)}${x.who ? `, ${x.who}` : ''}`);
          },
        });
      },
    };
  };

  el.addEventListener('toggle', () => {
    if (el.open && !body) {
      body = buildBody();
      body.update();
    }
  });

  const update = (nc: ComparisonDTO, nr: ParityRowDTO) => {
    c = nc;
    row = nr;
    setAttr(el, 'data-row', row.id);
    setText(feature, row.feature);
    setText(note, row.baseline_note ?? '');
    show(note, Boolean(row.baseline_note));
    const fl: string[] = [];
    if (row.gap) fl.push('Gap');
    if (!row.scored) fl.push('Not scored');
    if (row.probe) fl.push('Probe');
    keyed(flags, fl, { key: (x) => x, create: (x) => h('span', { class: 'fb-flag', 'data-flag': x.toLowerCase().replace(/\s+/g, '-'), text: x }) });
    keyedFull(cells, c.lanes, {
      key: (l) => l,
      create: () => h('span', { class: 'fb-cell' }, gradeChip()),
      update: (node, lane) => {
        const draft = pendingCell(c.product, row.id, lane);
        setGrade(node.firstElementChild, draft ? String(draft.to) : gradeOf(row.grades[lane]), Boolean(draft));
        setAttr(node, 'title', `${laneName(c, lane)}: ${row.grades[lane]?.evidence ?? 'not graded'}`);
      },
    });
    body?.update();
  };
  update(c, row);
  const open = () => {
    if (!body) {
      body = buildBody();
      body.update();
    }
    el.open = true;
  };
  return { el, update, open };
}

interface Body {
  el: HTMLElement;
  update: (c: ComparisonDTO) => void;
  row: (id: string) => RowView | undefined;
}

function sectionHead(): HTMLElement {
  return h('div', { class: 'fb-lane-head', 'aria-hidden': 'true' }, h('span', { class: 'fb-lane-head-f', text: 'Capability' }), h('span', { class: 'fb-row-cells' }));
}

function buildBody(c0: ComparisonDTO): Body {
  const rows = new Map<string, RowView>();
  const parts = SECTIONS.map((s) => {
    const count = h('span', { class: 'fb-sec-count' });
    const head = sectionHead();
    const cats = h('div', { class: 'fb-cats' });
    const empty = h('p', { class: 'fb-muted fb-sec-empty', hidden: true, text: s.id === 'reference' ? 'No reference rows: no other paid product in this comparison has a capability the baseline lacks.' : 'No rows in this section yet.' });
    const el = h('section', { class: 'section fb-sec', 'data-section': s.id, 'aria-labelledby': `fb-sec-${s.id}` },
      h('div', { class: 'section-head fb-sec-head' }, h('h2', { class: 'section-title', id: `fb-sec-${s.id}`, text: s.title }), count),
      h('p', { class: 'fb-sec-lede', text: s.lede }),
      h('div', { class: 'fb-matrix' }, head, cats), empty);
    return { id: s.id, el, count, head, cats, empty };
  });
  const productPanels = h('div', { class: 'fb-product-panels' });
  const el = h('div', { class: 'fb-app-body' }, ...parts.map((p) => p.el), productPanels);
  let panelsBuilt = false;

  const update = (c: ComparisonDTO) => {
    el.style.setProperty('--fb-lanes', String(c.lanes.length));
    if (!panelsBuilt) {
      panelsBuilt = true;
      const prodRef = { id: c.product, name: laneName(c, c.product) } as unknown as ProductDTO;
      for (const p of contributed('product.panels')) productPanels.appendChild(h('section', { class: 'card fb-pp' }, h('h3', { class: 'section-title', text: p.label }), p.render(prodRef)));
    }
    for (const part of parts) {
      const list = c.rows.filter((r) => r.section === part.id && !r.retired_in);
      const graded = list.filter((r) => r.scored).length;
      setText(part.count, list.length ? `${num(list.length)} rows${part.id === 'parity' ? `, ${num(graded)} scored` : ''}` : '');
      show(part.empty, list.length === 0);
      show(part.el.querySelector<HTMLElement>('.fb-matrix'), list.length > 0);
      keyedFull(part.head.querySelector('.fb-row-cells') as HTMLElement, c.lanes, {
        key: (l) => l,
        create: () => h('span', { class: 'fb-lh' }),
        update: (node, lane) => {
          setText(node, laneName(c, lane));
          setAttr(node, 'data-role', laneRole(c, lane));
        },
      });
      const cats = c.categories.filter((cat) => list.some((r) => r.category === cat.id));
      const orphan = list.filter((r) => !c.categories.some((cat) => cat.id === r.category));
      const groups = cats.map((cat) => ({ id: cat.id, name: cat.name, rows: list.filter((r) => r.category === cat.id) }));
      if (orphan.length) groups.push({ id: '_', name: 'Other', rows: orphan });
      keyedFull(part.cats, groups, {
        key: (g) => g.id,
        create: () => h('div', { class: 'fb-cat' }, h('h3', { class: 'fb-cat-title' }), h('div', { class: 'fb-cat-rows' })),
        update: (node, g) => {
          setText(node.firstElementChild, g.name);
          keyed(node.lastElementChild as HTMLElement, g.rows, {
            key: (r) => r.id,
            create: (r) => {
              const v = rowView(c, r);
              rows.set(r.id, v);
              return v.el;
            },
            update: (_n, r) => rows.get(r.id)?.update(c, r),
          });
        },
      });
    }
  };
  update(c0);
  return { el, update, row: (id) => rows.get(id) };
}

function laneCard(): HTMLElement {
  return h('div', { class: 'fb-lc' },
    h('div', { class: 'fb-lc-top' }, h('strong', { class: 'fb-lc-name' }), h('span', { class: 'fb-lc-role' })),
    h('div', { class: 'fb-lc-score' }, h('span', { class: 'fb-lc-pct' }), h('span', { class: 'fb-lc-rank' })),
    h('small', { class: 'fb-lc-tally' }),
    h('small', { class: 'fb-lc-tested' }));
}

function updateLaneCard(node: HTMLElement, c: ComparisonDTO, lane: string): void {
  const role = laneRole(c, lane);
  const s = c.scores[lane];
  setAttr(node, 'data-role', role);
  setText(node.querySelector('.fb-lc-name'), laneName(c, lane));
  setText(node.querySelector('.fb-lc-role'), ROLE_LABEL[role]);
  const tally = s && typeof s.parity === 'object' && s.parity ? s.parity : null;
  const ref = pctOf(s?.reference);
  setText(node.querySelector('.fb-lc-pct'), pctText(pctOf(s?.parity)));
  setText(node.querySelector('.fb-lc-rank'), s?.rank && s.of && role !== 'reference' ? `rank ${s.rank} of ${s.of}` : role === 'reference' ? 'not counted' : '');
  const beyond = beyondOf(s);
  const bits = tally ? [`${tally.full} full`, `${tally.partial} partial`, `${tally.none} none`] : [];
  if (tally?.untested) bits.push(`${tally.untested} untested`);
  if (ref !== null) bits.push(`reference ${pctText(ref)}`);
  if (beyond) bits.push(`${beyond} beyond`);
  setText(node.querySelector('.fb-lc-tally'), bits.join(' · '));
  const t = c.tested?.[lane];
  const f = freshnessOf(c, lane);
  const tested = node.querySelector('.fb-lc-tested');
  setText(tested, `Tested ${t?.version ? `v${t.version}` : 'version unknown'} · ${freshText(f.days, f.stale)}`);
  setAttr(tested, 'data-stale', f.stale ? '' : null);
}

function mountApp(root: HTMLElement): { enter: (ctx: RouteContext) => void } {
  const eyebrow = h('p', { class: 'eyebrow fb-app-eyebrow', text: '\u00a0' });
  const title = h('h1', { class: 'page-title fb-app-title', text: '\u00a0' });
  const headline = h('p', { class: 'lede fb-app-headline', text: '\u00a0' });
  const rivalsOnly = h('p', { class: 'fb-notice', hidden: true, role: 'note' }, icon('info', 's'), h('span'));
  const baseLabel = h('strong', { class: 'fb-base-label' });
  const baseNote = h('span', { class: 'fb-base-note' });
  const also = h('small', { class: 'fb-base-also' });
  const baseline = h('div', { class: 'fb-base' }, h('span', { class: 'fb-base-k', text: 'Baseline' }), baseLabel, baseNote, also);
  const compareLink = h('a', { class: 'btn btn-small btn-ghost', href: '/compare' }, icon('compare', 's'), h('span', { text: 'Compare lanes' }));
  const maintainBtn = h('button', { class: 'btn btn-small', type: 'button', 'data-min-role': 'admin', 'aria-pressed': 'false' }, icon('edit', 's'), h('span', { text: 'Maintain' }));
  const tools = h('div', { class: 'fb-app-tools' }, releaseBadge(), compareLink, maintainBtn);
  const lanes = h('div', { class: 'fb-lcs', 'aria-label': 'Lanes' });
  const tray: Tray = maintainTray();
  const host = h('div', { class: 'fb-app-host' });
  const wait = h('div', { class: 'fb-wait', role: 'status', hidden: true }, h('span', { class: 'fb-wait-bar', 'aria-hidden': 'true' }), h('span', { text: 'Loading the comparison' }));
  const failed = h('p', { class: 'fb-fail', hidden: true });
  const page = h('div', { class: 'page page-wide fb-app', 'data-fb-await': '' },
    h('header', { class: 'page-head fb-app-head' }, eyebrow, title, headline, rivalsOnly, baseline, tools),
    lanes, tray.el, h('div', { class: 'fb-app-stage' }, host, wait, failed));
  root.appendChild(page);

  const bodies = new Map<string, Body>();
  const data = new Map<string, ComparisonDTO>();
  let current = '';
  let seq = 0;
  let maintaining = false;
  let wantRow = '';

  const reveal = () => {
    const b = bodies.get(current);
    if (!wantRow || !b) return;
    const view = b.row(wantRow);
    wantRow = '';
    if (!view) return;
    view.open();
    view.el.scrollIntoView({ block: 'start' });
    view.el.querySelector<HTMLElement>('summary')?.focus({ preventScroll: true });
  };

  const setMaintain = (on: boolean) => {
    maintaining = on && canMaintain();
    setAttr(page, 'data-fb-maintain', maintaining ? '' : null);
    setAttr(maintainBtn, 'aria-pressed', String(maintaining));
    show(tray.el, maintaining);
    setQuery({ maintain: maintaining ? '1' : null });
  };
  maintainBtn.addEventListener('click', () => setMaintain(!maintaining));
  onMe(() => {
    if (maintaining && !canMaintain()) setMaintain(false);
  });

  const header = (c: ComparisonDTO) => {
    const name = laneName(c, c.product);
    setText(eyebrow, `${STATUS_LABEL[c.status] ?? c.status} · data v${c.release?.version ?? ''}`);
    setText(title, c.rivals_only ? `${name} among its rivals` : `${name} vs ${c.baseline_label || laneName(c, c.baseline ?? '')}`);
    setText(document.getElementById('fb-title'), name);
    document.title = `${name} · FormBench`;
    setText(headline, c.headline || '\u00a0');
    show(rivalsOnly, c.rivals_only);
    setText(rivalsOnly.lastElementChild, c.rivals_only ? `Rivals only. No paid product is a fair baseline for ${name}, so its rows are the lane's common capabilities and the score ranks ${name} among its open rivals, not against a product it replaces.` : '');
    setText(baseLabel, c.rivals_only ? 'None' : c.baseline_label);
    setText(baseNote, c.baseline_note);
    const alsoNames = (c.also_replaces ?? []).map((id) => laneName(c, id));
    setText(also, alsoNames.length ? `Also replaces ${alsoNames.join(', ')}` : '');
    show(also, alsoNames.length > 0);
    keyedFull(lanes, c.lanes, { key: (l) => l, create: laneCard, update: (n, l) => updateLaneCard(n, c, l) });
  };

  const showData = (c: ComparisonDTO) => {
    data.set(c.product, c);
    let b = bodies.get(c.product);
    if (!b) {
      b = buildBody(c);
      b.el.hidden = c.product !== current;
      bodies.set(c.product, b);
      host.appendChild(b.el);
    } else {
      b.update(c);
    }
    if (c.product !== current) return;
    for (const [id, other] of bodies) show(other.el, id === current);
    header(c);
    tray.show(c, c.product);
    setAttr(page, 'data-fb-await', null);
    reveal();
  };

  const load = (product: string, fresh = false) => {
    const mine = ++seq;
    const known = data.get(product);
    const done = known ? () => undefined : delayedIndicator(() => show(wait, true), () => show(wait, false));
    show(failed, false);
    loadComparison(product, fresh)
      .then((c) => {
        if (mine === seq || c.product !== current) showData(c);
      })
      .catch((err: Error) => {
        if (mine !== seq) return;
        setText(failed, err.message || 'This comparison could not be loaded.');
        show(failed, !known);
      })
      .finally(done);
  };

  onComparison((product) => {
    if (product === ALL) {
      if (current && data.has(current)) load(current, true);
    } else if (data.has(product)) load(product, true);
  });
  onDraft((product) => {
    const c = data.get(product);
    if (c) bodies.get(product)?.update(c);
  });

  return {
    enter(ctx) {
      const product = ctx.params.product;
      if (product !== current) {
        current = product;
        for (const [id, other] of bodies) show(other.el, id === current);
        const known = data.get(product);
        if (known) {
          header(known);
          tray.show(known, product);
        } else {
          tray.show(null, product);
        }
        setAttr(page, 'data-fb-await', known ? null : '');
        setAttr(compareLink, 'href', `/compare?app=${encodeURIComponent(product)}`);
      }
      setMaintain(ctx.query.get('maintain') === '1');
      wantRow = ctx.query.get('row') ?? '';
      if (data.has(product)) queueMicrotask(reveal);
      load(product);
    },
  };
}

export function registerAppPage(): void {
  let app: { enter: (ctx: RouteContext) => void } | null = null;
  registerView({
    id: 'compare',
    path: '/compare/:product',
    nav: 'overview',
    title: (ctx) => names.get(ctx.params.product) ?? 'Comparison',
    mount: (root) => {
      app = mountApp(root);
    },
    enter: (ctx) => app?.enter(ctx),
  });
}
