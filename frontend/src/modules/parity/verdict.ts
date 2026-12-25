import type { ComparisonDTO, ParityGrade, ParityRowDTO } from '../../engine/types';
import { barGrid, type BarGridOpts, type GridCol } from '../../ui/charts/bargrid';
import { gradeLegend, laneBars, type LaneBar, type LaneBarsOpts } from '../../ui/charts/lanebars';
import { h, setAttr, setText, show } from '../../ui/dom';
import { joinAnd, num, plural } from '../../ui/format';
import { icon } from '../../ui/icons';
import { BY_DEFINITION, categoryPct, counted, gradeAt, inForce, nameOf, ordinal, replacedName, versionLine, type Lane } from './lanes';
import { keyedFull, pctText, rowCategory } from './store';

const FIRST = 6;
const kindOf = (l: Lane): 'form' | 'base' | 'other' => (l.role === 'form' ? 'form' : l.role === 'baseline' ? 'base' : 'other');
const TAG: Record<string, string> = { form: 'Form app', baseline: 'Used instead of', rival: 'Open rival', reference: 'For reference', other: 'Graded' };

export function laneRows(c: ComparisonDTO, lanes: Lane[]): LaneBar[] {
  const mine = lanes.find((l) => l.key === c.product)?.pct ?? null;
  const extras = inForce(c).filter((r) => r.section === 'beyond').length;
  return lanes.map((l) => {
    const v = versionLine(l);
    const d = l.role === 'form' || l.pct === null || mine === null ? null : l.pct - mine;
    return {
      key: l.key,
      name: l.name,
      tag: TAG[l.role],
      note: l.derived ? '100% by definition' : v.text,
      warn: v.warn,
      kind: kindOf(l),
      derived: l.derived,
      counts: l.tally,
      value: pctText(l.pct),
      diff: d === null ? '' : Math.abs(d) < 0.05 ? 'level' : `${d > 0 ? '+' : '\u2212'}${Math.abs(d).toFixed(1)}`,
      beyond: extras ? `${l.beyond} of ${extras}` : '',
    };
  });
}

export function laneBarOpts(c: ComparisonDTO, lanes: Lane[], label: string): LaneBarsOpts {
  return { rows: laneRows(c, lanes), label, heads: ['Features', 'Parity', `Points from ${nameOf(c, c.product)}`, hasExtras(c) ? 'Extras' : ''] };
}

function hasExtras(c: ComparisonDTO): boolean {
  return inForce(c).some((r) => r.section === 'beyond');
}

export function categoryGrid(c: ComparisonDTO, rows: ParityRowDTO[], lanes: Lane[], onPick?: (id: string) => void): BarGridOpts {
  const cols: GridCol[] = lanes.map((l) => ({ key: l.key, label: l.name, note: l.derived ? 'by definition' : TAG[l.role], kind: kindOf(l), derived: l.derived }));
  const list = c.categories.map((cat) => {
    const n = rows.filter((r) => counted(r) && r.category === cat.id).length;
    const values: Record<string, number | null> = {};
    const tips: Record<string, string> = {};
    for (const l of lanes) {
      const s = categoryPct(c, rows, l.key, cat.id);
      values[l.key] = s.pct;
      tips[l.key] = `${l.name}, ${cat.name}: ${s.tally.full} full, ${s.tally.partial} in part, ${s.tally.none} missing${s.tally.untested ? `, ${s.tally.untested} untested` : ''}`;
    }
    return { key: cat.id, label: cat.name, note: plural(n, 'row'), n, values, tips };
  }).filter((r) => r.n > 0);
  list.sort((a, b) => (a.values[c.product] ?? 101) - (b.values[c.product] ?? 101));
  return { label: 'Parity by category for every app, weakest category first', corner: 'Weakest first', cols, rows: list, lead: c.product, leadWord: 'ahead', onPick };
}

interface Gap {
  row: ParityRowDTO;
  grade: ParityGrade;
  who: string;
  why: string;
}

function rivalsWith(c: ComparisonDTO, r: ParityRowDTO, lanes: Lane[]): string {
  const rivals = lanes.filter((l) => l.role === 'rival');
  const full = rivals.filter((l) => gradeAt(c, r, l.key) === 'full').map((l) => l.name);
  const part = rivals.filter((l) => gradeAt(c, r, l.key) === 'partial').map((l) => l.name);
  if (!full.length && !part.length) return 'No open rival has it';
  return [full.length ? `In ${joinAnd(full)}` : '', part.length ? `${full.length ? 'in' : 'In'} part in ${joinAnd(part)}` : ''].filter(Boolean).join(', ');
}

function gapList(): { el: HTMLElement; set: (items: Gap[], onOpen: (id: string) => void) => void } {
  let open = false;
  let items: Gap[] = [];
  let pick: (id: string) => void = () => undefined;
  const list = h('ul', { class: 'vd-list' });
  const more = h('button', { type: 'button', class: 'vd-more', hidden: true });
  const paint = () => {
    const shown = open ? items : items.slice(0, FIRST);
    keyedFull(list, shown, {
      key: (g) => g.row.id,
      create: (g) => {
        const btn = h('button', { type: 'button', class: 'vd-open' });
        btn.addEventListener('click', () => pick(g.row.id));
        return h('li', { class: 'vd-item' }, h('i', { class: 'fb-gm', 'aria-hidden': 'true' }), h('div', { class: 'vd-main' }, btn, h('p', { class: 'vd-why' }), h('span', { class: 'vd-who' })));
      },
      update: (li, g) => {
        setAttr(li.firstElementChild, 'data-grade', g.grade);
        const btn = li.querySelector('.vd-open');
        setText(btn, g.row.feature);
        const why = li.querySelector<HTMLElement>('.vd-why');
        setText(why, g.why);
        show(why, Boolean(g.why));
        setText(li.querySelector('.vd-who'), g.who);
      },
    });
    show(more, items.length > FIRST);
    setText(more, open ? 'Show fewer' : `Show all ${items.length}`);
    setAttr(more, 'aria-expanded', String(open));
  };
  more.addEventListener('click', () => {
    open = !open;
    paint();
  });
  return {
    el: h('div', { class: 'vd-listwrap' }, list, more),
    set(next, onOpen) {
      items = next;
      pick = onOpen;
      paint();
    },
  };
}

function heading(id: string): { el: HTMLElement; title: HTMLElement; sub: HTMLElement } {
  const title = h('h2', { class: 'vs-h', id });
  const sub = h('p', { class: 'vs-sub' });
  return { el: h('header', { class: 'vs-head' }, title, sub), title, sub };
}

export interface Verdict {
  el: HTMLElement;
  update: (c: ComparisonDTO, lanes: Lane[]) => void;
}

export function createVerdict(c0: ComparisonDTO, lanes0: Lane[], act: { open: (id: string) => void; category: (id: string) => void; section: (id: string) => void; grade: () => void }): Verdict {
  const big = h('strong', { class: 'vd-big' });
  const bigNote = h('span', { class: 'vd-bignote' });
  const fact = (name: string) => h('button', { type: 'button', class: 'vd-fact' }, icon(name, 's'), h('span', { class: 'vd-factn' }), h('span', { class: 'vd-factt' }));
  const short = fact('minus');
  const extra = fact('plus');
  const rank = h('div', { class: 'vd-fact' }, icon('trophy', 's'), h('span', { class: 'vd-factn' }), h('span', { class: 'vd-factt' }));
  const facts = h('div', { class: 'vd-facts' }, short, extra, rank);
  const barsHost = h('div', { class: 'vd-bars' });
  const rule = h('p', { class: 'vs-quiet' });
  const hero = h('section', { class: 'vd-hero', 'aria-label': 'The result' }, h('div', { class: 'vd-answer' }, big, bigNote, facts), h('div', { class: 'vd-chart' }, gradeLegend(), barsHost, rule));

  const fall = heading('vd-fall');
  const fallList = gapList();
  const fallNone = h('p', { class: 'vs-quiet', text: 'Nothing: every graded feature is there in full.' });
  const ahead = heading('vd-ahead');
  const aheadList = gapList();
  const aheadNone = h('p', { class: 'vs-quiet', text: 'No extra feature is recorded yet.' });
  const pair = h('div', { class: 'vd-pair' },
    h('section', { class: 'vs-block', 'aria-labelledby': 'vd-fall' }, fall.el, fallList.el, fallNone),
    h('section', { class: 'vs-block', 'aria-labelledby': 'vd-ahead' }, ahead.el, aheadList.el, aheadNone));

  const cats = heading('vd-cats');
  const catsHost = h('div', { class: 'vd-cats' });
  const catBlock = h('section', { class: 'vs-block', 'aria-labelledby': 'vd-cats' }, cats.el, catsHost);
  const el = h('div', { class: 'vd' }, hero, pair, catBlock);

  short.addEventListener('click', () => act.grade());
  extra.addEventListener('click', () => act.section('beyond'));
  const bars = laneBars(barsHost, laneBarOpts(c0, lanes0, 'Every app on the same rows'));
  const grid = barGrid(catsHost, categoryGrid(c0, c0.rows, lanes0, act.category));

  const update = (c: ComparisonDTO, lanes: Lane[]) => {
    const me = lanes.find((l) => l.key === c.product);
    if (!me) return;
    const old = replacedName(c);
    const graded = me.tally.full + me.tally.partial + me.tally.none;
    setText(big, pctText(me.pct));
    setText(bigNote, c.baseline ? `of ${old}'s ${num(graded)} graded features. A part counts as half.` : `of the ${num(graded)} features this kind of app is graded on. A part counts as half.`);
    const fallN = me.tally.none + me.tally.partial;
    setText(short.querySelector('.vd-factn'), num(fallN));
    setText(short.querySelector('.vd-factt'), fallN ? `${old ? `short of ${old}` : 'not there in full'}: ${num(me.tally.none)} missing, ${num(me.tally.partial)} only in part` : 'features missing');
    show(extra, hasExtras(c));
    setText(extra.querySelector('.vd-factn'), num(me.beyond));
    setText(extra.querySelector('.vd-factt'), old ? `${me.beyond === 1 ? 'feature' : 'features'} ${old} does not have` : `extra ${me.beyond === 1 ? 'feature' : 'features'} beyond the shared rows`);
    const rivals = lanes.filter((l) => l.role === 'rival' && l.pct !== null);
    const best = rivals[0];
    show(rank, Boolean(me.rank && me.of));
    setText(rank.querySelector('.vd-factn'), me.rank ? ordinal(me.rank) : '');
    const gap = best && me.pct !== null && best.pct !== null ? me.pct - best.pct : null;
    setText(rank.querySelector('.vd-factt'), `of ${me.of ?? 0} open apps${gap === null ? '' : Math.abs(gap) < 0.05 ? `, level with ${best.name}` : `, ${Math.abs(gap).toFixed(1)} points ${gap > 0 ? 'ahead of' : 'behind'} ${best.name}`}`);
    bars.update(laneBarOpts(c, lanes, `${me.name}, ${old ? `${old} and ` : ''}its open rivals on the same rows`));
    const derived = lanes.some((l) => l.derived);
    const extras = hasExtras(c) ? ' Extras are features it does not have.' : '';
    setText(rule, derived ? `${old} is 100% ${BY_DEFINITION}.${extras}` : old ? `${old} is graded on the same rows as everyone else.${extras}` :'No single paid product is a fair match, so the rows are the features open apps of this kind share.');

    const rows = inForce(c);
    const gaps: Gap[] = rows.filter((r) => counted(r)).map((row) => ({ row, grade: gradeAt(c, row, c.product), who: rivalsWith(c, row, lanes), why: row.gap?.reason || row.grades[c.product]?.evidence || '' }))
      .filter((g) => g.grade === 'none' || g.grade === 'partial')
      .sort((a, b) => (a.grade === b.grade ? 0 : a.grade === 'none' ? -1 : 1));
    setText(fall.title, `Where ${me.name} falls short`);
    setText(fall.sub, gaps.length ? 'Missing features first, then the ones it does only in part.' : '');
    fallList.set(gaps, act.open);
    show(fallNone, !gaps.length);

    const beyond: Gap[] = rows.filter((r) => r.section === 'beyond').map((row) => ({ row, grade: gradeAt(c, row, c.product), who: rivalsWith(c, row, lanes), why: '' })).filter((g) => g.grade === 'full' || g.grade === 'partial');
    const alone: Gap[] = rows.filter((r) => counted(r) && gradeAt(c, r, c.product) === 'full' && !lanes.some((l) => l.role === 'rival' && ['full', 'partial'].includes(gradeAt(c, r, l.key))))
      .map((row) => ({ row, grade: 'full' as ParityGrade, who: rowCategory(c, row), why: '' }));
    const useAlone = beyond.length < 3;
    const wins = useAlone ? [...beyond, ...alone] : beyond;
    setText(ahead.title, `Where ${me.name} is ahead`);
    setText(ahead.sub, [beyond.length ? `${plural(beyond.length, 'feature')} ${old ? `${old} does not have` : 'beyond the shared rows'}` : '', alone.length ? `${beyond.length ? num(alone.length) : plural(alone.length, 'feature')} that no open rival has at all` : ''].filter(Boolean).join(', and ') + (beyond.length || alone.length ? '.' : ''));
    aheadList.set(wins, act.open);
    show(aheadNone, !wins.length);

    setText(cats.title, 'Parity by category');
    setText(cats.sub, `Every app on the same rows. "Ahead" marks an open rival that does better than ${me.name}. Press a category to see its rows.`);
    grid.update(categoryGrid(c, c.rows, lanes, act.category));
  };
  update(c0, lanes0);
  return { el, update };
}
