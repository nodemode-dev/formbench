import { registerView } from '../../app/registry';
import { navigate } from '../../app/router';
import { cmd } from '../../engine/client';
import { productVersion, products } from '../../engine/catalog';
import { requireSignIn } from '../../engine/session';
import type { ComparisonDTO, Page, ProductDTO, RankingDTO, SessionDetailDTO, SessionDTO } from '../../engine/types';
import { h, keyed, setText, show } from '../../ui/dom';
import { checkbox, detectOS, field, segmented, textInput } from '../../ui/fields';
import { icon } from '../../ui/icons';
import { openDialog, toast } from '../../ui/overlay';
import { fillMeter, mark, meter, pct, scoreMeterValues, sessionRow } from './shared';

interface Card {
  el: HTMLElement;
  name: HTMLElement;
  release: HTMLElement;
  official: HTMLElement;
  community: HTMLElement;
  coverage: ReturnType<typeof fillMeter>;
  coverageText: HTMLElement;
  parity: ReturnType<typeof meter>;
  cta: HTMLButtonElement;
}

const cards = new Map<string, Card>();
let reload: (() => Promise<void>) | null = null;

function buildCard(p: ProductDTO): HTMLElement {
  const name = h('h3', { class: 'ts-app-name' });
  const release = h('span', { class: 'ts-app-release' });
  const official = h('span', { class: 'fig-value ts-num' });
  const community = h('span', { class: 'fig-value ts-num' });
  const coverage = fillMeter();
  const coverageText = h('span', { class: 'fig-note ts-num' });
  const parity = meter();
  const cta = h('button', { class: 'btn btn-primary', type: 'button' }, icon('test', 's'), 'Start testing') as HTMLButtonElement;
  cta.addEventListener('click', () => void openStart(p.id));
  const el = h(
    'article',
    { class: 'card card-hue ts-app', 'data-product': p.id },
    h('header', { class: 'ts-app-head' }, name, release),
    h(
      'div',
      { class: 'ts-app-figs' },
      h('div', { class: 'fig ts-fig' }, h('span', { class: 'eyebrow', text: 'Official' }), official, parity.el),
      h('div', { class: 'fig ts-fig' }, h('span', { class: 'eyebrow', text: 'Community' }), community, coverage.el, coverageText),
    ),
    cta,
  );
  cards.set(p.id, { el, name, release, official, community, coverage, coverageText, parity, cta });
  return el;
}

function patchCard(p: ProductDTO, rank: RankingDTO | undefined): void {
  const c = cards.get(p.id);
  if (!c) return;
  c.name.replaceChildren(mark(p, false));
  const version = productVersion(p);
  setText(c.release, version ? `Release ${version}` : 'No release yet');
  const official = rank?.official ?? null;
  setText(c.official, typeof official?.pct === 'number' ? pct(official.pct) : 'untested');
  c.parity.set(...scoreMeterValues(official));
  const comm = rank?.community;
  setText(c.community, comm ? pct(comm.pct) : 'n/a');
  c.coverage.set(comm?.coverage_pct ?? 0);
  setText(c.coverageText, comm ? `${Math.round(comm.coverage_pct)}% of rows verified` : 'Not tested yet');
  c.cta.disabled = !p.has_comparison;
}

export async function openStart(productId: string): Promise<void> {
  if (!requireSignIn('Sign in to start a test session.')) return;
  const list = await products();
  const p = list.find((x) => x.id === productId);
  if (!p) {
    toast('That app was not found.', 'fault');
    return;
  }
  const release = textInput({ value: productVersion(p), placeholder: 'For example 1.4.2', maxLength: 40, required: true });
  const os = textInput({ value: detectOS(), placeholder: 'macOS, Windows, Linux', maxLength: 60 });
  const notes = textInput({ placeholder: 'Hardware or anything unusual', maxLength: 200 });
  const picks = h('div', { class: 'ts-picks', hidden: true });
  const checks: { name: string; input: HTMLInputElement }[] = [];
  let scope: 'all' | 'some' = 'all';
  const seg = segmented<'all' | 'some'>(
    [
      { value: 'all', label: 'Every capability' },
      { value: 'some', label: 'Choose categories' },
    ],
    'all',
    (v) => {
      scope = v;
      show(picks, v === 'some');
    },
    'Scope',
  );
  picks.appendChild(h('p', { class: 'field-hint', text: 'Loading categories' }));
  void cmd<ComparisonDTO>('comparisons.get', { product: p.id })
    .then((c) => {
      picks.replaceChildren();
      for (const cat of c.categories) {
        const cb = checkbox(cat.name, true);
        checks.push({ name: cat.name, input: cb.input });
        picks.appendChild(cb.el);
      }
    })
    .catch(() => picks.replaceChildren(h('p', { class: 'field-hint', text: 'Categories are unavailable, so all capabilities will be used.' })));

  const body = h(
    'div',
    { class: 'form ts-start' },
    h('p', { class: 'dialog-text', text: `You will check ${p.name} against what the official comparison claims. Use the release you actually installed.` }),
    field('Release you installed', release),
    field('Operating system', os),
    field('Environment notes', notes),
    field('Scope', seg.el),
    picks,
  );
  openDialog({
    title: `Test ${p.name}`,
    body,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Start session',
        primary: true,
        onClick: async (close) => {
          if (!release.value.trim()) {
            toast('Enter the release you installed.', 'fault');
            return false;
          }
          const chosen = checks.filter((c) => c.input.checked).map((c) => c.name);
          if (scope === 'some' && !chosen.length) {
            toast('Choose at least one category.', 'fault');
            return false;
          }
          try {
            const detail = await cmd<SessionDetailDTO>('sessions.start', {
              product: p.id,
              release: release.value.trim(),
              environment: { os: os.value.trim() || undefined, notes: notes.value.trim() || undefined },
              ...(scope === 'some' && chosen.length < checks.length ? { categories: chosen } : {}),
            });
            close();
            navigate(`/test/${detail.session.id}`);
          } catch (e) {
            toast((e as Error).message, 'fault');
            return false;
          }
          return undefined;
        },
      },
    ],
  });
}

registerView({
  id: 'test',
  path: '/test',
  nav: 'test',
  title: () => 'Test an app',
  mount(root) {
    const grid = h('div', { class: 'grid-tiles ts-grid reserve', style: `--reserve: ${'calc(7 * 18.5rem)'}` });
    const mine = h('div', { class: 'list ts-list' });
    const recent = h('div', { class: 'list ts-list' });
    const mineEmpty = h('p', { class: 'empty', text: 'No sessions yet. Pick an app above and start your first one.' });
    const mineSection = h('section', { class: 'section ts-mine', hidden: true }, h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: 'Your sessions' })), mine, mineEmpty);
    const recentEmpty = h('p', { class: 'empty', text: 'Nobody has tested anything yet. Be the first.' });
    const step = (n: string, title: string, text: string) =>
      h('li', { class: 'ts-step' }, h('span', { class: 'ts-step-n', text: n }), h('div', null, h('strong', { text: title }), h('p', { text })));

    root.appendChild(
      h(
        'div',
        { class: 'page ts-page' },
        h(
          'header',
          { class: 'page-head ts-hero' },
          h('span', { class: 'eyebrow', text: 'Community testing' }),
          h('h1', { class: 'page-title', text: 'Test an app' }),
          h('p', { class: 'lede', text: 'Official scores say what a Form app should do. You find out what it does on your machine, and two matching testers make it count.' }),
          h(
            'ol',
            { class: 'ts-steps' },
            step('1', 'Pick an app', 'Choose one of the free Form apps and tell us the release you installed.'),
            step('2', 'Walk the list', 'Try each capability and mark it Works, Partial, Broken, Missing or Skip.'),
            step('3', 'Finish and verify', 'When two independent testers agree, the result is community-verified.'),
          ),
        ),
        h('section', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: 'Pick an app' })), grid),
        mineSection,
        h('section', { class: 'section' }, h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: 'Recent sessions' })), recent, recentEmpty),
      ),
    );

    const fill = (el: HTMLElement, empty: HTMLElement, items: SessionDTO[], who: boolean) => {
      keyed(el, items, { key: (s) => String(s.id), create: (s) => sessionRow(s, who) });
      show(empty, items.length === 0);
      show(el, items.length > 0);
    };
    const load = async () => {
      const [list, ranks] = await Promise.all([products(), cmd<{ items: RankingDTO[] }>('rankings.get', { by: 'official' }).catch(() => ({ items: [] as RankingDTO[] }))]);
      const byId = new Map(ranks.items.map((r) => [r.product.id, r]));
      const testable = list.filter((p) => p.kind === 'form' && p.has_comparison);
      keyed(grid, testable, { key: (p) => p.id, create: buildCard, update: () => undefined });
      for (const p of testable) patchCard(p, byId.get(p.id));
      grid.classList.remove('reserve');
      const recentPage = await cmd<Page<SessionDTO>>('sessions.list', { limit: 8 }).catch(() => ({ items: [], next: null }) as Page<SessionDTO>);
      fill(recent, recentEmpty, recentPage.items, true);
      try {
        const m = await cmd<Page<SessionDTO>>('sessions.list', { mine: true, limit: 8 });
        show(mineSection, true);
        fill(mine, mineEmpty, m.items, false);
      } catch {
        show(mineSection, false);
      }
    };
    reload = load;
    void load();
  },
  enter(ctx) {
    void reload?.();
    const pid = ctx.query.get('product');
    if (pid) void openStart(pid);
  },
});
