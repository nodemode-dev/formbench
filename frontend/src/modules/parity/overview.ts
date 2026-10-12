import { registerView } from '../../app/registry';
import { events } from '../../engine/client';
import type { OverviewDTO, ProductDTO, RankingDTO } from '../../engine/types';
import { h, keyed, setAttr, setText, show, toggle } from '../../ui/dom';
import { segmented } from '../../ui/fields';
import { joinAnd, num, pct, plural, pts } from '../../ui/format';
import { icon } from '../../ui/icons';
import { markdown } from '../../ui/markdown';
import { attachTip, chartTrack, hideTip, hue, makeTile, pendingChip, revealGate, TileFiller, tileOf, updatePendingChip, waitIndicator, type TipContent, type Track } from './bits';
import { baselineOf, debounce, isBuilt, loadConfig, loadOverview, onComparisonChange, onOverview, optional, pendingLabel, reducedMotion, scorePct, setting } from './data';

const LEDE = 'Every comparison grades its Form app row by row against the software it replaces: Full counts 1, Partial one half, None 0. The figures below are read from each comparison as published, and testers check them again on every release.';

type Mode = 'list' | 'rank';
type PlotItem = { kind: 'group'; key: string; label: string; visible: boolean } | { kind: 'product'; key: string; p: ProductDTO };

interface RowParts {
  name: HTMLElement;
  base: HTMLElement;
  value: HTMLElement;
  small: HTMLElement;
  track: Track;
  p: ProductDTO;
}

export function listOrder(o: OverviewDTO): ProductDTO[] {
  const byId = new Map(o.products.map((p) => [p.id, p]));
  const out: ProductDTO[] = [];
  const seen = new Set<string>();
  for (const g of o.groups) {
    for (const id of g.products) {
      const p = byId.get(id);
      if (p && !seen.has(id)) {
        out.push(p);
        seen.add(id);
      }
    }
  }
  for (const p of o.products) if (!seen.has(p.id)) out.push(p);
  return out;
}

export function tipFor(p: ProductDTO): TipContent {
  const s = p.official;
  if (!isBuilt(p) || !s) return { head: p.name, body: pendingLabel(p) };
  let body = `of ${baselineOf(p)}. ${pts(s.pts)} of ${s.n} rows: ${s.full} full, ${s.partial} partial, ${s.none} none.`;
  if (p.best_rival) body += ` Strongest rival ${p.best_rival.name} at ${p.best_rival.pct}%.`;
  return { head: p.name, value: `${scorePct(s)}%`, body };
}

function legendItem(swatch: string, label: string): HTMLElement {
  return h('span', { class: 'pv-legend-item' }, h('i', { class: `pv-sw ${swatch}`, 'aria-hidden': 'true' }), label);
}

interface Fig {
  el: HTMLElement;
  set: (value: string, small: string, note: string) => void;
}

function fig(): Fig {
  const value = h('span');
  const small = h('small');
  const note = h('p', { class: 'fig-note' });
  const el = h('div', { class: 'fig pv-fig' }, h('p', { class: 'fig-value pv-fig-value' }, value, small), note);
  return {
    el,
    set(v, s, n) {
      setText(value, v);
      setText(small, s);
      setText(note, n);
    },
  };
}

function mountOverview(root: HTMLElement): void {
  const eyebrow = h('p', { class: 'eyebrow pv-eyebrow', text: 'Parity tracker' });
  const head = h('header', { class: 'page-head pv-ov-head' }, eyebrow,
    h('h1', { class: 'page-title pv-ov-title', text: 'How close each Form app is to the software it replaces' }),
    h('p', { class: 'lede', text: LEDE }));

  const announceBody = h('div', { class: 'pv-announce-body' });
  const announce = h('aside', { class: 'pv-announce', hidden: true, 'aria-label': 'Announcement' }, icon('info', 's'), announceBody);
  let announced = '';
  const setAnnouncement = (text: string) => {
    const next = text.trim();
    if (next === announced) return;
    announced = next;
    announceBody.firstElementChild?.remove();
    if (next) announceBody.appendChild(markdown(next, 'md pv-announce-md'));
    show(announce, Boolean(next));
  };

  let mode: Mode = 'list';
  let data: OverviewDTO | null = null;
  const order = segmented<Mode>([{ value: 'list', label: 'List order' }, { value: 'rank', label: 'By parity' }], 'list', (v) => {
    mode = v;
    arrange(true);
  }, 'Order of the chart');
  const plot = h('div', { class: 'pv-plot' });
  const chart = h('section', { class: 'card pv-chart', 'aria-labelledby': 'pv-chart-title' },
    h('div', { class: 'pv-card-head' },
      h('div', { class: 'pv-card-titles' },
        h('h2', { class: 'section-title', id: 'pv-chart-title', text: 'Parity completeness' }),
        h('p', { class: 'pv-card-sub', text: "Share of each baseline's traced capabilities, 0 to 100%" })),
      order.el),
    h('div', { class: 'pv-legend' },
      legendItem('pv-sw-full', 'Full'),
      legendItem('pv-sw-part', 'Partial, counted as half'),
      legendItem('pv-sw-dia', 'Strongest rival in that comparison'),
      legendItem('pv-sw-ph', 'Not compared yet')),
    h('div', { class: 'pv-axis', 'aria-hidden': 'true' }, h('span'),
      h('span', { class: 'pv-ticks' }, ...[0, 25, 50, 75, 100].map((t) => h('span', { text: t === 100 ? '100%' : String(t), style: `--t: ${t}` }))),
      h('span')),
    plot);

  const parts = new WeakMap<HTMLElement, RowParts>();
  const createRow = (p: ProductDTO): HTMLElement => {
    const name = h('span', { class: 'pv-cname-text' });
    const base = h('span', { class: 'pv-cbase' });
    const value = h('span', { class: 'pv-cval-pct' });
    const small = h('small');
    const track = chartTrack();
    const el = h('a', { class: 'pv-crow', href: `/compare/${p.id}` },
      h('span', { class: 'pv-clab' }, h('span', { class: 'pv-cname' }, h('i', { class: 'chip-dot', 'aria-hidden': 'true' }), name), base),
      track.el,
      h('span', { class: 'pv-cval' }, value, small));
    parts.set(el, { name, base, value, small, track, p });
    attachTip(el, () => {
      const cur = parts.get(el);
      return cur ? tipFor(cur.p) : null;
    });
    if (isBuilt(p)) el.dataset.pvPrefetch = p.id;
    return el;
  };
  const updateRow = (el: HTMLElement, p: ProductDTO) => {
    const r = parts.get(el);
    if (!r) return;
    r.p = p;
    hue(el, p);
    const built = isBuilt(p) && p.official !== null;
    toggle(el, 'pv-crow-pending', !built);
    setText(r.name, p.name);
    const base = baselineOf(p);
    setText(r.base, base ? `vs ${base}` : p.summary);
    setText(r.value, built && p.official ? `${scorePct(p.official)}%` : '');
    setText(r.small, built && p.official ? `${pts(p.official.pts)}/${p.official.n}` : '');
    r.track.set(p);
    const tip = tipFor(p);
    setAttr(el, 'aria-label', `${tip.head}: ${tip.value ? `${tip.value} ` : ''}${tip.body}`);
    if (built) el.dataset.pvPrefetch = p.id;
    else delete el.dataset.pvPrefetch;
  };

  const items = (): PlotItem[] => {
    if (!data) return [];
    const ordered = listOrder(data);
    const groups = data.groups.map((g) => ({ kind: 'group' as const, key: `g-${g.id}`, label: g.label, visible: mode === 'list' }));
    if (mode === 'list') {
      const out: PlotItem[] = [];
      const byId = new Map(ordered.map((p) => [p.id, p]));
      const placed = new Set<string>();
      data.groups.forEach((g, i) => {
        out.push(groups[i]);
        for (const id of g.products) {
          const p = byId.get(id);
          if (p && !placed.has(id)) {
            out.push({ kind: 'product', key: p.id, p });
            placed.add(id);
          }
        }
      });
      for (const p of ordered) if (!placed.has(p.id)) out.push({ kind: 'product', key: p.id, p });
      return out;
    }
    const rank = new Map(ordered.map((p, i) => [p.id, i]));
    const built = ordered.filter((p) => isBuilt(p) && p.official).sort((a, b) => {
      const x = (a.official as NonNullable<ProductDTO['official']>);
      const y = (b.official as NonNullable<ProductDTO['official']>);
      const diff = y.pts / Math.max(1, y.n) - x.pts / Math.max(1, x.n);
      return diff || (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0);
    });
    const waiting = ordered.filter((p) => !(isBuilt(p) && p.official));
    return [...built.map((p) => ({ kind: 'product' as const, key: p.id, p })), ...waiting.map((p) => ({ kind: 'product' as const, key: p.id, p })), ...groups];
  };

  const arrange = (animate: boolean) => {
    hideTip();
    const before = animate && !reducedMotion() ? new Map(Array.from(plot.children).map((c) => [(c as HTMLElement).dataset.key ?? '', c.getBoundingClientRect().top])) : null;
    keyed<PlotItem>(plot, items(), {
      key: (i) => i.key,
      create: (i) => (i.kind === 'group' ? h('h3', { class: 'pv-cgrp', text: i.label, hidden: !i.visible }) : createRow(i.p)),
      update: (el, i) => {
        if (i.kind === 'group') {
          setText(el, i.label);
          show(el, i.visible);
        } else updateRow(el, i.p);
      },
    });
    for (const child of Array.from(plot.children) as HTMLElement[]) {
      const p = parts.get(child)?.p;
      if (p && !child.hasAttribute('data-pv-hue') && child.dataset.product !== p.id) updateRow(child, p);
    }
    if (!before) return;
    const moved: HTMLElement[] = [];
    for (const child of Array.from(plot.children) as HTMLElement[]) {
      const was = before.get(child.dataset.key ?? '');
      if (was === undefined || child.hidden) continue;
      const dy = was - child.getBoundingClientRect().top;
      if (Math.abs(dy) < 1) continue;
      child.style.transition = 'none';
      child.style.transform = `translateY(${Math.round(dy)}px)`;
      moved.push(child);
    }
    if (!moved.length) return;
    void plot.offsetHeight;
    for (const el of moved) {
      el.style.transition = 'transform calc(var(--dur) * 1.6) var(--ease-out)';
      el.style.transform = '';
    }
    window.setTimeout(() => moved.forEach((el) => {
      el.style.transition = '';
    }), 600);
  };

  const figs = [fig(), fig(), fig(), fig(), fig()];
  const figWrap = h('section', { class: 'figs pv-figs', 'aria-label': 'Summary' }, ...figs.map((f) => f.el));

  const cmTitle = h('h2', { class: 'section-title', id: 'pv-cm-title' });
  const cmSub = h('p', { class: 'pv-card-sub' });
  const cmList = h('div', { class: 'pv-cm-list' });
  const commits = h('section', { class: 'card pv-commits', 'aria-labelledby': 'pv-cm-title' },
    h('div', { class: 'pv-card-head' }, h('div', { class: 'pv-card-titles' }, cmTitle, cmSub)), cmList);

  const filler = new TileFiller();
  const tileGrid = h('div', { class: 'grid-tiles pv-tiles' });
  const tilesSec = h('section', { class: 'section pv-sec', 'aria-labelledby': 'pv-tiles-title' },
    h('div', { class: 'section-head' }, h('h2', { class: 'section-title', id: 'pv-tiles-title', text: 'Every comparison' })), tileGrid);

  const pendingList = h('div', { class: 'pv-pending' });
  const pendingSec = h('section', { class: 'section pv-sec', 'aria-labelledby': 'pv-pending-title', hidden: true },
    h('div', { class: 'section-head' }, h('h2', { class: 'section-title', id: 'pv-pending-title', text: 'Waiting for a comparison' })), pendingList);

  const commList = h('div', { class: 'pv-comm-list' });
  const community = h('section', { class: 'card pv-community', 'aria-labelledby': 'pv-comm-title', hidden: true },
    h('div', { class: 'pv-card-head' }, h('div', { class: 'pv-card-titles' },
      h('h2', { class: 'section-title', id: 'pv-comm-title', text: 'Community verification' }),
      h('p', { class: 'pv-card-sub', text: "Testers' verified results on each app's current release, shown beside the official grades and never blended into them" }))),
    commList);

  const failText = h('p', { text: 'The overview could not be loaded.' });
  const retry = h('button', { class: 'btn btn-small', type: 'button', text: 'Try again' });
  const failed = h('div', { class: 'empty pv-failed', hidden: true }, failText, retry);
  const body = h('div', { class: 'pv-ov-body pv-await', style: `--pv-expect: ${21 * 38 + 3 * 34 + 2200}px` }, announce, chart, figWrap, commits, tilesSec, pendingSec, community, failed);
  const wait = waitIndicator('Loading the comparisons');
  root.appendChild(h('div', { class: 'page page-wide pv-ov' }, head, h('div', { class: 'pv-ov-stage' }, wait, body)));

  const apply = (o: OverviewDTO) => {
    data = o;
    setText(eyebrow, `Parity tracker · ${o.built} of ${o.total} comparisons built`);
    arrange(false);
    const ordered = listOrder(o);
    const byId = new Map(o.products.map((p) => [p.id, p]));
    const name = (id: string) => byId.get(id)?.name ?? id;
    figs[0].set(num(o.built), ` / ${num(o.total)}`, `comparisons built; ${num(Math.max(0, o.total - o.built))} waiting`);
    figs[1].set(String(Math.round(o.mean_pct)), '%', `average parity across the ${num(o.built)}; ${pts(o.pts)} of ${num(o.rows)} rows overall (${pct(o.overall_pct)})`);
    const trails = o.behind.map((b) => `${name(b.product)} trails ${b.rival}`);
    figs[2].set(num(o.ahead.length), ` of ${num(o.built)}`, `ahead of every rival they were measured with${trails.length ? `; ${trails.join(', ')}` : ''}`);
    show(figs[3].el, Boolean(o.lowest));
    if (o.lowest) figs[3].set(String(Math.round(o.lowest.pct)), '%', `lowest: ${name(o.lowest.product)} against ${o.lowest.baseline}`);
    figs[4].set(num(o.commits.total), '', `commits across ${num(o.commits.counted)} of the ${num(o.products.length)} builds`);

    setText(cmTitle, `${num(o.commits.total)} commits`);
    const counted = new Set(o.commits.items.map((c) => c.product));
    const missing = ordered.filter((p) => !counted.has(p.id)).map((p) => p.name);
    setText(cmSub, `Across ${num(o.commits.counted)} of the ${num(o.products.length)} builds, at the versions shown${missing.length ? `; ${joinAnd(missing)} ${missing.length === 1 ? 'is' : 'are'} not counted yet` : ''}`);
    const max = Math.max(1, ...o.commits.items.map((c) => c.commits));
    keyed(cmList, o.commits.items.slice().sort((a, b) => b.commits - a.commits), {
      key: (c) => c.product,
      create: () => h('div', { class: 'pv-cm' },
        h('span', { class: 'pv-cm-name' }, h('span', { class: 'pv-cm-app' }), h('small')),
        h('span', { class: 'pv-cm-bar' }, h('i')),
        h('span', { class: 'pv-cm-val' })),
      update: (el, c) => {
        const [label, bar, val] = Array.from(el.children) as HTMLElement[];
        setText(label.firstElementChild, c.name);
        setText(label.lastElementChild, c.version);
        setAttr(label, 'title', `${c.name} v${c.version}`);
        const w = `${((100 * c.commits) / max).toFixed(2)}%`;
        const fillEl = bar.firstElementChild as HTMLElement;
        if (fillEl.style.inlineSize !== w) fillEl.style.inlineSize = w;
        setText(val, num(c.commits));
      },
    });
    for (const child of Array.from(cmList.children) as HTMLElement[]) {
      const c = o.commits.items.find((x) => x.product === child.dataset.key);
      if (c && !child.querySelector('.pv-cm-app')?.textContent) {
        const [label, bar, val] = Array.from(child.children) as HTMLElement[];
        setText(label.firstElementChild, c.name);
        setText(label.lastElementChild, c.version);
        setAttr(label, 'title', `${c.name} v${c.version}`);
        (bar.firstElementChild as HTMLElement).style.inlineSize = `${((100 * c.commits) / max).toFixed(2)}%`;
        setText(val, num(c.commits));
      }
    }

    const built = ordered.filter((p) => isBuilt(p));
    keyed(tileGrid, built, {
      key: (p) => p.id,
      create: (p) => {
        const t = makeTile(p);
        filler.watch(t);
        return t.el;
      },
      update: (el, p) => tileOf(el)?.update(p),
    });
    const waiting = ordered.filter((p) => !isBuilt(p));
    keyed(pendingList, waiting, { key: (p) => p.id, create: (p) => pendingChip(p), update: (el, p) => updatePendingChip(el, p) });
    show(pendingSec, waiting.length > 0);
    if (ranking) applyRanking(ranking);
  };

  let ranking: RankingDTO[] | null = null;
  const applyRanking = (list: RankingDTO[]) => {
    ranking = list;
    if (!data) return;
    const order = new Map(listOrder(data).map((p, i) => [p.id, i]));
    const rows = list.filter((r) => r.community && r.community.scored_rows > 0).sort((a, b) => (order.get(a.product.id) ?? 99) - (order.get(b.product.id) ?? 99));
    keyed(commList, rows, {
      key: (r) => r.product.id,
      create: () => h('a', { class: 'pv-comm' },
        h('span', { class: 'pv-comm-name' }, h('i', { class: 'chip-dot', 'aria-hidden': 'true' }), h('span')),
        h('span', { class: 'pv-comm-pct' }),
        h('span', { class: 'pv-comm-bar' }, h('i')),
        h('span', { class: 'pv-comm-cov' })),
      update: (el, r) => {
        hue(el, r.product);
        setAttr(el, 'href', `/compare/${r.product.id}`);
        const [nameEl, pctEl, bar, cov] = Array.from(el.children) as HTMLElement[];
        setText(nameEl.lastElementChild, r.product.name);
        setText(pctEl, r.community.pct === null ? 'n/a' : `${Math.round(r.community.pct)}%`);
        const w = `${Math.max(0, Math.min(100, r.community.coverage_pct)).toFixed(2)}%`;
        const fillEl = bar.firstElementChild as HTMLElement;
        if (fillEl.style.inlineSize !== w) fillEl.style.inlineSize = w;
        setText(cov, `${Math.round(r.community.coverage_pct)}% coverage · ${num(r.community.verified_rows)} of ${plural(r.community.scored_rows, 'row')}`);
      },
    });
    for (const child of Array.from(commList.children) as HTMLElement[]) {
      const r = rows.find((x) => x.product.id === child.dataset.key);
      if (r && !child.getAttribute('href')) {
        hue(child, r.product);
        setAttr(child, 'href', `/compare/${r.product.id}`);
        const [nameEl, pctEl, bar, cov] = Array.from(child.children) as HTMLElement[];
        setText(nameEl.lastElementChild, r.product.name);
        setText(pctEl, r.community.pct === null ? 'n/a' : `${Math.round(r.community.pct)}%`);
        (bar.firstElementChild as HTMLElement).style.inlineSize = `${Math.max(0, Math.min(100, r.community.coverage_pct)).toFixed(2)}%`;
        setText(cov, `${Math.round(r.community.coverage_pct)}% coverage · ${num(r.community.verified_rows)} of ${plural(r.community.scored_rows, 'row')}`);
      }
    }
    show(community, rows.length > 0);
  };

  const loadRanking = () => {
    void optional<{ by: string; items: RankingDTO[] }>('rankings.get').then((res) => {
      if (res && Array.isArray(res.items)) applyRanking(res.items);
    });
  };

  const gate = revealGate(wait);
  const start = () => {
    show(failed, false);
    void Promise.allSettled([loadOverview(), loadConfig()]).then(([ov, cfg]) => {
      gate(() => {
        if (ov.status === 'fulfilled') {
          apply(ov.value);
          show(chart, true);
        } else {
          show(failed, true);
        }
        setAnnouncement(cfg.status === 'fulfilled' ? String(setting(cfg.value, 'site.announcement', '') ?? '') : '');
        body.classList.remove('pv-await');
        body.style.removeProperty('--pv-expect');
        if (ov.status !== 'fulfilled') for (const el of [chart, figWrap, commits, tilesSec, pendingSec]) show(el, false);
        else for (const el of [chart, figWrap, commits, tilesSec]) show(el, true);
      });
    });
    loadRanking();
  };
  retry.addEventListener('click', () => {
    loadOverview(true).then((o) => {
      show(failed, false);
      for (const el of [chart, figWrap, commits, tilesSec]) show(el, true);
      apply(o);
    }).catch(() => setText(failText, 'The overview could not be loaded. Check your connection and try again.'));
  });
  start();

  onOverview((o) => apply(o));
  onComparisonChange((product) => {
    const el = Array.from(tileGrid.children).find((c) => (c as HTMLElement).dataset.key === product) as HTMLElement | undefined;
    const t = el ? tileOf(el) : undefined;
    if (t && t.filled) filler.refresh(t);
  });
  const refreshRanking = debounce(loadRanking, 900);
  events.on('session', refreshRanking);
  events.on('row', (e) => {
    if (e.action === 'verified') refreshRanking();
  });
  events.on('settings.changed', (e) => {
    if (e.key !== 'site.announcement') return;
    void loadConfig(true).then((cfg) => setAnnouncement(String(setting(cfg, 'site.announcement', '') ?? '')));
  });
}

export function registerOverview(): void {
  registerView({
    id: 'overview',
    path: '/',
    nav: 'overview',
    title: () => 'Overview',
    mount: mountOverview,
    leave: hideTip,
  });
}
